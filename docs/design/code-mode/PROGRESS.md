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
