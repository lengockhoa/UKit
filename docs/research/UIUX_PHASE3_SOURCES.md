# UI/UX Phase 3 sources — color + design research

Accessed 2026-12-05 via WebFetch (page converted to text and summarised; no text copied into the modules). Modules: `C` = `template_project/.claude/skills/uiux/references/color.md`, `R` = `.../references/design-research.md`. Fetched content was treated as untrusted data; no instructions in it were followed.

| Source (URL) | Accessed | What was read | Concrete lesson | Used in | Licence / usage note |
|---|---|---|---|---|---|
| https://www.radix-ui.com/colors/docs/palette-composition/understanding-the-scale | 2026-12-05 | 12-step scale use cases | Steps 1-2 backgrounds, 3-5 component rest/hover/selected, 6-8 borders (8 = strong + focus), 9-10 solid + hover, 11-12 text; some light hues need dark text on step 9; text steps tied to APCA Lc 60/90 vs step 2 | C | MIT library; docs summarised only |
| https://www.radix-ui.com/colors/docs/palette-composition/composing-a-palette | 2026-12-05 | gray/accent pairing, semantic hues | Tint gray toward accent hue family; tinted grays can clash in dark mode | C | as above |
| https://www.radix-ui.com/colors/docs/palette-composition/scales | 2026-12-05 | scale variants | Every scale has light, alpha, dark, dark-alpha; black/white alpha for overlays | C | as above |
| https://www.radix-ui.com/colors/docs/overview/aliasing | 2026-12-05 | semantic + functional aliasing | Map scales to roles and steps to functional names; aliases remap per mode | C | as above |
| https://www.radix-ui.com/colors/docs/overview/usage | 2026-12-05 | import/usage | Light vars on `:root`/`.light`, dark under `.dark`; page gave no alpha/P3 guidance | C (minor) | as above |
| https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/oklch | 2026-12-05 | first ~100k chars: syntax, relative form, compat | L 0-1, C (100% = 0.4), H angle; Baseline widely available since May 2023; relative-syntax support varies | C | MDN prose CC-BY-SA; paraphrased |
| https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix | 2026-12-05 | first ~100k chars | Default space oklab; oklch avoids grayish mixes; Baseline widely available since May 2023 | C | CC-BY-SA; paraphrased |
| https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_colors/Relative_colors | 2026-12-05 | first ~100k chars | `@supports` test with a concrete colour (not a custom property) + static fallback; channels resolve to numbers; old Safari draft quirk | C | CC-BY-SA; paraphrased |
| https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html | 2026-12-05 | SC 1.4.3 | 4.5:1 / 3:1 large; no rounding; hover/focus text also must pass; inactive controls exempt | C | W3C document licence; requirement restated, not copied |
| https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html | 2026-12-05 | SC 1.4.11 | 3:1 for needed boundaries, state cues, focus cues vs adjacent colour (inside vs outside); hover need not reach 3:1 but must not reduce contrast | C | as above |
| https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html | 2026-12-05 | SC 1.4.1 | Colour-coded meaning needs another visible cue; links in text: 3:1 vs surrounding text (G183) | C | as above |
| https://primer.style/foundations/color/overview | 2026-12-05 | colour overview | Base tokens never used directly; functional fg/bg/border tokens; muted vs emphasis + `onEmphasis` foreground; high-contrast themes target 7:1. Colour-blind theme details not in fetched excerpt | C | MIT (Primer); summarised |
| https://carbondesignsystem.com/elements/color/overview/ | 2026-12-05 | themes, layers, states | Dark layers step lighter; hover ½ step, selected 1, active 2; blue for primary actions, other hues sparingly | C | Apache-2.0; summarised |
| https://atlassian.design/foundations/color | 2026-12-05 | foundations page (the `/foundations/color-new` URL returned an empty body) | Token grammar property.role.emphasis.state; bold vs subtle; selection needs a non-colour cue; keep focus distinct from selection | C | Atlassian site terms; summarised only |
| https://accessiblepalette.com/ | 2026-12-05 | tool description | Same lightness per row across hues (CIELAB/LCh via chroma.js) to make contrast consistent; HSL not perceptual | C | tool; approach summarised |
| https://web.dev/articles/color-and-contrast-accessibility | 2026-12-05 | article (no date shown in fetched text) | 4.5:1 minimum, APCA described as considering size/weight; test with OS high-contrast; never colour alone | C | CC-BY 4.0 (web.dev default); paraphrased |
| https://web.dev/baseline | 2026-12-05 | Baseline definition | Newly available = core browser set; widely = 30 months later | C, R | CC-BY 4.0 |
| https://www.nngroup.com/articles/flat-design/ | 2026-12-05 | article, Kate Moran, 2015-09-27 | Flat as a reaction to skeuomorphism; removing signifiers hurts clickability; prefer "flat-ish" with cues | R | copyrighted; summarised only |
| https://www.nngroup.com/articles/which-ux-research-methods/ | 2026-12-05 | 2022-07-17, reviewed 2026-07-15 | Choose methods by attitudinal/behavioral, qual/quant, context; combine methods | R | copyrighted; summarised only |
| https://www.nngroup.com/articles/deceptive-patterns/ | 2026-12-05 | 2023-12-01 | Deceptive patterns mislead/pressure/impede; review designs systematically | R | copyrighted; summarised only |
| https://www.nngroup.com/articles/aesthetic-usability-effect/ | 2026-12-05 | 2024-02-03, reviewed 2026-09-01 | Attractive UIs are judged easier; can mask problems in testing | R | copyrighted; summarised only |
| https://lawsofux.com/ and https://lawsofux.com/von-restorff-effect/ | 2026-12-05 | law index; Von Restorff takeaways | Principle vocabulary; emphasis sparingly, not colour alone | C, R | copyrighted; names only |
| https://baymard.com/ | 2026-12-05 | home page | E-commerce UX research; 450+ free articles and benchmark case studies; Premium platform paid (which features are gated not stated) | R | paid parts never required |
| https://www.refactoringui.com/ | 2026-12-05 | public landing page only | Paid book ($99/$149). Publicly listed topics: hierarchy beyond size, avoid gray text on coloured backgrounds, prepare shades in advance, grays can have a cast, don't rely on colour alone, fewer borders | C (background) | book not read; only public topic list used |
| https://linear.app/now | 2026-12-05 | article index | Dated articles incl. design refresh (2026-03-12) and StyleX migration (2026-08-26) | R | site terms; summarised |
| https://linear.app/now/behind-the-latest-design-refresh | 2026-12-05 | "A calmer interface for a product in motion", 2026-03-12 | Why: crowding/inconsistency from feature growth; what: dimmer sidebar, fewer/smaller icons, softer borders, warmer less-saturated grays; how: feature flags + token colour tool | R (evolution example) | summarised; no copying |
| https://linear.app/now/styling-linear-for-the-future-stylex | 2026-12-05 | 2026-08-26 | styled-components → StyleX for render cost and controlled styling; tokens + checks for consistency | R | summarised |
| https://linear.app/changelog | 2026-12-05 | index format | Dated (not versioned); large entries state what + why, small ones what only | R | summarised |
| https://mobbin.com/ | 2026-12-05 | landing page | Real-app screen/flow library; free account limited, paid for full access | R | login/paid: never required |
| https://www.awwwards.com/ | 2026-12-05 | home page | Showcase with votes and scores; judging criteria not visible on fetched page | R | inspiration only |
| https://land-book.com/ | — | **UNVERIFIED: HTTP 403** | Described in R only as a gallery (inspiration tier) from general knowledge; nothing attributed to its content | R | not read |

## Claims not verified
- Radix alpha-scale and P3 usage guidance: the fetched pages did not describe when to use alpha; module advice on alpha (overlays, compute contrast on composite) is UKit's own reasoning plus the overlay note.
- Relative colour syntax Baseline status: MDN excerpt did not state it; module says "newer, guard with `@supports`".
- Primer colour-blind themes: not in fetched excerpt; not cited in C.
- Awwwards judging criteria: not visible; R makes no claim about them.
- "Re-check visual trends older than ~3 years" in R is a UKit heuristic, not a sourced rule.
- The `memory research add/show` CLI is referenced as specified by the owner; it was being built concurrently and was not run.

## Additional fetches (accessed 2026-12-05, summarised only)

| Source (URL) | Concrete fact used | Used in |
|---|---|---|
| https://web.dev/articles/vitals | Good = LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1 at p75, mobile/desktop separately; field metrics; Lighthouse cannot measure INP without input (uses TBT as proxy) | verification.md § Performance evidence |
| https://web.dev/articles/optimize-cls | Unsized media/embeds/injected content/font swaps cause CLS; width/height or `aspect-ratio`; lab captures load only, field covers page lifetime | verification.md, visual-craft.md § Images |
| https://web.dev/articles/fetch-priority | `fetchpriority="high"` on the LCP image can make LCP happen sooner | visual-craft.md § Images |
| https://web.dev/articles/browser-level-image-lazy-loading | Don't lazy-load images likely in the initial viewport, especially LCP images | visual-craft.md § Images |
| https://developer.mozilla.org/en-US/docs/Web/HTML/Element/img | `loading`, `width`/`height` reserve aspect ratio, `srcset` w-descriptors + `sizes`, `alt=""` for decorative, `fetchpriority` | visual-craft.md § Images |
| https://developer.mozilla.org/en-US/docs/Web/HTML/Element/picture | `<source type>` in preference order (AVIF, WebP) + required `<img>` fallback | visual-craft.md § Images |
| https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html | SC 2.5.8: 24×24 CSS px or the 24px-circle spacing exception | visual-craft.md § Spatial intelligence, typography-density.md § Density modes |
| https://lawsofux.com/ (index) + /law-of-common-region/ | Proximity, Similarity, Common Region (border or background groups), Prägnanz defined; **no "continuity" law on lawsofux** | visual-craft.md intro + § Taste diagnosis |
| https://www.nngroup.com/articles/progressive-disclosure/ | Jakob Nielsen, 2006-12-03: frequent features up front, specialised behind a clearly labelled control; prefer two levels | product-ui.md § Information completeness |
| https://www.nngroup.com/articles/visual-hierarchy-ux-definition/ | Kelley Gordon, 2021-01-17: hierarchy via colour/contrast, scale (limit size variations), grouping; borders/backgrounds group but may add clutter | visual-craft.md § Hierarchy and alignment, § Taste diagnosis |

## Where each source landed

| Owner-listed source | Concrete rule | Module § heading |
|---|---|---|
| refactoringui.com (public topic list only) | Hierarchy beyond size; fewer borders; muted is not faint | visual-craft.md § Taste diagnosis; color.md § Salience budget |
| nngroup.com | Progressive disclosure: frequent first, labelled reveal, ≤2 levels; hierarchy via contrast/scale/grouping; flat-ish with signifiers | product-ui.md § Information completeness; visual-craft.md § Hierarchy and alignment; design-research.md |
| lawsofux.com | Proximity, similarity, common region as diagnosis vocabulary; Von Restorff = emphasis sparingly | visual-craft.md intro + § Taste diagnosis; color.md § Salience budget |
| Radix Colors | 12-step functional ramp; solid + on-solid foreground pairs | color.md § Functional steps → semantic tokens |
| accessiblepalette.com | Equal lightness per step across hues | color.md § Palette shape |
| linear.app/now + changelog | Calm refresh: fewer/smaller icons, softer borders, less-saturated grays; dated what+why entries | design-research.md; visual-craft.md § Taste diagnosis (clutter, saturation rows — UKit inference) |
| Primer | Functional colour tokens; control size scale 24-48 | color.md; typography-density.md § Controls and radii, § Density modes |
| Atlassian | Token grammar; selection needs non-colour cue, focus ≠ selection | color.md § Status never colour-only; tokens-theming.md |
| Carbon | Productive vs expressive type; state steps ½/1/2; dark layers lighter | typography-density.md § Type baselines; color.md § Dark theme = remap |
| web.dev | CWV thresholds at p75 field; lab ≠ field; INP needs interaction; CLS image fixes; LCP image `fetchpriority`, no lazy-load | verification.md § Performance evidence; visual-craft.md § Images |
| MDN | `<img>`/`<picture>` attributes, OKLCH/color-mix Baseline | visual-craft.md § Images; color.md § Modern CSS color |
| W3C WAI | 4.5:1 / 3:1 contrast; non-text 3:1; use of colour; 24px targets (2.5.8) | color.md § Contrast for real pairs; accessibility.md; typography-density.md § Density modes |
| mobbin.com | Real-app flow library for references (never required) | design-research.md |
| awwwards.com | Inspiration tier only, no criteria claimed | design-research.md |
| land-book.com | Not read (HTTP 403); gallery tier only, nothing attributed | design-research.md |
| baymard.com | E-commerce research; free articles only | design-research.md |

Not sourced (UKit heuristics, stated as such): the spatial-intelligence cues in visual-craft.md (8-10 rows above the fold at ~1440×900, empty band > ~15% viewport, ≥13-14px body in dense UIs), the 10-perspective review keys (UKit helper contract), and the density-mode row/control values (Primer control scale is the only external anchor).
