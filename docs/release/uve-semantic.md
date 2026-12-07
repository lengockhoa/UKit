# UVE semantic test suggestions (M3) - EXPERIMENTAL

Status: **EXPERIMENTAL, add-only. Not production-ready until an independent eval exists** (owner req 740).

Module: `template_project/.claude/ukit/index/uve-semantic.mjs`.

- Trigger (`shouldInvokeSemantic`): deterministic; skipped when evidence is complete and paths are ordinary; fires on contract, schema/migration, auth/permission/security, business-rule, public-API paths/symbols and uncertain/dynamic edges.
- Add-only (`suggestAdditionalTests`): output can only add test ids present in the universe; unknown test ids or symbols are rejected and counted; remove/skip output is ignored and logged. Tests flagged mandatory (security/auth) are never lowered. Unavailable/timeout/invalid -> `status:'unavailable'`, `added:[]`, deterministic path continues; nothing becomes skippable.
- Result separates `uncertain` (unknown, must run) from `provenUnaffected`.
- Hypotheses `{testId, reason, modelId (observed or UNKNOWN), contextDigest (sha256 of redacted prompt), status}` are cached in a schema-versioned JSON store; same digest reuses the cached result.
- Prompt: only relative in-root paths; sensitive files (existing `isSensitive` policy) and snippets with detected secrets (existing `sensitive-value-scanner`) are withheld.
- Transport: existing decision contract only (`createContractDecide` over `unic-decision.mjs` `requestBatch`); remote inference, no local model.

Eval: `node scripts/uve/eval-semantic.mjs` over `tests/fixtures/uve-semantic/` (5 hidden-dependency cases). The fake-oracle number measures plumbing only. The live eval runs only when `UKIT_DECISION_BASE_URL` is set; otherwise it reports "live eval not run". No live eval has been run, so there is no measured model quality.
