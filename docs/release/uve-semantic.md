# UVE semantic test suggestions (M3) - EXPERIMENTAL

Status: **EXPERIMENTAL, add-only. Not production-ready until an independent eval exists** (owner req 740).

Module: `template_project/.claude/ukit/index/uve-semantic.mjs`.

- Trigger (`shouldInvokeSemantic`): deterministic; skipped when evidence is complete and paths are ordinary; fires on contract, schema/migration, auth/permission/security, business-rule, public-API paths/symbols and uncertain/dynamic edges.
- Add-only (`suggestAdditionalTests`): output can only add test ids present in the universe; unknown test ids or symbols are rejected and counted; remove/skip output is ignored and logged. Tests flagged mandatory (security/auth) are never lowered. Unavailable/timeout/invalid -> `status:'unavailable'`, `added:[]`, deterministic path continues; nothing becomes skippable.
- Result separates `uncertain` (unknown, must run) from `provenUnaffected`.
- Hypotheses `{testId, reason, modelId (observed or UNKNOWN), contextDigest (sha256 of redacted prompt), status}` are cached in a schema-versioned JSON store; same digest reuses the cached result.
- Prompt: only relative in-root paths; sensitive files (existing `isSensitive` policy) and snippets with detected secrets (existing `sensitive-value-scanner`) are withheld.
- Transport: existing decision contract only (`createContractDecide` over `unic-decision.mjs` `requestBatch`); remote inference, no local model.

Eval: `node scripts/uve/eval-semantic.mjs [--out <file>]` over `tests/fixtures/uve-semantic/` (5 hidden-dependency cases, universe of 6 tests). The fake-oracle number measures plumbing only. The live eval runs only when `UKIT_DECISION_BASE_URL` is set; otherwise it reports "live eval not run".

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

Verdict: live recall only matches the deterministic baseline (both 0) and adds false positives, so it does not help. The semantic lane **stays EXPERIMENTAL and off by default**. Limits: 5 cases is a tiny set; the prompt has no code excerpts (`snippets` empty), so the model sees only file names and symbols, which is probably too little to find string-keyed couplings (hypothesis, not tested); the deterministic baseline is the stub "static imports see none of these couplings", not a run of the real selector.
