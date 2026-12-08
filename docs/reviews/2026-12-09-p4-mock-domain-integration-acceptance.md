# P4 正式融合 Phase 3 验收报告：模考域完整接入

- **分支**：`feat/p4-mock-domain-integration`
- **基线**：`origin/main`（`18d2a03`），本阶段以独立分支追加，不覆盖既有 WIP
- **提交**：`2dd682c feat(p4): complete the mock-exam domain integration`
- **范围**：模考画像 / 蓝图 / 组卷 / 作答 / 同步 / 时间 / 评分 / 报告 / 历史 / 重考；F01/F02/F03；迁移 26；CR-25/CR-26
- **结论**：`python scripts/verify.py full` 全绿（400.56s）；浏览器 E2E 16/16；12 项组合事件在真实数据库事实层面通过。**未合并、未发布。**

## 1. 裁定落实情况

| 裁定 | 实现与证据 |
| --- | --- |
| BR-310 蓝图短fallback 默认允许，披露实际题量/原因/分值，绝不突破显式 Scope | `preview_session` 返回 `sections / fallback_count / fallback_reasons / objective_full_score / paper_full_score`；前端逐节显示"请求/实际匹配/补齐原因"，`allow_fallback: false` 才拒绝。`frontend/tests/components/exam_center_view.test.js`、`tests/test_p4_mock_acceptance.py::test_changed_paper_between_preview_and_start_is_refused_with_fresh_preview` |
| 不限时模考显式标记、`deadline_at = NULL`；不把历史 NULL 当不限时；BR-311 长闲置到期 | `exam_timing.is_timed()` 以服务端截止时间为准；新会话 `time_limit_mode="untimed"`；迁移 26 只回填"仍活跃且 `time_limit > 0`"的旧限时行；不限时只在 30 天无活动后失效且仍需用户显式交卷/放弃。`backend/app/domain/exams/timing.py`、`tests/test_p4_mock_acceptance.py::test_deadline_then_grace_then_server_collection_on_read` |
| 默认 60s 宽限；客户端到点冻结；只同步截止前产生的答案；`answered_at` 是客户端证据 | `answer_is_in_window()`：宽限内只接受"未变化的重复同步"或"截止前时间戳"；其余拒绝并计入 `rejected_late_answers`。`test_grace_accepts_only_answers_produced_before_the_deadline` |
| 服务端宽限后自动收集；重启回补；惰性收集与后台清扫同一终态入口 | `complete_session(..., submitted_via="auto_deadline", automatic=True)` 同时被 `get_session()` 的惰性收集、`sweep_expired_exams` 与手动交卷调用；`test_manual_submit_and_sweep_share_one_outcome` |
| 删除 CR-26 全局考试锁与全库脱敏，仅保留本场会话闭卷 | 后端不再返回 `locked_by_active_exam/has_active_exam`，题库/历史版本/错题读取不再脱敏；`get_session()` 仅对本场未完成 EXAM 隐藏 `answer/explanation`；前端锁徽标与只读态删除。E2E 第 11 项与 `bank_manage_e2e.test.js` 改为证明"他人考试进行中仍可编辑、离线编辑正常同步、仅本场闭卷"。 |

## 2. F01 / F02 / F03

### F01 学习写入统一在交卷
- 模考作答只改 `answers_json`，不推进学习；交卷时按"本场最终有效答案"每题结算一次。
- `record_mistakes=false`（Recording Policy off）仍记分、写 Attempt，学习写入为零。
- 旧 EXAM Attempt 原样保留，不删除、不二次结算。
- 证据：`test_repeated_answer_edits_settle_only_the_final_answer`、`test_practice_then_exam_on_the_same_question_settle_in_order`（同一题先练习后模考，`session_mode` 依次为 `PRACTICE`/`EXAM`，FSRS 快照一致）、`test_recording_policy_off_keeps_score_and_writes_no_learning`。

### F02 不是"固定版本"，而是整张试卷冻结
- `questions_json` 每行冻结：题目/内容版本、题库/章节归属、标签/难度、实际分节与单题分值、fallback 来源与原因、负分/保底、计分规则；`config_json` 冻结蓝图与蓝图版本、Recording Policy。
- 预览与开卷共用 `_plan_session`；开卷携带 `expected_fingerprint`，不一致返回 **409 `PAPER_CHANGED` + 最新预览**，前端必须重新确认，绝不静默改结构。
- 修复：冻结行补上 `version_number`，使练习/模考会话中的题目编辑器仍携带正确的 `base_version_number` 乐观并发基线（此前该字段被丢弃，离线队列可见）。`_snapshot_questions()` 同时映射；旧快照保持 `None`，不伪造历史版本号。
- 证据：`test_editing_question_chapter_tag_and_blueprint_does_not_change_the_started_paper`、`test_changed_paper_between_preview_and_start_is_refused_with_fresh_preview`。

### F03 单一终态与事务
- `complete_session()` 不再用"是否已存在 Attempt"判断，唯一最终答案源是 `answers_json`。
- 同一数据库连接、同一写事务内完成：状态守卫 → 读取最终答案 → 评分 → 写 Attempt → 学习结算 → FSRS 结算 → 报告落库 → 终态更新。
- 重复提交返回同一份持久化报告；已放弃不可完成；拿到写锁后重新校验状态与截止时间。
- 证据：`test_lost_response_retry_returns_the_same_persisted_report`、`test_settlement_failure_rolls_back_and_a_retry_succeeds`、`test_abandoned_exam_cannot_be_completed_and_settles_nothing`。

## 3. 迁移 26

- 新增 `deadline_at / grace_seconds / submitted_via / settled_at` 与索引 `idx_practice_sessions_exam_deadline`。
- 旧限时考试：仅对"仍活跃且 `time_limit > 0`"回填 `deadline_at`；已完成行保持 `NULL`，不伪造历史时间。
- 旧不限时考试：`time_limit <= 0` 且 `deadline_at IS NULL`，不会被误判为限时。
- 无法证明旧学习结算是否完整的活跃模考：`settled_at = 'UNKNOWN_LEGACY'`，交卷时**不自动补写**学习，只按当前答案评分并生成报告。
- 已完成报告不重写；`test_legacy_completed_report_is_replayed_verbatim_and_not_resettled` 直接验证"既有报告逐字返回、`settled_at` 保持原值"。
- 门禁：`Test Migration Chain` 在隔离临时库上从空库跑到最新版本；迁移链测试断言使用 `max(MIGRATIONS)`，不写死版本号。

## 4. 12 项组合事件验收

`tests/test_p4_mock_acceptance.py`（12 个用例，全部通过；每项同时校验 HTTP 结果与数据库事实）：

1. 开卷后编辑章节/标签/题目/蓝图 → 本场试卷逐字不变
2. 同一题多次改答案 → 只按最终答案结算一次
3. 到点 → 宽限 → 读路径触发服务端收集
4. 宽限内只接受截止前产生的答案（晚到答案被拒）
5. 手动交卷 vs 后台清扫 → 同一结果、同一报告
6. 放弃 vs 交卷 → 放弃后不可完成，且无 Attempt/学习写入
7. 结算中途注入失败 → 整体回滚；安全重试成功
8. 交卷成功但响应丢失 → 重试返回同一份报告/Attempt
9. 练习与模考同一题 → 按先后顺序各结算一次，模式快照正确
10. Recording Policy off → 记分/Attempt 保留，学习写入为零
11. 旧库迁移前/后报告一致，旧报告逐字重放且不重结算
12. 预览到开卷之间数据变化 → 409 `PAPER_CHANGED` + 新预览，不创建会话

## 5. 门禁与证据

| 检查 | 结果 |
| --- | --- |
| `python scripts/verify.py full` | 🟢 400.56s 全绿 |
| 后端 `unittest discover -s tests` | 661 tests OK（隔离 `DATA_DIR`） |
| 前端单元/组件（Vitest） | 449 passed（44 files） |
| 生产构建 | 通过 |
| 浏览器 E2E（`npm run test:e2e`，8 个套件） | 全绿 |
| 主要浏览器套件 `browser_e2e.test.js` | 16/16（含 1440px 确认试卷弹窗、375px 模考答题/交卷/报告） |
| 防篡改门禁 | 通过；本阶段 14 条断言变更逐条登记于 `tests/approved_test_changes.json` |
| 空白/硬编码路径/本地化源门禁 | 通过 |

桌面 1440px 与移动 375px 的真实浏览器验收由 `browser_e2e.test.js` 第 15 项覆盖：1440px 打开"确认服务端预览试卷"弹窗并无横向溢出；375px 完成答题、答题卡跳题、交卷与报告，报告无横向溢出。

## 6. 已知历史数据问题（未修改，仅报告）

仓库本地 `data/easyexam-v1.db`（被 `.gitignore` 忽略的本地开发数据）在 `schema_migrations` 中记录已执行到 24，但实际 schema 缺少迁移 24 的列（`answer_attempts.evaluator_at_time` 等）与 `current_adjudications` 表；直接 `import backend.app.main` 会在迁移 25 的 `UPDATE ... evaluator_at_time` 处报 `no such column`。

- 这不是本分支引入的问题（该文件自 2025-12-02 起未变，早于本阶段）。
- 本轮**没有迁移、修改或删除**该文件；所有测试、E2E 与 `verify.py full` 均使用隔离临时 `DATA_DIR`。
- 迁移 26 的正确性由迁移链测试与隔离临时库验证，不依赖这份本地库。
- 若要把该本地库用于手工联调，需要先按迁移 24 的结构修复它（属于显式数据修复，不在本 PR 范围内）。

## 7. 未完成事项 / 边界

- **未合并、未发布**：按要求停在"分支 + PR + 真实 CI"。
- 本轮未把 `data/easyexam-v1.db` 纳入迁移验证；物理 fnOS 环境验收脚本 `physical_fnos_browser_e2e.mjs` 已同步确认预览，但未在真实 NAS 上执行。
- 截图脚本 `capture_ui_screenshots.mjs` / `capture_direction_a_implementation.mjs` 已适配"确认预览后开卷"，未重新生成并提交截图资产。
