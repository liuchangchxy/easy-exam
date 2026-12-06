// P4 Product Contract Tests — one entry point for CI and local runs.
//
// Starts a static server for the repo root, launches the Playwright Chromium
// build with a DevTools endpoint, then runs the five P4 suites in order:
//
//   p4-contract.mjs    (static, no browser)
//   p4-assertions.mjs
//   p4-closure.mjs
//   p4-flows.mjs
//   p4-ui-smoke.mjs
//
// Usage:
//   node docs/design-p4/tests/p4-ci.mjs [--port 8766] [--cdp-port 9222]
//
// Exits non-zero if any suite fails. This runner does not decide whether the
// product is right; it only makes the same checks CI runs reproducible locally.

import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '../../..')
const argValue = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback
}
const PORT = Number(argValue('--port', '8766'))
const CDP_PORT = Number(argValue('--cdp-port', '9222'))
const BASE = `http://127.0.0.1:${PORT}/docs/design-p4/index.html`

function waitForPort(port, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const socket = net.connect({ port, host: '127.0.0.1' })
      socket.once('connect', () => { socket.destroy(); resolve() })
      socket.once('error', () => {
        socket.destroy()
        if (Date.now() > deadline) reject(new Error(`port ${port} did not open in ${timeoutMs}ms`))
        else setTimeout(attempt, 250)
      })
    }
    attempt()
  })
}

async function waitForJson(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url)
      if (res.ok) return await res.json()
    } catch {}
    await new Promise((r) => setTimeout(r, 250))
  }
  throw new Error(`no response from ${url}`)
}

/* /json/version 就绪时初始页目标可能还没创建，套件会因此报 no page target。 */
async function waitForPageTarget(timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)
      if (res.ok) {
        const list = await res.json()
        if (Array.isArray(list) && list.some((t) => t.type === 'page')) return
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error(`no page target on :${CDP_PORT}`)
}

function resolveChromium() {
  const frontendRequire = createRequire(path.join(repoRoot, 'frontend/package.json'))
  try {
    const { chromium } = frontendRequire('playwright-core')
    const exe = chromium.executablePath()
    if (exe && fs.existsSync(exe)) return exe
  } catch {}
  const candidates = [
    process.env.CHROME_PATH,
    process.env.P4_CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  ].filter(Boolean)
  const found = candidates.find((p) => fs.existsSync(p))
  if (!found) throw new Error('no Chromium found; run `npx --prefix frontend playwright install chromium`')
  return found
}

function run(command, args, env) {
  return new Promise((resolve) => {
    const child = spawn(command, args, { cwd: repoRoot, stdio: 'inherit', env })
    child.on('exit', (code) => resolve(code === null ? 1 : code))
    child.on('error', () => resolve(1))
  })
}

async function main() {
  const children = []
  const cleanup = () => {
    for (const child of children) {
      if (child && !child.killed) {
        try { child.kill('SIGTERM') } catch {}
      }
    }
  }
  process.on('exit', cleanup)
  process.on('SIGINT', () => { cleanup(); process.exit(130) })

  const python = process.platform === 'win32' ? 'python' : 'python3'
  const server = spawn(python, ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], {
    cwd: repoRoot,
    stdio: 'ignore'
  })
  children.push(server)
  await waitForPort(PORT)
  console.log(`static server ready on :${PORT}`)

  const chromePath = resolveChromium()
  /* 浏览器 profile 放在系统临时目录，避免污染仓库工作树（空白检查会扫描它）。 */
  const profile = path.join(os.tmpdir(), 'easyexam-p4-ci-profile')
  fs.mkdirSync(profile, { recursive: true })
  const chrome = spawn(chromePath, [
    '--headless=new',
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    'about:blank'
  ], { stdio: 'ignore' })
  children.push(chrome)
  await waitForJson(`http://127.0.0.1:${CDP_PORT}/json/version`)
  await waitForPageTarget()
  console.log(`chromium devtools ready on :${CDP_PORT} (${chromePath})`)

  const env = { ...process.env, CDP_URL: `http://127.0.0.1:${CDP_PORT}` }
  delete env.NODE_OPTIONS
  /* CI 会先单独跑静态合同套件；--skip-static 避免同一条检查重复执行。 */
  const skipStatic = process.argv.includes('--skip-static')
  const suites = [
    ...(skipStatic ? [] : [['p4-contract.mjs', []]]),
    ['p4-assertions.mjs', [BASE]],
    ['p4-closure.mjs', [BASE]],
    ['p4-flows.mjs', [BASE]],
    ['p4-ui-smoke.mjs', [BASE]]
  ]
  const failed = []
  for (const [file, args] of suites) {
    console.log(`\n=== ${file}`)
    const code = await run(process.execPath, [path.join(here, file), ...args], env)
    if (code !== 0) failed.push(file)
  }

  cleanup()
  if (failed.length) {
    console.error(`\nP4 contract tests failed: ${failed.join(', ')}`)
    process.exit(1)
  }
  console.log('\nP4 contract tests: all suites passed')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
