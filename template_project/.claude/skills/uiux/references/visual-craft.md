# Visual craft

Craft rules that make a screen read clearly, applied inside the project's existing language. Gestalt vocabulary: proximity (near = related), similarity (alike = same kind), common region (a shared bounded area groups), continuity (aligned items read as one line).

## Hierarchy and alignment
- One focal point per view: the primary task or data. Everything else steps down by size, weight, colour role or position; three emphasis levels are usually enough.
- Order content by user priority, not data-model order; group by task, label groups with the user's nouns.
- Shared left edges across header, filters, table and form on one column grid and spacing unit. Avoid centred multi-line body text.
- Optical alignment: align text baselines and glyph centres, not bounding boxes; nudge play/arrow icons and round shapes; align text to the inner edge of padding.

## Taste diagnosis
| Symptom on the render | Cause / principle | Fix |
|---|---|---|
| Composition leans or one side is empty | unbalanced visual weight | redistribute by grid columns; anchor heavy elements to the reading start |
| Two things shout | competing focal points | keep one primary; demote the other by weight/colour role, not size alone |
| Screen feels loud | excess saturation | `color.md` § Salience budget |
| Colours feel unrelated | hues/steps not from one ramp | map to role tokens; `color.md` § Palette shape |
| Harsh (pure black on white, heavy rules) or washed out | contrast extremes | near-black text step, ≥4.5:1 floor, lighter dividers |
| Type feels off for the product | display/expressive type in an operate UI | productive set, fixed sizes (`typography-density.md`) |
| Same-role items look different | inconsistent visual weight | one weight, size and colour per role |
| Icon sits low in its button, numbers jitter, circles look small | optical misalignment | centre by glyph, `tabular-nums`, round shapes ~1-2px larger |
| Gaps look random | spacing not expressing grouping | internal ≤ external; snap to the scale |
| Cramped or sparse | wrong density for the job | § Spatial intelligence |
| Boxes inside boxes | border + background + shadow stacked | one boundary per region (common region needs only one cue) |
| Eye wanders, nothing leads | no clear focal point | strongest contrast on the primary data/action only |
| Icons look mismatched | mixed families, sizes or strokes | one family, scale 16/20/24 matched to text, one stroke |
| Busy, noisy | clutter: redundant labels, dividers, badges | remove what repeats information; group by proximity |
| Looks generated | hero + three cards + gradient, emoji, centred everything | build from the workflow and the product's own content |
| Image feels wrong | poor crop or subject placement | § Images |
| Primary and secondary actions compete | weak action hierarchy | one solid primary; secondary neutral; tertiary text-only |

## Spatial intelligence
Judge density on a render at about 1440×900 with realistic data, not by feel:
- **Wasteful**: empty band > ~15% of viewport height in an operational screen; a list showing < 8-10 rows above the fold; hero-size headings.
- **Spacious**: right for marketing/onboarding; wrong for repeated work.
- **Comfortable**: groups read at a glance, label-to-control gap clearly smaller than gap between groups.
- **Compact** (good dense): many rows visible, still ≥24px targets, metadata ≥12px, body ≥13-14px, row separation visible.
- **Crowded**: equal gaps everywhere so groups dissolve, text < 12px, targets < 24px, labels collide or truncate without recourse.
Rule: space inside a group ≤ space between groups (padding ≤ outer margin). More space above a heading than below. Values: `typography-density.md` § Spacing scale, § Density modes.

## Colour and depth
- Colour roles, salience and contrast pairs: `color.md`. Avoid more than three surface levels on one screen.
- One depth strategy per product: borders (dense, flat UIs) or shadows (layered UIs); mix only for true overlays (menus, dialogs) above a bordered page. Dark themes elevate by lightness, not shadow (`color.md` § Dark theme); no blur-heavy effects in dense UI. Dividers sparingly: spacing or a surface shift often separates better than a line.

## Icons
One family, one stroke weight, sizes from a scale matched to adjacent text. Icon-only buttons need an accessible name and a tooltip; navigation icons supplement labels, they do not replace them.

## Images and visual assets
- Composition: subject on a deliberate point, room in the direction it faces; crop to the aspect the slot needs (`aspect-ratio` + `object-fit: cover` + `object-position` on the subject). Colour temperature fits the brand ramp; one illustration style, stroke and palette across the product.
- Text over images: a scrim or gradient overlay and a contrast check on the darkest/lightest region behind the text (the helper reports it unknown — check by hand).
- Operational UIs carry no decorative imagery; no placeholder or stock images in production.
- Delivery: `<picture>` with AVIF/WebP `<source type>` and a JPEG/PNG `<img>` fallback; `srcset` (w descriptors) + `sizes`; `width`/`height` (or `aspect-ratio`) to prevent layout shift; `loading="lazy"` below the fold only — never on the LCP image, which gets `fetchpriority="high"`.
- `alt` states meaning in context (or the action for a linked image); decorative images `alt=""`.

## Toolbars
Group by purpose (create · filter/view · bulk · overflow), separated by space or a divider; most-used nearest the content; one control height across the group.

## Feedback and disclosure
- Every action acknowledges: pressed state, progress for > ~1s, result, error with recovery, placed near the cause (timings: `interaction-motion.md`).
- Progressive disclosure: rules in `product-ui.md` § Information completeness.
- Empty states explain why (first use, no results, no permission) and offer the next action; no decorative illustration pushing the action below the fold in operational apps.

## Elsewhere
Forms and tables: `product-ui.md`. Charts: `data-dense-patterns.md` (load the `dataviz` skill if installed). Responsive priorities: `layout-patterns.md` and `data-dense-patterns.md` § Responsive.

## Decoration test
Before adding a gradient, illustration, animation, badge, shadow or extra colour, ask: does it aid **comprehension, navigation, brand recognition or feedback**? If none, drop it. If yes, apply it consistently wherever the same condition holds.

## Redesigns
Start from real references: the current screen (before capture), the owner's screenshots/links, a named entry in `design-references.md`. Never from a blank aesthetic.
