# SPEC — C37: Remove OpenCode support entirely; detection steers users to delete, never reinstall

<!--
Written by the planner at handoff-create (Step 2, before PLAN.md tasks).
-->

## 1. Problem and context

UKit officially dropped OpenCode support long ago, yet the codebase still ships and
installs a full OpenCode lane:

- `src/cli/adapters.js:23-30` — adapter key `opencode` → `itemIds: ['multi-opencode-config']`,
  `managedPaths: ['opencode.json']`; aliases at `:78-79`; help text at `:84`.
- `src/manifest/selectItems.js:8` — `'multi-opencode-config'` in `OPTIONAL_ADAPTER_ITEM_IDS`.
- `manifests/platform.full.yaml:1810-1813` — item `multi-opencode-config` renders
  `templates/adapter-presets/opencode/opencode.template.json` → `opencode.json`.
- `manifests/hostCapabilities.yaml:30-39` — `opencode` host block.
- `templates/adapter-presets/opencode/opencode.template.json` — the preset itself.
- `src/core/ensureGitignore.js:18`, `.gitignore:59`, `templates/.gitignore:56` — ignore `opencode.json`.
- `src/core/uninstall.js:178,263` — removes `opencode.json` on uninstall.
- `src/core/runtimeConfig.js:13,93` — `VALID_AGENTS` includes `'opencode'`.
- `src/core/projectImportant.js:428-432` — OpenCode fallback wiring: if `opencode.json`
  exists, ukit treats OpenCode as installed (agentsFallback `AGENTS.md`) — this is the
  "self-reinstall/repair" path the user is complaining about.
- `src/core/status.js:17,27,174,229` — `'OpenCode'` label + wiring rows.
- `src/cli/commands/doctor.js:206-210` — `piWiring.opencode` check that repairs/validates.
- `src/cli/index.js:120-121` — `--tools` help lists `opencode`.
- Root `opencode.json` (gitignored live file) exists in this repo.
- Live `.ukit/storage/config.json` opencode blocks at `:56` and `:570` (mirror of
  `templates/ukit/storage/config.json:56,513`).

Why now: user explicitly ordered full removal — dead support surface confuses installs
and actively re-creates/repairs a file for an unsupported host.

## 2. Goals

- No code path in ukit can create, merge, repair, or select `opencode.json` ever again.
- When `opencode.json` IS detected in a project, every surface (install, `ukit status`,
  `ukit doctor`) prints a steer-to-remove warning and takes no write action on the file.
- Zero `opencode` references remain in shipped source, manifests, templates, rendered
  docs (CLAUDE.md/AGENTS.md), tests, and benchmark fixtures — except the intentional
  gitignore entries and the uninstall cleanup (see §14).
- Release 2.7.2 published to npm in the same cycle (release policy — mandatory).

## 3. Non-goals

- No auto-deletion of user `opencode.json` on install/status/doctor (data-loss safety;
  advise only). `ukit uninstall` still removes it — that is explicit user-initiated cleanup.
- No migration of `opencode.json` contents into other adapters.
- No changes to `.gitignore` / `templates/.gitignore` / `ensureGitignore.js` entries —
  kept deliberately (§14).
- No touching peer-session files in `docs/AI_REPORT/` or `scripts/perf/`.
- No removal of historical mentions in `docs/AI_HANDOFF/archive/`, `.ukit/storage/backups/`,
  `.ukit/storage/cache/` — frozen history.

## 4. User journeys

- **New install**: `ukit install` → no `opencode.json` is ever written; `--tools` help no
  longer lists it. If a stray `opencode.json` exists in the project → one warning line,
  install continues, file untouched.
- **Existing user with `opencode.json`**: `ukit status` shows an unsupported-warning row;
  `ukit doctor` reports a WARN (not FAIL, not repair) advising `rm opencode.json`.
- **Stale config**: user's `.ukit/storage/config.json` still lists `opencode` in an
  agents/VALID_AGENTS-validated field → runtimeConfig normalizes it out with a warning,
  does NOT hard-fail (steer-not-break).
- **Legacy scripts**: `--tools=opencode` → stderr warning + flag ignored, exit 0.
- **Uninstall**: `ukit uninstall` still deletes `opencode.json` (cleanup ukit created
  historically).

## 5. Functional requirements

- FR-001: Remove adapter `opencode` from `src/cli/adapters.js` (key :23-30, aliases
  :78-79, help :84). `getAdapter('opencode')` → undefined / unknown-adapter path.
  - Given: current adapters module. When: code reads adapter registry.
  - Then: no `opencode` key, no `multi-opencode-config` itemId anywhere.
  - Error cases: `--adapter opencode` / `--tools=opencode` → warn + ignore, exit 0.
- FR-002: Remove `'multi-opencode-config'` from `OPTIONAL_ADAPTER_ITEM_IDS`
  (`selectItems.js:8`) and delete manifest item `multi-opencode-config`
  (`platform.full.yaml:1810-1813`). `selectItems` output can never contain it.
- FR-003: `src/core/runtimeConfig.js` — drop `'opencode'` from `VALID_AGENTS` (:13,:93);
  add normalization: any legacy `'opencode'` value found in validated agent lists is
  stripped + `console.warn` steer message, config load still succeeds.
- FR-004: NEW `src/core/opencodeSteer.js` — shared helper:
  - `findOpencodeArtifacts(projectRoot): string[]` — returns existing paths among
    [`opencode.json`] (extensible list).
  - `opencodeSteerMessage(paths): string` — canonical copy:
    `[ukit] opencode.json detected — OpenCode is no longer supported. ukit will not install, repair, or merge this file. Remove it manually: rm opencode.json`
- FR-005: `src/core/projectImportant.js:428-432` — delete OpenCode fallback wiring; in its
  place call `findOpencodeArtifacts` and surface the steer warning (no installed-flag,
  no agentsFallback entry for opencode).
- FR-006: `src/core/status.js` — remove `'OpenCode'` label/wiring rows (:17,27,174,229);
  when artifacts detected print the steer warning line instead.
- FR-007: `src/cli/commands/doctor.js:206-210` — replace `piWiring.opencode` check with a
  WARN-level "unsupported file present — remove it" check using FR-004 helper. Never a
  FAIL, never auto-fix.
- FR-008: `src/cli/index.js:120-121` — drop `opencode` from `--tools` help; parsing
  `--tools=opencode` warns + ignores.
- FR-009: `src/core/uninstall.js:178,263` — KEEP `opencode.json` removal; strip any
  adapter-registry references to the deleted key.
- FR-010: Templates sweep — delete `templates/adapter-presets/opencode/`; remove opencode
  refs from `templates/instructions/core.md`, `templates/ukit/storage/config.json` (:56,:513),
  `templates/.omp/agents/{feature-implementer,bug-debugger}.md`,
  `templates/.claude/agents/{feature-implementer,bug-debugger}.md`,
  `templates/.claude/ukit/index/route-task.mjs` (`--adapter opencode` → remove from
  choices; unknown adapter falls back to default `claude` + stderr warning),
  `templates/docs/AI_HANDOFF/INDEX.md`,
  `templates/adapter-presets/claude/settings.local.json`.
- FR-011: `manifests/hostCapabilities.yaml` — delete `opencode` block (:30-39) entirely.
- FR-012: Fixtures — delete `tests/fixtures/doc-benchmark/hosts/opencode.yaml` and
  remove corpus entry `BMK-09` (and its expectations in the consuming test).
- FR-013: Live resync — delete root `opencode.json`; remove opencode blocks from live
  `.ukit/storage/config.json` (:56,:570); regenerate `CLAUDE.md`/`AGENTS.md` via
  `yarn docs:render`.
- FR-014: New cycle test `tests/manifest/c37OpencodeRemoval.test.js` asserting:
  manifest has no `multi-opencode-config` item; adapters registry has no `opencode`
  key; detection helper reports artifacts and NO install/status/doctor path writes them.
- FR-015: Release — bump `package.json` to `2.7.2`, CHANGELOG entry, WORKLOG entry,
  `npm publish --dry-run` then real `npm publish` (release policy, no permission needed).

## 6. Fullstack scope

### Backend
All listed `src/` files; new helper `src/core/opencodeSteer.js`.
### Database / schema / migrations
N/A — no DB.
### API contract
CLI flags: `--tools` no longer accepts `opencode` (warn+ignore); `--adapter opencode`
in route-task falls back to `claude` + warning.
### Frontend UI and state
N/A.
### Integration
projectImportant ↔ status ↔ doctor share FR-004 helper for detection + message.
### Security and permissions
Never delete/modify a user file outside explicit `ukit uninstall`.
### Performance
N/A — detection is one `existsSync` per known filename.
### Observability / logging
Steer warning via `console.warn` on stderr; doctor reports WARN row.
### Deployment and rollback
npm 2.7.2; rollback = 2.7.1 still on npm.

## 7. Data model

N/A — no entities. Invariant: `OPTIONAL_ADAPTER_ITEM_IDS`, `VALID_AGENTS`, adapter
registry, and hostCapabilities contain zero `opencode` entries after the change.

## 8. API contract

| Surface | Before | After |
|---------|--------|-------|
| `--tools=opencode` | selects adapter | stderr warn + ignore, exit 0 |
| `--adapter opencode` (route-task.mjs) | valid choice | unknown → fallback `claude` + stderr warn |
| `getAdapter('opencode')` | adapter object | undefined (unknown) |
| doctor `piWiring.opencode` | wiring check/repair | WARN row advising removal |
| status OpenCode rows | installed/wired labels | single steer-warning line when file present |

## 9. UI behavior

CLI text only. Canonical warning string fixed in FR-004 — all three surfaces must emit
the identical message (single source in `opencodeSteer.js`).

## 10. Edge cases

- `opencode.json` present but malformed/unreadable → detection is existence-only
  (`existsSync`); never parse it, never crash.
- Multiple surfaces in one run (install calls projectImportant + status) → warning may
  appear once per surface; do not dedupe across processes.
- Stale `.ukit/storage/config.json` with `opencode` in agent lists → normalize + warn,
  load continues (FR-003). Hard-fail would brick old installs — forbidden.
- User reruns `ukit install` after deleting the file → no warning, clean install.
- `ukit uninstall` on project where ukit never created the file → still removes it
  (documented cleanup behavior, unchanged from today).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| adapters registry | no opencode key/alias/help; `--tools=opencode` warn+ignore | `tests/cli/adapters.test.js`, `tests/cli/index.test.js` |
| manifest selection | `multi-opencode-config` absent from OPTIONAL ids + yaml | `tests/manifest/selectItems.test.js`, `tests/manifest/c33ApprovalSurface.test.js`, `tests/manifest/c37OpencodeRemoval.test.js` (new) |
| runtimeConfig | VALID_AGENTS clean; legacy `opencode` value normalized + warn, no throw | `tests/core/runtimeConfig.test.js`, `tests/core/runtimeConfigCompactDefault.test.js` |
| steer helper | detect present/absent; canonical message; never writes | `tests/core/opencodeSteer.test.js` (new) |
| status/doctor | warning row when file present; silent when absent; doctor WARN not FAIL | `tests/cli/statusCommand.test.js`, `tests/cli/doctorCommand.test.js` |
| install pipeline | no opencode.json written; warn when pre-existing | `tests/cli/install-prune.test.js`, `tests/integration/installPipeline.test.js` |
| uninstall | still deletes opencode.json | `tests/core/uninstall.test.js` |
| host capabilities | no opencode block; matrix consistent | `tests/consistency/hostCapabilityMatrix.test.js`, `tests/consistency/c33FreezeAudit.test.js` |
| benchmark fixture | opencode.yaml + BMK-09 gone | doc-benchmark consuming test (locate via `grep -rn "BMK-09\|doc-benchmark" tests/`) |
| package artifact | no `adapter-presets/opencode` in tarball | `tests/integration/packageArtifact.test.js` |

## 12. Acceptance criteria

- [ ] `grep -rni "opencode" src/ manifests/ templates/ tests/ package.json` returns zero
      hits EXCEPT intentional keepers: `ensureGitignore.js` ignore entry, `uninstall.js`
      cleanup, `opencodeSteer.js` + its test, c37 test, gitignore files.
- [ ] `yarn test` fully green at cycle end.
- [ ] `node -e` smoke: install into tmp dir with pre-existing `opencode.json` → file
      untouched, warning printed.
- [ ] `npm view @ngockhoale/ukit version` = `2.7.2` after publish.

## 13. Migration / upgrade steps

For existing installs: on next `ukit install`/`status`/`doctor`, users see the steer
warning if `opencode.json` exists; they remove it manually. Stale agent-list values are
auto-normalized with a warning (FR-003). No code migration needed.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Detection semantics | Warn + advise manual `rm`; never write/merge; never auto-delete | User asked "khuyến khích user remove"; auto-delete risks destroying user-authored config (data-loss) |
| Uninstall removes opencode.json? | Yes, keep | Explicit user-initiated cleanup; ukit historically created the file |
| VALID_AGENTS keeps 'opencode'? | Drop; normalize legacy values with warning | Full removal per request, but stale configs must not hard-fail (steer-not-break) |
| `--tools=opencode` / `--adapter opencode` | Warn + ignore / fallback to `claude`; exit 0 | Old scripts/docs may still pass it; hard error breaks automation for no gain |
| hostCapabilities entry | Delete entirely | File describes supported hosts; a `deprecated` marker is dead weight with zero consumers |
| Benchmark fixture + BMK-09 | Delete both | Fixture tests a capability that no longer exists; keeping it forces test exceptions |
| gitignore `opencode.json` entries | KEEP all three | Still correct advice (file shouldn't be committed); harmless; removal could cause accidental commits of leftovers |
| Warning copy | Single canonical string in `opencodeSteer.js` | Identical message across install/status/doctor; one place to edit |
| Root opencode.json | Delete live file | Repo itself must dogfood the removal |

## 15. Review checklist

- [x] Mọi FR testable (command hoặc assertion cụ thể).
- [x] Layers cover hoặc N/A có lý do (no DB/frontend).
- [x] Không instruction mơ hồ — exact paths, line anchors, canonical message.
- [x] Dependencies: T2 cần T1 (registry sạch); T3 cần T1 (host↔manifest matrix); T4 cần tất cả.
- [x] Phase 0 sweep: INDEX rỗng, RUN.md Phase=P2 chính là run này, không legacy carry-in.
