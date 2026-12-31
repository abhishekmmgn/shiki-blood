#!/usr/bin/env node
// Byte parity on files outside the tuned corpus: published packages and toolchains found on this machine.
//   node tools/parity-wild.mjs BIN [--per-lang 40] [--seed 1] [--lang a,b] [--jobs 4]
//   node tools/parity-wild.mjs --list LANG COUNT SEED    prints the files it would pick
// Expected output comes live from Shiki's Oniguruma engine with the time limit off. One child process per language.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFile, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const REF = process.env.SHIKI_REF ?? path.join(import.meta.dirname, '../reference')
const HOME = os.homedir()
const args = process.argv.slice(2)
const opt = (name, fallback) => { const i = args.indexOf(name); return i < 0 ? fallback : args[i + 1] }
const EXT = {
  typescript: 'ts',
  tsx: 'tsx',
  javascript: 'js',
  json: 'json',
  html: 'html',
  css: 'css',
  python: 'py',
  rust: 'rs',
  go: 'go',
  shellscript: 'sh'
}
const ROOTS = [
  `${HOME}/.bun/install/cache`, `${HOME}/.cargo/registry/src`, '/opt/homebrew/Cellar', '/opt/homebrew/Library/Homebrew',
  `${REF}/shiki/node_modules/.pnpm`, `${REF}/downloads`
].filter(d => fs.existsSync(d))

function pick(lang, count, seed) {
  // `head` stops the search early; the sample is then drawn from what was found.
  const found = execFileSync('/bin/sh',
    ['-c', `find "$@" -type f -name '*.${EXT[lang]}' -size +1k -size -60k 2>/dev/null | head -n 20000`, 'sh', ...ROOTS],
    { encoding: 'utf8', maxBuffer: 1e9 }).split('\n').filter(Boolean).sort()
  let x = seed >>> 0 || 1
  const random = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 2 ** 32 }
  const out = [], names = new Set()
  for (let tries = 0; out.length < count && tries < count * 60 && found.length; tries++) {
    const f = found.splice(Math.floor(random() * found.length), 1)[0]
    const text = fs.readFileSync(f)
    // Very long lines are minified code, which takes Shiki minutes; one copy of each distinct file is enough.
    const key = `${path.basename(f)}:${text.length}`
    if (names.has(key) || text.toString('utf8').split('\n').some(l => l.length > 2000)) continue
    names.add(key)
    out.push(f)
  }
  return out
}

async function child(bin, lang, count, seed) {
  const { createHighlighter } = await import(path.join(REF, 'shiki/packages/shiki/dist/index.mjs'))
  const themes = ['vitesse-dark', 'github-light']
  const hl = await createHighlighter({ langs: [lang], themes })
  const files = pick(lang, count, seed), failures = []
  let bytes = 0
  for (const [i, f] of files.entries()) {
    const theme = themes[i % 2], code = fs.readFileSync(f, 'utf8')
    bytes += Buffer.byteLength(code)
    const want = `${hl.codeToHtml(code, { lang, theme, tokenizeTimeLimit: 0 })}\n`
    let got
    try {
      got = execFileSync(bin, [f, '--lang', lang, '--theme', theme, '--format', 'html'],
        { encoding: 'utf8', maxBuffer: 1e9, timeout: 60e3, stdio: ['ignore', 'pipe', 'pipe'] })
    }
    catch (e) {
      failures.push({ f, theme, why: `exit ${e.status ?? e.signal}: ${String(e.stderr).slice(0, 200)}` }); continue
    }
    if (got === want) continue
    const a = want.split('\n'), b = got.split('\n')
    const line = a.findIndex((l, n) => l !== b[n])
    failures.push({ f, theme, why: `line ${line + 1}`, want: a[line]?.slice(0, 600), got: b[line]?.slice(0, 600) })
  }
  console.log(JSON.stringify({ lang, files: files.length, bytes, failures }))
}

if (args[0] === '--list') { console.log(pick(args[1], Number(args[2]), Number(args[3])).join('\n')) }
else if (args[0] === '--child') { await child(args[1], args[2], Number(args[3]), Number(args[4])) }
else {
  const bin = path.resolve(args[0]), langs = opt('--lang', Object.keys(EXT).join(',')).split(',')
  const queue = [...langs]
  let bad = 0, total = 0
  await Promise.all(Array.from({ length: Number(opt('--jobs', 4)) }, async () => {
    while (queue.length) {
      const lang = queue.shift()
      const text = await new Promise((resolve, reject) => execFile(process.execPath,
        [fileURLToPath(import.meta.url), '--child', bin, lang, opt('--per-lang', '40'), opt('--seed', '1')],
        { encoding: 'utf8', maxBuffer: 1e9 },
        (e, out, err) => e ? reject(new Error(`${lang}: ${err.slice(0, 500)}`)) : resolve(out)))
      const r = JSON.parse(text)
      total += r.files; bad += r.failures.length
      console.log(
        r.lang.padEnd(12),
        `${r.files - r.failures.length}/${r.files} files identical`.padEnd(26),
        `${(r.bytes / 1e3).toFixed(0)} KB`
      )
      for (const x of r.failures.slice(0, 3))
        console.log(`   ${x.f} (${x.theme}) ${x.why}${x.want ? `\n     want ${x.want}\n     got  ${x.got}` : ''}`)
    }
  }))
  console.log(`total: ${total - bad}/${total} identical, seed ${opt('--seed', '1')}`)
  process.exit(bad ? 1 : 0)
}
