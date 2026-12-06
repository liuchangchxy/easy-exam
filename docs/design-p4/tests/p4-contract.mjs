// EasyExam P4 contract consistency — static checks across the four authoritative specs
// plus the runtime rule statements they must agree with.
//
// This suite needs no browser and no build. It does not decide whether the product is
// right; it fails when the documents and the prototype stop telling the same story.
//
// Usage:
//   node docs/design-p4/tests/p4-contract.mjs [--json]

import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const base = new URL('../', import.meta.url)
const read = (name) => fs.readFileSync(fileURLToPath(new URL(name, base)), 'utf8')
const JSON_OUT = process.argv.includes('--json')

const RULES = JSON.parse(read('tests/p4-contract-rules.json'))
const CORE = read('CORE-INVARIANTS.md')
const SPEC = read('PRODUCT-SPEC.md')
const DOMAIN = read('DOMAIN-CONTRACT.md')
const CAP = read('CAPABILITY-INHERITANCE.md')
const CORE_JS = read('app-core.js')
const VIEWS_JS = read('app-views.js')
const VIEWS2_JS = read('app-views2.js')
const RUNNER_JS = read('app-runner.js')

const results = []
function check(id, name, pass, detail) {
  results.push({ id, name, pass, detail })
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${id} · ${name}${detail ? ' — ' + detail : ''}`)
}
const has = (text, needle) => text.indexOf(needle) !== -1

// 1. Ordinary practice always records; there is no practice record switch.
check('K1', 'practice_recording=always',
  RULES.practice_recording === 'always' &&
    has(CORE, '普通 Practice 不存在“计入学习记录”开关') &&
    has(SPEC, '普通练习始终记录学习事实') &&
    has(DOMAIN, '普通练习始终记录学习事实') &&
    has(RUNNER_JS, 'record: !recite') &&
    !has(RUNNER_JS, 'setupRecord'),
  'json=' + RULES.practice_recording)

// 2. Mock recording defaults ON, and the copy says report-only when off.
check('K2', 'mock_record_default=true',
  RULES.mock_record_default === true &&
    has(SPEC, '设置开关默认 ON') &&
    has(DOMAIN, '`record_mistakes`（默认 ON）') &&
    has(RUNNER_JS, 'aria-checked="true"') &&
    has(RUNNER_JS, '默认计入学习记录；关闭后只保存成绩报告，不更新错题和复习。'),
  'json=' + RULES.mock_record_default)

// 3. MEMBER/viewer may export; export is a read operation.
check('K3', 'member_export=true',
  RULES.member_export === true &&
    has(CORE, '**可导出**') &&
    has(SPEC, '导出是读操作') &&
    has(DOMAIN, '导出是读操作') &&
    has(CORE_JS, 'if (action === "export") return true;') &&
    !has(CORE_JS, 'role !== "viewer"'),
  'json=' + RULES.member_export)

// 4. Subjective attempts stay ungraded; self-assessment is a separate field.
check('K4', 'subjective_grading=ungraded',
  RULES.subjective_grading === 'ungraded' &&
    has(CORE, '`graded = false`') &&
    has(DOMAIN, '主观题 `graded=false`、`correct=null`、`evaluator=null`') &&
    has(CORE_JS, 'correct: graded ? Boolean(correct) : null,') &&
    has(CORE_JS, 'evaluator: graded ? "auto" : null,') &&
    has(CORE_JS, 'at.selfAssessment = mastered ? "mastered" : "not_mastered";') &&
    !has(CORE_JS, 'at.correct = null;') &&
    !has(CORE_JS, 'evaluator = "self"'),
  'json=' + RULES.subjective_grading)

// 5. No goal means every default surface uses all banks, not the last browsed bank.
check('K5', 'no_goal_default_scope=all-banks',
  RULES.no_goal_default_scope === 'all-banks' &&
    has(CORE, '默认范围是**全部题库**') &&
    has(SPEC, '首页统计、档案、今日推荐、专项复习、模考默认都使用**全部题库**') &&
    has(DOMAIN, '默认范围是**全部题库**') &&
    has(CORE_JS, 'return goalScope() || { bankIds: [], chapterIds: [], qids: null };'),
  'json=' + RULES.no_goal_default_scope)

// 6. Quick assessments keep a separate report and never enter the fixed trend.
check('K6', 'quick_counts_for_trend=false',
  RULES.quick_counts_for_trend === false &&
    has(CORE, '`countsForTrend = true` 仅用于固定/代表性正式基线模考') &&
    has(DOMAIN, '快速测评、自定义、错题再练、原卷重考保存报告但不进正式趋势') &&
    has(CAP, '`countsForTrend = false`，不进入正式基线趋势') &&
    has(CORE_JS, 'if (m.kind !== "fixed") m.countsForTrend = false;') &&
    has(VIEWS_JS, 'if (m.kind !== "fixed") return false;'),
  'json=' + RULES.quick_counts_for_trend)

// 7. Fill and essay form one subjective family in every filter surface.
check('K7', 'fill_essay_group=subjective',
  RULES.fill_essay_group === 'subjective' &&
    has(CORE, '`matchesTypeFilter(q, "subjective")` 对 fill、essay、subjective 均为 true') &&
    has(SPEC, '`subjective` 同时匹配 fill / essay / 传统主观题') &&
    has(CAP, '正式产品继续保留 FILL/ESSAY') &&
    has(CORE_JS, 'if (value === "subjective") return isSubjectiveType(q.type) || Boolean(q.subjective);'),
  'json=' + RULES.fill_essay_group)

// 8. One recommendation priority everywhere: BR-234.
check('K8', 'recommendation priority is BR-234 only',
  has(SPEC, '错题（100+超时加分）→ 薄弱（90）→ 到期（80）→ 新题（50）→ 巩固（20）') &&
    has(CAP, '错题 100+超时加分 > 薄弱 90 > 到期 80 > 新题 50 > 巩固 20') &&
    !has(SPEC, '到期复习 → 错题/薄弱') &&
    !has(SPEC, '到期 → 错题'),
  'spec+capability agree')

// 9. Documents may keep re-exported search/navigation capabilities, all KEEP.
check('K9', 'global shell capabilities inherited as KEEP',
  ['S10', 'S11', 'S12', 'S13', 'S14', 'S15'].every((id) => {
    const row = CAP.match(new RegExp('^\\| ' + id + ' \\|[^\\n]*', 'm'))
    return row && row[0].indexOf('KEEP') !== -1
  }) &&
    has(CAP, 'Ctrl/Cmd+K') && has(CAP, '命令面板') && has(CAP, '侧边栏折叠') && has(CAP, '深链接'),
  'S10–S15')

// 10. No open product-confirmation gaps remain in any authoritative spec.
const gaps = []
for (const [name, text] of [['CORE-INVARIANTS.md', CORE], ['PRODUCT-SPEC.md', SPEC], ['DOMAIN-CONTRACT.md', DOMAIN], ['CAPABILITY-INHERITANCE.md', CAP]]) {
  text.split('\n').forEach((line, i) => {
    if (line.indexOf('需产品确认') !== -1 || line.indexOf('建议未来融合') !== -1) gaps.push(name + ':' + (i + 1))
    if (line.indexOf('待产品确认') !== -1 && line.indexOf('不保留') === -1 && line.indexOf('不是待确认') === -1 && line.indexOf('不是“待确认提案”') === -1) gaps.push(name + ':' + (i + 1))
  })
}
check('K10', 'no open product-confirmation gaps', gaps.length === 0, 'offenders=' + (gaps.join(',') || 'none'))

// 11. The prototype's trend and report code matches the quick/fixed split.
check('K11', 'runtime trend code keeps quick out of measured stats',
  has(VIEWS2_JS, 'if (m.countsForTrend === false) return false;') &&
    has(VIEWS2_JS, 'const quickLatest = E.state.mockHistory.find(function (m) { return m.kind === "quick"') &&
    has(RUNNER_JS, 'countsForTrend: kind === "fixed"'),
  'views2+runner')

// 12. Historical attempts/reports are immutable; current adjudication is separate.
check('K12', 'historical facts immutable / current adjudication separate',
  RULES.historical_attempt_mutable === false &&
    RULES.historical_report_regrade === false &&
    RULES.current_learning_readjudication === true &&
    has(CORE, '**永久不可变的历史事实**') &&
    has(CORE, 'CurrentAdjudication') &&
    has(SPEC, '按新答案更新当前学习状态') &&
    has(SPEC, '历史成绩、历史作答、历史报告永不重算') &&
    has(DOMAIN, '## 5.1 CurrentAdjudication') &&
    has(CAP, '按新答案更新当前学习状态') &&
    !has(CORE_JS, 'a.correct = next') &&
    has(CORE_JS, 'currentCorrectnessOf') &&
    has(CORE_JS, 'missing_attempt_time'),
  'immutable+adjudication')

// 13. No practice record-strategy residue in the configurator copy.
check('K13', 'no practice record-strategy residue',
  !has(SPEC, '反馈、记录策略') &&
    !has(SPEC, '记录策略等') &&
    has(SPEC, '题库、章节、标签、题型、难度、数量、顺序、计时、反馈') &&
    has(SPEC, '普通练习始终记录学习事实'),
  'practice-config-copy')

const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length} / ${results.length} passed`)
if (failed.length) {
  console.log('failed:')
  failed.forEach((f) => console.log(`  - ${f.id} · ${f.name}${f.detail ? ' — ' + f.detail : ''}`))
}
if (JSON_OUT) {
  const out = process.env.P4_OUT || 'p4-contract.json'
  fs.writeFileSync(out, JSON.stringify({ at: new Date().toISOString(), results }, null, 2))
  console.log('wrote ' + out)
}
process.exit(failed.length ? 1 : 0)
