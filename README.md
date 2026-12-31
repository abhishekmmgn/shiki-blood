# shiki-blood

An experiment: [Shiki](https://github.com/shikijs/shiki)'s code highlighting rewritten in Blood, to see how fast it can get.
The output is byte for byte that of Shiki 4.8.3 with its Oniguruma engine, for 10 languages (typescript, tsx, javascript,
json, html, css, python, rust, go, shellscript) and 2 themes (vitesse-dark, github-light).

    blood build shiki_blood.main -o shiki_blood
    ./shiki_blood file.ts --theme github-light --format html

`tools/pgo.sh OUTDIR` makes the fastest build. Checks: `blood test`, `tools/parity.mjs BIN`, `tools/parity-wild.mjs BIN`.
Speed: `tools/bench.mjs` (Shiki), `tools/bench-blood.mjs` and `tools/bench-cli.py`. These need the reference copy of Shiki
that `SHIKI_REF` points to.

## Results (Apple M4, one thread, 31 December 2026)

| | Shiki, faster engine | Blood | Blood, `tools/pgo.sh` |
|---|---|---|---|
| Speed, average ratio over the 10 languages | 1x | 7.6x | 8.3x |
| Peak memory | 306-384 MB | 6-12 MB | 6-12 MB |

## Known gaps

Not ported: other languages and themes, transformers, dual themes, and the integrations. The regex engine does not support
self-referring groups and differs in a few rare cases: `(?i)` back references to non-ASCII text, some variable-length
lookbehinds, some groups that match nothing inside counted repeats, `ß` = `ss`, and lines that contain U+FFFF.
None of the 10 languages reaches these.
