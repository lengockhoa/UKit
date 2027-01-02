# Code Mode: compatibility matrix (requirements 540, 560, 796)

Every claim has a status tag and evidence. Tags (strict):

- **verified**: observed in this repo by a deterministic test or by reading the cited source for a static fact (for example a file name or a constant). It says nothing about a live host.
- **simulated**: exercised only against a test double (fake engine, fake host env, stub MCP client). Not live compatibility.
- **upstream**: taken from the vendor's public documentation or a 2027-01-02 web check (`RESEARCH.md`); UKit never ran it against the live product.
- **unverified**: stated for design reasons; no evidence yet. Reported as unverified, never as a pass.

No row is **verified live**: the owner has not authorized live host or billable runs, so live Claude Code / Codex / omp / 9Router behaviour is
unverified throughout (those requirements stay BLOCKED; see `PROGRESS.md`).

## Host matrix

| # | Claim | Claude Code | Codex | omp | Tag | Evidence |
|---|---|---|---|---|---|---|
| H1 | Registration file written by UKit | `.mcp.json` `mcpServers.ukit-codemode` | `.codex/config.toml` marked `[mcp_servers.ukit-codemode]` | same `.mcp.json` | verified (merge logic) | `src/core/codeModeRegistration.js:9`, `tests/codemode/registration.test.js:55` |
| H2 | Host reads that file and starts the server | yes | only in a trusted project | yes | upstream | `RESEARCH.md` sources table |
| H3 | Tool name the model sees | `mcp__ukit-codemode__run` | `run` | `mcp__ukit-codemode_run` | upstream | `README.md` host table; omp naming not observed live |
| H4 | Session id source | `CLAUDE_SESSION_ID` / `CLAUDE_CODE_SESSION_ID` | `CODEX_SESSION_ID` | `OMP_SESSION_ID` | verified (code reads these names) / unverified (hosts export them) | `template_project/.claude/ukit/codemode/server.mjs:18` |
| H5 | Model identity source | `ANTHROPIC_MODEL`/`CLAUDE_MODEL` | `CODEX_MODEL`/`OPENAI_MODEL` | `OMP_MODEL` | verified (names) / unverified (exported) | `template_project/.claude/ukit/codemode/server.mjs:19` |
| H6 | PreToolUse hook fires for MCP tools | yes | no hooks | no hooks | upstream (Claude); verified (Codex has no hooks by project rule) | `template_project/.claude/settings.json:64`, `template_project/.claude/hooks/owner-stop-gate.mjs:4` |
| H7 | STOP honoured for nested ops | broker check + gate | broker check | broker check | simulated | `tests/codemode/broker-auth.test.js`, `template_project/.claude/ukit/codemode/broker.mjs:131` |
| H8 | Cancel via `notifications/cancelled` | yes | yes | yes | simulated (stub client) | `tests/codemode/server-protocol.test.js` |
| H9 | MCP legacy + stateless eras both served | yes | yes | yes | simulated (protocol tests), host support upstream | `tests/codemode/server-protocol.test.js:24`, `template_project/.claude/ukit/codemode/server.mjs:3` |
| H10 | Native Claude Code Code Mode usable behind a gateway | no (refuses gateways / `ANTHROPIC_AUTH_TOKEN`) | n/a | n/a | upstream | `RESEARCH.md` |
| H11 | Host `ask` permission rules apply to nested reads | no: only the MCP tool call is gated; UKit guards and settings deny rules are re-applied by the broker | n/a | n/a | verified (design limit) | `template_project/.claude/hooks/protect-files.mjs:18`, `template_project/.claude/ukit/codemode/broker.mjs:98` |
| H12 | Codex/omp read their permission files | not implemented (only Claude settings deny rules) | not implemented | not implemented | verified gap, see `PROGRESS.md` gaps | `template_project/.claude/ukit/codemode/broker.mjs:98` |

Claims the README host table makes that are upstream or unverified, not verified live: omp tool name (H3), Codex trusted-project requirement (H2),
the env variable names hosts export (H4, H5). Requirement 796 ("no unsupported compatibility claim remains") is met by tagging, not by live proof.

## Gateway matrix

See `GATEWAY.md`. Summary: UKit has no code that talks to 9Router; a gateway is visible to it only through `ANTHROPIC_BASE_URL` in the host env/settings (`src/core/gatewayResilienceEnv.js:34`). Model identity through a gateway is `reported` or `alias-only`, never proven.

## OS / platform matrix

| Platform key | Prebuild target | Built by | Code Mode engine tested live | Tag |
|---|---|---|---|---|
| darwin-arm64 | aarch64-apple-darwin | `.github/workflows/native-prebuilds.yml:37` (macos-15 runner) | local macOS arm64 spike and `cargo test -p ukit-codemode` | verified (spike, local); CI pending for the refreshed prebuild |
| darwin-x64 | x86_64-apple-darwin | cross-built on the arm64 runner (`native-prebuilds.yml:21`) | no | unverified (handshake not run on cross targets, `native-prebuilds.yml:60`) |
| linux-x64-gnu, linux-arm64-gnu, linux-x64-musl, linux-arm64-musl | `x86_64/aarch64-unknown-linux-{gnu,musl}` | ubuntu-22.04 (zigbuild), `native-prebuilds.yml:38` | cargo CI on ubuntu-latest, x64 gnu host only (`.github/workflows/native-rust-ci.yml:25`) | simulated at best; arm64 and musl unverified |
| win32-x64, win32-arm64 | `*-pc-windows-msvc` | windows-latest, `native-prebuilds.yml:40` | cargo CI on windows-latest (`native-rust-ci.yml:25`) | unverified for Code Mode (orphan sweep on Windows is pending evidence) |

A platform without a matching, checksum-valid prebuild reports Code Mode `unavailable` and ordinary tools work unchanged
(`template_project/.claude/ukit/index/lib/native.mjs:115`). Cross-platform claims stay unverified until the CI suite and the prebuild refresh report.
