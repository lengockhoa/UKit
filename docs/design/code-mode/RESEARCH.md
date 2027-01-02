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
