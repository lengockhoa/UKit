# Color

Colour is a role system, not a set of favourite swatches. Token mechanics (tiers, theme selectors, DTCG) live in `tokens-theming.md`; contrast floors in `accessibility.md`. Sources (UKit repo only): `docs/research/UIUX_PHASE3_SOURCES.md`.

## Palette shape
- **Neutrals carry the UI.** Text, surfaces, borders and most icons come from one gray ramp. Tint that gray toward the brand hue (cool brand → cool gray, warm brand → warm gray) or keep it pure; do not mix a warm and a cool gray in one view.
- **One brand accent** for primary action, selection, links and focus. **Semantic roles** (danger, warning, success, info) are separate ramps used only for meaning. Decorative "accent" hues (tags, avatars) never imply status.
- Think in hue, chroma, lightness: lightness drives contrast and hierarchy, chroma loudness, hue meaning. HSL lightness is not perceptual (yellow vs blue at equal L), so generate or check ramps in OKLCH/LCH.
- Same step number = similar lightness across all hues, so `danger-text` and `success-text` pass on the same surfaces.

## Functional steps → semantic tokens
A 12-ish step ramp per hue, each band with a job (Radix-style):

| Band | Job | Token examples |
|---|---|---|
| 1-2 | app and subtle backgrounds | `surface-base`, `surface-subtle` |
| 3-5 | component fill: rest / hover / pressed-selected | `accent-bg-subtle`, `-hover`, `-selected` |
| 6-8 | borders: divider / control / strong + focus | `border-subtle`, `border-control`, `focus-ring` |
| 9-10 | solid fill + its hover | `action-bg`, `action-bg-hover` |
| 11-12 | low / high contrast text | `text-muted`, `text-primary` |

- Pair every solid with its foreground token (`action-bg` + `on-action`). Some light hues (yellow, amber, lime) need dark text on the solid; decide per hue, never assume white.
- Alpha steps suit overlays and tints that must sit on varied surfaces; opaque steps are easier to verify. Compute contrast on the composited colour.
- States move along the ramp: hover about half to one step, selected one, pressed two (Carbon uses this rhythm). Do not invent per-component hover colours.

## Salience budget
- One dominant accent per view: the primary action or the current selection, not both shouting. Secondary actions are neutral; tertiary are text-only.
- Spend status colour where it changes a decision (error row, overdue date), not on every badge.
- Chroma is the loudness knob: low on large areas, full only on small solids.
- **Muted is not faint.** Secondary text is a lower step, still ≥4.5:1 on its real surface. Use weight, size and position for hierarchy before dropping contrast.

## Dark theme = remap
- Swap the ramps, do not invert values. Elevation rises with lightness (Carbon dark layers step to lighter grays); shadows barely read.
- Lower chroma on large surfaces and status fills; saturated light-mode solids glow on dark. Tinted grays can clash with colourful UI in dark mode: test before tinting.
- Re-measure every pair; a pair that passes in light says nothing about dark.

## Brand preservation
- Keep the brand hue for the logo and the one primary accent. Fix the supporting palette around it: neutrals, state steps, text-on-tint.
- Brand solid fails as text or as a thin border? Use a darker step of the same hue for text/links and keep the original for fills. Record the split in DESIGN.md.
- Never shift the brand hue to pass contrast without owner approval; adjust lightness of the supporting tokens instead.

## Contrast for real pairs
Measure what users actually see, per theme:
- body, muted and placeholder text on base, subtle and raised surfaces
- text on tint (selected row, info banner, badge), text on solid (`on-action`), link vs surrounding text (3:1 if not underlined, plus a non-colour cue)
- control boundary, focus ring vs its adjacent colour (inside or outside the control), selected/checked indicator vs its neighbour: 3:1
- hover must not drop below the rest-state contrast; disabled is exempt but should still read as present
- WCAG 2.2 ratios are the requirement and are not rounded (4.49 fails). APCA (e.g. Radix's Lc guarantees for text steps) is informative only; never report APCA in place of WCAG.

## Status never colour-only
Errors, required, validity, chart series, diff add/remove and selection carry a second cue: icon, text, shape, underline, pattern or position. Red/green and blue/purple pairs vary by viewer; colour-vision differences mean no palette is comfortable for everyone. Say "checked pairs and non-colour cues", never "colour-blind safe" without testing a simulator.

## Modern CSS color, when it earns it
- `oklch()` and `color-mix()` are Baseline widely available (since May 2023). Relative colour (`oklch(from var(--x) calc(l + .1) c h)`) is newer and partially varied: guard it with `@supports` testing a concrete colour, plus a static fallback.
- Use them for derived tints, hover steps and perceptually even ramps when that removes hand-maintained values. Mix in `oklab` (default) for even blends, `oklch` to avoid gray mid-points.
- Never migrate a working hex/HSL token file to OKLCH for its own sake; tokens only, never feature code; check the browser target first (`uiux.mjs context` shows browserslist). P3 values need an sRGB fallback.

## Diagnose → fix
| Symptom | Fix |
|---|---|
| Screen feels loud | cut accent to one role per view; lower chroma on large fills |
| Muted text unreadable | move to the next darker/lighter text step; keep ≥4.5:1 |
| Status hard to tell apart | add icon/label; equalise lightness steps across status hues |
| Dark mode glows / looks dirty | lower chroma; elevate by lightness, not shadow; drop gray tint |
| Brand fails as link text | darker step of brand hue for text, original for fills |
| Hover/selected invisible | move one ramp step; selected adds a non-colour cue (check, bar) |
| Badge text on tint fails | text step 11-12 of the same hue on step 3-4 tint |
| Many near-duplicate grays | collapse to the ramp; map each usage to a band role |

## Verify
1. Token pass: list every fg/bg pair the change introduces (incl. hover, focus, selected, disabled, text-on-tint) per theme and compute WCAG ratios from token values.
2. `node .claude/ukit/uiux/uiux.mjs verify --url <localhost> --theme light|dark` for computed contrast findings (plus palette facts where the helper reports them); text over images/gradients comes back unknown: check by hand.
3. Manual: hover, focus, selected and error states in both themes; forced-colors if the audience needs it; grayscale glance to confirm status survives without hue.
4. Report which pairs were measured and which were not.
