# SPEC — C36: Steer omp through its native 3-layer roles (smol/default/slow)

## 1. Problem and context

omp natively defines tier roles `smol` / `default` / `slow` (verified: `omp config get cycleOrder` → `["smol","default","slow"]`; CLI flags `--smol`/`--slow`/`--plan`; aux roles `plan`/`task`/`advisor` exist). Any role left unset falls back to `default`.

UKit currently ships only custom roles `lite`/`code`/`smart`/`vision` in `templates/.omp/config.yml` `modelRoles`, and `.omp/agents/*` frontmatter binds `@lite`/`@code`/`@smart`/`@vision`. Consequences:

- An unset omp role falls back to `default`, which UKit does NOT pin — verified effective `modelRoles` in this repo resolves `default` to a user-global `google-antigravity/gemini-3.8-flash`, i.e. silently off the UNIC gateway.
- UKit's steering ignores omp's native tier machinery (`cycleOrder`, `--smol`/`--slow` flags, default fallback contract).

Verified current state: `templates/.omp/config.yml` modelRoles = `{lite: unic-lite, code: unic-code, smart: unic-smart, vision: unic-vision}`; agent bindings: `ukit-small-task-maintainer @lite`, `feature-implementer @code`, `bug-debugger @code`, `handoff-planner @smart`, `code-reviewer @smart`, `ukit-vision-analyst @vision`; `src/core/ompConfigMerge.js` §7.3 splices the WHOLE existing `modelRoles` block over the rendered one (so new template keys never reach existing installs).

## 2. Goals

- `.omp/config.yml` `modelRoles` pins all three native roles: `smol: unic-lite`, `default: unic-code`, `slow: unic-smart`, plus `vision: unic-vision`, plus backward-compat aliases `lite`/`code`/`smart` → same UNIC names.
- All six shipped `.omp/agents/*` bind the native roles (`@smol`/`@default`/`@slow`; vision stays `@vision`).
- `orchestration.modelTiers` gains an `ompRole` field per tier mapping the internal tier name to the omp role.
- `mergeOmpConfig` upgrades `modelRoles` handling from whole-block preserve to per-key union (add new rendered keys, preserve all existing keys incl. user-owned `plan`/`task`/`advisor`/custom).
- Docs/commands/consistency tests updated; release 2.7.1 prepared (version bump + changelog + dry-run; real publish deferred to the release step per policy precedent).

## 3. Non-goals

- Do NOT pin `plan`/`task`/`advisor` in the template — user-global owns them; per contract, unset aux roles fall back to `default` which is now pinned to `unic-code`.
- Do NOT set `modelRoleStorage` — leave omp's default (global) untouched.
- Do NOT change Claude-side surface (`.claude/agents/*` keep literal `haiku`/`sonnet`/`opus`/`unic-vision`).
- Do NOT rename internal tier names (`lite`/`code`/`smart`/`vision` stay in `modelTiers`, `escalation.tierOrder`, `handoff-model-guard.sh`, `subagents.smallTaskModel`, docs prose).
- No real `npm publish` inside task waves (deferred to release step; dry-run only).

## 4. User journeys

- Fresh install: `.omp/config.yml` renders with native roles pinned; omp session default → `unic-code`; `--smol`/`--slow`/`cycleOrder` all resolve to UNIC tiers; agents bind native roles.
- Existing install on `ukit update`: `mergeOmpConfig` adds `smol`/`default`/`slow` (and any other new rendered keys) while preserving the user's existing map entries verbatim (e.g. `smart: my-model`, `advisor: …`).
- Agent with stale `@lite`/`@code`/`@smart` frontmatter (old ukit versions, third-party agents): still resolves via the retained compat aliases.
- End user with their own global `default`: project-level pin wins for the shipped roles; their aux-role globals (`advisor` etc.) are preserved by the merge.

## 5. Functional requirements

- FR-001: `templates/.omp/config.yml` `modelRoles` becomes exactly:
  ```yaml
  modelRoles:
    smol: unic-lite
    default: unic-code
    slow: unic-smart
    vision: unic-vision
    lite: unic-lite
    code: unic-code
    smart: unic-smart
  ```
  (order: native roles first, compat aliases last under a comment). Header comment updated: the "three cost tiers" maintainer note now refers to `smol`/`default`/`slow`; alias comment records why `lite`/`code`/`smart` are kept.
  - Given: template file. When: rendered at install. Then: all 7 keys present, values as above; no `plan`/`task`/`advisor`/`modelRoleStorage` keys.
- FR-002: agent frontmatter in `templates/.omp/agents/`:
  - `ukit-small-task-maintainer`: `model: "@smol"` (and its line-14 "Default intended model" prose → `unic-lite` via `@smol`).
  - `feature-implementer`, `bug-debugger`: `model: "@default"`.
  - `handoff-planner`, `code-reviewer`: `model: "@slow"`.
  - `ukit-vision-analyst`: `model: "@vision"` (unchanged; its comment stays).
- FR-003: `orchestration.modelTiers.<tier>.ompRole` added in ALL THREE sources that must stay mirrored: `src/core/runtimeConfig.js` defaults, `templates/ukit/storage/config.json`, and live `.ukit/storage/config.json`. Values: `lite→"smol"`, `code→"default"`, `smart→"slow"`, `vision→"vision"`. No validation code required (modelTiers has no validator today); mirror test covers drift.
- FR-004: `src/core/ompConfigMerge.js` — replace the whole-block `modelRoles` splice (§7.3) with a per-key union:
  - Parse `existing.modelRoles` and `rendered.modelRoles` as maps.
  - Output map = existing entries verbatim, PLUS rendered keys absent from existing, appended after existing entries (rendered order).
  - The spliced `modelRoles:` block is regenerated via `YAML.stringify` of the merged map (indented 2 spaces under `modelRoles:`), preserving the rendered header comments above the block. If existing has no `modelRoles` map, rendered block passes through untouched.
  - `report.preservedModelRoles` stays true whenever an existing map was merged; add `report.addedModelRoleKeys: string[]` (e.g. `["smol","default","slow"]` for a C35-era file).
  - Given existing `{lite,code,smart: my-model,vision, advisor: x}` + rendered FR-001 map → output keeps `smart: my-model` + `advisor: x`, adds `smol/default/slow` with UNIC values.
  - Idempotency: `merge(merge(x)) === merge(x)` still holds (second pass adds zero keys).
- FR-005: text/docs updates — replace "`@lite` / `@code` / `@smart`" frontmatter references with "`@smol` / `@default` / `@slow`" in: `templates/.omp/RULES.md` (~L43-48, L75), `templates/.omp/README.md` (~L29-41), `templates/instructions/core.md` L136, `templates/instructions/overlays/omp-rules.md` L40-45,L72, `templates/.claude/commands/ukit/handoff-{create,implement,review,fullstack}.md` (the "omp model tiers" notes + `model: "@lite"/"@code"/"@smart"` binding text), `templates/.claude/ukit/index/unic-gateway.mjs` comment L38-39, `manifests/hostCapabilities.yaml` L48 note, `docs/UKIT_INTERNALS.md`, `docs/CODE_MAP.md`, root `CLAUDE.md`/`AGENTS.md` (the `model:` `@lite`/`@code`/`@smart`/`@vision` clause), `templates/docs/UKIT_INTERNALS.md` if it carries the same clause. Contract-map rows update: `tiny-fix → @smol` · code-tier rows → `@default` · `review-release → @smart`→`@slow`. English "tier" prose (lite/code/smart) stays — those are UKit tier names, not omp roles.
- FR-006: tests updated/added per §11; all green.
- FR-007: `package.json` version `2.7.0` → `2.7.1`; `CHANGELOG.md` entry; `docs/WORKLOG.md` entry; `npm publish --dry-run` clean (real publish deferred to release step).

## 6. Fullstack scope

### Backend
`src/core/ompConfigMerge.js` (FR-004), `src/core/runtimeConfig.js` (FR-003 defaults).
### Database / schema / migrations
`.ukit/storage/config.json` live file — add `ompRole` to each `modelTiers` entry (FR-003). `.omp/config.yml` + `.omp/agents/*` live copies — resynced by orchestrator after implementation (gitignored; equivalent to `ukit update` output).
### API contract
N/A — no API.
### Frontend UI and state
N/A.
### Integration
omp role resolution: frontmatter `@role` → `modelRoles.<role>` → UNIC model. Merge path: install/update → `diffInstallPlan` → `mergeOmpConfig` for `.omp/config.yml` targets.
### Security and permissions
Pinning `default: unic-code` changes the effective model for unset roles (was: leaked to user global). Deliberate per user contract "fallback = default".
### Performance
N/A.
### Observability / logging
`report.addedModelRoleKeys` new field; existing `preservedModelRoles` retained.
### Deployment and rollback
Wave commits revert independently; merge behavior is additive (downgrade-safe: extra keys in map are inert to older ukit).

## 7. Data model

`modelRoles` map (`.omp/config.yml`): keys `smol|default|slow|vision|lite|code|smart` → string UNIC model names.
`modelTiers.<tier>` objects gain optional string field `ompRole` ∈ `{"smol","default","slow","vision"}`; consumed by docs/tests today, available to future routing code. `escalation.tierOrder` unchanged (`["lite","code","smart"]` — internal tier names).

## 8. API contract

`mergeOmpConfig(existingText, renderedText)` → `{ text, report }`; `report` gains `addedModelRoleKeys: string[]` (empty array when nothing added). No other signature changes.

## 9. UI behavior

N/A — CLI/templates only.

## 10. Edge cases

- C35-era `.omp/config.yml` (only lite/code/smart/vision): merge adds smol/default/slow; user values kept.
- User overrode a native key already (`default: my-model`): preserved, NOT overwritten — "user wins" per-key, matching existing preserve semantics.
- User deleted a shipped key deliberately: re-added on next update (accepted — same semantics as today for absent keys; only *changed* values are preserved).
- `existing.modelRoles` absent/not a map: rendered block used as-is.
- Old frontmatter `@code` on a new install: resolves via compat alias.
- omp global `modelRoles` (plan/task/advisor): untouched by template and merge (extra top-level keys in project file preserved by §7.6 as before).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| omp config surface | native roles present w/ correct UNIC values; compat aliases present; no plan/task/advisor/modelRoleStorage; all 6 agents bind expected @role | `tests/handoff/cycle36/omp-native-tiers.test.mjs` (new) |
| parity | EXPECTED_MODELS map → @smol/@default/@slow/@vision; aliasKey map → smol/default/slow/vision; vision-analyst body still free of cost-tier role refs (extend ban list to `@smol`/`@default`/`@slow` too) | `tests/consistency/ompAgentParity.test.js` (edit) |
| fingerprint | `OMP_TIER_ROLES` {lite:smol, code:default, smart:slow, vision:vision}; `OMP_MODEL_ROLES` covers all 7 keys; agent binds `@OMP_TIER_ROLES[tier]`; config contains every role→label | `tests/fixtures/mappingFingerprint.js` + `tests/consistency/mappingFingerprint.test.js` (edit) |
| modelTiers schema | `ompRole` asserted per tier in runtimeConfig defaults AND template config mirror check stays green | `tests/handoff/cycle4/config-orchestration.test.mjs` (edit) |
| merge | (a) old-shape existing + new rendered → adds smol/default/slow, preserves all existing incl. extras, `addedModelRoleKeys` correct; (b) user override of `default` preserved while other keys added; (c) idempotency incl. added keys; (d) existing case-3 assertions still pass (PRESERVE_FIXTURE gains nothing? — it will gain smol/default/slow; update expected parsed map accordingly) | `tests/core/ompConfigMerge.test.js` (edit fixtures+add cases) |

## 12. Acceptance criteria

- [ ] `grep` of `templates/.omp/config.yml` shows all 7 modelRoles keys with correct values.
- [ ] `grep '^model:' templates/.omp/agents/*.md` → `@smol`/`@default`/`@slow`/`@vision` per FR-002 map.
- [ ] `modelTiers` in all 3 config sources carry `ompRole`.
- [ ] `mergeOmpConfig` on a C35-shape config outputs native keys added + user keys preserved; `report.addedModelRoleKeys` populated.
- [ ] `yarn test tests/handoff/cycle36 tests/core/ompConfigMerge.test.js tests/consistency/ompAgentParity.test.js tests/consistency/mappingFingerprint.test.js tests/handoff/cycle4/config-orchestration.test.mjs` green; wave-boundary `yarn test` green.
- [ ] No doc still tells agents to bind `@lite`/`@code`/`@smart` (compat aliases documented as aliases only).
- [ ] `npm view` untouched this cycle; `package.json` = 2.7.1; `npm publish --dry-run` clean.

## 13. Migration / upgrade steps

1. Land template + code changes (waves).
2. Orchestrator resyncs live copies in this repo: `.omp/config.yml` (via `mergeOmpConfig` path or `ukit update`), `.omp/agents/*.md` (copy templates), `.ukit/storage/config.json` (add `ompRole` fields).
3. End-user installs migrate automatically on `ukit update` via FR-004 merge.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Rename frontmatter to native roles, or keep @lite/@code/@smart as aliases? | **Rename to @smol/@default/@slow**, keep old keys as compat aliases in modelRoles | User asked to steer via omp's native 3 layers; native roles unlock `cycleOrder`/`--smol`/`--slow` semantics; aliases keep old frontmatter working. |
| Pin `default`? | **Yes — `default: unic-code`** | User contract "fallback = default"; unpinned `default` leaks to user-global Gemini (verified). |
| Pin `plan`/`task`/`advisor`? | **No** | User-owned globals; unset aux roles fall back to pinned `default` anyway; pinning would override user prefs. |
| `modelRoleStorage`? | **Absent** | omp default (global) is correct; no need to pin. |
| Merge strategy for new keys? | **Per-key union, user wins on conflicts** | Whole-block preserve (current) would never deliver smol/default/slow to existing installs. |
| `ompRole` in modelTiers? | **Add field, internal tier names unchanged** | Keeps `tierOrder`/`handoff-model-guard` semantics stable while documenting the omp binding. |

## 15. Review checklist

- [x] Mọi FR testable (command/assertion given).
- [x] Fullstack sections covered or N/A with reason.
- [x] No vague instructions — exact keys, values, file paths.
- [x] Dependencies noted (T4 docs depend on T1 role names; merge tests depend on T1 rendered shape).
- [x] Phase-0 sweep: INDEX empty, no legacy work carried in.
