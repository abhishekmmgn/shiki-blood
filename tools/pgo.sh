#!/bin/sh
# Profile-guided build with thin link-time optimization.
#   tools/pgo.sh OUTDIR      writes OUTDIR/shiki-blood and OUTDIR/warm
# Trains on real files from this machine, never on a benchmark file: those are skipped by content.
# Needs `blood` and `node` on PATH, and SHIKI_REF as for the other tools.
set -eu
out=$1
ref=${SHIKI_REF:-/Users/abhishekmmgn/Projects/.scratch/shiki-blood/reference}
work=$(mktemp -d "${TMPDIR:-/tmp}/pgo.XXXXXX")
mkdir -p "$out" "$work/raw"
langs='typescript tsx javascript json html css python rust go shellscript'
blood build shiki_blood.warm.main --lto thin --pgo generate="$work/raw" -o "$work/warm-gen" </dev/null
blood build shiki_blood.main --lto thin --pgo generate="$work/raw" -o "$work/cli-gen" </dev/null
find "$ref/corpus" -type f -exec shasum {} + | cut -d' ' -f1 | sort -u >"$work/corpus.sums"

train() {
  node tools/parity-wild.mjs --list "$1" 40 424242 | tr '\n' '\0' | xargs -0 shasum |
    awk 'NR == FNR { skip[$1]; next } !($1 in skip) { print substr($0, 43) }' "$work/corpus.sums" - >"$work/$1.files"
  lang=$1
  while IFS= read -r f; do set -- "$@" "$f"; done <"$work/$lang.files"
  LLVM_PROFILE_FILE="$work/raw/warm-$lang.profraw" "$work/warm-gen" "$@" >/dev/null </dev/null
  shift
  for theme in vitesse-dark github-light; do
    for format in html ansi; do
      LLVM_PROFILE_FILE="$work/raw/cli-$lang-$theme-$format.profraw" "$work/cli-gen" "$1" "$2" "$3" --lang "$lang" --theme "$theme" --format "$format" >/dev/null </dev/null
    done
  done
  echo "trained $lang on $# files"
}

# A few languages at a time: training counts calls, so timing noise does not matter.
pids=''
n=0
for lang in $langs; do
  train "$lang" &
  pids="$pids $!"
  n=$((n + 1))
  if [ $((n % 5)) -eq 0 ]; then for p in $pids; do wait "$p"; done; pids=''; fi
done
"$(xcrun -f llvm-profdata)" merge -o "$work/merged.profdata" "$work"/raw/*.profraw
blood build shiki_blood.main --lto thin --pgo use="$work/merged.profdata" -o "$out/shiki-blood" </dev/null
blood build shiki_blood.warm.main --lto thin --pgo use="$work/merged.profdata" -o "$out/warm" </dev/null
echo "work files kept in $work"
