# Stack: Vue / Nuxt

Load when `vue` or `nuxt` is detected. Also read `.claude/skills/frontend-vue/SKILL.md` if it is installed (component, composable, store and routing conventions); this file covers UI-system engineering only.

## Detect first
- Which UI layer: Nuxt UI (`@nuxt/ui`, major version), Reka UI (formerly Radix Vue; v2 renamed), shadcn-vue, Headless UI Vue, PrimeVue, Vuetify, Element Plus, Naive UI, or plain SFCs. Respect the installed major — Nuxt UI v2/v3/v4 differ in config shape and class names.
- Styling: Tailwind version (v3 config vs v4 `@theme`), SFC `<style scoped>`, CSS Modules, SCSS.
- Run `node .claude/ukit/uiux/uiux.mjs inventory` before writing any new component.

## Nuxt UI
- Reuse its components (`UButton`, `UInput`, `UTable`, `UModal`, `UForm`, ...) before anything custom; they ship accessibility via Reka UI.
- Theming lives in one place: `app.config.ts` → `ui.colors` (map `primary`, `neutral` and other aliases to palette colours) and `ui.<component>` with `slots`, `variants`, `compoundVariants`, `defaultVariants` (Tailwind Variants under the hood; `tailwind-merge` resolves class conflicts). Extra colour aliases are registered under `ui.theme.colors` in `nuxt.config.ts`.
- Override precedence: component defaults → `app.config` → `UTheme` → instance `ui` / `class`. Put recurring changes in `app.config`; use the instance `ui` prop (per slot) or `class` (root) only for genuine one-offs.
- **Inspect the component's slot names and variant keys** (its theme file / docs for the installed version) before overriding; never target internal class names with global CSS.
- Semantic utilities and variables (v3+): `text-dimmed/muted/toned/default/highlighted/inverted`, `bg-default/muted/elevated/accented/inverted`, `border-default/muted/accented`; `--ui-radius` drives the radius scale, `--ui-container` the container width; `.dark` overrides colour variables. Use these in feature code instead of raw palette shades (`text-gray-500`).
- Brand fonts/colours via `@theme` (`--font-*`, `--color-*`, full 50-950 shades for a custom colour) in the main CSS.
- Central variants: a new look for many buttons is a variant in `app.config`, not a wrapper component.

## Reka UI / headless primitives
- Use for dialog, popover, menu, combobox, select, tabs, tooltip when no styled library covers it. `asChild` renders behaviour onto your element; keep the element focusable and correct.
- Style via the state data attributes the primitive exposes; check the installed version's docs.

## SFC engineering
- Props for data and variants, emits for events, `v-model` (`defineModel` in 3.4+) for two-way value, **slots** for content and layout injection, scoped slots to hand row data to callers.
- Logic in composables (`useResourceList`, `useFilters`, `useUrlState`); no fetch or domain rules in shared UI components.
- `<style scoped>` for component-local styles; `:deep()` only to reach a child library's documented part, with a comment; prefer its `ui`/`class`/slot API.
- No redundant wrappers: a `MyButton` that only forwards props to `UButton` adds maintenance and breaks upstream prop typing. Wrap only to add real behaviour or a project-wide constraint, and then forward attrs/slots (`v-bind="$attrs"`, slot passthrough).
- Avoid boolean-flag sprawl (`isCompact`, `isDanger`, `noBorder`): use one `variant`/`size` prop or composition.
- `<ClientOnly>` only for browser-only widgets; keep SSR markup stable to avoid hydration mismatch (no `Date.now()`/random in render).
- `<NuxtLink>` for internal routes; `useHead`/`useSeoMeta` for titles.
- Auto-imports: don't add manual imports that shadow them; follow project lint.
