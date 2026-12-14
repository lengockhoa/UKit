# V5-20 language intake — baseline vs candidate measurement

Requirements: V5-20 #040, #225, #456, #457, #495. Raw record: `docs/release/evidence/v5-20-language-intake-ab-2026-12-14.json`.
Command: `node scripts/bench/language-intake-ab.mjs --runs 9 --out <file>`.

## What was compared

| | Baseline | Candidate |
|---|---|---|
| Package (public npm registry) | `@ngockhoale/ukit@4.0.1`, the last release before V5-20 language admission (`df28e569^`) | `@ngockhoale/ukit@5.2.57`, registry `latest` on 2026-12-14 |
| Integrity | `sha512-e/igOF5G…mYg1g==` | `sha512-7dyn96zL…NZN8w==` |
| Language policy | none | EN operating language, at most one stored normalization for a Vietnamese master, VI delivery |

## Workload and comparability conditions

- The same two masters for both packages: `scripts/bench/fixtures/language-intake/master-{en,vi}.md`. Each has 24 numbered requirements in 4 sections, and both carry the same literals: paths, commands, flags and the quoted Vietnamese error text. `tests/scripts/languageIntakeAb.test.js` checks this match.
- Each measurement runs on a fresh copy of a project just set up with `ukit install --tools=all` by that package. HOME, npm prefix and cache are isolated.
- 9 runs per cell, interleaved: odd runs go baseline→candidate and en→vi; even runs reverse both orders.
- Host: darwin-arm64 (Apple M4, 10 CPU, 24 GiB), Darwin 24.2.0, Node v22.22.1. Single host only.
- Measured paths:
  - **ingress**: the installed `.claude/hooks/mission-capture.mjs` UserPromptSubmit step. This is the Claude Code / omp production step. Wall time includes node start.
  - **codex**: `ukit mission capture "<master>"`.
  - **restore**: `ukit mission restore`.
- Context volume = UTF-8 bytes of the text the host injects or prints. It is not a tokenizer count.

## Results (median of 9, min–max)

| Measure | 4.0.1 EN | 4.0.1 VI | 5.2.57 EN | 5.2.57 VI |
|---|---|---|---|---|
| Ingress hook wall ms | 990.8 (826–1052) | 1007.1 (921–1069) | 90.2 (86–94) | 89.9 (85–92) |
| Ingress step ms (in process) | 963.9 | 976.1 | 70.8 | 70.7 |
| Ingress injected bytes | 0 | 0 | 614 | 856 |
| Codex capture ms | 1059.3 | 1079.4 | 172.4 | 172.7 |
| Codex capture output bytes | 33 | 33 | 648 | 890 |
| Restore ms | 161.0 | 163.3 | 169.9 | 171.8 |
| Restore bytes | 2365 | 2725 | 3039 | 3588 |
| Storage added (bytes) | 55629 | 59560 | 47796 | 51777 |
| Normalization records / asked | 0 / no | 0 / no | 0 / no | 0 / no |

### With vs without normalization (candidate, Vietnamese master, #040)

| Measure | Without (direct read, default) | With one stored English representation |
|---|---|---|
| Restore ms | 171.8 | 170.6 (167.5–186.2) |
| Restore bytes | 3588 | 3620 (+32) |
| Extra CLI steps | none | `normalize --reserve` 117.0 ms + `normalize --file` 120.4 ms |
| Normalization records | 0 | 1 in every run |
| Second `--reserve` (duplicate work) | — | "already stored; reuse it" in 9/9 runs, no new translation |

## Reading

- **Ingress latency (#225):**
  - On 5.2.57, EN and VI cost the same: 90.2 vs 89.9 ms hook wall time, 172 ms CLI capture.
  - The language policy adds no ingress time for Vietnamese.
  - Its context overhead is the language/delivery instruction the hook injects: 614 B for EN, 856 B for VI (+242 B). The restore text grows by 549 B (3039 → 3588), because the original Vietnamese text and its binding are kept.
- **Baseline vs candidate (#457):**
  - 5.2.57 takes in the same master about 11× faster on the hook path (991 → 90 ms) and about 6× faster on the CLI (1059 → 172 ms). It also stores about 14% less for EN (55.6 KB → 47.8 KB) and 13% less for VI (59.6 KB → 51.8 KB).
  - Restore is about 9 ms slower and its text is 674–863 B larger.
  - The 4.0.1 hook is fail-open and always returns code 0, so a 0 return alone does not prove it finished its work. Here it finished well inside its deadline (60 s given, about 1 s used), and it stored the mission (+55.6 KB). A spot re-run on 2026-12-14 (one run per cell, `docs/release/evidence/v5-20-language-intake-hook-code-2026-12-14.json`) returned code 0 for both versions and both languages, with the same step times and storage growth. From that run on, the bench rejects any run whose hook does not return 0. Where the 4.0.1 hook spends its time was not profiled. Its capture step runs bounded `git` child processes (700 ms timeout each; `git show v4.0.1:template_project/.claude/ukit/runtime/mission/hooks.mjs`, line 52).
  - These are whole-package differences between 4.0.1 and 5.2.57, not the effect of the language policy alone. Many intake changes landed in between. The language policy's own share is the EN-vs-VI difference inside 5.2.57 and the with-vs-without arm above.
- **Time, context volume, duplicate work (#456):**
  - The default Vietnamese path makes 0 normalization calls.
  - An opted-in normalization stores exactly 1 record and is reused on every later reserve.
  - It costs about 237 ms of CLI time, plus the model's own translation time, which is **not** measured here.
- **Limits:**
  - One host and one master size (24 requirements, about 2–2.5 KB).
  - Wall time includes process start.
  - No Windows or Linux numbers.
  - Bytes are not tokens.
  - The translation itself is supplied as a prepared file.
