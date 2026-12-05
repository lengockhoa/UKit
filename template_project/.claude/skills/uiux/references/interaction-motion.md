# Interaction and motion

Motion explains change and confirms input. It is never decoration, and never the only feedback channel.

## Should it animate? (decide first)

| Frequency of the action | Motion |
|---|---|
| Repeated 100+ times a day (shortcuts, command palette, row selection, tab switches in dense tools) | none or instant (<=80ms colour change) |
| Several times a session (menus, dropdowns, toasts, dialogs) | short standard motion |
| Occasional (onboarding, first success, empty-state arrival) | may be more expressive |
| Rare (celebration, brand moment) | allowed, one per flow |

Also skip animation when: users are in operate mode on large data screens, the change is already obvious, or it would delay a next input.

## Durations

| Element | Duration |
|---|---|
| Press / hover / colour | 100-160ms |
| Tooltip, small popover | 125-200ms |
| Dropdown, menu, select | 150-250ms |
| Modal, drawer, sheet | 200-400ms (500 max for large) |
| Page-level or layout shift | under 300ms |
Exits are quicker and softer than enters (about 60-80% of enter time). Anything over 300ms in routine UI feels slow.

## Easing

- Enter and exit (things appearing/leaving): strong ease-out, e.g. `cubic-bezier(0.23, 1, 0.32, 1)`.
- Movement of an element already on screen: ease-in-out.
- Hover and colour changes: plain `ease`.
- Constant motion (spinners, progress): linear.
- Never ease-in for UI response; it feels laggy.
- Use the project's motion tokens; if none, define one house ease-out and reuse it. Siblings share duration and easing; only delay varies.

## Feedback and origin

- Press feedback: `transform: scale(0.97)` on active (stay within 0.95-0.98, never lower).
- Never animate from `scale(0)`; start from about 0.95 plus opacity 0.
- Popovers, menus and tooltips grow from their trigger (`transform-origin` at the anchor). Modals stay centred.
- Tooltips: first one waits briefly (about 300-500ms); neighbours opened right after appear instantly with no animation.
- Stagger (30-120ms per item) only for infrequent entrances, capped at a handful of items.
- Asymmetric timing: slow where the user is deciding (hold-to-confirm), fast where the system answers.
- Use CSS transitions for anything interruptible or rapidly retriggered (they retarget); keyframes for one-shot sequences.
- Animate `transform` and `opacity`; avoid animating layout properties (width, height, top) on large trees. Do not leave `will-change` on permanently.

## Reduced motion (always)

```css
@media (prefers-reduced-motion: reduce) {
  /* replace movement with opacity/instant change; keep state cues */
}
```
Remove parallax, large translations, auto-playing loops and bouncing; keep fades and colour/shape cues so state changes remain visible. Autoplaying motion longer than 5s needs a pause control.

## Never block input

Interface stays interactive during any animation: no `pointer-events: none` wall for the length of a transition, no waiting for an exit animation before the next action registers, no focus loss. Route transitions must not delay content.

## Loading feedback timing

- Under ~150ms: show nothing; flashing a spinner is worse.
- 150ms-1s: a subtle inline indicator or button busy state; delay showing it by about 150ms and keep it visible at least ~400ms once shown to avoid flicker.
- Over ~1s, content regions: skeleton that mirrors the final layout (same row heights, widths) rather than a centred spinner.
- Over ~10s or unknown: determinate progress or steps with what is happening, and a cancel path.
- Spinners for small actions (button, inline); skeletons for content regions; progress bars for measurable work.

## Optimistic UI

Use for low-risk, high-success actions (toggle, reorder, like, rename): apply instantly, reconcile on response, roll back with a visible message and the original value on failure. Not for payments, destructive actions, permission changes or anything the user must see confirmed server-side.

## Touch and hover

Hover effects are enhancements; gate them with `@media (hover: hover)`. Every hover-revealed control must be reachable by focus and on touch. Drag and gesture interactions always have a click or keyboard alternative.

## Review method

Replay animations at reduced speed (about 10%) to see layering and origin errors; walk every state transition (loading to loaded, open to closed, error to retry); check the next day with fresh eyes if time allows.
