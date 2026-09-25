# TASK-006 — bin/ukit: per-subcommand watchdog budget for `update` (C79-07)

- Status: `ready`
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-007
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

The CLI watchdog kills `ukit update` at 120s mid-`npm install -g` whose own budget is 10 minutes — producing a false "wedged filesystem" diagnostic plus an orphaned npm child racing the global package dir. Give the watchdog a per-subcommand default and make the timeout message name the command.

## Target Files

- `bin/ukit:18-32` — deadline resolution: `UKIT_CLI_DEADLINE_MS` env wins; else `argv[0]==='update'` → `NPM_INSTALL_TIMEOUT_MS`-aligned 10 min; else 120s. Timeout message becomes `[UKit] 'ukit <cmd>' timed out after <ms>ms — likely wedged filesystem or slow network; retry`.
- `tests/cli/cliDeadline.test.js` — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | plain command default | deadline resolves 120_000 | `argv=['status']`, no env |
| 2 | regression | `update` subcommand default | deadline resolves 600_000 (10 min) | `argv=['update']`, no env |
| 3 | edge (env override) | `UKIT_CLI_DEADLINE_MS=5000` + update | deadline resolves 5000 — env still wins | env set |
| 4 | edge (message) | watchdog fires on update | stderr names `'ukit update'`, not generic wedge text alone | simulated timeout / extracted resolver test |

## Test Files

- `tests/cli/cliDeadline.test.js` — all cases (file exists; likely already tests resolveCliDeadlineMs — extend).

## Verification Commands

```bash
yarn vitest run tests/cli/cliDeadline.test.js
```

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS.
- [ ] `ukit update` gets the 10-minute budget matching `NPM_INSTALL_TIMEOUT_MS`.
- [ ] Env override precedence preserved.
- [ ] Timeout diagnostic names the subcommand.
- [ ] Không regression ở suite liên quan.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `NPM_INSTALL_TIMEOUT_MS` (=10 min) concept from `src/core/update.js:26` — duplicate the constant inline in bin/ukit (it cannot import src lazily before runCli) OR import; executor picks the lighter correct option, record in report.
- Produces: `resolveCliDeadlineMs(argv)` — signature gains argv/subcommand awareness; watchdog behavior otherwise identical (ref'd timer, cleared in finally).

---

## Discussion

(chưa có comment)
