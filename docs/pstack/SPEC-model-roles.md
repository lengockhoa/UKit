# Role→Model Inject Rule — Implementation Spec (v3 mechanic #4)

> Status: ready-to-implement spec. Ported from pstack `setup-pstack` (v0.15.3):
> per-role model mapping injected into context every turn, detection→validate→
> idempotent-write flow, budget ladder, `inherit-parent`/`auto` aliases.
> Owner: `src/core/runtimeConfig.js` (mapping) + route/hook emission (injection).
> Class: advisory — one always-injected text block; zero new machinery.

## 1. How pstack's Version Works (evidence)

- `setup-pstack` writes `~/.cursor/rules/pstack-models.mdc` with `alwaysApply: true` — Cursor injects it into every session, so every skill "reads" the mapping with zero file I/O. The rule text is simply present.
- Role labels match the skills' vocabulary exactly — that label parity is the real coupling: skills say "the configured bug-fix model", the rule maps `bug-fix → grok-4.7-xhigh-fast`.
- Comma list = panel: `arena runners: opus, sol, grok` → one subagent per entry; list length sets the count.
- Detection→validate→write: "Enumerate the model slugs you can pass to a Task subagent… Never write a real slug you have not confirmed is available." Rejected slug at spawn → closest same-family fallback + separate fix PR; never block the work.
- Budget ladder: `large/medium/small` maps the effort token of every slug (`max > xhigh > high > medium > low`); unresolvable target → same family, highest effort at/below target.
- Idempotent: overwrite the whole file; a rerun keeps user-changed roles.
- Aliases: `inherit-parent` / `auto` = run on the parent chat model (omit model param).

## 2. UKit Port — Components

### 2.1 Role vocabulary (extends existing tiers, doesn't replace them)

UKit already has cost tiers `lite | code | smart` (+ `vision` capability lane) and `MODEL_TIER_BY_CONTRACT` mapping lanes→tiers. The pstack lesson is **role labels**: skills and subagents reference *what the model is for*, not which tier it is.

Canonical role set (v3):

| Role | Default tier | Used by |
|---|---|---|
| `code` | `code` | feature/refactor/bug-fix delegates, swarm workers |
| `judgment` | `smart` | hardest changes, prose, final synthesis |
| `review-panel` | `smart, code, lite` | interrogate-style reviews — comma list = panel, one agent per entry |
| `fast-worker` | `lite` | explorers, miners, mechanical checks |
| `vision` | `vision` | image analysis (capability lane, unchanged) |

Config key (additive, `.ukit/storage/config.json`):

```json
"modelRoles": {
  "code": "code",
  "judgment": "smart",
  "review-panel": ["smart", "code", "lite"],
  "fast-worker": "lite",
  "vision": "vision"
}
```

Values are tier names or `inherit-parent` — never raw provider model IDs (provider-neutral rule unchanged). omp already has this pattern: `.omp/agents/*.md` `model:` fields resolve `@smol/@default/@slow` through `modelRoles` — the config unifies the vocabulary across all three engines.

### 2.2 Injection block (always in context)

Emitted by the route/hook as a static-ish block (changes only when config changes → cache-stable per config fingerprint):

```text
Model roles: code→code, judgment→smart, review-panel→smart+code+lite,
fast-worker→lite, vision→vision. Delegate via role name; inherit-parent = same model as parent.
```

Emission: appended to the route block on lanes that may delegate (`local-build`, `find-cause`, `shared-edit`, `map-impact`, `review-release`). Suppressed on `tiny-fix`/`local-fix` (Fast Path: no delegation anyway — the block would be dead context).

### 2.3 Validation rules (from pstack, adapted)

- A role value must be a known tier or `inherit-parent`; unknown values → config validation warning + fallback to default (never block).
- `review-panel` list length sets the panel count; single entry = single reviewer.
- No raw model IDs in config — tier names only; the host adapter resolves tier→actual model (existing behavior).

### 2.4 Steering

Users override per session naturally: "use smart for code role" → the injected block is the visible contract. Documented in the block itself.

## 3. Files Touched

| File | Change |
|---|---|
| `src/core/runtimeConfig.js` | `modelRoles` defaults + validation (tier names or `inherit-parent`; arrays for panels) |
| `template_project/ukit/storage/config.json` | `modelRoles` default block |
| `src/index/taskRouting.js` | emit role block on delegating lanes |
| `template_project/.claude/ukit/index/route-task.mjs` | literal mirror |
| `.omp/config.yml` modelRoles doc | align omp tier aliases to the same role vocabulary (doc only — resolution already exists) |
| `tests/core/runtimeConfig.test.js` | defaults, invalid value fallback, panel arrays |
| `tests/index/taskRouting.test.js` + parity test | emission on delegating lanes, suppression on fast lanes |

Non-goals: no per-task model switching at runtime (hosts fix model at process start — the M07 lesson), no provider IDs, no new agent files, no changes to existing tier resolution.

## 4. Acceptance

- `modelRoles` config validates; invalid entries warn + fall back, never block.
- Delegating-lane route output contains the role block; fast lanes do not.
- omp `@smol/@default/@slow` aliases and the new role names resolve to the same tiers (documented equivalence).
- Mirror parity green; block is byte-stable for unchanged config.
