#!/usr/bin/env python3
"""One-off command time and memory of the Blood CLI on the cases tools/bench.mjs timed for Shiki, then scaling over processes.

    python3 tools/bench-cli.py CLI WARM OUT.json
"""
import json, os, statistics, subprocess, sys, time

REF = os.environ.get("SHIKI_REF", os.path.join(os.path.dirname(os.path.abspath(__file__)), "../reference"))
cli, warm, out = sys.argv[1:4]
QUIET = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
RSS = "import resource,subprocess,sys; subprocess.run(sys.argv[1:],stdout=subprocess.DEVNULL,check=True); print(resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss)"
rows = []
for lang, cases in json.load(open(f"{REF}/baseline.json"))["cli"].items():
    for case in cases:
        path = f"{REF}/corpus/{lang}/{case['file']}"
        args = [cli, path, "--lang", lang, "--theme", "vitesse-dark", "--format", "html"]
        times = []
        for _ in range(21):
            start = time.perf_counter()
            subprocess.run(args, check=True, **QUIET)
            times.append((time.perf_counter() - start) * 1e3)
        rss = int(subprocess.run(
            [sys.executable, "-c", RSS, *args], capture_output=True, text=True, check=True).stdout) / 1048576
        ms, was = statistics.median(times), case["ms"]["median"]
        rows.append(dict(
            lang=lang,
            file=case["file"],
            bytes=case["bytes"],
            ms=ms,
            minMs=min(times),
            maxMs=max(times),
            rssMB=rss,
            shikiMs=was,
            shikiRssMB=case["peakRssMB"]
        ))
        print(f"{lang:12}{case['file']:28}{ms:8.1f} ms {rss:6.1f} MB   Shiki {was:7.1f} ms {case['peakRssMB']:6.1f} MB   {was / ms:6.1f}x")

folder = f"{REF}/corpus/typescript"
files = sorted(f"{folder}/{f}" for f in os.listdir(folder) if not f.startswith("edge-"))
scaling = {}
for n in (1, 4, 10):
    running = [
        subprocess.Popen([warm, "typescript", *files], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, text=True)
        for _ in range(n)
    ]
    total = 0
    for p in running:
        size, _, *ns = map(int, p.communicate()[0].split())
        total += size * 1e3 / statistics.median(ns)
    scaling[n] = total
    print(f"typescript, {n} processes at once: {total:.0f} MB/s in all")
json.dump(dict(cli=rows, typescriptMBPerSecByProcesses=scaling, load=os.getloadavg()), open(out, "w"), indent=1)
