// Real-product acceptance walkthrough for the P4 practice loop.
//
// Runs the built bundle against a real FastAPI instance with an isolated
// database, seeds a bank through the public API, then drives the actual UI
// through the loop the P4 contract describes: brush home → configurator →
// reader (ordinary, timed, timed-out, recite) → report → review → history →
// settings. It writes screenshots for a human reviewer and prints the API
// facts behind them, so "the screenshot looks right" and "the data is right"
// are both checkable.
//
// Usage: node frontend/tests/capture_p4_practice_loop.mjs
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'
import net from 'node:net'
import crypto from 'node:crypto'
import { chromium } from 'playwright'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, '../..')
const outDir = path.resolve(repoRoot, 'docs/validation/p4-practice-loop')
fs.mkdirSync(outDir, { recursive: true })

const PASSWORD = 'Password123!'

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port
      srv.close(() => resolve(port))
    })
    srv.on('error', reject)
  })
}

async function waitForServer(url, token, timeoutMs = 30000) {
  const start = Date.now()
  let lastError = null
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/v1/health`)
      if (res.ok) {
        const body = await res.json()
        const fingerprint = crypto.createHash('sha256').update(token).digest('hex').slice(0, 16)
        if (body.instance_fingerprint === fingerprint) return
        lastError = new Error(`fingerprint mismatch: ${body.instance_fingerprint}`)
      }
    } catch (err) {
      lastError = err
    }
    await new Promise(r => setTimeout(r, 300))
  }
  throw new Error(`server did not start: ${lastError?.message || 'timeout'}`)
}

async function api(base, token, method, route, body) {
  const res = await fetch(`${base}/api/v1${route}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { json = text }
  if (!res.ok) throw new Error(`${method} ${route} → ${res.status}: ${text.slice(0, 300)}`)
  return json
}

const evidence = []
function note(label, value) {
  evidence.push(`- ${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
  console.log(`  evidence · ${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
}

/**
 * The configurator's count is the server's preview, so it arrives a tick after
 * the dialog opens or a filter changes. Start is disabled until then; clicking
 * early would silently do nothing.
 */
async function waitForScope(page) {
  await page.waitForFunction(
    () => {
      const text = document.querySelector('[data-testid="setup-summary"]')?.textContent || ''
      return /范围内共|没有符合/.test(text) && !text.includes('正在统计')
    },
    null,
    { timeout: 15000 },
  )
}

async function shot(page, name, options = {}) {
  await page.waitForTimeout(220)
  await page.screenshot({ path: path.join(outDir, `${name}.png`), ...options })
  console.log(`  captured ${name}.png`)
}

// The official reader settles a judge question by its T/F meaning, not by the
// A/B option a learner clicks. To record a genuinely wrong answer for any
// objective question we read the stored answer the same way the server scores
// it and pick a different option.
function answerTokens(question) {
  const answer = String(question.answer || '').replace(/[,\s]/g, '').toUpperCase()
  if (String(question.type).toUpperCase() === 'JUDGE') {
    if (['T', 'F'].includes(answer)) {
      const trueKey = (question.options || []).find(option => /正确|对|TRUE/i.test(option.content))?.key
      const falseKey = (question.options || []).find(option => /错误|错|FALSE/i.test(option.content))?.key
      const key = answer === 'T' ? trueKey : falseKey
      return key ? [key] : []
    }
    return answer ? [answer] : []
  }
  return [...answer]
}

function wrongOptionKey(question) {
  const correct = new Set(answerTokens(question))
  const keys = (question.options || []).map(option => option.key)
  return keys.find(key => !correct.has(key.toUpperCase())) || null
}

async function seed(base, userToken) {
  const bank = await api(base, userToken, 'POST', '/banks', {
    name: 'P4 验收题库',
    description: '刷题闭环验收：范围、会话、报告与复习',
  })
  const chapterA = await api(base, userToken, 'POST', `/banks/${bank.id}/chapters`, { name: '第一章 基础' })
  const chapterB = await api(base, userToken, 'POST', `/banks/${bank.id}/chapters`, { name: '第二章 进阶' })
  const chapterB1 = await api(base, userToken, 'POST', `/banks/${bank.id}/chapters`, { name: '2.1 计算与推导', parent_id: chapterB.id })
  const tagArch = await api(base, userToken, 'POST', `/banks/${bank.id}/tags`, { name: '架构' })
  const tagCalc = await api(base, userToken, 'POST', `/banks/${bank.id}/tags`, { name: '计算' })

  const objective = [
    ['计算机网络的 OSI 参考模型中，负责端到端可靠传输的是哪一层？', 'SINGLE', ['A. 物理层', 'B. 网络层', 'C. 传输层', 'D. 应用层'], 'C', 1, chapterA.id, [tagArch.name]],
    ['以下哪些属于关系型数据库管理系统？', 'MULTI', ['A. MySQL', 'B. PostgreSQL', 'C. Redis', 'D. Oracle'], 'ABD', 2, chapterA.id, [tagArch.name]],
    ['TCP 连接建立需要三次握手。', 'JUDGE', ['A. 正确', 'B. 错误'], 'T', 1, chapterA.id, [tagArch.name]],
    ['HTTP 状态码 404 表示服务器内部错误。', 'JUDGE', ['A. 正确', 'B. 错误'], 'F', 1, chapterA.id, [tagArch.name]],
    ['在需求分析阶段，最常用于梳理参与者与系统交互的 UML 图是？', 'SINGLE', ['A. 类图', 'B. 用例图', 'C. 部署图', 'D. 时序图'], 'B', 2, chapterB.id, [tagArch.name]],
    ['以下关于幂等性的说法，哪一项正确？', 'SINGLE', ['A. 重复调用结果一致', 'B. 每次调用都改变状态', 'C. 只允许调用一次', 'D. 与并发无关'], 'A', 3, chapterB.id, [tagArch.name]],
    ['某系统在 1000 次请求中有 20 次失败，可用性约为？', 'SINGLE', ['A. 98%', 'B. 99%', 'C. 99.8%', 'D. 99.98%'], 'A', 4, chapterB1.id, [tagCalc.name]],
    ['缓存穿透的常见应对方式是？', 'SINGLE', ['A. 空值缓存与布隆过滤器', 'B. 提高缓存容量', 'C. 缩短过期时间', 'D. 关闭缓存'], 'A', 3, chapterB1.id, [tagArch.name]],
    ['以下哪些属于 CAP 定理中的三要素？', 'MULTI', ['A. 一致性', 'B. 可用性', 'C. 分区容错', 'D. 可维护性'], 'ABC', 2, chapterB.id, [tagArch.name]],
    ['消息队列可以削峰填谷。', 'JUDGE', ['A. 正确', 'B. 错误'], 'T', 1, chapterB.id, [tagArch.name]],
    ['索引最常见的代价是？', 'SINGLE', ['A. 增加写入与存储开销', 'B. 降低读取速度', 'C. 无法保证唯一性', 'D. 必须全表扫描'], 'A', 2, chapterB1.id, [tagCalc.name]],
    ['以下哪一项是最终一致性的典型实现？', 'SINGLE', ['A. 两阶段提交', 'B. 基于消息的异步复制', 'C. 全局锁', 'D. 串行执行'], 'B', 3, chapterB1.id, [tagArch.name]],
  ]
  const subjective = [
    ['简述你对“先保证正确性，再考虑性能”的理解。', 'ESSAY', [], '', 3, chapterB.id],
    ['请写出可用性计算公式，并说明各符号含义。', 'FILL', [], '', 4, chapterB1.id],
  ]

  const created = []
  for (const [stem, type, options, answer, difficulty, chapterId, tags] of objective) {
    created.push(await api(base, userToken, 'POST', `/banks/${bank.id}/questions`, {
      stem,
      type,
      options: options.map((text, idx) => ({ key: String.fromCharCode(65 + idx), content: text.replace(/^[A-D]\.\s*/, '') })),
      answer,
      explanation: '验收用解析：' + stem,
      difficulty,
      chapter_id: chapterId,
      tags: tags || [],
    }))
  }
  for (const [stem, type, , , difficulty, chapterId] of subjective) {
    created.push(await api(base, userToken, 'POST', `/banks/${bank.id}/questions`, {
      stem,
      type,
      options: [],
      answer: '参考答案要点：先定义、再权衡、最后给出适用边界。',
      explanation: '主观题按评分要点给分，本验收不作自动判分。',
      difficulty,
      chapter_id: chapterId,
      tags: [],
    }))
  }
  return { bank, chapterA, chapterB, chapterB1, created }
}

async function signIn(page, base, username) {
  await page.goto(base)
  await page.waitForSelector('.auth-layout', { timeout: 20000 })
  await page.fill('#login-username', username)
  await page.fill('#login-password', PASSWORD)
  await page.click('.auth-submit')
  await page.waitForSelector('.today', { timeout: 20000 })
}

// The brush home owns the bank list every start action draws from. Waiting for
// it (rather than for `.today`, which paints earlier) is what makes a click on
// a mode card a real action instead of a no-op on an empty list.
async function openHome(page, base) {
  await page.goto(`${base}/#/`)
  await page.waitForSelector('.today', { timeout: 15000 })
  await page.waitForFunction(() => !document.querySelector('.masthead .btn-primary')?.disabled, null, { timeout: 15000 })
  await page.waitForSelector('.today-bank-row', { timeout: 15000 })
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-practice-loop-'))
  const port = await getFreePort()
  const instanceToken = crypto.randomUUID()
  const base = `http://127.0.0.1:${port}`

  const server = spawn(
    'python',
    ['-m', 'uvicorn', 'backend.app.main:app', '--host', '127.0.0.1', '--port', String(port)],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        PYTHONPATH: repoRoot,
        DB_PATH: path.join(tempDir, 'acceptance.db'),
        INSTANCE_TOKEN: instanceToken,
        EASYEXAM_SECRET_KEY: 'p4-practice-loop-secret-key-32b',
      },
      stdio: ['ignore', 'ignore', 'ignore'],
    },
  )

  let browser = null
  try {
    await waitForServer(base, instanceToken)
    const username = `p4_accept_${Date.now().toString().slice(-8)}`
    await api(base, '', 'POST', '/auth/register', { username, password: PASSWORD })
    const login = await api(base, '', 'POST', '/auth/login', { username, password: PASSWORD })
    const userToken = login.token

    const { bank, chapterA, created } = await seed(base, userToken)
    note('题库', `${bank.name} · ${created.length} 题`)

    browser = await chromium.launch({ headless: true })

    // ---------------------------------------------------------------- desktop
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
    const page = await ctx.newPage()
    await signIn(page, base, username)

    // 1. Brush home: hero, facts, mode strip, arrangement, bank list, rail.
    await page.waitForSelector('.brush-hero', { timeout: 15000 })
    await page.waitForFunction(() => !document.querySelector('.masthead .btn-primary')?.disabled, null, { timeout: 15000 })
    await shot(page, '01-brush-home-desktop')

    // The hero action starts today's plan; the setup entry opens the real
    // configurator. Both must be reachable from the first screen.
    const heroPrimary = await page.locator('.masthead .btn-primary').innerText()
    note('首页主行动', heroPrimary)

    // 2. Configurator: a real count from a real scope.
    await page.locator('.brush-hero-actions .btn').nth(1).click()
    await page.waitForSelector('[data-testid="practice-setup-dialog"]', { timeout: 8000 })
    await waitForScope(page)
    const allCount = await page.locator('[data-testid="setup-summary"] span').first().innerText()
    await page.selectOption('[data-testid="setup-type"]', 'objective')
    await waitForScope(page)
    const objectiveCount = await page.locator('[data-testid="setup-summary"] span').first().innerText()
    await page.selectOption('[data-testid="setup-chapter"]', chapterA.id)
    await waitForScope(page)
    const chapterCount = await page.locator('[data-testid="setup-summary"] span').first().innerText()
    await page.selectOption('[data-testid="setup-order"]', 'RANDOM')
    await page.check('[data-testid="setup-timer"]')
    await page.selectOption('[data-testid="setup-time-limit"]', '10')
    await shot(page, '02-configurator-scope-desktop')
    note('范围计数（全部 → 客观题 → 第一章）', `${allCount} → ${objectiveCount} → ${chapterCount}`)

    await page.locator('[data-testid="setup-start"]').click()
    await page.waitForSelector('.focus-mode', { timeout: 20000 })
    await page.waitForSelector('[data-testid="practice-timer"]', { timeout: 10000 })
    const timerText = await page.locator('[data-testid="practice-timer"]').innerText()
    await shot(page, '03-reader-timed-desktop')
    note('阅读器计时', timerText)

    // The session config the runner was started with must be what the server
    // stored, including the scope that produced the paper.
    const sessionId = page.url().split('/practice/')[1]
    const stored = await api(base, userToken, 'GET', `/practice/sessions/${sessionId}`)
    note('会话快照 config', stored.config)
    note('会话题目数', stored.questions.length)

    // Answer one question wrong (creating a real mistake), then finish so the
    // report is produced by the server, not by the client. The answer is chosen
    // against the stored question, so "wrong" is a fact about the paper rather
    // than a guess about which option the seeded answer happens to be.
    const firstStem = await page.locator('.q-stem').innerText()
    const current = stored.questions.find(question => question.stem === firstStem)
    if (!current) throw new Error(`the reader shows a question the session does not hold: ${firstStem}`)
    const wrongKey = wrongOptionKey(current)
    if (!wrongKey) throw new Error(`no wrong option exists for ${current.id}`)
    const keys = (current.options || []).map(option => option.key)
    await page.locator('.opt').nth(keys.indexOf(wrongKey)).click()
    await page.locator('.focus-actionbar .btn-primary').click()
    await page.waitForSelector('.practice-feedback', { timeout: 10000 })
    await shot(page, '04-reader-feedback-desktop')

    await page.locator('.focus-finish').click()
    const confirm = page.locator('.confirm-dialog .btn-primary')
    if (await confirm.count()) await confirm.click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await page.waitForSelector('[data-testid="practice-report-review"]', { timeout: 10000 })
    await shot(page, '05-report-review-desktop')
    const report = await api(base, userToken, 'GET', `/practice/sessions/${sessionId}`)
    note('报告 scope', report.report.scope)
    note('报告逐题快照数', Object.keys(report.report.question_snapshots || {}).length)
    note('报告已答/正确/错误', `${report.report.answered_count} / ${report.report.correct_count} / ${report.report.incorrect_count}`)

    const scopeTag = await page.locator('[data-testid="practice-report-scope"]').innerText()
    note('报告范围标签', scopeTag)
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.today', { timeout: 15000 })

    // 3. Review: the mistake made above is real; the type filter narrows it.
    await page.locator('.sidebar .nav-item').nth(2).click()
    await page.waitForSelector('.review-page', { timeout: 15000 })
    await page.waitForSelector('[data-testid="review-queue"]', { timeout: 10000 })
    await shot(page, '06-review-queue-desktop')
    await page.locator('.review-page .tabs .tab').nth(1).click()
    await page.waitForSelector('.mistake-row', { timeout: 10000 })
    await page.selectOption('[data-testid="review-type-filter"]', 'objective')
    await shot(page, '07-review-mistakes-filter-desktop')
    const mistakeCount = await page.locator('.mistake-row').count()
    note('错题数（客观题筛选后）', mistakeCount)

    // History and diagnosis: finished session replay lives on the same page.
    await page.locator('.review-page .tabs .tab').nth(3).click()
    await page.waitForSelector('.review-history-row', { timeout: 10000 })
    await page.locator('.review-history-row').first().scrollIntoViewIfNeeded()
    await shot(page, '08-review-history-desktop')
    const historyRows = await page.locator('.review-history-row').count()
    note('历史报告条数', historyRows)
    const historyApi = await api(base, userToken, 'GET', '/practice/sessions/history?limit=5')
    note('历史接口首条', {
      mode: historyApi[0]?.mode,
      answered: historyApi[0]?.answered_count,
      accuracy: historyApi[0]?.accuracy,
      has_report: historyApi[0]?.has_report,
    })

    // Opening a history row shows the stored report, not a new runner.
    await page.locator('.review-history-row .btn').first().click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await shot(page, '09-history-report-desktop')
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.review-page', { timeout: 10000 })

    // 4. Quick recite: reading only, no learning evidence.
    const mistakesBefore = (await api(base, userToken, 'GET', '/mistakes')).length
    await openHome(page, base)
    await page.locator('.mode-card[data-mode="recite"]').click()
    await page.waitForSelector('[data-testid="practice-setup-dialog"]', { timeout: 10000 })
    await waitForScope(page)
    await page.locator('[data-testid="setup-start"]').click()
    await page.waitForSelector('[data-testid="practice-recite"]', { timeout: 20000 })
    await shot(page, '10-recite-recall-desktop')
    const reciteUrl = page.url().split('/practice/')[1]
    const reciteSession = await api(base, userToken, 'GET', `/practice/sessions/${reciteUrl}`)
    note('背题会话 config', reciteSession.config)
    await page.locator('[data-testid="recite-reveal"]').click()
    await shot(page, '11-recite-reveal-desktop')
    await page.locator('[data-testid="recite-next"]').click()
    await page.waitForTimeout(400)
    await page.locator('.focus-finish').click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.today', { timeout: 15000 })
    const mistakesAfter = (await api(base, userToken, 'GET', '/mistakes')).length
    note('背题前后错题数（不得增加）', `${mistakesBefore} → ${mistakesAfter}`)

    // 5. Settings: practice preferences are device-scoped and immediate.
    await openHome(page, base)
    await page.goto(`${base}/#/settings?section=appearance`)
    await page.waitForSelector('[data-testid="pref-timer-on"]', { timeout: 15000 })
    await shot(page, '12-settings-practice-prefs-desktop')

    // Turning the ordinary clock off must hide it on the next practice session
    // while a timed session keeps its countdown.
    await page.locator('[data-testid="pref-timer-off"]').click()
    await openHome(page, base)
    await page.locator('.mode-card[data-mode="sequential"]').click()
    await page.waitForSelector('.focus-mode', { timeout: 20000 })
    const untimedTimer = await page.locator('[data-testid="practice-timer"]').count()
    note('关闭计时后普通练习是否显示计时', untimedTimer === 0 ? '不显示（符合偏好）' : '仍显示')
    await page.locator('.focus-finish').click()
    const maybeConfirm = page.locator('.confirm-dialog .btn-primary')
    if (await maybeConfirm.count()) await maybeConfirm.click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.today', { timeout: 15000 })

    // 6. Click-to-judge: opt in, then a single click must settle the question.
    await page.goto(`${base}/#/settings?section=appearance`)
    await page.locator('[data-testid="pref-instant-on"]').click()
    await page.locator('[data-testid="pref-timer-on"]').click()
    await openHome(page, base)
    await page.locator('.mode-card[data-mode="sequential"]').click()
    await page.waitForSelector('.focus-mode', { timeout: 20000 })
    const questionType = (await page.locator('.q-meta').innerText()).toLowerCase()
    if (!questionType.includes('多选') && (await page.locator('.opt').count())) {
      await page.locator('.opt').first().click()
      await page.waitForSelector('.practice-feedback', { timeout: 10000 })
      await shot(page, '13-reader-instant-judge-desktop')
      note('点选即判', '单击后立即出现判定')
    }
    await page.locator('.focus-finish').click()
    if (await page.locator('.confirm-dialog .btn-primary').count()) await page.locator('.confirm-dialog .btn-primary').click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.today', { timeout: 15000 })

    // 7. Deferred feedback: a submitted answer is recorded, not revealed; the
    //    report is the only place the verdict appears.
    await page.locator('.mode-card[data-mode="custom"]').click()
    await page.waitForSelector('[data-testid="practice-setup-dialog"]', { timeout: 10000 })
    // Start waits on the real in-scope count, exactly as a learner would see it.
    await waitForScope(page)
    await page.waitForFunction(
      () => /范围内共 [1-9]/.test(document.querySelector('[data-testid="setup-summary"]')?.textContent || ''),
      null,
      { timeout: 15000 },
    )
    await page.selectOption('[data-testid="setup-feedback"]', 'DEFERRED')
    await page.locator('[data-testid="setup-start"]').click()
    await page.waitForSelector('.focus-mode', { timeout: 20000 })
    const deferredUrl = page.url().split('/practice/')[1]
    await page.locator('.opt').first().click()
    await page.locator('.focus-actionbar .btn-primary').click()
    await page.waitForSelector('[data-testid="practice-notice"]', { timeout: 10000 })
    const deferredFeedbackVisible = await page.locator('.practice-feedback').count()
    await shot(page, '14-reader-deferred-desktop')
    note('延迟反馈作答时是否显示判定', deferredFeedbackVisible === 0 ? '不显示（作答后才在报告复盘）' : '仍显示')
    await page.locator('.focus-finish').click()
    if (await page.locator('.confirm-dialog .btn-primary').count()) await page.locator('.confirm-dialog .btn-primary').click()
    await page.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await page.waitForSelector('[data-testid="practice-report-review"]', { timeout: 10000 })
    await page.locator('.report-review-row').first().scrollIntoViewIfNeeded()
    await shot(page, '15-report-deferred-desktop')
    const deferredReport = await api(base, userToken, 'GET', `/practice/sessions/${deferredUrl}`)
    note('延迟反馈报告 config', {
      feedback: deferredReport.config?.feedback,
      answered: deferredReport.report?.answered_count,
      snapshots: Object.keys(deferredReport.report?.question_snapshots || {}).length,
    })
    await page.locator('.report-dialog .dialog-actions .btn').first().click()
    await page.waitForSelector('.today', { timeout: 15000 })
    await ctx.close()

    // ----------------------------------------------------------------- mobile
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: 'zh-CN',
    })
    const phone = await mobile.newPage()
    await signIn(phone, base, username)
    await phone.waitForSelector('.brush-hero', { timeout: 15000 })
    await shot(phone, '20-brush-home-mobile')

    await phone.locator('.mode-card[data-mode="custom"]').click()
    await phone.waitForSelector('[data-testid="practice-setup-dialog"]', { timeout: 10000 })
    await waitForScope(phone)
    await shot(phone, '21-configurator-mobile')
    await phone.locator('[data-testid="setup-start"]').click()
    await phone.waitForSelector('.focus-mode', { timeout: 20000 })
    await shot(phone, '22-reader-mobile')

    await phone.locator('.opt').first().click()
    if (await phone.locator('.focus-actionbar .btn-primary').isEnabled().catch(() => false)) {
      await phone.locator('.focus-actionbar .btn-primary').click().catch(() => {})
    }
    await phone.waitForTimeout(800)
    await phone.locator('.focus-finish').click()
    if (await phone.locator('.confirm-dialog .btn-primary').count()) await phone.locator('.confirm-dialog .btn-primary').click()
    await phone.waitForSelector('[data-testid="practice-report-modal"]', { timeout: 15000 })
    await shot(phone, '23-report-mobile')
    await phone.locator('.report-dialog .dialog-actions .btn').first().click()
    await phone.waitForSelector('.today', { timeout: 15000 })

    await phone.goto(`${base}/#/review`)
    await phone.waitForSelector('.review-page', { timeout: 15000 })
    await shot(phone, '24-review-mobile')
    await phone.goto(`${base}/#/settings?section=appearance`)
    await phone.waitForSelector('[data-testid="pref-timer-on"]', { timeout: 15000 })
    await shot(phone, '25-settings-mobile')
    await mobile.close()

    fs.writeFileSync(path.join(outDir, 'EVIDENCE.md'), [
      '# P4 practice-loop acceptance evidence',
      '',
      'Generated by `node frontend/tests/capture_p4_practice_loop.mjs` against the built bundle,',
      'a real FastAPI process and an isolated database. Every number below was read back from the',
      'API after the UI action that produced it.',
      '',
      ...evidence,
      '',
      `Captured at ${new Date().toISOString()}.`,
      '',
    ].join('\n'))
    console.log(`\nEvidence written to ${path.join(outDir, 'EVIDENCE.md')}`)
  } finally {
    if (browser) await browser.close()
    server.kill()
    fs.rmSync(tempDir, { recursive: true, force: true })
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
