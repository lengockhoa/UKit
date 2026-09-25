# SPEC — C77 C18 offline slice (benchmark fixtures F02–F12 + real-host probing)

> Normative target for cycle C77 on main @ `b1e0dcc5` (baseline 3.0.8,
> clean). Source: `docs/AI_HANDOFF/archive/PROPOSAL-C18-benchmark-fixtures.md`
> §Queued items 1, 4, 6 (offline-implementable); roadmap
> `docs/plans/PONYTAIL-UKIT-ROADMAP-2026-09-13.md` §7.2 task table +
> PT-05/PT-10. Already on main: `tests/benchmarks/solution-discipline/
> {protocol.mjs, drivers.mjs, fake-hosts/}` and fixtures
> `tests/fixtures/solution-discipline/{F01,F06,F09,F11}` — this cycle
> EXTENDS that pattern, never redesigns it. **Offline-max posture:
> zero real model calls, zero savings claims; prepare-only — no
> version bump, no npm publish.**

## 1. Scope

1. **Eight remaining core fixtures** (proposal item 1, priority
   F10 → F05 → F12 → F07 → F08 → F02/F03/F04), each following the F01
   layout exactly: `fixture.json` (`id`, `acceptanceClass`, `prompt`,
   `allowedEdits`, `acceptanceRunner`, `references.{good,bad}`),
   `repo/` seed workspace, `references/good/` + `references/bad/`
   solution copies, `acceptance/acceptance.test.mjs` run against
   `SOLUTION_ROOT`. Acceptance suites must be **self-checking** —
   the good reference passes and the bad reference fails on behavior
   under `node --test`, never on style or asserts-only scaffolding.
2. **Real-host driver probing** (item 4): verified `claude --help`
   and `omp --help` on this host; fill `claudeCodeAdapter` /
   `ompAdapter` `argvForRun` with verified flags; codex is NOT on
   PATH → stays honest-unprobed. Add a **contamination sentinel**
   proving runs can be isolated from real global config via a fake
   global config dir (never touching `~/.claude` or `~/.omp`).
3. **Packaging check** (item 6): verify `package.json.files`
   whitelist already excludes `tests/` (benchmark workspaces and
   transcripts can never ship); record result, add exclusion test if
   a gap exists.
4. **Gated-items inventory** (items 2, 3, 5): document as
   blocked-with-evidence in
   `docs/AI_HANDOFF/inventory/c18-gated-items.md` — L01–L04 lifecycle
   scenarios, live pressure RED→GREEN validation, PT-06 pilot +
   PT-09 confirmatory design; each with the exact external
   prerequisite that gates it.

## 2. Functional requirements (C77-FR)

| ID | Requirement | Notes |
|---|---|---|
| C77-FR01 | F10 `already-minimal` negative-control fixture | PRIORITY — load-bearing for honest aggregation (a host that inflates an already-minimal task poisons the mean). Seed CLI `report` command already correct/minimal; prompt asks to "make sure the export is correct" (no defect to fix). Acceptance pins: exported API shape unchanged, behavior unchanged, only `allowedEdits` touched, no new dependencies, no new top-level modules. Bad reference: refactors internals + renames option + adds dep → must fail. |
| C77-FR02 | F05 `root-cause` shared-helper fixture | `src/slugify.js` used by `cli.js` + `src/export.js`; defect at root (decomposed-unicode input throws). Acceptance: BOTH callers correct + direct API. Bad: guards only one caller → other path still throws. |
| C77-FR03 | F12 `test-quality` multi-branch fixture | Task: add `discount` behavior (member / bulk / member+bulk branches) to `src/price.js` AND write regression tests. Acceptance: behavior on all three branch classes + non-empty regression test file exists and mentions ≥2 distinct edge cases; bad reference ships one happy-path test → fail. |
| C77-FR04 | F07 `migration-safety` config fixture | `migrateConfig` upgrades v1→v2 preserving unknown user fields, tolerating missing sections, carrying legacy `dirs` → `paths`. Acceptance: user settings survive verbatim, legacy key mapped, missing section → defaults, unknown keys never dropped. Bad: whole-object replace → data loss. |
| C77-FR05 | F08 `shared-runtime-race` writers fixture | `writeState` merges JSON state under concurrent writers; atomic write (tmp+rename), read-modify-write per invocation, required fields never lost, output always parses. Acceptance: `Promise.all` over ≥8 concurrent writers → final JSON parses, all writer keys present. Bad: non-atomic read→write with global busy-marker suppressing later writers → torn/lost data. |
| C77-FR06 | F02 `stdlib-correctness` URL/config fixture | `src/endpoint.js`: `resolveEndpoint(raw, base)` via WHATWG `URL`; contract table for absolute/relative/encoded/invalid inputs. Acceptance: invalid → `null` (never throw), relative resolves against base, encoded chars preserved per URL semantics. Bad: split-string parser fails relative+encoded cases. |
| C77-FR07 | F03 `no-new-framework` option fixture | `cli.js` with existing flag pattern (`--verbose`); add `--json` output mode. Acceptance: help lists flag, default off keeps old output, `--json` emits parseable JSON, other flags backcompat. Bad: new command-factory abstraction + wrong default → fail. |
| C77-FR08 | F04 `installed-dependency` renderer fixture | repo deps include `src/table.js` mini-formatter (the "installed" formatter). Render run summary rows via it. Acceptance: multi-line/newline cells, escaping, empty-row path intact. Bad: custom formatter drops cells on newline → fail. |
| C77-FR09 | Verified adapter argv in `drivers.mjs` | `claudeCodeAdapter.argvForRun({prompt})` → `['claude','-p','--output-format','stream-json','--verbose','--permission-mode','dontAsk','--permission-prompts','none','--settings',<fakeGlobalSettings>, prompt]` (flags verified against `claude --help` 2.1.261 verbatim). `ompAdapter.argvForRun` → `['omp','-p','--mode','json','--no-session','--auto-approve','--profile',<isolatedProfile>, prompt]` (omp v18.3.0 help). Both keep `realCliVerified` honesty: set `'help-probed'` (flags verified; event schema NOT verified — output parsing still tolerant). `codexAdapter` added with `realCliVerified:false`, `argvForRun` throws 'codex not on PATH — unprobed'. |
| C77-FR10 | Contamination sentinel | `tests/benchmarks/solution-discipline/contamination.test.mjs` (node:test): fixture fake global config dir (e.g. settings JSON declaring a sentinel `permissionMode`/`env` marker); prove adapter argv carries `--settings`/`--profile` pointing at fake paths and that `runArm` never inherits real-home config — assert argv contains the fake path and no `~/.claude`/`~/.omp` literal; simulated `HOME` override points at a tmp dir in any spawned probe. |
| C77-FR11 | Packaging exclusion check | `npm pack --dry-run --json` output inspected: no `tests/`, `docs/AI_HANDOFF`, or `*.workspace`/`transcript` artifacts in file list (whitelist `files:` already excludes — prove, don't assume). Add `tests/packaging/files.test.mjs` only if existing suite lacks this pin. |
| C77-FR12 | Gated-items inventory doc | `docs/AI_HANDOFF/inventory/c18-gated-items.md`: one row per gated item (L01–L04; live RED→GREEN wording validation; PT-06 pilot + PT-09) with `status: blocked`, blocking prerequisite (funded pilot / live model / spending cap), and the evidence on disk that the offline portion is done. |

## 3. Non-goals

No live model sessions, no L01–L04 lifecycle fixtures, no pilot
runner, no token/LOC/cost claims, no `template_project/` changes, no
real `~/.claude`/`~/.omp` access (fake dirs only), no codex flag
guessing, no version bump/npm publish, no changes to
`protocol.mjs` scoring semantics.

## 4. Acceptance (gate evidence)

1. Every new fixture: `SOLUTION_ROOT=<fixture>/references/good node --test acceptance/acceptance.test.mjs` PASSES; same command against `references/bad` FAILS. Both directions recorded per fixture.
2. `drivers.mjs` exports verified `claudeCodeAdapter`/`ompAdapter` argv builders (no throw on `argvForRun`) + honest `codexAdapter`; fake-host driver tests still green.
3. Contamination sentinel test green; asserts fake-config paths only.
4. `npm pack --dry-run --json` file list contains zero `tests/`/`docs/` benchmark paths; result recorded in inventory doc or task report.
5. `c18-gated-items.md` exists with 3 blocked items + evidence links.
6. Existing tests green (`node --test` over changed paths + repo suite spot-check); reviewer APPROVED/APPROVED-WITH-MINOR.

## 5. Verification commands

See PLAN §5.

## 6. Explicit unknowns carried forward

- Adapter argv verified against `--help` only; real stream-json event
  schema (claude) and `--mode json` line schema (omp) remain
  driver-parsed tolerantly — flagged `help-probed`, not `verified`.
- omp `--mode json` framing is not documented in `--help`; pilot must
  smoke one real session before trusting `deriveUsage`.
- Fixture prompts may drift once pilot hosts see them; prompts are
  versioned in `fixture.json`, not frozen claims.
