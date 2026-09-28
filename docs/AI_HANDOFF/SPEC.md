# SPEC — C88: deferred CENSUS playbook set (sub-playbooks on existing work groups)

<!--
Planner-written contract for the eight deferred CENSUS rows. Executors implement
against this spec; every FR traces to a TASK-C88-0xx file.
-->

## 1. Problem and context

C87 shipped all 16 routing-table playbooks and the RCC-01 contract
(`docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md`). The CENSUS
(`docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`) still carries eight `defer` /
`defer-not-drop` rows with no playbook file: PB-U04 hillclimb, PB-U13 babysit,
PB-U14 shipping, PB-U16 orchestrate, PB-U17 autopilot-full, PB-U18
autopilot-stack, PB-U22 worktree-cleanup, PB-U23 open-PR. All five release rows
are unblocked by RCC-01 (shipped C87, TASK-C87-032). No playbook file, manifest
seed, or registry record exists for any of the eight — `ukit playbook list`
shows 15 builtins and nothing for these behaviors.

## 2. Goals

- Each deferred row lands as a real playbook file under
  `template_user/playbooks/` following the shipped format (frontmatter
  `id:` + `lanes:`, ownership line, numbered steps, `Reply:`, `Ask the human`,
  ≤~800 words).
- Release-cluster playbooks cite `RCC-01 §<section>` for their step classes,
  `gh`/git-over-Bash fallbacks, and the land-authorization boundary instead of
  re-deriving them.
- PB-U22 ships a runnable safety-gated sweep script, not docs alone.
- All eight files install via `platform.user.yaml` seeds and enumerate under
  `ukit playbook list`/`show`/`ukit doctor`.
- Group-lead playbook files (`release`, `performance`, `autonomous-run`,
  `session-pickup`) name their sub-playbooks so a routed agent reaches them.

## 3. Non-goals

- No new routing-table rows and no new work groups — the routing table stays at
  15 rows + the handoff-cycle escape row; sub-playbooks are not directly
  routable (rationale: assignment note "SUB-playbooks on existing work-groups").
- No live multi-agent plumbing for PB-U16 (file-based pattern only).
- No parallelism machinery for PB-U17 (sequential fallback is the contract).
- No connector/provider-API code; every step must be `gh`/git-over-Bash
  reachable per RCC-01.
- No changes to `stop-coordinator.mjs` stop authority, `verification-map.json`
  (keys are routable playbook ids only — sub-playbooks share their group lead's
  recipe), or the release ship-chain playbook itself.

## 4. User journeys

- User asks "keep improving metric X toward target Y" → routes `performance` →
  group-lead file names `hillclimb` for sustained programs → agent loads it via
  `ukit playbook show hillclimb`.
- User asks "drive PR #N to merge-ready" / "open a PR for this work" / "verify
  and land this stack" → routes `release` → dispatch line names `babysit` /
  `open-pr` / `shipping` (+ `autopilot-full`/`autopilot-stack` for multi-PR
  asks). Unhappy path: `gh` absent or unauthenticated → report the CLI failure
  honestly; a land step without authorization → BLOCKED naming the boundary,
  never soft-fail (RCC-01 rules 2/5).
- User asks "run this program of workstreams" → routes `autonomous-run` →
  `orchestrate` for the standing multi-workstream case.
- Session tail: accumulated `.worktrees/*` → `worktree-cleanup` playbook →
  `worktree-sweep.mjs` dry-run report → `--apply` only for classified-safe
  entries; anything dirty or attached to an active run is skipped and named.

## 5. Functional requirements

- FR-001 (hillclimb / PB-U04): `template_user/playbooks/hillclimb.md` exists,
  `id: hillclimb`, `lanes: [local-build, find-cause]` (inherited from the
  performance row). Body: pin metric+target+measurement → one hypothesis →
  measure → accept/reject → repeat until target or budget/stop criterion;
  per-iteration ledger of hypothesis → measurement → verdict recorded on the
  exec-ledger surface (`.ukit/storage/cache/exec-ledger/` +
  milestone-format entries); names "Performance Fix != Hillclimb" re-route back
  to `performance` for a single measured issue.
- FR-002 (babysit / PB-U13): `babysit.md`, `id: babysit`,
  `lanes: [review-release]`. Body: read CI + review state (`gh pr checks`,
  `gh pr view`, `gh api .../pulls/{n}/comments`) → fix failures/comments → push
  → re-check until merge-ready (CI green, threads resolved, no conflicts);
  cites RCC-01 step classes 1–5 and the §Provider-API vs `gh`/git fallback
  row; per-round snapshots as evidence.
- FR-003 (shipping / PB-U14): `shipping.md`, `id: shipping`,
  `lanes: [review-release]`. Body: verify each unit independently → confirm
  stack contiguity → land in order → confirm final head; per-unit verification
  receipts; land steps cite RCC-01 §Land-authorization boundary — `Ask the
  human` gate on every irreversible write, per-action authorization.
- FR-004 (orchestrate / PB-U16): `orchestrate.md`, `id: orchestrate`,
  `lanes: [shared-edit, map-impact]` (autonomous-run row lanes). Body: decompose
  into workstreams → assign owners → coordinate merges/conflicts → track program
  state → report; machinery is the file-based pattern (worktree + task files +
  INDEX/RUN cursor + milestone Progress entries) — explicitly NOT live
  multi-agent plumbing; coordinator decision log; program-level finish
  predicate.
- FR-005 (autopilot-full / PB-U17): `autopilot-full.md`, `id: autopilot-full`,
  `lanes: [review-release]`. Body: split into independent units → sequential
  worktree waves (RCC-01 fallback: parallelism is cost optimization) → per-PR
  owner + verify merge-ready → land each independently; land gated per RCC-01
  §Land-authorization boundary; per-PR verify + land receipts.
- FR-006 (autopilot-stack / PB-U18): `autopilot-stack.md`,
  `id: autopilot-stack`, `lanes: [review-release]`. Body: order the stack →
  `git` branch chaining + `gh pr create --base <parent>` → build + verify each
  layer on its parent → operator reviews/lands (authorization boundary; the
  agent never lands the stack itself); per-layer receipts + ordering record.
- FR-007 (worktree-cleanup / PB-U22): `worktree-cleanup.md`,
  `id: worktree-cleanup`, `lanes: [local-fix, local-build]` (session-pickup row
  lanes), PLUS `template_project/.claude/ukit/index/worktree-sweep.mjs` —
  enumerate `git worktree list --porcelain` → classify merged/stale/active →
  gate per entry on no-uncommitted-work (`git -C <wt> status --porcelain`
  empty) + no-active-run → dry-run report by default; `--apply` removes only
  classified-safe entries via `git worktree remove`; never a blanket sweep.
  The script gets a `platform.full.yaml` manifest item (BUG-C21-14 coverage
  test) in the same task.
- FR-008 (open-pr / PB-U23): `open-pr.md`, `id: open-pr`,
  `lanes: [review-release]`. Body: order/split commits → conventional title →
  briefing-style body → `gh pr create` (or forge REST over `gh api`) → confirm
  ready state; evidence = PR URL + title/body. CENSUS flags this the release
  group's lead entry — its file owns nothing extra, but the group-lead
  `release.md` dispatch edit lives in the consolidation task.
- FR-009 (registry records): `loadRegistry` resolves every new file with
  `frontmatterValid: true`; `inferWorkGroup` maps each sub-playbook id to its
  host work-group via a frozen `SUB_PLAYBOOK_WORKGROUP` map added to
  `src/index/playbookRegistry.js` AND the parity twin
  `template_project/.claude/ukit/index/playbook-registry.mjs` (map:
  hillclimb→performance; babysit, shipping, autopilot-full, autopilot-stack,
  open-pr→release; orchestrate→autonomous-run; worktree-cleanup→session-pickup).
  No routing-table row, trigger, or discriminator changes.
- FR-010 (manifest seeds): `manifests/platform.user.yaml` gains
  `user-playbook-hillclimb`, `-babysit`, `-shipping`, `-orchestrate`,
  `-autopilot-full`, `-autopilot-stack`, `-worktree-cleanup`, `-open-pr` items
  (`type: config`, `mergeStrategy: skip`, `packs: [core]` — same shape as
  `user-playbook-bugfix`); user-layer install seeds all eight to
  `~/.ukit/playbooks/`.
- FR-011 (group-lead dispatch): `performance.md`, `release.md`,
  `autonomous-run.md`, `session-pickup.md` each gain a `Sub-playbooks:` line
  block naming their sub-playbook ids and the ask-shape that selects each —
  instruction-mediated dispatch; each file stays ≤~800 words.
- FR-012 (honesty/engine parity): every release-cluster file names the
  `gh`/git-over-Bash fallback for each step class it uses (RCC-01 rule: no
  connector-only step); docs on Codex say `advisory`/`instruction-mediated`,
  never "enforced" (SPEC FR-012 / BL-008 honesty rule). All eight files work
  via Bash-mediated CLIs on all three engines.

## 6. Fullstack scope

### Backend
`src/index/playbookRegistry.js` — `SUB_PLAYBOOK_WORKGROUP` map + one-line
`inferWorkGroup` fallback (twin:
`template_project/.claude/ukit/index/playbook-registry.mjs`).
`template_project/.claude/ukit/index/worktree-sweep.mjs` — new script (PB-U22).

### Database / schema / migrations
N/A — ledger reuse only; no schema changes.

### API contract
N/A — `gh`/git CLIs are the interface; no new UKit API.

### Frontend UI and state
N/A — playbook files are instruction surfaces.

### Integration
Group-lead `Sub-playbooks:` blocks (FR-011); `platform.user.yaml` seeds
(FR-010); `platform.full.yaml` item for the sweep script (FR-007).

### Security and permissions
RCC-01 §Land-authorization boundary: merge/land, push-to-default, release-cut,
publish are irreversible writes requiring explicit per-action user
authorization; `worktree-sweep.mjs` is a destructive op — gate verdicts are
mandatory before any removal; `--apply` is opt-in.

### Performance
N/A — files + one bounded script; registry map is a constant lookup.

### Observability / logging
Hillclimb iteration ledger records on the exec-ledger surface; orchestrate
decision log via milestone Progress entries; babysit/shipping receipts per
round/unit.

### Deployment and rollback
User-layer seeds use `mergeStrategy: skip` (create-if-missing, never
overwrite); rollback = remove files + manifest items.

## 7. Data model

Sub-playbook registry record: `{ playbookId, file, workGroup (via map),
lanes, frontmatterValid, source }`. Sweep script output: per-worktree
classification record `{ path, branch, merged|stale|active, dirty, gateVerdict
(safe|skip-<reason>) }` printed dry-run; removals only under `--apply`.

## 8. API contract

`worktree-sweep.mjs` CLI: `node .claude/ukit/index/worktree-sweep.mjs
[--apply] [--root <dir>]`. Default = report only; exit 0 with the
classification list; `--apply` removes safe entries and prints per-entry
verdicts. Non-zero exit only on invocation error (bad flag, not-a-repo).

## 9. UI behavior

N/A — CLI/doc surface; empty state for the sweep = "no removable worktrees"
report line, not silence.

## 10. Edge cases

- `gh` missing/unauthenticated → playbook names the failure honestly; no
  fabricated CI state.
- Codex engine: authorization gates are advisory/instruction-mediated (RCC-01
  §Hook-free enforcement) — files must say so.
- Authorization given earlier in session does not carry forward (RCC-01 rule
  3): a new merge is a new ask.
- Worktree with uncommitted changes or an active resumable-run/handoff record →
  classified active, never removed.
- "Fix this one slow query" (single measured issue) → `performance`, not
  `hillclimb`; "bump and publish UKit itself" → `release` ship chain, not
  `shipping`/`open-pr`.
- Ambiguous "land the stack" authorization → covers the described sequence
  once, not future merges (RCC-01 rule 3).
- Malformed sub-playbook frontmatter → `frontmatterValid: false` + doctor-warn;
  routing unaffected (sub-playbooks are never routed directly).

## 11. Test matrix

| Area | Cases | Test file |
|------|-------|-----------|
| hillclimb file contract | pin→hypothesis→ledger→stop; perf≠hillclimb re-route; malformed frontmatter degrade | tests/index/playbookHillclimb.test.js (new) |
| babysit contract | RCC-01 step classes 3/4/5 + gh fallbacks named; merge-ready predicate; missing-`gh` honesty | tests/index/playbookBabysit.test.js (new) |
| shipping contract | per-unit verify receipts; land-authorization gate; contiguity check | tests/index/playbookShipping.test.js (new) |
| orchestrate contract | file-based pattern named; multi-workstream finish; not single-goal (autonomous-run boundary) | tests/index/playbookOrchestrate.test.js (new) |
| autopilot-full contract | sequential worktree waves; per-PR verify+land receipts; land gate | tests/index/playbookAutopilotFull.test.js (new) |
| autopilot-stack contract | `--base` chaining; operator lands; per-layer receipts | tests/index/playbookAutopilotStack.test.js (new) |
| worktree-cleanup + sweep | enumerate→classify→gate→remove-safe-only; dirty/active skipped; dry-run default; manifest coverage | tests/index/playbookWorktreeCleanup.test.js (new) + tests/handoff/cycle88/worktree-sweep.test.mjs (new) |
| open-pr contract | conventional title/briefing body; `gh pr create`/forge REST; ready-state confirm | tests/index/playbookOpenPr.test.js (new) |
| consolidation | registry records + workGroup map (both twins); 8 user seeds + install; dispatch lines in 4 group leads; routing-table unchanged; 23 builtins listed | tests/index/playbookSubPlaybooks.test.js (new) + userManifest/userLayerInstall extensions |

## 12. Acceptance criteria

- [ ] `ukit playbook list` enumerates 23 builtin playbooks; `ukit playbook show
      <id>` resolves each of the 8 new files.
- [ ] All new-file contract tests green; `platform.user.yaml` seeds install all
      8; `settingsHookCoverage` BUG-C21-14 still green (sweep script
      manifest-covered).
- [ ] Registry parity test green; `sync-installed-mirror.mjs --check` clean.
- [ ] Routing table byte-identical rows (15 + escape); group-lead files name
      their sub-playbooks and stay ≤~800 words.
- [ ] `worktree-sweep.mjs` dry-run + `--apply` proven on a fixture repo:
      dirty/active entries skipped and named.

## 13. Migration / upgrade steps

`ukit install` (or pack update) seeds the 8 playbooks + sweep script with
`mergeStrategy: skip` / `overwrite_with_backup` per item type; no data
migration.

## 14. Open questions and chosen defaults

| Question | Chosen default | Rationale |
|----------|----------------|-----------|
| New routing-table rows for the 8? | No — sub-playbooks on existing rows; `SUB_PLAYBOOK_WORKGROUP` map for record hygiene | CENSUS work-group column names existing groups; assignment directs sub-playbook posture; adding rows would fork the ARCH contract for trigger ambiguity the discriminators don't resolve |
| Reachability of sub-playbooks | Group-lead `Sub-playbooks:` dispatch lines + `ukit playbook show <id>` | Instruction-mediated dispatch is the proven UKit mechanism; no new runtime surface needed |
| Manifest seeds for sub-playbooks? | Yes — same `user-playbook-*` shape; doctor counts user-layer files | Consistency with all 16 shipped seeds; `ukit playbook list` must show them |
| verification-map.json entries? | No — keys are routable playbook ids; sub-playbooks inherit group-lead recipe | Adding unroutable keys would imply direct routing that doesn't exist |
| PB-U22 script location | `template_project/.claude/ukit/index/worktree-sweep.mjs` + `platform.full.yaml` item | Mirrors `provision-worktree.mjs` placement; BUG-C21-14 coverage test mandates the manifest item |
| Hillclimb ledger surface | Exec-ledger (`.ukit/storage/cache/exec-ledger/`) + milestone-format iteration entries | CENSUS names exec-ledger as the host; milestone format is the shipped ledger grammar |

## 15. Review checklist

- [x] Mọi FR testable (file-content assertions + fixture-based script runs).
- [x] Mọi layer covered or N/A with reason.
- [x] No vague instructions — each FR names exact file, id, lanes, and contract
      vocabulary.
- [x] Dependencies recorded: file tasks independent; consolidation task depends
      on all file tasks (manifest `buildPlan` stats `sourceTemplate`).
- [x] Phase-0 sweep: C87 archived 7/7 done; `INDEX.md` queued section names
      exactly this 8-item deferred set; `git status` shows only RUN.md cursor
      mutation; no `docs/TASKS.md` Ready-for-AI items.
