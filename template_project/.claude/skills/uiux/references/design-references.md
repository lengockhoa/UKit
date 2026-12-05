# Design references (direction library)

Use to pick a direction for a surface, not to clone a brand. Sources and access dates: `PROVENANCE.md`. Entries marked (obs) are drawn from public observation only and are not verified against official docs; treat them as hints.

## Rules
- Precedence: owner screenshots/links > the project's existing design system/DESIGN.md > this library.
- One **primary** direction per surface; borrow only compatible supporting patterns (e.g. Primer density + Fiori object page). Never average two looks.
- Translate into the project's tokens, components and type. The output must look like this product, not like the reference.
- Never copy logos, icons, illustrations, fonts without a licence, or proprietary assets. Never infer private implementation from a public UI.
- Name the reference and what was borrowed in the direction note.

## Catalog
Fields: fits · layout · type · density · colour · surfaces · nav · interaction · components · + strengths · - limits · ✗ do-not-use-when.

**Linear** — fits: issue trackers, planning, keyboard-heavy SaaS. Layout: sidebar + list + detail pane. Type: one family, display cut for headings, small UI sizes. Density: compact, aligned rows. Colour: neutral chrome, themes generated from few inputs (base/accent/contrast), high-contrast option. Surfaces: low-contrast borders, little shadow. Nav: sidebar, tabs, command menu. Interaction: shortcuts everywhere, instant optimistic updates. + calm, fast. - low affordance for novices. ✗ occasional-use public forms.

**Vercel / Geist** — fits: dev platforms, dashboards, docs. Layout: grid-driven, centred content, wide gutters. Type: Geist Sans/Mono (OFL). Colour: numbered scales with role-by-step (low steps backgrounds, mid borders, high text), alpha grays over layered surfaces. Surfaces: hairline borders, restrained radii/shadows ("materials"). + high contrast, systematic steps. - monochrome can flatten hierarchy. ✗ data-heavy back offices needing status colour range.

**GitHub / Primer** — fits: dev tools, code review, repos, settings-heavy apps. Layout: page header + split/sidebar layouts, underline nav. Type: system stack, 14px UI body. Density: control sizes xsmall 24 → xlarge 48, coarse-pointer minimum target 44. Colour: functional tokens (`fgColor-*`, `bgColor-*`, `borderColor-*`), light/dark/high-contrast/colour-blind themes. + exhaustive patterns (empty, loading, saving, degraded, progressive disclosure). - utilitarian look. ✗ consumer/brand storytelling.

**Stripe** (obs) — fits: payments, finance dashboards, API docs. Layout: clear two-column docs, data tables with detail drawers. Type: tabular numbers, precise hierarchy. Colour: restrained UI, brand accent reserved for action. + trustworthy precision. - marketing site look is bespoke and expensive. ✗ copying its gradients/illustration for product UI.

**Notion** (obs) — fits: documents, wikis, block editors. Layout: centred readable column, sidebar tree. Type: reading-first, generous line height. Interaction: inline slash/command insertion, hover-revealed handles. + low chrome. - hover-only affordances need keyboard/touch equivalents. ✗ dense operational tables.

**Raycast** (obs) — fits: launchers, command palettes, quick-action tools. Layout: single search field + ranked list + action panel. Interaction: everything keyboard, shortcut hints inline. + speed. ✗ as a whole-app shell for complex CRUD.

**SAP Fiori** — fits: ERP, procurement, HR, approvals. Floorplans: list report (filter bar + table, pairs with object page), worklist (items to process, no filter bar), analytical list (chart + table + KPIs), object page (view/edit/create one object with sections), overview page (role cards), wizard (stepwise create). Density: compact (desktop) vs cozy (touch). + proven enterprise workflows. - heavy chrome if copied literally. ✗ small consumer apps.

**IBM Carbon** — fits: enterprise, data, AI/ops consoles. Layout: 2x grid on an 8px mini unit, spacing 8/16/24/32/48/64/80. Type: IBM Plex; productive set 14px base with fixed headings (14/16/20/28/32...), expressive 16px base for web. Patterns: empty, forms, filtering, notifications, read-only, status. + rigorous grid and states. - visual severity. ✗ playful brands.

**Adobe / Spectrum** — fits: creative tools, pro apps, cross-platform suites. Tokens: global → alias → component-specific (don't repurpose component tokens). Platform scales (desktop vs touch). React Aria underneath for behaviour. + accessibility-first primitives. ✗ copying Adobe brand chrome.

**Apple HIG** (UNVERIFIED this round: site returned no body) — fits: iOS/macOS native, Apple-feeling web companions. Known baseline: safe areas, system text scaling, 44pt targets, platform navigation. ✗ porting iOS patterns into desktop web admin.

**Shopify / Polaris** — fits: merchant admin, commerce back offices. Now web components across admin surfaces; Polaris React repo is archived. Pattern: resource index → resource detail, page actions in header, cards per section. Token names UNVERIFIED this round. ✗ non-commerce apps wanting its exact look.

## Choosing quickly
- Operational CRUD/back office → Fiori floorplans or Carbon + Primer states.
- Dev tool / technical dashboard → Primer or Geist.
- Keyboard-first productivity → Linear (+ Raycast for the command menu).
- Documents/knowledge → Notion pattern, product's own type.
- Commerce admin → Polaris resource patterns.
- Native mobile → platform guidelines (HIG / Material 3), not web references.

## User-provided references (screenshots, links)
When the owner attaches a screenshot or gives a URL that matches nothing above:
1. **Images**: look only if you can actually see images (Read the file on a vision-capable model); otherwise delegate to `ukit-vision-analyst` with the path and concrete questions.
2. **URLs**: open only authorised public URLs, via `node .claude/ukit/uiux/uiux.mjs verify --url <u> --allow-host <host>` (owner authorisation required) or WebFetch.
3. Extract observable principles only: hierarchy, density, type scale/weights, spacing rhythm, colour roles, surfaces, navigation, interaction. Never infer private implementation; never copy assets, code or copy text.
4. Map each principle onto the project's existing tokens and components; add tokens only through the token file.
5. Record the chosen direction as a DESIGN.md decision (`memory decide --text ... --why "owner reference <name>"`).
6. Image not viewable or URL inaccessible: say so plainly. Never guess its content, never try to bypass auth, paywalls or bot blocks.
7. Owner references outrank this catalog; if they conflict with accessibility, keep accessibility and say what changed.
