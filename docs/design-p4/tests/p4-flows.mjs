// P4 end-to-end flows — drives the real UI in Chrome and checks that what the
// user did is what the system recorded (plan credit, mock record default ON
// and report-only OFF, incomplete practice ownership, import confirm, and the
// six freeze-blocker journeys).
//
// Usage: node docs/design-p4/tests/p4-flows.mjs [baseUrl]
// Requires Chrome on :9222 and a static server for the repo root.

const BASE = process.argv[2] || 'http://127.0.0.1:8766/docs/design-p4/index.html'
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222'

async function connect() {
  const list = await (await fetch(`${CDP}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  const errors = []
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
    else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
  })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params }))
  })
  return { ws, send, errors }
}

const results = []
function check(name, pass, detail) {
  results.push({ name, pass, detail })
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${name}${detail ? ' — ' + detail : ''}`)
}

async function main() {
  const { ws, send, errors } = await connect()
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
    if (r?.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
    return r?.result?.result?.value
  }
  const boot = async () => {
    // See p4-assertions.mjs: retry a cold first navigation and fail loudly,
    // because the next line dereferences window.EE.saveNow.
    for (let attempt = 0; attempt < 3; attempt++) {
      await send('Page.navigate', { url: BASE })
      for (let i = 0; i < 60; i++) {
        if ((await evaluate("document.readyState === 'complete' && !!window.EE && !!window.EE.state")) === true) return true
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    throw new Error('prototype did not boot: window.EE.state never appeared')
  }
  await boot()
  await evaluate("window.EE.saveNow = function(){}; localStorage.removeItem('easyexam.next.v2'); localStorage.removeItem('easyexam.next.prototype.v1'); true")
  await boot()
  errors.length = 0

  // ---------------------------------------------------- 1. plan task practice
  const start = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = true;
    E.state.goal.bankIds = ['b-gaochu'];
    E.state.goal.date = __day(6);
    E.state.plan = { start: E.TODAY, budget: 60, paused: false, days: [] };
    E.ensurePlan();
    E.navigate('plan');
    const tasks = E.allTasks().filter(t => t.preset !== 'mock' && (t.qids ? t.qids.length : E.taskCandidates(t).length));
    const task = tasks[0];
    if (!task) return { ok: false };
    const btn = document.querySelector('[data-act="task-start"][data-id="' + task.id + '"]');
    if (!btn) return { ok: false, why: 'no button' };
    btn.click();
    return { ok: true, id: task.id, requested: task.requestedCount };
    function __day(o){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+o);const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
  })()`)
  check('plan task starts a bound practice', start.ok, start.ok ? `${start.id} requested ${start.requested}` : start.why)

  const bound = await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    return s ? { planTaskId: s.planTaskId, count: s.items.length } : null;
  })()`)
  check('session carries planTaskId', Boolean(bound && bound.planTaskId === start.id), JSON.stringify(bound))

  // Answer every item, then finish.
  const answerAll = await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (!s) return { ok: false };
    let guard = 0;
    while (E.currentSession() && !E.ui.summarySession && guard < 80) {
      guard += 1;
      const item = s.items[s.index];
      if (item.subjective) {
        const area = document.getElementById('subjectiveText');
        if (area) { area.value = '自评作答内容'; area.dispatchEvent(new Event('input', { bubbles: true })); }
      } else if (!item.submitted) {
        const opt = document.querySelector('.option[data-key="' + (item.answer[0] || 'A') + '"]');
        if (opt) opt.click();
      }
      const submit = document.querySelector('[data-act="runner-submit"]');
      if (submit && !submit.disabled) { submit.click(); continue; }
      const next = document.querySelector('[data-act="runner-next"]');
      if (next) { next.click(); continue; }
      break;
    }
    return { ok: true, summary: Boolean(E.ui.summarySession) };
  })()`)
  check('practice runs to summary', answerAll.summary)

  const credited = await evaluate(`(() => {
    const E = window.EE;
    const task = E.findTask('${start.id}');
    const rec = E.state.practiceHistory[0];
    const s = E.ui.summarySession;
    return {
      status: task && task.status,
      completed: task ? task.completedQids.length : -1,
      requested: task ? task.requestedCount : -1,
      sessions: task ? task.sessions.length : 0,
      summaryText: s ? document.getElementById('view').innerText.slice(0, 120) : ''
    };
  })()`)
  check('task credited from real answers', credited.status === 'done' && credited.completed === credited.requested && credited.sessions === 1, JSON.stringify(credited).slice(0, 160))
  const summaryText = await evaluate(`(() => {
    const E = window.EE;
    if (!E.ui.summarySession) return '';
    const done = document.querySelector('.runner').innerText;
    // Now simulate a session whose task vanished: the summary must stop claiming credit.
    const saved = E.ui.summarySession.planCredit;
    E.ui.summarySession.planCredit = { status: 'none', reason: 'missing-task' };
    E.renderRunner();
    const missing = document.querySelector('.runner').innerText;
    E.ui.summarySession.planCredit = saved;
    E.renderRunner();
    return JSON.stringify({ done: done.slice(0, 400), missing: missing.slice(0, 400) });
  })()`)
  let parsed = {}
  try { parsed = JSON.parse(summaryText) } catch (e) { parsed = { done: summaryText, missing: '' } }
  check('summary prints the real credit result', /已联动完成计划任务/.test(parsed.done) && parsed.done.includes('8 / 8'), parsed.done.slice(0, 70).replace(/\n/g, ' '))
  check('summary drops the claim when no credit exists', !/已联动完成计划任务/.test(parsed.missing), parsed.missing.slice(0, 70).replace(/\n/g, ' '))

  // ------------------------------------ 2. mock credit with record default ON
  const mockStart = await evaluate(`(() => {
    const E = window.EE;
    E.state.plan = { start: E.TODAY, budget: 60, paused: false, days: [] };
    E.ensurePlan();
    const task = E.allTasks().find(t => t.preset === 'mock') || null;
    if (!task) return { ok: false, why: 'no mock task' };
    E.openMockConfig('fixed', task.id);
    const btn = document.querySelector('[data-act="mock-confirm-start"]');
    if (!btn) return { ok: false, why: 'no confirm' };
    const record = document.getElementById('mockRecord');
    const recordDefault = record ? record.getAttribute('aria-checked') : null;
    btn.click();
    return { ok: true, id: task.id, recordDefault };
  })()`)
  check('plan mock records by default (aria-checked=true)', mockStart.ok && mockStart.recordDefault === 'true', JSON.stringify(mockStart))

  const mockFinish = await evaluate(`(() => {
    const E = window.EE;
    const s = E.state.sessions.mock;
    if (!s) return { ok: false };
    const attemptsBefore = Object.keys(E.state.records).reduce((n,k)=>n+(E.state.records[k].attempts||[]).length,0);
    // answer the first 3 questions
    for (let i = 0; i < 3 && i < s.items.length; i++) {
      s.index = i;
      const item = s.items[i];
      const key = item.answer[0] || 'A';
      item.chosen = [key];
      item.spent = 20;
    }
    s.index = 0;
    const finished = E.finishMock(false);
    const rec = E.state.mockHistory[0];
    const attemptsAfter = Object.keys(E.state.records).reduce((n,k)=>n+(E.state.records[k].attempts||[]).length,0);
    return {
      ok: true,
      recorded: rec.recorded,
      planTaskId: rec.planTaskId,
      planCredit: rec.planCredit,
      attemptsDelta: attemptsAfter - attemptsBefore,
      taskStatus: E.findTask(rec.planTaskId || '') ? E.findTask(rec.planTaskId).status : null,
      completed: E.findTask(rec.planTaskId || '') ? E.findTask(rec.planTaskId).completedQids.length : null,
      summaryText: document.getElementById('view').innerText.slice(0, 200)
    };
  })()`)
  check('default mock writes the answered learning facts', mockFinish.attemptsDelta === 3, 'delta=' + mockFinish.attemptsDelta)
  check('mock still credits its plan task', mockFinish.planTaskId && mockFinish.planCredit && mockFinish.planCredit.credited === 3, JSON.stringify(mockFinish.planCredit || null))
  check('mock task status reflects partial credit', mockFinish.taskStatus === 'partial' && mockFinish.completed === 3, `${mockFinish.taskStatus} ${mockFinish.completed}`)

  // 2b. Explicitly switching recording OFF keeps the report and writes no facts.
  const mockOff = await evaluate(`(() => {
    const E = window.EE;
    E.openMockConfig('custom');
    const sw = document.getElementById('mockRecord');
    const before = sw ? sw.getAttribute('aria-checked') : null;
    if (sw) sw.click();
    const after = sw ? sw.getAttribute('aria-checked') : null;
    const btn = document.querySelector('[data-act="mock-confirm-start"]');
    if (btn) btn.click();
    const s = E.state.sessions.mock;
    if (!s) return { ok: false, before, after };
    const attemptsBefore = Object.keys(E.state.records).reduce((n,k)=>n+(E.state.records[k].attempts||[]).length,0);
    for (let i = 0; i < 3 && i < s.items.length; i++) {
      s.index = i;
      const item = s.items[i];
      item.chosen = [item.answer[0] || 'A'];
      item.spent = 20;
    }
    s.index = 0;
    E.finishMock(false);
    const rec = E.state.mockHistory[0];
    const attemptsAfter = Object.keys(E.state.records).reduce((n,k)=>n+(E.state.records[k].attempts||[]).length,0);
    return { ok: true, before, after, recorded: rec.recorded, delta: attemptsAfter - attemptsBefore, report: Boolean(E.ui.reportId) };
  })()`)
  check('mock recording can be switched OFF', mockOff.ok && mockOff.before === 'true' && mockOff.after === 'false', JSON.stringify({ before: mockOff.before, after: mockOff.after }))
  check('report-only mock writes no attempts but keeps its report', mockOff.delta === 0 && mockOff.recorded === false && mockOff.report === true, JSON.stringify(mockOff))

  // ------------------------------------- 3. abandoned practice keeps submitted
  const abandoned = await evaluate(`(() => {
    const E = window.EE;
    E.navigate('review');
    const q = E.reviewSets().wrong[0];
    if (!q) return { ok: false, why: 'no wrong question' };
    E.startPractice({ preset: 'wrong', scope: { bankIds: [q.bankId], chapterIds: [], qids: [q.id] }, items: [{ qid: q.id, bankId: q.bankId, chapterId: q.chapterId, chapter: E.questionTitle(q), bank: E.bankById(q.bankId).short, bankName: E.bankById(q.bankId).name, source: q.source, version: q.version, difficulty: q.difficulty, stem: q.stem, options: q.options.map(o=>({key:o.key,text:o.text})), answer: q.answer.slice(), explanation: q.explanation, material: q.material||'', images: q.images||[], subjective: Boolean(q.subjective), chosen: [], submitted: false, correct: null, graded: false, answerText: '', selfEval: null, elapsed: 0, flagged: false, skipped: false, rated: null }], mode: 'practice', feedback: 'instant', record: true });
    const s = E.currentSession();
    return { ok: Boolean(s), id: s && s.id, qid: q.id };
  })()`)
  check('abandon test session starts', abandoned.ok)
  const inc = await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (!s) return { ok: false };
    const item = s.items[0];
    const opt = document.querySelector('.option[data-key="' + (item.answer[0] || 'A') + '"]');
    if (opt) opt.click();
    const submit = document.querySelector('[data-act="runner-submit"]');
    if (submit) submit.click();
    const before = E.state.practiceHistory.length;
    E.commitIncomplete(s.id);
    const rec = E.state.practiceHistory[0];
    E.ui.runnerSessionId = null;
    E.renderView();
    return { ok: true, added: E.state.practiceHistory.length - before, status: rec && rec.status, submitted: rec && rec.items.filter(i=>i.submitted).length };
  })()`)
  check('abandoned practice becomes an incomplete record', inc.ok && inc.added === 1 && inc.status === 'incomplete' && inc.submitted === 1, JSON.stringify(inc))

  const frozen = await evaluate(`(() => {
    const E = window.EE;
    const rec = E.state.practiceHistory[0];
    const item = rec && rec.items && rec.items[0];
    if (!item) return { ok: false };
    const required = ['qid','bankId','chapterId','bank','bankName','source','version','difficulty','type','stem','options','answer','explanation','chosen','correct','submitted','skipped','elapsed'];
    const missing = required.filter(k => !(k in item));
    return { ok: missing.length === 0, missing, frozen: Boolean(rec.snapshotFrozen), status: rec.status };
  })()`)
  check('practice history freezes the full snapshot', frozen.ok && frozen.frozen === true, frozen.missing ? 'missing ' + frozen.missing.join(',') : '')

  // ------------------------- 3b. all-bank practice keeps per-item attribution
  const allBank = await evaluate(`(() => {
    const E = window.EE;
    const picks = E.state.banks.map(b => E.state.questions.find(q => q.bankId === b.id && !q.subjective && !E.isExcluded(q))).filter(Boolean);
    const items = picks.map(q => ({ qid: q.id, bankId: q.bankId, chapterId: q.chapterId, chapter: E.questionTitle(q), bank: E.bankById(q.bankId).short, bankName: E.bankById(q.bankId).name, source: q.source, version: q.version, difficulty: q.difficulty, stem: q.stem, options: q.options.map(o => ({ key: o.key, text: o.text })), answer: q.answer.slice(), explanation: q.explanation, material: q.material || '', images: q.images || [], subjective: false, chosen: [], submitted: false, correct: null, graded: false, answerText: '', selfEval: null, elapsed: 0, flagged: false, skipped: false, rated: null }));
    E.startPractice({ preset: 'custom', scope: { bankIds: [], chapterIds: [], qids: items.map(i => i.qid) }, items: items, mode: 'practice', feedback: 'instant', record: true, title: '全部题库' });
    const s = E.currentSession();
    return s ? { bankId: s.bankId, bankIds: s.bankIds, perItem: s.items.every(i => i.bankId && i.bankId === E.qById(i.qid).bankId) } : null;
  })()`)
  check('all-bank session has no fake single bankId', allBank && allBank.bankId === null && allBank.bankIds.length === 0 && allBank.perItem, JSON.stringify(allBank))
  await evaluate(`(() => { const E = window.EE; const s = E.currentSession(); if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; E.renderRunner(); } return true; })()`)

  // ------------------------------------------------- 4. import confirm writes
  const imported = await evaluate(`(() => {
    const E = window.EE;
    const bank = E.bankById('b-gaochu');
    const chapter = bank.chapters[0];
    const text = '导入校验题：进入施工现场前应做的是（　）。\\n章节: ' + chapter.name + '\\nA. 直接开始作业\\nB. 接受安全交底并检查防护\\n答案: B\\n解析: 先交底再作业。';
    E.openImport({ text: text, bankId: 'b-gaochu' });
    E.ui.importState.parsed = E.parseImport(text, 'b-gaochu');
    E.markImportDuplicates(E.ui.importState.parsed);
    E.renderImportWorkspace();
    const before = E.state.questions.length;
    E.confirmImport();
    const added = E.state.questions.slice(before);
    return {
      count: E.state.questions.length - before,
      idUnique: added.every(q => !E.state.questions.slice(0, before).some(x => x.id === q.id)),
      chapterOk: added.every(q => q.chapterId === chapter.id),
      orderOk: added.every(q => typeof q.order === 'number')
    };
  })()`)
  check('import writes only valid questions', imported.count === 1, JSON.stringify(imported))
  check('imported question gets unique id, chapter, order', imported.idUnique && imported.chapterOk && imported.orderOk)

  // ============================================================ journeys A–F

  // A. No goal: every default surface reads all three banks.
  const journeyA = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = false;
    E.state.plan = null;
    E.navigate('home');
    const homeText = document.getElementById('view').innerText;
    const stats = E.overallStats(E.defaultScope());
    const rec = E.recommendedPlan(45);
    const mockBanks = E.mockScopeBanks().slice().sort();
    const allBanks = E.state.banks.map(b => b.id).sort();
    const profileAll = E.scopeQuestions(E.defaultScope()).length === E.accessibleQuestions().length;
    return {
      statsTotal: stats.total, allQuestions: E.accessibleQuestions().length,
      recBanks: rec.scope.bankIds.length, mockSame: JSON.stringify(mockBanks) === JSON.stringify(allBanks),
      homeMentionsAll: homeText.indexOf('全部题库') !== -1, profileAll,
      focusLocal: E.focusScope() && E.focusScope().bankIds.length === 1
    };
  })()`)
  check('A. no goal: stats use all banks', journeyA.statsTotal === journeyA.allQuestions && journeyA.profileAll, JSON.stringify(journeyA))
  check('A. no goal: recommendation + mock default to all banks', journeyA.recBanks === 0 && journeyA.mockSame, JSON.stringify({ recBanks: journeyA.recBanks, mockSame: journeyA.mockSame }))
  check('A. focusScope stays a local browsing scope', journeyA.focusLocal === true)

  // B. ESSAY: answered → ungraded → self-assess not mastered → not a formal wrong,
  //    and objective accuracy does not move.
  const journeyB = await evaluate(`(() => {
    const E = window.EE;
    const before = E.overallStats(E.defaultScope());
    E.startSingle('q144');
    const area = document.getElementById('subjectiveText');
    area.value = '先确认现场安全，再呼救、止血并等待专业救援。';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = document.querySelector('[data-act="runner-submit"]');
    if (submit) submit.click();
    const at = E.rec('q144').attempts[E.rec('q144').attempts.length - 1];
    const ungraded = at && at.graded === false && at.correct === null && at.evaluator === null;
    const answered = at && at.answerText.length > 0;
    const wrongBefore = Boolean(E.rec('q144').wrong);
    const evalBtn = document.querySelector('[data-act="self-eval"][data-correct="0"]');
    if (evalBtn) evalBtn.click();
    const self = E.rec('q144').attempts[E.rec('q144').attempts.length - 1];
    const after = E.overallStats(E.defaultScope());
    const feedback = document.querySelector('.runner').innerText;
    return {
      ungraded, answered, wrongBefore,
      selfAssessment: self && self.selfAssessment, selfWeak: self && self.selfWeak,
      graded: self && self.graded, correct: self && self.correct,
      wrongAfter: Boolean(E.rec('q144').wrong),
      accuracySame: before.graded === after.graded && before.correct === after.correct,
      feedbackShowsUnjudged: feedback.indexOf('已答未判') !== -1 || feedback.indexOf('自评：未掌握') !== -1
    };
  })()`)
  check('B. essay submit records answered but ungraded', journeyB.answered && journeyB.ungraded, JSON.stringify(journeyB))
  check('B. self-assessment is independent and never becomes wrong', journeyB.selfAssessment === 'not_mastered' && journeyB.selfWeak === true && journeyB.graded === false && journeyB.correct === null && journeyB.wrongAfter === false, JSON.stringify({ self: journeyB.selfAssessment, graded: journeyB.graded, wrong: journeyB.wrongAfter }))
  check('B. objective accuracy is unchanged by a subjective answer', journeyB.accuracySame === true)
  await evaluate(`(() => { const E = window.EE; const s = E.currentSession(); if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; E.ui.summarySession = null; } return true; })()`)

  // C. Practice A active → starting Practice B offers continue / end-and-new / cancel.
  const journeyC = await evaluate(`(() => {
    const E = window.EE;
    const cfg = (qid, title) => ({ preset: 'custom', mode: 'practice', scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: [qid] }, items: [Object.assign(EasyExamData.snapshotOf(E.qById(qid)), { chosen: [], submitted: false, correct: null, graded: false, answerText: '', selfEval: null, elapsed: 0, visitAccum: 0, flagged: false, skipped: false, rated: null })], feedback: 'instant', title: title });
    E.startPractice(cfg('q1', '练习 A'));
    const a = E.practiceSessions()[0];
    E.startPractice(cfg('q2', '练习 B'));
    const modal = document.getElementById('modal');
    const html = modal.innerHTML;
    const offered = modal.open && html.indexOf('继续上次，还是结束并新建？') !== -1 &&
      Boolean(modal.querySelector('[data-act="conflict-resume"]')) &&
      Boolean(modal.querySelector('[data-act="conflict-new"]')) &&
      html.indexOf('取消') !== -1;
    const stillOne = E.practiceSessions().length === 1;
    E.closeModal();
    E.ui._pendingConfig = null;
    E.startMock('quick', null, false);
    const coexists = Boolean(E.activeMock()) && E.practiceSessions().length === 1;
    E.state.sessions.mock = null;
    E.startPractice(Object.assign(cfg('q3', '练习 C'), { force: true }));
    const replaced = E.practiceSessions().length === 1 && E.practiceSessions()[0].title === '练习 C';
    E.state.sessions.practice = [];
    E.ui.runnerSessionId = null;
    E.renderView();
    return { offered, stillOne, coexists, replaced, aId: a && a.id };
  })()`)
  check('C. any active practice triggers continue / end-and-new / cancel', journeyC.offered && journeyC.stillOne, JSON.stringify(journeyC))
  check('C. practice and mock may run at the same time', journeyC.coexists === true)
  check('C. ending the old practice leaves exactly one new session', journeyC.replaced === true)

  // D. A card due in three days enters a 7-day plan only on/after that date.
  const journeyD = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = true;
    E.state.goal.bankIds = ['b-gaochu'];
    E.state.goal.date = E.shift(7);
    E.state.plan = { planId: 'p-jd', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
    E.rec('q1').card = { stability: 1, difficulty: 5, due: E.shift(3), reps: 0, lapses: 0, lastReview: E.TODAY, lastRating: 'again' };
    E.rec('q1').excluded = false;
    E.ensurePlan();
    const dueTasks = E.allTasks().filter(t => t.reason === 'due' && (t.qids || []).indexOf('q1') !== -1);
    const dates = dueTasks.map(t => t.date).sort();
    const first = dates[0];
    const early = E.candidateSets({ bankIds: ['b-gaochu'], chapterIds: [], qids: null }, E.shift(1)).due.some(q => q.id === 'q1');
    return { dates, first, dueDay3: first === E.shift(3), early, count: dates.length };
  })()`)
  check('D. future due enters the plan only from its due date', journeyD.dueDay3 && !journeyD.early, JSON.stringify(journeyD))

  // E. MEMBER can read / practice / export, cannot edit / import / manage members.
  const journeyE = await evaluate(`(() => {
    const E = window.EE;
    E.state.previewRole = 'viewer';
    E.ui.bankId = 'b-gaochu';
    E.ui.bankTab = 'questions';
    E.navigate('bank');
    const exportBtn = document.querySelector('[data-act="export-bank"]');
    const importBtn = document.querySelector('[data-act="open-import"]');
    const newBtn = document.querySelector('[data-act="new-question"]');
    const can = { read: E.can('read'), practice: E.can('practice'), export: E.can('export'), edit: E.can('edit'), import: E.can('import'), manage: E.can('manage-members') };
    if (exportBtn) exportBtn.click();
    const toast = document.getElementById('toast').textContent;
    E.state.previewRole = 'owner';
    return { can, exportBtn: Boolean(exportBtn) && !exportBtn.disabled, importDisabled: Boolean(importBtn && importBtn.disabled), newDisabled: Boolean(newBtn && newBtn.disabled), toast };
  })()`)
  check('E. MEMBER can read, practice and export', journeyE.can.read && journeyE.can.practice && journeyE.can.export && journeyE.exportBtn && /已导出/.test(journeyE.toast), JSON.stringify(journeyE.can) + ' toast=' + journeyE.toast)
  check('E. MEMBER cannot edit, import or manage members', !journeyE.can.edit && !journeyE.can.import && !journeyE.can.manage && journeyE.importDisabled && journeyE.newDisabled, JSON.stringify(journeyE.can))

  // F. fixed A=80, quick A=100, custom A=90, fixed A+B=85 → trend uses fixed A only.
  const journeyF = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = true;
    E.state.goal.bankIds = ['b-gaochu'];
    E.state.goal.date = E.shift(20);
    const mk = (id, kind, score, banks, counts) => ({ id, kind, kindLabel: kind, score, bankId: banks.length === 1 ? banks[0] : null, bankIds: banks, date: E.TODAY, countsForTrend: counts, representative: counts, snapshotFrozen: true, items: [], sections: [] });
    E.state.mockHistory = [
      mk('m-quick', 'quick', 100, ['b-gaochu'], false),
      mk('m-custom', 'custom', 90, ['b-gaochu'], false),
      mk('m-ab', 'fixed', 85, ['b-gaochu', 'b-dianya'], true),
      mk('m-a', 'fixed', 80, ['b-gaochu'], true)
    ];
    E.navigate('home');
    const home = document.getElementById('view').innerText;
    E.navigate('mock');
    const mockStats = document.querySelector('.stat-strip').innerText;
    const mockHistory = document.querySelector('.history-table').innerText;
    return {
      home80: home.indexOf('80') !== -1,
      homeNoQuick100: home.indexOf('快速 100') === -1 && home.indexOf('最近基础模拟 100') === -1,
      mockSingleRun: mockStats.indexOf('1 次') !== -1,
      mockQuickSeparate: mockStats.indexOf('单独记录，不并入趋势') !== -1,
      mockNoAb85: mockStats.indexOf('85') === -1,
      historyKeepsAll: ['80', '85', '90', '100'].every((s) => mockHistory.indexOf(s) !== -1)
    };
  })()`)
  check('F. official trend uses only fixed A=80', journeyF.home80 && journeyF.mockSingleRun, JSON.stringify(journeyF))
  check('F. quick 100, custom 90 and fixed A+B 85 stay out of it', journeyF.homeNoQuick100 && journeyF.mockQuickSeparate && journeyF.mockNoAb85, JSON.stringify(journeyF))
  check('F. every saved report is still listed in history', journeyF.historyKeepsAll, JSON.stringify(journeyF))

  check('no runtime exceptions across flows', errors.length === 0, errors.slice(0, 3).join(' | '))
  ws.close()
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} / ${results.length} flow checks passed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
