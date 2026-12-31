// Writes cases.json from the reference Shiki build, for ../parity_tests.blood.
// Run: SHIKI_REF=... node gen.mjs
import { writeFileSync, readFileSync, existsSync } from 'node:fs'

const R = `${process.env.SHIKI_REF}/shiki`
const shiki = await import(`${R}/packages/shiki/dist/index.mjs`)
const { normalizeTheme } = await import(`${R}/packages/core/dist/index.mjs`)
const { codeToANSIFromHighlighter } = await import(`${R}/packages/cli/dist/core.mjs`)
const { hexApplyAlpha } = await import(`${R}/packages/cli/src/colors.ts`)
const { Ansis } = await import(`${R}/node_modules/.pnpm/ansis@4.6.0/node_modules/ansis/index.mjs`)
const { cac } = await import(`${R}/node_modules/.pnpm/cac@7.1.1/node_modules/cac/dist/index.js`)

const clone = x => JSON.parse(JSON.stringify(x))
const bundled = async n => clone((await import(`${R}/packages/themes/dist/${n}.mjs`)).default)

const allStyles = [
  ['keyword', 'italic'], ['string', 'bold'], ['comment', 'underline'], ['constant.numeric', 'strikethrough'],
  ['storage', 'bold italic underline strikethrough'], ['punctuation', 'underline strikethrough'],
  ['entity.name', 'italic bold'], ['markup.italic', 'italic'], ['markup.bold', 'bold'],
  ['markup.strikethrough', 'strikethrough'], ['markup.underline', 'underline'], ['meta.embedded', 'underline'],
  ['punctuation.whitespace', 'underline'],
]

const themes = {
  'vitesse-dark': await bundled('vitesse-dark'),
  'github-light': await bundled('github-light'),
  // no fg/bg anywhere but the editor colors, non-hex colors, a name that needs escaping
  'odd-names': {
    name: 'odd "theme" <&\'`>',
    type: 'light',
    colors: {
      'editor.foreground': 'var(--fg)',
      'editor.background': 'rgb(1, 2, 3)',
      'terminal.ansiRed': 'red',
      'terminal.ansiBlue': '#00f',
      'other': 'blue'
    },
    tokenColors: [
      ...allStyles.map(([scope, fontStyle], i) => ({
        scope,
        settings: { fontStyle, foreground: ['#abc', '#abcd', 'var(--a)', '#12345678', 'tomato', '#dbd7caee'][i % 6] }
      })),
      { scope: ',variable,support,', settings: { foreground: 'var(--a)', background: 'var(--b)' } },
      { scope: ['entity.other'], name: 'x' },
    ],
  },

  // global setting wins over fg/bg, `settings` key, colorReplacements, type neither dark nor light
  'global-first': {
    name: 'global-first',
    type: 'hc',
    fg: '#111111',
    colorReplacements: { '#aabbcc': '#123456', '#fedcba': 'var(--z)' },
    settings: [
      { settings: { foreground: '#AABBCC80', background: '#fedcba' } },
      ...allStyles.map(([scope, fontStyle], i) => ({
        scope,
        settings: { fontStyle, foreground: ['#AABBCC', '#0f03', '#777', '#76543210', '#ff00ff01', '#8a8a8a7f'][i % 6] }
      })),
      { scope: 'source', settings: { fontStyle: '' } },
    ],
  },

  // nothing at all: every fallback
  'bare': { name: 'bare', tokenColors: [] },
  'bare-light': {
    name: 'bare-light',
    type: 'light',
    settings: [{ scope: 'keyword', settings: { foreground: '#123' } }]
  },
  'named-global': {
    name: 'named-global',
    colors: { 'editor.background': '#000000' },
    tokenColors: [
      { name: 'n', settings: { foreground: '#222222' } },
      { scope: '', settings: { foreground: '#333333' } }
    ]
  },

  // every token underlined or struck through, so some whitespace must not merge
  'decorated': { name: 'decorated', tokenColors: [
    { scope: ['source', 'text'], settings: { fontStyle: 'underline' } },
    { scope: 'keyword', settings: { foreground: '#111111', fontStyle: '' } },
    { scope: ['storage', 'string'], settings: { foreground: '#222222', fontStyle: 'strikethrough' } },
    { scope: ['meta', 'punctuation'], settings: { foreground: '#333333' } },
    { scope: 'space', settings: { foreground: '#444444', fontStyle: '' } },
  ] },
}

const themeJson = Object.fromEntries(Object.entries(themes).map(([k, v]) => [k, JSON.stringify(v)]))
const names = Object.fromEntries(Object.entries(themes).map(([k, v]) => [k, v.name]))

const splitScope = s => typeof s === 'string' ? s.replace(/^,+/, '').replace(/,+$/, '').split(',') :
  Array.isArray(s) ? s : ['']
const normalized = Object.entries(themes).map(([key, raw]) => {
  const t = normalizeTheme(clone(raw))
  return {
    theme: key, name: t.name ?? '', dark: t.type === 'dark', fg: t.fg, bg: t.bg,
    settings: t.settings.filter(s => s.settings).map(s => ({
      scopes: splitScope(s.scope),
      fontStyle: s.settings.fontStyle ?? null,
      foreground: s.settings.foreground ?? null,
      background: s.settings.background ?? null,
    })),
    replacements: Object.entries(t.colorReplacements),
  }
})

const highlighter = await shiki.createHighlighter({
  themes: Object.values(themes).map(clone),
  langs: ['typescript', 'markdown', 'html', 'python', 'json', 'css', 'go', 'javascript', 'rust', 'shellscript', 'tsx'],
})

// A grammar that makes each kind of space its own token, to check which ones count as whitespace.
await highlighter.loadLanguage({
  name: 'spaces',
  scopeName: 'source.spaces',
  patterns: [
    { match: '[a-z]+', name: 'keyword' },
    { match: '[\\t\\x0B\\f\\r \\x{85}\\x{a0}\\x{1680}\\x{180e}\\x{2000}-\\x{200b}\\x{2028}\\x{2029}\\x{202f}\\x{205f}\\x{3000}\\x{feff}]', name: 'space' },
  ],
  repository: {},
})
const spaces = [
  '\t', '\v', '\f', '\r', ' ', '\x85', '\xa0', '\u1680', '\u180e', '\u2000', '\u2005', '\u200a', '\u200b', '\u2028',
  '\u2029', '\u202f', '\u205f', '\u3000', '\ufeff'
]

const basic = {
  spaces: [`${spaces.map(c => `a${c}b`).join('\n')}\n${spaces.join('')}x\nx${spaces.join('')}`, 'spaces'],
  escapes: ['const a = "<div a=\'1\'>&amp;</div>" && b < c > d // `x` & <y>', 'typescript'],
  whitespace: ['   \n\t\t\nconst   x   =   1   \n  \t  ', 'typescript'],
  emptyLines: ['\n\n\nlet a\n\n', 'typescript'],
  crlf: ['const a = 1\r\nconst b = 2\r\n\r\n', 'typescript'],
  loneCr: ['const a = 1\rconst b\r', 'typescript'],
  noNewline: ['const a = 1', 'typescript'],
  trailingNewline: ['const a = 1\n', 'typescript'],
  onlyNewline: ['\n', 'typescript'],
  onlyCrlf: ['\r\n', 'typescript'],
  empty: ['', 'typescript'],
  unicode: ['const café = "日本語 🎉 \u00a0\u3000" // ünï\u2028<&\n\u00a0\u2003 x\ufeff = 1', 'typescript'],
  styles: ['# Title\n\n**bold** _italic_ ~~strike~~ `code` [link](http://a.b/?x=1&y=<2>) <u>u</u>\n\n> quote\n\n- item  **b** \n\n```ts\nconst  a = 1 // c\n```\n', 'markdown'],
  html: ['<!doctype html>\n<p class="a">x &lt; y & z</p>\n<script>if (a < b && c) {}</script>\n<style>a::after { content: "&" }</style>', 'html'],
  python: ['def f(x: int) -> str:\n    """Doc <&>."""\n    return f"{x:>10}"  # ~\n', 'python'],
  escapeSequences: ['a = "\x1b[39m \x1b[22m \x1b[23m \x1b[24m \x1b[29m \x1b[1m" // \x1b[39m\x1b[39m\n**x \x1b[22m y** \x00 end', 'typescript'],
  escapeInMarkdown: ['**a \x1b[22m b \x1b[39m** _c \x1b[23m_ ~~d \x1b[29m~~ [e \x1b[24m](f)', 'markdown'],
  plainText: ['a <b> & c\n\n  indented\t\r\nlast \x1b[39m', 'text'],
  plainEmpty: ['', 'text'],
  plainNewline: ['x\n', 'text'],
}

const inputs = []
for (const [name, [code, lang]] of Object.entries(basic)) {
  for (const theme of Object.keys(themes))
    inputs.push({ name, code, lang, theme })
}

// Real files from the shared corpus, small ones, for the two themes in scope.
const corpus = `${process.env.SHIKI_REF}/corpus`
const extension = {
  css: 'css',
  go: 'go',
  html: 'html',
  javascript: 'js',
  json: 'json',
  python: 'py',
  rust: 'rs',
  shellscript: 'sh',
  tsx: 'tsx',
  typescript: 'ts'
}
for (const [lang, ext] of Object.entries(extension)) {
  for (const name of [`sample.${ext}`, `edge-unicode.${ext}`, `edge-crlf.${ext}`, `edge-tabs-blank-lines.${ext}`]) {
    if (!existsSync(`${corpus}/${lang}/${name}`))
      continue
    const code = readFileSync(`${corpus}/${lang}/${name}`, 'utf8').slice(0, 1500)
    for (const theme of ['vitesse-dark', 'github-light'])
      inputs.push({ name: `corpus/${lang}/${name}`, code, lang, theme })
  }
}

// A leading byte order mark stays in the source.
for (const [name, code, lang] of [
  ['bom', '\ufeffconst x = 1\nconst y = 2\n', 'typescript'], ['bomText', '\ufeff# t\n', 'text'],
  ['bomOnly', '\ufeff', 'typescript'], ['bomSpace', '\ufeff  x\n\ufeff', 'python']
]) {
  for (const theme of Object.keys(themes))
    inputs.push({ name, code, lang, theme })
}
// A theme that is not a string: `--no-theme`, `--theme` alone, `--theme 007`. Keyed "".
names[''] = false
for (const [name, [code, lang]] of Object.entries(basic))
  inputs.push({ name, code, lang, theme: '' })
{
  const t = normalizeTheme(false)
  normalized.push({
    theme: '', name: t.name ?? '', dark: t.type === 'dark', fg: t.fg, bg: t.bg,
    settings: t.settings.map(s => ({
      scopes: splitScope(s.scope),
      fontStyle: s.settings.fontStyle ?? null,
      foreground: s.settings.foreground ?? null,
      background: s.settings.background ?? null
    })),
    replacements: Object.entries(t.colorReplacements),
  })
}

const cases = []
for (const { name, code, lang, theme } of inputs) {
  const id = names[theme]
  const options = { lang, theme: id, tokenizeTimeLimit: 0 }
  const html = highlighter.codeToHtml(code, options)
  const ansi = await codeToANSIFromHighlighter(highlighter, code, lang, id)
  let colors = []
  let lines = []

  const plain = lang === 'text'
  if (!plain) {
    const { theme: reg, colorMap } = highlighter.setTheme(id)
    colors = Array.from(colorMap, c => c ?? '')
    const resolved = colors.map(c => reg.colorReplacements?.[c.toLowerCase()] || c)
    const starts = [0]
    for (let i = code.indexOf('\n'); i !== -1; i = code.indexOf('\n', i + 1))
      starts.push(i + 1)
    lines = highlighter.codeToTokensBase(code, options).map((line, li) => line.map((t) => {
      const lo = Buffer.byteLength(code.slice(starts[li], t.offset))
      const fg = t.color ? resolved.indexOf(t.color) : 0
      if (fg < 0)
        throw new Error(`no color index for ${t.color}`)
      return [lo, lo + Buffer.byteLength(t.content), ((fg << 15) | ((t.fontStyle || 0) << 11)) >>> 0]
    }))
  }
  cases.push({ name: `${name} ${theme}`, theme, code, plain, colors, lines, html, ansi })
}

// Alpha blending and the digits ansis reads out of it.
const ansis = new Ansis(3)
const hex = []
const h2 = n => n.toString(16).padStart(2, '0')
for (let alpha = 0; alpha < 256; alpha++) {
  for (const rgb of ['dbd7ca', 'FFFFFF', '000000', '758575', '010203', '80fe7f']) {
    for (const type of ['dark', 'light']) {
      const color = `#${rgb}${h2(alpha)}`
      hex.push([color, type === 'dark'])
    }
  }
}

let seed = 12345
const random = n => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0, (seed >>> 8) % n)
const digits = '0123456789abcdefABCDEF'
for (let i = 0; i < 3000; i++) {
  const n = [0, 1, 2, 3, 4, 5, 6, 8, 8, 8, 8, 9][random(12)]
  let color = random(5) ? '#' : ''
  for (let k = 0; k < n; k++)
    color += random(12) === 0 ? 'xg#. '[random(3)] : digits[random(22)]
  hex.push([color, random(2) === 0])
}
for (const c of ['var(--fg)', 'red', 'rgb(1, 2, 3)', '#00000001', '', '#', 'tomato'])
  hex.push([c, true], [c, false])

const hexCases = hex.map(([color, dark]) => {
  const applied = hexApplyAlpha(color, dark ? 'dark' : 'light')
  const open = ansis.hex(applied)('x').split('x')[0]
  return [color, dark, applied, open]
})

// Number#toString(16) on doubles from 0 to 2^53.
const numbers = []
const view = new DataView(new ArrayBuffer(8))
const bits = (x) => { view.setFloat64(0, x); return view.getBigUint64(0).toString() }
const push = x => numbers.push([bits(x), x.toString(16)])
for (const x of [0, 1, 15, 16, 255, 254.99999999999997, 255.00000000000003, 0.1, 0.5, 1e-7, 1e-300, 5e-324,
  2 ** 52 + 0.5, 2 ** 53 - 1, Number.NaN]) push(x)
for (let i = 0; i < 2000; i++)
  push(random(256) * (random(256) / 255) + (i % 2 ? 255 * (1 - random(256) / 255) : 0))
for (let i = 0; i < 500; i++)
  push(random(1 << 20) / (1 + random(1 << 20)))

// The CLI's options, parsed by the same cac build and read as cli.ts reads them.
function original(args) {
  const cli = cac('shiki')
  cli.option('--theme <theme>', 'Color theme to use', { default: 'vitesse-dark' })
    .option('--lang <lang>', 'Programming language')
    .option('--format <format>', 'Output format (ansi, html)', { default: 'ansi' })
    .option('--list-themes', 'List all available themes')
    .option('--list-langs', 'List all available languages')
    .help()
    .version('4.8.3')
  const log = console.info
  console.info = () => {}
  const { options, args: files } = cli.parse(['node', 'shiki', ...args])
  console.info = log
  const { theme, lang } = options
  const badLang = !!lang && typeof lang !== 'string'
  return {
    theme: typeof theme === 'string' ? theme : '',
    lang: typeof lang === 'string' && lang ? lang : null,
    html: options.format === 'html',
    flags: [!!options.listThemes, !!options.listLangs, !!options.help, !!options.version],
    // A number among the files makes the original fail, so what the files are no longer matters.
    files: files.every(f => typeof f === 'string') ? files : null,
    bad: badLang ? 'lang' : files.some(f => typeof f !== 'string') ? 'file' : null,
  }
}

const words = [
  '--theme', '--lang', '--format', '--list-themes', '--list-langs', '--listThemes', '--help', '--version', '-h', '-v',
  '-hv', '-x', '--', '-', '--no-theme', '--no-lang', '--no-help', '--no-list-langs', '--theme=github-light', '--theme=',
  '--lang=ts', '--lang=', '--format=html', '--help=false', '--help=true', '--version=', '--list-themes=x', '-h=false',
  '--unknown', '--unknown=1', '---theme', '-theme', 'a.ts', 'b.py', 'html', 'ansi', 'true', 'false', '', 'vitesse-dark'
]

const cliCases = [
  [], ['a.ts'], ['--theme', 'github-light', 'a.ts'], ['--lang=python', '--format=html', 'a', 'b'],
  ['--format', 'html', 'x.rs'],
  ['--list-themes'], ['--list-langs'], ['--help'], ['--version'],
].map(a => [a, original(a)])

for (let i = 0; i < 4000; i++) {
  const args = Array.from({ length: 1 + random(5) }, () => words[random(words.length)])
  try {
    cliCases.push([args, original(args)])
  }
  catch {}
}

// Values the parser turns into numbers, on their own and mixed into the words above.
const numeric = [
  '0', '00', '007', '7', '123', '0x0', '0X1f', '0b0', '0o7', '0b2', '   ', ' 12 ', '\t', '\u00a0', '\ufeff0', '0.0',
  '.0', '.', '0.', '1.', '.5', '+0', '-0', '-1', '+', '0e5', '1e3', '1e999', '1e-999', 'Infinity', 'inf', 'nan', 'NaN',
  '1_000', '0x', '1 2', '5px'
]
for (const value of numeric) {
  for (const option of [
    '--theme', '--lang', '--format', '--list-themes', '--list-langs', '--listThemes', '--help', '-v'
  ]) {
    for (const args of [[option, value, 'a.ts'], [`${option}=${value}`, 'a.ts']])
      cliCases.push([args, original(args)])
  }
}
for (const args of [
  ['--no-theme'], ['--theme'], ['--theme', ''], ['--theme', 'a', '--theme', 'b'],
  ['--no-theme', '--theme', 'github-light'], ['--theme', '--no-theme'], ['--lang', '0', '--lang', '0']
])
  cliCases.push([args, original(args)])
const mixed = [...words, ...numeric]
for (let i = 0; i < 2000; i++) {
  const args = Array.from({ length: 1 + random(5) }, () => mixed[random(mixed.length)])
  try {
    cliCases.push([args, original(args)])
  }
  catch {}
}

writeFileSync(
  new URL('./cases.json', import.meta.url),
  JSON.stringify({ themes: themeJson, normalized, cases, hex: hexCases, numbers, cli: cliCases })
)
console.log(
  {
    themes: normalized.length,
    cases: cases.length,
    hex: hexCases.length,
    numbers: numbers.length,
    cli: cliCases.length
  }
)
