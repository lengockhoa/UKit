# SPEC — cycle-41: omp permission posture parity (routine auto-allow, destructive-only gates)

## 1. Problem and context

User report (verbatim): "có vẻ như các lệnh của omp bị chặn khá nhiều trong
khi bên claude code không hề bị chặn… tôi chỉ lo lắng về xoá sạch data hay
xoá nhiều thứ thôi. chứ cũng chưa quan tâm mấy tới mấy cái lệnh edit hay
npm build này nọ đâu" (screenshots #19–#21).

P2 source verification found the config surface is already
allow-by-default (C34 removed `approvalMode: write`; C35 pinned
`approvalMode: yolo` + all-allow tool map + `*` allow pattern). The
remaining over-gating lives in three concrete places:

1. **`rm -rf *` static catch-all** in `templates/.omp/config.yml`
   `bash.patterns` and `Bash(rm -rf:*)` in
   `templates/.claude/settings.json` deny EVERY `rm -rf` — including the
   allowlisted cleanup targets (`dist`, `build`, `node_modules`, …) that
   `block-dangerous` is designed to let through with realpath containment.
   The static deny outranks the hook, so routine cleanup is blocked on both
   hosts, and on omp it surfaces as a block/prompt dialog.
2. **`src/core/ompConfigMerge.js` prompt→deny coercion**: preserved user
   `bash.patterns` with `approval: prompt` are rewritten to `deny` on
   `ukit install/update`. A legacy broad pattern (worst case `*`) becomes a
   global brick — silent, because the coercion is only recorded in a
   report field.
3. **Doctor blind spot**: `permissionDoctor` only counts literal
   `prompt`/`ask` values. A rendered `approvalMode: write` (or missing
   pin) under `permissionMode: unattended` reproduces C34's prompt storm
   and passes every current check.

Kept deliberately (see §14): `eval: deny` (payload invisible to text
gates), protected-file guards, generic non-allowlisted `rm -rf` hook gate,
model-guard, hard-cap gate, secrets guard.

## 2. Goals

- `rm -rf <allowlisted-cleanup-dir>` inside project root runs with no
  prompt on omp AND no deny on claude.
- Every other `rm -rf` still gated by the fail-closed hook
  (ask→block on omp, deny on claude) — mass deletion stays gated per the
  user bar.
- Routine commands (edit/write, npm/yarn/node, git non-destructive,
  non-destructive compound commands) never prompt under `unattended`.
- Preserved user `prompt` patterns never become denies; `ukit doctor`
  FAILs on an unpinned `approvalMode` under `unattended`.

## 3. Non-goals

- No change to `eval` approval posture or the `allowUnsafeEval` knob
  semantics (kept `deny` by default).
- No change to `block-dangerous` verdict logic, `protect-files`,
  `sensitive-data-guard`, `handoff-model-guard`, `context-hardcap-gate`,
  or bridge ask→block conversion.
- No codex surface work; no new CLI commands; no omp-version probing.
- Do NOT weaken the four hard-deny rm entries (`/`, `~`, `.`, `..`) or any
  git-destructive/dd/mkfs/fork-bomb deny.

## 4. User journeys

- Maintainer runs `ukit install` / `ukit update` → rendered `.omp/config.yml`
  + `.claude/settings.json` carry the narrowed deny set; a stale config
  with legacy `prompt` patterns merges to `allow` coercions, reported.
- Agent on omp runs `rm -rf dist && yarn build` → no deny pattern matches →
  `*` allow → bridge `block-dangerous` allows `dist` (realpath inside
  root) → command runs silent.
- Agent runs `rm -rf ~/Documents` → surface deny (`rm -rf ~*`) + hook
  unsafe-target verdict → blocked. `rm -rf random-dir` → no surface deny →
  hook generic-rm gate → ask→block on omp / deny on claude.
- Agent runs `yarn test`, `npm run build`, `git commit`, `git push`,
  Edit/Write on normal files → no prompt, no gate.
- `ukit doctor` on an install where `approvalMode` drifted to `write` →
  FAIL `omp-approval-mode-not-pinned` with install-repairable remedy.

## 5. Functional requirements

- FR-001: Remove `- match: "rm -rf *" / approval: deny` from
  `templates/.omp/config.yml` `bash.patterns`; keep the four hard-deny rm
  entries and update the comment block to state the hook is the authority
  for generic rm.
  - Given: rendered template. When: parsed. Then: no pattern matching a
    bare `rm -rf <relative-dir>` carries `deny`.
- FR-002: Remove `Bash(rm -rf:*)` from `templates/.claude/settings.json`
  `permissions.deny`; keep `Bash(rm -rf /:*)`, `~`, `..`, `.`.
- FR-003: Remove `{ id: 'rm-rf-any', … }` from `CANONICAL_DENY` in
  `src/core/permissionPolicy.js` (host-deny tier only; hard-deny entries
  untouched). `compilePermissionPolicy` output must no longer contain the
  generic rm deny; all other rules unchanged.
  - Error case: unknown mode/host still throws `UKIT_EPOLICY`.
- FR-004: `src/core/ompConfigMerge.js` — preserved existing-only
  `bash.patterns` entries with `approval: prompt` are written back with
  `approval: allow` (was `deny`); `coercedPromptPatterns` report field is
  kept (or renamed with test updates) and still records the coerced match
  strings. Preserved `deny`/`allow` entries unchanged.
  - Error case: malformed pattern entries (non-string match) skipped as
    today.
- FR-005: `src/core/permissionDoctor.js` — new check
  `omp-approval-mode-not-pinned`: when declared mode is `unattended` and
  `.omp/config.yml` exists, FAIL unless
  `tools.approvalMode === 'yolo'`; remediationClass `install-repairable`,
  remedy `Run ukit install to re-pin approvalMode`. Not applicable (skip,
  not fail) when `.omp/config.yml` absent. Missing `approvalMode` key
  under unattended also fails (the pin is required, not optional — C35
  TASK-009 rationale).
- FR-006: Tests per §11. New posture suite must assert both directions:
  routine NOT prompted/denied AND destructive still denied.
- FR-007: `tests/manifest/c38ApprovalInvariants.test.js` updated so its
  canonical deny expectations match the narrowed `CANONICAL_DENY` (drop
  the `rm -rf *`/`Bash(rm -rf:*)` expectations only; all other entries
  stay).

## 6. Fullstack scope

### Backend
`src/core/permissionPolicy.js`, `src/core/ompConfigMerge.js`,
`src/core/permissionDoctor.js`.
### Database / schema / migrations
N/A — no storage schema change. `ompConfigMerge` still writes `.bak`
backups; no migration file.
### API contract
- `compilePermissionPolicy` — same signature; `deny` array loses the
  generic rm entries for all three hosts.
- `mergeOmpConfig` report: `coercedPromptPatterns` semantics change
  (prompt→allow); field name kept unless a rename simplifies tests —
  executor decides, must update all references.
- `inspectPermissions` — returned `checks` gains the new pin-check entry;
  `failures` may include `omp-approval-mode-not-pinned`.
### Frontend UI and state
N/A.
### Integration
Rendered surfaces (templates) ↔ canonical policy (permissionPolicy) ↔
doctor assertions must move in lockstep — the deny-loss check compares
surfaces to `CANONICAL_DENY`.
### Security and permissions
This cycle IS a permission change. Invariants: hard-deny entries
unchanged; generic `rm -rf` gate remains via fail-closed hook
(crash/timeout/unparseable → deny); protected-file and secrets guards
unchanged; `eval` stays `deny`.
### Performance
N/A — hook latency unchanged (one fewer pattern).
### Observability / logging
Merge report keeps recording coerced patterns; doctor surfaces the new
check in human + `--json` output.
### Deployment and rollback
Ships via `ukit install/update` re-render + `npm publish` same cycle.
Rollback = revert commit; no persisted state changes.

## 7. Data model

N/A — no entities. `CANONICAL_DENY` loses one frozen entry (`rm-rf-any`).

## 8. API contract

Covered in §6 API contract — no HTTP endpoints.

## 9. UI behavior

N/A — doctor output gains one check line (§5 FR-005).

## 10. Edge cases

- `rm -rf dist/` (trailing slash), `./dist`, `dist/sub` — allowlisted via
  hook `SAFE_ONE_TARGET_RE`; must pass both surfaces + hook.
- `rm -rf ..` / `rm -rf .` — stay hard-denied (they are also allowlist-
  adjacent strings; the deny must win).
- Compound `yarn build && rm -rf dist` — deny check is per-segment;
  `rm -rf dist` no longer denied, falls to approvalMode → allow under
  yolo; hook then allowlists the rm segment.
- Compound `echo ok && rm -rf ~` — `rm -rf ~*` deny still fires on the
  segment.
- User config with `bash.patterns: [{match: "*", approval: prompt}]` →
  merged to `allow` (must NOT become global deny).
- `.omp/config.yml` absent → doctor pin-check skipped (applicable:false),
  not failed.
- `permissionMode: interactive|safe-auto` → pin-check not applied
  (prompts are legal there); `approvalMode` may be anything.
- Symlinked `dist` pointing outside project root — hook realpath
  containment still refuses (unchanged).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| omp surface posture | routine allow, destructive deny, compound allow, `rm -rf *` absent | `tests/manifest/c41OmpPosture.test.js` (new) |
| claude surface parity | `Bash(rm -rf:*)` absent; hard-deny rm entries present | `tests/manifest/c41OmpPosture.test.js` or c38 update |
| canonical policy | `rm-rf-any` gone; other entries intact; EPOLICY errors kept | `tests/core/permissionPolicy.test.js` (extend) + `tests/manifest/c38ApprovalInvariants.test.js` |
| hook gate | `rm -rf dist`→pass; `rm -rf dir`→ask/deny; symlink escape→refuse | `tests/hooks/blockDangerousModule.test.js` (extend) |
| merge | prompt→allow coercion + report; `*`-prompt not global deny; absent-patterns no-op | `tests/core/ompConfigMerge.test.js` |
| doctor | unpinned approvalMode FAIL; yolo pass; absent file skip; interactive mode skip | `tests/core/permissionDoctor.test.js` (new) |

## 12. Acceptance criteria

- [ ] `yarn test` on §11 files green; `yarn test:release-core` green at
      wave end.
- [ ] Rendered surfaces: no `rm -rf *`/`Bash(rm -rf:*)`; all other
      canonical deny entries present.
- [ ] `mergeOmpConfig` coerces prompt→allow and reports it.
- [ ] Doctor: `approvalMode: write`/missing under unattended → FAIL;
      `yolo` → pass.
- [ ] No change to eval posture, protected files, or hook verdict logic.

## 13. Migration / upgrade steps

Existing installs: `ukit update` re-renders `.omp/config.yml` and merges —
preserved user patterns survive (prompt→allow now); `.bak` backup still
written. `.claude/settings.json` re-rendered with the narrowed deny. No
manual steps; `ukit doctor` confirms via the new pin-check + deny-loss.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| Generic `rm -rf <dir>` gated? | Yes — via hook only | User bar = mass deletion gated; static catch-all removed but fail-closed hook keeps the gate. C38 "deny on static surfaces" tension resolved: the static layer keeps all hard-deny entries; the dynamic hook is the authority for the generic case it was built to judge. |
| `eval` posture | Keep `deny` | eval payloads are not `tool_input.command` text — neither `bash.patterns` nor `block-dangerous` can inspect them; `allow` = ungated code exec. `orchestration.allowUnsafeEval` remains opt-in. |
| prompt-coercion direction | `allow` | Under yolo, allow ≡ trailing `*` behavior; deny can globally brick a preserved broad pattern. |
| Missing `approvalMode` under unattended | FAIL in doctor | Pin is required since C35 TASK-009; absence reproduces C34. |
| Protected files (.env, lockfiles, .git, node_modules, settings.local.json, .ukit/storage/security) | Keep gated | Secrets/integrity = user's "data" class. |

## 15. Review checklist

- [x] Mọi FR testable (commands/fixtures given).
- [x] Layers covered or N/A'd.
- [x] No vague instructions — exact files, patterns, check names.
- [x] Dependencies: TASK-003 needs TASK-002's coercion field; TASK-004
      asserts TASK-001's surface state.
- [x] Phase-0 sweep: no legacy unfinished tasks (INDEX empty after C40).
