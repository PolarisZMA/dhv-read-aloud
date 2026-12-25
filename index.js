import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import crypto from 'node:crypto'
import { spawn } from 'node:child_process'

const HOST = '127.0.0.1'
const PORT = Number(process.env.DHV_PLUGIN_PORT || 7793)
const DHV = 'http://127.0.0.1:7791'
const REPO = 'PolarisZMA/dhv'
const FALLBACK_TAG = 'v0.9.4'
const FALLBACK_ZIP = `DHV-${FALLBACK_TAG}-win-x64.zip`
const FALLBACK_SHA = '7B6EFA589A8D31EE0E296EEED6B3037906FB4FE148C5CB461C75690D277B35A2'
const INSTALL_DIR = process.env.DHV_INSTALL_DIR || path.join(process.env.LOCALAPPDATA || os.homedir(), 'DHV')
const TMP_ROOT = path.join(os.tmpdir(), 'dhv-plugin-install')

let state = { installing: false, phase: '', percent: 0, received: 0, total: 0, error: '' }
let installingPromise = null

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function isRunning() {
  try {
    const r = await fetch(DHV + '/health', { signal: AbortSignal.timeout(1200) })
    if (!r.ok) return false
    const j = await r.json()
    return !!j?.ok
  } catch {
    return false
  }
}

function electronExe() {
  return path.join(INSTALL_DIR, 'bin', 'electron', 'electron.exe')
}

function isInstalled() {
  try {
    return fs.existsSync(electronExe()) && fs.existsSync(path.join(INSTALL_DIR, 'app', 'main.cjs'))
  } catch {
    return false
  }
}

async function getStatus() {
  const [running, installed] = await Promise.all([isRunning(), Promise.resolve(isInstalled())])
  return {
    ok: true,
    running,
    installed,
    installing: state.installing,
    phase: state.phase,
    percent: state.percent,
    received: state.received,
    total: state.total,
    error: state.error,
    installDir: INSTALL_DIR,
    releaseUrl: `https://github.com/${REPO}/releases/latest`,
  }
}

async function launch() {
  if (await isRunning()) return { ok: true, already: true }
  if (!isInstalled()) return { ok: false, error: 'DHV 还没有安装' }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(electronExe(), [path.join(INSTALL_DIR, 'app')], {
    cwd: INSTALL_DIR,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env,
  })
  child.unref()
  for (let i = 0; i < 60; i++) {
    await sleep(700)
    if (await isRunning()) return { ok: true }
  }
  return { ok: false, error: 'DHV 启动超时（可能首次引导窗口在等你填配置）' }
}

function sha256File(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256')
    const s = fs.createReadStream(file)
    s.on('data', (d) => h.update(d))
    s.on('end', () => resolve(h.digest('hex')))
    s.on('error', reject)
  })
}

async function resolveRelease() {
  const localZip = process.env.DHV_PLUGIN_LOCAL_ZIP
  if (localZip && fs.existsSync(localZip)) {
    return { zipUrl: '', shaUrl: '', name: path.basename(localZip), localZip, tag: '', sha: FALLBACK_SHA }
  }
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { 'User-Agent': 'dhv-read-aloud', Accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(15000),
    })
    if (r.ok) {
      const j = await r.json()
      const assets = Array.isArray(j.assets) ? j.assets : []
      const zip = assets.find((a) => /\.zip$/i.test(a.name || '') && /^DHV-/i.test(a.name || ''))
      if (zip) {
        const sha = assets.find((a) => /\.zip\.sha256$/i.test(a.name || ''))
        return { zipUrl: zip.browser_download_url, shaUrl: sha?.browser_download_url || '', name: zip.name, tag: j.tag_name || '', sha: '' }
      }
    }
  } catch {}
  const base = `https://github.com/${REPO}/releases/download/${FALLBACK_TAG}/${FALLBACK_ZIP}`
  return { zipUrl: base, shaUrl: base + '.sha256', name: FALLBACK_ZIP, tag: FALLBACK_TAG, sha: FALLBACK_SHA }
}

async function fetchExpectedSha(rel) {
  if (rel.sha) return rel.sha
  if (!rel.shaUrl) return FALLBACK_SHA
  try {
    const r = await fetch(rel.shaUrl, { headers: { 'User-Agent': 'dhv-read-aloud' }, signal: AbortSignal.timeout(15000) })
    if (r.ok) {
      const m = String(await r.text()).match(/[a-f0-9]{64}/i)
      if (m) return m[0]
    }
  } catch {}
  return FALLBACK_SHA
}

async function download(url, dest) {
  const r = await fetch(url, { headers: { 'User-Agent': 'dhv-read-aloud' }, signal: AbortSignal.timeout(15 * 60 * 1000) })
  if (!r.ok) throw new Error('下载失败：HTTP ' + r.status)
  const total = Number(r.headers.get('content-length') || 0)
  state.total = total
  const ws = fs.createWriteStream(dest)
  let received = 0
  try {
    if (r.body && typeof r.body.getReader === 'function') {
      const reader = r.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        const buf = Buffer.from(value)
        received += buf.length
        state.received = received
        state.percent = total ? Math.min(100, Math.round((received / total) * 100)) : 0
        if (!ws.write(buf)) await new Promise((res) => ws.once('drain', res))
      }
    } else {
      const buf = Buffer.from(await r.arrayBuffer())
      received = buf.length
      state.received = received
      state.total = received
      await new Promise((res, rej) => ws.write(buf, (e) => (e ? rej(e) : res())))
    }
    await new Promise((res, rej) => ws.end((e) => (e ? rej(e) : res())))
  } catch (e) {
    try { ws.destroy() } catch {}
    throw e
  }
  return { received, total: state.total }
}

async function renameDir(src, dst) {
  let last = null
  for (let i = 0; i < 8; i++) {
    try {
      fs.renameSync(src, dst)
      return
    } catch (e) {
      last = e
      await sleep(400)
    }
  }
  await new Promise((resolve, reject) => {
    const cp = spawn('robocopy', [src, dst, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'], { windowsHide: true, stdio: 'ignore' })
    cp.on('error', reject)
    cp.on('close', (code) => (code <= 7 ? resolve() : reject(last || new Error('robocopy exit ' + code))))
  })
  try { fs.rmSync(src, { recursive: true, force: true }) } catch {}
}

function extractZip(zip, destDir) {
  return new Promise((resolve, reject) => {
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    const exe = fs.existsSync(tar) ? tar : 'tar'
    const cp = spawn(exe, ['-xf', zip, '-C', destDir], { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    cp.stderr.on('data', (d) => { if (err.length < 1000) err += String(d) })
    cp.on('error', reject)
    cp.on('close', (code) => (code === 0 ? resolve() : reject(new Error('解压失败：' + (err || 'exit ' + code)))))
  })
}

async function install() {
  if (installingPromise) return installingPromise
  installingPromise = (async () => {
    state = { installing: true, phase: '开始', percent: 0, received: 0, total: 0, error: '' }
    try {
      if (await isRunning()) {
        state = { ...state, installing: false, phase: 'done', percent: 100 }
        return
      }
      fs.rmSync(TMP_ROOT, { recursive: true, force: true })
      fs.mkdirSync(TMP_ROOT, { recursive: true })
      const rel = await resolveRelease()
      const zip = path.join(TMP_ROOT, rel.name)
      if (rel.localZip) {
        state.phase = 'copy'
        fs.copyFileSync(rel.localZip, zip)
        state.received = fs.statSync(zip).size
        state.total = state.received
        state.percent = 100
      } else {
        state.phase = 'downloading'
        try {
          await download(rel.zipUrl, zip)
        } catch (e) {
          const mirror = (process.env.DHV_DOWNLOAD_MIRROR || 'https://ghfast.top/') + rel.zipUrl
          try {
            fs.rmSync(zip, { force: true })
            state.percent = 0
            state.received = 0
            state.total = 0
            state.phase = 'downloading (mirror)'
            await download(mirror, zip)
          } catch (e2) {
            throw new Error('直连下载失败（' + String(e?.message || e) + '），镜像也失败（' + String(e2?.message || e2) + '）')
          }
        }
      }
      state.phase = 'verifying'
      const expected = await fetchExpectedSha(rel)
      const actual = await sha256File(zip)
      if (expected && actual.toLowerCase() !== String(expected).toLowerCase()) {
        throw new Error('SHA256 校验失败：期望 ' + expected.slice(0, 12) + '… 实际 ' + actual.slice(0, 12) + '…')
      }
      state.phase = 'extracting'
      const stageRoot = path.join(path.dirname(INSTALL_DIR), '.dhv-install-' + Date.now())
      try {
        fs.rmSync(stageRoot, { recursive: true, force: true })
        fs.mkdirSync(stageRoot, { recursive: true })
        await extractZip(zip, stageRoot)
        const inner = fs.existsSync(path.join(stageRoot, 'DHV')) ? path.join(stageRoot, 'DHV') : stageRoot
        if (!fs.existsSync(path.join(inner, 'bin', 'electron', 'electron.exe'))) throw new Error('包内找不到 bin/electron/electron.exe')
        state.phase = 'installing'
        fs.mkdirSync(path.dirname(INSTALL_DIR), { recursive: true })
        if (fs.existsSync(INSTALL_DIR)) {
          const old = INSTALL_DIR + '.old-' + Date.now()
          await renameDir(INSTALL_DIR, old)
          try {
            await renameDir(inner, INSTALL_DIR)
          } catch (e) {
            try { await renameDir(old, INSTALL_DIR) } catch {}
            throw e
          }
          try { fs.rmSync(old, { recursive: true, force: true }) } catch {}
        } else {
          await renameDir(inner, INSTALL_DIR)
        }
      } finally {
        try { fs.rmSync(stageRoot, { recursive: true, force: true }) } catch {}
      }
      state.phase = 'launching'
      const lr = await launch()
      if (!lr.ok) throw new Error(lr.error || '启动失败')
      state = { installing: false, phase: 'done', percent: 100, received: state.received, total: state.total, error: '' }
    } catch (e) {
      state = { installing: false, phase: 'error', percent: 0, received: state.received, total: state.total, error: String(e?.message || e) }
    } finally {
      installingPromise = null
      try { fs.rmSync(TMP_ROOT, { recursive: true, force: true }) } catch {}
    }
  })()
  return installingPromise
}

async function speak(text) {
  if (!String(text || '').trim()) return { status: 400, body: { ok: false, error: '没有可朗读的文字' } }
  if (!(await isRunning())) {
    if (!isInstalled()) return { status: 409, body: { ok: false, needInstall: true, error: 'DHV 还没有安装' } }
    const lr = await launch()
    if (!lr.ok) return { status: 502, body: { ok: false, error: lr.error || '启动 DHV 失败' } }
  }
  const r = await fetch(DHV + '/speak', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(90000),
  })
  const j = await r.json().catch(() => ({ ok: r.ok }))
  return { status: r.ok ? 200 : 502, body: j }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let body = ''
    let n = 0
    req.on('data', (c) => {
      n += c.length
      if (n > 1024 * 1024) {
        try { req.destroy() } catch {}
        reject(new Error('body too large'))
        return
      }
      body += c
    })
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}) } catch (e) { reject(e) }
    })
    req.on('error', reject)
  })
}

function createHandler() {
  return async (req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    }
    const send = (code, obj) => {
      try {
        res.writeHead(code, { ...cors, 'Content-Type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(obj))
      } catch {}
    }
    if (req.method === 'OPTIONS') {
      try { res.writeHead(204, cors); res.end() } catch {}
      return
    }
    const u = new URL(req.url || '/', 'http://127.0.0.1')
    try {
      if (req.method === 'GET' && u.pathname === '/health') return send(200, { ok: true, app: 'dhv-read-aloud', port: PORT })
      if (req.method === 'GET' && u.pathname === '/status') return send(200, await getStatus())
      if (req.method === 'POST' && u.pathname === '/install') {
        if (state.installing) return send(200, { ok: true, started: false, installing: true })
        install()
        return send(200, { ok: true, started: true })
      }
      if (req.method === 'POST' && u.pathname === '/launch') {
        const r = await launch()
        return send(r.ok ? 200 : 502, r)
      }
      if (req.method === 'POST' && u.pathname === '/speak') {
        let j = {}
        try { j = await readJson(req) } catch { return send(400, { ok: false, error: 'bad json' }) }
        const r = await speak(j.text)
        return send(r.status, r.body)
      }
      return send(404, { ok: false, error: 'not found' })
    } catch (e) {
      return send(500, { ok: false, error: String(e?.message || e) })
    }
  }
}

export function apply(ctx) {
  const server = http.createServer(createHandler())
  server.on('error', (e) => {
    try { console.error('[dhv-read-aloud] host api error: ' + String(e?.message || e)) } catch {}
  })
  server.listen(PORT, HOST, () => {
    try { console.log('[dhv-read-aloud] host api ready: http://' + HOST + ':' + PORT) } catch {}
  })
  const stop = () => {
    try { server.close() } catch {}
  }
  try {
    if (ctx && typeof ctx.effect === 'function') ctx.effect(() => stop)
    else if (ctx && typeof ctx.on === 'function') ctx.on('dispose', stop)
  } catch {}
  return stop
}
