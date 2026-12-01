/* Real-product acceptance walk-through used for the P3 delivery check.
   Run from frontend/: node tests/acceptance_p3_manual.mjs */
import { chromium } from 'playwright'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const BASE = process.env.EASYEXAM_BASE || 'http://127.0.0.1:8000'
const API = `${BASE}/api/v1`
const HERE = path.dirname(fileURLToPath(import.meta.url))
const OUT = process.env.EASYEXAM_SHOTS || path.resolve(HERE, '../../../screenshots/p3-acceptance')
fs.mkdirSync(OUT, { recursive: true })

const USER = 'p3accept'
const PASS = 'password-123456'

async function api(path, { method = 'GET', body, token } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = text }
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return data
}

const token = (await api('/auth/login', { method: 'POST', body: { username: USER, password: PASS } })).token
const banks = await api('/banks', { token })
const bank = banks.find(item => item.name === 'P3 验收题库') || banks[0]
const profiles = await api('/exams/profiles', { token })
const profile = profiles.find(item => item.name === 'P3 验收蓝图') || profiles[0]

const results = []
function check(name, ok, detail = '') {
  results.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
}

async function login(page) {
  await page.goto(BASE, { waitUntil: 'networkidle' })
  await page.fill('#login-username', USER)
  await page.fill('#login-password', PASS)
  await page.click('.auth-submit')
  await page.waitForSelector('.masthead-title', { timeout: 15000 })
}

async function overflowX(page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
}

const browser = await chromium.launch({ headless: true })
const desktop = await browser.newContext({ viewport: { width: 1440, height: 960 } })
const page = await desktop.newPage()
const consoleErrors = []
page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()) })
page.on('pageerror', err => consoleErrors.push(String(err)))

await login(page)
await page.waitForTimeout(800)
check('today desktop renders', await page.locator('.masthead-title').count() === 1)
check('today desktop has no horizontal overflow', (await overflowX(page)) <= 0, `${await overflowX(page)}px`)
await page.screenshot({ path: `${OUT}/01-today-desktop.png`, fullPage: true })

// Free practice scope panel: range, chapter, type, count and order all real.
await page.click('[data-testid="today-free-practice"]')
await page.waitForSelector('[data-testid="practice-setup"]', { timeout: 10000 })
await page.waitForFunction(() => {
  const node = document.querySelector('[data-testid="practice-setup-available"]')
  return node && /道可练题|questions match/.test(node.textContent)
}, { timeout: 15000 })
const chapterOptionCount = await page.locator('[data-testid="practice-setup-chapter"] option').count()
check('free practice panel lists chapter paths', chapterOptionCount > 1, `${chapterOptionCount} options`)
await page.selectOption('[data-testid="practice-setup-type"]', 'SINGLE')
await page.selectOption('[data-testid="practice-setup-count"]', '5')
const setupAvailable = await page.locator('[data-testid="practice-setup-available"]').innerText()
check('free practice panel counts the filtered pool', /\d+/.test(setupAvailable), setupAvailable)
await page.screenshot({ path: `${OUT}/11-practice-setup.png`, fullPage: true })
await page.click('[data-testid="practice-setup-start"]')
// An earlier acceptance run may still hold an unfinished practice session, so
// the single-start rule opens the continue/end-and-start panel instead.
const blockedPanel = page.locator('[data-testid="start-study-panel"]')
await Promise.race([
  page.waitForURL(/#\/practice\//, { timeout: 15000 }).catch(() => null),
  blockedPanel.waitFor({ state: 'visible', timeout: 15000 }).catch(() => null),
])
if (await blockedPanel.isVisible()) {
  await page.click('[data-testid="start-study-end-and-start"]')
  await page.waitForURL(/#\/practice\//, { timeout: 15000 })
}
check('free practice starts the chosen session', /#\/practice\//.test(page.url()), page.url())
for (const session of await api('/practice/sessions/active', { token })) {
  if (!session.is_completed) await api(`/practice/sessions/${session.id}/abandon`, { method: 'POST', token })
}
await page.goto(BASE, { waitUntil: 'networkidle' })
await page.waitForTimeout(500)

// Learning budget persisted from settings.
await page.goto(`${BASE}/#/settings?section=learning`, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
const budgetInputs = await page.locator('.settings-section input[type="number"]').evaluateAll(inputs => inputs.map(input => input.value))
check('settings shows persisted learning budget', budgetInputs.includes('45') && budgetInputs.includes('7'), budgetInputs.join(','))
await page.screenshot({ path: `${OUT}/02-settings-learning.png`, fullPage: true })

// Review: tabs + diagnosis.
await page.goto(`${BASE}/#/review`, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
const reviewText = await page.locator('body').innerText()
check('review exposes weak tab', reviewText.includes('薄弱') || reviewText.includes('Weak'))
await page.goto(`${BASE}/#/review?tab=diagnosis`, { waitUntil: 'networkidle' })
await page.waitForTimeout(700)
check('review diagnosis renders daily panel', (await page.locator('.diagnosis-daily').count()) > 0)
check('review desktop has no horizontal overflow', (await overflowX(page)) <= 0, `${await overflowX(page)}px`)
await page.screenshot({ path: `${OUT}/03-review-diagnosis.png`, fullPage: true })

// Exam: manual submit, report totals and history.
const exam = await api('/exams/sessions', {
  method: 'POST',
  token,
  body: { bank_id: bank.id, profile_id: profile.id, total_questions: 4 },
})
await page.goto(`${BASE}/#/exam/${exam.id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.exam-stem', { timeout: 15000 })
await page.waitForTimeout(400)

async function answerCurrent(keys) {
  for (const key of keys) {
    const option = page.locator('.exam-option', { has: page.locator(`kbd:text-is("${key}")`) }).first()
    if (await option.count()) { await option.click({ force: true }) }
  }
}

// Walk the paper and answer the objective questions, leaving the essay typed.
const total = await page.locator('.sheet-count').innerText()
for (let i = 0; i < 4; i += 1) {
  const text = await page.locator('.exam-q-meta').innerText()
  if (text.includes('单选')) await answerCurrent(['A'])
  else if (text.includes('多选')) await answerCurrent(['A', 'H'])
  else if (text.includes('简答') || text.includes('主观')) await page.locator('.exam-text-answer textarea').fill('我的论述')
  if (i < 3) await page.locator('.exam-actionbar .btn-primary').click()
  await page.waitForTimeout(250)
}
await page.locator('.exam-submit').click()
await page.locator('[data-testid="exam-submit-confirm"] .btn-primary').click()
await page.waitForSelector('.exam-report', { timeout: 15000 })
const reportText = await page.locator('.exam-report').innerText()
check('exam report generated', reportText.includes('模考报告') || reportText.includes('报告'))
check('report separates paper total from objective full', reportText.includes('试卷总分') && reportText.includes('客观满分') && !reportText.includes('{score}') && !reportText.includes('{SCORE}'), reportText.slice(0, 200))
check('report shows subjective note', reportText.includes('主观题'))
await page.screenshot({ path: `${OUT}/04-exam-report.png`, fullPage: true })

await page.goto(`${BASE}/#/exams`, { waitUntil: 'networkidle' })
await page.waitForTimeout(700)
const centerText = await page.locator('body').innerText()
check('history shows paper total line', centerText.includes('试卷总分'))
await page.screenshot({ path: `${OUT}/05-exam-center.png`, fullPage: true })

// Deadline chain: answer online, go offline, answer one more, pass the deadline,
// come back online. The server copy is scored and the offline answer stays visible.
const timed = await api('/exams/sessions', {
  method: 'POST',
  token,
  body: { bank_id: bank.id, profile_id: profile.id, total_questions: 4, time_limit: 1 },
})
await page.goto(`${BASE}/#/exam/${timed.id}`, { waitUntil: 'networkidle' })
await page.waitForSelector('.exam-stem', { timeout: 15000 })
await page.waitForTimeout(500)
await answerCurrent(['A'])
await page.waitForTimeout(900)

const deadlineAnswered = []
for (let i = 1; i < 4; i += 1) {
  await page.locator('.exam-actionbar .btn-primary').click()
  await page.waitForTimeout(200)
  const text = await page.locator('.exam-q-meta').innerText()
  if (text.includes('单选') || text.includes('多选')) {
    await page.context().setOffline(true)
    const before = await page.locator('.exam-option input:checked').count()
    await answerCurrent(['B'])
    const after = await page.locator('.exam-option input:checked').count()
    await page.context().setOffline(false)
    if (after > before || before) { deadlineAnswered.push(i) }
    break
  }
}
await page.context().setOffline(true)
const offlineInputCount = await page.locator('.exam-option input:checked').count()
check('offline answer stays selected on the device', offlineInputCount >= 1)
await page.waitForTimeout(62000)
const pendingBanner = await page.locator('[data-testid="exam-offline-banner"]').count()
check('deadline hold keeps a pending submission offline', pendingBanner === 1, `banner=${pendingBanner}`)
await page.screenshot({ path: `${OUT}/06-exam-offline-deadline.png`, fullPage: true })

await page.context().setOffline(false)
await page.waitForSelector('.exam-report', { timeout: 30000 })
const lateReport = await page.locator('.exam-report').innerText()
check('reconnect after the deadline produces a report', lateReport.includes('报告'))
check('late report keeps the device answers visible', (await page.locator('[data-testid="exam-report-preserved"]').count()) === 1)
const preservedText = await page.locator('[data-testid="exam-report-preserved"]').innerText()
check('preserved panel names the question', /第\s*\d+\s*题/.test(preservedText), preservedText.replace(/\n/g, ' | '))
await page.screenshot({ path: `${OUT}/07-exam-late-report.png`, fullPage: true })

// Mobile pass.
const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
const mpage = await mobile.newPage()
mpage.on('pageerror', err => consoleErrors.push(String(err)))
await login(mpage)
await mpage.waitForTimeout(700)
check('today mobile has no horizontal overflow', (await overflowX(mpage)) <= 0, `${await overflowX(mpage)}px`)
await mpage.screenshot({ path: `${OUT}/08-today-mobile.png`, fullPage: true })
await mpage.goto(`${BASE}/#/exams`, { waitUntil: 'networkidle' })
await mpage.waitForTimeout(700)
check('exam center mobile has no horizontal overflow', (await overflowX(mpage)) <= 0, `${await overflowX(mpage)}px`)
await mpage.screenshot({ path: `${OUT}/09-exams-mobile.png`, fullPage: true })
await mpage.goto(`${BASE}/#/review?tab=diagnosis`, { waitUntil: 'networkidle' })
await mpage.waitForTimeout(700)
check('review mobile has no horizontal overflow', (await overflowX(mpage)) <= 0, `${await overflowX(mpage)}px`)
await mpage.screenshot({ path: `${OUT}/10-review-mobile.png`, fullPage: true })

const realErrors = consoleErrors.filter(text => !/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|Failed to load resource: net::ERR|status of 409 \(Conflict\)/i.test(text))
// Bank workspace and materials: chapter paths stay unambiguous across every
// picker, and a note attached to a question can show and open it.
await page.goto(`${BASE}/#/banks/${bank.id}`, { waitUntil: 'networkidle' })
await page.waitForTimeout(700)
const chapterCells = await page.locator('.bank-manage-table tbody tr .bank-manage-col-chapter').allInnerTexts()
check('workspace question rows show full chapter paths', chapterCells.every(text => text.includes(' / ')), chapterCells.join(' | '))
await page.screenshot({ path: `${OUT}/17-workspace-chapters.png`, fullPage: true })

const firstQuestion = (await api(`/banks/${bank.id}/questions`, { token }))[0]
await api('/assets', {
  method: 'POST',
  token,
  body: { asset_type: 'NOTE', content: '验收用关联笔记', question_id: firstQuestion.id },
})
await page.goto(`${BASE}/#/notes`, { waitUntil: 'networkidle' })
await page.waitForTimeout(600)
await page.locator('.library-row').first().click()
await page.waitForTimeout(600)
const linked = page.locator('[data-testid="notes-linked-question"]')
const linkedText = (await linked.innerText().catch(() => '')).split('\n').join(' | ')
check('note reader shows the linked question', (await linked.count()) === 1, linkedText)
check('note reader links to the question', (await linked.locator('a').count()) === 1)
await page.screenshot({ path: `${OUT}/22-notes-linked.png`, fullPage: true })

check('no uncaught browser errors', realErrors.length === 0, realErrors.slice(0, 3).join(' | '))

await browser.close()
const failed = results.filter(item => !item.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
if (failed.length) process.exitCode = 1
