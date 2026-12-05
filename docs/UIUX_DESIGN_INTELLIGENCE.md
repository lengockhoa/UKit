# UI/UX Design Intelligence (`uiux`, 3.9.0)

> Designer-level aesthetics. Engineer-level implementation. Product-level thinking.

One canonical capability: **router → `uiux` skill → zero-dep helper → design memory → browser verification → review**. Users never name it; it activates from ordinary UI prompts or UI file edits. `/ukit:uiux` is the explicit entry (Claude Code); omp and Codex reach the same flow through the skill.

## Pieces

| Piece | Path (template) | Role |
|---|---|---|
| Route entry | `.claude/ukit/index/route-catalog.mjs` (`uiux`, mirror `src/index/routeCatalog.js`) | prompt/file signals EN+VI; `firstSteps` block injected when routed; yields its slot to non-visual domain skills (tests, Docker, PDF…) unless the prompt carries design words |
| Skill | `.claude/skills/uiux/SKILL.md` + 24 lazy `references/` | four lenses (visual, UX, engineer, product — one owner, no vetoes), depth light/standard/deep, reuse order, density, colour, craft, research policy |
| Helper | `.claude/ukit/uiux/uiux.mjs` | `route`, `context`, `inventory`, `debt`, `memory` (+ design brief, research log), `capabilities`, `verify`, `review`, `critique`, `status` |
| Command | `.claude/commands/ukit/uiux.md` | modes inferred from words: improve (default) · audit (read-only) · polish · system · redesign |
| Safety net | `.claude/hooks/edit-hint.mjs` | first UI-file edit in an unrouted task gets one advisory; per-file debt line (raw colours, `!important`) |
| Design memory | `DESIGN.md` (project) | references token files, never copies values; decisions, brief, research log with dates (stale after 180 days) |

## Verification honesty
- `verify` drives a local Chromium over CDP (no npm dependency): screenshots per viewport/theme, objective DOM findings (overflow, contrast, names, labels, target size, clipped text — sr-only excluded), keyboard walk, behaviour steps, lab perf per viewport (`perfUnmeasured` lists what was not measured). Only localhost / project `file://` by default; other hosts need `--allow-host`.
- No browser → exit 2 with a limitation, never a pass. Screenshots stay `pending-model` until a reviewer that can see images records `review record`; the helper never claims visual inspection.
- Lab numbers are not field Core Web Vitals.

## Research
`route` decides `research: skip|reuse|light|focused`. Live research is used only when the host has network and the depth warrants it; every source is logged with URL + date via `memory research add` (default verdict `candidate`). Offline: local references only, stated as such. No upstream instruction is downloaded or executed; provenance: `references/PROVENANCE.md`.

## Evidence
- Tests: `tests/uiux/` (activation, route, research-route, inventory, debt, verify with real Chromium, perf-palette, review-perspectives, context-memory, cli).
- A/B (n=1, old = npm 3.8.2): `docs/research/UIUX_EVAL.md`. Traceability across the four owner goals: `docs/research/UIUX_TRACEABILITY.md`. Sources: `docs/research/UIUX_UPSTREAM_MATRIX.md`, `UIUX_PHASE3_SOURCES.md`.

## Upgrade
`ukit install`/`ukit update` from 3.8.x prunes the old `frontend-design` skill (a locally edited copy is backed up under `.claude/ukit/.ukit/backups/` first) and adds `uiux`; user-owned skills are untouched.
