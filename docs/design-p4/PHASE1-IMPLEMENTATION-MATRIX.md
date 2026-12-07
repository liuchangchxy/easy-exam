# Phase 1 实施矩阵：QuestionVersion → Attempt → CurrentAdjudication → LearningState → FSRS

> 性质：正式融合 Phase 1 第一批（领域模型与后端契约）的审计结论与动作清单。
> 权威顺序：`CORE-INVARIANTS.md` > `PRODUCT-SPEC.md` §17 > `DOMAIN-CONTRACT.md` > `CAPABILITY-INHERITANCE.md` > 正式 `docs/product-spec/` > 当前主分支实现。
> 审计对象：`docs/product-spec/**`、`docs/design-p4/**`、`backend/app/**`、`frontend/src/{domain,api,components,views}/**`、`tests/**`。
> 基线：main @ `92af4ef`（含 P4 冻结提交 `8dce88c`）。

| 领域对象 | 当前正式实现 | P4 Frozen 规则 | 差异 | KEEP/ADAPT/REPLACE | 本轮动作 |
| --- | --- | --- | --- | --- | --- |
| QuestionVersion（内容快照） | `question_versions` 保存 stem/type/options/answer/explanation/difficulty/tags/chapter；每次 PUT 追加一行（`create_next_version`） | 内容编辑产生新版本；仅元数据变更不升版本 | 元数据批量操作（章节/标签）已原地更新当前版本，不升版本；但单题编辑把难度/标签也一并写入新版本 | KEEP + ADAPT | 保留 `create_next_version` 只创建版本；不再在同一请求内重判。元数据批量路径保持现状（Q8） |
| QuestionVersion 历史绑定 | `answer_attempts.question_version_id` 写入会话快照版本；`list_attempts` JOIN `question_versions` 取当时版本 | 历史 Attempt 必须绑定作答时的 qVersion，不得只存 question_id 再读当前答案 | 已满足 | KEEP | 不改；补回归测试证明改题后历史报告仍按旧版本 |
| Attempt（历史事实） | `answer_attempts`：`user_answer_json`（chosen）、`question_version_id`、`correctness`、`score_ratio`、`mastery_status`、`created_at`、`card_snapshot_json`、`fsrs_rating`、`mistake_cause` | `chosen/answerText/answerAt/submittedAt/qVersion/correctnessAtTime/scoreRatioAtTime/evaluatorAtTime/cardSnapshotBeforeAttempt` 永久不可变 | ①`_execute_regrade_on_conn` 直接 `UPDATE answer_attempts SET correctness/score_ratio/mastery_status`（**禁止项**）；②缺少显式 `evaluator_at_time`、`session_mode`；③无历史来源标记 | REPLACE（写入路径） + ADAPT（补字段） | 删除整段 UPDATE；迁移 24 增加 `evaluator_at_time`、`session_mode`、`history_provenance`；`save_attempt` 写入这三个字段 |
| 旧“历史重判”能力 | `PUT /questions/{id}` 的 `regrade_history` 与 `POST /questions/{id}/regrade`，跨所有用户改写 Attempt、会话 `answers_json`、学习记录、FSRS | Q7 REPLACE：正式能力改为「按新答案更新当前学习状态」，历史成绩与原判定不变 | 旧能力与 I2 直接冲突 | REPLACE | 移除 `regrade_history` 入参与旧端点；新增 `POST /questions/{id}/refresh-learning-state` |
| CurrentAdjudication | 不存在；旧实现把“当前解释”写回 Attempt | 独立持久化：attemptId、questionId、basedOnQuestionVersion、currentCorrectness、currentScoreRatio、previousCorrectnessAtTime、adjudicatedAt、reason | 无表、无契约 | REPLACE（新增） | 迁移 24 建 `current_adjudications`（attempt_id 主键）；刷新时 upsert / 撤销 |
| LearningState（当前状态） | `learning_records` + `mistake_records`：连续 2 次答对清除；答错/部分得分重置并 +1 | 当前状态可重算；有 CurrentAdjudication 时用 currentCorrectness，否则用 correctnessAtTime；重算不改历史 | 旧重算以被改写后的 Attempt 为输入；现需按“有效判定序列”重算 | ADAPT | 新增 `_recompute_learning_state_on_conn`，按真实时间顺序用有效判定重算，尊重 `record_mistakes`；**不可重新解释但可信的作答仍按既定判定参与序列**（过滤掉会让剩余证据看起来完整）；来源不可信的作答使该学习者整体不参与重算 |
| FSRS 卡片 | `fsrs_cards` + 每次 Attempt 的 `card_snapshot_json`（作答前快照）；`FSRS5` 算法 | 复用算法；重放须用真实时间与完整快照，缺证据即拒绝，禁止用 TODAY | 旧重放混用 `datetime.now` 兜底；缺少分原因拒绝 | ADAPT | 重放严格按每条 Attempt 的真实 `created_at`；缺时间 → `missing_attempt_time`，缺快照 → `missing_card_snapshot`；无评级作答 → `no_rated_attempts`；来源不可信 → `incomplete_evidence`（整条序列拒绝，不筛除困难证据）；主观题族不重放 |
| Historical Report | `practice_sessions.result_json` 只写一次；`complete_session` 对已完成会话原样返回；报告由 `list_attempts` 生成 | 历史报告永久不可变，按当时 qVersion 与 correctnessAtTime 展示 | 旧重判会重写会话 `answers_json`（报告草稿/练习页答案回显） | KEEP + REPLACE | 不再重写 `answers_json`；保留 `save_result` 一次写入 |
| 会话快照版本 | `practice_sessions.questions_json` 固定 question_id + version_id；`_resolve_session_question` 优先会话快照 | 会话内始终使用开始时版本 | 已满足 | KEEP | 不改 |
| 前端编辑入口 | `QuestionEditModal.vue` 复选框“同时重判历史作答”，默认 OFF，随 PUT 提交 `regrade_history`；`PracticeViewV1.vue` 顶栏编辑面板重复同一开关 | 复选框“按新答案更新当前学习状态”，默认 OFF；文案：历史成绩与原判定不会改变；嵌套可选“同时重新计算复习计划”；不得使用“重判历史作答” | 名称、默认值语义、调用时机（应独立于 PUT） | REPLACE | 改文案与开关；PUT 只建版本；勾选后单独调用新端点；删除练习页重复开关 |
| API 契约 | `QuestionUpdate.regrade_history/apply_fsrs`；`RegradePayload`；`regradeQuestion()` | 新端点返回 `evaluated_attempts/changed_adjudications/wrong_state_changed/fsrs_replayed/fsrs_refused_reason` | 旧接口语义错误 | REPLACE | 新请求体 `{apply_fsrs, expected_question_version_id}`；响应**只含调用者本人**的学习反馈（编辑者仅得知内容修正：`question_id`、`based_on_version_number`），个人学习数据仅学习者本人可读；旧客户端多传字段被忽略 |
| 数据迁移 | 存量 Attempt 可能已被旧重判改写，无来源标记 | 不破坏数据；无法还原的不得伪装成历史真相 | 无 `history_provenance` | ADAPT | 迁移 24 依据 `audit_logs(QUESTION_REGRADED)` 与时间先后标记 `legacy_regrade_suspect`；不改写任何值 |
| 权限 | 编辑/重判要求 `ADMIN`/`EDITOR` | 服务端判定；MEMBER 不得编辑 | 已满足 | KEEP | 新端点沿用同一校验 |

## 本轮明确不做
- 首页 / Plan / Mock / Profile / 题库工作区 / 导航 / 主题重构；AI 功能扩张；P5；新原型。
- 不删除任何既有业务能力；只替换与 I2 冲突的“重判历史作答”语义。
