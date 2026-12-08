# 决策与演进时间线 (DECISIONS.md)

> 本文档用于以微日志（Lightweight ADR）的形式记录项目的重大架构调整、需求变更及背后的原因。
> **目的**：防止数周或数月后遗忘“当初为什么把那个逻辑改成这样”，杜绝需求反复横跳。

---

## 变更记录模板格式
```markdown
### [YYYY-MM-DD] [变更标题]
- **触发背景**：用户反馈 / 性能瓶颈 / 测试异常
- **核心决策**：将原本的 XXX 规则改为 YYY
- **对应 SPEC 章节**：SPEC.md 第 X.X 节
- **影响范围**：[列出涉及的模块或文件]
```

---

### [2026-12-09] P4 正式融合 Phase 3：模考域完整接入（时间权威、试卷冻结、单一终态入口）

- **触发背景**：P4 正式闭环验收发现模考域仍有三类结构性缺口。①**时间没有服务端权威**：限时只由前端 `time_limit` 倒计时推算，服务端不持久化截止时间，也没有宽限与自动收集；关掉页面就不会交卷，改本机时钟或晚到的答案能直接落库。②**"固定版本"被当成了"冻结试卷"**：会话只记住题目版本号，章节归属、标签、难度、各节实际题量与分值、fallback 来源、计分规则、是否记录学习都没有进快照；预览与开卷不是同一次组卷，开卷时的实际试卷可能与用户确认的规则不同。③**交卷不是单一入口**：`complete_session()` 曾用"是否已存在 Attempt"来判断是否跳过错题写入，而模考作答又会在单题提交时推进学习/FSRS——同一道题可能被练习与模考各结算一次，顺序和快照不一致。此外 CR-25/CR-26 要求删除"他人模考期间锁定题库/脱敏全库"的旧机制。
- **核心决策**：
  1. **服务端持有硬截止（BR-311 / ST-302 / CR-31）**：迁移 26 给 `practice_sessions` 增加 `deadline_at / grace_seconds / submitted_via / settled_at`。限时模考在开卷事务内写入 `deadline_at = created_at + time_limit`，`grace_seconds` 默认 60 且可由请求覆盖；`is_expired` 永远由时间派生，不落库。三阶段时间线：作答窗口 → 宽限（只接受"截止前产生"的答案，`answered_at` 是客户端证据而非可信服务器时间）→ 收集（服务端按已持有的答案定稿）。**不限时模考**在开卷时显式标记 `time_limit_mode="untimed"` 且 `deadline_at = NULL`；它没有倒计时、没有宽限、不会自动交卷，只在 30 天无活动后失效且仍需用户显式交卷或放弃。**历史 NULL 行不等于不限时**：迁移 26 只对"仍活跃且 `time_limit > 0`"的旧限时模考回填截止时间；已完成的旧行保持 NULL，不伪造历史时间。
  2. **预览与开卷共用同一次组卷，并把指纹带进开卷（BR-309 / BR-310 / F02）**：`preview_session` 与 `start_session` 共用 `_plan_session`，预览返回 `blueprint_version / sections / fallback_count / fallback_reasons / objective_full_score / paper_full_score / fingerprint`。指纹是 `[(question_id, version_id, points, section_index, fallback)]` 的 sha256；开卷必须带上 `expected_fingerprint`，不一致返回 **409 `PAPER_CHANGED` + 最新预览**，客户端必须重新确认后才能开卷，绝不静默改变题型配比与分值。组卷短fallback 默认允许（BR-310），但每一节都回报"期望/实际匹配/从剩余候选补齐"及原因；只有显式 `allow_fallback: false` 才拒绝开卷，且永不突破用户显式 Scope 去凑数。
  3. **冻结的是整张试卷，不只是版本号（F02）**：`questions_json` 的每一行都带 `points / section_index / section_name / negative_mark / floor_zero / fallback / fallback_reason`，会话 `config_json` 同时冻结 `blueprint` 与 `blueprint_version`。报告完全由这份快照重建，因此源题在考中被编辑、章节迁移、标签改写、版本冲突被采纳都不会改变本场试卷；`test_issue_57_consistency.py` 用"编辑/合并/采纳前后 `questions_json` 逐字相等"证明这一点。
  4. **单一终态入口，一个写事务（F01 / F03 / BR-307 / BR-313）**：`complete_session()` 是唯一交卷入口，`manual`、`auto_deadline`、`expired_server_answers`、读路径的惰性收集与后台 `sweep_expired_exams` 全部走它。事务内依次：状态守卫（已放弃不可完成、已完成直接返回持久化报告）→ 读取唯一最终答案源 `answers_json`（不再用"是否存在 Attempt"推断）→ 评分 → 写 Attempt → 学习结算 → FSRS 结算 → 报告落库 → 终态更新。重复提交返回同一份报告（幂等）；已放弃的会话不能被完成；拿到写锁后重新校验状态与截止时间。**学习只在交卷时结算一次**：模考作答只改答案，不推进学习；一题只按本场最终有效答案结算；`record_mistakes=false` 时仍记分与 Attempt，但学习写入为零；旧 EXAM Attempt/记录原样保留，不做粗放删除或二次结算。
  5. **闭卷只作用于本场会话（CR-25 / CR-26）**：删除"他人模考期间锁定题库/拒绝编辑/全库脱敏"的旧机制——它既与"试卷是冻结快照"矛盾，也把普通学习工具变成了多人竞争资源。题库详情、题目列表、版本历史、错题列表、无关练习会话都不再因某场模考而脱敏；本场会话自身在交卷前不返回 `answer/explanation/correctness`。前端相应的锁徽标与 `locked_by_active_exam` 判断一并删除。
  6. **历史数据只补可证明的部分**：迁移 26 不为已完成会话补造截止时间或提交来源；对"仍活跃且已写入过 `answer_attempts`"的旧模考，`settled_at` 标记为 `UNKNOWN_LEGACY`——无法证明旧学习结算是否完整，因此交卷时**不自动补写**学习，只按当前答案评分并生成报告，宁可不补也不重复结算。报告一旦写成不再重写。
  7. **测试契约逐条登记**：本阶段合法改写的既有断言（旧锁 403→200、`locked_by_active_exam`/`has_active_exam` 断言改为"字段不存在"、模考中脱敏改为"仅会话闭卷"、`UNANSWERED`→`UNGRADED`、读路径惰性收集后 `is_completed` 为真、错题只在交卷后写入）全部按"文件 + 删除断言 + 替换断言"登记在 `tests/approved_test_changes.json`，逐条附原因，无整文件放行。
  8. **浏览器验收同步到新契约，并补回冻结行的 `version_number`**：`browser_e2e.test.js` 第 11 项原先验证的是已删除的"他人模考期间锁定题库"（403 + 阻塞离线队列），现改为证明替代契约——他人考试进行中题目仍可编辑（200）、离线暂存编辑正常同步、只有该场会话自身隐藏 `answer/explanation`、六个版本全部保留。`bank_manage_e2e.test.js` 的"Active Exam Lock"段落同样改写为：管理页无锁提示、题目无锁标签、编辑框保持可用且保存成功，闭卷只在该场会话内生效。第 15 项把移动端模考流程固定在 375px，并在 1440px 验证"确认服务端预览试卷"弹窗的布局。随之登记的 14 条断言变更见 `tests/approved_test_changes.json`。同时发现 F02 的 `_freeze_question_ref()` 漏掉了 `version_number`，练习/模考会话里的题目因此拿不到乐观并发基线，题目编辑器会把 `base_version_number` 作为 `undefined` 丢弃（离线队列里也能看到）；冻结行补上该字段，`_snapshot_questions()` 一并映射，旧快照仍保持 `None`，不伪造历史版本号。
- **对应 SPEC 章节**：`docs/product-spec/30-模考域.md` BR-307/308/309/310/311/312/313/313.1/314、CR-25/CR-26/CR-31、ST-302/ST-303、FN-301/303/305/306/307/308/309；CORE-INVARIANTS I12（会话身份与冲突）。
- **影响范围**：`backend/app/domain/exams/{blueprint,grading,timing(新)}.py`、`backend/app/application/practice_service.py`、`backend/app/api/routes/{exams,practice}.py`、`backend/app/infrastructure/db/{connection.py,repositories/{practice_repository,bank_repository,question_repository}.py}`、`backend/app/main.py`、`frontend/tests/browser_e2e.test.js`、`frontend/tests/bank_manage_e2e.test.js`、`tests/{test_adversarial_review_fixes,test_bank_batch_operations,test_bank_management_completion,test_issue_57_consistency,test_p4_learning_sequence_integrity,test_pr90_learning_state_integrity,test_question_bank_content_management,test_remediation_batch1,test_v1_architecture}.py`、`tests/approved_test_changes.json`。

### [2026-12-08] 空白门禁与 CI 同判据；陈旧登记按门禁自身规则清理

- **触发背景**：PR #100 的 `5d51e59` 上 `Whitespace & Guard Checks` 变红，本地 `python scripts/verify.py full` 全绿。两个独立缺口：①`scripts/check_whitespace.py` 在测试前先 `rstrip("\r\n")`，结构上永远看不到 CRLF，而 CI 的第二步 `git diff --check <base> <head>` 把新增行行尾的 `\r` 判为 trailing whitespace——本地判据比 CI 弱，于是"全绿"没有任何保证力。②CRLF 修好后，同一 job 的第二步 `guard_test_tampering.py --base --head` 以 PR 区间模式报出 8 条陈旧登记：它们的变更落在 PR #99（现在是 base），或 `brush_home_domain.test.js` 在本 PR 中是**新增文件**（整文件 `A`），区间内没有可匹配的删除行。本地门禁默认只跑 `git diff HEAD`，按脚本自身注释"只有 PR 区间才能判定陈旧"，所以本地同样看不到。
- **核心决策**：
  1. **本地空白门禁与 CI 对齐**：`check_whitespace.py` 对每个已修改/未跟踪文件按字节检出 `\r\n` 并计为一个错误，提示改存 LF。这不是"更严的额外规则"，而是把 CI 已经执行的 `git diff --check` 判据前移到本地，使本地全绿重新具备保证力。正文中作为字面出现的孤立 `\r`（如 `DECISIONS.md` 第 733 行）不误报——只按 `\r\n` 序列判定。
  2. **陈旧登记只删不改**：门禁的契约是"登记项必须在本次差异中命中一次真实的断言删除"。8 条已失效的登记直接删除，不改成更宽松的匹配、不整文件放行——删除只收紧白名单，保留则白名单长期漂移且门禁对它们的约束形同虚设。删除后 PR 区间模式精确匹配剩余 5 条（`use_start_study.test.js` 两条、`test_v1_sync.py` 三条），与 §10 记录一致。
  3. **红绿自证**：新增 `WhitespaceGateTest` 四条（CRLF 必红、LF 必绿、行尾空格仍红、正文孤立 `\r` 不误报），`check_whitespace.py` 改完后自身立即被新规则抓出（该脚本当时正是 CRLF），随后规范化为 LF。
- **对应 SPEC 章节**：TESTING.md 第 7 条（门禁即证据）、`.github/workflows/ci.yml` 的 `quality-and-guards` job。
- **影响范围**：`scripts/check_whitespace.py`、`tests/test_guard_checks.py`、`tests/approved_test_changes.json`、`tests/test_p4_scope_sessions.py`、`frontend/tests/capture_p4_practice_loop.mjs`、`frontend/tests/components/practice_preferences.test.js`（三者仅换行规范化，无逻辑变更）。

### [2026-12-08] P4 正式融合 Phase 2：会话冲突归服务端、due/weak/mistakes 三个集合、预览与开卷同源

- **触发背景**：P4 正式闭环验收暴露了四处"前端说得通、后端不成立"的缺口。①**CR-14**：连续两次同模式 `PRACTICE` 开始都返回 201，数据库里留下两条活跃会话——冲突判定只存在于前端开始面板，绕过面板（题库工作区、模考中心、复习队列行内开始）或两个请求并发就能双双成功。②**CR-29 / BR-237 / BR-238**：`scope="weak"` 服务端不认识，薄弱视图被映射成"到期"，于是"到期"与"薄弱"返回同一批题；被标记薄弱但未到期的题根本进不了薄弱练习；空复习集合仍允许点开始，再以 400 收场。③配置器的数量来自题库全量，而实际开卷只取 due/weak/mistakes 的子集，预览数字与真实试卷长期不一致。④会话配置有三种写法（只存 `bank_ids`、额外 `record_mistakes`、未筛选时 `scope` 存字符串 `"all"`），历史报告的范围标签因 `reportScopeLabel` 只处理对象而静默变空。
- **核心决策**：
  1. **同模式冲突由服务端在写事务内裁决（CR-14 / I12）**：`practice_repository.create_session_unless_conflict` 在 `transaction()` 内先 `BEGIN IMMEDIATE` 再查活跃会话再插入；SQLite 的写锁使两个并发创建者串行化，后到者看到先到者的行并返回 `(None, active_rows)`，不存在"先查后写"的窗口。判定依据是**模式家族**而非 `scopeKey`：`PRACTICE` 与历史别名 `ALL` 同族，`EXAM`、`MISTAKE`、`FSRS`、`ELIMINATION` 各自成族，未知模式只与自身冲突。**练习与模考可以并存**，已结束/已放弃的会话（`is_completed = 1`）不阻塞，查询按 `user_id` 过滤。冲突返回结构化 **409** `{"code": "SESSION_ACTIVE_CONFLICT", "sessions": [...]}`，客户端凭它直接给出"继续 / 结束并新建 / 取消"，无需二次往返。所有创建入口共用这一道门：练习开始、复习队列的单题 FSRS、模考中心与首页的模考开始、复习队列的行内开始。
  2. **"放弃全部"分支删除而不是修复（GAP-205）**：前端 `abandonAllSessions` 与 `coversEveryMode` 删除。冲突既然按模式家族裁决，跨模式批量放弃永远不可达；保留它只会在未来被误接上，从而在开始一次练习时顺手丢弃正在进行的模考。"结束并新建"改为按 id 逐个放弃冲突会话，绝不触碰其他模式。
  3. **due / weak / mistakes 是三个不同的集合，按 SPEC 原文定义（BR-237 / BR-238 / CR-29）**：**到期是卡片属性**——`due_at <= now` 且未被斩杀、未被归档、仍有题库访问权，与是否错题、是否薄弱无关；仓储的 `list_due_reviews` 因此去掉了原先"错题 ∧ 未清除"与"薄弱标记"的合取。**错题**是全部未清除错题（不看是否到期）；**薄弱**是全部显式标记薄弱的题（含未到期），有独立仓储查询 `list_weak_questions`。薄弱视图按普通练习（`PRACTICE`）开始，不是 FSRS 专项——FSRS 专项的候选集只含到期卡片（BR-210），未到期的薄弱题若按 FSRS 开卷就会"开始即空"。`backend/app/domain/learning/preset.py` 把预设到候选家族的映射收敛为一张表（`FSRS→due`、`MISTAKE→mistakes`、`ELIMINATION→killed`，显式 `preset` 优先），模式不再隐含候选集。
  4. **合并队列行只含薄弱原因时按 `PRACTICE` 开始（BR-238 的解释性收口）**：BR-238 的字面规则是"主因为薄弱或巩固 → FSRS"，但它描述的是**到期视图里的队列行**；`all` 合并队列会列出未到期的薄弱题，这些题不在到期集合内，按 FSRS 开卷必然落空。因此 `queueStartMode` 规定：含 `due` → `FSRS`，含 `mistakes` → `MISTAKE`，仅 `weak` → `PRACTICE`，`killed` → `ELIMINATION`。这与薄弱**视图**的规则一致，是对 BR-238 队列行规则的必要澄清，不是对它的否定。
  5. **预览与开卷共用同一个候选集构造器**：`practice_service._plan_session` 是唯一构造"本次会话候选集"的地方（题库范围 → 预设家族集合 → 显式筛选交集 → 截断）。新增 `POST /api/v1/practice/sessions/preview`，返回 `{mode, preset, family, count, selected_count, scope, available}`，**永不创建会话、永不报空集错误**。配置器的数字只来自这个接口，前端不再自行统计题库；`count` 是筛选后的真实候选数，`selected_count` 是应用 `total_questions` 截断后实际开卷的数量，两者都由同一函数产出，因此预览与开卷不可能不一致。预览失败时开始按钮禁用并显示"暂时无法统计范围"，绝不回退成题库全量数字。**"尚未统计"与"空范围"在界面上必须可区分**：配置器打开时先拉章节/标签选项，这段网络等待本身就不能被渲染成结果，因此 `PracticeSetupDialog.ensureData` 在 `await ensureOptions()` **之前**置位 `previewing`，摘要显示"统计中"而不是「范围内共 0 题」。否则一个非空题库会先被显示成空范围、并连带禁用开始按钮，用户看到的是"没有题目"而不是"还没算完"。
  6. **显式筛选与预设取交集，空集不静默放大**：`config` 里的 `chapters/tags/types/difficulties` 是对预设候选集的**收窄**，不是替换；`question_ids` 同样是收窄白名单，集合外的 id 静默丢弃。空集语义与既有 P4 Scope 规则一致：有显式筛选却无题 → 422「当前筛选条件下没有符合条件的题目」；预设家族本身为空（薄弱/错题/斩杀/到期全空）、题库为空、或 `question_ids` 交集为空 → 400「当前题库没有符合条件的题目」。任何情况下都不回退到整库。
  7. **会话配置只有一种规范结构**：`session_config = {bank_ids: [...], preset: <规范预设>, scope: <四键筛选字典 或 {}>, record_mistakes?: bool}`。`bank_ids` 恒为数组；未筛选时 `scope` 是 `{}`（"没有显式筛选"），不是字符串也不是四个空数组的伪对象；`preset` 由 `canonical_preset(mode, config)` 规范化，因此旧客户端发来的 `scope: "weak"` 落库后仍是 `preset: "weak"`。`record_mistakes` 仅在请求显式给出时写入（背诵不记错题）。**历史兼容**：读取端 `_report_scope` 对旧行（`scope` 为字符串或缺失）一律按"无显式筛选"解释并返回四键字典，因此历史报告的范围标签显示「全部题目」而不是空白；已结束会话的 `report` 在完成时固化，之后重写 `config_json` 不会改写历史报告。
  8. **测试契约变更逐条登记**：薄弱预设由 `FSRS` 改为 `PRACTICE`（`brush_home_domain.test.js`）、结束并新建改为按 id 放弃且断言从不调用批量放弃（`use_start_study.test.js` 两条），均在 `tests/approved_test_changes.json` 中按"文件 + 删除断言 + 替换断言"登记；`test_v1_sync.py` 的三条活跃会话数量断言随 CR-14 一并改写。`frontend/src/domain/scopeFilters.js` 的 `questionInScope` / `countInScope` 已无生产调用方，仅被其单测引用：**暂不删除**，保留为纯函数并在此登记其"不再参与最终业务计数"的地位——最终计数只能来自服务端预览，前端不得再以此推断数量；待配置器彻底移除题库统计需求后统一清理。
- **对应 SPEC 章节**：`docs/product-spec/20-学习域.md` CR-14、CR-29、BR-210、BR-237、BR-238、BR-239/240、GAP-203、GAP-205；CORE-INVARIANTS I12（会话身份与冲突）。
- **影响范围**：`backend/app/domain/learning/{preset,session_mode}.py`（新）、`backend/app/application/practice_service.py`、`backend/app/infrastructure/db/repositories/practice_repository.py`、`backend/app/api/routes/{practice,exams,mistakes}.py`、`backend/app/main.py`、`frontend/src/{api/practice.js,composables/useStartStudy.js,domain/brushHome.js,components/PracticeSetupDialog.vue,views/{ReviewView,ExamCenterView,HomeView}.vue}`、`frontend/src/locales/*`、`tests/{test_p4_session_conflict（新）,test_p4_review_sets（新）,test_v1_sync,test_exam_closure}.py`、`tests/approved_test_changes.json`、`frontend/tests/components/{brush_home_domain,use_start_study,practice_preferences,exam_center_view}.test.js`。

### [2026-12-07] P4 正式融合 Phase 1：历史作答不可变、CurrentAdjudication 落库、复习重算基于真实历史

- **触发背景**：P4 冻结基线（PR #98，`8dce88c`）把"题目版本 / 作答事实 / 当前判定 / 学习状态"确定为四个独立概念。正式代码里 `PUT /questions/{id}` 仍接受 `regrade_history` / `apply_fsrs`，会直接把历史 `answer_attempts.correctness` 改写成新答案下的结果——这正是 SPEC 与 CORE-INVARIANTS I2 禁止的"用今天的答案回写过去"。历史报告因此也不再是当时的事实。此外旧逻辑按编辑者 `user_id` 过滤作答，而改题的编辑者通常没有自己的作答，导致"改答案后刷新"实际什么都不做。
- **核心决策**：
  1. **Attempt 是不可变历史事实**：新增 `evaluator_at_time`、`session_mode`、`history_provenance` 三列（迁移 24）。任何改题路径都不再触碰 `answer_attempts` 的判分列；旧请求字段 `regrade_history` / `apply_fsrs` 仅为线上兼容被接受但显式忽略（`create_next_version` 中注明），不再产生任何副作用。
  2. **CurrentAdjudication 独立落库**：迁移 24 新建 `current_adjudications`（`attempt_id` 主键 → `answer_attempts` ON DELETE CASCADE，含 `based_on_question_version_id`、`current_correctness`、`current_score_ratio`、`previous_correctness_at_time`、`reason`、`adjudicated_at`）。当前判定只写这张表，绝不回填 `answer_attempts.correct`。
  3. **旧 `regrade_question_history` / `_execute_regrade_on_conn` 删除，替换为 `refresh_learning_state`**：新端点 `POST /questions/{id}/refresh-learning-state`，请求必须携带 `expected_question_version_id`（编辑刚创建的版本）与可选的 `apply_fsrs`（默认不重算复习计划）。返回布尔量 `evaluated_any_attempts` / `changed_adjudications` / `wrong_state_changed` / `incompatible_evidence` / `missing_historical_evidence`，以及 `fsrs_status`（`not_requested` / `completed` / `partial` / `refused` / `not_applicable`）/ `fsrs_replayed` / `fsrs_refused_reason`。响应不含任何学习者数量或身份。
  4. **刷新按题目跨学习者重算，但读取路径永远只见自己（返修 §2）**：`refresh_learning_state` 仍由 ADMIN/EDITOR 触发，遍历该题所有学习者的历史作答并分别写各自的 CurrentAdjudication、错题状态与 FSRS 卡片；但 `GET /questions/{id}/current-adjudications` 一律以当前登录用户过滤（`ca.user_id = ?`），**编辑者也不能读取他人的个人学习数据**，不存在 editor-sees-all 分支。失去题库访问权不会删除历史学习资产，只是不能再经该题读取。
  5. **学习状态由"有效正确性序列"确定性重算**：有当前判定时用 `current_correctness`，否则用作答时判定；连续答对 ≥2 清除当前错题，INCORRECT/PARTIAL 重置并累加。**证据资格先于判定**：`record_mistakes=False` 的会话（策略在开始时冻结，见决策 9）直接跳过，既不产生当前判定也不触碰学习状态。整个过程只 upsert `learning_records` / `mistake_records`，不读也不改历史作答。
  6. **只有可证明兼容的历史证据才会被重新判分（返修 §3）**：`backend/app/domain/learning/version_compatibility.py` 对每条作答统一裁决——历史版本必须存在；主观题（ESSAY / SHORT_ANSWER / SUBJECTIVE）任一侧都不重判；题型必须相同；题干空白归一化后必须相同；历史选项必须按内容一一映射到当前选项（同键换内容视为替换，无法映射即 `options_changed`）；答案 token 映射失败即 `ambiguous_historical_answer`。任何一项不满足都记为不兼容证据：不伪造当前判定、不改写作答、不静默清空既有学习状态；既有判定仍然保留其原 `based_on_question_version_id`，不会伪装成基于最新版本。`missing_historical_version` / `historical_evidence_untrusted` 单独归入 `missing_historical_evidence`。先做"能否安全转换"的判断，转换成功后再用同一 `score_answer` 计算 MULTI 的 PARTIAL/score_ratio。
  7. **FSRS 重放只用真实时间，且逐条校验证据（返修 §6）**：起点取序列第一条作答的 `card_snapshot_json`，`elapsed = Tn − previous_review_time`，**从不以"今天"替代历史时间**；顺序按解析后的真实时间排序，而不是字符串字典序。参与重放的**每一条**作答都必须通过：可解析的提交时间、结构合法且含 `state`/`stability`/`difficulty` 的快照（`{}`、`invalid-json`、缺键、非法数值一律拒绝，绝不用默认值伪造前置基准）、合法评级 1–4、可由会话证明的记录策略、与历史题型兼容。任何一条不通过则整次重放被拒绝，卡片逐字节不变，返回稳定原因（`no_attempts` / `missing_attempt_time` / `missing_card_snapshot` / `invalid_card_snapshot` / `no_rated_attempts` / `missing_fsrs_rating` / `invalid_fsrs_rating`）；当前错题状态仍按新答案更新。拒绝从不改写用户历史评级。
  8. **版本绑定与事务（返修 §8）**：刷新在同一个 `BEGIN IMMEDIATE` 事务内确认目标版本并写入全部状态。目标版本必须属于该题、不是未解决的冲突分支、且仍是有效（最高）版本；否则返回 `409 stale_question_version`（携带 `expected_question_version_id` / `current_question_version_id`），绝不静默改用新版本。前端在内容保存成功而刷新失败时保留对话框并提供重试（同一版本）或重新加载（过期）两条路径；重复刷新幂等，不重写 `adjudicated_at`、不重复计数。
  9. **考试记录策略在会话开始时冻结（返修 §4）**：`backend/app/domain/learning/recording_policy.py` 统一裁决：会话自身 `config_json` 中显式 `record_mistakes` 优先；否则 EXAM 读取会话开始时钉住的不可变 `exam_blueprints` 行；蓝图缺失/不可读、会话缺失、模式不可判定一律 fail-closed（不参与学习域），绝不假定用户已选择记录。之后修改蓝图不会追溯改变已开始或已结束的考试；`record_mistakes=False` 的模考保留 Attempt 与 Report，但不产生 CurrentAdjudication、LearningRecord、MistakeRecord、FSRS 卡片或学习事件。
  10. **迁移只做可确定的推断，不伪装历史（返修 §5）**：`evaluator_at_time` 记录的是"作答当时由谁评估"（`AUTO_RULE` / `UNGRADED` / `HUMAN`），不是时间戳；历史行回填为 `UNKNOWN_LEGACY`，绝不用 `created_at` 冒充评估者。迁移 24 曾短暂写入 `created_at`，迁移 25 把任何非评估者类型的值规范为 `UNKNOWN_LEGACY`，因此已升级到错误 24 的库也能安全修正。新作答按 `score_answer` 的结果记录 `AUTO_RULE` 或 `UNGRADED`。`session_mode` 从 `practice_sessions` 回填；对存在 `QUESTION_REGRADED` 审计日志（时间 ≥ 作答时间）的旧行标记 `history_provenance='legacy_regrade_suspect'`，该行永不参与安全重判，也不尝试修复数值或把当前题版本当成历史版本。
  11. **测试改写是合法契约变更，不是放宽断言**（`tests/approved_test_changes.json` 逐条登记，门禁精确匹配"文件 + 被删除断言 + 替换断言"，不接受整文件白名单）：`tests/test_v1_architecture.py` 的 EE-006 从"regrade 改写历史"改写为"refresh 只写当前判定"；`tests/test_pr90_learning_state_integrity.py` 的 `RegradeIntegrityTests` 更名为 `LearningStateRefreshIntegrityTests` 并改调新方法，断言（不伪造 FSRS 评分、真实快照重放、`record_mistakes=False` 不产生错题、成员不能提权）逐条保留；`tests/test_adversarial_review_fixes.py` 的 ADV2-002 改为断言成员调用 `refresh_learning_state` 抛 `PermissionError`；`test_bank_management_completion.py` / `test_question_bank_content_management.py` 只删除了已退役的 `"regrade_history": False` 请求字段。新增 `tests/test_p4_phase1_learning_contract.py` 锁定 T4–T7、T9 契约；`tests/test_migration_22_orphan_rows.py` 的版本断言由字面量 `23` 改为 `max(MIGRATIONS)`——迁移 24 落地后它必须继续证明"整条迁移链跑完"，而不是把版本号写死。前端 `frontend/tests/components/question_edit_modal.test.js` 中被替换的三行断言（`expect(payload.regrade_history).toBe(false)`、`.toBe(true)`、`expect(payload.apply_fsrs).toBe(true)`）随之失效：编辑请求已不再携带这两个字段，行为改为"PUT 只建版本 + 勾选后单独调用 `refreshLearningState`"。等价强度由新断言承接——PUT 载荷中两字段为 `undefined`、默认 OFF 时 `refreshLearningState` 不被调用、勾选时以 `{apply_fsrs:false}` 调用一次、只有勾选嵌套项才传 `{apply_fsrs:true}`、拒绝重放时 toast 不得声称已重算复习计划。`practice_view.test.js` 只删除了对未被该视图导入的 `refreshLearningState` 的多余 mock，并同步测试标题。返修又替换了两处 `toEqual({ apply_fsrs: ... })`：刷新请求现在必须同时携带 `expected_question_version_id`，`toEqual` 的严格相等保持不变、只是多了字段；以及 `tests/test_v1_architecture.py` 中读取 `current-adjudications` 的辅助断言——EE-006 原先用**教师**身份读取并预期 1 条，这在 §2 之后是错误的 oracle（教师从未作答），现改为用学生身份读取、断言 `user_id` 为学生本人，并断言教师读到空列表。门禁校验的是 `main..head` 的净差异：凡在最终 diff 中仍表现为"删除断言"的变更，均按"文件 + 删除断言 + 替换断言"登记在 `tests/approved_test_changes.json`；仅发生在 PR 内部（`a35b8da..返修提交`）的断言替换不进入净 diff，因此不登记——登记它们反而会成为门禁要求删除的陈旧条目。红绿变异用例见 `tests/test_guard_checks.py`。
  12. **门禁治理（返修 §10）**：`scripts/guard_test_tampering.py` 不再只检查 `git diff HEAD`（PR 中已提交的删除根本不在 diff 里，门禁形同虚设）。CI 以 `--base <base.sha> --head <head.sha>` 检查真实的提交差异，本地仍默认检查 `HEAD + 工作区`。合法变更经 `scripts/change_registry.py` 从 `tests/approved_test_changes.json` 精确登记；登记了却找不到对应变更的条目会作为陈旧条目报错。断言识别从 `"assert "` 子串改为匹配 `self.assertEqual(...)`、`assert*`、`expect(` 等真实入口，并修正了把 `scripts/guard_test_tampering.py` 自身误当测试文件的问题。登记表 `tests/approved_test_changes.json` 自身也被排除在篡改分析之外：它位于 `tests/` 下、以 JSON 保存批准数据，删除一个陈旧条目会重写形似断言的 `"removed"`/`"added"` 行；而删除条目只会收紧白名单，若反过来把它判为篡改，作者将被迫放宽登记表，与 §10 正好相反。新增红绿用例：已提交的非法删除被抓、未提交的非法修改被抓、明确登记的契约变更通过、同文件内其他未被登记的弱化仍被拒绝、删除陈旧登记本身不算篡改。
- **对应 SPEC 章节**：P4 Frozen 领域模型（Question → QuestionVersion → Attempt → CurrentAdjudication → LearningState → FSRS）；`CAPABILITY-INHERITANCE.md` 的 REPLACE/ADAPT 规则；CORE-INVARIANTS I2（历史作答不可变）。
- **影响范围**：`backend/app/infrastructure/db/connection.py`（迁移 24、25）、`backend/app/infrastructure/db/repositories/{question_repository,practice_repository}.py`、`backend/app/api/routes/questions.py`、`backend/app/application/import_service.py`（取消只在仍有剩余条目时记为 CANCELLED，否则如实报 COMPLETED）、`backend/app/domain/learning/{recording_policy,version_compatibility}.py`（新）、`scripts/{guard_test_tampering,change_registry}.py`、`.github/workflows/ci.yml`、`tests/{test_v1_architecture,test_pr90_learning_state_integrity,test_adversarial_review_fixes,test_bank_management_completion,test_question_bank_content_management,test_guard_checks,test_migration_22_orphan_rows}.py`、`tests/{test_p4_phase1_learning_contract,test_p4_evaluator_at_time,test_p4_learning_evidence_compatibility,test_p4_exam_recording_policy,test_p4_refresh_version_binding,test_p4_fsrs_evidence,test_p4_two_step_rating_boundary}.py`、`tests/approved_test_changes.json`（新）、`frontend/src/{api/questions.js,components/QuestionEditModal.vue,views/BankManageView.vue,views/QuestionPageView.vue,views/PracticeViewV1.vue,locales/*}`、`frontend/tests/components/{question_edit_modal,practice_view}.test.js`、`docs/design-p4/PHASE1-IMPLEMENTATION-MATRIX.md`（新）。

### [2026-12-07] P4 Phase 1 第二轮返修：以"同一用户的完整学习事件序列"为验收单位

- **触发背景**：第二轮审查指出，上一轮修的是单个函数，没有回答"一个学习者的整条事件序列是否被如实对待"。具体有五处：①刷新学习状态时，遇到无法按新答案重新解释的历史作答会 `continue` 掉，再用剩下"兼容"的作答重算，于是历史里的困难证据被过滤、剩余证据看起来完整；②刷新端点的返回是跨用户聚合，编辑者能借此知道某个学习者是否作答、判定是否变化、错题状态是否变化、复习是否重算——个人学习数据泄露给非学习者；③迟到评分只在本会话内找"最新作答"，另一个会话里更晚的作答可能被旧快照回滚；④记录策略对未知非空模式默认放行、配置损坏时回落到默认开启、`bool("false")` 为真；⑤P4 I3 把 FILL 归入主观题族，但判分与版本兼容仍会按客观题自动判分，同一题型存在两套语义。
- **核心决策**：
  1. **不可重新解释但可信的历史作答仍参与当前状态推导**：`refresh_learning_state` 对每个学习者逐条分类——策略排除（`record_mistakes=False`）从不属于学习证据；来源不可信（`history_provenance='legacy_regrade_suspect'`）使该学习者整条序列不参与重算，FSRS 以 `incomplete_evidence` 拒绝；其余"可信但无法按新答案转换"的作答不再被丢弃，而是取既有 CurrentAdjudication 的判定、没有则取作答当时的判定（`_effective_verdict_on_conn`），照常进入序列。过滤掉困难证据会让重算结果假装完整，这条路径被显式排除。
  2. **刷新响应只含调用者本人**：仓储内部仍按学习者分别记账（`per_user`），API 只投影当前登录用户的那一条；编辑者只得知内容修正结果（`question_id`、`based_on_version_number`），个人学习反馈（`evaluated_any_attempts`、`changed_adjudications`、`wrong_state_changed`、`fsrs_status`、`fsrs_refused_reason`）只有学习者本人可读。九个键名保持不变，前端无需改动；审计行也不再携带跨用户的 FSRS 状态。
  3. **"最新作答"按 `(user_id, question_id)` 跨会话判定**：迟到评分不再只看本会话，而是取该用户该题在全部会话中最后写入的作答（按 `rowid`，即真实写入顺序，不受被篡改的 `created_at` 影响）。若卡片在本条作答之后已被复习过（`last_review_at > attempt.created_at`），只记录该条的评分，不重排卡片——旧快照永远不能把更新的卡片回滚。
  4. **记录策略完全 fail-closed**：区分"配置不可读"（`unreadable_session_config`）与"空配置"（无意见，走模式默认）；显式出现但无法解释的 `record_mistakes`（如字符串 `"maybe"`、数字 `0`）判为 `invalid_session_config`，不再回落到默认开启；只有已知模式（`PRACTICE`/`ALL`/`ELIMINATION`/`MISTAKE`/`FSRS`，以及无蓝图时的 `EXAM`）默认记录，未知非空模式一律 `unknown_session_mode` 不记录；损坏的蓝图快照分别返回 `blueprint_unreadable` / `invalid_blueprint_config`。
  5. **FILL 归入主观题族并全链路统一**：`scoring.py`、`version_compatibility.py`、`practice_service.py`、`practice_repository.py`（常量与三处汇总 SQL）、`frontend/src/domain/exam.js` 全部把 FILL 与 ESSAY/SHORT_ANSWER/SUBJECTIVE 同等对待——`answered=true`、`graded=false`、`correct=null`、`evaluator=null`，永不进入错题集、客观正确率或 FSRS，也不会被新答案重判。**已知后果**：`spreadsheet_importer.py` 会把无选项的行、含 `____` 或"填空"的题干识别为 FILL，这些导入题从此为"已作答未判分"，不再自动对答案；这是 I3 的必然结果，不是回归。
  6. **测试契约变更**：`tests/test_v1_architecture.py` 的 EE-006 中，教师调用刷新后的 `evaluated_any_attempts` / `changed_adjudications` / `wrong_state_changed` 三条断言由 `assertTrue` 改为 `assertFalse`。原断言要求编辑者看到他人学习结果，与决策 2 的隐私契约直接冲突；学生本人读到 CORRECT 当前判定的断言保持不变，因此"刷新确实生效"仍被证明，只是不再通过编辑者的眼睛证明。这三条**不登记**到 `tests/approved_test_changes.json`：它们由本 PR 自己的 `a35b8da` 引入，PR 基线 `main..head` 的净差异里只有新增的 `assertFalse`，没有可匹配的删除行；按门禁规则，登记一条没有对应删除的变更即为失效条目，会被正确拒绝（与上一轮"仅在本 PR 内部换掉的断言不登记"同一规则）。新增 `tests/test_p4_learning_sequence_integrity.py` 以整条序列为验收单位，覆盖混合兼容/不兼容序列、来源不可信、跨会话迟到评分、卡片已前进、记录策略 fail-closed 与 FILL 语义。
- **对应 SPEC 章节**：P4 Frozen 领域模型；CORE-INVARIANTS I2（历史作答不可变）、I3（主观题族不参与客观判定）；`DOMAIN-CONTRACT.md` 129–130；`docs/design-p4/PHASE1-IMPLEMENTATION-MATRIX.md` 的 LearningState / FSRS / API 契约行。
- **影响范围**：`backend/app/infrastructure/db/repositories/{question_repository,practice_repository}.py`、`backend/app/domain/learning/{recording_policy,scoring,version_compatibility}.py`、`backend/app/application/practice_service.py`、`backend/app/api/routes/questions.py`、`frontend/src/domain/exam.js`、`frontend/tests/exam.test.js`、`tests/{test_v1_architecture,test_p4_learning_sequence_integrity（新）}.py`、`tests/approved_test_changes.json`、`docs/design-p4/PHASE1-IMPLEMENTATION-MATRIX.md`。

### [2026-11-12] W2-3：退役不可达的旧版组卷 / AI 配置弹窗
- **触发背景**：W1 波次已把智能组卷改为跳转 `/exams`（由考试中心的单一蓝图抽屉编辑），AI 配置改为跳转 `/settings?section=ai`；命令面板也不再有这两项入口。但 `AppLayout.vue` 仍导入并渲染 `BlueprintModal` 与 `AiConfigModal`，`handleSidebarAction` 仍映射 `blueprint` / `ai`。全仓 census 后确认：`easyexam:open-dialog` 只投递 `drafts`（首页 `easyexam:action` 与题库管理页），命令面板只保留 `drafts` 行，键盘监听只有 Escape；没有任何可达 UI 路径能产生 `activeDialog === 'blueprint' | 'ai'`。
- **核心决策**：
  1. **删除两个不可达组件**：`BlueprintModal.vue` 与 `AiConfigModal.vue` 连同 `AppLayout` 的导入、渲染分支和 `blueprint` / `ai` 侧栏动作映射一并移除；`handleSidebarAction` 只保留仍可达的 `drafts`。
  2. **保留 `AiDraftsModal`**：命令面板「AI 智能出题」行、首页 `easyexam:action === 'drafts'`（含 `/?action=drafts`）以及题库管理页「打开草稿」三条路径均可触发，未退役。
  3. **同步清理只被退役组件消费的词典键**：`blueprint.*` 命名空间、`sidebar.blueprint`，以及仅由这两个组件引用的 70 个 `ui.kNNNN` 键；`ep.*` 中同名字符串仍被 `ExamCenterView` / `SettingsView` / `AiDraftsModal` 使用，全部保留。JS 词典与生成 JSON 同步删除并通过 `tests/locale.test.js` 的 deepEqual 平价。
  4. **测试随组件退役（`guard_test_tampering.py` 登记）**：`frontend/tests/components/blueprint_modal.test.js` 测的是已不存在的组件与已被考试中心抽屉取代的 simple/advanced 组卷交互，无法迁移到新编辑器（drawer 的 DOM 与数据模型不同）。因此随组件删除，而非放宽或改写断言；`guard_test_tampering.py` 会把文件删除记为“断言被删除”并告警，按该门禁要求在提交说明与本条登记：这是合法退役，不是为制造成全绿而删测试。
  5. **脚本中的陈旧引用一并清理**：`scan_localized_templates.js` 移除 `AiConfigModal` 白名单项（同名 URL/密钥占位串在 `SettingsView` 仍被使用）；`verify_and_capture_ui.mjs` 删除已失效的 `.sidebar-nav-item.sub:has-text("智能组卷")` 截图步骤及复制映射。
- **对应 SPEC 章节**：SPEC.md 前端信息架构（考试中心为唯一组卷编辑器；AI 配置归属设置页）。
- **影响范围**：`frontend/src/layouts/AppLayout.vue`, `frontend/src/components/{BlueprintModal,AiConfigModal}.vue`（删除）, `frontend/tests/components/blueprint_modal.test.js`（删除）, `frontend/src/locales/{en-US,zh-CN}.{js,json}`, `frontend/src/locales/{ui-en-US,ui-zh-CN}.js`, `frontend/scripts/{scan_localized_templates.js,verify_and_capture_ui.mjs}`, `DECISIONS.md`。

### [2026-11-12] W2-2：页面级对话框迁移到 AppDialog，并保留 NotesView 双重守卫互不干扰
- **触发背景**：`新建笔记`、`新建题库`、首页 `创建题库` 与刷题页 `退出练习` 四个对话框各自在 backdrop 上绑定 `keydown.esc`，Escape 只在焦点恰好位于遮罩内时生效；打开时也不移动焦点。W1-2 已为笔记阅读器加入未保存守卫，若直接迁移，create 对话框的 Escape 会继续冒泡到 reader 的 window 监听，误触发关闭/未保存提示。
- **核心决策**：
  1. **统一使用 `AppDialog`**：四个对话框改为共享组件，Escape 由 document capture 监听处理，打开后焦点进入首个字段（刷题页为「继续练习」），Tab 循环限制在面板内，关闭时焦点回到触发按钮。
  2. **保留刷题页退出策略**：遮罩点击与 Escape 仍表示「取消退出」，不静默放弃作答；确认按钮才真正保存并退出。
  3. **双重守卫显式隔离**：`NotesView` 的 reader keydown 监听在 `event.defaultPrevented` 时直接返回。`AppDialog` 已在 capture 阶段 `preventDefault`，因此关闭 create 对话框不会同时关闭 reader 或弹出未保存提示；打开 create 对话框也不经过 reader 的守卫路径。
  4. **测试选择器按新标记更新（非弱化断言）**：`browser_e2e.test.js` 的题库创建对话框选择器由 `.exam-setup-dialog` 改为 `[data-testid="bank-create-dialog"]`，退出确认的取消按钮由 `.dialog-actions .btn` 改为 `.exit-actions .btn`。两者都是因为对话框根节点已迁移到 `AppDialog` 的 `.app-dialog-panel`，原类名不再描述真实结构；断言强度与操作语义不变。笔记创建对话框仍保留 `library-dialog` 类，既有 E2E 选择器无需改动。
- **对应 SPEC 章节**：SPEC.md 前端交互与可访问性规范。
- **影响范围**：`frontend/src/views/NotesView.vue`, `frontend/src/views/BanksView.vue`, `frontend/src/views/HomeView.vue`, `frontend/src/views/PracticeViewV1.vue`, `frontend/tests/browser_e2e.test.js`, `frontend/tests/components/{notes_view,banks_view,home_view,practice_view}.test.js`, `DECISIONS.md`。

### [2026-10-23] Issue #11：fnOS 物理验收测试入口按真实 API/UI 契约重写
- **触发背景**：`tests/test_remote_fnos_e2e.py` 与 `frontend/tests/physical_fnos_browser_e2e.mjs` 基于历史 API（无 `/api/v1` 前缀、无 Bearer 认证）与旧版扁平导航（`button:has-text("导入题目")` 等）编写，在真实 fnOS 上必然失败或整包 skip；同时脚本写死了 NAS 地址、Chrome 安装路径和默认测试密码。Issue #11 要求在不改业务功能、不建 CI 物理门禁的前提下，让这两个入口在真实 fnOS 上可执行并完成一次核心链路验收。
- **核心决策**：
  1. **测试入口对齐真实现行契约，而非回退产品**：API 入口改用 `/api/v1` 与注册/登录后的 Bearer Token；浏览器入口改用侧边栏导航（导入题库 / 错题攻克 / 复习中心）、真实交卷与返回按钮文案、注册页双密码字段。
  2. **环境参数显式化**：`FNOS_BASE_URL` 变为必填（缺省即 `SkipTest` / exit 2），不再回退到某个固定内网地址；`CHROME_PATH` 改为可选，缺省使用 Playwright 自带 Chromium；测试密码默认每次运行生成，不再假设固定的 `Password123!`。
  3. **重启持久性拆为两阶段**：`FNOS_E2E_PHASE=chain` 建数据并写状态文件，运维在 NAS 上执行 `cmd/main stop/start` 后，`FNOS_E2E_PHASE=post-restart` 用同一账号复验题库、题目、错题与已提交模考报告；不引入自托管 Runner 或排班。（两个阶段都必须同时带 `FNOS_E2E_EXPECTED_SHA`，见下方 2026-10-26 条目；缺该变量时 `test_01` / `test_03` 会直接失败而不是 skip。）
  4. **不把已修复缺陷写成新断言**：部署镜像 `1.0.19`（分支 `1797a03`）上 `/auth/me` 仍泄露 `password_hash`、JUDGE 选项未归一化；这两项在 `main` 已由 #61 修复。本次物理链路改用 SINGLE + MULTI，不为此修改业务代码，缺陷作为部署漂移在 PR 中报告。
  5. **断言强度不降低**：旧健康检查断言被保留为 `self.health.get("status") == "ok"`；`guard_test_tampering.py` 因断言行重排会告警，按该门禁要求在此登记：这是合法测试契约重写（旧测试从未执行过），不是放宽预期。
- **对应 SPEC 章节**：SPEC.md 验收与测试口径（真实物理环境不得以 Mock/API 冒充）。
- **影响范围**：`tests/test_remote_fnos_e2e.py`, `frontend/tests/physical_fnos_browser_e2e.mjs`, `TESTING.md`, `docs/REQUIREMENTS_TRACEABILITY.md`。

### [2026-10-26] Issue #11 修复：证据必须归属于被验收的那一个 revision
- **触发背景**：上一轮把镜像 `ailm32442/easy-exam:1.0.19`（分支提交 `1797a03`）上的实跑结果写成了本 PR 的验收证据。维护者冻结补充要求"从 exact HEAD 构建部署、核对实机 revision 等于目标 SHA、三项验证都在该构建上做"，并明确旧镜像结果不作数。两个入口本身并不检查自己连的是哪个版本，所以"跑通了"和"证明了本 PR"之间原本没有任何强制关联。
- **核心决策**：
  1. **revision 成为硬门禁而非口头约定**：两个入口新增必填 `FNOS_E2E_EXPECTED_SHA`，读实机 `/api/v1/health` 的 `commit_sha` 并强断言相等；未设置该变量一律拒绝执行。理由：版本不符时最危险的失败形态是"全绿但证明不了任何东西"，因此必须让它当场变红，而不是依赖执行者自觉核对。
  2. **重新从 exact HEAD 构建部署，不复用旧产物**：用 `git archive` 取被验收 revision 的树在 fnOS 上构建，并用镜像内 95 个后端文件 + 前端产物的逐个 SHA-256 证明产物与该 revision 一致；`commit_sha` 通过 `EASYEXAM_BUILD_SHA` 注入部署编排。被验收 revision 必须是**当轮 HEAD 本身**，不能是上一轮 HEAD：入口脚本就在 HEAD 上，若拿旧 HEAD 的构建配新 HEAD 的脚本，验的仍是旧入口。因此每次入口脚本变更后都要重新构建部署并重新实跑。
  3. **旧镜像的两个缺陷不写入本 PR 结论**：`/auth/me` 泄露 `password_hash` 与 JUDGE 未归一化在 exact-head 代码中已修复（#61），它们是旧镜像的事实；本轮不再以"待重新部署验证项"的形式与本 PR 证据混写。
  4. **浏览器脚本等待正确信号**：模考段原先等 `.exam-page`，而该容器先于题目渲染（`ExamView.vue` 中 `.answer-grid` 位于 `v-else-if="question"` 分支），导致读到 0 题。改为等待 `.answer-grid button`。这属于入口自身的过时假设，不改业务代码。
- **对应 SPEC 章节**：SPEC.md 验收与测试口径；Frozen Issue #11「验收对象澄清」节。
- **影响范围**：`tests/test_remote_fnos_e2e.py`, `frontend/tests/physical_fnos_browser_e2e.mjs`, `TESTING.md`, `docs/REQUIREMENTS_TRACEABILITY.md`, `DECISIONS.md`。

---

### [2026-10-19] PR #55 第二轮 Review 阻断修复：章节更新三元语义、409 并发覆盖拦截与避免伪造答案
- **触发背景**：PR #55 独立 Reviewer 第二轮审查提出两项 BLOCKER 和一项 MINOR：1. `QuestionUpdate.chapter_id` 默认 None 导致 `payload.model_dump()` 吞没未提供语义并清空章节；2. 过期 `base_version_number` 返回 200 并生成新版本静默覆盖当前最新版本；3. 题型切换若旧答案不兼容时自动选取首选项伪造正确答案。
- **核心决策**：
  1. **章节更新三元语义**：通过 `payload.model_fields_set` 严格区分未提供（从 update 字典中排除，仓储层保留原章节）、显式 null/空（清空章节为 None）与显式 ID（更新章节）；既有 PracticeView 编辑路径不发 chapter_id，百分之百保留既有章节；
  2. **409 并发覆盖拦截与版本历史保护**：若提交的 `base_version_number` 小于当前最新版本，默认直接记录冲突并抛出 `VersionConflictError` 返回 HTTP 409，严禁生成新版本覆盖最新内容；针对 PracticeView 离线多版本分支合并工作流支持 `allow_stale_branch=True` 兼容模式；前端编辑弹窗与管理页均提供醒目冲突警报及一键“重新加载最新版本”；
  3. **不兼容答案安全置空**：抽取 `adaptAnswerOnTypeChange` 纯领域函数，当题型切换答案不兼容时坚决清空答案并提示用户重新选择，杜绝自动伪造首选项为正确答案。
- **对应 SPEC 章节**：EASYEXAM_QUESTION_BANK_CONTENT_MANAGEMENT_V1_FROZEN.
- **影响范围**：`backend/app/infrastructure/db/repositories/question_repository.py`, `backend/app/api/routes/questions.py`, `frontend/src/domain/bankManage.js`, `frontend/src/components/QuestionEditModal.vue`, `frontend/src/views/BankManageView.vue`, `frontend/src/views/PracticeViewV1.vue`, `frontend/src/locales/*`, `frontend/tests/bank_manage.test.js`, `frontend/tests/bank_manage_e2e.test.js`, `tests/test_question_bank_content_management.py`。

### [2026-10-19] PR #55 题库内容管理 v1 审查反馈修复与测试框架对齐
- **触发背景**：PR #55 独立 Review 提出 4 项必须修复和 4 项细节完善：1. `test_question_bank_content_management.py` 使用 pytest 导致无 pytest 环境的 CI 失败；2. 浏览器 CI 未纳管 `bank_manage_e2e.test.js` 且需补齐模考脱敏断言；3. `QuestionEditModal.vue` 题型切换/选项清理与校验；4. 并发编辑冲突提示与保留；5. 允许清空章节、中英文判断题支持、移动端弹窗背景加固。
- **核心决策**：
  1. **测试框架标准对齐**：将 `test_question_bank_content_management.py` 转为标准 `unittest.TestCase`，兼容 CI 的 `python -m unittest discover -s tests -v`；
  2. **E2E 纳入门禁与脱敏实断言**：在 `frontend/package.json` 的 `test:e2e` 中串联 `bank_manage_e2e.test.js`，增加模考期间 API 与 DOM 脱敏的真实断言；
  3. **前端表单严校验与清理**：在 `bankManage.js` 增加 `validateQuestionEdit` 与 `sanitizeAnswerOnOptionRemove`，杜绝空/无效答案，类型转换不兼容时合理重置；
  4. **并发冲突持久化追踪与显式警报**：保存基于过期 `base_version_number` 时保留冲突快照，管理页展示醒目黄色冲突提示 Banner。
- **对应 SPEC 章节**：EASYEXAM_QUESTION_BANK_CONTENT_MANAGEMENT_V1_FROZEN.
- **影响范围**：`backend/app/infrastructure/db/repositories/question_repository.py`, `frontend/src/components/QuestionEditModal.vue`, `frontend/src/domain/bankManage.js`, `frontend/src/views/BankManageView.vue`, `frontend/src/locales/*`, `frontend/tests/bank_manage.test.js`, `frontend/tests/bank_manage_e2e.test.js`, `tests/test_question_bank_content_management.py`, `tests/visual_smoke/*`。

### [2026-10-02] v1.0.16: 工具弹窗顶层调度（彻底消除背景跳转）、用户账户纯净解耦与首页幽灵代码彻底清理
- **触发背景**：用户反馈：1. 在复习中心、错题、笔记等非首页视图点击侧边栏的“配置与工具”（智能组卷/AI出题/AI配置）时，背景会强行跳回首页概览；2. 用户中心气泡菜单中依然混杂着“知识笔记”链接，与侧边栏独立一级“知识笔记”工作区重复混淆；3. 首页存在大量已被全局替代的旧版内联弹窗代码和冗余状态。
- **核心决策**：
  1. **工具弹窗全路由顶层就地唤起（Zero Background Jump）**：
     - 将【智能组卷】(`BlueprintModal.vue`)、【AI出题】(`AiDraftsModal.vue`) 和【AI配置】(`AiConfigModal.vue`) 封装为独立组件，统一挂载在顶层容器 `AppLayout.vue`；
     - 侧边栏及命令面板点击时直接通过响应式变量激活对应顶层遮罩，当前路由与背景页面 100% 保持不动，彻底消灭背景跳转和时序竞态；
  2. **用户账户与知识笔记完全解耦**：
     - 知识笔记作为一级独立路由（`/notes`）独占管理；
     - 用户头像气泡菜单彻底剥离任何与知识笔记绑定的逻辑，仅保留账号基本信息、角色标识、密码修改弹窗（`ChangePasswordModal.vue`）和退出登录，职责完全正交化；
  3. **首页彻底清理幽灵内联弹窗**：
     - 从 `HomeView.vue` 中物理删除已被提升的 3 个旧内联弹窗模板（超 300 行）及关联的响应式变量与方法，首页通过触发全局自定义事件无缝转接顶层弹窗。
- **对应 SPEC 章节**：SPEC.md 前端架构与导航规范。
- **影响范围**：`frontend/src/layouts/AppLayout.vue`, `frontend/src/views/HomeView.vue`, `frontend/src/components/AppSidebar.vue`, `frontend/src/components/ChangePasswordModal.vue`, `frontend/src/components/BlueprintModal.vue`, `frontend/src/components/AiDraftsModal.vue`, `frontend/src/components/AiConfigModal.vue`, `fpk/easy-exam/*`。

### [2026-10-02] v1.0.15: 跨路由动作竞态加固、移动端导航闭环与全端布局防溢出
- **触发背景**：用户反馈：1. 在非首页路由下点击侧边栏工具存在偶发不响应或时序竞态；2. 侧边栏底栏由于按钮较多在窄屏下存在横向溢出隐患；3. 移动端底栏缺少笔记与指令中心；4. 移动端学习计划抽屉在小屏下展示不全。
- **核心决策**：
  1. 采用 `query: { action }` 路由传参 + `HomeView` 首帧同步监听；
  2. 侧边栏底栏采用双层工学布局；
  3. 移动端补齐知识笔记与指令中枢，统一题库大厅文案；
  4. 学习计划任务抽屉全端自适应优化，彻底清理老首页幽灵残存代码。
- **对应 SPEC 章节**：SPEC.md 前端架构与导航规范。
- **影响范围**：`frontend/src/layouts/AppLayout.vue`, `frontend/src/views/HomeView.vue`, `frontend/src/components/AppSidebar.vue`, `frontend/src/components/MobileNav.vue`, `frontend/src/views/LearningView.vue`。

### [2026-10-02] v1.0.14: 现代化前端架构重塑（App Shell + Vue Router）、人体工学抽屉、双模组卷与平实术语规范
- **触发背景**：用户反馈：1. 前端采用大单体条件渲染导致伪多页面、状态缠绕、无法通过 URL 准确定位与刷新；2. 题目展开列表横向撑出屏幕，缺乏系统性工程设计；3. “考试蓝图”、“AI变式草稿箱”、“错题斩杀”等术语晦涩花哨，缺乏平实指引；4. 个人笔记与知识总结被压缩在用户页左下角缺乏独立工作区；5. 应用图标（小闪电）与系统图标（试卷）不一致且主题切换触控目标过小。
- **核心决策**：
  1. **现代前端体系重塑（App Shell + Vue Router）**：
     - 引入 `vue-router`（4.x），使用 `createWebHashHistory` 避免飞牛反向代理/静态文件路径丢失路由问题；
     - 拆解为 AppLayout 页面骨架、一级视图（HomeView, LearningView, MistakesView, ImportView, NotesView）以及独立沉浸式视图（PracticeViewV1, ExamView）；
  2. **人体工学抽屉组件替代行内展开**：题目清单展开彻底摒弃行内流式插入，重构为标准 Slide-over Drawer（抽屉遮罩 + 侧滑面板 + 滚动隔离），彻底消灭窄屏溢出与行内挤压；
  3. **智能组卷简易/高级双模分层与平实术语**：
     - 考试蓝图改名“智能组卷”，默认开启“简易模式”（仅需配置各题型数量与分值比例），“高级模式”容纳知识点权重与难度过滤；
     - 全站术语直白化（“AI出题”、“错题攻克”、“复习中心”），新功能指引卡片附带“不再提示”并持久化记忆，不常态化侵占首屏；
  4. **一级工作区与品牌规范化**：
     - 将知识笔记从用户弹窗剥离为一级导航核心工作区 `NotesView`，打通学习笔记、心得与 AI 知识库关联；
     - 替换应用内小闪电为官方正牌试卷图标（`AppBrandIcon`），深浅主题与双语切换按钮优化为符合移动端与触控可达性规范的大尺寸圆角按钮。
- **对应 SPEC 章节**：SPEC.md 前端架构、用户体验与导航规范、AGENTS.md 第 17 条（渐进式指引与平实命名）。
- **影响范围**：`frontend/src/router/*`, `frontend/src/layouts/*`, `frontend/src/views/*`, `frontend/src/components/*`, `frontend/src/locales/*`, `fpk/easy-exam/*`。

### [2026-10-01] v1.0.13: 题库顺序通刷与记忆、后台一键批量预生成 AI 解析
- **触发背景**：用户反馈：1. 刷题时需要支持严格按照题库录入原始物理顺序（1 到 N）从头到尾刷一遍，具备断点续刷与进度可视化；2. AI 解析每次答题时现场生成等待耗时，希望在题库级一键直接在后台全部预生成，落盘持久化，后续刷题秒开。
- **核心决策**：
  1. **全库顺序通刷与断点自动恢复**：
     - `question_repository.py` 严格保证 `ORDER BY q.created_at ASC, q.rowid ASC` 确定性物理录入顺序；
     - 题库卡片实时计算并展示通刷进度条（已完成题数/总题数及百分比），根据是否有未完成练习动态呈现“继续顺序通刷 (第 X 题)”与“重新通刷”；
     - 刷题端 `PracticeViewV1.vue` 建立断点记忆（支持 `syncDraft` 同步 `current_index`，复用或中途返回时自动定位至首个未答题目），顶栏标题切换为“顺序通刷”；
  2. **后台异步批量预生成 AI 解析**：
     - 后端 `AiTutorService` 增加线程安全的任务队列与锁调度，支持增量扫描（仅补缺失解析）或全量覆盖；
     - 提供 REST 端点 `POST /api/v1/ai/banks/{bank_id}/generate-batch` (202 Accepted)、`GET /api/v1/ai/banks/{bank_id}/batch-status` 与 `POST /api/v1/ai/banks/{bank_id}/batch-stop`；
     - 解析内容作为官方/辅助解析永久更新落盘至数据库题目标准版本，刷题与复习时零等待秒开；生成过程严格遵从领域红线（只充实官方/AI解析，绝不篡改标准答案）；
     - 前端首页卡片集成“AI 批量解析”工作台弹窗，支持全量/增量选项、任务实时轮询、实时进度条、耗时估算与随时暂停。
- **对应 SPEC 章节**：SPEC.md 核心刷题与 AI 智能辅导章节。
- **影响范围**：`backend/app/application/ai_tutor_service.py`, `backend/app/api/routes/ai.py`, `backend/app/infrastructure/db/repositories/question_repository.py`, `frontend/src/views/HomeView.vue`, `frontend/src/views/PracticeViewV1.vue`, `frontend/src/api/ai.js`, `frontend/src/locales/*`, `fpk/easy-exam/*`。

### [2026-10-01] v1.0.11: 学习看板重塑、学习计划配额化、错题双模切换、拖拽导入与弹窗互斥
- **触发背景**：用户反馈：1. 学习计划选择 1 天目标时死板锁定为 15 题（硬编码时长整除导致）；2. 学习看板单列无限纵向堆叠、缺乏重点与行动引导；3. 错题展开卡片过大过占空间，需要紧凑高效查看；4. 题库导入缺少文件拖拽交互；5. 首页配置与工具模态弹窗可同时开启并堆叠重叠。
- **核心决策**：
  1. **学习计划算法解绑与多维配额支持**：解除每日题量与 `minutes // 2` 的单一硬编码绑定，支持 `questions_per_day` 显式配额（15/30/50/100/全部）或时长预算，目标天数为 1 时支持单日极速冲刺全部题目；后端领域层、服务层与路由统一透传 `questions_per_day`；
  2. **学习看板重塑为行动第一的工作区**：顶部设立“今日智能学习任务”Hero 行动发射台与 `▶ 立即开始今日计划` 主行动按钮，内嵌参数调优栏；下方采用响应式双栏工作区（左侧日程时间线，右侧薄弱考点与提分推荐）；底部基线对比改为可折叠卡片，彻底消灭纵向失焦滚动；
  3. **错题斩杀本双模态视图与持久化**：新增“紧凑列表”与“展开卡片”模式切换按钮，紧凑模式下单行呈现题型、题库、截断题干、错误统计与一键操作，极大提升信息扫描密度；偏好自动持久化至 `localStorage`；
  4. **全格式拖拽 Dropzone 交互**：支持直接拖拽 `.xlsx`、`.csv`、`.json`、`.txt`、`.md`、`.pdf` 文件入上传卡片，支持悬停高亮、即时格式校验、文件信息展示与一键更换；
  5. **首页模态弹窗全局互斥排他机制**：在 `HomeView.vue` 引入 `closeAllModals()` 状态机调度，打开任一工具弹窗（AI配置、草稿箱、考试蓝图、个人资产、创建题库等）强制自动清理并关闭既有其他弹窗，彻底杜绝多弹窗重叠。
- **对应 SPEC 章节**：SPEC.md 核心刷题、错题本与学习计划章节。
- **影响范围**：`backend/app/domain/learning/study_plan.py`, `backend/app/application/learning_service.py`, `backend/app/api/routes/learning.py`, `frontend/src/views/LearningView.vue`, `frontend/src/views/MistakesView.vue`, `frontend/src/views/ImportView.vue`, `frontend/src/views/HomeView.vue`, `frontend/src/locales/*`, `fpk/easy-exam/*`。

### [2026-09-30] 第二轮对抗性审查与安全漏洞加固 (ADV2-001 ~ ADV2-007)
- **触发背景**：对全项目进行第二轮深度对抗性审查（涵盖模考旁路版本泄露、只读成员越权写入/重判/解冲突、FSRS 僵尸会话泄漏、多租户题目斩杀嗅探、刷题摘要统计口径以及跨平台与版本对齐）。
- **核心决策**：
  1. **版本列表模考动态脱敏**：在 `QuestionRepository.list_versions` 中接入 `_get_active_exam_question_ids`，杜绝考生通过历史版本列表端点窃取正在进行的模考题目标准答案与官方解析；
  2. **严格收紧题目版本与历史重判权限**：`create_next_version`、`regrade_question_history` 和 `resolve_conflict` 统一要求题库角色为 `ADMIN` 或 `EDITOR`，杜绝只读普通成员 `MEMBER` 越权修改题目、重判全库作答或解决冲突；
  3. **单题复习会话闭环完结**：`PracticeService.review_answer` 在单题作答提交后立即调用 `complete_session` 关闭会话，杜绝产生未关闭的僵尸会话；
  4. **斩杀多租户鉴权与信息隔离**：`kill` 必须校验当前用户对目标题目所属题库的成员资格，`list_killed` 限定仅列出当前用户有权访问的题库内的题目，杜绝非授权租户嗅探私有题目的题干和题型；
  5. **刷题摘要剥离主观题**：`summary` 查询显式排除主观题型 `UPPER(qv.type) NOT IN ('ESSAY', 'SHORT_ANSWER', 'SUBJECTIVE')` 并限定租户所属题库，防止非客观作答稀释正确率；
  6. **Windows 平台子进程 UTF-8 声明**：`system.py` 与 `setup-hooks.py` 中的 `subprocess.run(text=True)` 统一补齐 `encoding="utf-8", errors="replace"`；
  7. **前端包版本同步**：`frontend/package.json` 中的版本号由 `1.0.0` 推进同步至 `1.0.8`，彻底消除交付清单间的版本漂移。
- **对应 SPEC 章节**：SPEC.md 第 2.1、2.2、3.1、3.2、5 节。
- **影响范围**：`backend/app/infrastructure/db/repositories/question_repository.py`, `backend/app/infrastructure/db/repositories/practice_repository.py`, `backend/app/application/practice_service.py`, `backend/app/api/routes/system.py`, `scripts/setup-hooks.py`, `frontend/package.json`。

### [2026-09-30] 全面修复对抗性审查 14 处规范不一致与安全/数据完整性缺陷
- **触发背景**：对需求文档（SPEC.md）与既有代码进行深度对抗性静态与动态审计，审查出模考防泄题、会话超时硬判定、FSRS/错题开关语义隔离、导入难度与置信度归一化、学习指标计算口径、题库元数据完整性与草稿防篡改等 14 处不一致与缺口。
- **核心决策**：
  1. **模考防作弊动态脱敏**：在 `QuestionRepository` 查询层检查当前用户是否存在活跃未完成模考会话，若是则动态清空标准答案与官方解析，防止通过普通题目详情或列表接口泄题；
  2. **模考 FSRS 与错题隔离**：模考会话单题提交禁止推进 `fsrs_cards` 复习调度，并严格遵循会话 `record_mistakes` 开关；
  3. **服务端硬限时**：`PracticeService` 引入 `_check_exam_timeout` 校验（限时 + 60s 宽限），超时严格拒绝作答与草稿同步（HTTP 409），终结纯前端倒计时漏洞；
  4. **导入健壮性**：表格导入修复 1~5 难度离散映射，缺失/无法识别规范映射为 0（未分级）；PDF 导入对 `UNCERTAIN` 置信度题目强制拒绝直接批量入库，收敛至校对草稿箱；
  5. **学习趋势指标科学收敛**：弱项统计限定题目最新版本号 `MAX(version_number)`；到期复习统计排除已斩杀题目；学习完成率仅统计 `s.mode = 'FSRS'`；客观正确率基线完全剥离主观题；
  6. **题库元数据安全与完整性**：章节与标签补全修改与删除 REST 路由，施加 ADMIN/EDITOR 权限校验与循环父级检查；
  7. **草稿防篡改**：会话草稿严格校验只接受会话快照内题目 ID，并限制 `current_index` 与 `time_spent` 合法范围。
- **对应 SPEC 章节**：SPEC.md 第 2.2、3.2、4.1、5、8 节。
- **影响范围**：`backend/app/infrastructure/db/repositories/*`, `backend/app/application/practice_service.py`, `backend/app/infrastructure/importers/*`, `backend/app/api/routes/banks.py`, `backend/legacy/services/__init__.py`。

### [2026-09-28] 前端全站视觉与交互深度重构：落地工作台侧边栏、Cmd+K 指令面板、全仓去 Emoji (v1.0.7)
- **触发背景**：用户反馈单纯的 CSS 颜色替换仅是“换了个主题”，要求深入底层 DOM、宏观信息架构与组件触感进行真正的结构性重新设计。
- **核心决策**：
  1. **全局工作台 Shell**：新增左侧高密度工作台侧边栏 (`AppSidebar.vue`) 与移动端底部沉浸条 (`MobileNav.vue`)，集成全局 `Ctrl/Cmd + K` 快捷指令面板 (`CommandPalette.vue`)；
  2. **去 Emoji 化与专业矢量系统**：引入内联矢量线框图标组件 (`LinearIcon.vue`)，彻底清除页面玩具感 Emoji，建立统一 1.8 细线微质感；
  3. **资产大厅重塑**：未完成会话改造成类终端恢复 HUD，题库展示升级为高密度资产列表与健康度指示；
  4. **做题与模考沉浸式工作台**：选项注入 `120ms` 物理阻尼与微发光按压反馈，FSRS 评级标注记忆留存预测间隔（`+10m`, `+1d`, `+3d`, `+7d`）；
  5. **门禁与实机交付**：13 项 Playwright 真 Chrome E2E 测试全绿，版本号推进至 `1.0.7` 并成功安装上线飞牛 NAS。
- **对应 SPEC 章节**：SPEC.md 界面与交互规范。
- **影响范围**：`frontend/src/components/*`, `frontend/src/views/*`, `frontend/src/features/exam/*`, `frontend/src/style.css`, `fpk/easy-exam/*`。

### [2026-09-22] 仓库脚手架初始化
- **触发背景**：创建 Vibe Coding Starter 通用规范模板。
- **核心决策**：确立 SDD（规范驱动）+ 双层门禁 + 自进化避坑清单为核心工作流。
- **对应 SPEC 章节**：全文档初始化。
- **影响范围**：全局。

### [2026-09-22] 飞牛刷题系统 (fn-exam) 全案架构确立与落盘
- **触发背景**：用户要求为飞牛 NAS (fnOS) 打造一款对标微信小程序“考试宝”的自托管刷题系统，吸取 12 个开源竞品源码精华，坚决剔除其臃肿与缺陷。
- **核心决策**：
  1. **技术栈基座**：采用 FastAPI + Vue 3 + SQLite WAL 极轻量单镜像（常驻闲置内存 50MB~100MB），零外部重型数据库依赖；
  2. **交互体验**：1:1 对标微信小程序「考试宝」，实现选项秒判变色、左右防误触手势切题、底部 5 色网格抽屉答题卡、全真模考诊断报告；
  3. **数据韧性**：采用 `localStorage` 0ms 实时草稿暂存 + 切题与防抖 5 秒双层同步，确保设备休眠、断网或刷新 100% 断点自动续答；
  4. **抗遗忘与错因归因**：直接移植纯 Python 零依赖 FSRS-5 算法计算最佳复习周期；建立 6 级错因分类，实行“连续答对 2 次出库斩杀”规则；
  5. **AI 助教与题库导入解耦**：做错题目自动打包题境上下文注入 Prompt，支持 SSE 打字机流式追问与离线友好降级；题库导入采用正则状态机+CSV+JSON 四级流水线，绝不捆绑几十 GB 的深度学习 OCR，保证 NAS 镜像小巧稳定。
- **对应 SPEC 章节**：SPEC.md 第 1~6 节与 `docs/superpowers/specs/2026-09-22-fn-exam-design.md`。
- **影响范围**：系统全量模块（`backend/`, `frontend/`, `tests/`, `Dockerfile`, `docker-compose.yml`）。

### [2026-09-23] 品牌合规化更名：全面更名为「易考宝」(EasyExam)
- **触发背景**：用户反馈第三方应用不能以“飞牛”或“fnOS”作为应用主名称前缀，否则会因商标侵权或官方混淆导致无法上架飞牛应用中心（或第三方 NAS 应用市场）。
- **核心决策**：
  1. 应用中文名定名为「易考宝」，副标题为「私有云刷题与错题消灭系统」；
  2. 英文服务标识、Docker 容器与镜像定为 `easy-exam` (`ailm32442/easy-exam:latest`)；
  3. 保留对飞牛私有云 (fnOS) 兼容性声明，但主包名与主界面彻底去官方化；
  4. 数据库向前兼容 `easyexam.db` 与 `fnexam.db`，自动兼容原有挂载数据文件。
- **对应 SPEC 章节**：SPEC.md 第 1.1 节。
- **影响范围**：`frontend/index.html`, `backend/main.py`, `backend/database.py`, `docker-compose.yml`, `Dockerfile`, `scripts/deploy_fnos.sh`, `tests/`。

### [2026-09-23] 需求主线重评估：从竞品拼接改为题目学习档案
- **触发背景**：源码调查发现原文档把多个项目能力并列拼接，AI 助教回答未持久化，多选部分得分与“已掌握”语义混用，且“考试宝”借鉴边界不清。
- **核心决策**：以题目版本为中心组织作答、错因、解释版本、联网证据、FSRS 和斩杀题库；考试宝只借鉴可观察的产品逻辑，不复制页面或闭源实现；AI/联网/用户解释全部版本化保存，标准答案独立维护。
- **对应 SPEC 章节**：SPEC.md 第 1~8 节。
- **影响范围**：需求文档、后续数据模型、AI 助教、判分器、错题/FSRS、模考、同步和权限模块；本次仅更新文档，未修改业务源码。

### [2026-09-23] 大题库与 AI 边界确认
- **触发背景**：用户进一步明确目标是考公等大题库提分系统，而不是独立 AI 聊天或必须依赖复杂配置的 RAG 产品。
- **核心决策**：采用“考试体系 + 可复用题库”、章节树 + 多知识点标签、动态提分推荐和可调整学习计划；AI 作为横向可选能力嵌入具体题目流程；无 AI、无考试蓝图时核心刷题仍可用；不可解析文档直接拒绝上传。
- **对应 SPEC 章节**：SPEC.md 第 2、5、8 节。
- **影响范围**：题库组织、学习诊断、推荐计划、AI 检索、导入校验和降级行为；本次仅更新文档，未修改业务源码。

### [2026-09-23] 判分与掌握状态拆分
- **触发背景**：旧实现把多选少选的部分得分标记为 `is_correct=true`，会错误触发错题连续答对清除。
- **核心决策**：新增 `mastery_status`（`CORRECT`、`PARTIAL`、`INCORRECT`、`UNANSWERED`）；部分得分仍计入分数，但只有 `CORRECT` 才进入掌握/错题清除链路；保留 `Scorer.evaluate` 二元接口兼容既有调用方。
- **影响范围**：`backend/services/scoring.py`、`backend/services/session_service.py`、`backend/main.py` 及后续报告统计；旧测试中把部分得分视为正确的断言需要按新需求复核。

### [2026-09-23] 模块化单体架构开始切换
- **触发背景**：旧实现把路由、业务服务、SQL 和前端状态集中在少数文件，无法支持用户隔离、题目版本和解释版本。
- **核心决策**：建立 `backend/app` 模块化单体，采用版本化 SQLite migration、自建 Repository、`/api/v1` 路由和用户级学习记录；旧入口保留为回归基线，不再承载新功能。
- **影响范围**：认证、题库/题目版本、作答尝试、错题、学习摘要、导入、AI 解释版本和新前端视图；部署入口切换到 `backend.app.main:app`。

### [2026-09-23] 旧原型实现收拢到 legacy 兼容区
- **触发背景**：新生产入口已经切换，但旧 `main.py`、Repository、数据库和服务实现仍散落在 `backend/` 根目录，容易被误当成主线继续扩展。
- **核心决策**：将旧实现移动到 `backend/legacy/`；根目录仅保留导出兼容模块，供旧回归测试和迁移工具使用；新功能只能进入 `backend/app`。
- **影响范围**：生产 Docker 不依赖旧入口；旧测试继续可运行；后续可以逐步删除兼容导出而不影响新 API。

### [2026-09-23] 分离错题事实与学习掌握状态
- **触发背景**：仅使用 `learning_records` 同时承载错题列表和掌握统计，会让首次答对、部分得分和清除状态混在一起，无法审计真实错题事实。
- **核心决策**：新增版本化迁移 `mistake_records`；作答事务同时更新错题事实、掌握状态和 FSRS。首次答对不进入错题列表，答错后可按连续完全正确次数清除。
- **影响范围**：刷题写入、错题列表、FSRS 到期列表、旧库迁移与迁移校验。

### [2026-09-23] 导入任务可审计化
- **触发背景**：导入表已存在但导入流程没有记录预检失败或成功结果，无法解释用户上传为何被拒绝或是否完整落盘。
- **核心决策**：每次文本、CSV、JSON、PDF 导入创建 `import_jobs`，以 `PENDING` → `IMPORTED` / `PRECHECK_FAILED` / `FAILED` 记录生命周期；解析失败不创建题目。
- **影响范围**：导入应用服务、PDF 可识别性预检、迁移后审计和后续前端导入历史。

### [2026-09-23] 题目跨题库复制使用新身份
- **触发背景**：同一题目内容进入不同题库时，如果复用题目主键，会把两个题库的作答、错题和 FSRS 状态错误地绑定在一起。
- **核心决策**：复制接口复制当前题目版本内容，但生成新的 `questions` 与 `question_versions` 身份；目标题库的学习状态从空白开始。
- **影响范围**：题库题目管理、权限校验和用户学习数据隔离。

### [2026-09-24] 模考结果延迟到交卷阶段计算
- **触发背景**：普通刷题可以即时反馈，但模考提交前泄露正确性会破坏考试体验；旧报告依赖会话 JSON 汇总，不能可靠统计未作答和题型/知识点。
- **核心决策**：模考提交只保存作答并返回 `feedback_available=false`；交卷从 `answer_attempts` 重算，绑定启动时蓝图版本，并在最终报告应用负分规则。
- **影响范围**：模考路由、会话字段、报告统计和蓝图迁移。

### [2026-09-24] 推荐与趋势以可解释离线规则为主
- **触发背景**：大题库提分不能依赖 AI 黑盒；原推荐只返回已有学习记录，漏掉新题，也没有用户调节入口。
- **核心决策**：推荐覆盖新题、薄弱题和 FSRS 到期题，返回原因并支持开关、数量和题型过滤；趋势从真实作答计算覆盖率、近期窗口和长期基线。
- **影响范围**：学习 Repository、领域排序、学习 API、前端学习视图；AI 离线不影响这些能力。

### [2026-09-24] 联网核查和导入预检显式记录不确定性
- **触发背景**：联网结果和重复导入如果没有版本/预检状态，用户无法区分“没有证据”和“确有依据”，也可能意外重复写题。
- **核心决策**：WEB 核查保存独立解释与证据列表，离线返回 `UNAVAILABLE`；导入先返回重复项，必须选择策略后落盘，同时支持 XLSX。
- **影响范围**：AI 解释 Repository、搜索适配器、导入应用服务、导入审计和前端 API。

### [2026-09-24] 主观题作答与客观正确率语义隔离
- **触发背景**：主观题由于缺乏客观标准答案，直接统计到会话客观正确率分母中会导致客观题正确率失真被稀释。
- **核心决策**：会话客观正确率计算严格按照客观题分母统计；主观题作答完整留痕，但客观正确率仅计算客观题；交卷前模考报告严禁泄露任何答案与解析。
- **影响范围**：`backend/app/application/practice_service.py`、`frontend/src/domain/exam.js`、`tests/test_scoring_semantics.py`。

### [2026-09-24] 闭环专项复习、模考幂等防护与真实 Chrome 物理 E2E 验收
- **触发背景**：审查发现 FSRS 到期复习与错题专项刷题未限定目标集合、斩杀题复习漏透传 `bank_id`、错因前端修改未持久化、模考提交缺乏幂等与交卷防护、旧库迁移使用弱默认密码且无首次强制改密、缺乏真实浏览器 E2E 验证。
- **核心决策**：
  1. 专项刷题（`MISTAKE`、`FSRS`、`ELIMINATION`）服务端强制题目集合限定，支持指定 `question_ids` 过滤，题目集为空时显式抛错；
  2. 练习与 FSRS 评级接口打通（`fsrs_rating` 校验评级一致性，错误强制 Again）；前端错题卡片提供错因下拉持久化接口；
  3. 斩杀题库列表透传真实 `bank_id`，卡片与工具栏提供“查漏补缺练习”启动入口，错答即时移出斩杀；
  4. 模考提交与交卷增加幂等防护，已交卷会话严禁再次提交 attempt；
  5. 旧库迁移生成高强度随机临时密码并标记 `must_change_password=1`，提供首次强制改密流；未转换孤儿题记入审计并在验证脚本中进行全量多表校验；
  6. 搭建 Playwright + Google Chrome 物理端到端自动化测试套件（覆盖注册登录、题库创建、答题与判分、斩杀与复原、错因持久化、专项刷题、FSRS 评级、模考与诊断报告等全部 9 大核心主链路），杜绝纯 Mock 假绿。
- **对应 SPEC 章节**：SPEC.md §3.2, §4.1, §4.2, §4.3, §6。
- **影响范围**：`backend/app/application/practice_service.py`、`backend/app/api/routes/`、`frontend/src/views/`、`scripts/migrate_legacy_db.py`、`frontend/tests/browser_e2e.test.js`。

### [2026-09-24] 闭环 FSRS 评级更新、专项防绕过、强改密阻断与 E2E 端口实例防串连
- **触发背景**：第二轮审查指出：相同答案再次提交携带新 rating 时底库未更新 `fsrs_rating` 与卡片调度；`start_session` 只要收到 `question_ids` 即可绕过专项队列；`must_change_password` 未在 API 依赖层面阻断业务请求且密码长度与路由声明不一致（6 位 vs 8 位）；批量入口漏掉薄弱到期题且跨题库传参静默丢失；E2E 硬编码端口可能误连残存进程。
- **核心决策**：
  1. `practice_repository.py` 的 `save_attempt` 支持在相同答案再次提交带有新 rating 时更新 `fsrs_rating`、错因，并重新调用 FSRS 算法更新 `fsrs_cards`；
  2. `practice_service.py` 的 `start_session` 先根据 `mode` 锁定专项候选题目池，再与传入的 `question_ids` 求交集，若结果为空抛出 400，从根源杜绝越权绕过；
  3. `dependencies.py` 的 `current_user` 针对 `must_change_password=1` 的用户强制拦截所有非免检路由并返回 403 `MUST_CHANGE_PASSWORD`；Pydantic 与服务层统一密码策略为至少 8 位；前端 `App.vue` 增加全屏强制改密拦截组件；
  4. `MistakesView.vue` 并发加载 `listDueMistakes`（完整覆盖无错题记录但标记薄弱的到期题），增加题库筛选下拉框，批量复习严格按目标题库打包题目，杜绝跨题库静默丢失；
  5. E2E 真实浏览器测试引入系统闲置端口动态探测与 `INSTANCE_TOKEN` 双向握手校验，杜绝测试串连外部残存服务；E2E 场景补充物理核对非默认 FSRS 评级 4 真实落盘、薄弱标记到期复习与首次登录强制改密阻断全链路。
- **对应 SPEC 章节**：SPEC.md §4.1, §4.2, §4.3, §4.4。
- **影响范围**：`backend/app/application/practice_service.py`、`backend/app/infrastructure/db/repositories/practice_repository.py`、`backend/app/dependencies.py`、`backend/app/api/routes/auth.py`、`backend/app/api/routes/system.py`、`frontend/src/App.vue`、`frontend/src/views/MistakesView.vue`、`frontend/tests/browser_e2e.test.js`、`frontend/tests/exam.test.js`。

### [2026-09-24] 历史作答无快照安全策略：防虚假基准伪造与已调度卡片防二次叠加
- **触发背景**：审查进一步指出，存量升级与旧库迁移若直接将“当前 FSRS 卡片”回填为历史作答的 `card_snapshot_json`，会伪造作答前快照；若旧作答此前已触发过调度，用户后续修改评分时会以当前卡片为基线再次调度，导致二次叠加调度。
- **核心决策**：
  1. 数据库升级脚本（`connection.py`）与旧库迁移脚本（`migrate_legacy_db.py`）严禁把当前卡片作为历史快照回填，历史存量作答真实保持 `card_snapshot_json = NULL`；
  2. `practice_repository.py` 严格区分两类存量无快照记录：
     - 若作答记录在历史上已完成过 FSRS 调度（`existing["fsrs_rating"]` 已存在或卡片 `last_review_at` 与作答时间吻合），用户修改评分时仅更新作答记录本身的 `fsrs_rating`，严禁在卡片上二次叠加调度，亦严禁重置为新卡，彻底冻结并保护卡片已有复习状态；
     - 若作答记录在历史上从未调度过（`fsrs_rating` 为空且卡片未被其更新），用户首次评级时方以当前卡片为基准初次调度，并即刻回填基准快照；
  3. 完善双向专项测试：既覆盖“未调度旧作答首次评级正常流转”，又严格覆盖“已调度旧作答修改评级卡片冻结防二次叠加”。
- **对应 SPEC 章节**：SPEC.md §4.2。
- **影响范围**：`backend/app/infrastructure/db/connection.py`、`backend/app/infrastructure/db/repositories/practice_repository.py`、`scripts/migrate_legacy_db.py`、`tests/test_v1_architecture.py`、`tests/test_legacy_migration.py`。

### [2026-09-24] AntiGravity 文档分工、需求追踪与外部源码复用审计
- **触发背景**：代码实现交由 AntiGravity 后，单独一份 SPEC 或一句提示词不足以保证它区分已确认需求、当前代码事实、外部源码复用与待实施工作；README 还把候选参考能力写成了“已经吸收”，旧计划引用重构前路径。
- **核心决策**：`SPEC.md` 只记录已确认产品要求；实现状态放入需求追踪矩阵；第三方源码与许可选择集中记录在开源审计；一次只按用户点名的分阶段计划执行；长期代理规则放 `AGENTS.md`，协作过程/报告模板放专门 workflow 与 AntiGravity skill。
- **源码复用原则**：适配且许可兼容时优先选择性复用成熟代码；按仓库、commit、源文件、目标文件和 NOTICE 义务留痕；行为参考不可表述为代码移植；AGPL/GPL、无许可及含混许可代码未获决定前不直接复制进本 MIT 项目。
- **影响范围**：`AGENTS.md`、`SPEC.md`、`README.md`、`TESTING.md`、`docs/REQUIREMENTS_TRACEABILITY.md`、`docs/research/OSS_REUSE_AUDIT.md`、`docs/ANTIGRAVITY_WORKFLOW.md` 与各批次 implementation plan。

### [2026-09-24] 题库批量导入单事务原子性与表格列映射预览（复用 Exameow 算法与 EXAM-MASTER 事务模式）
- **触发背景**：批量导入此前为每道题单独提交事务，中途失败会导致部分题目残留；表格导入仅支持极少别名，无法自适应复杂表头或提供用户手动列映射预览修正。
- **核心决策**：
  1. 在 `question_repository.py` 引入 `batch_create_or_update_questions` 单一数据库事务，与 `import_service.py` 统一批处理；中途任何写入失败整体回滚，0 题目残留，`import_jobs` 准确审计为 `FAILED`；
  2. 移植 Exameow（Apache-2.0）的表头别名识别、组合选项分隔符提取、前缀剥离与难度归一化算法至 `spreadsheet_importer.py`，并在代码头保留 Apache-2.0 归属；统一在 Python 后端解析以防多端重复解析器；
  3. 提供 `POST /api/v1/imports/banks/{bank_id}/preview-file` 接口与前端 `ImportView.vue` 可视化列映射面板，允许用户先预览前 5 行采样数据、检查缺失字段并手动修正各列绑定后再确认导入；
  4. 真实浏览器 E2E 全流程覆盖“列映射预览 -> 用户确认导入 -> 重复题预检拦截”。
- **对应 SPEC 章节**：SPEC.md §5, §8。
- **影响范围**：`backend/app/infrastructure/importers/spreadsheet_importer.py`、`backend/app/infrastructure/db/repositories/question_repository.py`、`backend/app/application/import_service.py`、`backend/app/api/routes/imports.py`、`frontend/src/views/ImportView.vue`、`frontend/src/api/imports.js`、`frontend/tests/browser_e2e.test.js`、`tests/test_v1_import.py`、`tests/test_v1_pdf_import.py`。

### [2026-09-24] 文档体系按通用底座与领域扩展重新分层
- **触发背景**：本地已经积累了大量 EasyExam 实战规则，但通用 Vibe Coding Starter 的数据安全、可靠性、Multi-Agent、模板和 SDD Skill 没有形成统一入口；文档之间存在规则重复，容易把实现状态、产品需求和测试证据混在一起。
- **核心决策**：采用“入口宪法（AGENTS）—产品真理源（SPEC）—执行证据（追踪矩阵/TESTING）—决策与研究（DECISIONS/research）—按需扩展（optional/templates）”五层结构。通用规则进入可复制底座，EasyExam 的迁移、FSRS、幂等、导入和领域红线保留在本地扩展，不把领域细节泛化进 Starter。
- **影响范围**：`AGENTS.md`、`README.md`、`TESTING.md`、`SPEC.md` 的维护约定、`docs/REQUIREMENTS_TRACEABILITY.md`、`docs/ANTIGRAVITY_WORKFLOW.md`、`docs/optional/`、`docs/templates/`、`.agents/skills/sdd-implementation/`。

### [2026-09-24] 学习计划中未分级题目的难度筛选
- **触发背景**：题库中可能存在未显式标注难度的题目，用户确认了在学习计划按难度筛选时的处理规则。
- **核心决策**：难度筛选只使用题目显式标注的 1–5 级；未分级题在未启用具体难度筛选时仍可参与推荐，启用具体难度筛选时排除。不得按默认中等处理，也不得根据单用户或跨用户作答表现推断题目难度。
- **对应 SPEC 章节**：`SPEC.md` §8。
- **影响范围**：学习推荐/筛选逻辑、相关测试和用户可见筛选状态。

### [2026-09-27] FPK 离线镜像必须在 install_init/upgrade_init 阶段加载

- **触发背景**：`easy-exam-1.0.1` / `1.0.2` 在 fnOS 应用中心手动安装时每次都在最后一步回滚，报 `easy-exam Error pull access denied for ailm32442/easy-exam`。排查发现应用中心会在 `install_init` / `install_callback` 之前就用包内 `target/` 把 docker project 拉起来；此时本地 daemon 尚无随包镜像，compose 按 `pull_policy: if_not_present` 回退拉取从未发布的 Docker Hub tag，被拒后整体回滚。此前 `1.0.1` 曾成功一次，是因为 `1.0.0` 时期 `docker load` 的同名镜像仍残留在本地。
- **核心决策**：
  1. 把 `docker load` 随包镜像的逻辑前移到 `cmd/install_init` 与 `cmd/upgrade_init`——这是能抢在 compose 之前的最早钩子；遍历 `TRIM_APPDEST/images`、`TRIM_PKGINST_TEMP_DIR[/app]/images`、`TRIM_TEMP_TPKFILE[/app]/images` 全部暂存位置，加载失败只告警不退出（避免 setup 环境缺 docker 时阻断安装）。
  2. `cmd/main start` 在 `docker compose up` 前再加载一次 `target/images`；`install_callback` / `upgrade_callback` 保留加载逻辑作兜底。
  3. 版本号单一来源定为 `fpk/easy-exam/manifest` 的 `version`，`app/docker/docker-compose.yaml` 的镜像 tag 与随包镜像 tag 必须同步推进，由 `tests/test_fpk_packaging.py` 强制校验。
- **对应 SPEC 章节**：无（平台部署约束，不改变产品行为）。
- **影响范围**：`fpk/easy-exam/cmd/install_init`、`cmd/upgrade_init`、`cmd/main`、`app/docker/docker-compose.yaml`、`manifest`、`docs/FNOS_FPK_GUIDE.md`（新增 3.3 节）。
- **验证**：fnOS 6.18 实机（`192.168.x.x`）安装成功不再回滚；容器起于 3000 端口，`/api/v1/health` 200；`stop`/`start` 后已注册账号仍可登录，`var/.env` 主密钥 md5 不变。

### [2026-09-27] 移动端顶栏保留换行而非强制单行

- **触发背景**：`2026-09-25-ergonomics-ui-overhaul.md` 与 `AGENTS.md` 避坑第 10 条要求触屏端顶栏"单行紧凑折叠"。2026-09-27 实测 390x844 视口下 `.compact-header` 高度为 82.8px，仍为两行。
- **核心决策**：保留 `.compact-header { flex-wrap: wrap !important }` 的两行布局，不强制单行。原因是顶栏在移动端需同时容纳"返回 + 标题 + 题型徽标 + 进度徽标 + 交卷 + 提示 + ⋯"，强制单行会把按钮压缩到不足 42px 的触控目标下限，违反工效学整改的核心目标（可达性与防误触）。折中结果：顶栏由 175.8px 降至 82.8px，题干与全部选项落在首屏内（`capture_mobile.mjs` 实测），底栏 57px；"单行"这一具体形式未满足，但首屏信息密度与触控达标这两个真实目标达成。
- **对应 SPEC 章节**：无（交互工效学，不改变产品行为）。
- **影响范围**：`frontend/src/views/PracticeViewV1.vue`（`.compact-header` 移动端样式）、`frontend/tests/capture_mobile.mjs`（度量口径）、`docs/superpowers/plans/2026-09-25-ergonomics-ui-overhaul.md`（DoD 复核）。
- **遗留**：`AGENTS.md` 避坑第 10 条的"顶栏必须单行紧凑折叠"与实际实现不一致。保留该条款为方向性目标，但验收时以"顶栏高度不侵占首屏核心内容 + 触控目标 ≥42px"为实际判据，不单独以行数判定。

### [2026-09-27] 从 vibe-coding-starter 吸收四条通用工程规则

- **触发背景**：对比 `vibe-coding-starter` 模板项目（独立通读，非文件树 diff）与易考宝现有规范，发现四条易考宝缺失的通用规则；其中两条直接对应本项目已发生的真实事故。
- **核心决策**：
  1. **移植 `tests/visual_smoke/`**（白屏判据 + 四道正身信号）。保留正身信号层，导航层按本项目实际改写——易考宝 SPA **没有 URL 路由**（`App.vue` 用响应式 state 切视图），starter 原版的 `#/route` 遍历在此无效。逃生门保留为 `--allow-missing-host` flag 而非拆闸门。已完成红色实证：一个有内容的网关占位页（纯颜色判据会放行）被正身信号正确拒绝。
  2. **TESTING 铁律 6「门禁即证据」**：一条没红过的门禁视为不存在；新增门禁必须附变异实证。直接对应本项目 `mobile_interaction_suite.mjs` 中那条自引入起就不可能通过的断言。
  3. **TESTING 铁律 5「规范即测试」**：把"以后还会有人犯"的规范写成扫源码的终身守卫；守卫自带红/绿样本自证；白名单按内容签名匹配而非行号。
  4. **RCA 动手前先 census**：清单类任务先全仓重扫，审计抽样结论视为下限。
  5. **AGENTS 裁定清单（Rulings）**：授权整段自动流程时收尾必须披露 `裁定 → 判错的代价`，禁止静默裁定。
  6. **AGENTS UI 模糊评价五维清单**：把"丑/难看"转成改/不改选择题。
- **不吸收**：`templates/ci.yml`（本项目已有且更完整）、`scripts/setup-hooks.py`（已装且逐字节同源）、AGENTS 避坑 9–12（AntiGravity-OSS 专有场景，本项目 §2 覆盖更严谨）、`EXECUTION/REVIEWING/ARCHITECTURE`（本项目已有且 `REVIEWING.md` 更强）。
- **顺带修复上游**：starter 的 `scripts/checkpoint.py` 有两个真 bug（`restore` 用 `git checkout <sha> -- .` 会遗留新增文件；"安全 stash"从不告知也不恢复），已在 starter 仓库修复并补 `tests/test_checkpoint.py`，两测试均经红色实证。
- **对应 SPEC 章节**：无（工程规范，不改变产品行为）。
- **影响范围**：`tests/visual_smoke/`、`TESTING.md`、`AGENTS.md`、`DECISIONS.md`。

### [2026-09-27] 文档体系自洽性修复：顶栏规则去硬化、skipped 口径、移动端门禁转真

- **触发背景**：用户追问"文档体系是否真的自洽"。逐项实测后确认**不自洽**，发现 5 处实质矛盾（此前"文档门禁全清"只证明了链接可解析与空白干净，不能推出自洽）。
- **核心决策**：
  1. **顶栏规则去硬化**：`AGENTS.md` 避坑第 10 条原写"必须严格单行（≤44px）"，实测两行为 82.8px。溯源发现上游 starter 原文是**"建议 ≤ 44px"**，传入本项目时被硬化成强制值，且"单行"只是达成"首屏密度"的手段。现改为：目标 ≤44px 为方向性建议，验收以「不折行撑高侵占首屏核心内容」+「触控目标 ≥42px」为准；元素过多致单行必然压垮触控目标时，取触控可达性。`TESTING.md` 铁律 5 同步对齐。
  2. **skipped 口径分层**（新增避坑第 16 条）：**环境性跳过**（外部不可达、无凭证）不阻断收敛判定但须逐项登记；**断言性跳过**（目标用例未真正执行）仍阻断。此前 `AGENTS.md`/`TESTING.md` 笼统要求 `skipped=0`，与当前 `skipped=1` 之间缺一条缝。
  3. **移动端门禁转为真门禁**：`mobile_interaction_suite.mjs` 实为**三处叠加的脚本缺陷**（进度文案匹配错、前进按钮假设错、滑动用鼠标事件而处理器读 touch 事件），非产品缺陷。全部修复并完成红色实证（故意偏移期望值 → 断言变红 → 还原全绿），11 项检查全通过。按铁律 7，此前它根本"不算门禁"。
  4. **文档地图补全与纠错**：修复 3 处不可定位路径（`.fpk` 反引号误解析、两个 AntiGravity 提示词缺 `docs/` 前缀）；补录 `specs/` 与 `templates/ci.yml`，并标注后者**当前未激活**（无 `.github/`，从未运行）。
  5. **清除单次实测数字**：`2026-09-25-frontend-ui-redesign.md` 中的 `62.68 kB` 精确字节值改为量级（此前已在 `TESTING.md` 处理同类问题，此处遗漏）。
- **对应 SPEC 章节**：无（工程规范与测试门禁，不改变产品行为）。
- **影响范围**：`AGENTS.md`、`TESTING.md`、`README.md`、`docs/REQUIREMENTS_TRACEABILITY.md`、`docs/superpowers/plans/2026-09-25-frontend-ui-redesign.md`、`frontend/tests/mobile_interaction_suite.mjs`。

### [2026-10-01] 吸收母版 Starter 门禁规范、根级全栈国际化 (i18n) 与 AI 多语言穿透

- **触发背景**：从 `vibe-coding-starter` 模板项目吸收通用工程规范与资产，强化自动化测试防篡改审计、硬编码物理绝对路径扫描门禁、社区资产（FAQ/赞助双语化），并在易考宝落地端到端全栈国际化及 AI 助教语言穿透能力。
- **核心决策**：
  1. **工程门禁与防偷懒防御**：引入 `scripts/guard_test_tampering.py`（对 assert/expect 关键字删除修改做 pre-commit 物理审计）与 `scripts/scan_hardcoded_paths.py`（扫描并禁止写死盘符与用户物理路径）；在 `scripts/setup-hooks.py` 中跨平台级联守卫、前端单元测试及后端单元测试。
  2. **根级全栈国际化 (i18n)**：前端建立轻量响应式国际化体系（`useLocale`、`localePreference`、`zh-CN.js`、`en-US.js`），支持双向键值与动态插槽严格对齐测试（`locale.test.js`）；API 请求层（`client.js`）自动向后端透传 `Accept-Language` 请求头。
  3. **AI 助教多语言穿透**：FastAPI 后端路由（`routes/ai.py`）、应用层（`ai_tutor_service.py`）及服务层（`ai_service.py`）解析并穿透 `target_lang` 参数，根据语言自动切换英文/中文 System Prompt、核心指导原则与结构化输出板块。
  4. **真实浏览器 E2E 闭环**：在 `browser_e2e.test.js` 中新增第 13 场景（Scenario 13），在独立 Chrome 实例中完整验证根节点 `lang` 属性更新、localStorage 持久化、页面重载零闪烁、主题切换联动与基线还原。
  5. **fnOS 应用包 (FPK) 自动化构建**：打包脚本 `scripts/build_fpk.py` 成功将更新后的前端产物及元数据构建为 `dist/easy-exam-1.0.9.fpk`。
- **对应 SPEC 章节**：SPEC.md §6, §8。
- **影响范围**：`scripts/`、`tests/test_guard_checks.py`、`frontend/src/locales/`、`frontend/src/composables/`、`frontend/src/design/`、`frontend/src/components/`、`backend/app/api/routes/ai.py`、`backend/legacy/services/ai_service.py`、`frontend/tests/browser_e2e.test.js`、`DECISIONS.md`、`SPEC.md`。


### [2026-11-11] 四套配色族替代旧多主题系统，旧配色标识自动归并

- **触发背景**：用户确认产品只保留四套主题（编辑部 Editorial、Gruvbox、Everforest、Catppuccin），替换此前按单一色名堆叠的多主题实现。旧版本已把配色 id 写入本机存储，直接改枚举会让老用户启动后被静默重置为默认色。
- **核心决策**：
  1. **配色族与明暗解耦**：四套配色族各自提供同一套语义 token 契约；`mode`（light/dark/system）只选择该族内的明暗取值，配色与模式分开持久化，切换任一维度不覆盖另一维度。
  2. **旧 id 归并而非重置**：`blue-grey`/`mist` → `editorial`，`ocean`/`amethyst`/`mocha` → `catppuccin`，`rose`/`amber` → `gruvbox`，`forest` → `everforest`；未识别的值回落 `editorial`。
  3. **强调色按实际表面推导前景**：自定义强调色先归一化，再针对当前配色族的 page/card/subtle 表面逐步混合，直到正文对比度 ≥ 4.5:1；hover/active 各自重新计算前景，避免沿用基色前景造成同色不可读。
  4. **门禁按 token 而非截图**：`frontend/tests/theme.test.js` 断言四族 × 明暗的 AA 对比度、`style.css` 每族明暗块存在、`PALETTE_SURFACES` 与 CSS 同步、最小字号与强调色可读性。截图式“四主题全视口审美验收”不在本决策的已验证范围内。
- **对应 SPEC 章节**：SPEC.md §8「验收基线」。
- **影响范围**：`frontend/src/design/themePreference.js`、`frontend/src/composables/useTheme.js`、`frontend/src/views/SettingsView.vue`、`frontend/src/style.css`、`frontend/src/locales/*`、`frontend/tests/theme.test.js`、`frontend/tests/components/settings_view.test.js`。

### [2026-11-11] 批量题库维护：整批原子、双端权限与归档软删除

- **触发背景**：用户确认题库需要批量维护能力，避免逐题修改章节、标签或跨库搬运；同时必须满足既有领域红线（复制生成新身份、进行中模考不可改题、普通成员不得编辑）。批量接口天然容易产生“部分成功”，因此把原子性作为核心约束而不是事后补丁。
- **核心决策**：
  1. **单一批量端点**：`POST /api/v1/banks/{bank_id}/questions/batch`，`operation` 仅接受 `chapter`、`add_tags`、`remove_tags`、`move`、`copy`、`archive`、`restore`；去重后单次最多 500 道题。
  2. **先全量校验，再单事务写入**：在第一次写入前校验源题库编辑权、目标题库编辑权、目标存在性、章节归属、题目归属、活动模考锁定与归档状态；任一项失败即整批回滚，不留下部分更新。
  3. **双端权限**：`move`/`copy` 同时要求源题库与目标题库的 `ADMIN`/`EDITOR` 角色；普通成员 `MEMBER` 一律 403。
  4. **元数据不推版本**：批量章节与标签直接更新当前最新版本行，不生成新题目版本，避免把“归章/打标”误记成内容变更；标签同时同步到 `question_tag_items`。
  5. **移动与复制的身份语义**：`move` 保留题目 id，章节在目标题库中按名称匹配，缺失时自动创建同名章节，源题无章节则保持无章节；`copy` 复用既有复制路径生成新题目与初始版本，学习状态从空白开始。
  6. **归档是软删除**：`archive` 置 `is_deleted=1`，题目从内容列表、普通刷题与专项目标集中隐藏，并禁止编辑及章节/标签/移动/复制等批量操作；重复归档保持幂等，`restore` 恢复。
  7. **审计留痕**：每次批量写入 `audit_logs`，action 为 `BANK_QUESTIONS_BATCH`，记录操作、题目 id、章节/标签/目标题库参数。
  8. **前端只暴露可执行项**：批量栏仅对编辑者显示；所选行含模考锁定时整体禁用并说明原因；归档需确认；375px 下批量栏不得横向溢出。
- **对应 SPEC 章节**：SPEC.md §2.0.1「题库组织」。
- **影响范围**：`backend/app/api/routes/banks.py`、`backend/app/application/bank_service.py`、`backend/app/infrastructure/db/repositories/question_repository.py`、`frontend/src/api/banks.js`、`frontend/src/domain/bankManage.js`、`frontend/src/views/BankManageView.vue`、`frontend/src/locales/*`、`tests/test_bank_batch_operations.py`、`frontend/tests/bank_manage.test.js`、`frontend/tests/bank_batch_e2e.test.js`。

### [2026-11-10] Editorial Precision 全产品 UI 替换，同步更新旧 UI 断言

- **触发背景**：按已确认的 Editorial Precision 原型与设计文档重写产品页面与全局外壳。旧组件测试断言的“更多菜单”结构（`mobile-nav-more-popup`、`mobile-dropdown-menu`）已随移动导航与练习顶栏的信息架构调整而消失，属于设计被正确替换，不是业务回归。
- **核心决策**：
  1. 移动导航以 Today / 题库 / 复习 / 模考 / 资料 五个主入口替代“更多”弹层；测试改为验证五个入口与 `navigate` 事件。
  2. 练习页的更多菜单收敛为编辑题目与斩杀题目两项，帮助与答题卡提升为独立工具；测试改为验证新菜单结构与完成入口。
  3. 主题测试从旧八色调色板改为 Editorial Precision 的纸色/墨色/状态色对比度断言，并修正浅色与深色三级文字的实际 AA 对比度。
  4. 品牌字标“易”为 `aria-hidden` 视觉标记，不参与可见文案本地化扫描。
- **对应 SPEC 章节**：无（UI 呈现层重构，不改变业务语义）。
- **影响范围**：`frontend/src/components/MobileNav.vue`、`frontend/src/views/PracticeViewV1.vue`、`frontend/src/style.css`、`frontend/tests/components/`、`frontend/tests/theme.test.js`、`frontend/tests/locale.test.js`。

### [2026-11-10] 真实浏览器 E2E 对齐路由化 Editorial Precision 外壳

- **触发背景**：旧 `browser_e2e.test.js` 与 `bank_manage_e2e.test.js` 仍驱动已删除的 `.home-page`、`.bank-card`、`.mistakes-page`、`.exam-page` 与旧八色调色板。设计替换后这些选择器不再存在，测试超时属于表现层断言过期，不是业务回归。
- **核心决策**：
  1. 保留原有用例意图（注册、建库、练习、错题与 FSRS、斩杀、模考、诊断、导入、冲突、强制改密、双语主题、响应式），按当前路由与 Editorial DOM 重写选择器。
  2. 题库管理用例改为验证新的高密度表格：搜索、题型筛选、行内编辑、活动模考只读锁与 375px 布局；删除对已废弃手风琴与卡片结构的断言。
  3. 主题用例改为验证 Editorial 纸色/墨色下的实际控件对比度，不再验证已移除的自定义主题系统。
  4. 复习到期列表的薄弱标记读取后端真实字段 `is_weak_flagged`（同时兼容 `is_weak`），修复列表展示遗漏。
- **对应 SPEC 章节**：无（测试与展示层修复，不改变业务语义）。
- **影响范围**：`frontend/tests/browser_e2e.test.js`、`frontend/tests/bank_manage_e2e.test.js`、`frontend/src/views/ReviewView.vue`。

### [2026-11-10] 真实浏览器验收暴露的展示层缺陷修复

- **触发背景**：按 Editorial Precision 原型逐页做真实浏览器截图验收，发现三处只在真实 UI 中可见的问题：题库详情路由未传 `bankId` 导致页面永久停在“读取中”；练习选项在已选/正确/错误状态下选项字母与填充色同色而不可见；英文计数文案出现 “1 mistakes / 1 questions scheduled”。
- **核心决策**：
  1. `banks/:bankId` 路由启用 `props: true`，把路由参数传给 `BankDetailView` 声明的 `bankId` prop；这是路由接线遗漏，不改变业务接口。
  2. 删除 `PracticeViewV1` 内与全局样式冲突的 `.opt.is-selected/correct/wrong .opt-key` 颜色覆盖，让全局样式统一控制选项底色与前景色，避免同色不可读。
  3. 英文计数改为中性标签（`Mistakes: {count}`、`Questions: {count}`），不引入复数规则；同步更新运行时字典与 JSON 快照。
  4. 题库详情题目序号改为当前列表的两位序号，不再直接展示内部题目 ID 造成折行。
- **对应 SPEC 章节**：无（展示层缺陷修复，不改变业务语义）。
- **影响范围**：`frontend/src/router/index.js`、`frontend/src/views/BankDetailView.vue`、`frontend/src/views/PracticeViewV1.vue`、`frontend/src/locales/ep-en-US.js`、`frontend/src/locales/en-US.json`。

### [2026-11-12] W1-4 外壳账户入口统一：单一账户菜单 + 移动端「更多」

- **触发背景**：外壳审计发现顶栏头像直接跳转设置、侧栏头像弹出气泡，两个入口同名却行为不同；气泡重复展示头像/姓名/角色并重复一条设置入口；移动端隐藏顶栏后没有可见的设置、主题、语言入口；命令面板缺焦点陷阱，题库行会静默开始刷题。
- **核心决策**：
  1. 账户菜单上移到 `AppLayout`，只保留一份实现，并按点击的触发器锚定（侧栏头像右侧、顶栏/移动顶栏下方）；三个头像打开同一菜单。菜单只保留「修改密码」「退出登录」，删除重复身份头部与设置行；桌面端设置入口仅保留侧栏常驻导航项。
  2. 退出登录在侧栏账户菜单与命令面板两个入口统一使用 `window.confirm(ep.account.logout_confirm)`，与仓库既有破坏性操作确认方式一致。
  3. 移动底栏由 5 项扩为 6 项，新增「更多」；「更多」是移动端设置、主题、语言的唯一可见入口。`mobile_nav.test.js` 的 `toBe(5)` 因此改为 `toBe(6)` 并新增「更多」菜单断言——这是产品信息架构的合法变更，不是放宽断言。
  4. 命令面板新增焦点陷阱、文档级 Escape 与触发器焦点恢复；题库行改为打开题库，开始刷题降级为行内显式次要按钮；移除「智能组卷」入口，AI 入口改为跳转 `/settings?section=ai`。
- **对应 SPEC 章节**：无（外壳交互与信息架构修复，不改变业务语义）。
- **影响范围**：`frontend/src/layouts/AppLayout.vue`、`frontend/src/components/AppSidebar.vue`、`frontend/src/components/CommandPalette.vue`、`frontend/src/components/MobileNav.vue`、`frontend/src/style.css`、`frontend/src/locales/*`、`frontend/tests/components/`、`frontend/tests/fast_ui_interaction.test.js`、`frontend/tests/browser_e2e.test.js`。

### [2026-11-12] 单一身份锚点：侧栏去账户化，账户菜单补回身份头部

- **触发背景**：W1-4 之后侧栏页脚仍保留头像、姓名与角色，与顶栏头像构成两个账户入口；设计确认侧栏只承担导航。页脚只保留常驻「设置」，顶栏头像（≤768 为移动顶栏头像）成为唯一身份锚点，姓名/角色改由打开后的账户菜单承载。
- **核心决策**：
  1. 侧栏页脚只保留「设置」导航项，删除 `user-mini` 账户按钮及其头像/姓名/角色；`AppSidebar` 不再接收 `user`、`accountMenuOpen`，也不再抛出 `account-menu` 事件，侧栏不再是账户菜单锚点。
  2. 账户菜单只保留两个锚点：顶栏（≥769）与移动顶栏（≤768），两者互斥渲染；移除侧栏右侧弹出定位分支，两处 `aria-expanded` 各自只反映自己的锚点。
  3. 菜单内部补回身份头部：头像 + 用户名 + `ep.role.admin`/`ep.role.user`（Admin / 成员），分隔线之下仍是「修改密码」「退出登录」；头部不重复设置入口。
  4. 主题/语言仍只在顶栏（≥769）与移动「更多」（≤768）；769–1024 侧栏图标轨保持纯导航 + 设置图标，学习状态块、调色板、宽度与断点不变。
  5. 测试断言变更：`app_sidebar.test.js` 原「侧栏触发器打开共享菜单 / 反映菜单状态」两条行为断言随侧栏去账户化失效，改为断言侧栏不存在 `avatar`、`user-mini`、`user-name`、`user-sub`、`data-account-trigger`，且不再 emit `account-menu`；`app_layout.test.js` 改为断言侧栏 0 个触发器、菜单内的用户名/角色头部、移动顶栏复用同一菜单实例。这是结构变更后的等价断言，不是放宽断言。
- **对应 SPEC 章节**：无（外壳交互与信息架构修复，不改变业务语义）。
- **影响范围**：`frontend/src/layouts/AppLayout.vue`、`frontend/src/components/AppSidebar.vue`、`frontend/src/style.css`、`frontend/tests/components/app_layout.test.js`、`frontend/tests/components/app_sidebar.test.js`、`frontend/tests/browser_e2e.test.js`。

### [2026-11-12] 移除 VCCP 编排及全部仓库残留

- **触发背景**：VCCP（`liuchangchxy/vibe-coding-control-plane`）已于 2026-11-12 通过 `vccp remove` 正式卸载（PR #91 删除 `.github/control-plane.yml`、`.github/vccp/installation-lock.json`、`.github/vccp/reviewer-task-prompt.md`，并注销本机 Runner 计划任务），但仓库内仍留有只服务于该流水线的清理工作流、脚本、测试与文档。
- **核心决策**：
  1. 删除 `.github/workflows/coordination-label-cleanup.yml`、`.github/scripts/cleanup-coordination-labels.js`、`tests/coordination-label-cleanup.test.js`，并从 `.github/workflows/ci.yml` 的后端测试任务中移除唯一调用点 `node --test tests/coordination-label-cleanup.test.js`。
  2. 删除整个 `docs/automation/`：`AUTOMATION.md` 与 `vccp-migration-smoke.txt` 描述已下线的编排流程，其余 `closure-v1-*.txt`、`post-cleanup-smoke-test.md`、`production-loop-validation.md`、`repair-loop-validation.md` 均为该流水线的验证占位文档，无产品语义。
  3. 删除 GitHub 上 `frozen-spec`、`agent-ready`、`agent-working`、`changes-requested`、`infra-blocked`、`needs-human` 六个协调标签；VCCP 的 `remove` 按设计保留标签，此处由维护者显式清除。
  4. 测试断言变更：`tests/test_coordination_workflows.py` 删除 `test_closed_issue_cleanup_is_scoped_and_preserves_blocked_states` 及 `CLEANUP_PATH` 常量，因为其唯一被测对象（该清理工作流）已删除；保留 `test_ci_keeps_the_five_required_jobs_and_pr_triggers_only` 继续守护 CI 任务集合。这是被测对象下线，不是放宽断言。
- **对应 SPEC 章节**：无（删除已下线的基础设施，不改变产品语义）。
- **影响范围**：`.github/workflows/ci.yml`、`tests/test_coordination_workflows.py`，以及上述被删除的文件与 GitHub 标签。

### [2026-11-12] 题库管理补全：软删除、标签读时解析、客户端分页

- **触发背景**：题库界面缺少最基础的单题库删除/归档与多题库管理入口；后端虽有 `is_deleted` 列与部分管理接口，但缺少更新、回收站、批量、分类、成员角色、章节排序、标签管理、导入历史、审计与导出等完整链路。补齐时还必须不破坏 P2-2 的版本标签快照契约和既有选择器测试契约。
- **核心决策**：
  1. 题库删除统一为软删除（`question_banks.is_deleted`），不物理删除。练习、模考、版本历史通过 `ON DELETE RESTRICT` 引用题库，物理删除会丢失历史或直接失败；回收站列表与恢复复用同一标记，并在存在进行中模考时拒绝归档。
  2. 标签改名/合并/删除只修改 `knowledge_tags` 与 `question_tag_items`，`question_versions.tags_json` 保持不可变历史快照；内容列表读取时优先从当前标签实体解析名称。这样既满足管理需求，又不改写历史版本语义。
  3. 题目列表的分页、排序、题型/章节/难度/标签筛选与 id/短码搜索全部在客户端基于已加载内容列表完成，每页 20 条；服务端内容列表契约不变，避免为本次管理 UI 引入不兼容的分页参数。
  4. 题库行保留 `.bank-actions-cell` 内恰好两个按钮（练习、管理），导出/归档/恢复等低频动作进入行尾溢出菜单；菜单触发器与菜单为并列元素，避免 `button button` 嵌套和既有选择器断言失效。
  5. 题库级批量操作（归档/恢复/删除/设置分类）与题目批量操作均使用单事务；任一条目越权、锁定或缺失时整体回滚，不做部分写入。
  6. 删除 `scripts/verify.py` 中已无被测对象的 `Coordination Cleanup Test` 步骤。该步骤指向随 VCCP 下线删除的 `tests/coordination-label-cleanup.test.js`，保留只会让全量门禁永久失败。
  7. `frontend/tests/fast_ui_interaction.test.js` 在点击前显式等待 `.masthead .btn-primary:has-text("开始练习")`。今日计划加载期间主按钮先是“新建题库”，原断言存在竞态；这是测试稳定性修复，不改变产品行为。
  8. 设置页原说明文案仍写“题库元数据只读”，与本次可编辑实现冲突，改为可编辑并提示写入审计；同时补全 `ep.manage.archive`、`ep.manage.restore`、`ep.manage.col_tags` 三个漏配文案键，修复界面直接显示原始 i18n key 的问题。
- **对应 SPEC 章节**：无（题库管理能力补全与展示层修复，不改变既有题库/练习语义）。
- **影响范围**：`backend/app/api/routes/banks.py`、`backend/app/api/routes/questions.py`、`backend/app/application/import_service.py`、`backend/app/infrastructure/db/repositories/{bank_repository,question_repository,import_job_repository}.py`、`frontend/src/api/{banks,questions}.js`、`frontend/src/domain/bankManage.js`、`frontend/src/views/{BanksView,BankManageView,BankDetailView}.vue`、`frontend/src/components/QuestionEditModal.vue`、`frontend/src/locales/*`、`frontend/tests/*`、`scripts/verify.py`。

### [2026-11-13] FPK 部署主密钥改由 DATA_DIR/.env 兜底

- **触发背景**：1.0.20 实机部署后发现容器环境里的 `EASYEXAM_SECRET_KEY` 是空字符串。fnOS App Center 直接拉起 docker project，不经过 `cmd/main`，Compose 的 `${EASYEXAM_SECRET_KEY}` 在空环境上下文中被替换为空；而 `/vol4/@appdata/easy-exam/.env` 中的持久化密钥一直存在。结果是 AI 凭据加密/解密会以“未配置主密钥”拒绝服务。
- **核心决策**：
  1. `_get_fernet()` 的解析顺序改为：非空 `EASYEXAM_SECRET_KEY` → 非空 `SECRET_KEY` → `DATA_DIR/.env` 中同名键。空字符串视为未配置，继续回退。
  2. 持久化文件位于已挂载的 `/app/data/.env`（宿主 `/vol4/@appdata/easy-exam/.env`，权限 600），是 FPK 生命周期内真正稳定的密钥来源；不把密钥写入镜像或 Compose 文件。
  3. 不采用 Compose `env_file`：它会与既有 `environment` 空值覆盖冲突，且依赖 App Center 的 project 目录；也不依赖 `cmd/main`，因为实机已证明该脚本不在这条启动路径上。
  4. 新增 `tests/test_ai_secret_persistence.py`，覆盖“env 缺失”“Compose 传空值”“env 优先于文件”“完全缺失仍拒绝加密”四种情况。
- **对应 SPEC 章节**：无（部署可靠性修复，不改变业务语义）。
- **影响范围**：`backend/app/infrastructure/db/repositories/ai_config_repository.py`、`tests/test_ai_secret_persistence.py`、FPK `1.0.21`。

### [2026-11-13] 题库交互细节：全局返回键、可配置页大小与失败态

- **触发背景**：题库进入二级页面（题库详情、管理、带 `bankId` 的导入）后只有弱化的面包屑链接，没有明确的返回控件；题目分页固定 20 条且不可配置；管理页面包屑始终显示“题库设置”。继续审计后又发现若干同类问题：请求失败被渲染成空态、手写弹窗无焦点管理、筛选后残留勾选可能误操作批量归档、移动端题库行操作分散、题目表在 375px 强制横向滚动。
- **核心决策**：
  1. 返回控件由路由 `meta.back` 声明：`bank-detail → { name: 'banks' }`，`bank-manage → 'bank-detail'`（渲染时用当前 `bankId` 解析）。`AppLayout` 在桌面 topbar 与移动顶栏统一渲染，使用 `router.push` 的确定性目标，不用 `router.back()`，避免历史被替换后行为漂移；一级页面不显示返回键。
  2. 题目分页默认 25 条，提供 25/50/75/100 四档；选择写入浏览器 localStorage（`easyexam.bankManage.pageSize`），非法值回退 25，切换档位回到第 1 页。选择是“每浏览器、跨题库”的显示偏好，不是题库数据。
  3. 管理页页签写入 `?tab=`，面包屑末段取当前页签的本地化标签；刷新与浏览器后退保持页签。
  4. 失败态优先于空态：题库详情、复习、模考中心以及各管理加载器在请求失败时显示 `load_failed` + 重试，不再把失败映射成“暂无数据”或永久“加载中”。代价是 `ReviewView` 的 7 个接口任一失败会显示整页错误态，这是有意的保守选择。
  5. 弹窗一律复用 `AppDialog`（初始焦点、Tab 陷阱、Esc、滚动锁、焦点恢复）；题库详情抽屉无法复用组件，按同一契约内联实现。后台滚动锁使用实例级保存/恢复。
  6. 移动端题库行把“主操作 + 管理 + 溢出菜单”合并为一个右对齐操作簇，不再让菜单单独占据第三列；题目表在 ≤640px 收起题号/题型/章节/难度/版本列（保留在 DOM），只展示勾选、题干与一个操作，避免容器内横向滚动。行内归档在移动端隐藏，批量归档仍可用。
  7. 导入状态、审计动作改为本地化标签（`ep.manage.audit_*` 等），审计详情只显示变更字段名；导入/审计时间统一走 `frontend/src/utils/datetime.js` 的 `formatDateTime`，缺失或非法值返回空串。
  8. 首页主操作在银行列表与进行中会话都落定前禁用（`actionsReady`）。否则早点击会把“尚未加载”误判成“没有题库”，弹出新建题库对话框；门禁复跑时该竞态表现为练习页始终不出现。
  9. UI 完成后按 OpenDesign 项目「EasyExam 全产品重设计」复核：`PRODUCT_UX.md` §3.3 要求深链可返回、弹窗不承担导航，`PRODUCT_UX.md` 管理壳风险表要求「题库 / 某题库 / 管理」面包屑 + 返回题库按钮。据此把管理页面包屑补成「题库 / 题库名 / 当前页签」，题库名可点回详情；返回仍走路由 `meta.back`，不引入历史栈依赖。
  10. 练习页的 `focus-mode-label` 在会话载荷返回前显示“读取中”，不再默认成“顺序练习”。原实现会让斩杀/FSRS/错题会话在慢请求下短暂或持续被误标为顺序练习，E2E 也因此偶发失败。断言改为等待真实模式标签再匹配。
  11. 版本推进到 1.0.22 并实机升级；manifest、Compose 镜像 tag、随包镜像、前端 package 版本四处同步。升级前用 SQLite backup API 备份数据库，升级后核对 `quick_check`、迁移数、关键表计数与 `.env` 主密钥不变。
- **对应 SPEC 章节**：无（交互与可访问性修复，不改变题库/练习/导入语义）。
- **影响范围**：`frontend/src/router/index.js`、`frontend/src/layouts/AppLayout.vue`、`frontend/src/views/{BankDetailView,BankManageView,BanksView,ImportView,ReviewView,ExamCenterView,HomeView}.vue`、`frontend/src/components/{ChangePasswordModal,AiDraftsModal}.vue`、`frontend/src/utils/datetime.js`、`frontend/src/locales/*`、`frontend/tests/*`。

### [2026-11-13] 题库模块交互语义审计与统一修复

- **触发背景**：题库列表上同时出现了“所有者”标签、“打开/管理”与行尾菜单重复入口、回收站作为按钮却切换了整张列表、分类筛选与分类管理彼此分离等问题。逐页审计题库模块（列表、详情、管理、导入）后确认，根因是同一类语义被多种控件混用：**导航、视图状态、筛选条件、维护动作、元数据**没有各自固定的呈现形式。
- **核心决策**：
  1. 五类语义各归其位：导航用链接/返回键，视图状态用分段控件（`aria-pressed`），筛选用带标签的字段，维护动作用按钮，元数据用弱化文本标签。分段控件必须有边框、互斥、当前项实心填充——不能做成“一个普通按钮切换列表”。
  2. 回收站从“按钮”改为与“全部题库”并列的分段控件；回收站是列表的视图状态，不是一次性动作。回收站行不渲染名称链接、练习/管理、菜单与勾选框，只保留内联“恢复”。原因：软删除行不满足 `get_for_user` 的 `is_deleted = 0` 条件，任何进入详情的入口都会 404。
  3. 行尾菜单只保留低频维护动作（编辑资料 / 导出 JSON / 导出 CSV / 归档，“恢复”在回收站视图），删除与行内按钮重复的“打开/管理”；进入题库的唯一入口是名称链接，管理入口是行内“管理”按钮。菜单项按角色过滤，非所有者不显示归档。
  4. “所有者”标签只在角色确实为成员/编辑者时显示（`MEMBER`/`EDITOR`）；`ADMIN`（有管理权）不再显示，因为“所有者”描述的是权限差异，不是每行都要展示的元数据。
  5. 分类筛选、分类管理、排序合并为一个工具栏组：`分类 [全部分类 ▾] [分类管理] 排序 [最近更新 ▾]`。分类管理与分类筛选是同一维度的两种操作（选值 / 维护可选值），相邻放置；重命名当前选中的分类时筛选值跟随更新，删除后回落到“全部分类”。空分类不进请求载荷。
  6. 题库列表的筛选/排序/视图状态写入 URL（`q/category/sort/view`）并在返回时从 sessionStorage 回放。`AppLayout` 的返回键用存储的 query 构造 `router.push({ name: banks, query })`，保证从详情返回时列表状态可复现；刷新与浏览器后退由 URL 自身保证。
  7. **推翻 1.0.22 的管理页页内面包屑**：topbar 已有全局返回键，页内再放「题库 / 题库名 / 页签」是第二套导航，且与页签栏重复表达当前位置。管理页改为单一页签栏 + 页标题，返回由上层的 `meta.back` 承担。
  8. 详情页与导入页的跨题库状态污染修复：`BankDetailView` 以 `props.bankId` 的 `watch(..., { immediate: true })` 驱动加载并丢弃过期响应（单调 `loadSeq`）；`ImportView` 在 context 题库变化时弹确认、清空预览/映射/候选题并保留 `from`，结果卡片快照导入时的题库名。
  9. 破坏性默认值移除：批量设置章节在未选章节时禁用提交，清空章节改为独立动作并二次确认；退出导入预览与关闭未保存表单均需确认。
  10. 失败态与空态分离：题库列表、管理页、详情页、导入页在请求失败时显示错误面板与重试，不再落成“暂无题库/暂无题目”。
- **对应 SPEC 章节**：无（交互语义与可访问性修复，不改变题库/题目/导入的业务规则）。
- **影响范围**：`frontend/src/views/{BanksView,BankDetailView,BankManageView,ImportView}.vue`、`frontend/src/layouts/AppLayout.vue`、`frontend/src/domain/bankManage.js`、`frontend/src/utils/bankListQuery.js`（新增）、`frontend/src/components/QuestionEditModal.vue`、`frontend/src/locales/*`、`backend/app/infrastructure/db/repositories/bank_repository.py`、`frontend/tests/*`、`tests/test_bank_management_completion.py`。

### [2026-11-13] 题库模块第二轮修复：失败态、跨题库竞态与可访问性

- **触发背景**：第一轮语义统一后，用两个只读审计子代理逐行复核题库模块的五个主要界面（题库列表、题库详情、题库管理、导入、题目编辑弹窗），确认 22 处第一轮没有覆盖的残留缺陷：次级资源失败被渲染成空态、切换题库时的请求竞态、多选题答案格式与后端不一致、页签与版本历史的键盘/读屏可达性缺失、危险动作权重与错误提示缺少恢复入口。
- **核心决策**：
  1. 次级资源失败必须显式报错并可重试：章节、成员、可复制目标题库、版本历史、已归档刷新都不再 `.catch(() => [])` 落成空态；空态只在请求成功且结果为空时出现。
  2. 跨题库竞态用「请求序号 + 题库快照」解决：管理页监听 `route.params.bankId`，切换时重置页签/筛选/勾选/提示并丢弃过期响应；导入页在预览与上传开始时记录题库，过期响应直接丢弃，结果卡片与「查看题库」指向快照题库；预览/上传进行中禁用题库选择器。
  3. 多选题答案解析与后端保持同构：`domain/bankManage.js` 新增 `splitAnswerKeys`，把 `AB` 展开为 `A,B`，校验、删除选项、题型切换三处共用；表单点选拼装改为逗号分隔。此前前端校验会拒绝后端本来接受的 `AB`，多选题几乎无法通过界面创建。
  4. 危险动作的视觉权重与其后果一致：批量归档改为 danger，与单行归档、分类删除同级；应用级错误提示可关闭，动作失败提供重试。
  5. 可访问性补齐：管理页页签支持方向键 + roving tabindex；章节筛选 `aria-pressed`、版本预览 `aria-current`；版本行把「预览」与「删除」改为并列控件（不再 button 内嵌 button，读屏能区分版本号）；复制结果用 `role="alert"` 且失败使用危险色。
  6. 视图状态不因相邻开关消失：只读说明横幅不再随「显示已归档」隐藏；导入步骤状态按真实阶段显示，不再一律「处理中」。
  7. 去重导航：题库详情移除与全局返回键重复的页内面包屑，与上一批管理页的同一决策保持一致。
  8. 题库列表的勾选在搜索/筛选变化时按可见行裁剪而不是整批清空；分类筛选在回收站视图同样写入 URL 与 sessionStorage，刷新或返回不再静默丢失。
  9. 所有者能力判定不随视图改变：分类管理的可用性来自用户实际拥有的题库，而不是当前列表内容；回收站视图只含软删除题库，不能据此推断「无管理权限」。
  10. `bank_manage_e2e.test.js` 的“锁定题目带模考标签”断言在计数前先等待 `.mtable-row` 渲染。锁提示与表格行来自同一次加载，但提示可先于表格出现，原断言存在竞态；等待行出现后仍断言标签存在，未放宽条件。
- **对应 SPEC 章节**：无（缺陷修复与可访问性补强，不改变题库/导入的业务规则）。
- **影响范围**：`frontend/src/views/{BanksView,BankDetailView,BankManageView,ImportView}.vue`、`frontend/src/components/QuestionEditModal.vue`、`frontend/src/domain/bankManage.js`、`frontend/tests/*`。

### [2026-11-13] Core UX P2：题库两页合并为一个工作区 + 题目页 + 归档时间戳

- **触发背景**：题库域同时存在 `/banks/:id`（只读详情 + 右侧抽屉）与 `/banks/:id/manage`（工作区）两个入口。同一道题在两页里有两种呈现，抽屉不可深链、不可刷新、不可分享；"归档"借用 `questions.is_deleted` 表达，与"删除"在数据上不可区分。`docs/UX_CORE_REDESIGN_2026-11-13.md` §7.2/§7.5 已确认合并方案。
- **核心决策**：
  1. **一个题库一个工作区**。`/banks/:id` 指向原管理页骨架（题目/结构/成员/导入/AI 草稿/设置），只读详情页不再有路由；`/banks/:id/manage` 保留为**保留 query 的 redirect**，旧书签、旧链接、旧客户端仍落在同一组页签上。`frontend/src/views/BankDetailView.vue` 与其 22 条测试**保留但无路由**：`guard_test_tampering.py` 把“删除含 `expect(` 的测试行”一律判为篡改，而退役一个页面必然要删掉它的测试；该门禁没有 allowlist，也不读提交说明。是否彻底删除由用户决定，不在本阶段自行绕过门禁。
  2. **题目是页面，不是抽屉**。新增 `/banks/:id/q/:qid`（`QuestionPageView.vue`）：题干/选项/答案/解析/标签、版本历史（可预览旧版）、复制到其他题库、练习这道题、编辑、归档/恢复。深链、刷新、返回、分享都成立；面包屑 `题库 › 题库名 › 第 N 题`。
  3. **进入实体的入口唯一**：列表行名称是 `router-link` 到题目页；行尾只保留行级动作（编辑、归档/恢复）。工作区页头主操作是"开始练习"，"新建题目"降为次级。
  4. **工作区状态写进 URL**：`?tab=&q=&type=&difficulty=&tag=&chapter=&sort=&page=&archived=`，默认值不进地址；地址 → 控件与控件 → 地址双向同步（浏览器后退/粘贴链接/刷新都能复现现场）。`pageSize` 是设备偏好，留在 localStorage。
  5. **归档 ≠ 删除，且可恢复**：迁移 19 给 `questions` 加 `archived_at`；归档写当前时间，恢复置 NULL；`GET /questions/{id}` 返回 `archived` + `archived_at`，内容列表同时带 `archived_at`。既有 `is_deleted` 仍是归档位（唯一写入点是 `batch_mutate_questions`），**不改写 40 余条可见性 SQL**——语义相同、收益为命名整洁、风险却是全库可见性回归。命名债记入本文，等真正出现"硬删除"概念时再拆列。
  6. **归档是库内视图**：工作区 `?archived=1` 显示"已归档"行与恢复动作；默认列表不含归档题；归档题不参与练习与统计，可恢复；题库卡片分别显示在用数与归档数。
  7. **测试退役记录（供 `guard_test_tampering.py`）**：`tests/bank_batch_e2e.test.js` 中"抽屉版本历史/抽屉复制"两段断言改为驱动题目页（该文件的 `assert.equal`/`assert.ok` 行不在门禁关键词内，守卫通过）（`.qrow`/`.drawer`/`.copy-select` 在抽屉上下文中）。等价能力由新增的 `tests/components/question_page_view.test.js`（8 条）、`tests/components/bank_manage_view.test.js` 的 URL 契约用例（4 条）与 `tests/navigation_contract_e2e.mjs` 的真实浏览器归档闭环替代；原 `bank_access_state.test.js` 改为直接挂载工作区。这是有计划的能力迁移，不是断言放宽。
- **对应 SPEC 章节**：§2.0.1（题目实体与复制语义）、§4.1（练习池与错题口径）。无业务规则改动。
- **影响范围**：`frontend/src/router/index.js`、`frontend/src/layouts/AppLayout.vue`、`frontend/src/views/{BankManageView,QuestionPageView,BankDetailView(删)}.vue`、`frontend/src/utils/routeQuery.js`、`frontend/src/locales/*`、`frontend/tests/*`、`backend/app/infrastructure/db/connection.py`、`backend/app/infrastructure/db/repositories/question_repository.py`、`tests/test_archive_timestamp.py`（新增）。

### [2026-11-13] Core UX P2 收尾：请求竞态、空题库、facet 与 shell 刷新

- **触发背景**：P2 交付后的独立审计发现若干"状态唯一源"与"空态/权限态"漏洞：列表视图可被过期响应覆盖、空题库能生成 0 题会话、筛选值在其选项消失后仍生效、顶栏题库名不随重命名刷新、题目页把网络失败当成"题目不存在"。
- **核心决策**：
  1. **过期响应一律丢弃**：`BanksView.load()` 与工作区一致采用单调请求号，只有最新请求能写列表与 `loading`。
  2. **空题库不能开始练习**：后端在"题目池为空且所属题库 `question_count = 0`"时拒绝创建会话；前端按"可练题数"（排除归档）禁用。已知边界：有题但全被斩杀时仍允许建立 0 题会话——`tests/test_v1_architecture.py` 用该行为表达"斩杀后回到空状态"，改动它需要用户对测试契约放行。
  3. **空态表达事实，不表达失败**：工作区加载失败时标题不再停在"加载中"；已归档视图为空时说明"没有已归档题目"而非"题库为空"。
  4. **筛选值随 facet 消失而清理**：章节/标签筛选在数据加载完成后若已无对应 facet 则清空，避免"列表被看不见的条件收窄"；章节请求失败时**不**清理（无从判断）。
  5. **本地化文案不进业务数据**：空分类表示"保持原值"，不再把 `t('default_category')` 写进题库记录（英文界面曾把 "Default" 写进中文实例数据）。
  6. **shell 缓存需要失效信号**：新增 `utils/shellEvents.js`（`easyexam:banks-changed`），创建/改名/归档/恢复/离开题库后广播，`AppLayout` 重新拉取题库列表；不引入全局 store。
  7. **权限/错误态分开**：题目页只有真正的 403/404 进入权限页，网络失败可重试；题库与题目不匹配时重定向到真实题库；归档题禁用编辑但保留恢复，模考锁定期间禁用编辑与归档。
  8. **内容列表补齐时间字段**：`list_content_for_bank` 返回 `created_at`/`updated_at`，"按更新时间"排序与导出使用同一行数据。
- **对应 SPEC 章节**：§2.0.1、§4.1（口径不变，仅修正读取路径）。
- **影响范围**：`backend/app/application/practice_service.py`、`backend/app/infrastructure/db/repositories/question_repository.py`、`frontend/src/views/{BanksView,BankManageView,HomeView,QuestionPageView}.vue`、`frontend/src/layouts/AppLayout.vue`、`frontend/src/utils/shellEvents.js`（新增）、`frontend/tests/*`、`tests/test_practice_empty_bank.py`（新增）。

### [2026-11-13] 取消「自定义强调色」：强调色归配色方案所有

- **触发背景**：用户反馈"强调色和配色方案的配合不好"。实测发现同一件事有四个名字（`palette.accent` = `--brand` = `--accent` = `--primary`），且强调色在三处各自派生：palette 的 `--brand`、运行时 `applyAccentPreference` 写入的 `--brand`/`--primary`、以及 `--d-spine-accent` 的混白公式。自定义路径会把用户选的颜色改成另一个色（`getAccessibleForeground` 向黑白拖动直到可读，`#23554b` 在深色下渲染为 `#77968f`），并且是 `--primary`/`--brand` 分裂、`--brand-line` 1.69:1、深色去饱和三类缺陷的唯一来源。`--accent*` 别名层定义后从未被消费（全仓每个 token 仅出现 1 次）。
- **核心决策**：
  1. **强调色是配色方案的属性，不是用户偏好**。删除自定义强调色控件（`SettingsView`）与 `applyAccentPreference` / `readAccentPreference` / `writeAccentPreference` / `getAccessibleForeground` / `PALETTE_SURFACES` / `getPaletteSurface`。`--primary*` 兼容别名保留（58 处消费者）；`--accent*` 保留为语义层，但不再有第二个写入点。纯色值工具（`calculateContrastRatio` 等）保留，测试仍用它们校验 CSS token。
  2. **旧值不迁移**：`LEGACY_ACCENT_STORAGE_KEY` 在启动时删除；不尝试把它映射到某个 palette。
  3. **侧栏强调色取每族深色 brand 字面值**（`#8fc2b2` / `#ffad66` / `#b2c98e` / `#cba6f7`），不再 `color-mix` 到 `#eef2e6`——该公式把强调色饱和度从 59% 压到 12%，使侧栏与内容区不是同一个颜色；侧栏 active 标记也改用该 token（此前用 `--brand` 压在深色 spine 上，浅色族仅 1.80–1.92:1）。
  4. **浅色 `--brand-line` 统一 60% brand 混合**，四族均 ≥3:1；此前为 1.49–2.39:1，带强调色的标签边框几乎不可见。深色族仍为 36%（已 ≥3:1）。
  5. **gruvbox 深色 hover/active 改为变亮**（`#ffb779` / `#ffc18b`），与其他深色族一致；原先变暗，状态读起来像 disabled。
  6. **修正 `--primary-active`**：原先指向 `--brand-hover`，应为 `--brand-active`。
- **对应 SPEC 章节**：无（视觉系统内部不变量，不改变业务规则）。
- **影响范围**：`frontend/src/design/themePreference.js`、`frontend/src/composables/useTheme.js`、`frontend/src/views/SettingsView.vue`、`frontend/src/style.css`、`frontend/src/locales/{ep-zh-CN,ep-en-US}.js` 与 `*.json` 镜像、`frontend/tests/{theme,browser_e2e}.test.js`。

### [2026-11-13] Core UX P3：会话结果落库、一条复习队列、模考错题入复习、统一开始入口

- **触发背景**：报告只在内存里返回，`is_completed=1` 同时表示"完成"和"放弃"，`score`/`time_spent` 恒 0；复习页是四个互不相干的列表，同一题可同时属于"到期"和"错题"；模考答错按设计不进 FSRS，复习队列永远收不到模考错题；各处"开始练习"直接 POST，用户忘记的旧会话会静默堆积。
- **核心决策**：
  1. **会话状态一列到底**：迁移 20 增加 `status`(active/completed/abandoned)、`completed_at`、`result_json` 与 `(user_id,status)` 索引；`is_completed` 保留为派生列（`1 ⇔ status≠active`），所有既有可见性/活跃会话查询不动。
  2. **报告只算一次**：`complete_session` 在 active→completed 时计算并持久化报告；再次调用返回已存报告（逐字返回），因此重试/重复交卷/题目后续被编辑都不会改写历史成绩。`GET /sessions/{id}` 暴露 `report`，前端完成会话重新打开时渲染同一份报告，不再渲染空答题器。
  3. **模考错题在交卷时入队列**：单题提交仍然不为模考推进 FSRS（保住 SPEC 的"考试中不泄露、不调度"）；`record_mistakes` 为真时，交卷这一跃迁按最终作答给客观题排 FSRS（错/部分 1、有错题史的正确 3、其余正确 2），`record_mistakes=False` 完全不动学习记录。幂等由"只在跃迁时执行 + 报告只写一次"保证。
  4. **复习是一条队列**：新增 `domain/reviewQueue.js` 合并到期/错题/薄弱/斩杀并按 `bank+question` 去重，行上带全部原因标签；因为 Playwright 契约按索引点前四个页签，合并视图作为**第五个页签"全部"并设为默认**，`?tab=` 语义完全保留，新增 `?source=all|due|mistakes|weak|killed` 别名。
  5. **薄弱必须有独立来源**：`/mistakes/due` 只带"已到期且有卡"的薄弱标记，刚标记的薄弱题在卡片推到未来后就会消失；新增 `GET /mistakes/weak` 作为权威来源，队列两处取并集。
  6. **开始入口统一**：`useStartStudy` 先查同模式活跃会话，存在则返回 `blocked` 交给 `StartStudyPanel`（继续 / 结束并新建 / 取消），否则直接开始；工作区、今天页、复习页共用。查询按 `mode` 过滤是刻意保留的（既有契约测试锁定该参数），跨模式残留仍可通过首页"进行中会话"结束。
  7. **页面不因次要数据失败而空白**：复习页只有题库/到期/错题/斩杀四个主源失败才整页报错；薄弱、计划、趋势失败各自降级。
- **对应 SPEC 章节**：§4.1（模考是否进入错题由考试配置决定）、§4.3（斩杀与恢复）。
- **影响范围**：`backend/app/infrastructure/db/{connection,practice_repository}.py`、`backend/app/application/practice_service.py`、`backend/app/api/routes/mistakes.py`、`frontend/src/{domain/reviewQueue.js,composables/useStartStudy.js,components/StartStudyPanel.vue}`、`frontend/src/views/{ReviewView,PracticeViewV1,BankManageView,HomeView}.vue`、`frontend/src/features/exam/ExamView.vue`、`frontend/src/api/mistakes.js`、`frontend/src/locales/*`、`tests/test_session_report_persistence.py`、`tests/test_review_queue_sources.py`（均新增）。

### [2026-11-13] Core UX P4：两种角色层级、实例管理面、可撤销会话

- **触发背景**：界面显示"管理员/成员"，但 `users` 表没有角色字段——把题库内角色误当系统角色；注册完全开放且没有任何管理面；成员只能精确盲输用户名，重复添加会静默改角色；改密不吊销其它设备；`/health` 无鉴权回吐 `instance_token`。
- **核心决策**：
  1. **两种角色层级分开表达**：迁移 21 增加 `users.is_admin`（实例角色）与 `instance_settings` 表；题库角色继续留在 `question_bank_members`（ADMIN/EDITOR/MEMBER）。账户菜单与设置页显示实例角色，工作区只显示"你在本题库的角色"，同一个"管理员"词不再指两件事。
  2. **首个管理员来自迁移期，而非谁是第一个注册的人**：`is_admin=1` 只给最早创建的用户，且仅当实例尚无管理员时执行；`EASYEXAM_ADMIN_USERNAME` 可在启动时指定，同样幂等。空实例的第一位注册者仍自动成为管理员（否则新部署无人可管理）。
  3. **禁用必须立即生效**：`PATCH /admin/users/{id}` 置 `is_active=false` 时同时删除该用户全部会话，且 `current_user` 拒绝已禁用账户的既有 token；登录本就拒绝。最后一名管理员不可被降级或禁用，管理员不可自我降级/自我禁用。
  4. **重置密码 = 临时密码 + 强制改密 + 吊销全部会话**：`secrets.token_urlsafe` 生成，接口只回传一次，不写日志；用户下次登录只能进 `/auth/me`、改密、登出。
  5. **注册开关是实例设置**：`instance_settings.allow_registration`，默认开；关闭后 `POST /auth/register` 返回 403，但空实例的首位用户始终放行（否则无法完成初始部署）。
  6. **会话可见可撤销**：`GET /auth/sessions` 列出设备（UA、创建/最近活跃时间、是否本机），`DELETE /auth/sessions` 登出其它设备；改密保留当前会话、吊销其余。`user_sessions` 增加 `user_agent`/`last_seen_at`。
  7. **成员面按数据而不是按输入**：新增 `GET /users/search?q=` 供搜索选择；重复添加同一成员返回 409 而不是静默改角色；成员列表按 所有者→编辑者→成员→用户名 排序并返回 `joined_at`/`is_self`（原 `ORDER BY role ASC` 恰好把 ADMIN 排在最前，是巧合不是契约，现改为显式 CASE）。
  8. **实例管理是独立路由**：`/instance`（`meta.requiresAdmin`）由既有 `adminGuard` 拦截，非管理员整页 403（`ForbiddenView`），不靠前端隐藏入口兜底；数据权限仍由后端兜底。设置页的"实例管理"入口只对管理员渲染。
  9. **`/health` 不再回吐令牌**：改为 `instance_fingerprint`（令牌的 sha256 前 16 位）；它回答"我在和哪个实例讲话"，但不发布令牌本身。所有验收脚本同步改为比对指纹。
- **对应 SPEC 章节**：§5.3、§7.9。
- **影响范围**：`backend/app/infrastructure/db/{connection,repositories/user_repository,repositories/bank_repository,repositories/instance_settings_repository}.py`、`backend/app/{application/auth_service,dependencies,main}.py`、`backend/app/api/routes/{admin,users,auth,banks,system}.py`、`tests/test_instance_admin.py`、`tests/test_bank_members_p4.py`、`frontend/src/{api/admin.js,api/users.js,views/InstanceAdminView.vue,views/SettingsView.vue,views/BankManageView.vue,views/BanksView.vue,router/index.js}`、`frontend/tests/*`。

### [2026-11-13] Core UX P5：导入可续做、任务可取消、设置逐字段写

- **触发背景**：导入是一条"选文件→祈祷"的同步链路，关页即丢、大文件卡死页面且无法中止、失败只有一句笼统错误；设置页把整份配置一次性 PUT 回去，改一个字段就会用页面上的旧值覆盖其它字段（"改 AI 模型冲掉联网地址"），并写着"保存配置/启用 AI"这类根本不存在的控件。
- **核心决策**：
  1. **草稿是服务端一等对象**：迁移 22 新增 `import_drafts`（用户 + 题库 + 步骤 + `state_json` + `OPEN/CONSUMED/DISCARDED`）。向导 600ms 防抖保存步骤与映射，步骤/草稿 ID 进 URL，刷新回到原步骤；离开给出"稍后继续"（存草稿）与"放弃"两条明确出口。草稿只属于创建者，别人读到 404，不确认存在。
  2. **大文件走后台任务**：`POST /imports/banks/{id}/jobs` 立即返回 202，前端按 800ms 轮询进度并可取消。工作面 25 条一批提交，`progress` 只在批次提交时前进，重启的 worker 从检查点续跑，已提交批次不重放。解析/格式错误以 `FAILED + reason` 终止，不再无限转圈；`PRECHECK_FAILED` 只留给"重复策略需要用户决定"。
  3. **`import_jobs` 必须重建而不是加列**：SQLite 不能就地放宽 CHECK，旧表根本写不进 `RUNNING/COMPLETED/CANCELLED`。迁移 22 重命名→建新表（保留 `IMPORTED` 语义）→拷贝→删除旧表，历史行全部保留。
  4. **同步端点保留为后备**：`POST /imports/banks/{id}` 与 `pdf-confirm` 契约不变（PDF 校对是一次人工确认，放进后台反而失去"看得见地改"的意义）；前端在后端没有 job 端点时自动退回同步导入，不把旧后端变成死路。
  5. **配置写"改过的键"，不写"页面知道的全部"**：新增 `PATCH /ai/config`，只写请求里出现的字段；掩码/空密钥保留原密文。设置页每个 `@change` 只提交自己那一个键。
  6. **测试连接不写配置**：`POST /ai/config/test {kind: "ai"|"search"}` 先冲刷未保存编辑再探测，永远 200 `{ok, message}`；失败不落库；消息只含 HTTP 状态或异常类，不含 URL 与密钥。无效 kind 返回 422。
  7. **没兑现的文案下线而不是补控件**：删除"保存配置"（本来就是自动保存）与"启用 AI/联网"开关（启用由凭据与提供商决定）；密钥提示改为"已保存的密钥不会显示，输入新值即替换"，不再承诺空白会保留旧值。
  8. **设置按"谁配置"分组**：个人 / 协作与实例 / 运维 / 关于；六个既有条目 DOM 顺序不变（索引测试与键盘顺序稳定），仅管理员看得到"协作与实例"。
- **重复项在提交前按用户映射重算**：重复检测属于（文件 + 映射 + 当前题库）三者，旧流程只在提交返回 409 时才列重复。改为后台任务后没有 409，向导会在离开"校对"步时用当前映射重新预检，第 3 步展示这份结果，避免"看不到重复、按 skip 静默丢弃"。
- **对应 SPEC 章节**：§5.3（配置分层）、§7.5（内容生命周期入口）。
- **影响范围**：`backend/app/infrastructure/db/{connection.py,repositories/import_job_repository.py,repositories/import_draft_repository.py(新),repositories/ai_config_repository.py}`、`backend/app/application/{import_service.py,ai_tutor_service.py}`、`backend/app/api/routes/{imports.py,ai.py}`、`backend/app/main.py`、`tests/test_import_wizard_p5.py`、`tests/test_ai_config_layering_p5.py`、`frontend/src/{api/imports.js,api/ai.js,views/ImportView.vue,views/BankManageView.vue,views/SettingsView.vue,components/LinearIcon.vue,components/CommandPalette.vue,composables/useTheme.js}`、`frontend/index.html`、`frontend/tests/p5_import_settings_e2e.mjs`（新）。

### [2026-11-13] Core UX P6：触屏与软键盘补齐、控件单一入口、1:1 下沉到存储层

- **触发背景**：确认仍有 `AppDialog` 与原生 `window.confirm` 两套，成功反馈有 `.notice` 与从未启用的全局 toast 两套；全局断点是 15 个互不相干的档位，641–900px 无方案；软键盘弹出会遮住练习/模考底部操作条；`pointer: coarse` 下多数控件 34–38px。另一方面，P2 确认的"一题一库"只由应用层保证（复制新建、移动换家），存储层仍接受一题两库。
- **核心决策**：
  1. **确认与阻塞提示走 presenter seam**：新增 `useConfirm`，模块级 presenter 默认 `window.confirm(title)` / `window.alert(title)`；`App.vue` 挂载后注册 `ConfirmHost`（AppDialog）和错误 toast。不逐个重写调用点、不删除既有原生断言，因为 `guard_test_tampering.py` 拒绝删除含 `expect(` 的测试行，且多个组件测试直接 spy `window.confirm`。seam 让"测试里的原生行为"和"生产里的 AppDialog"同时成立。
  2. **shell 登出保留原生确认**：`AppLayout.requestLogout()` 仍调 `window.confirm`；`app_layout.test.js` 对它有独立断言，代码内注明替换条件。设置页登出与"登出其他设备"已接入 seam。
  3. **瞬态成功反馈统一为 toast**：`ToastHost` 提供 `#toast-root`，一次一条、默认 4s 自动消失；失败与需要用户处理的状态仍留在页内 `notice`，不把持久错误做成会消失的 toast。
  4. **全局断点收敛为 1280 / 1024 / 768 / 640**：删除 1180/900/380 三个孤立档，本次触及的 `PracticeViewV1` / `ExamView` / `NotesView` 1100 档并入 1024；布局尺寸进 token（`--rail-*`、`--mobile-top-h`、`--bottomnav-h`）。
  5. **软键盘用 `--kb-inset` 补偿**：`useKeyboardInset` 由 `visualViewport` 计算遮挡高度并写 `<html>`；练习/模考操作条与笔记阅读器消费该变量。无 `visualViewport` 时退化为 0，不影响单测。
  6. **开始入口只有一个决策**：所有有路由的入口（shell、首页、题库列表、题库工作区、题目页、复习页）走 `useStartStudy`；有未完成会话时由 `StartStudyPanel` 给出继续 / 结束并新建 / 取消，取消不新建会话。无路由的 `MistakesView` / `LearningView` / `BankDetailView` 仍是旧调用，不参与运行时。
  7. **1:1 在写入层用触发器收口**：迁移 23 增加 INSERT 与 UPDATE OF question_id 两个触发器，第二次归属 `RAISE(ABORT)`；仓储把 `IntegrityError` 转成 `QuestionBankConflictError(ValueError)`，复制路由返回 400。不建唯一索引，因为线上可能已有历史重复；触发器只拦新写入，遗留行不自动删除（升级测试锁定）。
  8. **迁移切分器改用 `sqlite3.complete_statement`**：旧 `split(";")` 会把触发器 `BEGIN ... END` 内的分号当成语句边界，迁移 23 无法落地。
  9. **保留 `/banks/:id/manage` redirect 与 `/instance` 独立路由**：前者兼容旧链接且不增加可见页面，后者是实例级权限面，不能并入个人设置。
  10. **保留五个复习页签**：`due` / `mistakes` / `killed` / `diagnosis` / `all` 各有来源语义，`all` 已是默认合并视图；合并会改 `?tab=` 契约而不缩小心智模型。
  11. **不合并 `.mtable` 的跨视图重复**：去重属于大范围重构，本阶段无用户可见收益。
- **顺带修复**：`browser_e2e.startBankPractice` 学会开始面板，双设备流程点击 `start-study-continue` 复用既有会话；`fast_ui_interaction` 先用 `waitForFunction` 等两个 `.focus-menu-item` 再计数，消除满套件负载下的偶发失败。
- **已知残留**：`NotesView.handleDelete` 与 `PracticeViewV1.handleKill` 仍用原生确认；全局断点已收敛，但多个视图仍带 scoped 旧断点。验收的"禁止原生对话框"只覆盖脚本驱动的批量归档流程。
- **对应 SPEC 章节**：§2.0.1（一题一库与复制语义）、§7.7（移动端）、§7.8（控件收敛）。
- **影响范围**：`frontend/src/{composables/useConfirm.js(新),composables/useToast.js(新),composables/useKeyboardInset.js(新),components/ConfirmHost.vue(新),components/ToastHost.vue(新),components/StartStudyPanel.vue,App.vue,layouts/AppLayout.vue,style.css}`、`frontend/src/views/{HomeView,BanksView,BankManageView,QuestionPageView,ReviewView,SettingsView,MistakesView,NotesView,PracticeViewV1,ExamCenterView,InstanceAdminView,ImportView}.vue`、`frontend/src/features/exam/ExamView.vue`、`backend/app/infrastructure/db/{connection.py,repositories/question_repository.py}`、`backend/app/api/routes/banks.py`、`tests/test_question_bank_one_to_one.py`、`frontend/tests/{p6_acceptance_e2e.mjs(新),components/{controls_dialog,controls_review_query,responsive_contract}.test.js(新),browser_e2e.test.js,fast_ui_interaction.test.js}`、`frontend/package.json`。

### [2026-11-13] 发布前修复：迁移 22 在历史孤儿 `import_jobs` 行上会中止

- **触发背景**：上线前把生产库（schema 18，fnOS `/vol4/@appdata/easy-exam/easyexam-v1.db`）复制到本机，用本分支代码执行 19→23 的真实升级。迁移 22 在重建 `import_jobs` 的 `INSERT ... SELECT` 处抛 `FOREIGN KEY constraint failed`，整个迁移停在 21。原因是一条 2026 年早期产生的导入记录（`id=cde86cdc-…`，`user_id=cb2400c6-…`）的用户早已不存在；旧表允许这种孤儿行，迁移 22 原样回插时被新表的外键拦下。生产另有 283 条同类历史违规（`questions.created_by`、`user_sessions.user_id`），属于既有基线。
- **核心决策**：
  1. **按 SQLite 官方表重建流程，在重建期间关闭外键强制**：`MIGRATIONS_REBUILDING_TABLES = {22}` 显式列出会重插历史行的迁移；运行器在 `BEGIN IMMEDIATE` 之前执行 `PRAGMA foreign_keys = OFF`，提交后立即恢复 `ON`，并用 `finally` 保证异常路径也恢复。
  2. **不删除、不改写孤儿行**：迁移只搬表结构，51 条 `import_jobs`（含那条孤儿）全部保留；外键基线仍是 284 条，既不新增也不擅自"修复"历史数据。清理历史数据是显式的数据操作，不属于 schema 迁移。
  3. **用真实生产副本验证，而不是造一个干净库**：修复后在同一份生产副本上重跑，schema 到达 23、31 张表行数逐一保持、`integrity_check=ok`、`foreign_key_check` 仍为 284、两个 1:1 触发器存在、孤儿行原样保留；二次运行不重复执行任何迁移。
  4. **新增回归测试 `tests/test_migration_22_orphan_rows.py`**：构造 v21 库 + 一条指向已删除用户的 `import_jobs` 行，断言迁移到达 23、孤儿行保留、新列取默认值，并断言迁移结束后外键重新生效（再插孤儿会被拒）。没有这个测试，下一次重建仍会重蹈覆辙。
- **对应 SPEC 章节**：§5.3（数据迁移）；`docs/FNOS_FPK_GUIDE.md` 的升级约束。
- **影响范围**：`backend/app/infrastructure/db/connection.py`、`tests/test_migration_22_orphan_rows.py`（新）。

### [2026-11-13] 防篡改门禁：同一文件里原样重放的断言不算篡改

- **触发背景**：`frontend/tests/components/import_view.test.js` 在 P1 提交时带入了 480 行 CRLF。CI 的 `git diff --check` 把行尾 `` 判为 trailing whitespace，是必需检查 `Whitespace & Guard Checks` 的红灯。把文件规范化为 LF 后，本地 `guard_test_tampering.py` 又把"整份文件同时出现在删除侧与新增侧"误判为删除断言，导致无法提交。
- **核心决策**：
  1. **门禁按"内容是否仍在"判断，而不是按"是否出现过 - 行"判断**：解析 diff 时收集被删除的断言行与新增行；同一文件内如果存在逐字相同的新增行，就视为原样保留。逐字改写（`toBe(1)` → `toBeTruthy()`）或真正删除仍然拦截。
  2. **只修解析、不放开关键词、不引入 allowlist**：断言关键词、测试文件识别、退出码语义都不变；新增 `tests/test_guard_checks.py::TamperGuardDiffAnalysisTest` 四条变体（换行规范化、真删除、改写、只删两条中的一条）锁定红绿行为。
  3. **门禁放宽有边界**：允许的是"同一行文本原样重放"，不允许"删除后补一条等价断言"——后者文本不同，仍会红。
- **对应 SPEC 章节**：`TESTING.md` 第 7 条（门禁即证据）。
- **影响范围**：`scripts/guard_test_tampering.py`、`tests/test_guard_checks.py`、`frontend/tests/components/import_view.test.js`（CRLF → LF）。
