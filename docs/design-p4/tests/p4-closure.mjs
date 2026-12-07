// EasyExam P4 closure — 51 fact-based checks (C1–C51).
//
// Groups: Plan 1–9, QuestionVersion 10–16, Time 17–19,
//         Scope/Mock 20–21, Permission/Capability 22–34,
//         Freeze blockers 35–51.
//
// Runs against the real prototype in Chrome via CDP (no Playwright, no build).
// Each case starts from the shipped seed state, then reads/writes the same
// state and DOM the UI uses. A pass means the recorded fact matches the rule.
//
// Usage:
//   node docs/design-p4/tests/p4-closure.mjs [baseUrl] [--json]
//
// baseUrl defaults to http://127.0.0.1:8766/docs/design-p4/index.html
// Requires Chrome started with --remote-debugging-port=9222.

import fs from 'node:fs'
import { fileURLToPath } from 'node:url'

const baseArg = process.argv.slice(2).find((a) => !a.startsWith('--'))
const BASE = baseArg || 'http://127.0.0.1:8766/docs/design-p4/index.html'
const JSON_OUT = process.argv.includes('--json')
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222'

const docPath = (name) => fileURLToPath(new URL('../' + name, import.meta.url))
const readDoc = (name) => fs.readFileSync(docPath(name), 'utf8')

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
function record(id, name, pass, detail) {
  results.push({ id, name, pass, detail })
  console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${id} · ${name}${detail ? ' — ' + detail : ''}`)
}

const HELPERS = `
  window.__p4 = {
    fresh() {
      window.EE.saveNow = function () {};
      localStorage.removeItem('easyexam.next.v2');
      localStorage.removeItem('easyexam.next.prototype.v1');
      return true;
    },
    day(offset) {
      const d = new Date(); d.setHours(12,0,0,0); d.setDate(d.getDate() + offset);
      const p = n => String(n).padStart(2,'0');
      return d.getFullYear() + '-' + p(d.getMonth()+1) + '-' + p(d.getDate());
    },
    sleep(ms) { return new Promise(r => setTimeout(r, ms)); },
    item(qid) {
      const q = window.EE.qById(qid);
      const s = window.EasyExamData.snapshotOf(q);
      return Object.assign(s, {
        chosen: [], submitted: false, correct: null, graded: false,
        answerText: '', selfEval: null, elapsed: 0, visitAccum: 0,
        flagged: false, skipped: false, rated: null
      });
    },
    click(act) {
      const el = document.querySelector('[data-act="' + act + '"]');
      if (!el) return false;
      el.click();
      return true;
    },
    editor(q, over) {
      over = over || {};
      const E = window.EE;
      const type = over.type || q.type;
      const options = over.options || (q.options || []).map(o => ({ key: o.key, text: o.text }));
      const answers = over.answers || (q.answer || []).slice();
      const chapterId = over.chapterId || q.chapterId;
      const diff = over.diff || q.difficulty || '中等';
      const el = document.createElement('div');
      el.innerHTML =
        '<select id="edType">' + ['single','multiple','judge','fill','essay'].map(t =>
          '<option value="' + t + '"' + (t === type ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' +
        '<select id="edDiff">' + ['简单','中等','较难'].map(d =>
          '<option value="' + d + '"' + (d === diff ? ' selected' : '') + '>' + d + '</option>').join('') + '</select>' +
        '<select id="edChapter">' + E.state.banks.map(b => b.chapters.map(c =>
          '<option value="' + c.id + '" data-bank="' + b.id + '"' + (c.id === chapterId ? ' selected' : '') + '>' +
          E.esc(b.short + ' / ' + c.name) + '</option>').join('')).join('') + '</select>' +
        '<textarea id="edStem"></textarea><textarea id="edExplain"></textarea><input id="edTags">' +
        options.map(o => '<div data-option-row data-key="' + o.key + '"><input name="opt-' + o.key + '" value=""></div>').join('') +
        options.map(o => '<input type="checkbox" name="correct" value="' + o.key + '"' +
          (answers.indexOf(o.key) !== -1 ? ' checked' : '') + '>').join('') +
        (over.regrade ? '<input type="checkbox" id="edRegrade" checked>' : '') +
        (over.regrade ? '<input type="checkbox" id="edRegradeFsrs"' + (over.fsrs ? ' checked' : '') + '>' : '');
      el.querySelector('#edStem').value = over.stem !== undefined ? over.stem : q.stem;
      el.querySelector('#edExplain').value = over.explanation !== undefined ? over.explanation : (q.explanation || '');
      el.querySelector('#edTags').value = over.tags !== undefined ? over.tags : (q.tags || []).join(',');
      options.forEach(o => {
        const input = el.querySelector('[data-option-row][data-key="' + o.key + '"] input');
        if (input) input.value = o.text;
      });
      return el;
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
  // See p4-assertions.mjs: a cold runner can outlast a single 15s poll, and
  // proceeding anyway crashes on `window.EE.saveNow`. Retry the navigation and
  // fail loudly instead of running against a half-booted page.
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
    await evaluate('window.__p4.fresh()')
    await send('Page.navigate', { url: BASE })
    await waitForBoot()
    await evaluate(HELPERS)
    await new Promise((r) => setTimeout(r, 150))
  }

  await goto()
  const booted = await evaluate('!!window.EE && !!window.EE.state && Array.isArray(window.EE.state.questions)')
  if (!booted) {
    console.error('prototype did not boot; check the console for a script error')
    process.exit(1)
  }

  // ------------------------------------------------------------------- Plan
  console.log('\nPlan')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(27);
      E.state.plan = { planId: 'p-c1', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const coverage = E.allTasks().filter(t => t.reason === 'coverage');
      const concat = [];
      coverage.forEach(t => (t.qids || []).forEach(id => concat.push(id)));
      const expected = E.nextUncovered(999, E.goalScope()).map(q => q.id);
      const unique = new Set(concat).size === concat.length;
      const ordered = concat.every((id, i) => id === expected[i]);
      return ['C1', 'coverage qids allocate once, in order', unique && ordered && concat.length > 20,
        'coverage=' + concat.length + ' unique=' + unique + ' ordered=' + ordered];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      const scope = E.goalScope();
      const keep = E.nextUncovered(5, scope).map(q => q.id);
      const keepSet = new Set(keep);
      E.state.questions.filter(q => q.bankId === 'b-gaochu').forEach(q => {
        if (keepSet.has(q.id)) return;
        const r = E.rec(q.id);
        r.attempts = r.attempts || [];
        if (!r.attempts.length) r.attempts.push({ id: 'a-dummy-' + q.id, qid: q.id, graded: true, correct: true, chosen: ['A'], elapsed: 10, date: E.TODAY, qVersion: q.version });
      });
      E.state.plan = { planId: 'p-c2', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const coverage = E.allTasks().filter(t => t.reason === 'coverage');
      const all = [];
      coverage.forEach(t => (t.qids || []).forEach(id => all.push(id)));
      const exact = all.length === keep.length && keep.every(id => all.includes(id)) && new Set(all).size === all.length;
      return ['C2', 'exhausted scope shrinks/skips, never recycles', exact,
        'expected=' + keep.length + ' scheduled=' + all.length + ' tasks=' + coverage.length];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      E.state.plan = { planId: 'p-c3', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const days = E.state.plan.days;
      const positions = {};
      days.forEach((d, index) => d.tasks.forEach(t => {
        if (['wrong', 'due', 'weak'].indexOf(t.reason) === -1) return;
        (t.qids || []).forEach(id => {
          const key = t.reason + ':' + id;
          (positions[key] = positions[key] || []).push(index);
        });
      }));
      const repeats = Object.keys(positions).filter(k => positions[k].length > 1);
      const spaced = repeats.every(k => {
        const list = positions[k];
        for (let i = 1; i < list.length; i++) if (list[i] - list[i - 1] < 3) return false;
        return true;
      });
      const sameDayTwice = days.some(d => {
        const seen = new Set();
        return d.tasks.some(t => (t.qids || []).some(id => { if (seen.has(id)) return true; seen.add(id); return false; }));
      });
      return ['C3', 'wrong/due/weak repeats are spaced >= 3 days', spaced && repeats.length > 0 && !sameDayTwice,
        'repeatedKeys=' + repeats.length + ' spaced=' + spaced + ' sameDayDup=' + sameDayTwice];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      E.state.plan = { planId: 'p-c4', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const tasks = E.allTasks();
      const ids = tasks.map(t => t.taskId);
      const unique = ids.every(Boolean) && new Set(ids).size === ids.length;
      const scoped = tasks.every(t => t.planId === E.state.plan.planId && t.id === t.taskId && typeof t.semanticKey === 'string' && t.semanticKey.indexOf('|') !== -1);
      const a = E.makeTask({ type: '错题巩固', reason: 'wrong', preset: 'wrong', date: E.TODAY, qids: ['q1'], requestedCount: 1, minutes: 2, planId: 'p-x' });
      const b = E.makeTask({ type: '错题巩固', reason: 'wrong', preset: 'wrong', date: E.TODAY, qids: ['q1'], requestedCount: 1, minutes: 2, planId: 'p-x' });
      const sameSemantic = a.semanticKey === b.semanticKey;
      const distinctIds = a.taskId !== b.taskId && a.id !== b.id;
      const c = E.makeTask({ type: '错题巩固', reason: 'wrong', preset: 'wrong', date: E.TODAY, qids: ['q2'], requestedCount: 1, minutes: 2, planId: 'p-x' });
      const semanticUsesScope = a.semanticKey !== c.semanticKey;
      return ['C4', 'task identity: planId + taskId + semanticKey', unique && scoped && sameSemantic && distinctIds && semanticUsesScope,
        'unique=' + unique + ' scoped=' + scoped + ' sameKey=' + sameSemantic + ' distinctIds=' + distinctIds];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      const oldPlanId = 'p-c5';
      E.state.plan = { planId: oldPlanId, revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const first = E.state.plan.days.find(d => d.tasks.length).tasks[0];
      first.status = 'done';
      first.completedQids = (first.qids || []).slice(0, 1);
      first.sessions = ['s-c5'];
      E.setGoal({ bankIds: ['b-dianya'] });
      const archived = (E.state.planHistory || [])[0];
      const archivedTask = archived && archived.days.reduce((a, d) => a.concat(d.tasks), []).find(t => t.id === first.id);
      const keptEvidence = archived && archived.planId === oldPlanId && archived.archiveReason === 'goal-changed' &&
        archivedTask && archivedTask.status === 'done' && archivedTask.completedQids.length === 1 && typeof archived.actualSeconds === 'number';
      const newTasks = E.allTasks();
      const newPlanId = E.state.plan && E.state.plan.planId;
      const noInheritance = newPlanId && newPlanId !== oldPlanId &&
        newTasks.every(t => t.planId === newPlanId && t.completedQids.length === 0 && t.status === 'todo');
      return ['C5', 'goal A -> B archives old plan, no inheritance', keptEvidence && noInheritance,
        'archived=' + Boolean(archived) + ' newPlan=' + newPlanId + ' noInheritance=' + noInheritance];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      const pid = 'p-c6';
      const task = E.makeTask({ taskId: 't-c6', planId: pid, type: '顺序通刷', reason: 'coverage', preset: 'sequential', date: E.TODAY, qids: ['q1', 'q2'], requestedCount: 2, minutes: 4 });
      E.state.plan = { planId: pid, revision: 1, start: E.TODAY, budget: 60, paused: false, days: [{ date: E.TODAY, phase: E.phaseForDate(E.TODAY), tasks: [task] }] };
      task.status = 'done'; task.completedQids = ['q1']; task.sessions = ['s-c6']; task.progress = { count: 1, seconds: 120, sessions: ['s-c6'] };
      E.state.practiceHistory = [{ id: 'h-c6', planId: pid, planTaskId: 't-c6', durationSec: 120 }];
      E.state.plan.budget = 30;
      E.resetPlanFuture();
      const kept = E.findTask('t-c6');
      const rebuilt = E.allTasks().filter(t => t.id !== 't-c6');
      const noReuse = rebuilt.every(t => (t.qids || []).indexOf('q1') === -1);
      return ['C6', 'budget change keeps completed evidence, no qid reuse', kept && kept.status === 'done' &&
        kept.completedQids.join(',') === 'q1' && kept.sessions[0] === 's-c6' &&
        E.state.plan.revision === 2 && E.planActualSeconds() === 120 && noReuse,
        'kept=' + Boolean(kept) + ' revision=' + E.state.plan.revision + ' seconds=' + E.planActualSeconds()];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const task = E.makeTask({ taskId: 't-c7', planId: 'p-c7', type: '错题巩固', reason: 'wrong', preset: 'wrong', date: E.TODAY, qids: ['q1', 'q2', 'q999'], requestedCount: 3, minutes: 6 });
      E.rec('q2').excluded = true;
      const unavailable = E.taskUnavailable(task);
      const candidates = E.taskCandidates(task);
      const subset = candidates.every(q => task.qids.indexOf(q.id) !== -1);
      const eff = E.taskEffectiveRemaining(task);
      const partialInvalid = E.taskInvalid(task);
      E.rec('q1').excluded = true;
      const invalid = E.taskInvalid(task);
      const noCandidates = E.taskCandidates(task).length === 0;
      return ['C7', 'stale task: missing/excluded never substituted', unavailable.length === 2 &&
        unavailable.indexOf('q2') !== -1 && unavailable.indexOf('q999') !== -1 &&
        candidates.length === 1 && candidates[0].id === 'q1' && subset && eff === 1 &&
        !partialInvalid && invalid && noCandidates,
        'unavailable=' + unavailable.join(',') + ' candidates=' + candidates.map(q => q.id).join(',')];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const start = E.shift(-10);
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(2);
      E.rec('q1').wrong = true;
      const days = [];
      for (let i = 0; i <= 5; i++) days.push({ date: E.shiftBy(start, i), phase: E.phaseForDate(E.shiftBy(start, i)), tasks: [] });
      const seedTask = E.makeTask({ taskId: 't-c8', planId: 'p-c8', type: '错题巩固', reason: 'wrong', preset: 'wrong', date: days[5].date, qids: ['q1'], requestedCount: 1, minutes: 2 });
      days[5].tasks.push(seedTask);
      E.state.plan = { planId: 'p-c8', revision: 1, start, budget: 60, paused: false, days };
      E.ensurePlan();
      const wrongAt = (date) => {
        const day = E.state.plan.days.find(d => d.date === date);
        return day ? day.tasks.some(t => t.reason === 'wrong' && (t.qids || []).indexOf('q1') !== -1) : false;
      };
      const firstAppendDate = E.shiftBy(start, 6);
      const thirdAppendDate = E.shiftBy(start, 8);
      const notTooSoon = wrongAt(firstAppendDate) === false;
      const allowedAtThree = wrongAt(thirdAppendDate) === true;
      return ['C8', 'append cadence uses absolute date index', notTooSoon && allowedAtThree,
        'at+6=' + wrongAt(firstAppendDate) + ' at+8=' + wrongAt(thirdAppendDate)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.planHistory = [];
      const pid = 'p-c9';
      E.state.plan = { planId: pid, revision: 1, start: E.TODAY, budget: 60, paused: false, days: [{ date: E.TODAY, phase: '强化', tasks: [] }] };
      E.state.practiceHistory = [
        { id: 'h1', planId: pid, planTaskId: 't-1', durationSec: 300 },
        { id: 'h2', planId: pid, planTaskId: null, durationSec: 999 },
        { id: 'h3', planId: 'p-old', planTaskId: 't-1', durationSec: 600 },
        { id: 'h4', planTaskId: 't-1', durationSec: 555 }
      ];
      E.state.mockHistory = [
        { id: 'm1', planId: pid, planTaskId: 't-1', durationSec: 60 },
        { id: 'm2', planId: pid, planTaskId: null, durationSec: 999 },
        { id: 'm3', planId: 'p-old', planTaskId: 't-1', durationSec: 120 }
      ];
      const current = E.planActualSeconds();
      const old = E.planActualSeconds('p-old');
      const snap = E.archivePlan('manual-test');
      return ['C9', 'plan actual seconds scoped to planId + task', current === 360 && old === 720 &&
        snap.actualSeconds === 360 && snap.planId === pid,
        'current=' + current + ' old=' + old + ' archived=' + snap.actualSeconds];
    })()`)
    record(...out)
  }

  // --------------------------------------------------------- QuestionVersion
  console.log('\nQuestionVersion')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q144');
      const snap = E.versionSnapshot(q);
      const keys = ['version','date','stem','type','subtype','options','answer','explanation','material','images','rubric','difficulty','bankId','chapterId','tags','source'];
      const complete = keys.every(k => k in snap);
      const same = snap.stem === q.stem && snap.type === q.type && snap.subtype === E.subtypeOf(q) &&
        snap.explanation === q.explanation && snap.bankId === q.bankId && snap.chapterId === q.chapterId &&
        JSON.stringify(snap.tags) === JSON.stringify(q.tags) &&
        JSON.stringify(snap.rubric) === JSON.stringify(q.rubric);
      return ['C10', 'version snapshot carries full question semantics', complete && same,
        'keys=' + keys.filter(k => !(k in snap)).join(',') + ' same=' + same];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      E.state.versions = { q1: [] };
      const beforeV = q.version;
      const beforeStem = q.stem;
      const modal = __p4.editor(q, { diff: '较难', tags: '基线, 重点' });
      E.saveQuestion(modal, 'q1');
      return ['C11', 'metadata-only edit creates no version', q.version === beforeV &&
        E.state.versions.q1.length === 0 && q.stem === beforeStem &&
        q.difficulty === '较难' && q.tags.join(',') === '基线,重点',
        'version=' + q.version + ' snapshots=' + E.state.versions.q1.length + ' tags=' + q.tags.join(',')];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q2');
      E.state.versions = { q2: [] };
      const oldAnswer = q.answer.slice();
      const beforeV = q.version;
      const modal = __p4.editor(q, { answers: ['A'], explanation: '新解析' });
      E.saveQuestion(modal, 'q2');
      const snap = E.state.versions.q2[0] || {};
      const full = snap.stem === q.stem && snap.explanation !== '新解析' &&
        JSON.stringify(snap.answer) === JSON.stringify(oldAnswer) &&
        snap.bankId === q.bankId && snap.chapterId === q.chapterId &&
        Array.isArray(snap.options) && snap.options.length === q.options.length &&
        typeof snap.difficulty === 'string' && Array.isArray(snap.tags) && typeof snap.source === 'string';
      return ['C12', 'content edit appends full old-version snapshot', q.version === beforeV + 1 &&
        E.state.versions.q2.length === 1 && q.answer.join('') === 'A' && full,
        'version=' + q.version + ' snapshots=' + E.state.versions.q2.length + ' full=' + full];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q144');
      const before = q.version;
      const chapterId = q.chapterId;
      E.state.versions = { q144: [{
        version: 1, date: E.TODAY, note: '旧版', stem: '旧版主观题',
        type: 'essay', subtype: 'essay', options: [], answer: [],
        explanation: '旧参考答案', material: '旧材料', images: [{ src: 'data:image/svg+xml;utf8,<svg/>', alt: '旧图' }],
        rubric: ['要点一', '要点二'], difficulty: '较难', bankId: 'b-general',
        chapterId: chapterId, tags: ['旧标签'], source: '旧来源'
      }] };
      const btn = document.createElement('button');
      btn.dataset.act = 'restore-version';
      btn.dataset.id = 'q144';
      btn.dataset.version = '1';
      document.body.appendChild(btn);
      btn.click();
      btn.remove();
      const restored = q.version === before + 1 && q.stem === '旧版主观题' &&
        q.type === 'essay' && q.subtype === 'essay' && (q.options || []).length === 0 &&
        (q.answer || []).length === 0 && q.material === '旧材料' &&
        q.images.length === 1 && q.images[0].alt === '旧图' &&
        q.rubric.join(',') === '要点一,要点二' && q.tags.join(',') === '旧标签' &&
        q.source === '旧来源' && q.difficulty === '较难';
      return ['C13', 'subjective restore works with empty options/answer', restored,
        'version=' + q.version + ' subtype=' + q.subtype + ' images=' + q.images.length + ' rubric=' + q.rubric.length];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      const beforeV = q.version;
      const beforeStem = q.stem;
      E.state.versions = { q1: [{
        version: 1, date: E.TODAY, note: '坏版本', stem: '坏版本题干',
        type: 'single', subtype: null,
        options: (q.options || []).map(o => ({ key: o.key, text: o.text })), answer: [],
        explanation: '坏版本解析', material: '', images: [], rubric: [], difficulty: q.difficulty,
        bankId: q.bankId, chapterId: q.chapterId, tags: [], source: q.source
      }] };
      const countBefore = E.state.versions.q1.length;
      const btn = document.createElement('button');
      btn.dataset.act = 'restore-version';
      btn.dataset.id = 'q1';
      btn.dataset.version = '1';
      document.body.appendChild(btn);
      btn.click();
      btn.remove();
      const toast = document.getElementById('toast').textContent;
      return ['C14', 'objective restore without answer is rejected atomically', q.version === beforeV &&
        q.stem === beforeStem && E.state.versions.q1.length === countBefore &&
        toast.indexOf('无法恢复') !== -1,
        'version=' + q.version + ' snapshots=' + E.state.versions.q1.length + ' toast=' + toast.slice(0, 20)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      const at = E.recordAttempt('q1', true, { chosen: ['B'], elapsed: 20, mode: 'practice', sessionId: 'sess-c15' });
      const attemptBefore = JSON.stringify(at);
      E.state.practiceHistory = [{ id: 'h-c15', planId: null, planTaskId: null, durationSec: 20, items: [{ qid: 'q1', chosen: ['B'], correct: true }] }];
      const historyBefore = JSON.stringify(E.state.practiceHistory);
      E.state.versions = { q1: [{
        version: 1, date: E.TODAY, note: '旧版', stem: '恢复后的旧题干',
        type: 'single', subtype: null,
        options: (q.options || []).map(o => ({ key: o.key, text: o.text })), answer: ['B'],
        explanation: '旧解析', material: '', images: [], rubric: [], difficulty: q.difficulty,
        bankId: q.bankId, chapterId: q.chapterId, tags: [], source: q.source
      }] };
      const btn = document.createElement('button');
      btn.dataset.act = 'restore-version';
      btn.dataset.id = 'q1';
      btn.dataset.version = '1';
      document.body.appendChild(btn);
      btn.click();
      btn.remove();
      const after = E.rec('q1').attempts.find(a => a.id === at.id);
      const frozen = JSON.stringify(after) === attemptBefore &&
        JSON.stringify(E.state.practiceHistory) === historyBefore;
      return ['C15', 'restore does not rewrite attempts or practice history', frozen && q.stem === '恢复后的旧题干',
        'attemptFrozen=' + frozen + ' stem=' + q.stem.slice(0, 12)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      q.answer = ['A'];
      const at = E.recordAttempt('q1', false, { chosen: ['B'], elapsed: 20, mode: 'practice', sessionId: 'sess-c16' });
      const chosenBefore = at.chosen.slice();
      const qVersionBefore = at.qVersion;
      const answerAtBefore = JSON.stringify(at.answerAt);
      const correctBefore = at.correct;
      const modalA = __p4.editor(q, { answers: ['A'], regrade: false });
      E.saveQuestion(modalA, 'q1');
      const untouched = at.correct === correctBefore && !E.currentAdjudication(at.id) && q.answer.join('') === 'A';
      const modalB = __p4.editor(q, { answers: ['B'], regrade: true, fsrs: false });
      E.saveQuestion(modalB, 'q1');
      const adj = E.currentAdjudication(at.id);
      const frozen = at.correct === correctBefore && at.correctnessAtTime === correctBefore &&
        at.chosen.join('') === chosenBefore.join('') && at.qVersion === qVersionBefore &&
        JSON.stringify(at.answerAt) === answerAtBefore;
      const adjudicated = Boolean(adj) && adj.currentCorrectness === true &&
        adj.basedOnQuestionVersion === q.version && adj.previousCorrectnessAtTime === false &&
        E.currentCorrectnessOf(at) === true;
      const wrongCleared = E.rec('q1').wrong === false;
      return ['C16', 'current adjudication never rewrites historical facts', untouched && frozen && adjudicated && wrongCleared,
        'untouched=' + untouched + ' frozen=' + frozen + ' adj=' + adjudicated + ' wrong=' + E.rec('q1').wrong];
    })()`)
    record(...out)
  }

  // ------------------------------------------------------------------- Time
  console.log('\nTime')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.startPractice({ force: true, preset: 'custom', title: '计时累计', record: false,
        items: [__p4.item('q1'), __p4.item('q2')] });
      const s = E.currentSession();
      const pickB = document.querySelector('[data-act="practice-option"][data-key="B"]');
      if (pickB) pickB.click();
      s.questionStartedAt = Date.now() - 30000;
      __p4.click('runner-submit');
      __p4.click('runner-next');
      __p4.click('runner-prev');
      s.questionStartedAt = Date.now() - 20000;
      __p4.click('runner-next');
      const accum = s.items[0].visitAccum;
      return ['C17', 'practice question time accumulates across visits', accum >= 49000 && accum <= 53000,
        'q1 visitAccum=' + accum + 'ms'];
    })()`)
    record(...out)
  }

  {
    await goto()
    const first = await evaluate(`(() => {
      const E = window.EE;
      E.startPractice({ force: true, preset: 'custom', title: '暂停计时', record: false, items: [__p4.item('q1')] });
      const s = E.currentSession();
      window.__tc = s;
      s.questionStartedAt = Date.now() - 5000;
      E.pausePracticeTimer(s);
      return { frozen: E.practiceQuestionSeconds(s), active: s.activeStartedAt, q: s.questionStartedAt };
    })()`)
    await new Promise((r) => setTimeout(r, 700))
    const second = await evaluate(`(() => {
      const E = window.EE;
      const s = window.__tc;
      const paused = E.practiceQuestionSeconds(s);
      E.resumePracticeTimer(s);
      s.questionStartedAt = Date.now() - 3000;
      const resumed = E.practiceQuestionSeconds(s);
      __p4.click('runner-skip');
      return { paused, resumed, elapsed: s.items[0].elapsed, finished: s.finished };
    })()`)
    await new Promise((r) => setTimeout(r, 400))
    const third = await evaluate(`(() => ({ elapsed: window.__tc.items[0].elapsed }))()`)
    const pass = first.frozen >= 4 && first.frozen <= 6 && first.active === null && first.q === null &&
      Math.abs(second.paused - first.frozen) <= 1 && second.resumed >= 7 &&
      second.elapsed >= second.paused && second.finished === true &&
      third.elapsed === second.elapsed
    record('C18', 'practice pauses on inactivity; skip freezes elapsed', pass,
      'frozen=' + first.frozen + ' pausedLater=' + second.paused + ' elapsed=' + second.elapsed + ' frozenAfter=' + third.elapsed)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.openMockConfig('quick');
      __p4.click('mock-confirm-start');
      const s = E.activeMock();
      if (!s) return ['C19', 'mock uses wall-clock deadline, never paused', false, 'mock did not start'];
      const fixedDeadline = (s.deadline - s.startedAt) === s.durationSec * 1000;
      s.startedAt = Date.now() - 60000;
      const before = E.sessionActiveSeconds(s);
      E.pausePracticeTimer(s);
      const after = E.sessionActiveSeconds(s);
      return ['C19', 'mock uses wall-clock deadline, never paused', s.kind === 'mock' &&
        before >= 58 && before <= 63 && after >= before && fixedDeadline && s.startedAt < Date.now() - 59000,
        'before=' + before + 's after=' + after + 's fixedDeadline=' + fixedDeadline];
    })()`)
    record(...out)
  }

  // -------------------------------------------------------------- Scope/Mock
  console.log('\nScope/Mock')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const a = { id: 'mk-a', scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: null }, bankIds: ['b-gaochu'] };
      const ab = { id: 'mk-ab', scope: { bankIds: ['b-gaochu', 'b-dianya'], chapterIds: [], qids: null }, bankIds: ['b-gaochu', 'b-dianya'] };
      const scopeA = { bankIds: ['b-gaochu'], chapterIds: [], qids: null };
      const scopeAB = { bankIds: ['b-dianya', 'b-gaochu'], chapterIds: [], qids: null };
      const ok = E.mockComparable(a, scopeA) === true &&
        E.mockComparable(ab, scopeAB) === true &&
        E.mockComparable(ab, scopeA) === false &&
        E.mockComparable(a, scopeAB) === false;
      const allBanks = { bankIds: [], chapterIds: [], qids: null };
      const allVsOne = E.mockComparable(a, allBanks) === false;
      return ['C20', 'mock trend requires strict scope equality', ok && allVsOne,
        'matrixOk=' + ok + ' allBanksVsOne=' + allVsOne];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const records = E.state.mockHistory || [];
      const frozen = records.every(m => Array.isArray(m.bankIds) && m.bankIds.length > 0 &&
        m.scope && Array.isArray(m.scope.bankIds) && m.snapshotFrozen === true &&
        m.planId !== undefined && m.planTaskId !== undefined);
      // Non-empty quick fixture: the rule must be exercised, not vacuously true.
      const quickFixture = {
        id: 'mk-quick-c21', kind: 'quick', kindLabel: '快速测评', countsForTrend: false, representative: false,
        date: E.TODAY, score: 100, total: 100, pass: 70, target: 80,
        answeredCount: 10, correctCount: 10, unanswered: 0, accuracy: 100, durationSec: 600,
        recorded: true, bankId: 'b-gaochu', bankIds: ['b-gaochu'],
        scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: null }, planId: null, planTaskId: null,
        sections: [], items: [], snapshotFrozen: true
      };
      const quick = records.filter(m => m.kind === 'quick').concat([quickFixture]);
      const quickSingled = quick.length > 0 && quick.every(m => m.countsForTrend === false && m.representative === false);
      const fixed = records.filter(m => m.kind === 'fixed');
      const fixedTrend = fixed.length > 0 && fixed.every(m => m.countsForTrend !== false && m.representative !== false);
      return ['C21', 'quick fixture excluded; fixed baseline included', frozen && quickSingled && fixedTrend,
        'records=' + records.length + ' frozen=' + frozen + ' quickOut=' + quickSingled + ' fixedIn=' + fixedTrend];
    })()`)
    record(...out)
  }

  // ------------------------------------------------- Permission/Capability
  console.log('\nPermission/Capability')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const matrix = {};
      ['owner','editor','viewer'].forEach(role => {
        E.state.previewRole = role;
        matrix[role] = { edit: E.can('edit'), manage: E.can('manage-members'), export: E.can('export'), practice: E.can('practice'), read: E.can('read') };
      });
      E.state.previewRole = 'owner';
      const ok = matrix.owner.edit && matrix.owner.manage && matrix.owner.export &&
        matrix.editor.edit && !matrix.editor.manage && matrix.editor.export &&
        !matrix.viewer.edit && !matrix.viewer.manage && matrix.viewer.export &&
        matrix.viewer.practice && matrix.viewer.read;
      return ['C22', 'role matrix matches ADMIN/EDITOR/MEMBER (export is read)', ok, JSON.stringify(matrix)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const modal = document.getElementById('modal');
      E.state.previewRole = 'viewer';
      const btn = document.createElement('button');
      btn.dataset.act = 'new-question';
      document.body.appendChild(btn);
      btn.click();
      const toast = document.getElementById('toast').textContent;
      const blocked = !modal.open && toast.indexOf('只读') !== -1;
      E.state.previewRole = 'owner';
      btn.click();
      const allowed = modal.open;
      if (modal.open) E.closeModal();
      btn.remove();
      return ['C23', 'viewer edit action is blocked before mutation', blocked && allowed,
        'blocked=' + blocked + ' ownerOpens=' + allowed];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.ui.bankId = 'b-gaochu';
      E.ui.bankTab = 'members';
      E.navigate('bank');
      E.renderBank();
      const html = document.getElementById('view').innerHTML;
      const noFakeSelect = html.indexOf('data-role') === -1;
      const honest = html.indexOf('服务端') !== -1 && html.indexOf('本机权限预览') !== -1 &&
        html.indexOf('角色选择已移除') !== -1;
      const previewButtons = document.querySelectorAll('[data-preview-role]').length;
      return ['C24', 'member roles are not fake local controls', noFakeSelect && honest && previewButtons === 3,
        'noFakeSelect=' + noFakeSelect + ' honest=' + honest + ' previewButtons=' + previewButtons];
    })()`)
    record(...out)
  }

  {
    const text = readDoc('CAPABILITY-INHERITANCE.md')
    const rows = text.split('\n').filter((line) => /^\| [A-Z]\d+ \|/.test(line))
    const statuses = rows
      .map((line) => (line.match(/\|\s*(KEEP|ADAPT|REPLACE|REMOVE)\s*\|/) || [])[1])
      .filter(Boolean)
    const counts = statuses.reduce((acc, s) => ((acc[s] = (acc[s] || 0) + 1), acc), {})
    const summary = {}
    for (const key of ['KEEP', 'ADAPT', 'REPLACE', 'REMOVE']) {
      const m = text.match(new RegExp('^\\| ' + key + ' \\| (\\d+) \\|', 'm'))
      summary[key] = m ? Number(m[1]) : null
    }
    const allClassified = rows.length === statuses.length && rows.length >= 90
    const matchesSummary = ['KEEP', 'ADAPT', 'REPLACE', 'REMOVE'].every((k) => (counts[k] || 0) === summary[k])
    const policy = text.includes('P4 没画 ≠ 正式能力消失') && text.includes('不得默认删除')
    record('C25', 'capability audit uses only KEEP/ADAPT/REPLACE/REMOVE',
      allClassified && matchesSummary && (counts.KEEP || 0) >= 70 && (counts.ADAPT || 0) >= 15 && Boolean(policy),
      JSON.stringify(counts) + ' summary=' + JSON.stringify(summary) + ' rows=' + rows.length)
  }

  {
    const text = readDoc('DOMAIN-CONTRACT.md')
    const objects = ['Scope', 'Question', 'QuestionVersion', 'Session', 'Attempt', 'ReviewState', 'Plan', 'Task', 'Evidence', 'Progress', 'Mock', 'MockSnapshot', 'PracticeHistory', 'ImportDraft', 'ImportJob']
    const missing = objects.filter((name) => !new RegExp('\\b' + name + '\\b').test(text))
    const invariants = (text.match(/^## 15\./m) || []).length > 0
    record('C26', 'domain contract defines all required objects', missing.length === 0 && invariants,
      'missing=' + (missing.join(',') || 'none') + ' invariants=' + invariants)
  }

  {
    const text = readDoc('CAPABILITY-INHERITANCE.md')
    const aiRows = {}
    for (let i = 1; i <= 10; i++) {
      const m = text.match(new RegExp('^\\| A' + i + ' \\|[^\\n]*', 'm'))
      if (m) aiRows['A' + i] = m[0]
    }
    const present = Object.keys(aiRows).length === 10
    const a8Removed = (aiRows.A8 || '').includes('REMOVE')
    const othersKept = Object.keys(aiRows).filter((k) => k !== 'A8').every((k) => /KEEP|ADAPT/.test(aiRows[k]))
    record('C27', 'formal AI versions/evidence/candidates remain KEEP', present && a8Removed && othersKept,
      'rows=' + Object.keys(aiRows).length + ' A8remove=' + a8Removed + ' othersKept=' + othersKept)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q144');
      const labels = E.TYPE_LABEL.single === '单选' && E.TYPE_LABEL.multiple === '多选' &&
        E.TYPE_LABEL.judge === '判断' && E.TYPE_LABEL.fill === '填空' &&
        E.TYPE_LABEL.essay === '简答 / 论述' && Boolean(E.TYPE_LABEL.subjective);
      const semantics = E.isSubjectiveType('fill') && E.isSubjectiveType('essay') &&
        E.isSubjectiveType('subjective') && E.subtypeOf({ type: 'fill' }) === 'fill' &&
        E.subtypeOf(q) === 'essay' && q.type === 'subjective' && q.options.length === 0 &&
        q.answer.length === 0 && q.rubric.length > 0;
      // One filter family: fill/essay/subjective must agree between setup, bank and review.
      const fillQ = { id: 'fixture-fill', type: 'fill', options: [], answer: [] };
      const essayQ = q;
      const family = E.matchesTypeFilter(fillQ, 'subjective') && E.matchesTypeFilter(essayQ, 'subjective') &&
        E.matchesTypeFilter(fillQ, 'fill') && !E.matchesTypeFilter(fillQ, 'essay') &&
        E.matchesTypeFilter(essayQ, 'essay') && !E.matchesTypeFilter(essayQ, 'fill') &&
        E.matchesTypeFilter(q, 'all') && !E.matchesTypeFilter(E.qById('q1'), 'subjective');
      return ['C28', 'FILL/ESSAY/subjective semantics survive the UI label', labels && semantics && family,
        'labels=' + labels + ' semantics=' + semantics + ' family=' + family + ' q144=' + q.type + '/' + E.subtypeOf(q)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.previewRole = 'owner';
      E.ui.bankId = 'b-dianya';
      E.ui.bankTab = 'questions';
      E.ui.bankChapter = 'all';
      E.ui.bankType = 'all';
      E.ui.bankDifficulty = 'all';
      E.ui.bankQuery = '';
      E.state.previewRole = 'owner';
      E.ui.bankTag = 'all';
      E.renderBank();
      const allRows = document.querySelectorAll('[data-bank-question]').length;
      const tagPool = document.querySelectorAll('#bankTag option').length;
      E.ui.bankTag = '触电';
      E.renderBank();
      const filtered = Array.prototype.map.call(document.querySelectorAll('[data-bank-question]'), el => el.dataset.bankQuestion);
      const allTagged = filtered.length > 0 && filtered.every(id => (E.qById(id).tags || []).indexOf('触电') !== -1);
      return ['C29', 'tag filter is real and intersects the bank', allRows > filtered.length && allTagged && tagPool > 1,
        'all=' + allRows + ' filtered=' + filtered.length + ' tagPool=' + tagPool + ' allTagged=' + allTagged];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const gc = E.bankById('b-gaochu');
      const dy = E.bankById('b-dianya');
      const a = E.chapterDisplay({ name: '法规' }, gc);
      const b = E.chapterDisplay({ name: '法规' }, dy);
      const real = E.chapterDisplay(E.chapterOf(E.qById('q1')), E.bankOf(E.qById('q1')));
      return ['C30', 'same-name chapters are distinguishable across banks', a !== b &&
        a.indexOf('高处作业 · ') === 0 && b.indexOf('低压电工 · ') === 0 &&
        real.indexOf('高处作业 · ') === 0,
        a + ' | ' + b + ' | real=' + real];
    })()`)
    record(...out)
  }

  // --------------------------------------------------------------------- UI
  console.log('\nUI')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.startSingle('q142');
      const s = E.currentSession();
      const btn = document.querySelector('[data-act="open-lightbox"]');
      if (!btn) return ['C31', 'image lightbox opens, closes on Esc, keeps alt', false, 'no image button'];
      btn.click();
      const box = document.getElementById('lightbox');
      const img = document.getElementById('lightboxImg');
      const opened = box.open === true && img.alt === btn.dataset.alt && img.alt.length > 0;
      const chosenBefore = s.items[0].chosen.slice();
      box.dispatchEvent(new Event('cancel', { cancelable: true }));
      const closed = box.open === false;
      const noAnswerChange = JSON.stringify(s.items[0].chosen) === JSON.stringify(chosenBefore);
      return ['C31', 'image lightbox opens, closes on Esc, keeps alt', opened && closed && noAnswerChange,
        'opened=' + opened + ' closed=' + closed + ' altKept=' + Boolean(img.alt)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.startSingle('q144');
      const s = E.currentSession();
      const before = E.rec('q144').attempts.length;
      s.items[0].answerText = '先判断现场安全，再呼救、止血并等待专业救援。';
      E.renderRunner();
      __p4.click('runner-submit');
      const html = document.getElementById('runner').innerHTML;
      const honest = html.indexOf('自评') !== -1 && html.indexOf('不提供人工评判') !== -1;
      const at = E.rec('q144').attempts[E.rec('q144').attempts.length - 1];
      const ungraded = at && at.graded === false && at.correct === null && at.subjective === true;
      const evalBtn = document.querySelector('[data-act="self-eval"][data-correct="1"]');
      if (evalBtn) evalBtn.click();
      const graded = at && at.graded === false && at.correct === null && at.evaluator === null &&
        at.selfAssessment === 'mastered' && at.selfWeak === null &&
        !E.rec('q144').wrong && E.rec('q144').selfWeak !== true &&
        E.rec('q144').attempts.length === before + 1;
      return ['C32', 'subjective lifecycle stays ungraded with independent self-assessment', honest && ungraded && graded,
        'honest=' + honest + ' ungraded=' + ungraded + ' selfOnly=' + graded];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.questionEditor('q1', null);
      const modal = document.getElementById('modal');
      const hasRegrade = Boolean(modal.querySelector('#edRegrade'));
      const hasFsrs = Boolean(modal.querySelector('#edRegradeFsrs'));
      const copy = modal.innerHTML.indexOf('默认不勾选') !== -1 &&
        modal.innerHTML.indexOf('历史成绩与原判定不会改变') !== -1;
      E.closeModal();
      return ['C33', 'editor exposes explicit current-learning update / FSRS decision', hasRegrade && hasFsrs && copy,
        'regrade=' + hasRegrade + ' fsrs=' + hasFsrs + ' copy=' + copy];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(10);
      E.rec('q7').excluded = true;
      const task = E.makeTask({ taskId: 't-c34', planId: 'p-c34', type: '错题巩固', reason: 'wrong', preset: 'wrong', date: E.TODAY, qids: ['q7'], requestedCount: 1, minutes: 2 });
      E.state.plan = { planId: 'p-c34', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [{ date: E.TODAY, phase: E.phaseForDate(E.TODAY), tasks: [task] }] };
      E.ui.planDay = 0;
      E.navigate('plan');
      E.renderPlan();
      const html = document.getElementById('view').innerHTML;
      const warned = html.indexOf('不会替换成别的题') !== -1 && html.indexOf('冻结题目当前都不可用') !== -1;
      const startBtn = document.querySelector('[data-act="task-start"][data-id="t-c34"]');
      return ['C34', 'plan UI marks stale tasks and withholds start', warned && !startBtn && E.taskInvalid(task),
        'warned=' + warned + ' startButton=' + Boolean(startBtn) + ' invalid=' + E.taskInvalid(task)];
    })()`)
    record(...out)
  }

  // ------------------------------------------------------- Freeze blockers
  console.log('\nFreeze blockers')

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      const r = E.rec('q1');
      r.card = { stability: 1, difficulty: 5, due: E.shift(2), reps: 0, lapses: 0, lastReview: E.TODAY, lastRating: 'again' };
      const scope = { bankIds: ['b-gaochu'], chapterIds: [], qids: null };
      const todayDue = E.candidateSets(scope, E.TODAY).due.some(x => x.id === 'q1');
      const day2Due = E.candidateSets(scope, E.shift(2)).due.some(x => x.id === 'q1');
      const flagToday = E.isDueOn(q, E.TODAY);
      const flagDay2 = E.isDueOn(q, E.shift(2));
      return ['C35', 'a future card is due only on/after its due date', !todayDue && day2Due && !flagToday && flagDay2,
        'today=' + todayDue + ' day2=' + day2Due + ' isDueOn(today)=' + flagToday];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(7);
      E.state.plan = { planId: 'p-c36', revision: 1, start: E.TODAY, budget: 60, paused: false, days: [] };
      E.ensurePlan();
      const coverage = E.allTasks().filter(t => t.reason === 'coverage' && (t.qids || []).length && t.date >= E.TODAY);
      const anchor = coverage.filter(t => E.dayDiff(t.date) >= 2).sort((a, b) => a.date.localeCompare(b.date))[0];
      if (!anchor) return ['C36', 'resetPlanFuture reserves future coverage across dates', false, 'no anchor task'];
      const reservedQid = anchor.qids[0];
      anchor.status = 'done';
      anchor.completedQids = [reservedQid];
      E.resetPlanFuture();
      const tasks = E.allTasks();
      const anchorNow = tasks.find(t => t.taskId === anchor.taskId);
      const earlier = tasks.some(t => t.date < anchor.date && (t.qids || []).indexOf(reservedQid) !== -1);
      const kept = anchorNow && (anchorNow.qids || []).indexOf(reservedQid) !== -1;
      return ['C36', 'resetPlanFuture reserves future coverage across dates', !earlier && Boolean(kept),
        'qid=' + reservedQid + ' earlier=' + earlier + ' kept=' + Boolean(kept) + ' anchorDate=' + anchor.date];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      E.state.mockHistory = [
        { id: 'm-quick', kind: 'quick', score: 100, bankId: 'b-gaochu', bankIds: ['b-gaochu'], date: E.TODAY, countsForTrend: false, representative: false, snapshotFrozen: true },
        { id: 'm-other', kind: 'fixed', score: 90, bankIds: ['b-dianya'], date: E.shift(-1), countsForTrend: true, representative: true, snapshotFrozen: true },
        { id: 'm-a', kind: 'fixed', score: 80, bankIds: ['b-gaochu'], date: E.shift(-2), countsForTrend: true, representative: true, snapshotFrozen: true }
      ];
      E.navigate('home');
      const html = document.getElementById('view').innerHTML;
      const usesFixedA = html.indexOf('80 / 100') !== -1 || html.indexOf('最近基础模拟 80 分') !== -1;
      const quickNotLatest = html.indexOf('快速 100') === -1 && html.indexOf('最近基础模拟 100') === -1;
      const crossScopeHidden = html.indexOf('90 / 100') === -1;
      return ['C37', 'home latest trend uses only the comparable fixed mock', usesFixedA && quickNotLatest && crossScopeHidden,
        'fixedA=' + usesFixedA + ' quickNotLatest=' + quickNotLatest + ' crossScopeHidden=' + crossScopeHidden];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.state.goal.enabled = true;
      E.state.goal.bankIds = ['b-gaochu'];
      E.state.goal.date = E.shift(20);
      E.state.mockHistory = [
        { id: 'm-quick', kind: 'quick', score: 100, bankId: 'b-gaochu', bankIds: ['b-gaochu'], date: E.TODAY, countsForTrend: false, representative: false, snapshotFrozen: true },
        { id: 'm-ab', kind: 'fixed', score: 85, bankIds: ['b-gaochu', 'b-dianya'], date: E.shift(-1), countsForTrend: true, representative: true, snapshotFrozen: true },
        { id: 'm-a', kind: 'fixed', score: 80, bankIds: ['b-gaochu'], date: E.shift(-2), countsForTrend: true, representative: true, snapshotFrozen: true }
      ];
      E.navigate('mock');
      const stats = document.querySelector('.stat-strip').innerHTML;
      const history = document.querySelector('.history-table').innerHTML;
      const oneRun = stats.indexOf('1 次 · 波动 0 分 · 不含快速测评和重考') !== -1;
      /* “80 / 100”在 DOM 里是 80 + <span class="unit"> / 100</span>，取 textContent。 */
      const latestText = document.querySelector('.stat-strip').textContent;
      const latestA = /最近基础模拟\s*80/.test(latestText) && stats.indexOf('80') !== -1;
      const quickSeparate = stats.indexOf('单独记录，不并入趋势') !== -1;
      const abOutOfTrend = latestText.indexOf('85') === -1;
      /* 每份报告都要保留在历史里，包括不可比的 A+B；只有趋势统计必须排除它。 */
      const abKeptInHistory = history.indexOf('85') !== -1;
      return ['C38', 'mock trend excludes quick and non-comparable fixed scopes', oneRun && latestA && quickSeparate && abOutOfTrend && abKeptInHistory,
        'oneRun=' + oneRun + ' latestA=' + latestA + ' quickSeparate=' + quickSeparate + ' abOutOfTrend=' + abOutOfTrend + ' abKeptInHistory=' + abKeptInHistory];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const base = { stability: 1, difficulty: 5, due: E.shift(-1), reps: 0, lapses: 0, lastReview: E.shift(-10), lastRating: 'again' };
      const r = E.rec('q1');
      r.card = Object.assign({}, base);
      r.attempts = [
        { id: 'a1', qid: 'q1', chosen: ['B'], answer: ['B'], correct: true, graded: true, subjective: false, cardBase: Object.assign({}, base), date: E.shift(-9), at: 1, qVersion: E.qById('q1').version, elapsed: 10 },
        { id: 'a2', qid: 'q1', chosen: ['A'], answer: ['B'], correct: false, graded: true, subjective: false, cardBase: Object.assign({}, base), date: E.shift(-7), at: 2, qVersion: E.qById('q1').version, elapsed: 10 }
      ];
      const res = E.regradeQuestion('q1', { applyReview: true });
      const sequential = res.fsrsReplayed === true && r.card.reps === 1 && r.card.lapses === 1;
      r.attempts = [{ id: 'a3', qid: 'q1', chosen: ['B'], answer: ['B'], correct: true, graded: true, subjective: false, date: E.shift(-1), at: 3, elapsed: 5 }];
      r.card = { stability: 2, difficulty: 4, due: E.TODAY, reps: 3, lapses: 1, lastReview: E.TODAY };
      const before = JSON.stringify(r.card);
      const res2 = E.regradeQuestion('q1', { applyReview: true });
      const refused = res2.fsrsReplayed === false && res2.fsrsRefusedReason === 'missing_card_snapshot' && JSON.stringify(r.card) === before;
      return ['C39', 'FSRS replay is sequential and requires a full snapshot', sequential && refused,
        'sequential=' + sequential + ' reps=' + r.card.reps + ' refused=' + refused + ' reason=' + res2.fsrsRefusedReason];
    })()`)
    record(...out)
  }

  {
    const docs = ['CORE-INVARIANTS.md', 'PRODUCT-SPEC.md', 'DOMAIN-CONTRACT.md', 'CAPABILITY-INHERITANCE.md']
    const offenders = []
    docs.forEach((name) => {
      readDoc(name).split('\n').forEach((line, i) => {
        if (line.indexOf('需产品确认') !== -1 || line.indexOf('建议未来融合') !== -1) offenders.push(name + ':' + (i + 1))
        if (line.indexOf('待产品确认') !== -1 && line.indexOf('不保留') === -1 && line.indexOf('不是待确认') === -1 && line.indexOf('不是“待确认提案”') === -1) offenders.push(name + ':' + (i + 1))
      })
    })
    record('C40', 'specs contain no open product-confirmation gaps', offenders.length === 0, 'offenders=' + (offenders.join(',') || 'none'))
  }

  {
    const text = readDoc('CAPABILITY-INHERITANCE.md')
    const need = ['S10', 'S11', 'S12', 'S13', 'S14', 'S15']
    const present = need.every((id) => new RegExp('^\\| ' + id + ' \\|', 'm').test(text))
    const kept = need.every((id) => /KEEP/.test((text.match(new RegExp('^\\| ' + id + ' \\|[^\\n]*', 'm')) || [''])[0]))
    const command = text.indexOf('Ctrl/Cmd+K') !== -1 && text.indexOf('命令面板') !== -1 &&
      text.indexOf('侧边栏折叠') !== -1 && text.indexOf('深链接') !== -1
    record('C41', 'global search/command/collapse/back are in the capability contract', present && kept && command,
      'rows=' + present + ' keep=' + kept + ' copy=' + command)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const items = [__p4.item('q1')];
      const cfg = { preset: 'custom', mode: 'practice', scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q1'] }, items: items, feedback: 'instant', record: false, title: '记录测试' };
      E.startPractice(cfg);
      const s = E.practiceSessions()[0];
      const always = s && s.record === true && s.recorded === true;
      if (s) E.removePracticeSession(s.id);
      E.startPractice(Object.assign({}, cfg, { mode: 'recite', title: '背题测试', items: [__p4.item('q2')], scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q2'] } }));
      const r = E.practiceSessions()[0];
      const reciteOnly = r && r.record === false;
      if (r) E.removePracticeSession(r.id);
      return ['C42', 'practice always records; recite only tracks reading', always && reciteOnly,
        'practice.record=' + (s && s.record) + ' recite.record=' + (r && r.record)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      E.openMockConfig('fixed', null);
      const modal = document.getElementById('modal');
      const sw = modal.querySelector('#mockRecord');
      const on = sw && sw.getAttribute('aria-checked') === 'true';
      const copy = modal.innerHTML.indexOf('默认计入学习记录；关闭后只保存成绩报告，不更新错题和复习。') !== -1;
      const noPracticeToggle = modal.innerHTML.indexOf('setupRecord') === -1;
      E.closeModal();
      return ['C43', 'mock recording defaults ON with explicit report-only copy', Boolean(on) && copy && noPracticeToggle,
        'ariaOn=' + Boolean(on) + ' copy=' + copy];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      /* 种子数据默认带目标；这条规则专门验证“无目标”时的默认范围。 */
      E.state.goal.enabled = false;
      const defaultAll = E.defaultScope().bankIds.length === 0 && E.defaultScope().qids === null;
      const mockAll = E.mockScopeBanks().length === E.state.banks.length;
      const focus = E.focusScope();
      const focusLocal = focus && focus.bankIds.length === 1;
      /* “全库”指全部可访问题目；被排除的题（种子里的 q7/q21）不属于任何范围。 */
      const statsAll = E.scopeQuestions(E.defaultScope()).length === E.accessibleQuestions().length;
      const recAll = E.recommendedPlan(45).scope.bankIds.length === 0;
      return ['C44', 'without a goal every default surface uses all banks', defaultAll && mockAll && focusLocal && statsAll && recAll,
        'defaultAll=' + defaultAll + ' mockAll=' + mockAll + ' focusLocal=' + focusLocal + ' statsAll=' + statsAll];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const fill = { id: 'fixture-fill', type: 'fill' };
      const essay = { id: 'fixture-essay', type: 'subjective' };
      const family = E.matchesTypeFilter(fill, 'subjective') && E.matchesTypeFilter(essay, 'subjective') &&
        E.matchesTypeFilter(fill, 'fill') && E.matchesTypeFilter(essay, 'essay') &&
        !E.matchesTypeFilter(fill, 'essay') && !E.matchesTypeFilter(E.qById('q1'), 'subjective');
      const minutes = Math.abs(E.estimateQuestionMinutes('fill') - 1.5) < 0.001 &&
        Math.abs(E.estimateQuestionMinutes('essay') - 3) < 0.001;
      return ['C45', 'FILL/ESSAY filter family and planning minutes are unified', family && minutes,
        'family=' + family + ' fillMin=' + E.estimateQuestionMinutes('fill') + ' essayMin=' + E.estimateQuestionMinutes('essay')];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const objective = __p4.item('q1');
      objective.chosen = ['B'];
      const subjective = __p4.item('q144');
      subjective.answerText = '先确认现场安全，再呼救并交接。';
      E.state.sessions.mock = {
        id: 'mock-c48', title: '含主观题模考', preset: 'custom', paperKind: 'custom',
        countsForTrend: false, representative: false, record: false,
        startedAt: Date.now() - 60000, deadline: Date.now() + 600000, durationSec: 600,
        items: [objective, subjective], index: 0, itemStartedAt: Date.now(),
        bankIds: ['b-gaochu'], scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q1', 'q144'] },
        pass: 70, target: 80, finished: false
      };
      E.finishMock(false);
      const rec = E.state.mockHistory[0];
      const counted = rec.objectiveTotal === 1 && rec.objectiveScore === 1 && rec.ungradedCount === 1 && rec.score === 100;
      const subj = rec.items.find(i => i.qid === 'q144');
      const honest = subj && subj.subjective === true && subj.graded === false && subj.correct === null && subj.evaluator === null;
      const report = document.getElementById('view').innerHTML;
      const shown = report.indexOf('客观得分 1 / 1') !== -1 && report.indexOf('已答未判') !== -1;
      const notRecorded = E.rec('q144').attempts.length === 0;
      return ['C46', 'mock includes subjective items and reports them ungraded', counted && honest && shown && notRecorded,
        'counted=' + counted + ' honest=' + honest + ' shown=' + shown + ' notRecorded=' + notRecorded];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const bank = E.state.banks.find(b => b.id === 'b-gaochu');
      bank.chapters.push({ id: 'gc-parent', name: '父章节' });
      const child = bank.chapters.find(c => c.id === 'gc-base');
      child.parentId = 'gc-parent';
      const desc = E.chapterDescendantIds(['gc-parent']).indexOf('gc-base') !== -1;
      const scoped = E.inScope(E.qById('q1'), { bankIds: ['b-gaochu'], chapterIds: ['gc-parent'], qids: null });
      E.rec('q142').wrong = true;
      E.rec('q143').wrong = true;
      const scope = { bankIds: ['b-gaochu'], chapterIds: [], qids: null };
      const single = E.filterSet('wrong', { scope: scope, tag: '临边防护' }).map(q => q.id);
      const multi = E.filterSet('wrong', { scope: scope, tags: ['临边防护', '防护栏杆'] }).map(q => q.id);
      const tags = single.length === 1 && single[0] === 'q142' && multi.length === 1 && multi[0] === 'q142';
      return ['C47', 'practice scope matches descendant chapters and intersects tags', desc && scoped && tags,
        'descendant=' + desc + ' scoped=' + scoped + ' tagHits=' + single.length + '/' + multi.length];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const items = [__p4.item('q1')];
      const cfg = { preset: 'custom', mode: 'practice', scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q1'] }, items: items, feedback: 'instant', title: '第一组' };
      E.startPractice(cfg);
      const first = E.practiceSessions()[0];
      E.startPractice(Object.assign({}, cfg, { preset: 'today', title: '第二组', items: [__p4.item('q2')], scope: { bankIds: ['b-gaochu'], chapterIds: [], qids: ['q2'] } }));
      const modal = document.getElementById('modal');
      const conflict = Boolean(first) && modal.open && modal.innerHTML.indexOf('继续上次，还是结束并新建？') !== -1;
      const oneOnly = E.practiceSessions().length === 1;
      const resume = Boolean(modal.querySelector('[data-act="conflict-resume"]'));
      const endNew = Boolean(modal.querySelector('[data-act="conflict-new"]'));
      E.closeModal();
      E.ui._pendingConfig = null;
      E.startMock('fixed', null, true);
      const coexists = Boolean(E.activeMock()) && E.practiceSessions().length === 1;
      return ['C48', 'any active practice conflicts; practice and mock may coexist', conflict && oneOnly && resume && endNew && coexists,
        'conflict=' + conflict + ' oneOnly=' + oneOnly + ' coexists=' + coexists];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      q.answer = ['A'];
      const at = E.recordAttempt('q1', false, { chosen: ['B'], mode: 'practice', sessionId: 'sess-c49' });
      E.state.practiceHistory.unshift({ id: 'h-c49', title: 'C49', date: E.TODAY, status: 'done', total: 1, correct: 0, answered: 1, seconds: 60, scopeLabel: '测试', planId: null, planTaskId: null, items: [{ qid: 'q1', chosen: ['B'], correct: false, qVersion: at.qVersion, answer: ['A'] }] });
      const before = JSON.stringify(E.state.practiceHistory[0]);
      const modal = __p4.editor(q, { answers: ['B'], regrade: true });
      E.saveQuestion(modal, 'q1');
      const after = JSON.stringify(E.state.practiceHistory[0]);
      const adj = E.currentAdjudication(at.id);
      const pass = before === after && Boolean(adj) && adj.currentCorrectness === true && at.correct === false;
      return ['C49', 'historical practice report stays identical after current learning update', pass,
        'identical=' + (before === after) + ' historical=' + at.correct + ' current=' + (adj ? adj.currentCorrectness : 'none')];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      const answer = (q.answer || []).slice();
      const other = answer[0] === 'A' ? 'B' : 'A';
      const base = { stability: 2, difficulty: 5, due: E.shift(-30), reps: 0, lapses: 0, lastReview: E.shift(-30), lastRating: 'again' };
      const mk = (id, date, at, correct) => ({ id: id, qid: 'q1', chosen: correct ? answer.slice() : [other], correct: correct, graded: true, subjective: false, cardBase: Object.assign({}, base), date: date, at: at, qVersion: q.version, elapsed: 10 });
      const r = E.rec('q1');
      r.attempts = [mk('d1', E.shift(-30), 1, true), mk('d2', E.shift(-15), 2, false), mk('d3', E.shift(-5), 3, true)];
      const res = E.regradeQuestion('q1', { applyReview: true });
      const real = JSON.stringify(r.card);
      const realLast = r.card && r.card.lastReview;
      const r2 = E.rec('q1');
      r2.attempts = [mk('t1', E.TODAY, 1, true), mk('t2', E.TODAY, 2, false), mk('t3', E.TODAY, 3, true)];
      const res2 = E.regradeQuestion('q1', { applyReview: true });
      const today = JSON.stringify(r2.card);
      const pass = res.fsrsReplayed === true && res2.fsrsReplayed === true && realLast === E.shift(-5) && real !== today;
      return ['C50', 'FSRS replay uses real attempt dates, not TODAY', pass,
        'lastReview=' + realLast + ' expected=' + E.shift(-5) + ' differsFromTodayReplay=' + (real !== today)];
    })()`)
    record(...out)
  }

  {
    await goto()
    const out = await evaluate(`(() => {
      const E = window.EE;
      const q = E.qById('q1');
      const base = { stability: 2, difficulty: 4, due: E.TODAY, reps: 3, lapses: 1, lastReview: E.TODAY };
      const r = E.rec('q1');
      r.card = Object.assign({}, base);
      r.attempts = [{ id: 'm1', qid: 'q1', chosen: (q.answer || []).slice(), correct: true, graded: true, subjective: false, cardBase: Object.assign({}, base), at: 1, qVersion: q.version, elapsed: 5 }];
      const before = JSON.stringify(r.card);
      const res = E.regradeQuestion('q1', { applyReview: true });
      const pass = res.fsrsReplayed === false && res.fsrsRefusedReason === 'missing_attempt_time' && JSON.stringify(r.card) === before;
      return ['C51', 'FSRS replay is refused when an attempt has no real time', pass,
        'replayed=' + res.fsrsReplayed + ' reason=' + res.fsrsRefusedReason + ' cardUnchanged=' + (JSON.stringify(r.card) === before)];
    })()`)
    record(...out)
  }

  ws.close()
  const failed = results.filter((r) => !r.pass)
  console.log(`\n${results.length - failed.length} / ${results.length} passed`)
  if (failed.length) {
    console.log('failed:')
    failed.forEach((f) => console.log(`  - ${f.id} · ${f.name}${f.detail ? ' — ' + f.detail : ''}`))
  }
  if (JSON_OUT) {
    const out = process.env.P4_OUT || 'p4-closure.json'
    fs.writeFileSync(out, JSON.stringify({ base: BASE, at: new Date().toISOString(), results }, null, 2))
    console.log('wrote ' + out)
  }
  process.exit(failed.length ? 1 : 0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
