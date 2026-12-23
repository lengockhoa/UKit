# Changelog

All notable changes to UKit are documented here.

## 5.2.85 - 2026-12-23

### Security
- **Native engine without known advisories**: the Rust engine is rebuilt with a `serde_json` that no longer carries RUSTSEC-2026-0649, -0650 and -0659.
- **Release check**: `yarn release:verify` looks up every shipped npm and Rust dependency for known advisories and reads every packed file for credentials. A finding or an unreachable advisory source refuses the release.
- **Secret files on omp**: reading a secret file is refused there as on Claude Code.

### Owner orders
- **"Do not publish / push / tag / commit" holds without the word STOP**: the matching command is refused until a later message of the owner lifts it.
- **An owner STOP holds for the whole task**, also for a session that joins later; a running job that cannot be identified is named "MAY STILL RUN" instead of being counted as stopped.
- `mission close-check` names each owner restriction that still lacks proof.

### Fixes
- **omp prompt hook**: the skill router's time limit could be passed on long prompts; it is kept now.
- **Windows**: the worktree index is copied for paths with non-ASCII characters.
- **Hung-shell notice**: only processes that work in this project are reported or cleaned up; a test run of another project on the same machine is left alone.
- **Closing a task without a worker**: a verified `mission close-check` is recorded once, so `mission metrics` counts the task as completed.
- **Test batches**: two runs started in the same millisecond no longer share a run folder; a batch that ran out of time confirms that its process tree is gone; the kept output of a failed check still shows the counts and the first failing test.
- **Vitest 4**: test batches with more than one worker start again there (two options that version dropped are no longer passed), and a runner that refuses to start is quoted in the report.
- **Safe patch**: a small edit in a very large shared file is counted exactly instead of being refused as a broad rewrite.
- **Sessions**: a new session told only to go on takes the open Sol task along, and Sol gets the original prompt; mission commands know the session of the host; the same text sent in two sessions counts once per session.
- **Sol advisor**: a refused `/ukit:sol-review` says in plain text why and what to do.
- **Workers**: a worker of an ended host frees its slot and files when the host reconnects; job liveness works on Alpine.
- **Install and update**: an update killed inside a container no longer blocks the next one; an interrupted update says what to do next; a refused install leaves no empty folders; retired worker presets are removed.
- **Routing**: migrations get their playbook, and a plain "explain" gets none.

### Verification engine
- **Faster plan in large repositories**: a file that many tests share is examined once per plan instead of once per test. In this repository (2753 test files) the processor time of one plan fell from 20.8 s to 2.8 s.
- The test index is kept between runs, damaged index files are rebuilt, the test list is read once per run, and the native engine is chosen by project size. Go, JUnit (Maven, Gradle) and Playwright projects have their own adapter. Waiting for memory has a limit (`lowMemWaitMs`).
- **Selection in the native engine**: which tests a change reaches, and which stored passes may be reused, is decided by the Rust program; without it nothing is skipped or reused. Worktrees of one repository share their stored passes, and a test runs again when an environment variable it reads has changed.
- **Restricted file access (opt-in)**: tests can be run so that they cannot read or change files in home folders and on other disks (macOS sandbox, Linux bubblewrap).
- **Background calibration (opt-in, `autoCalibrate`)** after a green selective run.
- `ukit mission results` lists the test, review and build results of the present code state and marks those of an older one.

### Package
- Repo-only tools of the release evidence (live runs, cost records, final reports) are no longer shipped.

## 5.2.84 - 2026-12-22

### Temp folder hygiene
- **No temp garbage**: every session gets its own temp folder (`TMPDIR`/`TEMP`), deleted when the session ends on Claude Code and omp. Turn ends and session starts also sweep what killed sessions, UKit, `mktemp`, yarn and vitest left behind. Any other garbage in the temp folder, whichever program left it, goes after a day without use (git repositories after 10 days; other users' files, host and OS folders never). Files a running program uses are kept. Windows, macOS and Linux. Codex has no session-end event: it sweeps with `ukit mission capture|restore` and is told to run the script at the end.
- **Deleting temp garbage is not blocked**: the dangerous-command guard lets `rm -rf` through for named paths inside the temp folder; the folder itself, `/*`, host folders and the project stay refused.
- Script: `node .claude/ukit/runtime/tmp-clean.mjs status | clean [--idle <minutes>] [--any <hours>] | rm <path>...`. Switches: `tmpCleanup.enabled`, `sessionTmpdir`, `idleMinutes`, `anyIdleHours` in `.ukit/storage/config.json`.

### Fixes
- **Long one-line prompts no longer stall the prompt hook**: a 20k-character line (joined log, CSV, base64) took 18 s and could lose routing at the 20 s limit; routing it now takes about 1-4 s. A scan request that names another purpose near the verb (unused files, TODOs, performance) no longer loads the security skill, unless a security word is near it too; "near" means within about 300 characters.
- **Support re-export**: `ukit telemetry export-support` (and the automatic re-projection via rollout/schedule) no longer reaps a just-written empty `records.jsonl` that the manifest still lists — the re-projection now keeps the empty file so manifest and disk stay consistent on a same-dir re-export (`d7a23187`).
- **Backup pruning**: same-run backups are never pruned — the real v3-upgrade regression caught by the cross-platform CI run (backup mtimes made newest-first eviction arbitrary enough to reap a `.bak` created by the run in flight) now has an explicit protect-set for backups created by the run currently in flight (`90180082`).

- **Marker store migration**: on a Mac with many running programs the process list passed 1 MB, could not be read and the migration refused; it is now read in full.
- **Publish guard**: the pushed tag is bound to the exact commit and a draft GitHub Release is refused; an unreachable registry is reported as unknown, not as "version absent".
- **Memory**: recall masks stored secrets on the full text in every lane, before any snippet is cut.
- **Index**: a query that names a compound symbol exactly ranks the file declaring it first.
- **Safe patch**: independent patches on one file started at the same moment in one process take turns; before, the later one could be refused although nothing was wrong. A patch started from inside another one is still refused at once.
- **Owner requirements**: several sessions or processes steering one task at the same moment no longer lose a requirement in practice: a writer that is overtaken tries again up to 10 times (was 3) before it writes regardless.
- **Goals and roles**: approval waits close per session; the quality check stays on the integrated candidate; a slice's delivery scope comes from its own ledger rows.
- **Telemetry**: unchanged support evidence is reused, crash reports are counted, and waits and usage gaps carry an explanation.

### Package
- Four repo-only modules (including the bench comparison tool) are no longer shipped.

### Tests
- A killed test run no longer leaves its temp tree behind: the next run removes trees whose owner process is gone.
- Isolated test homes reuse the installed Rust toolchains; before, `rustup` downloaded a full toolchain (~1.3 GB) into each test home.

### Verification ledger
- An independent audit re-read the 1873 rows closed in the b35-b47 batches: 749 met the closure bar and 1124 were reopened with a precise gap. A full trace run then reopened the rows whose proof needed a tool that is not shipped or a release that had not happened yet. The current count is in `docs/release/v5-trace-summary.md`.

## 5.2.83 - 2026-12-20

### Security: a plain scan request now scans and fixes
- "scan cho tôi project" / "quét bảo mật" in any project: the built-in checks find the issues from the code (no external report needed) and the same turn fixes the safe class A batch (security-only edits in unprotected files). The owner's scan request is the batch approval (`batch approve … --by owner-request`), recorded hash-bound as before; the scan summary prints a `Scan-and-fix:` line with the exact batch id, hash and steps (approve → start → apply each fix recipe → validate → complete `--test`). Report-only wording ("chỉ quét", "report only", "đừng sửa") and incidents still stop after the assessment; class B dependency moves keep one yes/no question; protected core/business logic (C), non-security (D) and unverified (E) are never edited. Batch allowlist, seal, rescan and functional-test checks are unchanged.
- Routing: plain wording without the word "security" ("scan cho tôi project", "scan project giúp tôi", "quét dự án", "scan my repo") now selects `discover-security` in the route catalog (both copies; shared by the Claude Code hook, omp and Codex `route-task`); unrelated scans ("scan the images folder", "rescan index") do not.
- Guards (Sol advisory): only the owner's own scan/fix request counts as approval (never an internal rescan, automation or report text); the `Next:` line no longer counts the class A batch as an owner question; CORS/cookie/CSP/HSTS/redirect fixes read the real allowed origins/hosts from config first and are reported as needs-owner instead of guessed when a legitimate cross-origin or login flow is unclear.
- `/ukit:security` command doc, `discover-security` skill and the instruction router line describe the scan → fix → verify flow; `tests/security/fixRecipesCli.test.js` runs the printed steps end to end on a fixture (finding fixed, batch completes, incident offers no edits); `tests/security/scanRouting.test.js` pins the routing wording.

## 5.2.82 - 2026-12-20

### Security: web-scanner (Burp/ZAP) issue classes caught at the source, Burp HTML import, deeper runtime CORS probe
- `security import` reads Burp Scanner **HTML** reports (`burp-html`): every issue instance becomes a suspected finding with severity, confidence, host+path, decoded issue detail and remediation, mapped to UKit checks (SES-CORS, INJ-SQL, INJ-XSS, SES-CSRF, SES-BROWSER-STORAGE, SUP-INTEGRITY, SUP-TLS, SES-CLIENT-EXPOSURE, …). Previously these reports were rejected as an unsupported format.
- Builtin SAST gains web rules: `cors-wildcard-credentials` (multi-line: wildcard origin + credentials within 25 lines, e.g. FastAPI `allow_origins=["*"]` + `allow_credentials=True`), `cors-flask-credentials`, `cors-reflect-origin`, `cors-unencrypted-origin`, `sql-string-build` (f-string/`%`/`.format`/concat/template SQL at value positions; `{schema}`-only identifiers stay silent), `sql-fstring-block`, `mybatis-dollar`, `dom-storage-manipulation`, `dom-source-to-sink`, `dom-open-redirect`, `private-ip-client`, `sourcemap-prod`, `csrf-disabled`, `cookie-samesite-none`. Rule options `near`/`fileHas`/`skipFile`/`skipIf` keep false positives down.
- Builtin config: nginx `$http_origin` reflection (`proxy-cors-reflect`), HTTPS server without HSTS (`proxy-no-hsts`), third-party script/stylesheet without SRI (`script-no-sri`, one finding per URL), Vue CLI default production source maps (`vue-cli-default-sourcemap`).
- Runtime probe (authorized target only): CORS also tests a trusted subdomain, the plain-http origin and `null`; flags a publicly served JavaScript source map (`sourcemap-exposed`).
- `discover-security` skill: Lane 2 web-hardening checklist item, new `references/web-scanner-findings.md` (scanner issue → root cause → fix → detecting rule, plus known scanner false positives), remediation patterns for CORS/CSRF/DOM/SRI/source maps/HSTS; `/ukit:security` documents the Burp HTML import.
- **Fix recipes in the fix workflow:** new `.claude/ukit/security/fixes.mjs` attaches a concrete source-level recipe to every finding as `remediation` (by rule id, then by UKit check id): CORS allowlist (FastAPI/Express/Spring/Flask/nginx `map`), bound SQL parameters (psycopg/SQLAlchemy/node-postgres/JDBC/MyBatis `#{}`, LIKE), CSRF token + SameSite, same-origin redirect/storage validation, SRI hash or self-hosting, production source maps off, private IPs out of client code, HSTS/CSP/clickjacking/nosniff headers, cookie flags. Imported Burp/ZAP issues get the UKit recipe of their check (scanner text kept as `external.remediation`); an imported issue with no UKit recipe never turns its scanner text into a fix instruction (untrusted data: no batch `fixes` entry, `fix` mode says to check the report). Redirect recipes navigate to the checked `url.href` (a rebuilt pathname reopens `/.//evil.com`), server-side redirects get their own recipe, and the advisory `fixes` list is outside the batch approval hash so a line shift never cancels an approval; `fix` summary rows are forced to one line so an imported title/path/package name cannot forge a `fix:` line; the SRI recipe downloads to a file and stops on failure before hashing. Each proposed batch carries the recipes to the edit step (`batch propose` prints `fix <id> (file:line): …`; class C tasks get `suggestedFix`), `fix` mode prints a `fix:` line under each top finding and the report shows the full "Fix:" line. Skill/command docs tell the batch to apply that recipe.
- Tests: `tests/security/fixRecipes.test.js` (recipe coverage for every web rule, check-id fallback, import precedence, redirect normalization payloads, approval hash stable across line shifts, unmapped import kept out of fixes, `fix` mode output), `tests/security/webScannerRules.test.js` (26 cases: positives, safe equivalents silent, SRI dedupe, Burp HTML import, local probe server) and `tests/security/webScannerGuards.test.js` (false-positive guards: tagged/typed SQL templates, CORS allowlists, encoded redirects, MyBatis `@Value`; per-tag SRI; bounded Burp HTML parse with truncation warning; linear-time SRI/heading scans; same-origin source-map probe confidence).

## 5.2.81 - 2026-12-20

### Batch 37: 120 more V5 requirements closed in ONE apply run on the published 5.2.80 candidate across a 6-lane / 120-row pool (8 POST-PUBLISH rows — 4 live registry rows + 4 report carry-forwards — flip immediately, no defer phase)
- Lane tests: `tests/trace/b37/` gains 18 test files across 6 lanes, per-workstream split ≤10 cases/file to satisfy the enforced audit-gate budget — lane 1 V5-19 telemetry + dispatch-span pins (20 rows), lane 2 V5-02+V5-18 native-goal adapter + index/safe-patch (20), lane 3 V5-05+V5-06 director routing + guidance (20), lane 4 V5-11+V5-13 ownership/delivery/caller inventories (20), lane 5 V5-10+V5-14+V5-15 obligation/decision-wait/audit (20), lane 6 V5-12/V5-13 measured comparisons + the 8 POST-PUBLISH rows (20: 4 live V5-11:205/206/241/243 asserting the real published registry + 4 report carry-forwards V5-05/06/08/20:462). Two helper-built title grammars are supported end to end: `it(title('NNN', …))` (SENTENCES keyed `'NNN'`) and `it(rowTitle('V5-XX:NNN', …))` (SENTENCES keyed by the full item id); per-row in-test sha16(master sentence) === ledger textSha identity and flip-safe gap ties as in earlier batches. Merged suite 121/121 green; enforced audit gate PASS (20 files, 0 enforced, 0 advisory).
- Ledger: batch 37 closed the FULL pool of 120 items in a single apply run stamped `Published candidate: 5.2.80` — because 5.2.80 was already real on npm, the 8 POST-PUBLISH rows were stamped and flipped in the first run (no defer/re-run phase, unlike batches 35/36). Done 6885 → 7005 of 11789 (partial 4833 → 4713, open 2 unchanged — owner-gated UVE:500/UVE:800). Per-item evidence in `docs/release/evidence/v5-batch37-closures.json`.
- Closure tooling committed for reproducibility: `docs/release/tools/build-rows-b37.mjs` (mechanical 120-row map from the pool plan: sha16 triple-check, exactly-one driving title per row, BOTH helper-title fallback forms byte-checked against the SENTENCES tables) and `docs/release/tools/apply-b37.mjs` (6-lane closure: per-lane APPROVED gate, per-lane accepted-set membership equality, the publish-gated family enumerated as FULL item ids (suffix-family matching deliberately dropped), helper refs rewritten to the resolvable `test:<file>#it(…` ledger form).
- Audited by 6 independent read-only adversarial auditors — all APPROVED (120 accepted, 0 rejected). Lane 5's first verdict was CHANGES_REQUESTED on the enforced file-over-budget gate — the sole ship-blocking finding across all 6 lanes — cured by the per-workstream split and independently re-verified (the auditor reconstructed the pre-split file from its own transcript and confirmed all 20 it() blocks byte-identical) before the final APPROVED.

## 5.2.80 - 2026-12-20

### Batch 36: 114 more V5 requirements closed pre-ship across a 6-lane / 120-row pool (6 POST-PUBLISH live rows defer to the post-publish flip); publish dry-run rehearsal restored in the ship chain
- Publish dry-run rehearsal restored (cures the recorded 5.2.79 deviation Sol F-10c13ebb): the ship chain runs `npm publish --dry-run` in scripted order (after `--check-remote` PASS, before the guarded real publish).
- Lane tests: `tests/trace/b36/` gains 45 files across 6 lanes — lane 1 V5-19 telemetry + dispatch-span pins (20 rows), lane 2 V5-18 index + safe-patch pins (18), lane 3 V5-14+V5-15 decision/permission-wait/audit demonstrations (20), lane 4 V5-05+V5-06 director routing + guidance-catalog tests (20), lane 5 V5-10 obligation/closure distinct-case proofs (18), lane 6 V5-12/V5-04/V5-13 measured comparisons + the 6 POST-PUBLISH live rows (24). Every lane uses a SENTENCES single-source helper table with per-row flip-safe ties: sha16(master sentence) === ledger textSha always asserted; partial rows assert gap-fragment containment, done rows are accepted, anything else hard-errors — so any later partial→done flip keeps the suite green. Honest @test-size per file; bare runner only. Lane 6's drive harness was cured of tree-local shared-state leakage before integration (fixture-pin fix: fresh temp vitest config importing the real one with `test.include` = exactly the fixture paths, run/plugin/tmp/storage dirs redirected into the temp dir, `makeContext` overlay pins config/batch state; worker fix integrated and the merged `tests/trace/b36/` suite runs 125/125 green).
- Bump-tolerant version pins in the new lane-6 tests (b35 gate-fix pattern): the bench-environment parity assertions compare `installedPackage` against the TREE's package.json (`TREE_PACKAGE` from `lane6-helpers.mjs`) instead of an equality pin on `@ngockhoale/ukit@5.2.79`, so the dynamic parity claim survives version bumps; exact-version binding stays on the recorded decision/receipt/tag/registry artifacts (`tests/trace/b36/lane6-helpers.mjs`, `tests/trace/b36/lane6-v504-concurrency.test.js`).
- Ledger: batch 36 processed the full pool of 120 items across 6 lanes — closed 114 pre-ship; 6 rows (V5-04:461/462, V5-11:461, V5-13:461, V5-16:461/462) are POST-PUBLISH live rows whose tests assert the real registry and flip only after the real publish exists (`--published-version <ver>` stamped into the basis in the post-publish apply run). Done 6765 → 6879 of 11789 (partial 4953 → 4839 pre-ship, open 2 unchanged — owner-gated UVE:500/UVE:800). Per-item evidence in `docs/release/evidence/v5-batch36-closures.json`.
- Closure tooling committed for reproducibility: `docs/release/tools/build-rows-b36.mjs` (mechanical 120-row map from the pool plan: sha16 triple-check, POST-PUBLISH marker, both title grammar forms, helper-title fallback via the SENTENCES table, prefix-stripped literal match for the workstream-prefixed rows) and `docs/release/tools/apply-b36.mjs` (6-lane two-phase closure: APPROVED gate per lane, accepted-set membership equality, per-ref validation incl. exactly-one `it(title('NNN',` for helper refs, ledger refs written in the resolvable form `test:<file>#it(title('NNN'`).
- Audited by 6 independent read-only adversarial auditors — all APPROVED (120 accepted, 0 rejected; fixes before verdicts: lane-1 one-shot aggregate pin → per-row flip-safe; lane-5 hard-required-partial → GAP_TIE flip-safe map; lane-4 under-delivery 18 → 20 with the missing sentences added and re-audited).

## 5.2.79 - 2026-12-19

### Batch 35: 63 more V5 requirements closed pre-ship (12 delivery-scope/carry-forward rows defer to the post-publish flip); mission reconcile() consults real destination state; the comparator becomes packed-loadable
- Mission reconcile() destination-state cure: `plan reconcile` now consults the REAL destination per mutation — `probeGitDestination` (`git rev-parse -q --verify refs/tags/<tag>`) and `probeRegistryDestination` (`npm view <spec> version`) — and steers the action: destination already carries the effect → `confirmMutation <id> success` (never replay blindly); it lacks the effect → `confirmMutation <id> absent, then a retry may run`. With no destination bound the legacy text is byte-identical; the CLI binds `destinationFromProject` on every reconcile run (`src/cli/commands/mission.js`). Tests: `tests/trace/b35/lane4-reconcile-452.test.js` (before/after on a real git destination with the tag deleted between consults, real npm-registry consults both directions, real CLI drive, legacy byte-identity pin).
- The measured-comparison comparator becomes packed-loadable (V5-11:040 second clause): `scripts/bench/speed-compare.mjs` inlines its `speed-evidence.mjs` import (22,684 → 21,655 bytes, all 24 exports — the 22 prior + the 2 inlined — and every test-pinned message preserved; four non-pinned throw messages were shortened — w94/w133/b34 gates green) and ships via ordered pack reinclusion after `!scripts/bench/**`; `tests/trace/b35/lane3-094-shipping.test.js` extracts the real npm-pack tarball and runs the comparator's gates from the packed layout. `tests/integration/packageArtifact.test.js` records the measured unpacked ceiling raise 12,600,000 → 12,700,000 (measured at the ship tree 12,622,298 = packed unpacked 18,744,066 − 6,121,768 prebuild binaries; headroom 77,702 bytes ≈ 75.9 KiB; comparator full API pinned by tests).
- New `scripts/bench/release-flow-measure.mjs`: real release-flow measurement over the publish/review decision records + the 20 V5-* ledgers (elapsed/resource/repeated-work claims through the shipped comparator; recursive-spawn guard so child mode never re-enters main mode) — the V5-xx:040 release-flow cure vehicle.
- Ledger: batch 35 processed the full record-curable pool of 75 items across 4 lanes — closed 63 pre-ship: published-candidate release-gate rows (24 × :447/:449/:442/:443/:455/:020 driven on the real 5.2.78 gate — releaseSteps 15 phases, verify-release parity, publish-guard refusal teeth, live --check-remote PASS, fake-remote shim vs real provenance), delivery-scope/consumer rows (8 × :461/:462/:469/:470/:471/:452/:450 — generator subprocess regenerates the determination against the real published candidate, refusal teeth are real exit-2 paths), release-flow/comparator rows (17 × :040/:456/:457/:094 with real drives incl. decision runtime, STOP-guard, resume, sol-review preflight, child scheduling), installed/reconcile rows (14 × :452/:031/:460/:446/:500/:001 with real installed harness drives, a NEW named 031 mutant class (symlinked PARENT-directory escape killed by the shipped `assertInsideRoot`), live Codex-CLI sol drives, EN/VI language-normalization trace). 12 rows (6 × :461 + 6 × :462) are conditionally accepted and flip only after the real publish exists (`--published-version 5.2.79` stamped into the basis in the post-publish docs-sync commit). Done 6690 → 6753 of 11789 (partial 5028 → 4965 pre-ship, open 2 unchanged — owner-gated UVE:500/UVE:800). Per-item evidence in `docs/release/evidence/v5-batch35-closures.json`.
- Lane tests: `tests/trace/b35/{lane1-release-gate-a,lane1-release-gate-b,lane1-release-gate-c,lane2-delivery-scope-461-a,lane2-delivery-scope-461-b,lane2-carry-forward-462,lane2-authority-469-470,lane2-reeval-471,lane2-reconcile-reuse-452-450,lane2-pack-binding,lane3-040-rows,lane3-456-rows,lane3-457-rows,lane3-094-shipping,lane4-reconcile-452,lane4-scope-cures,lane4-installed-baselines,lane4-installed-001}.test.js` + shared helpers `lane{1,2,3,4}-helpers.mjs` + the runner-hygiene regression `runner-history-baseline.test.js`. Every accepted row's cited it() title matches its ledger ref verbatim; audited by four independent read-only adversarial auditors — all APPROVED round 1 (lane-4 findings F1-F8 recorded non-blocking: consult conflation bounded by the never-replay/confirmMutation gates, decorative kill wrappers with load-bearing evidence verified elsewhere, loose tag regex).

## 5.2.78 - 2026-12-19

### Batch 34: 63 more V5 requirements closed pre-ship (5 delivery-scope rows defer to the post-publish flip); publish-guard remote-provenance enforcement; measured-comparison claim gates land in the repo comparator
- Publish-guard remote-provenance enforcement (§4.2 defense in depth): npm publish now mechanically refuses unless the exact version exists on the remote — `git ls-remote --tags origin refs/tags/v<version>` resolves AND `gh release view v<version>` succeeds — both as a standalone read-only pre-check (`publish-guard.mjs --check-remote <version>`) and enforced inside the guarded-publish path before the decision record and before any upload (network failure fails closed). This closes the batch-33 publish-command-first deviation class: git push → GitHub Release → npm publish is now enforced by the tool, not only by the runbook. Tests: `tests/release/publishGuardRemoteCheck.test.js` (8 cases: injectable unit + real PATH-shim enforcement + usage exit).
- Measured-comparison claim gates land in the repo comparator `scripts/bench/speed-compare.mjs` (closure audit defect M-D1, corrected): the comparator gained real claim gates — `resourceRecord`/`captureResource` (process.resourceUsage — peakRssBytes/cpuUserMs/cpuSystemMs; UNKNOWN is never coerced to 0), `repeatedWorkRecord`/`repeatedWorkClaim` (per-op rows, totals, less/more/equal-duplicate-work verdicts) and `comparisonRecord` (complete only when elapsed, resource and repeated-work gates are all measured — throws on missing gate input). The batch-33 "unshipped comparator" claim is resolved as: the gates live in the real repo module and drive the lane tests from there; the comparator itself stays a repo-only dev instrument EXCLUDED from the npm package (`!scripts/bench/**`, per the pack-hygiene governance allowlist `APPROVED_PACK_REINCLUSIONS` and the artifact size ceiling — no shipped runtime module imports it; an interim re-inclusion in this cycle was withdrawn after release review showed it would ship an unloadable module missing its `speed-evidence.mjs` sibling and breach the unpacked-size budget).
- 034 feasibility probe (no rows flipped): one real supported-caller observation recorded — `codex exec 0.172.0` (read-only) in a freshly installed 5.2.77 consumer read AGENTS.md, self-selected `query-index.mjs --symbol` (exact match), ukit hooks fired in-session; verdict DRIVABLE with a strict per-workstream scope guard (`probe-034-observation.json`; the 20 ×:034 rows each need their own real session, never extrapolated).
- Ledger: batch 34 processed the full record-curable pool of 80 items across 3 lanes — closed 63 pre-ship: measured-comparison records (21 × :040/:457/:456 real harness drives with recorded elapsed/resource/repeated-work claims at equivalent workload, incl. honest slower/equal verdicts), integrated-candidate records (22 × :031 focused regressions with mutation-kill proof that each catches a real risk existing checks missed — 5 bases narrowed to genuine residuals by the round-1 audit; 17 × :458/:444 incl. packaged-tarball drives), process-step records (20 × :447/:446/:449/:498/:023/:026/:471 incl. real CLI --version drives and real drift/stale-receipt/version-bump/channel legs). 17 rows stay honestly partial: 11 measured-comparison domain-qualified rows, 1 integrated-candidate (input-shape residual), 5 × :461 delivery-scope determinations that are conditionally accepted but only flip after the real publish exists (`--published-version` stamped into the basis in the post-publish docs-sync commit; the pre-ship evidence refuses to name an unpublished version). Done 6622 → 6685 of 11789 (partial 5096 → 5033 pre-ship, open 2 unchanged — only the owner-gated UVE:500/UVE:800 live-timing rows remain). Guard test `tests/release/v5Batch34Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch34-closures.json`.
- Lane tests: `tests/trace/b34/{m-measured-helpers,m-measured-records,m-measured-comparator-gates,m-measured-rows-a,m-measured-rows-b,m-measured-rows-c,i-integrated-helpers,i-integrated-031-regressions,i-integrated-packaged,p-helpers,p-finalcheck-harness,p-delivery-scope,p-entrypaths-023-026,p-finalcheck-447-a,p-finalcheck-447-b,p-records-446-449,p-reeval-471,p-reuse-498}.test.js` + the shipping generator `scripts/release/delivery-scope-determination.mjs` (461 schema ukit-delivery-scope-determination/1, 20 slices, publishGate.required=true). Every accepted row's cited it() title matches its ledger ref verbatim; audited by three independent read-only reviewers in adversarial rounds (M round 1 CHANGES-REQUESTED — unshipped-comparator claim + package.json defect — fixed and APPROVED round 2; I round 1 CHANGES-REQUESTED — 5 over-claimed 031 bases — narrowed and APPROVED round 2; P APPROVED round 1 with the 461 conditional acceptance verified honest).

## 5.2.77 - 2026-12-19

### Batch 33: 96 more V5 requirements closed by independently audited behaviour tests across four lanes; measured-comparison verifier capture made deterministic
- Measured-comparison determinism fix (closure audit): the CAPTURE_VERIFIER recorded content now forces serial verifier execution via the shipped `UKIT_VERIFY_CONCURRENCY=1` override (release-dag.mjs honours an explicit override with the in-file comment "1 = serial" — no shipped script edited), making `result.failedPhase` and the whole canon content byte-reproducible (3× fresh-process proof; contrast: under the default concurrency cap 4, first-failure-aborts-siblings gave 3 distinct `failedPhase` values in 5 runs). The recorded `env.toolchain` is relabelled honestly (the first yarn-invoking verifier phase fails and aborts siblings — a core lane is never the recorded failure), and every accepted fast-path-vs-baseline record carries three honesty disclosures: a stubbed yarn/npm verifier over a near-empty consumer, the measured verdict is `slower` (native ≈128 ms vs JS ≈108 ms — `chooseApproach` picks js-baseline), and cold-state correctness parity is shallow.
- Execution-ledger honesty (closure audit): the post-integration user-owned-state clause now drives a REAL out-of-projectRoot Edit asserting `rejected === true && reason === 'outside-product-workspace'` with zero banked receipts (teeth proven twice by independent guard neutralization), and discloses plainly that the execution ledger has no user-owned scope beyond that shipped guard — `payload.cwd` is a Bash-only scope key and Edit receipts carry no taskInstanceId.
- Ledger: batch 33 processed 143 items across 4 lanes — closed 96: process-step proof records (46 × :036/:037/:029 routed-playbook / first-seam / mission-plan-artifact drives, incl. the pinned SEAM_SLICE_037 sha/date/caps slice and the raw events.jsonl data-payload artifact), measured-comparison records (18 × :018/:028 deterministic capture content + live fast-path-vs-baseline drives), integrated-candidate records (32 × :030/:460/:455 real-repo triage/index drives, out-of-workspace refusal, npm-pack + tar + sha256 + imported-module drive); 47 rows stay honestly partial with the exact remaining gap recorded and agreed by the auditors (incl. all 16 outcome-dod rows — the 481 DoD quantifier requires each workstream's mandatory applicable set to be done ∪ na; none is). Done 6526 → 6622 of 11789 (partial 5192 → 5096, open 2 unchanged — only the owner-gated UVE:500/UVE:800 live-timing rows remain). Guard test `tests/release/v5Batch33Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch33-closures.json`.
- Lane tests: `tests/trace/b33/{p-process-steps-records,p-process-steps-rows-a,p-process-steps-rows-b,m-measured-records,m-measured-rows-a,m-measured-rows-b,i-integrated-records,i-integrated-rows-a,i-integrated-rows-b}.test.js` + helpers (family drives + per-row closure it()s over the full closure bar; every cited it() title matches its ledger ref verbatim). Audited by four independent read-only reviewers in three adversarial rounds: round 1 rejected all four lanes (real defects — temp-dir stub basis, unshipped comparator, non-deterministic capture, dishonest foreign-cwd clause, DoD quantifier drop); rounds 2–3 fixed every finding and ended APPROVED on all lanes (P round 2, M round 3 + restored 9 accept-eligible verifier rows, I round 3, O round 2). The 0-accepted outcome lane stays honestly partial — its closure bar is real, not decorative.

## 5.2.76 - 2026-12-18

### Batch 32: 94 more V5 requirements closed by independently audited behaviour tests; owner-summary renderer extended to the 5 process-step families (264 proof records)
- Renderer extension: `scripts/release/owner-report-from-proof.mjs` FAMILIES table adds the 5 process-step sentences shared by the workstream masters — :005 join-task, :006 root-task, :032 disposable-consumer, :033 source-versions, :038 handoff-representation. Every carrying workstream now gets a proof record citing the committed shared driving test (batch-29 e3-oc-tasks for :005/:006, batch-25 d-fault-seam-disposable for :032, batch-25 w132RunRecord + impact-bench for :033, batch-25 task-representation for :038) plus the batch closure evidence that independently audited it; the proof JSON grows 164 → 264 records (contract test pin updated, `--check` PASS).
- Ledger: batch 32 processed 113 items across 3 lanes — closed 94: caller-ownership map (18 × :025, each material caller mapped to its actual runtime owner over real `resolveImpactContext`/`buildCodeIndex` index-core drives with npm-source + runtime-copy twins and real claim-owner refusals), distinguishing inventory (3 × :030, real hook/advisor/plan drives that distinguish a material failure: mission dispatch cap + slot race, sol-review replay/stale/quota-vs-malformed, mission receipt replay/idempotence), and process-step proof records (73 × :005/:006/:032/:033/:038; closure bar: committed record exists, record textSha === ledger textSha, every cited ref resolves to a tracked path, record cites the family's driving test + batch evidence). 19 rows stay honestly partial (the baseline-artifact-shaped caller rows V5-02:025/V5-20:025 and the docs-only distinguishing rows). Done 6432 → 6526 of 11789 (partial 5286 → 5192, open 2 unchanged — only the owner-gated UVE:500/UVE:800 live-timing rows remain). Guard test `tests/release/v5Batch32Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch32-closures.json`.
- Lane tests: `tests/trace/b32/{h-proof-step-records,h-proof-step-rows-a,h-proof-step-rows-b,e-caller-ownership-map,f-distinguishing-inventory}.test.js` (101 tests: aggregate guard + sentence identity + artifact realness, 73 literal per-row closure it()s over the full closure bar via shared helpers, 21 caller-ownership cases, 4 distinguishing-inventory cases) — every cited it() title matches its ledger ref verbatim; audited by three independent read-only reviewers (callers 18/20 accepted, distingo 3/20 accepted, proof 73/73 accepted; all `fixVerdict: APPROVED`).

## 5.2.75 - 2026-12-18

### Batch 31: 119 more V5 requirements closed by independently audited behaviour tests; Vietnamese owner-summary renderer from committed proof
- Shared owner artifact: `scripts/release/owner-report-from-proof.mjs` renders `docs/release/v5-owner-summary-vi.md` (Vietnamese checklist per V5-20:499: phạm vi, giữ test, an toàn selector, benchmark, dọn dẹp, commit identity, phiên npm, bằng chứng cài đặt, giới hạn còn lại) + `docs/release/v5-owner-summary-proof.json` (164 proof records; every cited ref resolves in-repo). Missing required proof refuses before writing anything; family-sentence sha mismatches against the ledger refuse too; the renderer writes only its 2 outputs; keyword-selected clause evidence and ledger gaps are disclosed verbatim in the rendered text.
- Ledger: batch 31 closed 119 items — the owner-summary renderer rows (78, incl. the open row V5-17:485), template reuse-rule parity across workstreams (20 × :009), real master-admission scope resolution via buildAdvisorContext over a journaled >32 KiB master (20 × :007 incl. V5-07:007 which the brief had wrongly excluded), and the discovery-scope reassessment V5-16:051 whose caller tripwire now scans the whole shipped surface (src/, bin/, shipped template runtime) plus 3 npm-excluded dev-script call sites with their package.json files-globs asserted verbatim. Done 6313 -> 6432 of 11789 (partial 5403 -> 5286, open 4 -> 2 — only the owner-gated UVE:500/UVE:800 live-timing rows remain). Guard test `tests/release/v5Batch31Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch31-closures.json`.
- Lane tests: `tests/trace/b31/{vi-owner-report-contract,vi-owner-report-rows-a,vi-owner-report-rows-b,c-template-reuse,d-scope-resolution,g-v516-051-discovery-scope}.test.js` (147 tests; the vi suite split contract 9 + rows-a 39 + rows-b 39 under the 40-case unit budget, it() titles byte-identical) — every cited it() title matches its ledger ref verbatim; audits by independent read-only reviewers (vi lane approved + post-approval presentation fixes re-checked; tpl/scope/g16 fix round re-audited in place).

## 5.2.74 - 2026-12-18

### Batch 30: the final 16 batch-29 rows closed by independently audited behaviour tests; mission receipt hardening
- Mission receipt hardening (closure audit): a receipt is only bound to a run whose cited origins actually exist — a cited `--job` must resolve to a recorded dispatch id, a journal `job.start` event, or a `plan.jobs` entry, and a cited `--worktree` must be a claimed (worktree-binding) or dispatched-in checkout; ghost origins warn at record time instead of their truthiness silencing the unbound-receipt warning, and unbound receipts stay `not-closable` (`--close` exit 1). Run binding is candidate-scoped (head AND dirtySha, on both the command match and the result-sha-in-ref path), so after a real candidate change a receipt citing the old candidate's run stays unbound and audit-refused.
- Worktree platform: `isolatedWorktreeOf` takes an injectable platform argument (default `process.platform`), so the win32 case-fold branch is drivable on any host; default behaviour is byte-identical on every platform.
- trace-master: the test-ref resolver also matches titles whose quotes are escaped inside string literals (raw substring still wins first), so ledger refs can carry exact test titles containing apostrophes.
- Ledger: batch 30 closed the last 16 non-accepted batch-29 rows (11 no-toggle rows proven by exhaustive config-surface enumeration + fs recorders, the win32 case-fold row, the two receipt rows, and the live vulnerability-intelligence row). Done 6297 -> 6313 of 11789 (partial 5419 -> 5403, open 4). Guard test `tests/release/v5Batch30Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch30-closures.json`.

## 5.2.73 - 2026-12-18

### Batch 29: 134 more V5 requirements closed by independently audited behaviour tests; persistent verification-metadata migration
- Persistent verification metadata (`.ukit/storage/uve/env.json`) is now versioned (`{schema, env}`): a supported update migrates the legacy bare env fingerprint in place (idempotent, values preserved, atomic tmp+rename); a newer/unknown schema is never rewritten — the reader treats it as an environment change and forces a full run (fail closed). The install pipeline runs this migration best-effort: a failed migration never fails the install (warning on stderr); a successful one prints the schema range on stdout.
- Sol advisor: `spawnCodex` is exported and takes an explicit platform argument, so the Windows `cmd.exe /d /s /c` path is exercised by a real test instead of faking `process.platform`.
- Ledger: batch 29 resolved 150 items — 134 closed; 16 stay partial with the exact gap (2 audit-rejected: a win32 case-fold row that cannot be driven on darwin, and a settings row whose condition is not a real `.ukit/storage/config.json` toggle; 14 agreed keep-partial). Done 6163 -> 6297 of 11789 (partial 5553 -> 5419, open 4). Guard test `tests/release/v5Batch29Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch29-closures.json`.

## 5.2.72 - 2026-12-17

### Batch 28: 148 more V5 requirements closed by independently audited behaviour tests; mission evidence provenance
- Mission evidence provenance (the audit-F product fix, now shipped): `engineOf` resolves the running engine on the detectHost spine — an explicit `UKIT_HOST`/`UKIT_HARNESS` wins first (an unknown value resolves to `unknown`), curated marker sets only, and `CODEX_HOME` alone is never a codex marker (a shell profile exports it everywhere); ambiguity resolves to `unknown` (two deliberate divergences from `detectHost`: `UKIT_HARNESS` instead of `UKIT_AGENT_ID`, and an unknown explicit value short-circuits instead of falling through). `producerOf()` stamps the engine plus a 12-hex session digest — the raw session key is never persisted. Verify-run records (pass and fail), evidence records and safe-patch `--json` receipts (patched and refused) retain `command`, `evidenceOwner` and the exact status; stop receipts retain `producer {engine, command}`.
- Ledger: 148 items closed; 2 stay partial with the exact gap (host-side skill/playbook session loading and module-private notification scanning are not observable from tests). Done 6015 -> 6163 of 11789 (open 5705 -> 5557). Guard test `tests/release/v5Batch28Closures.test.js`; per-item evidence in `docs/release/evidence/v5-batch28-closures.json`.

## 5.2.71 - 2026-12-17

### Batch 27: 101 more V5 requirements closed by independently audited behaviour tests; fixes found by them
- Index refresh: the summary names the basis each reuse decision actually used (`reuseBasis`: `file-digest-unchanged`, `file-mtime-unchanged-no-digest` for digest-less over-cap files, or `outside-hint-set` for files an incremental hint run carried verbatim). A refused hint set that falls back to the full path prints `incrementalFallbackReason`. When a live builder holds the build lock, a warning on stderr says the prior generation is being served stale (stdout/JSON unchanged).
- Safe patch: a target that is not strict UTF-8 is still refused with the same message and exit code; `--json` now also prints its classification (`inapplicable`, `not-strict-utf8-text`, binary-like vs invalid UTF-8 bytes).
- Test batches: a plain-sentence warning (for example the empty-inventory "not a pass" notice) is printed as text instead of `undefined`.
- Memory explain: shows what a hit supersedes and, for a superseded entry, who replaced it (`replacedBy`).
- Sol advisor: the reply names the files withheld from the reviewer packet (outside the repo, sensitive or unreadable) instead of dropping them silently.
- Ledger: 101 items closed; 82 stay partial with the exact gap (20 of them rejected by the audit, one left without an audit verdict). A further 18 planned items are left untouched: the audit rejected all their proofs and the product changes behind them (a Codex-home misdetection among them) were reverted, not shipped. Done 5914 -> 6015 of 11789. Guard test `tests/release/v5Batch27Closures.test.js`.

## 5.2.70 - 2026-12-17

### Batch 26: 60 more V5 requirements closed by independently audited behaviour tests; fixes found by them
- Stop loop breaker: the mission-progress input is computed once (`missionLoopProgress`) and passed on both the fresh and the watchdog-replay path, so alternating replayed Stop blocks trip the breaker. Mission progress now comes from the graph's last recorded event (`seq`/id) instead of the graph file's size and mtime, so a no-op TodoWrite that rewrites the file no longer counts as progress.
- Task watchdog: restored `describeSplitReason`/`describePause`, which an earlier cleanup removed while still in use; a task past its hard budget threw instead of producing its split/pause stop block.
- Mission: replay of an unreceipted mutation and a milestone update on a closed plan are refused; an owner STOP without an origin is still honoured; the closure report lists open intents; repeated Stop blocks are deduplicated. A repeated close-check reuses the stored plan fold byte for byte until a receipt arrives.
- `ukit mission normalize --file`: the reservation's controller generation binds only to an exact session match (session `abc` no longer adopts the reservation of `abc-def`).
- Sol advisor: findings the main agent does not address are reported as unmatched, and `--dismiss` requires `--note`.
- Changelog correction for 5.2.69: its "missing full stop" bullet was wrong; the core long-run rule actually gained the sentence that a textual handoff from another session/tool is a claim kept as an unverified hypothesis (`ukit mission handoff-context`).
- Ledger: 60 items closed; 91 stay partial with the exact gap (for example no dedupe of a re-delivered prompt). Done 5854 -> 5914 of 11789. Guard test `tests/release/v5Batch26Closures.test.js`.

## 5.2.69 - 2026-12-17

### Batch 25: 100 more V5 requirements closed by independently audited behaviour tests
- Sol advisor: the project-rules bundle now carries the project's own `AGENTS.md` beside `CLAUDE.md` and `PROJECT_IMPORTANT.md`. Each rule file gets its own 4500-byte budget, and `AGENTS.md` lines are deduplicated only against the `CLAUDE.md` excerpt actually sent, so rules cut from one file still reach Sol through the other.
- Handoff context: source paths are contained by real path and path segment (a symlink or `..` cannot escape the project), truncation is reported honestly, and the help text and core instructions mention it. Mission command, owner and status receipts are kept; `--session` is recorded on receipts and the release candidate records its owning session; restore carries approvals.
- Paths compare using the on-disk case; the `verify.run` invocation is redacted before it is journalled.
- Install journal: the `UKIT_TEST_FAULT_AT` test seam only fires inside a disposable consumer under the OS temp dir, so an exported variable can never interrupt a real install or update.
- Instructions: missing full stop in the core long-run rule.
- Ledger: 100 items closed (142 planned). 41 stay partial with the exact gap, including the 15 publish-obligation items: on Sol's advice, prose regex/LLM must not gate Stop until a structured agent-owned publish obligation exists. 1 is rejected by the audit. Done 5754 -> 5854 of 11789. Guard test `tests/release/v5Batch25Closures.test.js`.

## 5.2.68 - 2026-12-16

### Batch 24: 136 more V5 requirements closed by independently audited behaviour tests
- Mission control: taking the controller lease can now be fenced by a task/project/worktree claim (`ukit mission controller acquire --task/--project/--worktree`); a mismatched claim is refused before the lease is read or written. Paths compare case-insensitively and separator-insensitively on Windows.
- Mission jobs: a job records its launch command; `plan job end --owner/--command` records a success whose owner or command does not match the job as a failure (`ownerMismatch`/`commandMismatch`).
- `ukit mission verify --run` now journals every executed run (pass or fail) as a `verify.run` event with environment, invocation, expected (acceptance ids and text), observed (exit code, timeout, output hash) and status. A failed run is still never evidence.
- Ledger: 136 items closed (158 planned; 22 stay partial with the exact gap — e.g. no queued/cancelling dispatch state, no landing gate before dependent dispatch, no permission grant check on mutation intents, owner preference vs a clear recommendation, Stop continuation not fenced to the lease holder). Guard test `tests/release/v5Batch24Closures.test.js`.

## 5.2.67 - 2026-12-16

### Batch 23: rewritten proofs for the 60 audit-rejected items; owner-class items decided item by item
- UVE evidence integrity is now an HMAC keyed by a per-install key (`~/.ukit/uve-integrity.key`, mode 0600, created on first signing). A store-only writer can no longer re-forge a record; legacy unkeyed records are rejected and re-run, never re-signed. The values (hashed) of allow-listed environment variables are part of the evidence key. The threat model (`docs/release/uve-threat-model.md`) states the boundary. Because `uve.mjs` changed, earlier recorded shadow evidence no longer counts toward the gate until re-recorded (fails safe: the full suite runs).
- UVE runner: worker reuse requires an adapter manifest that declares `reuseSafe` with a reason; `history.json` carries a schema number and an unknown schema is read as cold.
- Release report: a native target is reported verified only with a passing evidence record; an empty, FAIL or missed record leaves it unverified with the reason.
- Mission: a recorded decision goes stale when its task is revised or cancelled (`decisionValidity`), and the closure report names what must be re-verified with recovery details. The dispatch hook records an assignment packet derived from mission state (live requirements, Playbook, unverified acceptance) when the dispatcher supplies none; declared write paths that escape the project (judged on real paths, so a symlinked root alias is not flagged) are warned; writers in different claimed worktrees no longer conflict; evidence carries its requirement id and evidence naming another requirement is rejected. A project file whose name starts with `..` (e.g. `..foo`) counts as inside the project for both the path warning and the dirty-edit check.
- Handback gate blocks needless permission questions (English and Vietnamese) while necessary questions still reach the owner; Sol advisor labels live observations and cached replays differently.
- Install/update: owner-edited managed files that were replaced are listed in full on their own line with their backup location; unedited replacements are summarised.
- Evidence: of the 60 items rejected in batches 21-22, 48 now close through rewritten tests accepted by an independent audit (11 after a fix round and re-audit); 12 stay partial with the precise remaining gap. The 1256 owner-class items were judged against their master sentence: 59 are n/a (33 crosswalk/reference headings, 13 build-run-only steps, 13 owner-publication-approval items superseded by PROJECT_IMPORTANT §4.4), each confirmed by a second independent reviewer; the other 1197 stay open with the artifact or product proof they need. Ledger: done 5570 -> 5618, n/a 10 -> 69 of 11789. Guard test `v5Batch23Closures`.

## 5.2.66 - 2026-12-16

### Batch 22: UVE (verification engine) behaviour tests mapped item by item; fixes found by them
- UVE preflight: the environment check now also reports unrendered project-name tokens in managed configuration (`.json`, `.yml`, `.toml` under `.claude`, skipping `.claude/worktrees`), a half-built index (missing `meta.json`, `imports.json` or `files.json` under `.cache/index`), and a nested copy of the source tree made with its absolute path (the remedy asks the owner to confirm before anything is removed). A one-segment root such as `/app` re-created under itself is an ordinary folder and is not reported.
- UVE rank benchmark: `scripts/bench/uve-rank-eval.mjs` no longer crashes printing the summary when no fix commit was evaluated (prints `n/a`).
- Evidence: trace tests for UVE evidence reuse, planning, worker scheduling, environment classes and reporting, plus V5-01/V5-04/V5-09 items. Every item was checked by an independent read-only audit (the lane 5 preflight fix was re-audited after the required change); the ledger closes only accepted items: 132 newly done (5438 -> 5570 of 11789), 24 rejected with reasons. A closure guard test checks that each closed item cites its own behaviour test.

## 5.2.65 - 2026-12-16

### Batch 21: behaviour tests mapped item by item to V5-01..V5-20; fixes found by them
- Verification plan (Rust): crates that depend on a library only through a target-specific table (`[target.'cfg(unix)'.dependencies]`, `[target."cfg(windows)".dev-dependencies]`) now count as dependents, so an interface change verifies them too.
- Mission delays (V5-19): `ukit mission delay start` accepts `provider`, `worktree`, `resource` and `verification` reasons, so these waits keep their own reason instead of falling into `other`.
- Sol advisor: the git HEAD is part of the advice cache key, so a new commit with a clean tree never replays the answer given for the previous commit.
- Index ranking: a dedicated regression test pins the 5.2.64 importer-boost anchor (a weak incidental match lends no `imports_match:` boost).
- Evidence: trace tests for STOP/cancel fences, controller authority, ownership, worker limits, steering, Sol advice re-runs, update customization, memory guidance and owner delivery. Every item was checked by an independent read-only audit; the ledger closes only accepted items: 107 newly done (5331 -> 5438 of 11789), 36 rejected with reasons. A closure guard test checks that each closed item cites its own behaviour test.

## 5.2.53 – 5.2.64

Archived in `docs/archive/CHANGELOG-5.2.53-5.2.64.md` (GitHub repository).

## 5.2.37 – 5.2.52

Archived in `docs/archive/CHANGELOG-5.2.37-5.2.52.md` (GitHub repository).

## 5.2.36
Archived in `docs/archive/CHANGELOG-5.2.36.md` (GitHub repository).

## 5.2.26 – 5.2.35
Archived in `docs/archive/CHANGELOG-5.2.26-5.2.35.md` (GitHub repository).

## 5.2.21 – 5.2.25
Archived in `docs/archive/CHANGELOG-5.2.21-5.2.25.md` (GitHub repository).

## 5.2.16 – 5.2.20
Archived in `docs/archive/CHANGELOG-5.2.16-5.2.20.md` (GitHub repository).

## 5.2.11 – 5.2.15

Archived in `docs/archive/CHANGELOG-5.2.11-5.2.15.md` (GitHub repository).

## 5.2.1 – 5.2.10

Archived in `docs/archive/CHANGELOG-5.2.1-5.2.10.md` (GitHub repository).

## 5.1.5 – 5.2.0

Archived in `docs/archive/CHANGELOG-5.1.5-5.2.0.md` (GitHub repository).

## 5.1.0 – 5.1.4

Archived in `docs/archive/CHANGELOG-5.1.0-5.1.4.md` (GitHub repository).

## 3.5.21 – 3.5.40

Archived in `docs/archive/CHANGELOG-3.5.21-3.5.40.md` (GitHub repository).

## 3.5.9 – 3.5.20

Archived in `docs/archive/CHANGELOG-3.5.9-3.5.20.md` (GitHub repository).

## 3.4.22 - 2026-10-07

**Windows: `.sh` hooks no longer deny every Edit/Write/Bash.**
- `.sh` hooks are now launched through Git for Windows bash: `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` →
  default Git install paths → absolute `PATH` entries. WSL's `bash.exe` and a cwd `bash.exe` are never used.
- On Windows a `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
  instead of denying every Edit/Write/Bash. POSIX behaviour is unchanged; timeouts, real blocks, missing gate
  files and `block-dangerous.sh` stay fail-closed.
- `ukit doctor` flags Windows hook launch failures.
- `*.sh` is pinned to LF (repo `.gitattributes` and a shipped `.claude/.gitattributes`) so a CRLF checkout cannot
  break hook scripts. Troubleshooting added to `docs/INSTALL.md`.

## 3.4.14 - 2026-10-04

**New `advisor-plan` skill, a create-session write-scope guard, and a deliberate-future queue contract.**
`advisor-plan` turns an advisor opinion, reference document, roadmap or replan request
into a plan and nothing else (planning-only; it never implements). It builds a requirement
LEDGER where every row is dispositioned (`feasible`/`adapted`/`deferred`/`blocker`),
backed by feasibility evidence read from the current source and `git log`/`diff`/`status`;
drafts 2-3 candidate plans and scores them before picking one; gives every task detailed
TDD test cases (happy, edge, error) instead of "tests pass"; and applies a queue
threshold — at most 10 active tasks, the rest become queued blueprints. Ledger coverage
means rows dispositioned, not implemented.

- **Create write-scope guard.** While a session's latest handoff intent is `create`
  (`/ukit:handoff-create`), `handoff-model-guard.sh` (`createScopeVerdict`) allows docs
  and test files only and blocks source/config/hook/agent/skill/command/`AGENTS.md`
  writes. Claude Code is enforced through the PreToolUse `Edit|Write` and `Bash` chains;
  omp is enforced for the tools its bridge maps (`apply_patch`/`ast_edit` → `Edit`);
  Codex has no pre-tool hooks, so the scope is advisory only (instruction-mediated) and
  is not enforced. Patch-body edits (`*** Update File:`, unified-diff headers) are parsed
  for their targets. Known gaps: the shell check is a regex, not a parser, so writes via
  `node -e`, `python -c`, `ruby -e`, `wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, git aliases, `eval`/`bash -c` indirection and similar slip through, and a `>` or
  the word `install` in an argument can block a harmless command; a missing transcript
  fails open silently and an inconclusive intent scan fails open with a systemMessage.
  Kill switch: `handoff.createScopeGuard`.
- **Automatic routing.** A deterministic EN/VN classifier (`classifyAdvisorRequest`, three
  identical copies) force-loads `advisor-plan` into the first active-skill slot for advisor /
  reference / replan hand-offs and explicit "plan this task" requests; implementation orders
  that merely mention a plan or advisor do not load it. Known gap: `unic-decision` is not
  consulted for this recognition (its `route.intent-kind.v1` has no advisor value); wiring it
  in is queued follow-up work.
- **Deliberate-future queue.** Queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`
  may carry `QueueIntent: deliberate-future`, `QueueOrder`, `QueueDrain` and
  `QueueSource` in their `HANDOFF.md` header. `/ukit:handoff-fullstack` reports them as
  `Backlog: <slug>` instead of folding them into the current cycle (an explicit slug
  drains one); blueprints without the header keep the legacy fold-in behaviour. No new
  INDEX status was added.
- **Route catalog.** `advisor-plan` (order 12.15) with a matching `advisor-plan-skill`
  manifest item. `classifyAdvisorRequest` stamps `advisorIntent` (`advisor` | `reference` |
  `replan`) on the route summary in English and Vietnamese (diacritics folded; "advisory
  lock", "legal advisor" and bug-fix-verb prompts stay null); mirrored in `taskRouting.js`,
  `route-task.mjs` and `skill-router.sh`.
- Docs: `docs/HOST_CAPABILITY_MATRIX.md` gains a per-host "Create write-scope guard
  (C94)" note; `STATUS.md`, `CODE_MAP.md` and `skill-audits/advisor-plan/` updated.
  Tests: `advisorPlanSkill`, `createScopeGuard`, `advisorReleaseDocs`, `advisorIntentRouting`,
  `advisorStatusDocs`, `routeCatalog`.

## 2.5.0 - 2026-09-18

C20 feature release (14 handoff tasks + 3-lane review): project-owner instructions via a
seeded root `PROJECT_IMPORTANT.md`, delivered once per context epoch on every supported
host.

- **`PROJECT_IMPORTANT.md` seed-once ownership**: `ukit install` creates the file only
  when missing (`mergeStrategy: skip`, exclusive `'wx'` create, `lstat`-based existence);
  it is never rewritten, merged, chmodded, tracked in `install.json.files`, or deleted —
  reinstalls preserve it byte-for-byte, and delete + reinstall re-seeds.
- **Once-per-epoch injection**: Claude Code `SessionStart` (including
  `source:'compact'` post-compact) and omp `session_start`/`session_compact` (steer only
  — exactly one copy per epoch) render the file into advisory context; Codex and OpenCode
  get a static read-the-file pointer in `AGENTS.md` (pointer, not runtime delivery).
- **Bounded deterministic render** (`src/core/projectImportant.js` + installed-runtime
  mirror): 6,000-Unicode-code-point limit with an explicit oversized warning, strict
  UTF-8 decode (malformed input is never injected), BOM excluded from count and body,
  `O_NOFOLLOW`/`O_NONBLOCK` open so symlinks/FIFOs/devices are never followed or hung on,
  and a byte-identical envelope (no volatile metadata) for identical input.
- **Fail-closed secret gate** (`src/core/sensitiveValueScanner.js`): the exact body to
  be injected is scanned for high-confidence secret shapes; blocks report labels only —
  never a value, excerpt, or hash.
- **Uninstall backup**: `ukit uninstall` backs the file up to a sibling
  `PROJECT_IMPORTANT.md.ukit-backup[.n]` at project root (`COPYFILE_EXCL`, bounded suffix
  walk, byte-identical reuse, dry-run plans only) and aborts before any managed deletion
  if the backup cannot be made.
- **Honest-status surface**: `ukit status`/`ukit doctor` report per-check remediation
  classes (`owner-action`/`install-repairable`/`advisory-host-limit`) and label local
  prompt-cache stats as `Local p-cache` — provider telemetry is reported `unknown`, never
  zero.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

Entries for 3.5.41 through 5.0.15 are archived in the repository at `docs/archive/CHANGELOG-3.5.41-5.0.15.md`. Entries for 3.5.1 through 3.5.8 are archived in the repository at `docs/archive/CHANGELOG-3.5.1-3.5.8.md`. Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
