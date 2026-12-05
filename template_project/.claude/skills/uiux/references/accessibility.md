# Accessibility (WCAG 2.2 AA floor)

Accessibility ranks above style, consistency and novelty. Prefer native semantics first; ARIA only to fill gaps. Automated scans catch a minority of problems: a clean scan is a smoke test, not compliance.

## Checklist by outcome

| Area | Requirement |
|---|---|
| Contrast | text 4.5:1; large text (>=24px, or >=19px bold) 3:1; UI component boundaries, icons and focus indicators 3:1. WCAG 2.x ratio is the floor; APCA is advisory only |
| Colour alone | status, errors, required, links in text, chart series never conveyed by colour only; add icon, text, pattern |
| Target size | 24x24 CSS px minimum (WCAG 2.2); 44x44 recommended for touch-primary; enlarge the hit area with padding when the visual is smaller; hit areas do not overlap |
| Focus visible | every interactive element shows a clear `:focus-visible` indicator (>=2px, 3:1); never `outline: none` without a replacement |
| Focus not obscured | sticky headers/footers/cookie bars must not cover the focused element; use `scroll-margin`/`scroll-padding` |
| Keyboard | every function reachable and operable by keyboard, logical order matching visual order, no traps, visible skip link on pages with repeated navigation |
| Names and roles | each control has an accessible name (visible label, `aria-label` only for icon-only); name contains the visible text; correct role/state/value |
| Dialogs | focus moves in on open, trapped inside, Escape closes, focus returns to the trigger on close, background inert, dialog has a title |
| Live updates | toasts, validation, async results and streaming content announced via polite live regions (`role="status"`); `assertive`/`alert` only for errors needing immediate action |
| Motion | honour `prefers-reduced-motion`; no flashing over 3 times per second; pause control for autoplay over 5s |
| Reflow and zoom | usable at 320px width and at 200% zoom with no two-direction scrolling; never disable pinch-zoom; text resizable to 200% |
| Text spacing | layout survives increased line/letter/word spacing without clipping |
| Language | `lang` on `<html>` and on foreign-language passages; page `<title>` unique per route |
| Forms | labels programmatically tied, errors identified in text and linked, `autocomplete` on personal data, no redundant re-entry, no cognitive-test-only authentication |
| Drag | drag operations have a single-pointer or keyboard alternative |
| Media | captions/transcripts for meaningful audio/video; meaningful images have alt, decorative images `alt=""` |
| Headings and landmarks | one `h1`, no skipped levels, `main`/`nav`/`header` landmarks, lists as lists, tables with header cells and captions where needed |

## Patterns

- Buttons are `<button>`, navigation is `<a href>`. A `div` with a click handler is a bug.
- Icon-only buttons: `aria-label` plus tooltip; tooltips also appear on focus and are dismissible.
- Custom widgets (combobox, tabs, menu, tree): follow the WAI-ARIA Authoring Practices keyboard model (arrows within, Tab leaves, Home/End, type-ahead where relevant) or use the project's accessible primitive.
- Disabled controls: prefer `aria-disabled` plus an explanation when the reason matters; truly disabled elements drop out of tab order.
- Error flow: summary at the top with links to fields; focus moves to it (or to the field when only one fails); each field gets `aria-invalid` and `aria-describedby`.
- Required: `required` or `aria-required`, visibly indicated in text.
- Streaming and progress: a single polite region that announces completion or meaningful milestones, not every token.

## Verification layers

1. **Static**: lint rules for a11y if the project has them; check markup for labels, roles, heading order, alt text.
2. **Automated DOM**: `verify` reports objective findings (names, contrast where computable, target sizes, focus order). Pinned axe-core or pa11y runs are fine if the project already uses them or the owner approves; do not add them silently.
3. **Manual keyboard pass** (use `verify --keyboard` for the objective part, then think through it):
   - Tab through the whole screen from the top: order, visible focus, no traps, nothing skipped, nothing unreachable.
   - Operate every control with Enter/Space/arrows; Escape closes layers; focus returns.
   - Open and close each dialog/menu/popover; trigger errors; confirm focus lands sensibly.
4. **Screen reader pass** (when available, otherwise state it was not done): headings list, landmarks, form labels and errors, dynamic announcements, tables, icon buttons. Typical pairs: VoiceOver with Safari, NVDA with Firefox/Chrome.
5. **Visual**: 200% zoom, 320px width, high-contrast/forced-colors, dark theme, reduced motion.

Severity: Critical (blocks a task for some users), Serious (major difficulty), Moderate (workaround exists), Minor (polish). Fix Critical and Serious in scope; list the rest.

## Reporting honesty

Say exactly which layers ran. "No automated violations" never reads as "accessible". If the screen reader or keyboard pass was not performed, list it under unverified checks.
