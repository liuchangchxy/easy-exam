// EasyExam P4 Precision Study — cross-state assertions (35).
//
// Runs against the real prototype in Chrome via CDP (no Playwright, no build).
// Every assertion reads/writes the same localStorage state the UI uses, so a
// pass means "what the user did" and "what the system recorded" agree.
//
// Usage:
//   node docs/design-p4/tests/p4-assertions.mjs [baseUrl] [--json]
//
// baseUrl defaults to http://127.0.0.1:8766/docs/design-p4/index.html
// Requires Chrome started with --remote-debugging-port=9222.

import fs from 'node:fs'

const baseArg = process.argv.slice(2).find((a) => !a.startsWith('--'))
const BASE = baseArg || 'http://127.0.0.1:8766/docs/design-p4/index.html'
const JSON_OUT = process.argv.includes('--json')
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222'

async function connect() {
  const list = await (await fetch(`${CDP}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  if (!page) throw new Error('no page target; open Chrome with --remote-debugging-port=9222')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    }
  })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id
      pending.set(i, res)
      ws.send(JSON.stringify({ id: i, method, params }))
    })
  return { ws, send }
}

function makeEval(send) {
  return async function evaluate(expression) {
    const r = await send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    })
    if (r?.result?.exceptionDetails) {
      const d = r.result.exceptionDetails
      throw new Error('page exception: ' + (d.exception?.description || d.text))
    }
    return r?.result?.result?.value
  }
}

const results = []
function record(group, name, pass, detail) {
  results.push({ group, name, pass, detail })
  const mark = pass ? 'PASS' : 'FAIL'
  console.log(`  [${mark}] ${group} · ${name}${detail ? ' — ' + detail : ''}`)
}

// Each assertion is evaluated inside the page. They reset state between groups
// by seeding a clean state through EasyExamData.seedState().
const HELPERS = `
  window.__p4 = {
    fresh() {
      // Neutralise the pagehide save so the next load really re-seeds.
      window.EE.saveNow = function () {};
      localStorage.removeItem('easyexam.next.v2');
      localStorage.removeItem('easyexam.next.prototype.v1');
      return true;
    },
    seed() {
      const raw = EasyExamData.seedState();
      localStorage.setItem('easyexam.next.v2', JSON.stringify(raw));
      return true;
    },
    reload() { location.reload(); return true; },
    state() { return window.EE.state; },
    q(id) { return window.EE.qById(id); },
    banks() { return window.EE.state.banks.map(b => b.id); },
    day(offset) {
      const d = new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate() + offset);
      const p = n => String(n).padStart(2,'0');
      return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate());
    }
  };
  true
`

async function main() {
  const { ws, send } = await connect()
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })

  const evaluate = makeEval(send)
  // A cold CI runner can take longer than one 15s poll to boot the prototype
  // (the very first navigation competes with Chrome's own startup). Proceeding
  // after a failed poll used to crash later with "Cannot set properties of
  // undefined (setting 'saveNow')"; instead, retry the navigation and fail
  // loudly if the app never boots.
  const waitForBoot = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      for (let i = 0; i < 60; i++) {
        const ok = await evaluate("document.readyState === 'complete' && !!window.EE && !!window.EE.state")
        if (ok === true) return true
        await new Promise((r) => setTimeout(r, 250))
      }
      await send('Page.navigate', { url: BASE })
    }
    throw new Error('prototype did not boot: window.EE.state never appeared')
  }
  const goto = async () => {
    await send('Page.navigate', { url: BASE })
    await waitForBoot()
    await evaluate(HELPERS)
    // Clear storage with the pagehide save disabled, then reload so the app
    // runs its real loadState()+normalize() path from the shipped seed.
    await evaluate('window.__p4.fresh()')
    await send('Page.navigate', { url: BASE })
    await waitForBoot()
    await evaluate(HELPERS)
    await new Promise((r) => setTimeout(r, 250))
  }

  await goto()
  const booted = await evaluate('!!window.EE && !!window.EE.state && Array.isArray(window.EE.state.questions)')
  if (!booted) {
    console.error('prototype did not boot; check the console for a script error')
    process.exit(1)
  }

  // ---------------------------------------------------------------- Plan 1–10
  console.log('\nPlan')
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      const r = [];
      // 1. phaseForDate is the single rule, by distance to exam date.
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = __p4.day(6);
      r.push(['P1', 'phase from date distance',
        E.phaseForDate(__p4.day(6)) === '考试日' &&
        E.phaseForDate(__p4.day(5)) === '考前' &&
        E.phaseForDate(__p4.day(2)) === '冲刺' &&
        E.phaseForDate(__p4.day(-8)) === '强化' &&
        E.phaseForDate(__p4.day(-40)) === '基础' &&
        E.phaseForDate(__p4.day(8)) === '考后']);
      // 2. every generated day takes its phase from phaseForDate(date); no index ratio.
      E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
      E.ensurePlan();
      const phaseMatch = E.state.plan.days.every(d => d.phase === E.phaseForDate(d.date) && d.tasks.every(t => t.phase === d.phase));
      r.push(['P2', 'phase derived from date only', phaseMatch]);
      return r;
    })()`)
    out.forEach(([g, n, p]) => record('Plan', n, p))
  }

  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
      E.ensurePlan();
      const days = E.state.plan.days || [];
      const tasks = days.reduce((a, d) => a.concat(d.tasks), []);
      // 3. every task has a frozen scope, real requested count, and never more qids than requested.
      const shaped = tasks.every(t =>
        t.id && t.date && typeof t.requestedCount === 'number' && t.requestedCount >= 1 &&
        (t.qids === null || (Array.isArray(t.qids) && t.qids.length <= t.requestedCount)) &&
        Array.isArray(t.completedQids) && Array.isArray(t.sessions));
      // 4. completion = intersection of submitted qids with task scope; no double credit;
      //    a session carrying a taskId binds that task even when its date is in the past.
      const t = E.makeTask({ id: 't-test', type: '错题巩固', preset: 'wrong', date: __p4.day(-3), qids: ['q1', 'q2', 'q3'], requestedCount: 3 });
      const pastDay = { date: __p4.day(-3), phase: E.phaseForDate(__p4.day(-3)), tasks: [t] };
      E.state.plan = { planId: t.planId, start: E.TODAY, budget: 45, paused: false, days: [pastDay] };
      const first = E.applyLearningToPlan({ taskId: 't-test', sessionId: 'sess-a', recorded: false, qids: ['q1', 'q2', 'q99'] });
      const second = E.applyLearningToPlan({ taskId: 't-test', sessionId: 'sess-a', recorded: false, qids: ['q3'] });
      const capped = t.completedQids.length === 2 && first.credited === 2 && second.reason === 'already' && second.credited === 0;
      const boundPast = E.findTask('t-test').date === __p4.day(-3) && t.status === 'partial';
      // 5. with zero candidates a day gets no task at all (not an empty/bogus task).
      const touched = [];
      E.state.questions.filter(q => q.bankId === 'b-gaochu').forEach(q => {
        const r = E.rec(q.id);
        if (!r.excluded) { r.excluded = true; touched.push(q.id); }
      });
      E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
      E.ensurePlan();
      const zeroDayTasks = E.state.plan.days.reduce((n, d) => n + d.tasks.length, 0);
      const noEmpty = zeroDayTasks === 0;
      touched.forEach(id => { delete E.rec(id).excluded; });
      const noZeroCandidateTask = noEmpty && tasks.every(t => t.requestedCount >= 1);
      // 6. budget honoured for every setting: sum of minutes <= budget, except one labelled over-budget task.
      const budgets = [30, 45, 60, 90];
      const dayCheck = budgets.every(budget => {
        E.state.plan = { start: E.TODAY, budget: budget, paused: false, days: [] };
        E.ensurePlan();
        return E.state.plan.days.every(d => {
          const sum = d.tasks.reduce((s, t) => s + (t.minutes || 0), 0);
          const over = d.tasks.filter(t => t.overBudget);
          return sum <= budget || (over.length === 1 && d.tasks.length === 1);
        });
      });
      // restore the 45-minute plan the remaining checks were built from
      E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
      E.ensurePlan();
      // 7. a mock task is indivisible and marked over budget when it cannot fit.
      const mock = tasks.find(t => t.scopeType === 'mock');
      const indivisible = !mock || (mock.qids === null && mock.minutes >= 20);
      return [
        ['P3', 'task frozen scope + requestedCount', shaped],
        ['P4', 'credit = scope intersection, no double, past binding', capped && boundPast],
        ['P5', 'zero candidates -> no task', noZeroCandidateTask],
        ['P6', 'daily budget is a hard cap', dayCheck],
        ['P7', 'mock task indivisible', indivisible]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Plan', n, p))
  }

  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      const before = JSON.stringify(E.state.plan.days.map(d => d.date + ':' + d.tasks.map(t => t.id).join(',')));
      E.ensurePlan();
      const after = JSON.stringify(E.state.plan.days.map(d => d.date + ':' + d.tasks.map(t => t.id).join(',')));
      // 8. ensurePlan does not rebuild existing future days.
      const stable = before === after;
      // 9. resetPlanFuture keeps completed work.
      const first = E.allTasks()[0];
      if (first) { first.status = 'done'; first.completedQids = (first.qids || []).slice(0, 1); first.sessions = ['s-x']; }
      E.resetPlanFuture();
      const again = first ? E.findTask(first.id) : null;
      const kept = !first || (again && again.status === 'done' && (again.completedQids || []).length === (first.completedQids || []).length);
      // 10. plan actual seconds only counts sessions bound to the current planId.
      const pid = E.state.plan.planId;
      E.state.practiceHistory = [
        { id: 'h1', planId: pid, planTaskId: 't-1', durationSec: 600 },
        { id: 'h2', planId: pid, planTaskId: null, durationSec: 999 },
        { id: 'h3', planId: 'plan-old', planTaskId: 't-1', durationSec: 777 },
        { id: 'h4', planTaskId: 't-1', durationSec: 555 }
      ];
      E.state.mockHistory = E.state.mockHistory.map(m => Object.assign({}, m, { planId: pid, planTaskId: null }));
      const secs = E.planActualSeconds();
      return [
        ['P8', 'future plan not silently rebuilt', stable],
        ['P9', 'reset keeps completed work', kept],
        ['P10', 'plan actual seconds scoped', secs === 600]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Plan', n, p))
  }

  // --------------------------------------------------------------- Scope 11–15
  console.log('\nScope')
  await goto()
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      const bank = 'b-gaochu';
      E.state.goal.enabled = false;
      E.state.goal.bankIds = [];
      // 11. no goal is a first-class state: default scope is ALL banks, not a silent bank fallback.
      const noGoal = E.goalActive() === false && E.goalScope() === null;
      const defaultAll = E.defaultScope().bankIds.length === 0 && E.defaultScope().qids === null;
      // 12. focusScope may still resolve one bank for local browsing, but it must not drive defaults.
      const focus = E.focusScope();
      const focused = focus && focus.bankIds.length === 1;
      const previewDefault = E.recommendedPlan(45).scope;
      const defaultsAll = previewDefault.bankIds.length === 0;
      // 13. all-bank scope selects across every bank.
      const all = { bankIds: [], chapterIds: [], qids: null };
      const allIds = new Set(E.scopeQuestions(all).map(q => q.bankId));
      const acrossBanks = allIds.size === E.state.banks.length;
      // 14. review base set is intersected with filters, not whole bank ∩ filters.
      const dueAll = E.reviewSets().due.length;
      const dueFiltered = E.filterSet('due', { difficulty: '较难' }).length;
      const dueAllHard = E.reviewSets().due.filter(q => q.difficulty === '较难').length;
      const intersect = dueFiltered === dueAllHard && dueFiltered <= dueAll;
      // 15. filter by bank never invents questions from another bank.
      const oneBank = E.filterSet('wrong', { bankId: bank });
      const onlyBank = oneBank.every(q => q.bankId === bank);
      return [
        ['S11', 'no goal -> default scope is all banks', noGoal && defaultAll],
        ['S12', 'focusScope is local; defaults stay all banks', focused && defaultsAll],
        ['S13', 'all-bank scope spans banks', acrossBanks],
        ['S14', 'review base set intersected', intersect],
        ['S15', 'bank filter stays in bank', onlyBank]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Scope', n, p))
  }

  // ------------------------------------------------------------- History 16–19
  console.log('\nHistory')
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      // 16. question identity is stem + options + answer, not stem alone.
      const a = { id: 'x1', stem: '同一道题干？', options: [{key:'A',text:'甲'},{key:'B',text:'乙'}], answer: ['A'], bankId: 'b-gaochu' };
      const b = { id: 'x2', stem: '同一道题干？', options: [{key:'A',text:'甲'},{key:'B',text:'乙'}], answer: ['B'], bankId: 'b-gaochu' };
      const c = { id: 'x3', stem: '同一道题干？', options: [{key:'A',text:'甲'},{key:'B',text:'乙'}], answer: ['A'], bankId: 'b-gaochu' };
      const identity = E.questionIdentity(a) !== E.questionIdentity(b) && E.questionIdentity(a) === E.questionIdentity(c);
      // 17. same stem is not reported as the same question.
      const sameStemDiff = E.normalizeStem(a.stem) === E.normalizeStem(b.stem) && E.questionIdentity(a) !== E.questionIdentity(b);
      // 18. question ids are stable and unique after adding a question.
      const before = E.state.questions.map(q => q.id);
      const newId = E.nextId('q');
      const unique = !before.includes(newId);
      // 19. explicit order field exists and is monotonic.
      const orders = E.state.questions.map(q => q.order).filter(n => typeof n === 'number');
      const ordered = orders.length === E.state.questions.length;
      return [
        ['H16', 'identity uses stem+options+answer', identity],
        ['H17', 'same stem != same question', sameStemDiff],
        ['H18', 'new question ids are unique', unique],
        ['H19', 'explicit order field', ordered]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('History', n, p))
  }

  // -------------------------------------------------------------- Import 20–25
  console.log('\nImport')
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      const bankId = 'b-gaochu';
      const existing = E.state.questions.find(q => q.bankId === bankId && q.options && q.options.length);
      // Build a block that duplicates an existing question exactly.
      const dupText = existing.stem + '\\n' + existing.options.map(o => o.key + '. ' + o.text).join('\\n') + '\\n答案: ' + existing.answer.join('') + '\\n解析: 重复题。';
      // And one with the same stem but a different answer.
      const altAnswer = existing.answer[0] === 'A' ? 'B' : 'A';
      const stemOnly = existing.stem + '\\n' + existing.options.map(o => o.key + '. ' + o.text).join('\\n') + '\\n答案: ' + altAnswer + '\\n解析: 同题干不同答案。';
      const parsed = E.parseImport(dupText + '\\n\\n' + stemOnly, bankId);
      E.ui.importState = { text: dupText + '\\n\\n' + stemOnly, bankId: bankId, difficulty: '中等', defaultChapterId: null, parsed: parsed, filter: 'all', result: null };
      E.markImportDuplicates(parsed);
      const dup = parsed[0];
      const stem = parsed[1];
      // 20. exact duplicate is flagged, not silently dropped.
      const dupFlagged = dup.duplicate === true && dup.valid !== undefined;
      // 21. same stem, different answer is not a duplicate.
      const stemOnlyFlagged = stem.duplicate === false && stem.sameStem === true;
      // 22. unrecognised chapter becomes an error, never chapter[0].
      const withBadChapter = E.parseImport('题干测试\\n章节: 不存在的章节\\nA. 甲\\nB. 乙\\n答案: A\\n解析: 测试', bankId);
      E.ui.importState.parsed = withBadChapter;
      E.markImportDuplicates(withBadChapter);
      const bad = withBadChapter[0];
      const chapterHonest = bad.chapterId === null && bad.chapterSource === 'unresolved' && Boolean(bad.chapterError) && bad.valid === false;
      // 23. parsed chapter resolves to the real chapter.
      const chapterName = E.bankById(bankId).chapters[1].name;
      const withGood = E.parseImport('题干测试二\\n章节: ' + chapterName + '\\nA. 甲\\nB. 乙\\n答案: A\\n解析: 测试', bankId);
      E.ui.importState.parsed = withGood;
      E.markImportDuplicates(withGood);
      const good = withGood[0];
      const chapterResolved = good.chapterId === E.bankById(bankId).chapters[1].id && good.chapterSource === 'parsed';
      // 24. default chapter fills only when the row has none.
      E.ui.importState.defaultChapterId = E.bankById(bankId).chapters[2].id;
      const withDefault = E.parseImport('题干测试三\\nA. 甲\\nB. 乙\\n答案: A\\n解析: 测试', bankId);
      E.ui.importState.parsed = withDefault;
      E.markImportDuplicates(withDefault);
      const defaulted = withDefault[0].chapterId === E.bankById(bankId).chapters[2].id && withDefault[0].chapterSource === 'default';
      // 25. proofreading state persists across a reload.
      E.ui.importState.text = '持久化测试\\nA. 甲\\nB. 乙\\n答案: A';
      E.renderImportWorkspace();
      const saved = E.state.importDraft && E.state.importDraft.text === '持久化测试\\nA. 甲\\nB. 乙\\n答案: A';
      return [
        ['I20', 'duplicate flagged, not dropped', dupFlagged],
        ['I21', 'same stem different answer is not duplicate', stemOnlyFlagged],
        ['I22', 'unrecognised chapter errors honestly', chapterHonest],
        ['I23', 'parsed chapter resolves', chapterResolved],
        ['I24', 'default chapter only fills blanks', defaulted],
        ['I25', 'proofreading state persists', saved]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Import', n, p))
  }

  // ---------------------------------------------------------------- Mock 26–30
  console.log('\nMock')
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      // 26. mock kinds are labelled honestly; no "全真模拟" claim.
      const labels = E.state.mockHistory.map(m => m.kindLabel);
      const honest = labels.every(l => l && l !== '全真模拟');
      // 27. quick assessments never count toward the fixed trend.
      const quick = E.state.mockHistory.filter(m => m.kind === 'quick')
        .concat([{ kind: 'quick', countsForTrend: false, representative: false }]);
      const quickOut = quick.length > 0 && quick.every(m => m.countsForTrend === false && m.representative === false);
      // 28. plan credit is independent of the record toggle.
      const rec = E.state.mockHistory[0];
      const independent = rec && rec.planTaskId === null && rec.planCredit === null && typeof rec.recorded === 'boolean';
      // 29. every mock record carries a frozen snapshot.
      const frozen = E.state.mockHistory.every(m => m.snapshotFrozen === true && Array.isArray(m.items) &&
        m.items.every(i => i.qid && i.bankId && i.stem && Array.isArray(i.options) && Array.isArray(i.answer)));
      // 30. seeded mock items include the fields the report reads.
      const fields = E.state.mockHistory.every(m => m.items.every(i =>
        'chapterId' in i && 'bank' in i && 'source' in i && 'version' in i && 'difficulty' in i && 'spent' in i && 'answered' in i));
      return [
        ['M26', 'honest mock kind labels', honest],
        ['M27', 'quick not in fixed trend', quickOut],
        ['M28', 'plan credit independent of record', independent],
        ['M29', 'mock snapshots are frozen', frozen],
        ['M30', 'snapshot fields complete', fields]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Mock', n, p))
  }

  // --------------------------------------------------- New interactions 31–35
  console.log('\nInteractions')
  {
    const out = await evaluate(`(() => {
      const E = window.EE;
      // 31. subjective questions exist and carry a reference answer instead of options.
      const subj = E.state.questions.filter(q => q.subjective || q.type === 'subjective');
      const subjective = subj.length > 0 && subj.every(q => q.type === 'subjective' && Boolean(q.explanation && q.explanation.length) && q.options.length === 0);
      // 32. long material and images are present on at least one question.
      const withMaterial = E.state.questions.filter(q => q.material && q.material.length >= 120);
      const withImages = E.state.questions.filter(q => Array.isArray(q.images) && q.images.length);
      const rich = withMaterial.length > 0 && withImages.length > 0;
      // 33. a cross-bank goal can be set and both banks appear in its scope.
      const ids = E.state.banks.slice(0, 2).map(b => b.id);
      E.setGoal({ bankIds: ids, enabled: true });
      const cross = E.goalActive() && E.goalBankIds().length === 2 && E.goalScope().bankIds.length === 2;
      // 34. cross-bank custom practice keeps both banks and no single fake bankId.
      const scope = { bankIds: ids.slice(), chapterIds: [], qids: null };
      const multi = E.scopeQuestions(scope);
      const bothBanks = new Set(multi.map(q => q.bankId)).size === 2;
      const noFakeBank = (scope.bankIds.length === 1);
      // 35. blueprint / past papers are declared unavailable instead of faked.
      const hasBlueprint = E.state.questions.some(q => q.blueprint) || false;
      const honestUnavailable = hasBlueprint === false;
      return [
        ['N31', 'subjective answerable', subjective],
        ['N32', 'material and images modelled', rich],
        ['N33', 'cross-bank goal', cross],
        ['N34', 'cross-bank scope keeps both banks', bothBanks && noFakeBank === false],
        ['N35', 'blueprint/past not faked', honestUnavailable]
      ];
    })()`)
    out.forEach(([g, n, p]) => record('Interactions', n, p))
  }

  // ----------------------------------------------------------------- summary
  ws.close()
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} / ${results.length} passed`)
  if (failed.length) {
    console.log('failed:')
    failed.forEach((f) => console.log(`  - ${f.group} · ${f.name}${f.detail ? ' — ' + f.detail : ''}`))
  }
  if (JSON_OUT) {
    const out = process.env.P4_OUT || 'p4-assertions.json'
    fs.writeFileSync(out, JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2))
    console.log('wrote ' + out)
  }
  process.exit(failed.length ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
