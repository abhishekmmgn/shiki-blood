#!/usr/bin/env node
// Warm HTML throughput of the Blood build on the files tools/bench.mjs uses, next to the saved JavaScript baseline.
//   blood build shiki_blood.warm.main -o warm-bin && node tools/bench-blood.mjs ./warm [--lang a,b] [--save FILE]
// Does not take BENCH.lock: the caller decides whether a run is quiet enough to publish.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const REF = process.env.SHIKI_REF ?? path.join(import.meta.dirname, '../reference')
const [bin, ...rest] = process.argv.slice(2)
const opt = (name) => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1] }
const langs = opt('--lang')?.split(',') ?? [
  'typescript', 'tsx', 'javascript', 'json', 'html', 'css', 'python', 'rust', 'go', 'shellscript'
]
const baseline = JSON.parse(fs.readFileSync(path.join(REF, 'baseline.json'), 'utf8')).throughput
const result = { date: new Date().toISOString(), loadBefore: os.loadavg(), throughput: {} }
const ratios = []
// Peak memory of the child, in bytes on macOS. `time -l` does not work in a sandbox.
const RSS = 'import resource,subprocess,sys; c=subprocess.run(sys.argv[1:]).returncode; print("RSS", resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss, file=sys.stderr); sys.exit(c)'

console.log('language       Blood MB/s   [min-max]          RSS MB   JS engine   Oniguruma   vs faster')
for (const lang of langs) {
  const dir = path.join(REF, 'corpus', lang)
  const files = fs.readdirSync(dir).filter(f => !f.startsWith('edge-')).sort()
  const run = spawnSync('python3', ['-c', RSS, path.resolve(bin), lang, ...files.map(f => path.join(dir, f))],
    { encoding: 'utf8' })
  if (run.status !== 0) {
    console.log(lang.padEnd(14), 'FAILED', run.stderr.slice(0, 300)); process.exitCode = 1; continue
  }

  const [input, html, ...ns] = run.stdout.trim().split(' ').map(Number)
  const speeds = ns.map(x => input * 1e3 / x).sort((a, b) => a - b)
  const rss = Number(run.stderr.match(/RSS (\d+)/)[1]) / 1048576
  const js = baseline[lang].javascript.mbPerSec.median, onig = baseline[lang].oniguruma.mbPerSec.median
  const mid = speeds[speeds.length >> 1], ratio = mid / Math.max(js, onig)

  if (baseline[lang].javascript.bytes !== input)
    console.log(`${lang}: input differs from the baseline (${input} vs ${baseline[lang].javascript.bytes} bytes)`)
  ratios.push(ratio)

  result.throughput[lang] = {
    bytes: input,
    htmlBytes: html,
    mbPerSec: { median: mid, min: speeds[0], max: speeds.at(-1) },
    peakRssMB: rss,
    javascript: js,
    oniguruma: onig,
    ratio
  }

  console.log(
    lang.padEnd(14),
    mid.toFixed(2).padStart(9),
    `  [${speeds[0].toFixed(2)}-${speeds.at(-1).toFixed(2)}]`.padEnd(20),
    rss.toFixed(1).padStart(6),
    js.toFixed(2).padStart(11),
    onig.toFixed(2).padStart(11),
    `${ratio.toFixed(2)}x`.padStart(11)
  )
}

result.loadAfter = os.loadavg()
result.geomeanRatio = Math.exp(ratios.reduce((s, r) => s + Math.log(r), 0) / ratios.length)
console.log(
  `geometric mean vs the faster Shiki engine: ${result.geomeanRatio.toFixed(2)}x   load ${result.loadBefore[0].toFixed(1)} -> ${result.loadAfter[0].toFixed(1)}`
)
if (opt('--save')) fs.writeFileSync(opt('--save'), `${JSON.stringify(result, null, 1)}\n`)
