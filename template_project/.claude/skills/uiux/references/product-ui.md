# Product UI (operate mode)

Primary approach for existing apps: enterprise, SaaS, ERP, CRM, CMS, developer tools. The user is mid-task, repeating it many times a day; ambition shows as precision, predictability and speed. Target: dense, comfortable, scannable — neither chaotic-complete nor pretty-but-sparse.

## Start from what exists
1. Read the incumbent (tokens, shared components, 2-3 screens); match spacing unit, radius, type scale, depth strategy, control heights.
2. A new screen looks like it was always part of the app. Improve weak patterns in the shared component, never as a better one-off beside it.
3. Litmus: a person landing on the screen is inside their task at once; if it mostly announces its own design, rebuild around the workflow.

## Four lenses (one direction, one owner)
Run each checklist yourself, then synthesise one direction. No lens vetoes, no separate agents per lens, no debate loop; conflicts resolve by SKILL.md precedence.
- **Visual designer** — one focal point per view; hierarchy readable in a squint; spacing shows grouping; colour spent only on meaning; type within the scale; one depth strategy.
- **UX specialist** — the frequent path is shortest; every state designed; errors say cause and fix; keyboard and screen-reader path works; nothing the user relies on moved without reason.
- **Product designer** — who, which job, how often; what decision the screen supports; which data must stay visible to make it; what success looks like in numbers or steps.
- **Frontend engineer** — reuses existing components/tokens; semantic HTML; layout survives long text and 320px; no new dependency; cost measured (`verification.md` § Performance evidence).

## Design is not decoration
Improvement is never measured in more cards, gradients, bigger headings, larger radius, icons, animation or whitespace, nor in fewer features or less information; each needs a reason (`visual-craft.md` § Decoration test). Better = faster to scan, fewer steps, clearer state, fewer errors, the same or more information reachable.

## Information completeness
Before changing an existing screen, list what it offers: fields, columns, filters, sorts, bulk actions, row actions, permissions/role differences, states, keyboard shortcuts, URL state, exports. After the change, check every item is still present and reachable in the same number of steps or fewer for frequent actions.
- Progressive disclosure only for infrequent items: a labelled control ("More filters", "Advanced"), two levels at most, never hiding required fields, destructive consequences or current state.
- Verify with `verify --steps` behaviour scripts (filter → find → act → confirm) run as a permitted role and as a restricted role; record the inventory diff in the report.
- A UI task never edits backend, API, mock-server or fixture behaviour to make a state disappear (e.g. forcing retry to always succeed). Error, empty, loading and denied paths are features: design them and keep them reachable for verification.

## Density
Pick one density per surface and hold it; values, rows and toggles live in `typography-density.md` § Density modes. Operational screens keep headings near body size and no large empty bands (`visual-craft.md` § Spatial intelligence). Depth strategy: `visual-craft.md` § Colour and depth.

## App shell and navigation
- Shell, sidebar, page header, breadcrumbs: `layout-patterns.md` § Screen patterns. Current location marked by more than colour; one primary action per view, placed consistently; state in the URL; the sidebar collapses to named icons or a drawer on narrow screens and the content keeps its scroll position.
- Modal for a short blocking decision. Side panel to inspect/edit a record while the list stays visible. Full page for long, multi-step or linkable work. Inline edit for single fields.
- Tabs switch views of one object, never sequential steps.
- Command palette/shortcuts for repeated expert actions, each with a visible route too.

## Tables (canonical home)
- Sticky header; sticky identity column when rows are wide; key identifier first and always visible. Row height per density mode.
- Text left, numbers right with tabular figures (`typography-density.md`); headers align with their data; units in the header, not each cell.
- Long cells truncate with the full value on tooltip/expand. Zebra or dividers, not both; hover highlight; selected distinct from hover.
- Sort: click header, direction icon plus `aria-sort`; the default sort is meaningful and stated.
- Filters: active ones as removable chips, one clear-all; filters and sort in the URL.
- Pagination or virtualisation with total count and range; scale rules in `data-dense-patterns.md` § Large tables.
- Bulk: row checkboxes, select-all with an explicit "all N matching" step, a bar with count and actions; destructive bulk needs confirm or undo.
- Row actions: the primary is the row link; secondary in a named menu.
- Narrow screens: never auto-convert to oversized cards. Use horizontal scroll inside the table container with a sticky identity column, column priority (identity + key status + one metric, rest in an expandable row/detail), or a deliberate phone-only stacked row — keeping sort, selection and bulk actions.
- Empty (no data vs no results, each with a next action), loading (skeleton rows), error (cause, retry, keeps filters).

## Forms (canonical home)
- Single column; related fields grouped under headings; label above (beside only where the project already uses it for compact settings); help under the label, error under the field. Field width hints expected length.
- Placeholder is an example, never the label. Mark whichever of required/optional is the minority, explained once at the top; required fields still carry `required`/`aria-required`.
- Validate on blur and on submit; once a field has shown an error, re-validate on change. Error wiring: `accessibility.md` § Patterns; on failed submit focus the summary when several fields fail, the field itself when only one does.
- Preserve all input on error and failed requests; warn before discarding unsaved edits.
- Submit, input types, paste, autocomplete: `web-interface-guidelines.md` § Forms. Primary action at the end of the flow, aligned the same across forms; destructive actions visually and spatially separated.
- Long forms: sections, sticky save bar, saved drafts.

## Settings
Group by user intent, not system module; show the current value or effect beside each control. One save model: autosave with per-change confirmation, or a Save bar with dirty state and Discard. Dangerous settings in a labelled zone with confirm.

## Dashboards
Lead with the 2-4 numbers the viewer acts on; all rules in `data-dense-patterns.md`.

## Copy
`web-interface-guidelines.md` § Copy: user vocabulary, verb + object buttons, one verb per action, errors with cause and fix.

## Do not
Introduce a new visual language per screen, enlarge everything for "breathing room", hide features behind unlabelled icons, use colour as the only status signal, or replace a working dense table with cards because cards look nicer.
