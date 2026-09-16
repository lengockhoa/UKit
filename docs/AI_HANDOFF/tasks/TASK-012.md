# TASK-012 — gateway docs: delivery-gap + failure signature; status/worklog records; WORKLOG under budget

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 (TASK-012 row)

## Goal

Document the 2026-09-16 freeze root-cause closeout: (a) GATEWAY.md documents the delivery-gap class (`--settings` profile files bypass `settings.json` env; wrapper-app sessions; symptom + remedy) and the new gateway failure signature (HTTP 404 "No active credentials for provider: anthropic" = provider credential flap, client-visible shape, operator action, why the probe verdict `fail` is correct); (b) STATUS.md + WORKLOG.md record the chain and the already-applied machine fix; (c) WORKLOG.md returns under the doctor's 600-line budget by archiving oldest entries (today the only red doctor check: 680/600).

## Target Files

- `docs/GATEWAY.md` — new section after §6: "Delivery-gap class: `--settings` profile files" (managed keys present in `~/.claude/settings.json` yet absent in the frozen process's env; wrapper apps storing sessions outside `~/.claude/projects`; remedy = ensure both keys exist in every profile file passed via `--settings`; `ukit doctor --gateway` now reports per-file missing keys per TASK-011) and the failure-signature subsection (verbatim body line `No active credentials for provider: anthropic`, HTTP 404, `model_not_found` code, operator action = restore gateway credentials, note the doctor hints now surface this message per TASK-010).
- `docs/STATUS.md` — new top entry under `## Active work`, dated 2026-09-16: root-cause chain (trigger = gateway credential flap, unfixable repo-side; delivery gap = profile files; mid-turn hang invisible to Stop-gate = out of scope by design), machine fix already applied (backup `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916`), restart guidance for frozen sessions, pointer to C18 tasks.
- `docs/WORKLOG.md` + `docs/WORKLOG_ARCHIVE.md` — one atomic archive move: append the C18 cycle entry to WORKLOG.md, then move oldest-dated complete entries to the archive (file exists at 1204 lines, gitignored at `.gitignore:67`; match its current entry order) until `wc -l docs/WORKLOG.md` ≤ 580, keeping entries intact and chronological order inside each file.

## Progress

<!--
Milestone landing (mandatory): append a Progress entry every `handoff.milestoneIntervalMin`
(default 5) wall-clock minutes AND at each RED → GREEN → verify milestone. Format:

  - <ISO-8601 local timestamp> · milestone: <name> · last-green: <what passed> · files: <paths> · drift: none|<reason>
-->

- (executor appends milestone entries here)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | GATEWAY.md content anchors present | grep finds all three verbatim: `No active credentials for provider: anthropic`, `HTTP 404`, `--settings` (plus the per-file doctor scan mention) | post-edit `docs/GATEWAY.md` |
| 2 | edge (duplicate) | archived entries live in exactly one file | no non-header line of an archived entry appears in both `docs/WORKLOG.md` and `docs/WORKLOG_ARCHIVE.md` (spot-check the moved section titles) | post-move worklog pair |
| 3 | edge (boundary) | doctor budget back under the limit | `yarn doctor` prints `✓ ... docs/WORKLOG.md under budget (…/600 lines)` and exits 0 with every check ✓ | WORKLOG.md at 680 lines pre-task |

## Test Files

- (none — docs-only task; verification is grep + `yarn doctor`; the RULES-mandated non-empty test floor below covers regression.)

## Verification Commands

```bash
yarn test:release-core
yarn doctor
grep -c "No active credentials for provider: anthropic" docs/GATEWAY.md
wc -l docs/WORKLOG.md
```

No lint/typecheck script exists in package.json — N/A (see PLAN §5). Docs targets resolve to zero entries in `.cache/index/tests-map.json`, so the RULES test-selection step-3 floor `yarn test:release-core` applies.

## Acceptance Criteria

- [ ] GATEWAY.md new section covers both the delivery-gap class and the failure signature, including operator action.
- [ ] STATUS.md `## Active work` has the 2026-09-16 entry; WORKLOG.md has the C18 entry.
- [ ] WORKLOG.md ≤ 600 lines (target ≤ 580); archived content preserved in `docs/WORKLOG_ARCHIVE.md`, no duplication.
- [ ] `yarn doctor` exits 0 — the WORKLOG-budget check is the only currently-red check and this task is what turns it green.
- [ ] Only files under `## Target Files` modified; zero machine-file writes.

## Dependencies

- TASK-010 (GATEWAY.md documents the landed `errorDetail` hint behavior)
- TASK-011 (GATEWAY.md documents the landed per-file profile scan)

## Interfaces

- Consumes: TASK-010's hint output shape (probe-failure message surfaced as `errorDetail`) and TASK-011's doctor scan output shape (per-file path + missing key names + `docs/GATEWAY.md` pointer) — described in docs, not imported.
- Produces: `(none)`

---

## Discussion

### 2026-09-16 · planner · bao-opus
STATUS/WORKLOG must state plainly that the machine fix used the pre-2.4.2 values (`'1'`/`'600000'`) and that repo-side managed defaults are now `'0'`/`'120000'` with migration on `ukit install` — do not "correct" the machine record to the new defaults, record what was actually written. `docs/WORKLOG_ARCHIVE.md` already exists (1204 lines) and is gitignored — follow its current entry order when appending/prepending. Do NOT run a release or touch CHANGELOG (out of scope, PLAN §2).

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này (gồm EXECUTOR_TOOL/EXECUTOR_MODEL/RED_OUTPUT + verification output).
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
