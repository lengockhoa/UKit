# Visual Companion — Feasibility Spike (design note only, no runtime code)

Status: spike / research note. No implementation in this document or its companion PR.

## What would the shipped artifact be?

A `templates/.claude/ukit/visual/server.cjs` + `frame-template.html` + `helper.js` bundle, installed into every project by `ukit install`. This meaningfully increases install footprint: it is new runtime code (not just a skill/agent markdown file), so it counts against the package-artifact size budget (`tests/integration/packageArtifact.test.js`) on every install, not just for maintainers who use it.

## Where would it hook in?

UKit has no `brainstorming`-equivalent skill today. Confirmed by listing `templates/.claude/skills/` (36 skill directories) — there is no spec/design-dialogue skill in the set. This means Visual Companion has no natural attachment point yet: it would require *also* building a brainstorming-style skill first, which is its own separate scope decision, not part of this plan.

## Cost

- A persistent local server process, which means port management (allocation, collision handling, cleanup on session end).
- A `.gitignore` entry for a new `.superpowers/`-style state directory to hold server state/logs.
- Cross-platform background-process handling. UKit already supports multiple agent targets (Claude Code, Codex, and other adapters tracked in `manifests/platform.full.yaml`), and each host manages background processes differently — this isn't a one-time cost, it's a per-target maintenance burden.
- Ongoing maintenance surface for a feature with no existing attachment point (see above).

## Recommendation

Defer full build to a future plan, contingent on whether UKit ever adds a dedicated design/brainstorming skill. Revisit after v2.0.1 signoff.

## No action taken

This spike produces this document only. No `templates/.claude/ukit/visual/*` files, no manifest entries, no CLI wiring were added as part of this task.
