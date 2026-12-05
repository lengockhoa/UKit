# Design system and design memory

Primary approach for `system` requests, token/component consolidation and visual migrations. Also the rule set for reading and writing the project's design memory.

## Inventory from source first

Without building anything, collect:
1. Token sources: CSS custom properties, Tailwind config/theme, SCSS variables, theme objects (MUI/antd/Vuetify/Element/Prime), design-token JSON.
2. Component sources: shared component directories, primitives, variant definitions, icon set, layout components.
3. Observed values: spacing, radii, type sizes, control heights, shadows/borders, z-index, breakpoints, durations, as actually used (grep for the most frequent literals).
4. Drift: near-duplicate colours, one-off paddings, parallel components doing the same job, legacy and new patterns coexisting.
`node .claude/ukit/uiux/uiux.mjs context [--refresh]` gives the starting map; confirm in files.

## Semantic token layers

- Primitive (raw scale: `gray-900`, `space-4`) -> semantic (role: `text-primary`, `surface-raised`, `border-subtle`, `action-bg`, `danger-fg`) -> component (`button-height`, `input-radius`).
- Components consume semantic tokens only. Roles to cover: foreground in four levels (primary, secondary, tertiary, disabled), background/surfaces, borders, brand/action, status (success, warning, danger, info), focus ring, control dimensions.
- Base unit 4px or 8px; a radius scale of 3-4 steps; one depth strategy; a type scale with named roles; durations and easings as tokens.
- Dark theme remaps semantic tokens, not components. Desaturate status colours slightly and prefer borders to shadows.
- Map existing values onto tokens. Do not add a parallel palette; if a literal is used once and is not part of the language, replace it with the nearest token and note the visual delta.

Deeper rules: `tokens-theming.md` (tiers, themes, DTCG, generation) and the 8 architecture layers in `layout-patterns.md`.

## Design memory (DESIGN.md or equivalent)

Canonical file: `DESIGN.md` at the repo root, or an existing equivalent (`.interface-design/system.md`, `design-system/MASTER.md`, a docs design page). Read an existing one fully; it is a locked system that outranks this skill's taste. A product-context file (users, purpose) may live separately.

Suggested structure (headings compatible with common DESIGN.md conventions):
```
# Design
## Atmosphere & intent        who uses it, mode (operate/persuade), tone in one paragraph
## Foundations                depth strategy, density, spacing unit, radius, motion stance
## Tokens                     paths to token files (reference; never copy values)
## Colour roles               roles and where they apply, not hex lists
## Type                       roles and where the scale lives
## Components                 shared components, measured specs (e.g. control height 36px), do/don't
## Layout & responsive        shell, breakpoints, grid, density per surface
## Accessibility              contrast approach, focus style, motion rules
### Scope: <glob>             override for a route/area; narrower scope wins
## Decisions                  dated log: decision, why, status, evidence run id
```
Helper: `memory init` (creates only if none exists, never overwrites), `memory show --scope <path>`, `memory decide --text ... --why ... [--status approved --evidence <path>] [--scope <glob>]`.

Rules:
- Create or extend memory only for standard/deep work or when the owner asks; light work reads it and leaves it.
- Decisions with `approved` status come from the owner or verified evidence; never rewrite or contradict one silently. If new evidence disagrees, propose the change and record the old one as superseded.
- Store references and measured specs, not duplicated token values that can drift.
- No secrets, customer data or screenshots with real data in memory.
- Absence of memory in an existing app: infer from source and render, then offer to record it.

## Deliberate migration

1. Define the target (new token or component) and why the old one is insufficient.
2. List every caller (search, do not guess). Estimate blast radius; large migrations are staged by area.
3. Move callers to the new thing, keeping behaviour identical; verify with before/after captures on representative screens.
4. Delete the legacy token/component/CSS only after the last caller moves. A migration that leaves both is not finished.
5. Record the decision and the accepted baseline run id.

## Avoid perpetuating weak patterns

Matching the system is not licence to copy its mistakes into new code. If the shared pattern fails accessibility or usability (low contrast, missing focus, unlabeled icon buttons), fix it at the source in scope, or implement the new usage correctly and flag the shared defect for the owner. Do not silently fork a better copy.

## Consistency checks

Same role looks the same everywhere (all primary buttons share height, radius, weight); same spacing between like elements; one icon family and stroke weight; one date/number format; one empty-state and error pattern; focus ring identical across components.
