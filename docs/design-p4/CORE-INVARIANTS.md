# P4 核心不变量（Core Invariants）

> 性质：P4 冻结审查前必须同时成立的业务事实。它不是 UI 描述，也不是测试说明。
> 权威顺序：`CORE-INVARIANTS.md` > `PRODUCT-SPEC.md` §17 > `DOMAIN-CONTRACT.md` > `CAPABILITY-INHERITANCE.md` > 正式 `docs/product-spec/` 已冻结裁决 > 当前主分支实现 > P4 原型行为 > 测试。
> 落地范围：`docs/design-p4/**`。本文件不修改生产 `frontend/`、`backend/`。

每条不变量给出三件事：**规则**、**禁止**、**验收信号**。任何实现、文档或测试只要与其中一条相反，就按本文件修正；不得用“测试原来这样写”或“原型当前这样跑”反向修改规则。

---

## I1 范围一致性：展示 = 执行 = 统计 = 趋势

**规则**

- 用户没有启用考试目标时，默认范围是**全部题库**（空 `bankIds`，一个确定集合），不是“上次浏览的题库”。
- 用户启用目标时，默认范围是目标题库集合；用户明确进入某个题库时才收窄到单库。
- 首页统计、档案、今日推荐、专项复习、模考默认、计划生成必须使用同一个范围解析函数。
- 单题库范围只有在 `bankIds.length === 1` 时才写 `bankId`；多库或全部题库写 `bankId = null`。

**禁止**

- 首页显示全部题库，今日推荐却只取一个题库；或模考默认只取一个题库。
- `focusScope()`（“当前浏览的题库”）驱动统计、推荐、模考或计划的默认范围。
- 无目标时展示倒计时、及格线、达线判断或“当前题库”伪目标。

**验收信号**

- 关闭目标、存在 3 个题库时：首页统计、档案、今日推荐、模考默认都覆盖 3 个题库。
- 用户明确点进题库 A 发起的局部操作只覆盖 A；返回首页后默认范围仍是全部题库。

---

## I2 QuestionVersion / Attempt 历史事实 / CurrentAdjudication / LearningState 分离

**规则**

- `QuestionVersion` 保存完整语义快照；题目内容编辑产生新版本，只改章节、难度、标签等元数据不升版本。
- `Attempt` 是**永久不可变的历史事实**：`chosen` / `answerText` / `answerAt` / `submittedAt` / `qVersion` / `correctnessAtTime` / `scoreRatioAtTime` / `evaluatorAtTime` / `cardSnapshotBeforeAttempt` 一旦写入，不因题目改版、当前判定或学习状态重算而改变。
- `CurrentAdjudication` 是**可重算的当前解释**：记录某次历史 `Attempt` 在最新题目版本下应如何解释；它独立存储，不覆盖 `Attempt.correctnessAtTime`。
- `LearningState`（错题、薄弱、卡片、到期、排除）是当前状态，可由 `CurrentAdjudication` 显式重算；重算不改写历史 `Attempt` 与历史报告。
- `Historical Report`（练习历史、模考报告）是**永久不可变的历史事实**，不因改题或当前状态更新而重算。

**禁止**

- 用当前题目内容覆盖历史 `Attempt` 的当时判定（如 `attempt.correct = next`）。
- 把“重判历史作答”当作产品概念；正式能力是「按新答案更新当前学习状态」。
- 关闭或归档题目时删除历史 `Attempt` 或历史报告。
- 用“掌握”单一布尔值代替作答、错题、薄弱、卡片、排除等独立状态。

**验收信号**

- 改题后旧报告仍按旧 `qVersion` 展示；新旧作答各自带自己的版本号。
- 改答案并更新当前学习状态后：历史 `Attempt` 与历史报告逐字段不变，`CurrentAdjudication` 记录新解释，当前错题状态按新解释变化。

---

## I3 主观题不是自动判分

**规则**

- 主观题族（`FILL` / `ESSAY` / 兼容的传统 `subjective`）提交后：`answered = true`、`graded = false`、`correct = null`、`evaluator = null`。
- 用户自评写入独立字段 `selfAssessment`，取值为 `mastered` / `not_mastered`；它不是正式成绩。
- 自评“未掌握”可以提供独立学习信号 `selfWeak = true`，但不得写成 `wrong = true`。
- 自评“掌握”不得把 `graded` 改为 `true`，不得提高客观正确率。
- 报告必须显示“已答未判分”；主观题不进入客观得分分子/分母。

**禁止**

- `gradeAttempt()` 或任何自评入口把主观题升格为正式判分。
- 自评未掌握 → 错题集合 / FSRS `again`；自评掌握 → 客观正确率上升。
- 用 AI 参考评价冒充正式成绩。

**验收信号**

- ESSAY 提交并自评“未掌握”后：`graded` 仍为 `false`、`correct` 仍为 `null`、`wrong` 未被置位、客观正确率不变、报告仍显示“已答未判分”。

---

## I4 普通练习始终记录学习事实

**规则**

- 普通 Practice 不存在“计入学习记录”开关，始终记录作答、错题、FSRS 与日常统计。
- Recite（背题）只记录阅读/背题进度，不产生独立答对。
- 临时测试若存在，必须定义为独立的 Assessment / Mock-like 模式，不能伪装成 Practice。

**禁止**

- Practice 配置器、设置页或会话里出现记录策略开关。
- 把关闭记录的练习仍算作普通练习统计。

**验收信号**

- 普通练习没有记录开关；每次提交都产生 Attempt。
- 背题不增加客观正确率。
- 临时测试入口属于测评模式，不进入 Practice 会话列表。

---

## I5 Mock 记录默认 ON，关闭时学习域零写入

**规则**

- 所有模考（基础、自定义、快速、蓝图、固定卷）的记录开关默认 ON。
- 关闭记录时：报告仍保存并可回看；不更新覆盖、新题、错题、薄弱、FSRS、日常统计、学习预算。
- 计划任务抵扣与实际作答绑定，与记录开关独立。

**禁止**

- 默认 OFF，或用“默认关闭”文案。
- 关闭记录后仍写错题/FSRS/日常统计。
- 用同一个字段同时推断“保存成绩”“写学习记录”“抵扣计划任务”。

**验收信号**

- 打开任意模考配置，记录开关 `aria-checked="true"`。
- 关闭记录交卷后报告存在，`wrong` / `card` / 日常统计不变。

---

## I6 Plan / Task / Evidence 身份

**规则**

- `Plan = planId`，`Task = taskId`，`semanticKey` 只用于语义比较，不是主键。
- 目标范围或考试日期变化 → 旧计划归档（完整保留）→ 新计划使用新 `planId`。
- Evidence 继承的必要条件：任务语义兼容、范围兼容、已完成证据仍在新任务有效范围内。
- `planActualSeconds(planId)` 只统计同时带该 `planId` 与该计划 `planTaskId` 的记录。

**禁止**

- 用“日期 + 类型”当任务身份。
- 删除或改写已归档计划。
- 把旧计划用时算进新计划。

**验收信号**

- 同一天两个同类任务有不同的 `taskId`；改目标后旧 `planId` 只读，新计划 `planId` 不同。

---

## I7 Due 语义

**规则**

- 到期判定：`card.due <= targetDate AND accessible AND not excluded AND not killed AND not archived`。
- 今天展示今天到期；某计划日期的候选按**该任务日期**判断，不能一律用 TODAY。
- 到期题不自动改写已生成任务；重排由用户显式触发。

**禁止**

- 用 TODAY 判断未来日期任务的到期集合。
- 让未到期题提前进入未来日期的到期任务。
- 让排除 / 斩杀 / 归档 / 失权的题进入可执行到期队列。

**验收信号**

- `q.due = TODAY + 2`：不进 Day0 / Day1，进 Day2。
- 7 天计划中，第 3 天到期的题只从第 3 天起进入到期任务。

---

## I8 跨日新题不重复覆盖

**规则**

- 新题 / 未覆盖题在整个计划内只分配一次：Day1 q1–q20，Day2 q21–q40。
- 题目用尽时任务收缩或省略，不回收旧题冒充新题。
- 重新安排计划时，必须把所有**保留的未来任务**已占用的题号纳入排除集合；不能只排除同一天。

**禁止**

- 每天从同一候选池头部重新取题。
- `resetPlanFuture` 只按日期保留，导致未来已保留任务的题号在重建后又被分配到更早日期。

**验收信号**

- 7 天计划新题连续推进不重复。
- Day+3 保留 q1 → 重置今天 → Day0/1/2 的任务都不再分配 q1。

---

## I9 Mock 趋势只接受代表性正式基线

**规则**

- `countsForTrend = true` 仅用于固定/代表性正式基线模考（`fixed = true`）。
- 快速测评、自定义试卷、错题再练、原卷重考均不得污染基线趋势。
- 任意两个成绩只有在冻结题库范围**完全相等**时才可比。
- 首页“最新代表性模考”只能取 fixed 且范围可比的记录。

**禁止**

- Quick Mock 进入正式趋势或首页最新模考。
- 用“有交集”代替“范围完全相等”。
- 用 `[].every(...) === true` 之类空集合逻辑让非代表性记录通过。

**验收信号**

- fixed A=80、quick A=100、custom A=90、fixed A+B=85 同时存在时，A 的正式趋势只有 fixed A=80；首页最新代表性模考不是 quick。

---

## I10 正式权限：ADMIN / EDITOR / MEMBER

**规则**

- 题库层只有三种角色：`ADMIN`（所有者）、`EDITOR`（编辑者）、`MEMBER`（成员）。
- `MEMBER` 可读、可练习、可复习、可模考、**可导出**；不能编辑内容、导入、管理成员、删除题库、转移所有权。
- 导出是读操作，任何有访问权的成员都可导出。
- 正式产品权限由服务端判定；原型只做本机预览。

**禁止**

- 新增第四种 `VIEWER` 角色。
- 拒绝 `MEMBER` / viewer 导出。
- 用 UI 禁用代替服务端校验。

**验收信号**

- MEMBER 可查看、练习、导出；编辑/导入/成员管理被拒绝。
- `can("export")` 对 owner / editor / viewer 均返回 true。

---

## I11 题型语义与筛选

**规则**

- 正式题型：`SINGLE` / `MULTI` / `JUDGE` / `FILL` / `ESSAY`。
- “主观题族” = `FILL` + `ESSAY` + 兼容的历史 `subjective`；界面可统一称“主观题”，但 `type` / `subtype` 必须可区分。
- 题型筛选使用类型族语义：`subjective` 同时匹配 fill / essay / 传统主观题；单选、多选、判断各自精确匹配。
- `estimateQuestionMinutes(fill / essay)` 必须给出独立默认值，不能按客观题估算。

**禁止**

- 用 `q.type === filter` 精确匹配代替类型族。
- 把 fill / essay 从“主观题”筛选中漏掉。
- 合并 `type` / `subtype` 导致无法区分填空与简答。

**验收信号**

- `matchesTypeFilter(q, "subjective")` 对 fill、essay、subjective 均为 true。
- 练习配置、复习、题库筛选、档案、推荐使用同一函数。

---

## I12 会话冲突（CR-14）

**规则**

- 同模式已有活跃会话时，必须提供：继续 / 结束并新建 / 取消。
- Practice 与 Mock 属于不同模式，可以共存。
- 判定依据是“同模式存在活跃会话”，不是 `scopeKey` 是否相同。
- 用户选择“结束并新建”后，旧会话终结，新会话成为唯一活跃 Practice。

**禁止**

- 只比较 `sessionKey`，导致范围不同就再建一个活跃 Practice。
- 因范围不同静默创建第二个活跃 Practice。
- 跨模式阻止 Mock 与 Practice 并存。

**验收信号**

- Practice A 活跃时尝试 Practice B（不同范围）→ 出现继续 / 结束并新建 / 取消；取消后仍只有一个活跃 Practice。
- Practice 活跃时开 Mock 不触发 Practice 冲突。

---

## I13 未绘制 ≠ 删除

**规则**

- 正式能力只有四种去向：`KEEP` / `ADAPT` / `REPLACE` / `REMOVE`。
- P4 没画、没入口、没截图的正式能力默认 `KEEP`。
- `REMOVE` 必须有明确产品裁决依据；不得因“原型没画”“实现麻烦”“看起来不常用”删除。

**禁止**

- 用 P4 截图或当前原型行为反推正式能力清单。
- 隐式删除正式能力。
- 把“设计提案”写成“正式已承诺”。

**验收信号**

- `CAPABILITY-INHERITANCE.md` 中每个 `REMOVE` 都写明正式裁决依据。
- 新增能力标记为 `ADAPT` 或“设计提案”，并给出融合要求，不保留“待产品确认”作为规格缺口。

---

## 与测试的关系

测试只能验证本文件与 `PRODUCT-SPEC.md` / `DOMAIN-CONTRACT.md` 已写明的规则，不能自行发明规则，也不能为了 CI 绿色修改 `expected` 迎合实现缺陷。

- 静态一致性：`tests/p4-contract-rules.json` 是机器可读的规则快照；测试必须验证文档与运行时都满足这些值。
- 行为验证：`p4-assertions.mjs`、`p4-closure.mjs`、`p4-flows.mjs`、`p4-ui-smoke.mjs` 覆盖 I1–I13 的可观察结果。
- 真实旅程：无目标范围、主观题自评、Practice 冲突、未来 Due、MEMBER 导出、Mock 趋势六条路径必须在真实浏览器中走通。
