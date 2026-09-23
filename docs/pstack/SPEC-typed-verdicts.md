# Typed Verdicts + Patch-Id Currency — Implementation Spec (v3 mechanics #2+#3)

> Status: ready-to-implement spec. Ported from pstack `orch/store.ts` verdict enum,
> shipping playbook verdict-currency rule, and verifier≠author doctrine (v0.15.3).
> Owner: `template_project/.claude/ukit/runtime/execution-ledger.mjs` (verdict records) +
> `src/index/verificationPlan.js` (verdict emission) + Stop evaluation.
> Class: **state-checked** — rides the existing fail-closed Stop gate; this is the
> one mechanic where enforcement is literal, not advisory.

## 1. How pstack's Version Works (evidence)

- `orch/store.ts` (orchestrate playbook, ~1600 lines): TSV ledger with a **typed verdict enum** — `live-ui-verified | unit-test-verified | type-check-only | verifier-blocked | verifier-failed` — each entry carrying `(pr, sha, verdict, evidence, verifier, ts)`. `ledger.check(pr, sha)` exists so a coordinator can confirm a verdict still applies to the *current* SHA.
- shipping playbook step 1: "Safe means a verdict from an agent that did not write the code. CI green is not a verdict, and an approving bot review is not a verdict."
- shipping step 3 (verdict currency): record `head SHA + base SHA + git patch-id` at verdict time; before landing, recompute the base→head patch-id; when patches differ only in tests/docs/lint config, rebuild at current head; "Never use matching commit messages or a green check from an older SHA as a substitute."
- swarm worker schema: `PASS | ISSUES | BLOCKED` + exact SHAs + method; a result missing SHAs/method is dropped and rerun once; a second miss records a gap — "a gap does not count as a pass."

## 2. UKit Port — Components

### 2.1 Verdict record (extends the ledger, not a new store)

Today the ledger keeps booleans (`writeSucceeded`, `verificationSucceeded`, `targetedVerificationSucceeded`, `sourceSucceeded`). v3 adds one optional record per verification event — additive fields on the existing ledger entry, no new file:

```js
verdict: {
  kind,        // 'live-verified' | 'test-verified' | 'check-only' | 'blocked' | 'failed'
  evidence,    // pointer, never prose: command id, file:line, artifact path
  verifier,    // 'self' | '<agent-name>' | '<model-role>' — verifier≠author is data, not doctrine
  headSha,     // git rev-parse HEAD at verdict time (null if unavailable)
  baseSha,     // merge-base with the integration branch when known (null ok)
  patchId,     // `git diff <base>..<head> | git patch-id --stable` (null when no base)
  ts,          // ISO8601
}
```

Mapping from today's booleans: `verificationSucceeded` → `test-verified`; targeted-plan match → `test-verified` with `evidence` = routed command id; a run that only type-checks/lints → `check-only` (does **not** satisfy `verification-evidence` for lanes requiring runtime proof); UI/runtime-surface proof → `live-verified`.

`check-only` is the key addition: it makes "it compiles" legible as a *weaker* verdict instead of a pass — the prove-it-works principle as data.

### 2.2 Verdict currency check (patch-id)

New ledger helper `verdictCurrent(verdict, {cwd})`:

1. `verdict == null` → not current.
2. `headSha !== current HEAD` → recompute `git diff baseSha..HEAD | git patch-id --stable`; equal → current (rebase/reorder only); different → stale.
3. Diff limited to `*.test.*`, `*.spec.*`, `docs/**`, `*.md`, lint/format config → stale-but-recoverable: one rebuild at current head restores currency (record new verdict, keep old as superseded).
4. No `baseSha`/`patchId` recorded → fall back to `headSha === HEAD` only.

Cost: two git calls, only at Stop-evaluation when a verdict exists — inside the existing ledger budget, no new hook.

### 2.3 Stop-gate integration (the enforcement)

`evaluateCompletion` gains one rule, additive:

- `verification-evidence` is satisfied only by a **current** verdict of kind `test-verified` or `live-verified` (or today's boolean path when no verdict record exists — backward compatible).
- A stale verdict produces a specific recovery instruction: `Verification verdict is stale (head moved since <sha>). Re-run the routed verification at current head.` — not a generic "run verification".
- `check-only` verdict + lane requiring runtime proof → recovery instruction naming the missing surface: `check-only does not satisfy this lane; verify on the real surface (run the feature / inspect the artifact).`

### 2.4 Verifier≠author

`verifier` field records who produced the verdict: `self` for the working agent, agent name/role when a subagent ran the check. Stop gate does not require ≠author in v3 (too strict for solo lanes) — but the ledger *records* it, so M05 evaluation can measure how often self-verdicts vs independent verdicts correlate with post-done failures. Data first, gate later.

### 2.5 Emission side (verificationPlan)

`deriveVerificationPlan` gains an optional `verdictKind` hint per routed command: commands that are test runners → expected `test-verified`; type-check/lint-only plans → `check-only` (and the route line says so: `verify: check-only insufficient for this lane` when the lane requires more). This makes the *plan* honest about what its own commands can prove.

## 3. Files Touched

| File | Change |
|---|---|
| `template_project/.claude/ukit/runtime/execution-ledger.mjs` | verdict record write path (extend existing receipt write), `verdictCurrent()`, stale/check-only branches in `evaluateCompletion` + recovery instructions |
| `src/index/verificationPlan.js` | `verdictKind` hint per routed command |
| `src/index/taskRouting.js` | none — verdict lives in ledger, not route (keeps M01.1 route stable) |
| `template_project/.claude/hooks/*.sh` | verification-recording hook passes verdict fields through (same payload path as existing receipts) |
| `tests/hooks/executionLedgerCli.test.js` | verdict write/read, stale patch-id, check-only rejection, recovery-instruction text |
| `tests/fixtures/` | git-repo fixture with rebase + tests-only-diff cases for `verdictCurrent` |

Non-goals: no verdict UI, no cross-session verdict DB, no enforced verifier≠author, no patch-id on lanes without a git repo (null-safe).

## 4. Acceptance

- A verdict written at SHA X evaluates current at X, stale after a content change, current after a pure-rebase (same patch-id), recoverable after a tests/docs-only diff.
- `check-only` verdict cannot satisfy `verification-evidence` on lanes whose contract requires runtime/test proof; produces the named recovery instruction.
- Stale verdict produces the stale-specific recovery instruction, not a generic one.
- All existing ledger/Stop tests stay green (additive path only).
- No new store, no new hook, no route-schema change.
