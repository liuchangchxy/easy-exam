# 后端能力配套调整清单

本轮只改前端原型，没有修改任何生产代码。下面每一项都是原型已经按某套语义设计、但正式后端目前对不上或缺少的地方。按「必须 / 建议 / 可选」分级，每项都写了现状（文件与行号）、原型要求、建议改法与验收点。

---

## A. 必须（不改则原型与正式版行为分叉）

### A1. 学习记录写入不再「首答即建卡」——采用选择性建卡

**现状**：`backend/app/infrastructure/db/repositories/practice_repository.py:454-462`。练习提交时只要 `is_objective` 且 `fsrs_rating` 有值，就无条件 `INSERT ... fsrs_cards`；`fsrs_rating` 在 `:470-477` 对「答对且此前没错过」的题也给了 2（Hard），所以第一次答对就会建卡。

**原型语义**：只有以下情况建卡——已有卡、标记了薄弱、答错或部分正确、曾有错题。首次答对且未标薄弱的题只写学习记录，不进入复习计划。

**建议改法**：把建卡条件收进一个显式函数（如 `should_create_card(record, result, weak_flag)`），`save_attempt` 与 `schedule_exam_review` 共用；`schedule_exam_review` 里「答对且此前无错」也应跳过。`list_due_reviews` 的 `AND (w.question_id IS NOT NULL OR (m.question_id IS NOT NULL AND m.is_cleared = 0))` 保持不变，因为它的前提就是「有卡」。

**验收**：从未答错的题第一次答对后，`fsrs_cards` 无新行、今日队列不出现它；同一题答错后出现卡且次日到期。

### A2. 评分按钮上的间隔数字必须来自 FSRS，而不是常量

**现状**：`frontend/src/views/PracticeViewV1.vue:378-381` 硬编码 `(+10m)`、`(+1d)`、`(+3d)`、`(+7d)`。

**原型语义**：界面上的「3 天后」由 `next_interval(stability)` 真算出来；后端 `fsrs.py:137-143` 的 `next_interval` 以天为单位取整（向上取整后再 round），并且 `rating==1` 时固定 1 天（`:169-171`、`:179-181`），所以「+10m」在现有实现里不可能出现。

**建议改法**：提交作答的响应里带上四个评级各自的 `scheduled_days`（对每题调四次 `schedule` 的纯计算，不落库），前端显示 `明天 / N 天后`；或者干脆只显示当前实际采用的评级对应的一个间隔。不要再写死文案。

**验收**：同一题在 Stability 2.4 上答对显示「3 天后」，答错显示「明天」；界面数字与 `fsrs_cards.due_at` 一致。

### A3. 模考交卷必须真正写入学习记录并产生记录条目

**现状**：成绩报告存在 `practice_sessions.result_json`（`practice_service.py:474-501`、`practice_repository.py:667-690`），但仓库里没有面向用户的「考试记录列表」查询；前端「模考中心 → 考试记录」只能靠 session 列表自拼。`complete_exam`（`api/routes/exams.py:83`）只返回 report。

**原型语义**：交卷即写一次学习记录（每道已答客观题走同一条 `submit`），并追加一条考试记录（名称、时间、交卷方式、用时、得分/满分、已答/总题）。报告永久保留，不随后续改题变化。

**建议改法**：新增 `GET /exams/history?range=&via=`，以 `practice_sessions(mode='EXAM', is_completed=1)` 的 `result_json` 为主，返回 `score / objective_total / answered_count / correct_count / items / time_spent / completed_at / via`。`via`（手动/到点）需要在 `complete_session` 时传入或写入 config。

**验收**：交卷后 `GET /exams/history` 立刻多一条；报告字段与列表数值一致。

### A4. 模考得分率的两套口径要分开返回

**现状**：`grading.py:7-11` 的 `grade_report` 用 `score_ratio` 求和再减负分，`practice_service.py:466-468` 的 `accuracy` 用 `correct_count / objective_total`。两者分母不同（前者满分、后者总客观题），但报告里只有一个 `accuracy`，「得分率」和「已答正确率」在界面上容易被读成同一个数。

**原型语义**：报告分列两个数——得分率 = 客观题得分 ÷ 客观题满分（未作答按 0 计但占满分）；已答正确率 = 答对的已答客观题 ÷ 已答客观题。

**建议改法**：report 里补 `score_rate`（`score / objective_total`）与 `answered_accuracy`（`correct_count / answered_count`），保留 `accuracy` 作为兼容字段并加注释说明它是哪一个。

**验收**：两个数在「只答一半」的场景下不同；前端不再需要自己算。

### A5. 薄弱题不应该被映射成 FSRS 到期

**现状**：`frontend/src/views/ReviewView.vue:430` 把 `weak` 页签映射到 `REVIEW_SOURCE_TABS` 的 `weak: 'all'`，而到期队列 `list_due_reviews` 在 SQL 里 `w.question_id IS NOT NULL` 就直接算到期（`practice_repository.py:930` 附近）。

**原型语义**：薄弱是你自己的标记，带卡但不等于今天到期；它只在 `due_at` 到了才进「待复习」，否则只出现在「薄弱」页签。

**建议改法**：`list_due_reviews` 去掉 `w.question_id IS NOT NULL` 这个或条件，只保留 `due_at <= now`，薄弱与否由前端标签表达；`mark_weak` 建卡的 `due_at` 用 `CURRENT_TIMESTAMP` 是否合适需要产品确认（原型里标薄弱当天的卡是到期状态，所以会进今天队列）。

**验收**：标薄弱后不进「待复习」直到到期；「薄弱」页签能看到它。

### A6. 「不再练习此题」的措辞与语义统一

**现状**：接口叫 `kills`，前端文案是「删除」（`PracticeViewV1.vue:45` 用 `trash` 图标 + `ep.practice.kill`），而实际语义是「从推荐与复习队列移出、可恢复」。正式版还会因为「在淘汰队列里答错」自动恢复（`practice_service.py:380`，`save_attempt` 的 `inElimination` 分支）。

**原型语义**：统一叫「不再练习此题 / 已排除题目 / 恢复练习」，不用「删除」；恢复入口固定放在「复习 · 已排除」。

**建议改法**：只改文案与图标（`flag` 或 `minus`），不改表结构；`kill_records` 保留。前端所有入口统一措辞。

**验收**：产品里再也搜不到把排除叫「删除」的字符串。

---

## B. 建议（不改也能跑，但原型会缺能力）

### B1. 今日队列的服务端聚合

**现状**：`GET /learning/plan`（`api/routes/learning.py:23`）与 `/learning/recommendations`（`:41`）都能出推荐，但两者口径不同，前端要自己合并「到期 + 错题 + 薄弱 + 新题」并去重。

**建议**：新增 `GET /today?minutes=30&new_limit=20`，服务端返回一份去重后的有序队列（原因标签 + 估算分钟 + 截断前总数）。理由：目前的 `new_ratio` 参数是比例而非上限，前端无法准确实现「每日新题上限」。

### B2. 每日预算与「新题上限」需要独立字段

**现状**：`minutes_per_day` 与 `questions_per_day` 都在 plan 参数里，但 `new_ratio` 是浮点比例（`learning.py:36`）。

**建议**：新增 `new_limit_per_day`（整数，0 表示不主动加新题），推荐接口支持它；预算只截断推荐量，不改变任何学习记录（原型已按此实现）。

### B3. 考试记录的「交卷方式」

**现状**：`complete_session` 没有「是否到点自动交卷」的信息，`practice_sessions` 也没有对应列。

**建议**：在 `config_json` 里记 `auto_submit: true`，或在 sessions 表加 `finish_reason` 列（migration 7）。前端目前靠这个字段区分「手动」与「到点」。

### B4. 题目版本快照与历史作答

**现状**：`question_versions` 已有版本号；`answer_attempts` 存 `question_version_id`，所以「按当时版本判分」在数据上是成立的，但接口没有回读历史版本内容的能力。

**建议**：`GET /questions/{id}/versions` 返回版本列表与摘要；报告里逐题明细带上 `question_version_id`，便于解释「为什么这条历史判分和现在看到的不一样」。

### B5. 导入的「取消即零写入」

**现状**：导入是否分步落库需要看导入服务实现；原型已按「取消 = 零写入」设计。

**建议**：确认导入在单事务内完成，中途取消不落任何行；返回 `added / duplicated / failed` 三个计数，「重复题策略」在响应里明确回显实际执行了哪一种。

### B6. 实例管理的审计与「最后一个管理员」

**现状**：账号管理接口存在，但没有看到「最后一个管理员不可禁用/降级」的服务端约束。

**建议**：在服务端加这条约束（前端提示只是提示，不能作为唯一防线）；密码重置返回一次性明文，且记录 `PASSWORD_RESET` 事件。

---

## C. 可选（有更好，没有不影响这版原型）

- **C1** 学习档案按天正确率接口：原型在前端用 `state.history` 现算；正式版建议 `GET /learning/trends` 增加 `daily` 数组，并明确「无作答的日期不返回，而不是返回 0」。
- **C2** 题库成员来自实例账号：原型把成员表接到同一份用户列表；正式版确认 `question_bank_members` 与用户表的关系，并提供「可添加的账号」查询。
- **C3** AI 配置的连通性测试：原型只做字段校验；正式版建议 `POST /ai/test` 由后端代理一次最小请求，绝不把密钥回传前端。
- **C4** CSV 导出的列定义：原型导出「题干,题型,选项,答案,解析,章节,标签,难度」；正式版若能对齐导入模板，往返不会丢字段。

---

## D. 数据模型上的一处冲突（需要产品拍板）

原型里「是否纳入学习记录」关闭后，报告仍可回看，但错题与复习计划不变。正式后端的 `record_mistakes` 同时控制 `learning_records`、`mistake_records` 与 FSRS 建卡（`save_attempt` 的 `record_mistakes` 分支），三者被绑在一起。

如果产品希望「不纳入记录」只影响错题与复习、但仍把这次作答计入累计作答次数，就需要把「写 attempt」「写 learning_record」「建卡」拆成三个独立的开关。目前原型按「三者一起不动」实现（更简单也更可解释），如果要拆，请明确。

---

## E. 本轮未触碰的东西

- 没有修改 `backend/` 与 `frontend/` 下任何文件。
- 没有新增迁移、接口或测试。
- 原型里的种子数据（`assets/domain.js`）是演示数据，界面用「示例数据 · 交互原型」标注，不冒充真实历史。
