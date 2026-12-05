# Layout patterns and UI architecture

Reusable screen patterns (informed by SAP Fiori floorplans, Carbon and Primer patterns) and the layers that build them. Format: **when** · structure · rules · pitfalls.

## Screen patterns
- **App shell** · persistent nav + header + content region (+ optional detail pane) · one shell for the whole app; skip link; landmark roles; content scrolls, shell does not · two competing navs, shell rebuilt per page.
- **Sidebar nav** · 5-30 destinations · grouped sections, current item marked (`aria-current`), collapsible to icons with labels in tooltips · icon-only without names, nesting > 2 levels.
- **Page header** · every page · title, short context, primary action right, secondary actions in an overflow · more than one primary button.
- **Breadcrumbs** · hierarchy ≥ 3 levels · reflect real hierarchy, current page not a link · used as the only nav.
- **Resource list** (Fiori list report) · find + act on many objects · filter toolbar, table, row → object page, bulk actions on selection, URL holds filters/sort/page · losing filters on back.
- **Worklist** · items to process · table without heavy filtering, per-row complete/delegate · burying the next action.
- **Master-detail / list-detail** · scan list while reading one item · resizable split or flexible columns; detail URL addressable; collapses to list → detail on narrow screens · detail state lost on refresh.
- **Object page** · view/edit/create one object · header (identity, status, key facts, actions) + sections/tabs + anchored nav; edit mode explicit or inline per project · 15 tabs; actions scattered per section.
- **Data management table** · bulk operational data · sticky header, sortable columns, tabular numbers, row selection, column visibility, pagination or virtualisation, density toggle · cards replacing tables, horizontal overflow clipped.
- **Filter toolbar** · narrowing lists · search + 2-5 visible filters + "more filters", active filter chips with clear-all, result count · filters that apply on every keystroke against slow APIs (debounce or Apply).
- **Search** · keyword discovery · visible field, scoped results, recent queries, empty-result help · search hidden behind an icon on desktop.
- **Form page** · data entry · single column, logical groups with headings, labels above, inline validation on blur, summary of errors on submit, sticky save bar for long forms · multi-column for unrelated fields, placeholder as label.
- **Settings section** · preferences · grouped sections with descriptions, explicit save or clear autosave feedback, destructive zone separated · mixed save models on one page.
- **Wizard** · long create flows with dependent steps · step indicator, back without data loss, review step before commit · wizard for 2 simple fields.
- **Dashboard / overview** · role overview · few KPIs with context (trend, period), cards that link to the source list, consistent chart styling · vanity metrics, 12 equal cards with no priority.
- **Activity timeline** · history/audit · reverse chronological, actor + action + object + time (relative + absolute on hover), grouping by day · unbounded load without pagination.
- **Document workspace** · editing content · readable centred column, outline/sidebar optional, autosave status · chrome louder than content.
- **Chat workspace** · AI/human conversation · see `ai-chat-patterns.md`.
- **Empty / loading / error** · every data region · empty explains + offers the first action; skeleton matches final layout; error says what failed + retry, keeps user input · spinners for whole pages, blank regions.
- **Permission-aware actions** · role-dependent UI · hide what the user can never do; disable with a reason what they could do in another state; server enforces regardless · disabled buttons with no explanation.
- **Confirmation dialog** · destructive or irreversible · name the object and consequence, verb-labelled buttons ("Delete invoice"), focus on the safe option for high-risk, undo instead of confirm when possible · "Are you sure?" + OK/Cancel.

## Eight architecture layers (responsibilities, not folders)
1. **Tokens** — design decisions (`tokens-theming.md`).
2. **Foundations / themes** — reset, base elements, theme mapping, density.
3. **Layout primitives** — stack, cluster, sidebar split, grid, page container.
4. **Accessible primitives** — headless behaviour (dialog, menu, combobox, tabs) from the project's library.
5. **Styled shared components** — button, input, badge, card, table: tokens + primitives + variants.
6. **Composites** — filter toolbar, data table with selection, page header, form section.
7. **Screen patterns** — resource list, object page, wizard: composites arranged for a workflow.
8. **Features** — domain screens: data fetching, business rules, permissions, copy.
- Map these onto the folders the project already has (`components/ui`, `components/common`, `layouts`, `composables`, `features/*`). Do not create new directories to match this list.
- Dependencies point down only: a shared component never imports a feature; domain logic (API calls, entity rules, permission checks) stays in features/composables/hooks, not in shared UI.
- Compose through slots/children, render functions/scoped slots, and composables/hooks — not through a growing list of props.

## Example: resource management
Employees, customers, products share **resource-list infrastructure**: page header, filter toolbar, data table (sorting, selection, pagination, column config), empty/error states, bulk-action bar, URL-state composable. Each domain supplies its own columns, filters, row actions, permission rules and API adapter. Shared layer knows nothing about "employee".

## Don't force one template
If a workflow doesn't fit (a scheduling board, a canvas, a kanban), build the right pattern from lower layers instead of bending the resource-list template with flags. Shared infrastructure is for genuinely shared behaviour.
