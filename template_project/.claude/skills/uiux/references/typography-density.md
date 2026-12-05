# Typography and density

Baselines when the project has no scale yet. An existing type scale, font and control sizes always win; map onto them.

## Type baselines by context (px)
| Context | Page title | Section | Body | Compact label / table | Meta / caption |
|---|---|---|---|---|---|
| Enterprise / back office | 24-28 | 16-20 | 14-16 | 13-14 | 12-13 |
| Developer tools | 20-24 | 16 | 13-14 (code 12-13 mono) | 12-13 | 12 |
| Content / docs / reading | 32-40 | 20-24 | 16-18 | 14 | 13-14 |
| Marketing / landing | 40-64+ (fluid) | 24-32 | 16-20 | 14 | 13-14 |
| Mobile app | 22-28 | 17-20 | 15-17 (respect OS text scaling) | 13-15 | 12-13 |
- Cross-check: Carbon productive set uses 14px base with fixed headings; expressive set 16px base with fluid headings. Product UIs stay productive.
- Fluid (`clamp()`) type for content/marketing headings only; operational UI keeps fixed sizes.
- Max 4-6 sizes on one screen; hierarchy also from weight, colour role and spacing, not size alone.

## Line height and measure
- Body 1.4-1.6; UI labels and table cells 1.2-1.4; large headings 1.1-1.25.
- Reading measure 45-75 characters (`max-inline-size: 65ch` style); dense tables are exempt but wrap long cells deliberately.
- Line heights land on the 4px grid where practical so rows align.

## Pairing, weights, tracking
- One family is enough for product UI; a second only for a clear role (display headings, code). Max 2 families + mono.
- Weights: regular for body, medium/semibold for labels and headings; avoid light weights under 16px and bold walls.
- Tracking: slight negative on large headings, neutral on body, small positive on all-caps micro labels only.
- Tabular numerals (`font-variant-numeric: tabular-nums`) for tables, money, counters, timers, KPIs; right-align numeric columns.
- Code: the project's mono stack, 0.9-0.95em of surrounding text, no ligatures that change meaning in code review contexts unless the project uses them.

## Vietnamese and multilingual text
- Check glyph coverage for stacked diacritics (ă â ê ô ơ ư đ plus tone marks: "Nghiệp vụ", "Đường", "Thưởng"); fallbacks that switch font mid-word look broken.
- Leave line-height room so marks above/below are not clipped (avoid line-height < 1.2 on Vietnamese text; check `overflow:hidden` single-line labels).
- Text expansion: Vietnamese/German strings can run 30-50% longer than English; buttons, tabs, table headers and badges must wrap or truncate with a tooltip/title, never overflow.
- Uppercase transforms on Vietnamese reduce readability; prefer sentence case.
- Test with real strings, not lorem.

## Font loading discipline
- Prefer the project's existing font or a system stack. New font package = owner approval (same rule as new libraries).
- Self-host or use the framework's font optimiser; subset to needed scripts (Latin + Vietnamese = `latin`, `latin-ext`, `vietnamese` subsets where offered); `font-display: swap` or `optional`; preload only the 1-2 critical files; match fallback metrics (`size-adjust`) to limit layout shift.
- Check licence before shipping (OFL, Apache, commercial). Never commit a font file whose licence forbids redistribution.

## Spacing scale
4 · 8 · 12 · 16 · 24 · 32 · 48 · 64 (px). Use the project's scale if it exists (Carbon: 8/16/24/32/48/64/80; Tailwind: `--spacing` multiples).
- Inside a control 4-12; between related items 8-12; between groups 16-24; between sections 32-48; page bands 48-64+.
- More space above a heading than below it; proximity expresses grouping.

## Controls and radii
- Control heights per density mode (below); touch targets ≥ 44 (44pt iOS / 48dp Android) even if the visual control is smaller. Primer's control scale (24/28/32/40/48) is a sound reference.
- Radii: 3-4 steps (e.g. 2/4/8/12 or the system's); product UI usually 4-8 on controls; pills only for tags/badges/toggles that mean it; nested radius = outer − padding.
- Same role, same height: buttons, inputs and selects in one toolbar share height.

## Density modes (canonical home)
| Mode | Unit | Table row | Control | Use |
|---|---|---|---|---|
| compact | 4px | 28-32 | 24-28 | power users, 100+ row tables, back offices |
| default (a.k.a. standard) | 8px | 40-44 | 32-36 | most product screens |
| comfortable | 8px | 48+ | 40-44 | occasional use, touch-first |
- One mode per surface, held consistently. Offer a toggle only when users genuinely differ.
- Dense is not cramped: targets ≥24px (44 on touch-primary breakpoints), secondary text ≥12px, clear row separation. Reduce chrome (borders, dividers, label length) before legibility.
- Modes are **values of shared tokens or size variants** (`size="sm"`, `data-density="compact"` remapping `--control-height`, `--row-height`, `--space-inset`). Never copy a component to make a compact version.
- Library mechanisms first: antd `compactAlgorithm`, Fiori compact vs cozy, Vuetify `density`, MUI `size`, Bootstrap `-sm` / `-lg`.
- Density is a user/surface choice, not a breakpoint: a desktop power user may want compact; a mobile layout is not automatically "comfortable".
- Persist a user density choice; default per surface (admin tables compact, settings default, onboarding comfortable).
- Narrow-screen tables: `product-ui.md` § Tables (no auto-conversion to cards).
