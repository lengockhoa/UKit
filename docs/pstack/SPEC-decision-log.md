# Decision Log (TSV) + Cross-Model Audit — Implementation Spec (v3 mechanic #8)

> Status: ready-to-implement spec. Ported from pstack `show-me-your-work` + `log.sh`
> (v0.15.3): append-only TSV, pointer-only evidence, supersede-never-edit,
> formula-injection guard, transcript audit, different-family reviewer.
> Owner: execution ledger (format) + WORKLOG convention (surface).
> Class: state-checked (the file) + advisory (the audit step).

## 1. How pstack's Version Works (evidence)

- One append-only TSV `decisions.tsv`, columns `ts / phase / decision / why / evidence / result`.
- Evidence is "a pointer, not prose … commit SHA, PR number, `file:line`, or an artifact path. Never a paragraph."
- Append-only: "A wrong call gets a new row that supersedes it. Never edit or delete history."
- `log.sh` (68 lines): stamps ISO8601, writes header on first use, strips tabs/newlines/CR, and **prefixes any cell starting with `=`, `+`, `-`, `@` with `'`** — attacker-controlled evidence (PR titles, filenames) must not become formula execution when a reviewer opens the file in a spreadsheet.
- Granularity: "decision points and checkpoints, not every action … For loop runs, one row per iteration."
- End-of-run audit against the transcript: "Every row maps to a real action. Cut invented or aspirational entries … Fix the log, not the story."
- Cross-model review: "spawn a subagent on a different model family from the one that did the work. Self-review is not a substitute"; flags weak evidence, unproven verification claims, hindsight-risky choices; every reply ends with an "Attention" section led by `reviewed by <model>`.
- Format ownership: "Other skills route their audit trail here instead of inventing one."

## 2. UKit Port — Components

### 2.1 File + format

`.ukit/storage/decisions.tsv` (per project, gitignored by default — committed only when a reviewer needs the trail, matching pstack's local-by-default rule).

```text
ts	phase	decision	why	evidence	result
2026-09-23T09:14:02+07:00	route	chose shared-edit over local-fix	impact catalog flagged templates/ mirror	src/index/impactCatalog.js:88	correct — mirror parity required
```

Writer: a small helper `decision-log.mjs` next to `execution-ledger.mjs` (or a function inside it — prefer inside, one store owner) exposing `appendDecision({phase, decision, why, evidence, result})`:

- ISO8601 ts, header on first use, strip `\t\n\r` from cells.
- **Formula-injection guard**: prefix cells starting with `=`, `+`, `-`, `@` with `'`. Non-negotiable — evidence cells carry attacker-influenceable strings.
- Append-only API: no update/delete functions exist. A wrong call = a new row whose `result` says `supersedes row <ts>`.

### 2.2 What gets logged (granularity rule)

Decision points and checkpoints, not actions: route escalations, hypothesis rejections (M02' bug-fix policy step 5 already requires keeping them — this is where they go), approach forks, verdict records (SPEC-typed-verdicts), rollback/stage changes, one row per autonomous-loop iteration. Not: every file read, every edit, every tool call — the ledger already has those.

### 2.3 End-of-run audit (advisory step)

On Stop-gate pass for mutating lanes ≥ `local-build`, the completion reply contract gains one optional line when a decisions.tsv exists for the session: `decision trail: .ukit/storage/decisions.tsv (N rows)`. The audit itself — "every row maps to a real action; fix the log, not the story" — is a self-check instruction in the workflow policy text, not a runtime gate in v3.

### 2.4 Cross-model audit (optional, on request or R3+)

When the user asks for a reviewable trail (or lane is `shared-edit`/`map-impact`/`review-release`): spawn one subagent on a *different tier* than the worker (per SPEC-model-roles: worker `code` → reviewer `smart` or `lite`) with the TSV + diff; it flags weak evidence, unproven verification claims, hindsight-risky choices. Reply ends with `reviewed by <role>` in an Attention section. Advisory in v3 — no gate.

## 3. Files Touched

| File | Change |
|---|---|
| `template_project/.claude/ukit/runtime/execution-ledger.mjs` | `appendDecision()` + formula-guard + header init (inside the existing store owner — no new file) |
| `template_project/.claude/ukit/index/route-task.mjs` | no change — logging is runtime, not route |
| `src/index/taskRouting.js` | workflow policy text gains the audit-trail line (with SPEC-playbook-todo) |
| `.gitignore` template | `.ukit/storage/decisions.tsv` ignored by default |
| `tests/hooks/executionLedgerCli.test.js` | append, header-once, cell sanitization, formula-guard, append-only (no update API) |

Non-goals: no TSV parsing back into routes, no cross-session mining, no committed-by-default, no audit gate in v3.

## 4. Acceptance

- `appendDecision` writes header once, appends rows, sanitizes control chars, formula-guards `=+-@` cells.
- No update/delete path exists (API-level append-only).
- Bug-fix policy's rejected-hypotheses step writes rows (integration with SPEC-playbook-todo).
- Existing ledger tests green; file is gitignored in installed projects.
