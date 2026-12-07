// P4 UI smoke — renders every view and the new interaction surfaces in real
// Chrome, failing on any runtime exception or empty view.
import fs from 'node:fs'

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
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m)
      pending.delete(m.id)
    } else if (m.method === 'Runtime.exceptionThrown') {
      errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text)
    } else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      errors.push(m.params.args.map((a) => a.value || a.description).join(' '))
    }
  })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) =>
    new Promise((res) => {
      const i = ++id
      pending.set(i, res)
      ws.send(JSON.stringify({ id: i, method, params }))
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
  // See p4-assertions.mjs: retry a cold first navigation and fail loudly rather
  // than dereferencing window.EE.saveNow on a half-booted page.
  const boot = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await send('Page.navigate', { url: BASE })
      for (let i = 0; i < 60; i++) {
        if ((await evaluate("document.readyState === 'complete' && !!window.EE")) === true) return true
        await new Promise((r) => setTimeout(r, 250))
      }
    }
    throw new Error('prototype did not boot: window.EE never appeared')
  }
  await boot()
  // Fresh seed: the pagehide handler would rewrite old state, so mute it first.
  await evaluate("window.EE.saveNow = function(){}; localStorage.removeItem('easyexam.next.v2'); localStorage.removeItem('easyexam.next.prototype.v1'); true")
  await boot()
  errors.length = 0

  const views = ['home', 'review', 'bank', 'mock', 'profile', 'plan', 'import']
  for (const view of views) {
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.navigate(${JSON.stringify(view)});
      const html = document.getElementById('view').innerHTML;
      return { len: html.length, text: document.getElementById('view').innerText.slice(0, 60) };
    })()`)
    check(`view ${view} renders`, out.len > 400 && out.text.trim().length > 0, out.len + ' chars')
  }

  // Mock: six paper cards, blueprint and past disabled with a reason.
  const mock = await evaluate(`(() => {
    const E = window.EE;
    E.navigate('mock');
    const cards = Array.from(document.querySelectorAll('.paper')).map(b => ({ t: b.querySelector('h3').textContent, dis: b.disabled }));
    return cards;
  })()`)
  check('mock exposes 6 paper types', mock.length === 6, mock.map((m) => m.t + (m.dis ? '(disabled)' : '')).join(' / '))
  check('blueprint & past disabled', mock.filter((m) => m.dis).length === 2)

  // Goal editor: multi-bank checkboxes.
  const goal = await evaluate(`(() => {
    const E = window.EE;
    E.openGoalEditor();
    const boxes = document.querySelectorAll('input[name="goalBank"]');
    const n = boxes.length;
    const checked = document.querySelectorAll('input[name="goalBank"]:checked').length;
    return { n, checked };
  })()`)
  check('goal editor offers multi-bank', goal.n === 3 && goal.checked >= 1, `${goal.checked}/${goal.n} checked`)
  await evaluate('window.EE.closeModal(); true')

  // Setup modal: multi-bank scope checkboxes.
  const setup = await evaluate(`(() => {
    const E = window.EE;
    E.openSetup('weak');
    const n = document.querySelectorAll('input[name="setupBank"]').length;
    const subtitle = document.querySelector('.modal-sub') ? document.querySelector('.modal-sub').textContent : '';
    window.EE.closeModal();
    return { n, subtitle };
  })()`)
  check('setup offers multi-bank scope', setup.n === 3, `${setup.n} banks`)

  // Subjective question renders a textarea and no options.
  const subj = await evaluate(`(() => {
    const E = window.EE;
    E.startSingle('q144');
    const area = document.getElementById('subjectiveText');
    const opts = document.querySelectorAll('.option').length;
    const text = document.querySelector('.runner').innerText.slice(0, 200);
    return { area: !!area, opts, text };
  })()`)
  check('subjective question renders textarea only', subj.area && subj.opts === 0, `options=${subj.opts}`)

  // Submit subjective text -> shows self evaluation.
  const subjSubmit = await evaluate(`(() => {
    const E = window.EE;
    const area = document.getElementById('subjectiveText');
    area.value = '先判断现场安全，再呼救并拨打 120，不随意搬动伤者。';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    const btn = document.querySelector('[data-act="submit-current"]') || document.querySelector('.runner-foot .btn-primary');
    if (btn) btn.click();
    const evalBtns = document.querySelectorAll('[data-act="self-eval"]').length;
    return { evalBtns, hasRubric: !!document.querySelector('.rubric') };
  })()`)
  check('subjective submit offers self-eval', subjSubmit.evalBtns === 2, `self-eval=${subjSubmit.evalBtns}`)
  check('subjective rubric shown', subjSubmit.hasRubric)

  // Self-assessment must not upgrade the attempt to a formal grade.
  const selfOnly = await evaluate(`(() => {
    const E = window.EE;
    const at = E.rec('q144').attempts[E.rec('q144').attempts.length - 1];
    const b = document.querySelector('[data-act="self-eval"][data-correct="1"]');
    if (b) b.click();
    const after = E.rec('q144').attempts[E.rec('q144').attempts.length - 1];
    return { graded: after.graded, correct: after.correct, evaluator: after.evaluator, selfAssessment: after.selfAssessment };
  })()`)
  check('self-assessment stays ungraded', selfOnly.graded === false && selfOnly.correct === null && selfOnly.evaluator === null && selfOnly.selfAssessment === 'mastered', JSON.stringify(selfOnly))
  await evaluate(`(() => { const E = window.EE; const b=document.querySelector('[data-act="self-eval"][data-correct="1"]'); if(b) b.click(); return true; })()`)
  // The single-practice invariant intercepts a second practice, so end q144 first.
  await evaluate(`(() => { const E = window.EE; const s = E.currentSession(); if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x=>x.id!==s.id); E.ui.runnerSessionId=null; E.ui.summarySession=null; } E.renderRunner(); return true; })()`)

  // Material + image question.
  const rich = await evaluate(`(() => {
    const E = window.EE;
    E.startSingle('q143');
    const mat = document.querySelector('.q-material');
    const img = document.querySelector('.q-figure img');
    return { mat: !!mat, matLen: mat ? mat.innerText.length : 0, img: img ? img.getAttribute('alt') : null };
  })()`)
  check('long material + image render', rich.mat && rich.img, `material=${rich.matLen} img=${rich.img}`)
  await evaluate(`(() => { const E = window.EE; const s = E.currentSession(); if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x=>x.id!==s.id); E.ui.runnerSessionId=null; } E.renderView(); return true; })()`)

  // Import: per-question chapter selects and duplicate + same-stem messaging.
  const imp = await evaluate(`(() => {
    const E = window.EE;
    const existing = E.state.questions.find(q => q.bankId === 'b-gaochu' && q.options.length);
    const dup = existing.stem + '\\n' + existing.options.map(o => o.key+'. '+o.text).join('\\n') + '\\n答案: ' + existing.answer.join('');
    const same = existing.stem + '\\n' + existing.options.map(o => o.key+'. '+o.text).join('\\n') + '\\n答案: ' + (existing.answer[0]==='A'?'B':'A');
    E.openImport({ text: dup + '\\n\\n' + same, bankId: 'b-gaochu' });
    E.ui.importState.parsed = E.parseImport(E.ui.importState.text, 'b-gaochu');
    E.markImportDuplicates(E.ui.importState.parsed);
    E.ui.importState.filter='all';
    E.renderImportWorkspace();
    return {
      selects: document.querySelectorAll('.proof-chapter').length,
      dupForce: document.querySelectorAll('[data-import-force]').length,
      text: document.getElementById('view').innerText
    };
  })()`)
  check('import has per-question chapter control', imp.selects === 2, `${imp.selects}`)
  check('import shows duplicate confirmation', imp.dupForce >= 1)
  check('import mentions same-stem different question', /同题干|重复/.test(imp.text))

  // Plan: with goal set and tasks, summary rows show remaining/requested.
  const plan = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = true;
    E.state.goal.bankIds = ['b-gaochu'];
    E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
    E.ensurePlan();
    E.navigate('plan');
    const text = document.getElementById('view').innerText;
    return { hasRemaining: /剩\\s*\\d+|\\/\\s*\\d+/.test(text), len: text.length, text: text.slice(0, 160) };
  })()`)
  check('plan shows remaining/requested', plan.hasRemaining, plan.text.replace(/\n/g, ' ').slice(0, 80))

  // No-goal home must not show a countdown or fake target.
  const noGoal = await evaluate(`(() => {
    const E = window.EE;
    E.state.goal.enabled = false;
    E.navigate('home');
    const t = document.getElementById('view').innerText;
    return { hasCountdown: /还剩|今天考试|明天考试/.test(t), hasNoGoal: /未设置考试目标|未设置目标|未设目标/.test(t), text: t.slice(0,120) };
  })()`)
  check('no-goal home has no fake countdown', noGoal.hasCountdown === false && noGoal.hasNoGoal, noGoal.text.replace(/\n/g, ' ').slice(0, 80))

  // Setup modal: no practice "record" switch; mock config defaults to ON.
  const setupToggle = await evaluate(`(() => {
    const E = window.EE;
    E.openSetup('custom');
    const setupRecord = Boolean(document.getElementById('setupRecord'));
    const setupText = document.getElementById('modal').innerText;
    E.closeModal();
    E.openMockConfig('fixed');
    const sw = document.getElementById('mockRecord');
    const aria = sw ? sw.getAttribute('aria-checked') : null;
    const copy = document.getElementById('modal').innerText;
    E.closeModal();
    return { setupRecord, setupText: setupText.slice(0, 60), aria, copyOk: copy.indexOf('默认计入学习记录；关闭后只保存成绩报告，不更新错题和复习。') !== -1 };
  })()`)
  check('practice setup has no record switch', setupToggle.setupRecord === false)
  check('mock record defaults ON with explicit copy', setupToggle.aria === 'true' && setupToggle.copyOk, `aria=${setupToggle.aria}`)

  // Mock runner renders a subjective textarea instead of options.
  const mockSubjective = await evaluate(`(() => {
    const E = window.EE;
    const snap = (qid) => Object.assign(EasyExamData.snapshotOf(E.qById(qid)), { chosen: [], flagged: false, spent: 0 });
    E.state.sessions.mock = {
      id: 'mock-ui-subj', kind: 'mock', title: '含主观题模考', preset: 'custom', paperKind: 'custom', mode: 'mock',
      countsForTrend: false, representative: false, record: false,
      startedAt: Date.now() - 30000, deadline: Date.now() + 300000, durationSec: 300,
      items: [snap('q1'), snap('q144')], index: 1, itemStartedAt: Date.now(),
      bankIds: ['b-gaochu'], scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q1', 'q144'] },
      pass: 70, target: 80, finished: false
    };
    E.ui.runnerSessionId = 'mock-ui-subj';
    E.renderRunner();
    const area = document.getElementById('mockSubjective');
    const opts = document.querySelectorAll('#runner .option').length;
    const text = document.getElementById('runner').innerText;
    return { ok: true, area: Boolean(area), opts, ungradedNote: text.indexOf('未判分') !== -1 || text.indexOf('已答未判') !== -1 };
  })()`)
  check('mock supports subjective questions as ungraded text', mockSubjective.ok && mockSubjective.area && mockSubjective.opts === 0, JSON.stringify(mockSubjective))
  await evaluate(`(() => { const E = window.EE; E.state.sessions.mock = null; E.ui.runnerSessionId = null; E.renderView(); return true; })()`)

  // MEMBER preview can export; the button is present and enabled.
  const memberExport = await evaluate(`(() => {
    const E = window.EE;
    E.state.previewRole = 'viewer';
    E.ui.bankId = 'b-gaochu';
    E.navigate('bank');
    const btn = document.querySelector('[data-act="export-bank"]');
    const warn = document.getElementById('view').innerText;
    const out = { present: Boolean(btn), enabled: Boolean(btn && !btn.disabled), saysExport: warn.indexOf('导出') !== -1 };
    E.state.previewRole = 'owner';
    return out;
  })()`)
  check('MEMBER preview exposes an enabled export action', memberExport.present && memberExport.enabled, JSON.stringify(memberExport))

  check('no runtime exceptions', errors.length === 0, errors.slice(0, 3).join(' | '))
  ws.close()
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} / ${results.length} UI checks passed`)
  process.exit(failed.length ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })
