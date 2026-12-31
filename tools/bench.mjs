#!/usr/bin/env node
// JS baselines: warm HTML throughput per language for both Shiki engines, peak RSS, one-off CLI time.
//   . reference/env.sh && node tools/bench.mjs [--quick]     writes reference/baseline.json
// Holds BENCH.lock while measuring (--quick: short runs, no lock, no file written). SHIKI_REF overrides the reference dir.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const REF = process.env.SHIKI_REF ?? '/Users/abhishekmmgn/Projects/.scratch/shiki-blood/reference'
const LANGS = ['typescript', 'tsx', 'javascript', 'json', 'html', 'css', 'python', 'rust', 'go', 'shellscript']
const ENGINES = ['oniguruma', 'javascript']
const THEME = 'vitesse-dark'
const quick = process.argv.includes('--quick')
const dist = p => import(path.join(REF, 'shiki/packages', p))
// edge-* files are parity cases, not workload
const benchFiles = lang => fs.readdirSync(path.join(REF, 'corpus', lang)).filter(f => !f.startsWith('edge-')).sort()
const sorted = a => [...a].sort((x, y) => x - y)
const median = a => { const s = sorted(a), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const stats = a => ({ median: +median(a).toFixed(3), min: +sorted(a)[0].toFixed(3), max: +sorted(a).at(-1).toFixed(3), spreadPct: +((sorted(a).at(-1) - sorted(a)[0]) / median(a) * 100).toFixed(1), runs: a.length })

async function child(lang, engineName) {
  const { createHighlighter } = await dist('shiki/dist/index.mjs')
  const engine = engineName === 'oniguruma'
    ? await (await dist('engine-oniguruma/dist/index.mjs')).createOnigurumaEngine(import(path.join(REF, 'shiki/packages/shiki/dist/wasm.mjs')))
    : (await dist('engine-javascript/dist/index.mjs')).createJavaScriptRegexEngine()
  const hl = await createHighlighter({ engine, langs: [lang], themes: [THEME] })
  const files = benchFiles(lang).map(f => ({ f, code: fs.readFileSync(path.join(REF, 'corpus', lang, f), 'utf8') }))
  const bytes = files.reduce((n, x) => n + Buffer.byteLength(x.code), 0)
  const html = code => hl.codeToHtml(code, { lang, theme: THEME, tokenizeTimeLimit: 0 })
  const pass = () => { let n = 0; for (const x of files) n += html(x.code).length; return n }
  const differs = files.filter(x => html(x.code) !== fs.readFileSync(path.join(REF, 'golden', THEME, lang, `${x.f}.html`), 'utf8')).map(x => x.f)
  // warm up
  let t = performance.now(), w = 0
  while (w < 2 || performance.now() - t < (quick ? 100 : 1500)) { pass(); w++; if (performance.now() - t > 4000) break }
  const speeds = [], total = performance.now()
  while (speeds.length < (quick ? 2 : 5) || (!quick && speeds.length < 9 && performance.now() - total < 3000)) {
    const s = performance.now(); let n = 0
    do { pass(); n++ } while (performance.now() - s < (quick ? 20 : 250))
    speeds.push(bytes * n / 1e6 / ((performance.now() - s) / 1000))
  }
  console.log(JSON.stringify({ bytes, files: files.map(x => x.f), warmupPasses: w, mbPerSec: stats(speeds), peakRssMB: +(process.resourceUsage().maxRSS / 1024).toFixed(1), htmlDiffersFromGolden: differs }))
}

function oneOff(lang, file) {
  const report = 'data:text/javascript,process.on("exit",()=>process.stderr.write("RSS "+process.resourceUsage().maxRSS))'
  const args = ['--import', report, path.join(REF, 'shiki/packages/cli/bin.mjs'), path.join(REF, 'corpus', lang, file), '--lang', lang, '--theme', THEME, '--format', 'html']
  const ms = [], rss = []
  for (let i = 0; i < (quick ? 1 : 5); i++) {
    const s = performance.now()
    const out = execFileSync('/bin/sh', ['-c', 'exec "$0" "$@" 2>&1 >/dev/null', process.execPath, ...args], { encoding: 'utf8' })
    ms.push(performance.now() - s)
    rss.push(Number(out.match(/RSS (\d+)/)[1]) / 1024)
  }
  return { file, bytes: fs.statSync(path.join(REF, 'corpus', lang, file)).size, ms: stats(ms), peakRssMB: +median(rss).toFixed(1) }
}

async function main() {
  const lock = path.join(REF, '..', 'BENCH.lock')
  let held = false
  const release = () => { if (held) { fs.unlinkSync(lock); held = false } }
  if (!quick) {
    const deadline = Date.now() + 15 * 60e3
    while (!held) {
      try { fs.writeFileSync(lock, `LEFT ticket-02 ${new Date().toISOString()}\n`, { flag: 'wx' }); held = true }
      catch (e) { if (e.code !== 'EEXIST' || Date.now() > deadline) throw e; await new Promise(r => setTimeout(r, 5000)) }
    }
    process.on('exit', release)
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => process.exit(1))
  }
  const started = Date.now(), loadBefore = os.loadavg()
  const throughput = {}, cli = {}
  for (const lang of LANGS) {
    throughput[lang] = {}
    for (const engine of ENGINES) {
      const r = JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), '--child', lang, engine, ...(quick ? ['--quick'] : [])], { encoding: 'utf8', maxBuffer: 1e8 }))
      throughput[lang][engine] = r
      console.log(lang.padEnd(12), engine.padEnd(11), String(r.mbPerSec.median).padStart(7), 'MB/s', `spread ${r.mbPerSec.spreadPct}%`, `rss ${r.peakRssMB}MB`, r.htmlDiffersFromGolden.length ? `HTML DIFFERS: ${r.htmlDiffersFromGolden}` : '')
    }
  }
  for (const lang of LANGS) {
    const real = benchFiles(lang).filter(f => !f.startsWith('synthetic-'))
    const size = f => fs.statSync(path.join(REF, 'corpus', lang, f)).size
    const largest = real.sort((a, b) => size(b) - size(a))[0]
    cli[lang] = [oneOff(lang, benchFiles(lang).find(f => f.startsWith('sample.'))), oneOff(lang, largest)]
    console.log(lang.padEnd(12), 'cli', cli[lang].map(c => `${c.file} ${c.ms.median}ms ${c.peakRssMB}MB`).join(' | '))
  }
  const loadAfter = os.loadavg()
  release()
  const seconds = Math.round((Date.now() - started) / 1000)
  console.log('seconds', seconds, 'load before', loadBefore, 'after', loadAfter)
  if (quick) return
  const provisional = loadBefore[0] > 3.5 || loadAfter[0] > 4.5
  fs.writeFileSync(path.join(REF, 'baseline.json'), JSON.stringify({
    date: new Date().toISOString(), provisional, loadBefore, loadAfter, seconds,
    machine: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version },
    method: 'codeToHtml, vitesse-dark, tokenizeTimeLimit 0; one process per language and engine; bytes = UTF-8 input; edge-* files excluded from throughput; cli = process wall time of the original CLI (keeps its 500 ms line limit)',
    throughput, cli,
  }, null, 1) + '\n')
  console.log('wrote baseline.json', provisional ? '(provisional)' : '')
}

const i = process.argv.indexOf('--child')
await (i < 0 ? main() : child(process.argv[i + 1], process.argv[i + 2]))
