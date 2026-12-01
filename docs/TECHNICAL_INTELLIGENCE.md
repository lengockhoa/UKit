# Technical Intelligence (`ukit intel`)

Lean Intelligence ("lean") gives agents bounded, read-only reconnaissance of built or compiled targets when source, tests and docs cannot answer a question. It is pure Node plus optional trusted system tools: zero install, no download, no network, no execution of the target.

Inspired by [aicodeking/leanrea](https://github.com/aicodeking/leanrea) @ `09ba4aa0217f82cd880f855a60b877f59f39b22b` (MIT, © 2026 AICodeKing). The adapted target table ships as `.claude/skills/technical-intelligence/references/lean-router.md` with the upstream license (`LEANREA-LICENSE.txt`).

## Levels

| Level | What | Who decides |
|---|---|---|
| L0 | Repo source, tests, logs, git history, official docs, verified knowledge (`ukit memory recall`) | always first |
| L1 | `ukit intel decide` then one `ukit intel recon` (or `compare`), then at most 1-2 capped read-only slices of derived copies | agent, automatically when the value gate says so |
| L2 (advanced) | Runtime/dynamic analysis: attach, debugger, frida, network capture, running the target | explicit owner authorization only; never by default |

Turn budget: 2-4 tool calls; stop when every asked item has evidence. Evidence labels: observation, inference, hypothesis, verified. Findings that change behaviour become regression tests; verified claims are promoted with `ukit intel promote`.

## What recon detects

Detection uses magic bytes and `stat`, never the file name alone.

| Target | Result |
|---|---|
| directory build | `package.json` summary, bounded JS inventory (dot-dirs such as `.webpack`/`.vite` included, `node_modules`/`.git` skipped), `sourceMappingURL`, Electron IPC/preload/webPreferences surface, channel literals |
| `.asar` | pure-Node header parse, in-memory reads (no extraction), `.asar.unpacked` honoured, path-escaping entries rejected, same JS sweeps |
| Go binary | build info (toolchain, module path, deps, build settings) parsed in Node |
| Mach-O / ELF / PE | architecture, linked libs, exports, imports (trusted tools when present, else printable strings), Rust hints as inference |
| wasm | version, sections, imports/exports |
| SQLite | schema via read-only immutable `sqlite3` when present, else header fields |
| zip / apk / jar | capped central directory, Android/Flutter/React Native inferences |
| Hermes | bytecode version; decompilation reported as unknown (no decompiler bundled) |
| plain/minified JS | size, source map reference, `--find` literal slices |

## CLI

```
ukit intel status [--json]
ukit intel decide <target> --gap "<gap>" [--gap-kind acceptance|architecture|plan|curiosity] [--question Q] [--json]
ukit intel recon <target> [--find <literal>]... [--question Q] [--gap G] [--force-static] [--json]
ukit intel compare <a> <b> [--json]
ukit intel evidence <id> [--section s] [--claim c]
ukit intel brief <id>
ukit intel promote <id> --claim <c>
ukit intel runs
ukit intel cache [status|clear]
ukit intel allow <root>      # owner, in a terminal
ukit intel enable | disable
```

`decide` answers `none`, `use-knowledge`, `source-first`, `use-cache`, `skip:low-value` or `recon`. Config (`.ukit/storage/config.json` -> `techIntel`): `enabled`, `autoRoute` (default true), `timeoutMs` (20000), `maxOutputBytes` (6144), `cache {maxEntries, maxBytes, ttlDays}`. Skill auto-routing is dropped only when `autoRoute` is `false`.

## Security model

- Static and read-only; the target is never executed, and results are never written back to it.
- Authorization: targets must sit under allowed roots (the project by default); outside roots need the owner's `ukit intel allow`. Symlink escapes and sensitive files (`.env`, keys) are denied.
- Admission bounds files, depth and bytes; owner STOP cancels runs; a lock prevents concurrent runs.
- Trusted tools are resolved only to absolute files in fixed system directories (never `PATH`, cwd, project or `node_modules`), spawned with an argv array, no shell, a deadline, an output cap and a minimal scrubbed environment. A missing tool is an `unknowns` entry, never a failure and never a download.
- Everything derived from the target is untrusted: projections carry an untrusted banner, are redacted for secrets and capped at 6 KB.
- Cache and knowledge are keyed by the target digest; a changed target invalidates them (TOCTOU re-digest after the run).

## Platform matrix

| Capability | macOS | Linux | Windows |
|---|---|---|---|
| asar / dir / JS / wasm / zip / Go buildinfo / header parse (pure Node) | yes | yes | yes |
| linked libs, exports, imports | `otool -L`, `nm -gU`, `nm -u` | `readelf -dW`, `nm -D --defined-only` | `objdump -x` if present, else strings |
| SQLite schema | `sqlite3` if present | `sqlite3` if present | header fields |

Tool probes are optional everywhere; the pure-Node path always works.

## Why there is no Full REA

An earlier design delivered a managed Full REA engine (`rea-agents`): a large separate download, provider lock files, install/update sync, a self-test and platform-specific failure modes, for static analysis the lean pipeline covers in pure Node. Owner decision: remove it entirely, not behind a flag. There is no dependency, provider, MCP server, sync step or fallback. The upstream LeanREA project publishes its own benchmark comparing lean tooling against heavier agents; treat that as reference data from upstream, not a UKit savings claim.

## Troubleshooting

Degrade codes and fixes: `.claude/skills/technical-intelligence/references/troubleshooting-codes.md`. Every warning is a skip with exit 0; the agent continues source-first. `ukit intel status` lists the current state.
