# Deviations from PREREG (recorded after trials, before judging/unblinding of scores)

D1 — Probe environment (all arms, applied identically). The harness-added `.claude/settings.json` (guard hooks only) makes `tests/core/autoCompactWindow.test.js` fail 2/13 on the untouched start tree (13/13 without it). Baselines were captured without that file, so every T2 run showed the same 2 "new" failures regardless of patch. Fix: the probe copy renames the harness settings before running the suite. Applies to all 18 runs; no run's patch touched that file.

D2 — Contamination in t2-B-1 (rep 1). The trial wrote vitest output to the shared path `/tmp/o.txt`, which t2-A-1 (running concurrently) also used; t2-B-1 read A-1's test output (transcript messages 49-55, it noticed "header showed a different workspace") and ran `grep` against `/tmp/ukit-eval/runs/t2-A-1/ws`. Per the registered validity rule this is contamination → invalid; rerun once in the same slot (run alone, no concurrent trial). Original transcript kept under `trash/t2-B-1-contaminated-*`. Root cause: TMPDIR/`/tmp` not isolated per run (harness gap). Other runs that used shared `/tmp/*` scratch files: scanned for any other run id in tool results — none found.

D3 — No other changes: prompts, arms, probes, rubric, pruning rule unchanged (PREREG.sha256 still matches).
