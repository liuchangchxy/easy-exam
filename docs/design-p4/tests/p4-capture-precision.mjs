// P4 precision-study screenshots — only the states that changed semantics.
// Desktop 1440×900 and mobile 390×844, real Chrome, real state.
import fs from 'node:fs'
import path from 'node:path'

const BASE = process.argv[2] || 'http://127.0.0.1:8766/docs/design-p4/index.html'
const OUT = process.argv[3] || 'docs/design-p4/validation-shots'
const CDP = process.env.CDP_URL || 'http://127.0.0.1:9222'

async function connect() {
  const list = await (await fetch(`${CDP}/json/list`)).json()
  const page = list.find((t) => t.type === 'page')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  let id = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
  })
  await new Promise((r) => ws.addEventListener('open', r))
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params }))
  })
  return { ws, send }
}

async function main() {
  const { ws, send } = await connect()
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Network.enable')
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
    if (r?.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
    return r?.result?.result?.value
  }
  fs.mkdirSync(OUT, { recursive: true })

  const viewport = async (w, h) => {
    await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 600 })
  }
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    const file = path.join(OUT, name + '.png')
    fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'))
    console.log('  ' + file)
  }
  const boot = async () => {
    await send('Page.navigate', { url: BASE })
    for (let i = 0; i < 60; i++) {
      if ((await evaluate("document.readyState === 'complete' && !!window.EE && !!window.EE.state")) === true) break
      await new Promise((r) => setTimeout(r, 250))
    }
    await evaluate("window.EE.saveNow = function(){}; localStorage.removeItem('easyexam.next.v2'); localStorage.removeItem('easyexam.next.prototype.v1'); true")
    await send('Page.navigate', { url: BASE })
    for (let i = 0; i < 60; i++) {
      if ((await evaluate("document.readyState === 'complete' && !!window.EE && !!window.EE.state")) === true) break
      await new Promise((r) => setTimeout(r, 250))
    }
    await new Promise((r) => setTimeout(r, 300))
  }

  await viewport(1440, 900)
  await boot()

  // 1. Multi-bank goal editor
  await evaluate("window.EE.setGoal({ bankIds: ['b-gaochu', 'b-dianya'], enabled: true }); window.EE.openGoalEditor(); true")
  await new Promise((r) => setTimeout(r, 300))
  await shot('p4-goal-multi-bank-1440')
  await evaluate('window.EE.closeModal(); true')

  // 2. Setup with multi-bank scope
  await evaluate("window.EE.openSetup('weak'); true")
  await new Promise((r) => setTimeout(r, 250))
  await shot('p4-setup-multi-bank-1440')
  await evaluate('window.EE.closeModal(); true')

  // 3. Subjective question (desktop)
  await evaluate("window.EE.startSingle('q144'); true")
  await new Promise((r) => setTimeout(r, 300))
  await shot('p4-subjective-1440')

  // 4. Long material + image question (desktop)
  await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; E.renderRunner(); E.renderView(); }
    E.startSingle('q143');
    const d = document.querySelector('.q-material');
    if (d) d.open = true;
    return true;
  })()`)
  await new Promise((r) => setTimeout(r, 300))
  await shot('p4-material-image-1440')

  // 5. Mobile: subjective and material
  await viewport(390, 844)
  await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; }
    E.startSingle('q144');
    return true;
  })()`)
  await new Promise((r) => setTimeout(r, 350))
  await shot('p4-subjective-390')

  await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; E.renderRunner(); }
    E.startSingle('q143');
    const d = document.querySelector('.q-material');
    if (d) d.open = true;
    return true;
  })()`)
  await new Promise((r) => setTimeout(r, 350))
  await shot('p4-material-image-390')

  // 6. Import proofreading with per-question chapters (desktop)
  await viewport(1440, 900)
  await evaluate(`(() => {
    const E = window.EE;
    const s = E.currentSession();
    if (s) { E.state.sessions.practice = E.state.sessions.practice.filter(x => x.id !== s.id); E.ui.runnerSessionId = null; E.renderRunner(); }
    const bank = E.bankById('b-gaochu');
    const c1 = bank.chapters[0].name, c2 = bank.chapters[1].name;
    const text = [
      '进入施工现场前，作业人员首先应（　）。\\n章节: ' + c1 + '\\nA. 直接开始作业\\nB. 接受安全交底并检查防护\\n答案: B\\n解析: 先交底再作业。',
      '临边作业面缺少挡脚板时，正确的处置是（　）。\\n章节: ' + c2 + '\\nA. 继续作业\\nB. 停止作业并补齐防护\\n答案: B\\n解析: 防护缺失必须停止作业。',
      '未标注章节的题目应（　）。\\nA. 默认归入第一章\\nB. 要求人工指定\\n答案: B\\n解析: 章节必须明确。'
    ].join('\\n\\n');
    E.openImport({ text: text, bankId: 'b-gaochu' });
    E.ui.importState.parsed = E.parseImport(text, 'b-gaochu');
    E.markImportDuplicates(E.ui.importState.parsed);
    E.renderImportWorkspace();
    return true;
  })()`)
  await new Promise((r) => setTimeout(r, 350))
  await shot('p4-import-chapters-1440')

  // 7. Plan with a partial / make-up task (desktop)
  await evaluate(`(() => {
    const E = window.EE;
    E.navigate('home');
    E.state.goal.enabled = true;
    E.state.goal.bankIds = ['b-gaochu'];
    E.state.goal.date = __day(6);
    E.state.plan = { start: E.TODAY, budget: 45, paused: false, days: [] };
    E.ensurePlan();
    const t = E.allTasks().find(x => x.preset !== 'mock' && x.qids && x.qids.length >= 3);
    if (t) { t.status = 'partial'; t.completedQids = t.qids.slice(0, 2); t.progress = { count: 2, seconds: 130, sessions: ['seed-partial'] }; t.sessions = ['seed-partial']; }
    E.navigate('plan');
    return true;
    function __day(o){const d=new Date();d.setHours(12,0,0,0);d.setDate(d.getDate()+o);const p=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+p(d.getMonth()+1)+'-'+p(d.getDate());}
  })()`)
  await new Promise((r) => setTimeout(r, 350))
  await shot('p4-plan-partial-1440')

  // 8. Mock custom config with record toggle (desktop)
  await evaluate("window.EE.openMockConfig('custom'); true")
  await new Promise((r) => setTimeout(r, 300))
  await shot('p4-mock-custom-1440')
  await evaluate('window.EE.closeModal(); true')

  // 9. No-goal home (desktop)
  await evaluate("window.EE.state.goal.enabled = false; window.EE.navigate('home'); true")
  await new Promise((r) => setTimeout(r, 350))
  await shot('p4-home-no-goal-1440')

  await send('Emulation.clearDeviceMetricsOverride')
  ws.close()
  console.log('done')
}

main().catch((e) => { console.error(e); process.exit(1) })
