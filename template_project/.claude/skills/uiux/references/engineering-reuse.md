# Engineering and reuse

How to build UI changes so they fit the codebase: smallest change that reuses what exists, in the project's own idiom.

## Search before you create
1. `node .claude/ukit/uiux/uiux.mjs context` for token files, component dirs, libraries.
2. Grep for the thing you are about to build (button, modal, empty state, table, badge, toast, form field, skeleton) and for the literal values you are about to type (colours, spacings, radii).

## Reuse decision order
Run `node .claude/ukit/uiux/uiux.mjs inventory` before creating any component, then stop at the first step that works:
1. Reuse an existing component as is.
2. Use or add a variant/size of it.
3. Compose existing components (slots/children).
4. Reuse existing styles, tokens, utilities, hooks/composables.
5. Extend a shared component coherently (one new prop/variant that fits its API).
6. Extract a stable pattern seen in 2+ real places (never on the first use; one-offs stay local, on tokens).
7. Create new, only then, in the right layer (`layout-patterns.md` § layers).
- No pass-through wrappers (a `MyButton` that only forwards to the library button); wrap only to add behaviour or a project-wide constraint, forwarding attrs, refs and slots.
- No universal components driven by boolean flags (`isCompact`, `isDanger`, `hideHeader`...); use `variant`/`size` plus composition, or separate components.
- No project component fits: native HTML element, then the project's headless primitive (Radix, React Aria, Ark, Headless UI, Reka) — always for dialog, popover, menu, combobox, select, tabs, tooltip. Hand-roll only with the full keyboard, focus, ARIA, outside-click and scroll-lock contract.
- Stack details: `stack-vue-nuxt.md`, `stack-react.md`, `stack-bootstrap.md`.

## Rules
- Add no new UI library, icon set, CSS framework, animation library or font package without owner approval; use what is installed and respect its version.
- No magic values: colours, spacing, radii, shadows, durations, z-indexes come from tokens or the existing scale. If a value is missing, add a token in the existing token file rather than a literal.
- Express changes in the project's existing styling system (Tailwind classes vs CSS modules vs CSS-in-JS vs SFC scoped styles). Never add a second system for a tweak.
- Consolidate duplicates inside the scope you touch (two near-identical buttons, repeated style blocks); do not start unrelated repo-wide refactors.
- Remove what your change orphaned: dead CSS, unused components/props/imports/assets, and dependencies only if nothing else references them (check first).
- Preserve behaviour: props/events/routes/ids used by tests, analytics or other code stay; never remove or hide a feature for visual simplicity; keep `data-testid`/aria attributes (check them in the diff).
- Do not introduce inline `style` for things the system covers; do not use `!important` to win a specificity fight, fix the cascade.
- Match file and naming conventions; colocate styles and tests as the project does.

## Framework adapters
- **Vue / Nuxt**: `stack-vue-nuxt.md` plus `.claude/skills/frontend-vue/SKILL.md` if installed.
- **React / Next**: `stack-react.md`; function components and hooks as the project does, stable keys on lists, no derived state; load React performance rules only if the stack is React.
- **Svelte / SvelteKit**: stores or runes per the project's version, `bind:` for inputs, transitions via the built-in directives, respect reduced motion in them.
- **Angular**: standalone/modules as the project, reactive forms with validators and `aria` wiring, CDK a11y utilities when `@angular/cdk` is present, change detection strategy as the project.
- **Native mobile** (SwiftUI/UIKit, Jetpack Compose, Flutter, React Native): follow platform conventions (safe areas, system text scaling, 44pt/48dp targets, platform navigation, dark mode, haptics sparingly); do not port web patterns blindly. Material 3 projects keep MD3 tokens and components.
- **Server-rendered templates** (Rails, Django, Laravel, Blade, Twig): progressive enhancement, semantic HTML first, no client framework added for one widget.

## Enterprise component libraries
For antd, MUI, Vuetify, Element Plus, PrimeVue (and similar): use their components, theme/ConfigProvider/token mechanism and density props; override through the theme layer, not by fighting CSS selectors. Use the library's form, table, modal and message components for consistency and built-in a11y. Match the library's size/density prop before custom paddings. Respect the installed major version's API.

## shadcn/ui and Tailwind
- shadcn (only with `components.json`; setup and install rules in `stack-react.md`): compose existing components (Alert, Empty, Skeleton, Badge, Separator, Dialog/Sheet with a title), semantic colour classes, `gap` over `space-*`, `data-invalid` plus `aria-invalid` on fields.
- Tailwind (only when present; version rules in `css-architecture.md`): theme scale, no arbitrary values (`w-[137px]`); repeated class groups become components or variants per project habit; class order per any installed formatter plugin.

## CSS craft
Layout and cascade rules: `css-architecture.md` § Modern layout toolkit and § Avoid. Radii: `typography-density.md` § Controls and radii.

## Engineer the design
- Semantic HTML first (`button`, `a href`, `table`, `label`, `fieldset`, landmarks); ARIA only for gaps.
- Presentation separate from business logic: shared UI receives data and emits events; fetching, permissions and entity rules live in composables/hooks/stores/server components per stack (`layout-patterns.md` § layers).
- One shared data-loading path per resource (the project's query/store layer): dedupe identical in-flight requests, cache with explicit invalidation after mutations, no per-component refetch of the same list.
- Code-split by route and lazy-load heavy, rarely opened panels (editors, charts, dialogs); keep the first view's bundle small.
- Efficient assets: sized/modern images (`visual-craft.md` § Images), subset fonts (`typography-density.md` § Font loading), SVG icons from the existing set.
- Polish never adds a UI library, animation engine or CSS framework; CSS-native first (transitions, `:has()`, container queries, `color-mix()`) within the browser floor.
- Measure before optimising (`verification.md` § Performance evidence); report deltas, not impressions.

## Verification of the change
Run the project's lint, type-check and existing unit/component/visual tests touched by the files. Update snapshots only when the visual change is intended and reviewed. Then verify in the browser (`verification.md`).
