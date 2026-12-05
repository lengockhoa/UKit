# Critique and polish

Use after the first working build, and for `audit` and `polish` requests. Advice only: the main agent decides. A critique is an input to the work, never a gate and never an approval loop.

## Evaluation dimensions

1. Task fit: can the user complete the real workflow quickly, with the primary action obvious?
2. Information hierarchy: what is read first, second, third; is it the right order?
3. Consistency with the project's system: tokens, components, density, depth, copy tone.
4. States: loading, empty, error, success, disabled, permission, long content, offline.
5. Accessibility: contrast, focus, keyboard, names, targets, live regions, reduced motion.
6. Responsive behaviour: 320, tablet, desktop, wide; no overflow; priorities per breakpoint.
7. Interaction and motion: purpose, duration, no blocked input.
8. Copy: clarity, vocabulary, verbs, error quality.
9. Visual craft: alignment, spacing rhythm, type scale, radii and edges, icon weight, colour restraint.
10. Performance perception: layout shift, skeletons, perceived latency.
11. Code health: reuse, no magic values, dead code removed, behaviour preserved.

## Rendered review — 10 perspectives
Done on a render with realistic content: long and Vietnamese text, real data volume, empty/loading/error/restricted states, the actual target viewports. One short note per perspective:
1. **First impression** — what the screen is for, read in ~5 seconds.
2. **Hierarchy** — where the eye lands first, second, third; is that the task order?
3. **Colour** — roles consistent, one accent, status carried beyond hue (`color.md`).
4. **Spacing/density** — grouping visible, no wasted bands (`visual-craft.md` § Spatial intelligence).
5. **Typography** — sizes within the scale, weights for roles, figures tabular.
6. **Alignment** — shared edges, optical centring, consistent control heights.
7. **Information** — the completeness inventory still holds (`product-ui.md` § Information completeness).
8. **Workflow** — frequent path steps, same or fewer than before.
9. **Engineering** — reuse, tokens, semantic HTML, nothing orphaned.
10. **Performance** — `perf` deltas vs baseline (`verification.md` § Performance evidence).
Record with `review record --run <runId> ... --perspectives <file.json>` (keys: `firstImpression`, `hierarchy`, `color`, `spacing`, `typography`, `alignment`, `information`, `workflow`, `engineering`, `performance`). Notes are subjective observations kept apart from measured defects (which become findings below); never claim an aesthetic score.

## Objective vs subjective

- **Objective** (measurable, can block "done"): contrast below threshold, missing name/label, target under 24px, focus invisible or obscured, horizontal overflow, console errors, layout shift, broken state, keyboard trap, missing `lang`, text clipped.
- **Subjective** (taste, advisory only, never blocks): preference between two sound layouts, "feels busy", colour mood, whitespace judgement without a defect. Report with reasoning; accept the owner's or design system's choice.
- A claim needs evidence: a measurement, a screenshot path, a DOM selector, a code line. Without it, label it a suspicion.

## Finding format

```
[S1|S2|S3|S4] <title>
Location: <file:line | route | selector>
Evidence: <measurement, run id/screenshot path, quote of the markup>
Before -> After: <what it is now -> exact proposed change in the project's styling system>
Why: <user impact>
Rejected alternatives: <what else was considered and why not>
```
Severity: S1 blocks a task or fails an a11y floor; S2 serious usability/consistency defect; S3 moderate; S4 polish. Close with a list of **unverified checks** (what could not be run or seen, and why) and a verdict: needs changes / acceptable / no defects found among checked items. State "Not reviewed: <area> (reason)" for skipped categories.

## Polish checklist (refinement keeps the current identity)

Refinement leaves the incumbent look and out-of-scope areas untouched; redesign replaces the world; never half-polish a look you plan to discard.
- Alignment on a shared grid; consistent gaps between like elements; more space above headings than below.
- Concentric radii (outer = inner + padding); uniform radius per component class.
- Icon stroke weight matches adjacent text; icons use `currentColor`; outline default, filled for active; optical alignment with text baseline.
- Text: tabular figures, prose measure per `typography-density.md`, `text-wrap: balance` on short headings where supported, no widows in key headings.
- Edge definition on images: a 1px outline at about 10% black or white instead of a tinted grey.
- Borders vs shadows follow the one depth strategy; no stacked shadows plus borders plus gradients.
- Hover/active/focus/disabled all present and distinct; selection and caret colours themed; scrollbars not jarring.
- Hit areas ≥24px; label and control share one target.
- Transitions: right easing and duration per `interaction-motion.md`; nothing animates that is used constantly.
- No layout shift when content loads or state changes; stable dimensions for dynamic counters and buttons.
- Copy proofread; Vietnamese diacritics render; placeholders and test text gone.
- Dark theme checked separately; no pure-black-on-white harshness unless the system has it.

## Bounded cycles and stop rule

- Cycles: light 1, standard 2, deep 3. Each cycle = capture, list findings, fix objective ones, re-capture.
- Continue only while the count (or severity) of objective findings keeps shrinking. If a cycle does not reduce them, stop and report what remains and why.
- Subjective points never trigger another cycle. Record accepted ones as decisions if they matter later.
- `node .claude/ukit/uiux/uiux.mjs critique --depth <d> --runs <before,after>` summarises the objective delta between runs.

## Advisors

A vision analyst or Sol may be asked for an independent view when the direction is uncertain or the change is risky. Their findings are inputs: adopt, adapt or decline with evidence and record the outcome. They hold no approval authority, and their silence is not a pass.

## Reporting honesty

Separate what was measured, what was seen in screenshots, and what was only read in code. Do not call a screen "polished" or "accessible" on code reading alone.
