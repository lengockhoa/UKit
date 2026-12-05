# CSS architecture

How styles are organised so changes land in the right layer and do not fight each other.

## Framework selection policy
**Existing project** — detect and preserve (`uiux.mjs context`, `package.json`, config files):
- Keep the incumbent system (Tailwind, Bootstrap, CSS Modules, SFC scoped, CSS-in-JS, component-library theme). Respect its installed major version.
- Never migrate frameworks, and never add a second competing CSS framework, without a concrete need **and** owner authorisation (plain yes/no, with cost: bundle, two cascades, two token sets, retraining).
- A component library's own styling (Nuxt UI, antd, MUI) counts as the incumbent for its components.

**Greenfield** — evaluate, state the choice in one line, record it in DESIGN.md:

| Option | Choose when | Watch |
|---|---|---|
| Tailwind + headless/component foundation (shadcn, Nuxt UI, Reka, Radix, React Aria) | modern SPA/SSR app, team comfortable with utilities, needs speed + tokens | class soup → extract components; avoid arbitrary values |
| Bootstrap 5 | server-rendered/back-office, team knows it, wants ready components + Sass theming | heavy default look → theme via variables, not overrides |
| Native CSS / CSS Modules / SFC scoped (+ custom properties) | small surface, content sites, libraries, strict bundle budgets | need own token file and layout primitives |
Default for a modern app when justified: utility-first + an accessible component foundation. Not a default when the team or stack argues otherwise.

## Tailwind v3 vs v4 (detect before writing)
- v3: `tailwind.config.js` (`theme.extend`, `content`, `safelist`, `darkMode`), `@tailwind base/components/utilities`.
- v4: CSS-first: `@import "tailwindcss";` + `@theme { --color-*, --font-*, --radius-*, --shadow-*, --breakpoint-*, --spacing }`; theme vars are real custom properties; `@theme inline` when a var references another var; `--color-*: initial` resets a namespace; JS config only via explicit `@config`; content auto-detected (`@source` to add); `@utility` and `@custom-variant` (e.g. dark) replace plugin/`@layer utilities` registration; native cascade layers; packages `@tailwindcss/postcss` / `@tailwindcss/vite`.
- v4 renamed scales (`shadow-sm`→`shadow-xs`, bare `shadow`→`shadow-sm`, same for `rounded`/`blur`; `outline-none`→`outline-hidden`), `ring` default 1px, border/ring default `currentColor`. Browser floor: Safari 16.4 / Chrome 111 / Firefox 128 — v3.4 if older browsers matter.
- Never write v4 syntax in a v3 project or the reverse; never upgrade as a side effect.

## What to learn from each
- Bootstrap: variables-before-import theming, maps as the single source of variants, a generated utility API, CSS-var colour modes (`data-bs-theme`). Lesson: customise the generator, not the output.
- Tailwind: a constrained scale exposed as tokens; utilities for one-off layout; components for repeated groups.
- CUBE CSS: Composition (layout primitives) → Utility → Block → Exception (state via `data-*`, not new classes); work with the cascade. If an exception makes a block unrecognisable, make a new block.
- Every Layout: intrinsic primitives (Stack, Box, Center, Cluster, Sidebar, Switcher, Cover, Grid, Frame, Reel, Imposter) adapt to available space, often with no media query.
- BEM (when the project uses it): `block__element--modifier`, flat selectors, no element-of-element chains, modifier always with its base class.
- Utopia: fluid type/space via `clamp()` between a min and max viewport; good for content/marketing, rarely for dense apps.
- Open Props: a ready custom-property scale; adopt only as the token layer, not alongside another.

## Cascade ownership
- Declare order once: `@layer reset, tokens, base, layout, components, utilities, overrides;` (adapt names to the project). Later layers win regardless of specificity; **unlayered beats all layered**; `!important` reverses layer order.
- Third-party CSS goes into a named layer (`@import "lib.css" layer(vendor)`) so project styles can win without specificity wars.
- Keep specificity flat (one class). No IDs for styling, no `!important` except utilities designed for it (Bootstrap utilities) or overriding inline third-party styles, with a comment.
- Scope: CSS Modules / SFC `scoped` / component-library slots. Global CSS only for reset, tokens, base elements and layout primitives.

## Highest appropriate layer
Put a change at the **highest** layer where it is true, then stop:
foundation (token/theme) → utility/layout primitive → shared component (prop/variant) → local (one feature).
- A colour wrong everywhere → token. A spacing pattern used in 3 screens → layout primitive or component. One screen's quirk → local, still with tokens.
- Never patch a shared component's look from a feature's CSS; add a variant.

## Modern layout toolkit
- Logical properties: `margin-inline`, `padding-block`, `inset-inline-start`, `inline-size` (RTL/vertical-safe).
- Grid for 2D, flex for 1D; `gap` not sibling margins; `minmax(0,1fr)` and `min-width:0` to stop overflow; `repeat(auto-fit, minmax(16rem, 1fr))` for intrinsic grids.
- `clamp()` for fluid sizes with sane bounds; container queries (`container: name / inline-size`, `@container name (width > 40rem)`, `cqi` units) for components that live in panes of varying width; media queries for page-level shell changes.
- `aspect-ratio`, `dvh/svh`, `:focus-visible`, `:has()` where the browser floor allows.
- `dvh`/`svh` for full-height mobile layouts; `overflow-x: clip` (not `hidden`) for page-level clipping; z-index from a scale, never `9999`.
- Stable dimensions for toolbars, icons, counters and buttons so hover/loading states never shift layout.

## Avoid
Duplicated rule blocks; magic numbers; deep descendant selectors; styling by DOM position; global overrides of library internals; `!important` wars; z-index > scale; fixed pixel widths on containers; media queries for what a container query or intrinsic layout handles; two methodologies in one file.

## Allowed exceptions (state the reason in a comment)
Runtime-computed values (drag position, virtualised row offset, chart sizes, user-picked colours) via inline style or a CSS variable set inline; a library's documented override convention (`ui` prop, `::part`, theme object); third-party embeds; email templates (inline styles required).
