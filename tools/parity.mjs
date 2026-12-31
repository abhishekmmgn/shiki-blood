#!/usr/bin/env node
// Byte parity of a highlighter CLI against reference/golden.
//   node tools/parity.mjs BIN [--lang a,b] [--theme t] [--format html|ansi]
// Runs `BIN FILE --lang L --theme T --format F` for every corpus file x theme x format, at most 6 at a time.
// Expected stdout is the golden file (library output) plus one "\n", which is what the original CLI's console.log prints.
// SHIKI_REF overrides the reference directory.
import fs from 'node:fs'
import path from 'node:path'
import { execFile } from 'node:child_process'

const REF = process.env.SHIKI_REF ?? path.join(import.meta.dirname, '../reference')
const [bin, ...rest] = process.argv.slice(2)
if (!bin) { console.error('usage: parity.mjs BIN [--lang a,b] [--theme t] [--format html|ansi]'); process.exit(2) }
const flag = (name) => { const i = rest.indexOf(name); return i < 0 ? null : rest[i + 1].split(',') }
const only = { lang: flag('--lang'), theme: flag('--theme'), format: flag('--format') }
const pickFrom = (all, key) => only[key] ? all.filter(x => only[key].includes(x)) : all

const langs = pickFrom(fs.readdirSync(path.join(REF, 'corpus'), { withFileTypes: true })
  .filter(e => e.isDirectory()).map(e => e.name).sort(), 'lang')
const jobs = []
for (const lang of langs)
  for (const file of fs.readdirSync(path.join(REF, 'corpus', lang)).sort())
    for (const theme of pickFrom(['vitesse-dark', 'github-light'], 'theme'))
      for (const format of pickFrom(['html', 'ansi'], 'format'))
        jobs.push({ lang, file, theme, format })
if (!jobs.length) { console.error('nothing to run'); process.exit(2) }

const run = (j) => new Promise((resolve) => {
  const args = [path.join(REF, 'corpus', j.lang, j.file), '--lang', j.lang, '--theme', j.theme, '--format', j.format]
  execFile(path.resolve(bin), args, { encoding: 'buffer', maxBuffer: 256e6, timeout: 120e3 }, (err, stdout, stderr) => {
    const want = Buffer.concat(
      [fs.readFileSync(path.join(REF, 'golden', j.theme, j.lang, `${j.file}.${j.format}`)), Buffer.from('\n')])
    const error = err &&
      `${err.killed ? 'timed out / killed' : `exit ${err.code ?? err.signal}`}: ${stderr.toString().trim().slice(0, 300)}`
    resolve({ ...j, error, ok: !error && stdout.equals(want), got: stdout, want })
  })
})

const results = []
let next = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  while (next < jobs.length) { const i = next++; results[i] = await run(jobs[i]) }
}))

const show = (buf, at) => JSON.stringify(buf.subarray(Math.max(0, at - 60), at + 60).toString('utf8'))
const failures = results.filter(r => !r.ok)
for (const r of failures.slice(0, 12)) {
  console.log(`\nFAIL ${r.lang}/${r.file} ${r.theme} ${r.format}`)
  if (r.error) console.log(`  ${r.error}`)
  let at = 0
  while (at < r.got.length && at < r.want.length && r.got[at] === r.want[at]) at++
  if (at < r.got.length || at < r.want.length) {
    console.log(`  first differing byte ${at} (got ${r.got.length} bytes, want ${r.want.length})`)
    console.log(`  want ${show(r.want, at)}\n  got  ${show(r.got, at)}`)
  }
}
if (failures.length > 12)
  console.log(
    `\n... and ${failures.length - 12} more failures: ${failures.slice(12).map(r => `${r.lang}/${r.file}:${r.theme}:${r.format}`).join(' ')}`
  )

console.log(`\n${'language'.padEnd(14)}${'pass'.padStart(6)}${'fail'.padStart(6)}  result`)
for (const lang of langs) {
  const of = results.filter(r => r.lang === lang), fail = of.filter(r => !r.ok).length
  console.log(
    `${lang.padEnd(14)}${String(of.length - fail).padStart(6)}${String(fail).padStart(6)}  ${fail ? 'FAIL' : 'PASS'}`
  )
}
console.log(
  `${'total'.padEnd(14)}${String(results.length - failures.length).padStart(6)}${String(failures.length).padStart(6)}  ${failures.length ? 'FAIL' : 'PASS'}`
)
process.exit(failures.length ? 1 : 0)
