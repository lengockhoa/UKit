# Web interface guidelines (review checklist)

UKit's own condensed checklist for web UI, used for building and reviewing. Each line is a rule you can check on the render or the code.

## Forms and inputs
- Every input has a label sharing its hit target (clicking the label focuses the control). Placeholder is never the label.
- Correct `type`, `inputmode`, `autocomplete`, `name`; spellcheck/autocapitalise off for emails, codes, usernames. Mobile input font size at least 16px (prevents iOS zoom).
- Never block paste. Password-manager and one-time-code friendly (`autocomplete="current-password"`, `one-time-code`).
- Submit stays enabled until the request starts; during it show busy and ignore repeats; on failure re-enable and keep input.
- Inline errors beside the field; failed-submit focus per `product-ui.md` § Forms. Warn on unsaved changes (navigation and tab close).
- Checkboxes/radios: label and control are one target without dead gaps. Use native `<select>` unless a searchable combobox is needed, and give native selects explicit colours in dark mode.

## URL and navigation state
- State a user would want to share or restore (filters, sort, tab, page, selected record, search) lives in the URL; refresh and back work.
- Navigation is `<a href>` (middle-click, copy link work); `div` or button click handlers do not navigate.
- Deep links to a record open it directly; unknown IDs show a proper not-found state.

## Copy and UX writing
- User vocabulary over system names; sentence case unless the brand differs; consistent terms.
- Buttons: verb plus object; the same verb for the same action everywhere ("Publish" then "Published").
- Errors: what happened, why if known, how to fix; no blame, no "Oops", no raw codes alone.
- Empty states tell what belongs here and offer the next action. Confirmation copy names the thing being affected.
- Active voice, short, front-load the important word. Truncate with ellipsis and expose the full value via tooltip or detail.

## Numbers, dates, localisation, long text
- Format with `Intl` (numbers, currency, dates, relative time, plurals) using the user's locale; never hand-concatenate. Right-align figures, tabular numerals.
- Support Vietnamese and other diacritics: fonts with full glyph coverage, no clipped ascenders, `line-height` at least 1.4 for body.
- Layouts survive text 30-40% longer than English and very long unbroken strings: `min-width: 0` on flex/grid children, `overflow-wrap: anywhere`, truncation with a tooltip, clamped lines where appropriate.
- Test with empty, one, many, and extremely long user content.
- RTL: use logical properties (`margin-inline`, `inset-inline`); mirror directional icons, check charts and carousels.

## States (design all of them)
Loading (skeleton mirroring layout) · empty (first-use vs no-results) · sparse · dense · partial · error (recoverable, with retry) · offline/slow · permission-denied (explain and offer a route) · read-only (visibly read-only, not just disabled) · disabled (explain why when not obvious) · success (confirm outcome, next step) · stale/updating.
Status is never colour only. Do not hide controls the user lacks permission for without a reason when discoverability matters; show them disabled with explanation, or omit when truly irrelevant.

## Destructive actions
- Confirm with a dialog that names the object and the consequence, with the action verb as the button label ("Delete 3 invoices"), cancel as the default focus; or offer undo with a toast (preferred when reversible, keep 5-10s with accessible controls).
- Irreversible and high-impact actions may require typing the resource name; never require a made-up phrase for ordinary deletes.
- Separate destructive controls from primary ones.

## Search, filter, sort, pagination
- Search debounced (about 250-300ms), keeps text on error, shows result count and a clear control; no results state suggests a fix.
- Active filters visible and individually removable; clear-all; preserved in URL.
- Sort direction visible and announced; stable sort.
- Pagination shows range and total; page size choice for tables; infinite scroll only when position and footer access are handled and the end is announced.

## Large datasets
Virtualise lists beyond a few hundred rows (keep keyboard navigation and accessible row counts via `aria-rowcount`/`aria-rowindex`); server-side pagination/filter for thousands; do not render everything to show a count. Preserve scroll position on back navigation. Images: `visual-craft.md` § Images.

## Dark mode and theming
- Set `color-scheme` on `:root` so native controls, scrollbars and form fields follow the theme; set `<meta name="theme-color">` per theme.
- Re-check contrast in both themes; do not invert blindly. Respect `prefers-color-scheme` as the default, allow explicit override persisted.
- Theme the browser-drawn bits too: text selection, caret colour, scrollbars, focus ring, `accent-color`.

## Interaction polish
- Hit areas at least 24px (44px touch). `touch-action: manipulation` to avoid double-tap delay; control `overscroll-behavior` inside modals/drawers.
- Hover is enhancement only; `:focus-visible` for keyboard ring.
- Scrollable regions stay keyboard-focusable; anchors account for sticky headers (`scroll-margin-top`).
- Do not disable zoom. Respect safe-area insets on notched devices.
- Links that look like buttons and buttons that look like links must still be the right element.

## Performance-related UI
No layout shift on load; fonts with `font-display: swap` and fallback metrics; avoid large blocking images above the fold; do not animate layout properties; defer offscreen work. Measure rather than guess when claiming improvement.
