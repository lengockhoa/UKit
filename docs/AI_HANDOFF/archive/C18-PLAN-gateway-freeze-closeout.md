# PLAN — Cycle C18: gateway freeze root-cause closeout (doctor profile-scan + error-body surfacing + gateway docs)

## §1 Intent

Recurring Claude Code mid-turn freezes ("đứng im, không chạy tiếp") in downstream sessions. Root-cause chain was closed with live evidence on 2026-09-16:

1. **TRIGGER (gateway-side, NOT fixable in this repo):** the UNIC gateway (`https://anthropic.unicjsc.com`) intermittently loses upstream credentials. Live repro: `POST /v1/messages` with valid bearer auth returns HTTP 404, body `{"error":{"message":"No active credentials for provider: anthropic","type":"invalid_request_error","code":"model_not_found"}}`. `ukit doctor --gateway` currently FAILs both probes with this. Repo-side we can only *surface* this signature, not fix it.
2. **DELIVERY GAP (fixable here):** the 2026-09-15 machine-wide resilience fix (`CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK` + `CLAUDE_STREAM_IDLE_TIMEOUT_MS`) was written to `~/.claude/settings.json` — but freezing sessions were launched with `--settings ~/.claude/profile/bao.json`, a profile file that parallels the settings chain and never had the keys. Nothing in UKit scans profile files, so the gap was invisible. Machine-side this is ALREADY fixed (backup at `~/.claude/profile/bao.json.bak-before-resilience-keys-20260916`); this cycle makes it *detectable* from the repo.
3. Mid-turn hangs being invisible to UKit's Stop-time completion gate is **out of scope by design** — no mid-turn watchdog.

Success looks like: (a) `ukit doctor --gateway` scans `~/.claude/profile/*.json` env blocks and warns per-file when the managed resilience keys are missing (advisory, exit code untouched); (b) a failing probe prints the gateway's own error message ("No active credentials for provider: anthropic") instead of only `error=HTTP 404`; (c) `docs/GATEWAY.md` documents the delivery-gap class and the new failure signature; (d) `docs/STATUS.md` + `docs/WORKLOG.md` record the root-cause chain, the already-applied machine fix, and restart guidance — with WORKLOG back under the doctor's 600-line budget (today: 680, the only red doctor check).

**Locked decisions (owner answers gathered in the P1 session — binding per RULES):** repo-side changes only, machine files untouched; profile scan is a key-*presence* check, advisory only; both doctor changes land as one code task (they share doctor files); docs task records everything and archives WORKLOG overflow; cycle = 3 tasks max.

## §2 Scope

| Task | Deliverable | Target files (verified disjoint) |
|---|---|---|
| TASK-010 | Probe failures carry the response body's error message (`errorDetail` field + hint lines) | `src/core/gatewayProbe.js`, `tests/core/gatewayProbe.test.js` |
| TASK-011 | `ukit doctor --gateway` advisory profile-resilience scan (per-file report) | `src/core/gatewayResilienceEnv.js`, `src/cli/commands/doctor.js`, `tests/core/gatewayResilienceEnv.test.js`, `tests/cli/doctorCommand.test.js` |
| TASK-012 | GATEWAY.md delivery-gap + failure-signature sections; STATUS active-work entry; WORKLOG cycle entry + archive overflow to ≤600 lines | `docs/GATEWAY.md`, `docs/STATUS.md`, `docs/WORKLOG.md`, `docs/WORKLOG_ARCHIVE.md` |

**File-ownership constraint (hard):** Wave 1 = TASK-010 + TASK-011 — verified disjoint (`gatewayProbe.js` + its test vs `gatewayResilienceEnv.js` + `doctor.js` + their tests; TASK-010's error strings flow through doctor's existing print lines, so TASK-011 does not edit the probe). Wave 2 = TASK-012 (docs only, depends on both landed behaviors it describes).

**Out of scope:** fixing the UNIC gateway itself (operator-side); a mid-turn watchdog (rejected by design — completion gate is Stop-only); editing any machine file under `~/.claude/**` (already fixed machine-side; tests must inject temp dirs, never read the real home); release/version bump/CHANGELOG (docs + advisory CLI only; CHANGELOG lands with the next release); benchmark-fixtures pilot (`PROPOSAL-C18-benchmark-fixtures.md` stays queued — filename predates this cycle, it is a proposal doc, not a cycle record).

## §3 Approach

**Profile scan (TASK-011).** New exported `scanProfileResilienceEnv({ homeDir = os.homedir(), profileDir = null, keys = null } = {})` in `src/core/gatewayResilienceEnv.js` — that module already owns `GATEWAY_RESILIENCE_ENV_DEFAULTS` (the managed key names) and the settings env-block readers, so the scan stays cohesive with the keys it checks. It reads `<homeDir>/.claude/profile/` (or injected `profileDir`), takes only files ending in `.json` (sorted) — the real machine dir contains `bao.json.bak-before-resilience-keys-20260916` and five `.sh` scripts that must NOT be scanned — and returns per-file `{ file, validJson, hasEnvBlock, missing }` plus a `compliant` flag. Check is **presence-only**: the 2.4.2 posture flip means values are user/machine-owned (the machine fix wrote the pre-2.4.2 values `'1'`/`'600000'`); the remedy line cites the current managed defaults, it does not enforce them. `runDoctor` gains an optional `homeDir` param (default `os.homedir()`) passed to the scan — new tests inject a temp dir so nothing reads the developer's real `~/.claude/profile`. Doctor prints one advisory line per scanned file inside the `--gateway` block; the scan result never enters the `checks` object, so `process.exitCode` is untouched — same advisory contract as the existing probe block.

**Error-body surfacing (TASK-010).** Both `runStreamingProbe` and `runNonStreamingProbe` currently return `error: 'HTTP <status>'` and discard the body. On `!response.ok` they now read the body text (bounded), try `JSON.parse(...).error.message`, and set an additive `errorDetail` field; `probeGateway` folds `errorDetail` into the matching hint line. The `error` string format stays exactly `'HTTP <status>'` — doctor's existing `error=${...}` labels and existing tests keep working with zero doctor.js changes; the message becomes visible through the hint lines, which is where the caller scoped it. Non-JSON/empty/unreadable bodies leave `errorDetail` unset (no crash, no behavior change for the 888-byte class which is HTTP 200 and already gated by Message shape).

**Alternatives rejected:** *value-based scan* (would flag the machine fix's own legacy values and fight the documented 2.4.2 migration — presence is the delivery-gap invariant); *new module for the scan* (duplicates the key constants and env-block readers `gatewayResilienceEnv.js` already owns); *rewriting `error` to embed the body message* (mutates a string other tests/hints parse; additive field is strictly safer); *separate tasks for scan vs error-surfacing* (both print through the doctor `--gateway` block — same files, so one task per RULES' same-file rule); *numbering this cycle C19* (caller rule: increment the last executed cycle ID; C17 → C18).

## §4 Test Plan

All TDD RED→GREEN. "Kind" shows the distinct edge kinds required by RULES.

| Type | Test Name (file) | Expected |
|---|---|---|
| regression | gatewayProbe: `nonStreaming 404 + credential-flap body → errorDetail surfaces in hints` (gatewayProbe.test.js) | RED today (`errorDetail` undefined). GREEN: `nonStreaming.errorDetail === 'No active credentials for provider: anthropic'`, hint contains that string, `verdict === 'fail'` |
| happy | gatewayProbe: `streaming 404 + JSON error body → streaming hint carries message` (gatewayProbe.test.js) | `streaming.errorDetail` set from body; streaming hint contains it; `streaming.error` stays `'HTTP 404'` |
| edge (malformed input) | gatewayProbe: `502 + non-JSON HTML body → no crash, errorDetail unset` (gatewayProbe.test.js) | `errorDetail == null`, hint degrades to today's wording, no exception |
| edge (boundary) | gatewayProbe: `oversized error message truncated to 300 chars` (gatewayProbe.test.js) | `errorDetail.length === 300` |
| happy (unchanged) | gatewayProbe: existing `healthy gateway → verdict pass` extended with `errorDetail` assertion (gatewayProbe.test.js) | both probes `errorDetail == null`, `hints == []` still pass |
| regression | scan: `profile file missing one key → reported` (gatewayResilienceEnv.test.js) | RED today (no `scanProfileResilienceEnv`). GREEN: `missing` lists exactly the absent key, `compliant === false` |
| happy | scan: `two compliant profile files → compliant true` (gatewayResilienceEnv.test.js) | both files scanned, `missing == []`, `compliant === true` |
| edge (malformed input) | scan: `invalid JSON profile → validJson false, all keys missing, no throw` (gatewayResilienceEnv.test.js) | `validJson === false`, `missing` = both managed keys, resolves normally |
| edge (boundary/naming) | scan: `only *.json scanned — .bak/.sh/subdir ignored` (gatewayResilienceEnv.test.js) | a `x.json.bak-20260916` + `notes.sh` + subdir present → scanned list contains only the `.json` files |
| edge (empty set) | scan: `absent profile dir → scanned [] and compliant true` (gatewayResilienceEnv.test.js) | resolves `{ scanned: [], compliant: true }` |
| happy | doctor: `--gateway prints per-file scan line, exit code untouched` (doctorCommand.test.js) | output contains the temp profile path + per-file status; `process.exitCode` undefined |
| edge (advisory) | doctor: `profile missing a key → warn line with path + key + docs pointer, still advisory` (doctorCommand.test.js) | output contains abs file path, the missing key name, `docs/GATEWAY.md`; `All checks passed.` and `process.exitCode` undefined |
| edge (empty set) | doctor: `no profile dir → 'no profile files' line, exit code untouched` (doctorCommand.test.js) | advisory line printed; `process.exitCode` undefined |
| happy | docs: GATEWAY.md new section contains verbatim `No active credentials for provider: anthropic` + `HTTP 404` + `--settings` delivery-gap symptom (grep) | all anchors present |
| edge (duplicate) | docs: archived WORKLOG entries appear in exactly one of WORKLOG/WORKLOG_ARCHIVE | overlap lines = 0 |
| edge (boundary) | docs: `yarn doctor` reports `docs/WORKLOG.md under budget (…/600 lines)` with ✓ | doctor exit 0, all checks ✓ |

## §5 Verification Commands

`package.json` scripts: `start`, `doctor`, `diff`, `index:build`, `index:refresh`, `index:query`, `bug:triage`, `skill:audit`, `test:artifact`, `test:release-core`, `release:verify`, `test`, `test:watch`. **No lint or typecheck script exists in this repo — N/A is stated explicitly here rather than silently omitted.** Targeted test selection per RULES (tests-map: `src/core/gatewayProbe.js` → `tests/core/gatewayProbe.test.js`; `src/core/gatewayResilienceEnv.js` → `tests/core/gatewayResilienceEnv.test.js`; `src/cli/commands/doctor.js` → `tests/cli/doctorCommand.test.js`; docs targets resolve to zero test files → mandatory `yarn test:release-core` floor).

```bash
# TASK-010
yarn vitest run tests/core/gatewayProbe.test.js
# TASK-011
yarn vitest run tests/core/gatewayResilienceEnv.test.js tests/cli/doctorCommand.test.js
# TASK-012 (docs → floor + real doctor budget gate)
yarn test:release-core
yarn doctor
```

Wave-boundary full `yarn test` runs at cycle close per RULES (regression net for the narrowed selections).

## §6 Acceptance Criteria

- [ ] `ukit doctor --gateway` prints a per-file advisory line for each `~/.claude/profile/*.json`, including the exact path and any missing managed key — without flipping `process.exitCode` (TASK-011)
- [ ] A probe failure against the credential-flap signature shows "No active credentials for provider: anthropic" in the doctor hint output, not just `HTTP 404` (TASK-010)
- [ ] Existing suites stay green: `tests/core/gatewayProbe.test.js`, `tests/core/gatewayResilienceEnv.test.js`, `tests/cli/doctorCommand.test.js` (TASK-010/011)
- [ ] `docs/GATEWAY.md` documents both the `--settings`/profile delivery-gap class and the HTTP 404 "No active credentials for provider: anthropic" failure signature with operator action (TASK-012)
- [ ] `docs/STATUS.md` has a 2026-09-16 active-work entry (root-cause chain, machine fix applied, restart guidance) and `docs/WORKLOG.md` a C18 entry (TASK-012)
- [ ] `docs/WORKLOG.md` ≤ 600 lines after archiving overflow to `docs/WORKLOG_ARCHIVE.md` (already gitignored, currently 1204 lines); `yarn doctor` exits 0 with every check ✓ (TASK-012)
- [ ] No task edits machine files under `~/.claude/**`; TASK-012 touches only `docs/` (all tasks)

## §7 Global Constraints

- Node >=20 (`engines`), yarn as package manager, vitest 2 via `yarn vitest run <file>`.
- No lint/typecheck script exists — do not invent one; state N/A where required.
- New doctor output is advisory-only: never enter the `checks` object, never set `process.exitCode`.
- Managed key names come from `GATEWAY_RESILIENCE_ENV_DEFAULTS` — no hardcoded duplicates in `doctor.js`.
- Probe `error` string format stays `'HTTP <status>'`; the body message is the additive `errorDetail` field only.
- Tests must inject temp `homeDir`/`profileDir` — no test may read the real `~/.claude`.
- Repo-side only: zero writes under `~/.claude/**`.
- Scan only files with the `.json` suffix inside the profile dir (never `.bak*`, `.sh`, or subdirectories).

## Planner Self-Audit

Checklist: 12/12 pass
- Coverage: every §6 criterion maps to a task (1→011, 2→010, 3→010+011, 4-6→012); every task traces to §1; the unfixable trigger is documented, not silently dropped; unhappy paths covered (malformed profile JSON, absent dir, non-JSON/oversized error body, `.bak` exclusion).
- Correctness: all Target Files verified to exist (`ls`, tests-map cross-check); no new source files; wave-1 tasks own disjoint file sets; TASK-012's deps (TASK-010/011) both land in wave 1; all commands are real package.json scripts (`vitest run`, `test:release-core`, `doctor`).
- Test quality: ≥1 happy + ≥2 genuinely different edge kinds per code task (malformed vs boundary vs empty-set vs naming); every Expected is a concrete value; both code tasks have RED-first regression cases that fail against today's code; no case can pass against an empty implementation.
Fixed during audit: task split reworked from caller's 2-task sketch to 3 tasks so the two doctor-code changes (probe error body vs profile scan) share no files and run parallel in wave 1; docs task chained behind both so GATEWAY.md only describes landed output.
Known gaps: gateway-side credential flap itself is unfixable here (documented in GATEWAY.md instead); scan checks key presence, not values (deliberate — values are user/machine-owned after the 2.4.2 posture flip); no release/CHANGELOG this cycle (docs + advisory CLI only, deferred to next release).

## Planner Report
PLANNER_MODEL: bao-opus
PLAN_REVIEW: Approved by bao-opus (Round 1 — 0 blocking, 3 minor clarity notes; TASK-012 executor should pin the row-15 overlap-check mechanism, §3 impl should state the 300-char errorDetail cap verbatim)

## Plan Review Log

### Round 1 — 2026-09-16 · bao-opus
Status: Approved

COMPLETENESS:
  - none — all sections present; no lint/typecheck script exists and §5 states the N/A explicitly; every §6 criterion maps to a task; out-of-scope list (watchdog, machine files, CHANGELOG/release) is explicit.
CONSISTENCY:
  - none — wave-1 disjointness claim holds against the §2 target-file table; the advisory-only contract (never in `checks`, `process.exitCode` untouched) is stated identically in §1/§3/§6/§7; C17→C18 numbering matches the stated caller rule; presence-only scan is justified consistently against the 2.4.2 posture flip.
CLARITY:
  - minor — §4 docs rows: only row 14 names its mechanism ("(grep)") and row 16 maps to `yarn doctor`; row 15 (WORKLOG/WORKLOG_ARCHIVE overlap lines = 0) names neither a mechanism nor a §5 command. The TASK-012 task file should pin it (e.g. a `sort -u`/`comm` overlap check or a `tests/consistency/` assertion) so "All TDD RED→GREEN" has a defined RED for docs checks.
  - minor — the 300-char `errorDetail` truncation cap appears only in the §4 boundary expectation; §3 says only "read the body text (bounded)". State the cap in §3 so implementation and test cannot diverge.
  - minor — the scan result list key `scanned` is named only in a §4 expected value (`{ scanned: [], compliant: true }`); §3's shape description omits it. One word in §3 fixes it.
SCOPE:
  - none — one subsystem (doctor/gateway observability + docs), 3 tasks ≤ the stated max; parallel uncommitted 2.4.2 work and the watchdog side-lane are correctly excluded from this plan.
YAGNI:
  - none — `homeDir`/`profileDir`/`keys` params are each justified by the §7 test-injection constraint; the rejected-alternatives list shows no speculative abstraction survived into the approach.

NOTES: Minor clarity items only; none would lead to a flawed plan. Recommend the TASK-012 task file pin the row-15 overlap-check mechanism and §3 state the 300-char cap verbatim before implementation.
