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
