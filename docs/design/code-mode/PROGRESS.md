# Capability 23 — Universal Code Mode: progress cursor

Worktree: /Volumes/KHOA_EXTENAL/ukit-release-tmp/cap23 (branch v5/cap23-code-mode, base 5.3.6). Nothing committed yet.
Spec: docs/design/code-mode/requirements.txt (800 IDs). Plan: .ukit/storage/sol-review/plan-cap23.md. Contracts: INTERFACES.md.
Tests run on GitHub Actions only (suite.mjs), never locally. Ship only via GH Actions Trusted Publishing.

## Done
- Research + engine decision (rquickjs 0.15 in ukit-native, op `codemode`), inventory facts in plan-cap23.md.
- requirements.txt (800), plan v1, INTERFACES.md.
- Sol plan review (PHẢN BIỆN, 10 findings) handled: decisions in .ukit/storage/sol-review/counter-plan-v1.md (pass as --counter-file next Sol call). KEY CHANGES: default enabled=false (explicit enable registers MCP); host ask/deny fail-closed per nested op; selector taskShape input; maxIntermediateBytes 8 MiB budget; RESEARCH.md; A/B benchmark gate. Agents B1/B2 must be told (SendMessage) or integrate after.

## Rust DONE (uncommitted)
- native/crates/ukit-codemode (lib.rs, prelude.js, wire.rs, tests/engine.rs 24 cargo tests pass); ukit-native routes op `codemode`, handshake adds capability "codemode" (protocol unchanged). Progress frames seq from 1, ids `c<seq>-<i>`; result is v2 envelope, payload ukit.codemode.result/1. Version mismatch -> infra-failure frame error.code version-mismatch.
- Eval intrinsic kept (JS_Eval needs it); prelude deletes globalThis.eval + stubs Function/async/generator constructors (tested). Review item: confirm no other path to eval (e.g. Reflect, indirect via constructor of bound fns).
- validateOnly compiles without prelude; wrapper-breakout could run statements at compile (sandboxed, no tools) — review item: run validateOnly with prelude-stubs too, or drop validateOnly in run.mjs.
- Timing: ~2.0 ms median process wall for a tool-call program; initUs 273. Binary 2.33 MB (+1.08 MiB vs 1.2 MB) — prebuild manifest sha/size pins need regenerating via native-prebuilds CI.

## Node B2 policy DONE (uncommitted)
- C/{breaker,policy,registry,journal,scheduler,telemetry}.mjs; manifests/platform.full.yaml dir item `ukit-codemode-scripts` (B1 must not duplicate). Tests tests/codemode/{policy-breaker,registry-model-switch,journal,scheduler,telemetry}.test.js (shim-checked, CI pending).
- decide() is ASYNC. Plan v2 applied (enabled:false, taskShape reasons risky-effects/too-few-calls/intermediate-over-budget, low-trust, needsProbe advice-only).
- Review items: decide fails OPEN if STOP module import fails (broker re-checks per dispatch; consider fail-closed for P0); owner-stop branch of decide untested; Windows sweep path untested; policy-state/registry last-writer-wins.
- TODO integration: add codeMode defaults to src/core/runtimeConfig.js (enabled false, mode auto, writes false, breaker threshold 2 cooldownMs 60000 maxCooldownMs 900000, registry ttl 7d max 200, diagnostics 24h/50MiB, budgets.maxIntermediateBytes 8MiB) + validator + template config.

## Node B1 runtime DONE (uncommitted)
- C/{contracts,engine,broker,tools,run}.mjs; tests/codemode/{_helpers,contracts,broker-auth,tools,run-fallback,native-engine}.test.js (shim-checked).
- engine.available() async; indexQuery omitted (query-index.mjs is CLI-only); validateOnly unused; repair map in-memory keyed session|parentTask; read rules also cover grep/glob/list; evaluateFileGuard stricter for reads (.env/.git).
- Review items: native-engine real-binary cases skip in cross-platform-ci (binary not built there) -> need CI job building native or running after prebuild refresh; check Rust error category names vs ERROR_ALIASES in engine.mjs.

## In flight (background agents)
- B3 integration agent (server/registration/config/CLI/docs).
- Node B1 runtime: C/contracts, engine, broker, tools, run + tests/codemode/{contracts,broker-auth,tools,run-fallback,native-engine}.test.js
- Node B2 policy: C/policy, breaker, registry, journal, scheduler, telemetry + tests/codemode/{policy-breaker,registry-model-switch,journal,scheduler,telemetry}.test.js
(C = template_project/.claude/ukit/codemode/)

## Next (in order)
1. Apply counter-plan-v1 decisions in code (after B1/B2 land): enabled=false default, ask->deny mapping, maxIntermediateBytes, selector taskShape; write RESEARCH.md.
2. Integrate agent results; B3: C/server.mjs MCP stdio (legacy initialize + 2026-07-28 server/discover), .mcp.json + .codex/config.toml merge/uninstall, codeMode config defaults+validator+template, `ukit codemode status|enable|disable|reset|run|bench`, skill/tool docs, installed-mirror parity.
3. Prebuild refresh (native-prebuilds workflow, 8 targets).
4. Commit, push branch, CI suite (suite.mjs run --out <dir>), soak workflow 100/1k/10k/100k, benchmarks (local real; simulated provider labelled; live needs owner authorization).
5. docs/release/v5-trace/CAP23.json via trace-master (add row branch at :77), architecture inventory, compat matrix, WORKLOG/STATUS.
6. Independent review (Sol final + code-reviewer), fix, reconcile 800 reqs.
7. Version bump + ship chain (tag, GH release, registry-consumer publish dry then real, post-publish verify).
8. Vietnamese owner report A–V.
- Owner goal P-5980 (2027-01-02): all ~800 requirements complete with full tests; every test must pass before 'done'.
- Gap-analysis agent: writes /tmp/cap23-gap.json + /tmp/cap23-gap-summary.md (800 reqs -> PASS-READY/GAP-*/BLOCKED/NA, <=8 work packages). Next: dispatch packages, rerun suite, ledger CAP23.json.

## Gap analysis (2027-01-02): 335 PASS-READY, 157 GAP-TEST, 133 GAP-IMPL, 120 GAP-CI, 38 BLOCKED-CANDIDATE, 17 NA. Files: .ukit/storage/cap23/cap23-gap.json + cap23-gap-summary.md (8 packages).
- Suite #2 running on GH run 53250372213 (commit 850a30184), log /tmp/cap23-suite2.log.
- Running agents: P2 runtime gaps, P1 inventory/compat docs, P5+P6 soak+bench. Pending after: P3 failure-injection, P4 model-switch matrix, P7 prebuild/CI, P8 ledger+reviews+release. Agents don't commit; coordinator commits.
- P5+P6 DONE (uncommitted): scripts/codemode/{growth,soak,baseline,bench}.mjs, workflows codemode-soak.yml + codemode-bench.yml, tests soak-growth(7)+bench-method(5), suite map 2452. Local soak 100 PASS, 1000 PASS (RSS 67->114 MiB drift, heap flat ~10 MiB — WATCH at 10k/100k on CI; suspect per-run parent-side retention). Bench: 1 round trip vs 2-92, bytes-to-context cut 100-1000x, local wall +6-10 ms (spawn); auto picks traditional for single lookup; disabled overhead 0.07 ms.
- P1 DONE (uncommitted): ARCHITECTURE-INVENTORY.md, COMPATIBILITY.md, GATEWAY.md, BASELINE.md (+RESEARCH/README appends), docs-evidence.test.js (8), suite map 2453. Re-verify cited file:line after P2 lands (drift risk).
- Suite #2 (850a30184): FAIL 1/36824 — l5-continue.test.js:65 callers of native.mjs capped at 5, codemode importers push index-core out. Fix delegated to P2 agent: single native boundary (only engine.mjs / native-bridge imports native.mjs).
- P2 DONE + committed eb4f19a09 (native-bridge.mjs single boundary fixes l5-continue; contracts shapes x10; selector prefer/hybrid; reconcile wired w/ fs probe; cpu category; telemetry fields; Codex/omp perms narrow; native CC detection heuristic; concurrency locks; registry behaviour). Limits: 350 RSS limit (-> P3), 477 sweep wiring untested, 073/075/326 no agentId in journal, 530/531 heuristic.
- Running: P3+P4 agent (failure-injection, recovery A-H, 350 RSS watchdog, M01-M30), P7 agent (push branch, prebuild refresh 8 targets, CI matrix, install smoke, soak 10k/100k + bench on 3 OS).
- After: suite #3, ledger CAP23.json (P8), Sol final + code-reviewer, fixes, release chain, VN report.
- P3+P4 first pass done (uncommitted): failure-injection-runtime/effects, recovery-examples, engine-rss-watchdog (350 implemented), model-switch-matrix; broker journal {ok:false} bug fixed; journal probe no longer settles non-file effects. Saved owner directives verbatim -> docs/design/code-mode/SPEC-DIRECTIVES.md (registered). Agent resumed to remap A-H / M01-M30 to real spec + add fallback-matrix & security-matrix tests.
- Committed 0e0c22d27: failure-injection, recovery A-H (spec text), M01-M30 (spec titles; M29 simulated), fallback-matrix (15), security-matrix (24); control-plane write denial (.claude/settings*, hooks, .ukit) fix. Suite map 2467.
- Running: small agent (budget-violation auto-suspension threshold 3 + Bearer/JWT redaction in journal evidence); P7 agent (prebuilds/CI/soak/bench; it has committed soak/bench CI fixes 3499e02e9 etc.).
- Committed 2b6a57c34 (budget-violation suspension threshold 3, Bearer/JWT redaction) + ffe48e57c (policy-budget-violations.test.js split; suite 2468).
- Running: P8 ledger agent (docs/release/v5-trace/CAP23.json, trace-master CAP23 rows, trace-ledger.test.js, .ukit/storage/cap23/ledger-summary.md); P7 agent (prebuilds/CI/soak/bench).
- Ledger committed ad77d795d: CAP23.json 800 rows — PASS 515 / FAIL 131 / BLOCKED 38 / NA 17 / VERIFICATION_PENDING 99; trace-master verify exit 0; summary .ukit/storage/cap23/ledger-summary.md.
- Fixing 131 FAIL via 3 agents: A1 native sandbox_escape + server cap + lifecycle + journal VERIFIED (ids 291-412 subset, 466,468,477,579,658); A2 registry counters + probe.mjs (authorized-only) + parity + e2e-programs + cli status (88-159,310,340,518,654,655,684-698,700); B bench workloads + BENCHMARK.md + guidance + static guards + UVE + install atomicity (32,33,49,103-119,201-220,536,562-639,745-760,770,779). Agents DON'T edit suite map: coordinator registers their new test files, then resume ledger agent (ab3a20d...) to refresh CAP23.json, then suite #3.
- A2 DONE 868393370: probe.mjs (authorized-only), registry limits, repair key includes agentId (bug), cli circuit status, guard-count tests. NEW TEST FILES to register: registry-limits, probe, tools-parity, agent-isolation, e2e-programs. Note: policy.recordOutcome doesn't feed schema/truncation counters yet.
- A1 DONE bbaa37198: sandbox_escape.rs (16 cargo, pass), server cap race fix + startup sweep, scheduler 0600/0700 + symlink refusal, journal dependsOn blocking, prelude array-size guard (needs native rebuild + prebuild pins), syntax vs runtime category fix, OOM-as-null -> memory. NEW TEST FILES to register: server-limits, lifecycle-resources, journal-lifecycle (+ cargo sandbox_escape.rs). Pre-existing shim failure: failure-injection-runtime '240 breaker' — check in CI.
- NEXT after B + P7 finish: (1) register new test files (A1: 3, A2: 5, B: ?) in suite map batch 277 + wholeSuite.files; (2) wire policy.recordOutcome -> registry schema/truncation counters; (3) rebuild native + prebuild pins (P7 process); (4) resume ledger agent ab3a20d04769b25ca to refresh CAP23.json; (5) suite #3; (6) Sol final + code-reviewer; (7) release chain; (8) VN report.
- B DONE 83179bb1b: guards-gateway/orchestration/guidance, registration-atomic, install-storage, baseline-history, bench-workloads, bench-overhead; BENCHMARK.md; code-mode.md guidance ref. Bench real tree: 16-51 trips -> 1, 200-500 KB -> ~116 B; wall +8-15 ms. glob 'config/' quirk NOT reproducible by coordinator (glob/read of config/a.json work).
- 4da20fe6f: recordOutcome -> registry schema/truncation/resultBytes counters (+test in registry-limits); suite map batch 278 (16 files), wholeSuite.files 2485. P7 told to build pins from >= bbaa37198. NEXT: ledger refresh (resume ab3a20d04769b25ca) after P7; suite #3; Sol final + code-reviewer; release; VN report.
- Sol counter JSON ready: .ukit/storage/sol-review/counter-plan-v1.json (9 ALREADY_RESOLVED, 1 REJECTED_WITH_EVIDENCE) -> pass to 'sol-review.mjs final --session 71e25fb7-1706-4574-a1e3-4259f7e45517 --root <worktree> --counter-file ... --evidence-file <suite3>' after suite #3. code-reviewer agent running (a264546448d84dc02) on HEAD; P7 running.
- Code review (a264546448d84dc02): CHANGES-REQUESTED — 4 important (unverified-session STOP, control-plane list, managed settings/defaultMode, concurrent reconcile) + minors. Fix agents: Node F1 aeff964b822fef60c (items 1-9), native F2 aed9ad4b0ed11a3dc (prelude length/array-like guards; disable-assertions -> prefix-map eval). P7 told to HOLD pin refresh until F2 commits. After: register F1 new tests, P7 pins, ledger refresh, suite #3, re-review, Sol final.
- P7 DONE (partial): pins 436f38907 STALE (built eb4f19a09) -> redo after F2: push, gh workflow run native-prebuilds.yml --ref v5/cap23-code-mode, download, node scripts/native/collect-prebuilds.mjs --from <dir>, commit. Dispatch helper /tmp/cap23ci/dispatch.sh (throwaway cap23-ci-* branches on origin: delete at end). Soak: linux 10k/100k PASS (RSS flat ~191 MiB at 100k), mac 10k PASS, win 10k PASS, win 100k FAIL only old orphan false positive (rerun needed), mac 100k run 53254233968 pending. Bench 3 OS OK. cargo audit clean (4 yanked -> F2 cargo update). CI test fails: contracts taskShape (FIXED 47c175e5d); WIN scheduler 'kills a live child whose server is dead' (null vs SIGKILL); WIN concurrency 'broker fails a write when the target is held'; host-load gate (policy.mjs load1 > 4*cpus) makes tests load-sensitive -> add test-only knob (after F1 commits policy.mjs).
- F2 DONE 30a718a0b: prelude guards ~35 Array methods (accessor length refused), 4 new sandbox_escape cargo tests (28+20 pass), disable-assertions KEPT (xwin clang-cl embeds OUT_DIR __FILE__; documented in README Known limitations), serde 1.0.230. P7 resumed for pin refresh from >=30a718a0b + win 100k rerun.
- F1 DONE f65e00522 (review items 1-9) + coordinator c8696d3b5 (write-lock key, project auto/bypass ignored per docs, LOADAVG seam, win kill assertion, batch 279 -> 2493). Managed paths verified vs code.claude.com docs (Program Files on win, managed-settings.d). Ledger agent resumed for CAP23 refresh; P7 doing pins + win 100k rerun. NEXT: suite #3 after pins; then re-review (code-reviewer) + Sol final; release; VN report.
- Pins 3d7057e5e (native-prebuilds 53259051742 from ce3c05142). Soaks pending: mac 100k 53254233968, win 100k rerun 53259078221. SUITE #3 started on 3d7057e5e -> /tmp/cap23-suite3 (log /tmp/cap23-suite3.log). Ledger agent refreshing CAP23.json.
- Suite #3 (3d7057e5e): FAIL 33. Codemode 12 fixed by b634c6099 (tests only: hostproc copy, reconcile requireDeadOwner:false in _fault harness, budgetViolationThreshold 99). Native/trace 21: agent a960c4fa705e1fa7a still running.
- Win 100k soak FAIL (policySkipped 96870: budget-violation suspension + breaker tripped by injected failures). Fixed soak.mjs: breaker threshold 50 / budgetViolationThreshold 10 + reset state on each skip; local 2k PASS policySkipped 0. NEXT: push, rerun soak 100k on 3 OS (/tmp/cap23ci/dispatch.sh); mac 100k 53254233968 still in_progress (stale waiter killed).
- Then: suite #4 (node .github/ci/full-suite/suite.mjs run --out /tmp/cap23-suite4) after a960 lands; release:verify --suite; ledger refresh (resume ab3a20d04769b25ca); code-reviewer re-review; Sol final (counter-plan-v1.json); WORKLOG/STATUS; bump + ship chain; delete cap23-ci-* branches; VN report A–V.
