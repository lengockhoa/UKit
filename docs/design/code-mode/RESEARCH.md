# Code Mode research (2027-01-02)

## Sources and what they settled

| Topic | Finding (verified 2027-01-02) | Consequence |
|---|---|---|
| Claude Code native Code Mode | Experimental, enabled through user-settings env only, and it refuses gateways / `ANTHROPIC_AUTH_TOKEN` setups | Unusable behind a gateway such as 9Router; UKit ships its own MCP-based mode that works on any provider |
| Claude Code hooks | PreToolUse hooks fire for MCP tools (`mcp__server__tool`); `MAX_MCP_OUTPUT_TOKENS` defaults to 25k | owner-stop gate covers the call; results are kept at 32 KiB, far below the cap |
| MCP spec eras | 2025-03-26, 2025-06-18, 2025-11-25 use `initialize` + `notifications/initialized`; 2026-07-28 is stateless (`server/discover`, no handshake) | `server.mjs` serves both; version negotiation echoes a supported client version |
| Codex | MCP servers come from `[mcp_servers.<name>]` in `.codex/config.toml`; project config is read only in trusted projects; `readOnlyHint` avoids approval prompts | marked TOML block, documented trust requirement |
| omp | Reads the project `.mcp.json`; tools named `mcp__<server>_<tool>` | one `.mcp.json` entry serves Claude Code and omp |
| 9Router | Passes the upstream `model` field through; no provider/account headers | model identity is `reported` or `alias-only`; never invented |

## Engine comparison

| Engine | Isolation | Deps / build | Verdict |
|---|---|---|---|
| **rquickjs 0.15 (QuickJS-ng), in `ukit-native`** | OS process: hard kill, memory limit, interrupt handler, stack limit | Rust crate, MIT; rides the existing 8-target prebuild pipeline; no npm dependency | **chosen** |
| quickjs-wasi | WASM sandbox | MIT, active; needs a WASM runtime in Node | comparison only; not adopted |
| `node:vm` | none (Node documents it is not a security boundary) | built in | rejected |
| isolated-vm | V8 isolate | native compile per platform, maintenance mode | rejected |

Spike numbers (rquickjs, local macOS arm64; **spike** = measured once on a scratch crate, repeated in `cargo test -p ukit-codemode` for behaviour only):
context init 0.15-0.3 ms; process wall about 2 ms for a tool-call program; idle RSS about 2 MB; a 64 MiB heap limit yields "out of memory";
the interrupt handler stops an infinite loop at the deadline; the stack limit works; the synchronous stdio bridge works. Binary grows by about 1 MiB.
The Eval intrinsic stays compiled in but the prelude deletes `eval` and stubs the `Function`/async/generator constructors; source text only, never bytecode.

## Spike vs pending

- Spike (measured): init, process wall, idle RSS, heap/stack/deadline enforcement, `quickjs-wasi` and `node:vm` rejection reasoning.
- Pending (CI / owner-authorized): 8-target prebuild refresh (checksums and sizes), cross-OS `cargo test`, soak 100/1k/10k/100k, live-provider A/B (billable, needs authorization), Windows orphan sweep evidence.

## Isolation approaches: in-process vs subprocess (requirement 244, 258)

| Approach | Boundary | If isolation fails | Evidence / tag |
|---|---|---|---|
| In-process native addon (napi, or a JS engine inside the hook/server Node process) | none beyond the engine; shares the host heap and file descriptors | a memory blow-up, engine bug or infinite loop takes the whole MCP server down and can corrupt or read host state | rejected; reasoning, no measurement |
| `node:vm` | none (Node documents it is not a security boundary) | a sandbox escape reaches `process`, the filesystem and network | rejected; upstream Node docs |
| Own OS process (`ukit-native` op `codemode`, chosen) | process boundary, heap limit, stack limit, interrupt handler, hard kill at deadline + grace | a QuickJS memory/engine bug is confined to a killed child; an escape would still run with the user's OS permissions (no OS-level sandbox such as seccomp/AppContainer is applied; see below) | `native/crates/ukit-codemode/src/lib.rs:437` (heap), `:438` (stack), `:447` (interrupt); tag verified (local spike and `cargo test`), not fuzzed |
| WASM runtime (quickjs-wasi) | WASM sandbox inside Node | runtime bug in the WASM host; slower start | comparison only; not measured in this repo |

Isolation-failure consequences: the child holds no network, shell or filesystem capability of its own (the JS prelude deletes `eval`/`Function`;
only `tools.*` frames reach the broker), so the realistic failure modes are resource exhaustion (contained by the limits and the kill),
a broker bug (nested read outside the project; mitigated by realpath confinement `template_project/.claude/ukit/codemode/broker.mjs:32`),
and a QuickJS memory-safety bug (would run as the user). No OS-level sandbox is claimed. Test status: sandbox escape cases are a pending Rust test file
(requirement 244 evidence beyond reasoning is unverified until it exists).

## Dependency maturity and licenses (requirements 253, 256)

| Crate (locked in `native/Cargo.lock`) | Version | License | Notes |
|---|---|---|---|
| `rquickjs`, `rquickjs-core`, `rquickjs-sys` | 0.15.0 (`native/Cargo.lock:155`) | MIT (crate `Cargo.toml` in the local cargo registry) | binding to quickjs-ng; sys crate vendors QuickJS (its `quickjs/LICENSE` is MIT, Fabrice Bellard) |
| `hashbrown` | 0.17.2 | MIT OR Apache-2.0 | core dependency of rquickjs-core |
| `relative-path` | 2.1.1 | MIT OR Apache-2.0 | core dependency |
| `cc` (build) | several locked versions in registry; lockfile entry at `native/Cargo.lock:21` | MIT OR Apache-2.0 | builds the C sources |
| `foldhash`, `allocator-api2`, `equivalent` | in lockfile | Zlib; MIT OR Apache-2.0; Apache-2.0 OR MIT | transitive of `hashbrown` |

All observed licenses are permissive and compatible with UKit's MIT workspace license (`native/Cargo.toml:8`). Tag: verified for the rows above by reading
each crate's `Cargo.toml` locally on 2027-01-02; no automated license scan (`cargo deny`) has run, so a full transitive list is **unverified**.
Maturity evidence is thin and stated as such: 0.x version, upstream activity and the post-RUSTSEC-2026-0709 state came from the 2027-01-02 web check in the plan
(upstream, not re-verified here); UKit pins the exact lockfile versions and ships a source-only program path (no bytecode). Risk accepted because the
engine runs out-of-process and can be disabled (`ukit codemode disable`) without touching ordinary tools.

## ejklock/claude-code-mode (owner-mandated reference)

Reviewed 2027-01-02 at commit `8d3c419c0c49b23a4ae0b920a16e76d83033eb86` (2026-12-22, plugin `0.16.3`), read only, never run. License: MIT, © 2026 Evaldo Klock (`LICENSE`);
it bundles `@earendil-works/pi-codemode` 1.10.0 (MIT, `package.json`). No code was copied into UKit; the one adopted idea below is re-written in UKit's own words.

**What it is.** A Claude Code *mod* (plugin with a hooks module, early-access mods API) that registers one tool, `codemode`, seen as `mcp__codemode__codemode`
(`hooks/register.ts:67`). The model sends a JavaScript body; each run spawns a short-lived Node child (`child/launch.mjs`) that hosts Pi's QuickJS-in-WASM
sandbox (`child/main.ts:172`, only `timeoutMs` is set; 120 s, `hooks/register.ts:19`). Every `tools.X(args)` in the script becomes a stdout line to the mod,
which asks the engine's own verdict (`$.tool.check`) and runs the call through `$.tool.call` only on `allow` (`hooks/bridge.ts:957-983`); the answer is POSTed
back over a per-run Unix socket guarded by a random 128-bit token compared in constant time (`child/main.ts:76-106`). Tools exposed: Claude's built-ins
(`Read`, `Bash`, `Write`, `Edit`, web, MCP resource tools) plus every connected MCP tool, with an `api()` discovery global (`child/main.ts:210`).
On Linux the child starts through a Rust launcher that applies Landlock + seccomp (`launcher/src/policy.rs`); on macOS it runs unconfined; Windows is not addressed
(README "How it works"). Output over 20,480 chars is cut head+tail and the whole output saved to a temp file (`shared/budget.ts:2`, `hooks/launcher.ts:57`).
A failed run lists each nested call as `#id tool args — state` with `unknown` = "may have taken effect" and `done (read-only)` = safe to redo (`hooks/bridge.ts:343-351`).
An `ask` verdict is refused by default with a hint that the call did not run and may be made directly (`hooks/bridge.ts:136-142`), or, opt-in `askDialog`,
opens the engine's dialog with the escaped full input (README "Asking about a call"). Install: `curl … install.sh | sh` → `claude plugin install`, `npm ci --omit=dev`,
launcher download verified by `.sha256` + `gh attestation verify`, optional merge of allow rules into `settings.json` (`install.sh:54-81`, README "Install").
MCP exposure modes (`codemode`/`deferred`/`direct`/`hidden`) per server or tool (`hooks/exposure.ts`). Nudges: a system-prompt line and a note appended to
Bash's description (`hooks/describe.ts:5-10`); measured adoption 5/5 vs 0/5 without (README "Use"). Status: pilot, ADR 0001 still *Proposed*.

| Dimension | ejklock/claude-code-mode | UKit Code Mode |
|---|---|---|
| Isolation | Node child + QuickJS-WASM; Linux Landlock/seccomp launcher; macOS unconfined; no Windows | `ukit-native` OS process (rquickjs), heap/stack/interrupt limits, hard kill; no OS sandbox on any OS (see above) |
| Authorization per nested op | delegated to Claude Code's engine verdict per call (`$.tool.check` → `$.tool.call`), hooks see each call; the bridge decides nothing | UKit broker per op: schema → STOP → realpath confinement → protect-files → sensitive guard → Claude settings deny/ask/defaultMode (managed included) |
| Scope of what a script can do | Bash, Write, Edit, web and every MCP tool — as wide as the session's allow rules | fixed read-only set (`read/list/glob/grep/stat`); `writeFile` only when `codeMode.writes`, control plane never writable |
| `ask` rules | refused with "did not run, call it directly" hint; opt-in dialog | refused (fail-closed) with guidance to use the ordinary tool |
| STOP | no owner-STOP concept; script timeout / host turn abort only | owner STOP re-checked before every nested dispatch (`stop-scope.mjs`), status `stopped` |
| Fallback | a failed run returns the nested-call ledger; the model decides | typed `status: fallback` + `guidance` + `completedOps`, one repair, circuit breaker |
| Resource limits | 120 s timeout, 20,480-char output cut (full output saved to file); no memory or call-count cap set by the bridge | 64 MiB heap, 1 MiB stack, 60 s, 200 calls, batch 16, 32 KiB result, 8 MiB intermediate, 4 concurrent |
| Multi-engine | Claude Code only (mods API, early access, 2.1.291+) | one MCP server for Claude Code, Codex and omp |
| Install footprint | plugin + `node_modules` (pi-codemode) + Node ≥ 22.19 + Linux launcher binary + nudge shim download; edits `permissions.allow` on opt-in | no npm deps; binary rides the existing `ukit-native` prebuilds; registered only by `ukit codemode enable` |
| License | MIT | MIT |

**Adopted (small, tested):**
- Guidance that a batch should survive one bad item. Upstream tells the model to batch with `Promise.allSettled` and to catch a rejected call (`hooks/describe.ts:6,47`).
  UKit's `api` document advertised only `Promise.all(tools.parallel(...))`, where one missing or denied file rejects the batch and, uncaught, ends the run as denied or fallback.
  `apiDoc` (`template_project/.claude/ukit/codemode/server.mjs`) now says so, names `error.category`, and adds "search first, read only what matters, return paths and counts"
  (upstream `hooks/describe.ts:54`). Only the on-demand `api` text changed; the always-on `run` schema (BENCHMARK.md 1322 B) is untouched.
  Tests: `tests/codemode/server-tools-list.test.js` (api text), `tests/codemode/e2e-programs.test.js` (real engine: `allSettled` over a batch with a missing and a `../` denied path returns
  the two good reads with `status: ok`, `denials: 1`). Verified once locally with a direct node probe against a locally built ukit-native binary; the test files run in CI only.

**Rejected, with reason:**
- Routing nested calls through the host's own tool call (Bash/Write/Edit/MCP inside scripts): needs Claude Code's mods API, so it cannot serve Codex or omp (PROJECT_IMPORTANT §3),
  and it widens a script to whatever the session allows; UKit keeps a fixed read-only surface with its own broker.
- Opt-in `ask` dialog: no portable prompt API across the three hosts from an MCP server; UKit keeps ask → deny (fail-closed).
- Editing `permissions.allow` at install and appending notes to Bash's description / the system prompt: changes owner-controlled settings and adds always-on tokens; UKit registers only on `ukit codemode enable` and keeps guidance in on-demand skill references.
- Pi/WASM runtime in a Node child: adds an npm dependency and ~98 ms start (upstream README "Benchmarks"); UKit's native process starts in ~2 ms (spike above).
- Head+tail output cut with a saved full-output file: UKit returns a bounded JSON value and `output-too-large` asks the program to reduce; saving full output to disk would reintroduce raw data outside the context budget without owner intent.

**Recommended follow-ups (not implemented; larger or touching authorization):**
1. Split `DENY_GUIDANCE` (`broker.mjs:14`) into a *deny* text ("do not retry via another tool") and a *would-prompt* text for `ask` rules, `write-would-prompt` and `permission-mode-plan`
   ("it did not run; the ordinary tool will prompt the owner"), as upstream does (`hooks/bridge.ts:136-142`). Today one sentence says both, which is contradictory; the change is text-only but sits in the authorization path, so it needs its own review.
2. Mark read-only completed ops as safe to redo in the failure `guidance` (upstream `done (read-only)`, `hooks/bridge.ts:348`); UKit already has op classes, so this is a `buildGuidance` wording change plus tests.
3. An OS-level confinement layer (Landlock/seccomp on Linux, as upstream's `launcher/`) for the `ukit-native codemode` child would close the "escape runs as the user" gap stated above; it is a native-crate project with per-OS CI and is out of scope for this capability.
