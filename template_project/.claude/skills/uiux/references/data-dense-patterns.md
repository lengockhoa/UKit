# Data-dense patterns: dashboards, charts, big tables

For analytics, monitoring, finance, operations and admin surfaces. Goal: the viewer reads state, spots change, and acts quickly. Pairs with `product-ui.md`.

## Dashboard structure
1. Decide the questions the viewer asks (is anything wrong? how are we versus last period? what needs action?). Each widget answers one.
2. Hierarchy: 2-4 headline KPIs first (value, unit, period, delta with direction and comparison basis), then trends, then breakdowns, then detail tables. Most important top-left in left-to-right locales.
3. A grid with consistent gutters (8-16px in compact, 16-24px standard); widgets align to it. Group by task with section headings, not by data source.
4. Global controls (date range, environment, segment) in one place, apply to everything, and show the active value. State in the URL.
5. Every widget shows its own loading, empty, error and stale-data state; one failed widget does not blank the page. Show "as of" time for non-live data.
6. Drill-down: click a number or bar to reach the underlying rows with the same filters applied.

## Chart choice

| Question | Use |
|---|---|
| Change over time | line (area only for a single series/cumulative) |
| Compare categories | horizontal bar for long labels, vertical bar for few short ones, sorted by value unless order is natural |
| Part of whole | stacked bar or a simple bar list; pie/donut only for 2-4 parts that sum to 100% |
| Distribution | histogram or box plot |
| Relationship | scatter |
| Exact lookup | table, not a chart |
| Single value vs target | bullet bar or number with delta |
Avoid 3-D, radar for ordinary comparison, dual y-axes (they invent correlations), gauges for non-bounded values, and more than about 6 series in one chart (use small multiples).

## Chart craft
- Bars start at zero. Lines may crop the axis only if clearly marked. Do not truncate to exaggerate.
- Direct labels on lines/bars where possible instead of a legend; if a legend, place it near the data.
- Axis: labelled with units, few ticks (4-6), light gridlines, human-friendly formats (`1.2M`, `12 Dec`). Use `Intl` formatting.
- Remove chart junk: heavy borders, background fills, shadows, decorative gradients, redundant value labels with an axis.
- Tooltips show exact values and timestamps and are reachable by keyboard; provide a data table or summary alternative for assistive tech (`aria-label` summary plus accessible table or text insights).
- Computed from real data only; never invent precision. State sample size or time window when it matters; handle missing data visibly (gaps, not zero).

## Colour in charts
- Sequential for magnitude, diverging around a meaningful midpoint, categorical (at most 6-8 distinguishable hues) for classes. One highlight colour with greys for context often beats a rainbow.
- Chart marks 3:1 against the background; labels 4.5:1. Keep a series' colour constant across charts and themes (shift lightness for dark).
- Status hues, never-colour-alone and colour-vision claims: `color.md` § Salience budget and § Status never colour-only.

## Numbers
Tabular numerals, right-aligned, consistent decimals per column, units in the header, thousands separators per locale, negative values clearly marked, abbreviations only where space demands and with a full value on hover/focus. Show deltas as value and percent with direction icon and text; say what the baseline is.

## Density
Modes, row heights and minimums: `typography-density.md` § Density modes. Row striping and selection: `product-ui.md` § Tables.

Keep business tables dense when you redesign them:
- **One line per row by default.** Do not add a secondary line (for example an ID, email or timestamp under the name) unless that information must be visible in place and no column can hold it. If you add one, say why. A taller row costs every row on the page. Information you move off the row must stay reachable (its own column, tooltip, or detail view). Never drop it.
- **Row actions:** keep the actions people use often inline, usually 1-3, as compact icon or text buttons. Put secondary and rare actions in one overflow menu (`⋯`, keyboard reachable, labelled). Do not hide a frequent action behind the menu just to save width. Never wrap actions into a multi-row button grid, and never use solid colour for every action. Keep every existing action and permission check.
- Before you call a table done, compare the row height and rows per viewport against the before baseline. A drop in density needs a stated reason.

## Large tables and lists
- Server-side sort/filter/pagination for tens of thousands of rows; virtualise client lists above a few hundred rows.
- Column management: resize, reorder, show/hide, pinned identity column; remember per user.
- Header and identity column frozen (`product-ui.md` § Tables).
- Inline editing with clear edit state, validation, save/cancel, and keyboard (Enter commit, Escape cancel).
- Export respects current filters and says what it includes.
- Row count, selection count and loading indicators always visible.

## Responsive without collapsing to one column
- Do not just stack every widget. Decide per breakpoint: KPI row becomes a 2x2 or horizontal scroller with snap; charts keep aspect ratio with fewer ticks and a simplified legend; wide tables follow `product-ui.md` § Tables; filters move into a sheet with an active-filter summary.
- Table-container horizontal scroll gets a visible scroll hint; the page itself never scrolls horizontally.
- Test at 320, 768, 1280 and a wide 1920 viewport; verify nothing overflows and charts stay legible.

## Real-time data
Show live vs paused state and last update time; do not reorder rows under the user's cursor (queue updates behind a "N new" control); announce only meaningful changes to assistive tech; throttle updates to what a person can read.

## Do not
Fill space with decorative widgets, add a chart where a number suffices, change scales silently between periods, or ship a dashboard that shows only the happy-path data volume.
