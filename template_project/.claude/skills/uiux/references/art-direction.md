# Art direction (persuade / experience mode)

Primary approach for greenfield surfaces, marketing pages, landing pages, portfolios and brand-led work, and for an approved redesign where the visual axis is genuinely free. If an established design system or brand exists, it wins (see `design-system.md`); this module then only helps with composition and copy inside it.

## Pick the mode from the surface, not the company

| Mode | Surface | Ambition looks like |
|---|---|---|
| Persuade | marketing, landing, pricing | one strong idea, confident hierarchy, a clear single action |
| Experience | portfolio, campaign, editorial | atmosphere and pacing |
| Read | docs, articles | measure, rhythm, restraint |
| Operate | app, admin | precision (use `product-ui.md` instead) |

Bold choices belong to Persuade and Experience. A product screen inside a marketing site still follows Operate.

## Ground it in the subject

If the request does not name them, propose and state: the subject, the audience, and the one job the page must do. Distinctive choices come from the subject's own world (its materials, vocabulary, artefacts, places), not from a style label.

Before choosing direction, list: 5+ words from the domain, 5+ colours that naturally belong to that world, one signature element only this product could have, and three obvious defaults you will avoid. Test: hide the product name; could this page belong to any other company? If yes, revise.

## Plan template (write it before coding)

```
Subject / audience / job:
Colours (4-6, named, with roles):   e.g. ink #1B1F24 text · paper #F6F4EF ground · signal #D9480F action · ...
Type roles:                         display / body / data-or-label (families, weights, sizes)
Layout (one line + ASCII):
  [ nav                         ]
  [ headline + one line + CTA | visual ]
  [ proof strip               ]
Alignment & spacing rule:           e.g. 12-col grid, 8px unit, one left edge
One memorable element:
Principles (3 max):
```

Then review the plan against the check: "what would I produce for any similar prompt?" Replace those parts, keep the parts that came from the subject. Finally remove one accessory before shipping (an extra badge, divider, gradient, icon row).

## Spend boldness once

One memorable element (a type treatment, a unique layout move, a single illustration idea, one orchestrated entrance). Everything else is quiet and consistent. One composed moment beats fade-up on every section.

## Generated-look tells

Wrong only when chosen by default, never banned when the brief asks for them:
- warm cream ground + serif display + terracotta accent;
- near-black ground + single acid accent;
- broadsheet hairlines and mono labels everywhere;
- identical rounded cards with one soft shadow in a three-column row;
- template chrome: all-caps eyebrow above every heading, middle-dot meta lines, trailing arrows on every link, numbered sections that are not a sequence;
- purple/indigo gradients, glass blur, oversized hero text, stock-photo people, lorem or invented numbers.
Swapping one default for another (purple for sage) is still a default. A decorative treatment (grain, blur, shadow style) applies to the whole surface or to none of it.

## Craft floor (applies even when bold)

- Body text 4.5:1 contrast, large text 3:1; visible focus; usable at 320px width; honours `prefers-reduced-motion`.
- Type: body measure about 65-75 characters, more space above a heading than below, tabular numerals for figures.
- All colours, fonts and spacing through tokens defined once at the root.
- Hero at about 1280x800 shows headline, one supporting sentence and the primary action without scrolling.
- Cap container width on very wide screens; use `overflow-x: clip` rather than `hidden` or `100vw` tricks; flex/grid children that hold long text get `min-width: 0`.
- Every visual renders at every target width; no empty grounds on mobile.

## Content honesty and copy

- Never invent facts: no made-up metrics, testimonials, customer logos or awards. Missing material becomes a clearly labelled placeholder slot.
- Copy is design: user vocabulary, verb plus object CTAs, one verb through a flow, errors with cause and fix.
- Numbered markers and structural devices must encode real information.
- Charts and figures computed from real data only.

## Licensing and trademark

Learn principles from sites and design systems; never clone another company's layout, illustrations, logo, wordmark or distinctive trade dress. Do not paste third-party copy, fonts or images without a licence; prefer system or already-licensed fonts, and note any new asset's licence in the task.

## Do not

Run a style randomiser for variety, mandate hover lift or entrance animation on every element, or overwrite an existing brand with a new look without an explicit redesign decision.
