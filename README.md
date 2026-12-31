# shiki-blood

[Shiki](https://github.com/shikijs/shiki)'s syntax highlighting, rewritten in [Blood](https://blood-lang.org) to see how
much faster it could get. This is an unofficial experiment, not affiliated with the Shiki project.

The output is identical to Shiki 4.8.3 on every file tested, at about 8 times the speed.

| Apple M4, one thread | Shiki | shiki-blood |
|---|---|---|
| Speed, average over 10 languages | 1x | 8.3x (7.6x without PGO) |
| One file from the command line | 91-437 ms | 2.4-17 ms |
| Peak memory while highlighting | 306-384 MB | 6-12 MB |

Speed is compared with Shiki's JavaScript engine, the faster of its two. Output is compared with its default engine, Oniguruma.

## Usage

Needs Blood 0.0.28.

```sh
blood build shiki_blood.main -o shiki_blood
./shiki_blood file.ts                                      # colors in the terminal
./shiki_blood file.ts --theme github-light --format html
```

`tools/pgo.sh OUTDIR` makes the faster, profile-guided build. It needs the reference files described below.

Languages: TypeScript, TSX, JavaScript, JSON, HTML, CSS, Python, Rust, Go, shell.
Themes: `vitesse-dark`, `github-light`.

## Limits

- No other languages or themes, and no transformers, dual themes or plugins.
- The regex engine is written for these grammars. It has no recursive groups, and a few rare cases differ from Oniguruma:
  case-insensitive back references to non-ASCII text, some variable-length lookbehinds, some empty groups in counted
  repeats, some `(?m).*` alternatives, `ß` matching `ss`, and lines that contain U+FFFF.

## Development

```sh
blood check && blood test && blood lint
```

The scripts in `tools` compare output and speed with the original. They need a built copy of Shiki 4.8.3 and sample files,
which are not included, in `reference` or wherever `SHIKI_REF` points.

## License

[MIT](LICENSE). [NOTICE](NOTICE) credits Shiki, vscode-textmate and the authors of the grammars and themes.
