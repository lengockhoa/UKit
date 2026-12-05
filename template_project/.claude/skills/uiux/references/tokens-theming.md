# Tokens and theming

Tokens are named design decisions. One source of truth, consumed everywhere, remapped per theme.

## Three tiers
| Tier | Holds | Example names | Consumed by |
|---|---|---|---|
| primitive (global/base/ref) | raw scale, no meaning | `color-gray-900`, `space-4`, `radius-2`, `font-size-14` | semantic tokens only |
| semantic (alias/functional/sys) | role | `text-primary`, `text-muted`, `surface-raised`, `border-subtle`, `action-bg`, `danger-fg`, `focus-ring`, `space-inset-md` | components and features |
| component | one component's decision | `button-height-md`, `input-radius`, `table-row-height-compact` | that component only |
- Feature code uses semantic tokens; components may use component tokens; nobody but semantic tokens reads primitives.
- Don't repurpose a component token elsewhere; promote it to semantic if two components need it.
- Pair surfaces with their foreground (`primary` + `primary-foreground`, `surface` + `on-surface`) so contrast is designed once.
- Same idea appears across systems (Primer functional tokens, Atlassian `color.text.subtle` / `elevation.surface.raised` / `space.100`, Spectrum global→alias→component, Fluent global→alias, Material ref→sys→comp, antd seed→map→alias + component tokens). Follow whatever naming the project already has.

## Single source of truth
- Exactly one token layer per kind. If Tailwind `@theme`, a SCSS map and a `:root` block all define colours, pick the canonical one and derive the others from it (or delete them).
- No duplicate layers: don't wrap `--ui-primary` in `--app-primary` in `--brand-primary` without a real role difference.
- New value needed → add it to the canonical token file with a role name; never a literal in a feature.

## CSS custom properties
- Tokens ship as custom properties on `:root` (or the library's mechanism), so themes switch without rebuilding.
- Name by role, not value (`--surface-raised`, not `--white`).
- Component-local variables for internal math (`--_pad`) are fine; do not leak them as public tokens.

## Light / dark / system
- Themes remap **semantic** tokens only; components never contain `dark:` branches for colour if tokens can carry it.
- Selector strategy: follow the project. Common: `.dark` class (shadcn, Nuxt UI), `[data-theme]`/`data-bs-theme` attribute (Bootstrap, scoped per subtree), `@media (prefers-color-scheme: dark)` for system-only.
- Three-way choice (light/dark/system): store the explicit choice; when "system", follow `prefers-color-scheme` and listen for changes; set the attribute before first paint to avoid flash; set `color-scheme` so form controls and scrollbars match.
- Dark is not inverted light: lift surfaces with lighter steps instead of shadows, slightly desaturate status colours, re-check contrast for every pair.
- High-contrast and forced-colors: keep borders/outlines meaningful; test `forced-colors: active` when the audience needs it.

## DTCG interop (Design Tokens Format Module 2025.10, stable CG report)
- JSON, extension `.tokens` / `.tokens.json`. A token is an object with `$value`; `$type` (on token or inherited from group), optional `$description`, `$deprecated`, `$extensions` (tools must preserve unknown ones).
- Aliases: `{group.token}`; `$ref` JSON Pointer for parts of values. Groups may use `$extends`.
- Types: color, dimension, fontFamily, fontWeight, duration, cubicBezier, number, strokeStyle, border, transition, shadow, gradient, typography. Colour values are objects (`colorSpace`, `components`, optional `alpha`/`hex`); dimensions are `{value, unit}` with `px` or `rem`.
- Use DTCG when exchanging with design tools (Figma plugins, Tokens Studio) or multiple platforms. Do not convert a working CSS/Tailwind token file to DTCG for its own sake.

## Generation (Style Dictionary or equivalent)
- Only when one source must feed several outputs (CSS vars + JS + iOS/Android, or multiple brands/themes).
- Pipeline: token JSON → transforms → formats → generated files. Generated files are build output: mark them, never hand-edit, regenerate deterministically, commit or ignore per project habit.
- Style Dictionary v4+ reads DTCG; don't mix DTCG and legacy format in one instance.
- Single-platform web app: a hand-maintained CSS/`@theme` token file is simpler and correct.

## DESIGN.md
Reference token files by path and describe roles; never paste token values (they drift). Decisions about palette or scale changes go into its decision log.

## Avoid in feature components
Raw hex/rgb/oklch; arbitrary spacing (`p-[13px]`, `margin: 7px`); one-off radius or shadow; hand-picked z-index; font sizes off the scale.
Justified exceptions (comment why): data-viz palettes sourced from a chart token set, user-supplied colours, brand assets with fixed colours, third-party embed constraints, runtime-calculated geometry. Lint helps: Stylelint `color-no-hex`, `declaration-property-value-disallowed-list`, `unit-allowed-list` where the project already uses Stylelint.
