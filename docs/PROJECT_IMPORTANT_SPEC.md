# `PROJECT_IMPORTANT.md` — Decision Record

> Status: ACCEPTED — implemented in 2.5.0; full spec archived at docs/archive/specs/PROJECT_IMPORTANT_SPEC.md.
> This file is the live decision summary. Normative detail (host wiring, file-by-file map,
> phased TDD plan, bug register, release gates) lives verbatim in the archived spec.

## Accepted decisions

- **Owner-file contract** — `<project-root>/PROJECT_IMPORTANT.md` is the single canonical
  source for owner-written project instructions. UKit seeds it exactly once
  (`mergeStrategy: skip` semantics) and never manages, syncs, or rewrites it afterwards.
  It is fully independent of `CLAUDE.md`.
- **Byte fidelity** — the owner's file is treated as opaque bytes: UTF-8 BOM/no-BOM,
  LF/CRLF line endings, file mode, and symlink targets are preserved exactly; UKit never
  deletes, renames, chmods, rewrites, tracks, or follows it.
- **Once-per-context-epoch injection** — Claude Code and omp inject the rendered envelope
  through hooks once per context epoch (bounded to ≤6,000 UTF-16 characters); Codex
  gets a pointer via `AGENTS.md` instead of inline injection.
- **Fail-closed secret gate** — when the detector flags likely secrets in the owner file,
  injection is skipped entirely and a frozen warning line is emitted instead of partial
  or best-effort content.
- **Uninstall preservation** — `uninstall` never touches `PROJECT_IMPORTANT.md`; before
  any destructive step a regular source file gets a byte-identical raw backup at the
  project root (`<name>.ukit-backup`, then `.ukit-backup.1`, `.2`, … via bounded
  exclusive-create collision walk, limit 100).

## Implementation

- `src/core/projectImportant.js` — inspector + deterministic envelope renderer (§3–§6, §12.1).
- `src/core/uninstall.js` — preservation + sibling backup contract (§15).
- `src/cli/commands/install.js` — seed-once install path.
- `.claude/hooks/project-important.mjs` — first SessionStart step (Claude Code settings and omp bridge). In the Claude Code settings it has a hook entry of its own: the host shows at most 10,000 characters per entry, so the rules and the restored task must not share one. It runs inside the chain runner, so it needs no bash. If settings name it and the file is gone while `PROJECT_IMPORTANT.md` exists, the runner says so once per session. `.claude/hooks/project-important.sh` is only a thin call for settings written by an older version.
- `.claude/ukit/runtime/project-important.mjs` — shared renderer runtime.
- `.claude/hooks/project-important-subagent.mjs` (3.7.9) — SubagentStart step: Claude Code never runs SessionStart for subagents, so delegated workers get the same envelope as `additionalContext` (fail-open, never blocks a spawn). omp/Codex workers have no subagent context hook and follow the AGENTS.md OWN-01 pointer (read the root file when no `<ukit_project_important>` block is present).
- Envelope header (3.7.9) states MANDATORY owner authority, equal to CLAUDE.md/AGENTS.md and applying to delegated work; the oversized warning tells the agent later rules are missing and to read the full file. The SessionStart step renders from the file every time (no cache).

## Tests

- `tests/integration/ownerPreservation.test.js` — owner file survives install/update/uninstall untouched.
- `tests/hooks/projectImportantHook.test.js` — thin `.sh` call, SessionStart wiring, epoch injection, warning lines.
- `tests/hooks/projectImportantSessionStart.test.js` — the `.mjs` step without bash, and the once-per-session notice.
- `tests/hooks/projectImportantSubagent.test.js` — SubagentStart injection, fail-open, runner JSON, wiring.
- `tests/core/uninstall.test.js` — backup destination, dry run, collision walk.

## Full spec

The complete approved spec (15 sections, ~1,410 lines) is archived verbatim at
`docs/archive/specs/PROJECT_IMPORTANT_SPEC.md`; index entry in
`docs/archive/specs/README.md`.
