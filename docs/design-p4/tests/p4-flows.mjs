// P4 end-to-end flows — drives the real UI in Chrome and checks that what the
// user did is what the system recorded (plan credit, mock record toggle,
// incomplete practice ownership, import confirm).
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
    await send('Page.navigate', { url: BASE })
    for (let i = 0; i < 60; i++) {
      if ((await evaluate("document.readyState === 'complete' && !!window.EE && !!window.EE.state")) === true) break
      await new Promise((r) => setTimeout(r, 250))
    }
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

  // -------------------------------------------- 2. mock credit with record off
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
    function __day(o){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+o);const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
  })()`)
  check('plan mock starts with record off by default', mockStart.ok && mockStart.recordDefault === 'false', JSON.stringify(mockStart))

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
  check('mock record toggle off writes no attempts', mockFinish.attemptsDelta === 0, 'delta=' + mockFinish.attemptsDelta)
  check('mock still credits its plan task', mockFinish.planTaskId && mockFinish.planCredit && mockFinish.planCredit.credited === 3, JSON.stringify(mockFinish.planCredit || null))
  check('mock task status reflects partial credit', mockFinish.taskStatus === 'partial' && mockFinish.completed === 3, `${mockFinish.taskStatus} ${mockFinish.completed}`)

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

  check('no runtime exceptions across flows', errors.length === 0, errors.slice(0, 3).join(' | '))
  ws.close()
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} / ${results.length} flow checks passed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
