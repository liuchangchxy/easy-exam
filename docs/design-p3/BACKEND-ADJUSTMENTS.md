# 后端能力配套清单（六轮复核后）

> 复核时间：2026-11-30 · 原型基线：`8b79bdccfceed4eaf7fe71551cf44a8a0a737cc4`（分支 `design/p3-interactive-prototype`）
> 复核方式：逐条对照 `backend/` 当前代码；本轮没有修改 `backend/`、`frontend/` 或任何迁移。
> 上一版清单有 10 条结论与代码不符或不准确，第一节逐条更正；真正的差异按影响排序放在第二节；第三节是后端暂无、但原型不依赖其存在的能力建议；第六节只记录本轮新确认的事实，不把已有的能力写成待办。

状态标记：**已一致**（原型与后端行为相同，不需要改）/ **真实差异**（必须拍板或改一侧）/ **设计建议**（新增能力，不阻塞原型）/ **待确认**（产品语义）。

---

## 一、对上一版清单的更正（原 A1 / A2 / A4 / A5 / A6 / B4 / B5 / B6 / C3 / D）

| 原条目 | 上一版说法 | 复核结果 | 依据 |
| --- | --- | --- | --- |
| A1 | 练习「首答即建卡」，后端无条件写 `fsrs_cards` | **不成立。** 练习路径只有 `fsrs_rating` 非空才建卡；首次答对且此前无错题时 `fsrs_rating` 保持 `None`，不会建卡。选择性建卡在练习路径已经成立。真正的差异在**考试**路径，见 2.1。 | `practice_repository.py:470-477`、`:475` |
| A2 | 评级按钮写死间隔；示例「Stability 2.4 应显示 3 天后」 | **前半成立，示例数值错误。** `(+10m)(+1d)(+3d)(+7d)` 确实写死；但 `next_interval(2.4)` 实际是 **2 天**（`request_retention=0.9`），不是 3 天；`rating==1` 固定 1 天成立，所以 `+10m` 确实不可能出现。 | `PracticeViewV1.vue:378-381`、`fsrs.py:137-151`、`:167`、`:182` |
| A4 | 报告只有一套口径，需要补 `score_rate` 与 `answered_accuracy` | **部分成立。** `accuracy = correct_count / objective_total`（未作答也进分母），确实既不是「得分率」也不是「已答正确率」；但 `answered_count = len(attempts)` 含主观题与部分正确，不能直接拿它当已答正确率的分母。补字段时应使用「已答客观题数」。另：`grade_report` 只减负分、不保底，分数可为负。 | `practice_service.py:468-473`、`:484`、`grading.py:4-9` |
| A5 | 薄弱题被直接映射成 FSRS 到期，建议删掉 `w.question_id IS NOT NULL` | **不成立，方向相反。** `list_due_reviews` 同时要求 `due_at <= now` **且**（薄弱 **或** 未清除错题）；薄弱本身不会让题进到期队列。真实差异是反向的：一张已到期、但既非薄弱也无未清除错题的卡不会出现在「待复习」。 | `practice_repository.py:922-938` |
| A6 | 前端把排除叫「删除」 | **不成立。** 中文文案已是「不再练这道题」，英文是 “Stop practising this question”；只有图标仍是 `trash`。答错自动恢复也只发生在淘汰队列内，且受 `record_mistakes` 控制，逻辑本身是对的。 | `zh-CN.json:1120`、`en-US.json:1120`、`PracticeViewV1.vue:45`、`practice_repository.py:431-434` |
| B4 | 没有回读历史版本内容的能力 | **不成立。** `GET /questions/{id}/versions` 已存在。 | `api/routes/questions.py:68-70` |
| B5 | 导入取消是否零写入「需要看实现」 | **不成立。** 异步导入每 25 题一批、批内事务提交，取消在批边界生效，**已提交的批次会保留**，这是可恢复设计，不是缺陷。原型现在按同一语义显示已提交数量，不再承诺取消零写入。 | `import_service.py:19`、`:608-621` |
| B6 | 没有「最后一个管理员不可禁用/降级」的服务端约束 | **不成立。** 降级与禁用都有双重保护（不能操作自己 + 管理员只剩一个时拒绝）。 | `api/routes/admin.py:67-73` |
| C3 | 需要新增 `POST /ai/test` | **不成立。** `POST /ai/config/test` 已存在；`GET /ai/config` 也以 `mask_secrets=True` 返回，不会回传密钥。 | `api/routes/ai.py:49-52`、`:86-88`、`ai_tutor_service.py:30-32` |
| D | 「写 attempt / 写 learning_record / 建卡」三者被 `record_mistakes` 绑在一起 | **不成立，而且实际情况更复杂。** `answer_attempts` 总是写；`learning_records` 在练习模式**无视** `record_mistakes`（`not is_exam` 即写），在考试模式才受控；`mistake_records` 受控；FSRS 建卡在练习模式也无视 `record_mistakes`，考试模式则由 `_schedule_exam_reviews` 统一受控。这本身是一条真实差异，见 2.5。 | `practice_repository.py:440`、`:453`、`:475`、`practice_service.py:347-355` |

---

## 二、真实差异（按影响排序）

### 2.1 考试交卷后，答对的题也会建卡

**现状**：`schedule_exam_review` 对 `CORRECT` 且此前无错题给 `rating = 2`（Hard），仍然会 `INSERT/UPSERT fsrs_cards`。因此一场全对的模考会给每道客观题都排一张次日到期的卡。

**原型语义**：首次答对且未标薄弱、无历史错题的题只写记录，不建卡；答错、部分正确、薄弱、已有卡才建卡。

**建议**：`schedule_exam_review` 增加「是否已有卡 / 是否薄弱 / 是否曾有错题」判断；`CORRECT` 且三者皆否时直接返回 `False`。若产品希望模考全对也进入复习，则反过来把原型文案改成「模考答对也会进入复习」。

**验收**：全对模考后 `fsrs_cards` 无新增；同一题答错后交卷，出现卡且次日到期。

### 2.2 模考评分模型缺少分段分值、部分分按分值与保底

**现状**：`grade_report` 只做 `sum(score_ratio) - incorrect * negative_mark`。每题等权 1 分；蓝图 `sections` 只支持 `type / count / tags / chapter_id / difficulty`，没有分值；负分只按 `INCORRECT` 计，但没有 `floor_zero`，总分可为负。

**原型语义**：档案按分段给每题分值；`PARTIAL = ratio × 分值`；负分只对 `INCORRECT`；默认 `floorZero`，总分不低于 0；未作答按 0 分计入得分，但占满分。

**建议**：蓝图 section 增加 `points`（或题目级 `points`），报告逐题返回 `full / points / ratio`；`grade_report` 接受 `floor_zero` 并在最后 `max(0, score)`；`objective_total` 改为「满分之和」而不是题数。

**验收**：两道题分值 3 + 2，第二题多选部分正确（ratio 0.5）→ 得分 1、满分 5；全错且负分 1 → 得分 0（保底）；未作答仍占满分。

### 2.3 到期队列额外要求「薄弱或未清除错题」

**现状**：`list_due_reviews` 在 `due_at <= now` 之外还有 `(w.question_id IS NOT NULL OR (m.question_id IS NOT NULL AND m.is_cleared = 0))`。已到期的干净卡（例如 2.1 里考试答对产生的卡，或错题已连续答对清除但卡仍在）不会出现在「待复习」。

**原型语义**：到期 = 有卡且 `dueAt <= now`；薄弱、错题、已排除是并列维度，不参与「是否到期」的判断。

**建议**：修掉 2.1 后，卡只来自错题/薄弱/已有卡；此时删掉这个额外谓词，让 FSRS 的到期语义完整生效。若产品坚持「只复习错题与薄弱」，则保留谓词，但原型「到期」计数需要改成同一口径并在界面说明。

**验收**：同一张卡在错题清除后仍然按 `due_at` 出现在待复习；薄弱但未到期的题不出现。

### 2.4 考试历史列表与「交卷方式」缺失

**现状**：`complete_session` 把报告写进 `practice_sessions.result_json`，但 `exams.py` 只有档案、蓝图、开考、交卷五个接口，没有按用户列考试历史的查询；`complete_session` 也不接收「手动 / 到点」，没有 `finish_reason`。

**原型语义**：模考中心列出历史考试（名称、时间、方式、用时、得分/满分、已答/总题）；报告永久保留，不随后续改题变化。

**建议**：新增 `GET /exams/history?range=&via=`，以 `practice_sessions(mode='EXAM', is_completed=1)` 的 `result_json` 为主；交卷时写入 `finish_reason`（`manual | timeout`），或在 `config_json` 记 `auto_submit`。

**验收**：交卷后历史列表立刻多一条；手动与到点两种方式可区分；报告数值与列表一致。

### 2.5 `record_mistakes` 在练习与考试两种模式下语义不一致

**现状**：练习模式关闭 `record_mistakes` 时，`answer_attempts` 仍写、`learning_records` 仍写、FSRS 卡仍建，只有 `mistake_records` 与「淘汰队列答错自动恢复」被关闭；考试模式则由 `_schedule_exam_reviews` 统一控制学习记录与建卡。

**原型语义**：「不纳入学习记录」表示这次作答不影响错题、复习与统计；成绩与报告仍保留。

**建议（待确认）**：明确 `record_mistakes` 到底是「不记错题」还是「不记学习记录」。若按原型语义，练习模式也要用同一个开关同时跳过 `learning_records` 与建卡；若只想控制错题，则把字段改名为 `track_mistakes`，并在界面文案上区分。

**验收**：练习会话传 `record_mistakes=false` 后，`learning_records`、`mistake_records`、`fsrs_cards` 均无新增，`answer_attempts` 仍有记录。

### 2.6 评级按钮的间隔文案写死

**现状**：`(+10m)(+1d)(+3d)(+7d)` 是常量，与 `next_interval` 的真实结果不一致；`rating==1` 固定 1 天，所以 `+10m` 永远不可能。

**建议**：提交作答的响应里带四个评级各自的 `scheduled_days`（纯计算，不落库），前端显示「明天 / N 天后」；或只显示实际采用评级的间隔。

**验收**：Stability 2.4 答对显示「2 天后」；答错显示「明天」；界面数字与 `fsrs_cards.due_at` 一致。

### 2.7 导入取消的语义与原型文案不一致

**现状**：异步导入按批提交，取消时已提交批次保留；同步小批量才是整批写入/整批取消。

**建议**：正式版取消确认里显示已导入数量，文案写「已导入的前 N 题会保留，可继续导入」。原型现在按同一语义显示「已提交批次保留」，不再承诺取消零写入。

**验收**：取消后 `import_jobs` 显示已导入数量；题目列表里能看到已提交批次。

### 2.8 CSV 导出缺少「章节」列

**现状**：`export_to_csv` 的列是 `题干 / 题型 / 选项A-F / 正确答案 / 解析 / 难度 / 标签`，没有章节；原型导出包含章节。

**建议**：补 `章节` 列，并确认导入模板能读回同名列，保证往返不丢字段。

**验收**：导出再导入后章节不丢。

---

## 三、设计建议（后端暂无对应能力，原型不依赖其存在）

### 3.1 今日队列的服务端聚合与「每日新题上限」

`GET /learning/plan` 与 `/recommendations` 口径不同，前端要自己合并「到期 + 错题 + 薄弱 + 新题」并去重；`new_ratio` 是浮点比例而不是上限，前端无法准确实现「每日新题上限」。

建议新增 `GET /today?minutes=30&new_limit=20`，返回去重后的有序队列（原因标签 + 估算分钟 + 截断前总数），并增加整数 `new_limit_per_day`（0 表示不主动加新题）。预算只截断推荐量，不改变任何学习记录。

### 3.2 学习档案的按天正确率

`/learning/trends` 目前只返回窗口内聚合与基线对比，没有 `daily` 数组；原型在前端用 `state.history` 现算。建议增加 `daily`，并明确「无作答的日期不返回，而不是返回 0」。

### 3.3 题库成员的可添加账号查询

现有接口只有成员列表、角色修改与移除，没有「可添加的账号」查询；原型把成员表接到同一份用户列表。建议确认 `question_bank_members` 与用户表的关系，并提供候选账号查询。

---

## 四、原型侧已按上述结论处理

- 到期计数采用「有卡且到期」的宽口径；若后端保留 2.3 的额外谓词，界面上的「到期」会大于后端待复习数。这是当前唯一已知的口径分叉，已在 2.3 给出两种收敛方式。
- 评级间隔由原型的 FSRS-5 镜像实时计算，不写死；后端一旦返回 `scheduled_days`，直接改用后端值。
- 报告使用交卷时保存的逐题快照；后端已有 `questions_json` 与 `answer_attempts.question_version_id`，建议报告接口把快照一并返回。
- AI 密钥在原型里从不持久化、不导出；后端 `GET /ai/config` 也已脱敏，两端一致。
- 导入弹窗按正式版的批提交语义显示：取消后已提交批次保留，未开始的批次不写，并显示已写入数量。

## 五、本轮未触碰

- 没有修改 `backend/`、`frontend/`、`docs/design-p2/`、门禁或正式测试。
- 没有新增迁移、接口或测试。
- 原型里的种子数据（`assets/domain.js`）是演示数据，界面用「示例数据 · 交互原型」标注，不冒充真实历史。

## 六、六轮复核后的补充（只记录本轮重新确认的事实）

### 6.1 已一致，不需要为了原型新增能力

| 能力 | 结论 | 依据 |
| --- | --- | --- |
| 个人数据按账号隔离 | 后端所有学习接口都以 `current_user` 的 `user_id` 查询，题库成员关系独立；原型按账号换容器只是把这个语义显式化。 | `practice_repository.py` 各查询的 `user_id` 条件、`question_bank_members` |
| 题库成员角色 | `OWNER / EDITOR / MEMBER` 与成员表已存在；只读成员可读不可写。 | `question_bank_members`、成员接口 |
| 会话题目快照 | `practice_sessions.questions_json` 在开考/开练时固定，`list_for_snapshot` 按快照取题；原型快照与之一致。 | `practice_service.py:197`、`:234`、`:299` |
| 考试绝对截止 | 截止由 `created_at + time_limit + 60s` 宽限计算，`is_expired` 后拒绝新的作答；不因暂停/离开延长。 | `practice_service.py:167-190`、`:298` |
| 历史题目版本 | `GET /questions/{id}/versions` 已存在；原型版本预览只是演示该能力。 | `api/routes/questions.py:68-70` |
| 练习选择性建卡 | 练习路径只有 `fsrs_rating` 非空才建卡；首次答对且无错题不建卡。 | `practice_repository.py:470-477` |

### 6.2 仍需拍板或补齐的真实差异

以下各项在前文已有详细说明，这里只标出本轮复核后仍然成立、且会影响 P3 交互的部分：

1. **考试答对也建卡**（2.1）：全对模考仍会给每道客观题排次日卡；原型不建。需要改 `schedule_exam_review` 或改原型文案。
2. **分段分值、部分分与保底**（2.2）：后端等权 1 分、无 `floor_zero`；原型的 3+2 分、部分分 0.5、负分保底无法用现有报告字段表达。
3. **到期队列的额外谓词**（2.3）：干净卡到期不出现；原型按宽口径计数。两端必须选同一口径。
4. **考试历史与交卷方式**（2.4）：仍无按用户列考试历史的接口，也没有 `finish_reason`；原型的模考历史与「手动/到点」在正式版需要后端字段。
5. **服务端自动交卷**：后端只在读取时给出 `is_expired` 并拒绝新作答，没有后台任务把过期考试自动结算；如果客户端一直不调用 complete，会话会停在未完成。原型在进入页面/可见性变化时自动结算。正式版需要定时任务或读取时惰性结算。
6. **`record_mistakes` 的语义**（2.5）：练习模式下它只关错题与淘汰恢复，不关学习记录与建卡；原型的「不纳入学习记录」需要统一。
7. **评级间隔文案**（2.6）：前端仍写死 `+10m/+1d/+3d/+7d`；原型按 FSRS 实时算。
8. **CSV 缺章节列**（2.8）：原型导出含章节，正式版 CSV 不含，往返会丢字段。
9. **今日队列与整数新题上限**（3.1）：仍无服务端聚合接口；原型在前端合并并截断。
10. **按天趋势**（3.2）：`/learning/trends` 无 `daily` 数组；原型用本地历史现算。
