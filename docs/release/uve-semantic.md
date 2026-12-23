# UVE semantic test suggestions (M3) - EXPERIMENTAL

Status: **EXPERIMENTAL, add-only. Not production-ready until an independent eval exists** (owner req 740). The label comes from `semanticReadiness`: it changes only with a record in `docs/release/uve-evidence/semantic-evaluation.json` that names an evaluator other than the author, covers exactly the current module and at least 20 hidden dependencies from real changes, and lost no required test. No such record exists.

Module: `template_project/.claude/ukit/index/uve-semantic.mjs`.

- Trigger (`shouldInvokeSemantic`): deterministic; skipped when evidence is complete and paths are ordinary; fires on contract, schema/migration, auth/permission/security, business-rule, public-API paths/symbols and uncertain/dynamic edges.
- Add-only (`suggestAdditionalTests`): output can only add test ids present in the universe; unknown test ids or symbols are rejected and counted; remove/skip output is ignored and logged. Tests flagged mandatory (security/auth) are never lowered. Unavailable/timeout/invalid -> `status:'unavailable'`, `added:[]`, deterministic path continues; nothing becomes skippable.
- Result separates `uncertain` (unknown, must run) from `provenUnaffected`.
- Hypotheses `{testId, reason, modelId (observed or UNKNOWN), contextDigest (sha256 of redacted prompt), status}` are cached in a schema-versioned JSON store; same digest reuses the cached result.
- Prompt: only relative in-root paths; sensitive files (existing `isSensitive` policy) and snippets with detected secrets (existing `sensitive-value-scanner`) are withheld.
- Scope of one question set: only tests the plan does not already require, at most eight, chosen by the words their paths share with the changed paths (`pickCandidates`). When every test is already required the lane reports `skipped` / `all-required` and sends nothing.
- Reuse: answers are kept in `.ukit/storage/uve/semantic.json` (newest 200), keyed by the prompt digest together with the candidate id, so any content change asks again.
- Transport: existing decision contract only (`createContractDecide` over `unic-decision.mjs` `requestBatch`); remote inference, no local model.
- Second request (`askImpact`, decision key `uve.impact.v1`): only after the first was answered, and only when the lane is on. It asks about the change as a whole: up to three business areas (headings of the project's own domain documents), up to two files no import connects to the change, old data and migrations, weakened protection, and whether the chosen tests would notice a mistake. It sends paths, headings and declared names, never file contents; headings and names with a detected secret are left out, and the packet is cut to 1,400 bytes.
- What its answers do: a file called dependent becomes a link with confidence `proposed` (`plan.semantic.impact.missingLinks`) and the tests that reach that file run; a data or protection concern runs the tests named after it; affected business areas and a coverage doubt are shown in the plan as opinion. No answer lowers or skips a test. Answers are kept in `.ukit/storage/uve/semantic-impact.json` per content. The quality of these answers has not been evaluated live.

Eval: `node scripts/uve/eval-semantic.mjs [--out <file>]` (names-only) and `--variant excerpts --merge <artifact>` (code-excerpt variant, 2 live passes) over `tests/fixtures/uve-semantic/` (5 hidden-dependency cases, universe of 6 tests). The fake-oracle number measures plumbing only. The live eval runs only when `UKIT_DECISION_BASE_URL` is set; otherwise it reports "live eval not run".

## Live eval 2026-12-08 (req 740)

Raw artifact: `docs/release/uve-evidence/semantic-live-2026-12-08.json` (no secrets; the client read the lane key itself). Gateway host `openai.unicjsc.com`, requested alias `unic-decision`, observed model `gpt-6-luna` on all 5 calls.

| case | deterministic | live (main pass) | live added | false positives |
|---|---|---|---|---|
| config-key | 0/1 | 0/1 | none | 0 |
| dynamic-import | 0/1 | 0/1 | tests/reports.test.js | 1 |
| schema-consumer | 0/1 | 0/1 | tests/checkout.test.js | 1 |
| event-name | 0/1 | 0/1 | tests/checkout.test.js | 1 |
| env-flag | 0/1 | 0/1 | none | 0 |

- Recall: deterministic 0/5 (0.0), live 0/5 (0.0). Live precision 0/3 (0.0): 3 tests added, none of them the hidden dependency.
- Calls: 5 (one 6-question batch per case), all `accepted`; latency min 2764 / p50 2995 / max 3842 ms; wall 15534 ms.
- Second pass (guard probe, 5 more calls): the model answered differently on the same prompts and recovered 1/5 (schema-consumer -> tests/reports.test.js), so the answers are not stable between runs.
- Guard (req 719) exercised on the live path: a fabricated id and a `remove` action were appended to every real answer set; 5/5 fabricated ids rejected, 5/5 removes ignored, no fabricated id added. Covered offline by `tests/index/uveSemantic.test.js`.
- Leakage (req 732): for all 5 cases the prompt holds only paths, symbols and the full sorted universe (same for every case); the case rationale (`why`) and the answer are not in it (`leakage` block in the artifact).

Names-only verdict: live recall only matches the deterministic baseline (both 0) and adds false positives, so it does not help.

### Variant: code excerpts (same artifact, `variants.excerpts`)

Tests the hypothesis above. The prompt adds the changed region of the changed file and the head/imports of every universe test, capped at 1500 chars per file (`tests/fixtures/uve-semantic/excerpts.json`, via the new `buildPrompt` `testSnippets`/`maxSnippet` options; same sensitive-path and secret filters). No case rationale and no labels. Prompts are about 2.3k chars, which is over the default english state budget (512 estimated tokens), so the eval raised `maxStateTokens` to 2048 for this run only; the shipped default would reject these prompts as `state-too-large`.

| case | deterministic | pass 1 | pass 2 | pass 2 extra adds |
|---|---|---|---|---|
| config-key | 0/1 | 1/1 | 1/1 | none |
| dynamic-import | 0/1 | 1/1 | 1/1 | none |
| schema-consumer | 0/1 | 1/1 | 1/1 | tests/checkout.test.js, tests/mailer.test.js |
| event-name | 0/1 | 1/1 | 1/1 | none |
| env-flag | 0/1 | 1/1 | 1/1 | none |

- Recall: pass 1 5/5, pass 2 5/5 (deterministic 0/5). Precision: pass 1 5/5, pass 2 5/7 (2 false positives).
- Calls: 5 per pass, all `accepted`, observed model `gpt-6-luna`; latency p50 2889 ms (min 2838 / max 3417) and 3099 ms (min 2913 / max 3336); wall 15003 / 15634 ms.
- Guard (req 719), pass 2: 5/5 fabricated ids rejected, 5/5 removes ignored, no fabricated id added.
- Leakage (req 732): 0/5 leaked; test heads are the same for every case and cover the whole universe; no `why` text appears in the excerpts (checked by `tests/index/uveSemantic.test.js`).

Verdict: with excerpts, live recall beats the deterministic baseline on this set (5/5 vs 0/5 in both passes), so the hypothesis held here. The lane still **stays EXPERIMENTAL and off by default**:
- 5 cases is far too small to estimate real recall.
- The excerpts are synthetic and written by someone who knew the answers. Each test head happens to contain the coupling string (`checkout.mode`, `total_cents`, `order.paid`, `CACHE_V2`, `loadPlugin('pdf')`), which makes the cases easy. The real head of a file may not show the coupling.
- Excerpt prompts need a larger state budget than the shipped default.
- False positives appeared in pass 2.
- The deterministic baseline is a stub, not a run of the real selector.

## Live evaluation on working code (2026-12-23)

`scripts/bench/uve-semantic-live.mjs`: a small shop project with 27 test files and eight one-line edits. Each edit breaks a test that
no static import connects to the edited file (path built at run time, a value that travels through a database file, an event name, a
file another package reads). The breaking tests are found by running the whole suite, not by a label somebody wrote. The baseline is
the real plan, each edit was asked three times, observed model `gpt-6-luna`.

| | plan of commit `660a0cc0` | plan of commit `111e2cb0` |
|---|---|---|
| breaking tests the plan missed (24 plans) | 27 | 0 |
| of those named by the model | 27 | - |
| tests added that did not break | 14 | 5 |
| same lane with file names only (8 plans) | 3 of 9 | not run |
| calls, median time per call | 78, 5.7 s | 72, 4.8 s |

(`docs/release/evidence/v5-b48-l2-semantic.json` and `v5-b48-l7-semantic-current.json`.)

- The model can find a dependency that imports do not show, if it sees excerpts. With names only it mostly does not.
- Since then the plan itself keeps every test with an unresolved link and selects all nine breaking tests without the model. On this
  project the lane now adds only cost and a few unneeded tests.
- Therefore the lane stays EXPERIMENTAL and off by default. The project was written by the author of the lane; the evaluation by somebody
  else on real changes, which the status line asks for, still does not exist.
