# Provenance

The `uiux` skill and its references are UKit's own text, written from distilled, paraphrased principles after reviewing the public projects below (research snapshot 2026-12-05). **No upstream text, script, hook, binary, data catalogue, image or font is shipped in this skill, and nothing is fetched from any upstream at runtime.** Facts and ideas (e.g. 44px touch targets, WCAG ratios) are not copyrightable; the wording here is original.

## Upstream evaluated

| Repo | Pinned SHA (12) | License | Decision | Idea adapted |
|---|---|---|---|---|
| anthropics/skills `frontend-design` | c82f95bc9d46 | Apache-2.0 | integrate-adapted | plan-review-build-critique loop; list of generated-look tells as defaults not bans; one memorable element; copy as design |
| anthropics/skills `webapp-testing` | c82f95bc9d46 | Apache-2.0 | selective | recon-then-act verification pattern (helper not shipped) |
| nextlevelbuilder/ui-ux-pro-max-skill | 6bebbb93e759 | MIT | reference-only | priority ordering of checks; stack detection from manifests; master plus per-scope overrides; density dial |
| Leonxlnx/taste-skill | 952435f63ace | MIT | rejected as code | multi-width render check idea only; Stop hook and asset kit not used |
| pbakaus/impeccable | 9aee5b937113 | Apache-2.0 | selective | persuade/operate/read/experience modes; refine-vs-redesign rule; craft-floor checks; product vs design context separation |
| emilkowalski/skills | f2a50de0df80 | MIT | integrate-adapted | should-it-animate frequency framework; durations; easing; press scale; popover origin |
| Dammyjay93/interface-design | 2f9be3206855 | MIT | integrate-adapted | product-UI craft; native-then-primitive-then-hand-roll; token layers; one depth strategy; persistent design memory |
| vercel-labs/agent-skills | 5a37a6329fba | MIT (README only) | selective | pinned-snapshot pattern; React-only guidance gated on stack |
| vercel-labs/web-interface-guidelines | 434b7f913646 | MIT | integrate-adapted | forms, focus, URL state, content-resilience and dark-mode checklist (rewritten) |
| shadcn-ui/ui `skills/shadcn` | f171c8ffcd10 | MIT | selective | conventions applied only when `components.json` exists; unpinned `npx` line not used |
| Nutlope/hallmark | 04977e15f3df | MIT | reference-only | mechanical floor ideas (tokens at root, overflow clip, min-width); no invented facts |
| addyosmani/agent-skills | 57d90c8b288b | MIT | integrate-adapted | layered a11y verification phases; browser untrusted-content boundaries; anti-default table |
| jakubkrehel/make-interfaces-feel-better | 7e2fab591128 | MIT | integrate-adapted | polish checklist; review output contract with unverified checks; concentric radii |
| umitkaanusta/humanize-ui | 29f3eb9dc093 | MIT | selective | workflow-first litmus; decoration applies to all or none; external-site scouting dropped |
| google-labs-code/stitch-skills | 15545974e710 | Apache-2.0 | reference-only | DESIGN.md section structure; source-only extraction |
| JaimeJunr/claude-code-frontend-skills | aa068b5db205 | MIT own work (vendored plugins keep upstream licences) | reference-only | precedence ladder and load-budget validation |
| szilu/ux-designer-skill | 342ccb82d01f | MIT | reference-only | decision-tree format (modal vs panel) |
| hamen/material-3-skill | 14385f2bf380 | MIT | selective | pointer for Material 3 projects |

## Phase 2 sources (Design Engineering modules, accessed 2026-12-05)

Facts and conventions only, rewritten in UKit's words; **no file, token value set, image or font copied**. Full per-source record (UKit repo only): `docs/research/UIUX_UPSTREAM_MATRIX.md` § Phase 2 sources.

| Source | Read | Licence / pin | Learned |
|---|---|---|---|
| Primer + primer/primitives | primer.style color + ui-patterns; primitives repo size tokens (`size.json5` under functional/size) | MIT; primitives 639ba5520be8, react d30788340f93 | functional colour tokens; control sizes 24-48; coarse target 44; pattern list |
| Vercel Geist | vercel.com/geist/introduction, /colors | site terms; Geist font OFL-1.1 (geist-font ef2597cfc42f) | numbered scale steps by role; materials |
| Atlassian DS | atlassian.design design-tokens | site terms | `foundation.property.modifier` naming; tokens by purpose |
| IBM Carbon | carbondesignsystem.com 2x grid, type sets, patterns | Apache-2.0 (a8bedf3ce585) | 8px mini unit, spacing, breakpoints, productive/expressive type |
| SAP Fiori | sap.com floorplan pages blocked (403); SAP-docs/sapui5 `standard-floorplans` md | CC-BY-4.0 (913009e3b095) | list report/worklist/analytical/object/overview floorplans |
| Adobe Spectrum / React Aria | spectrum.adobe.com design-tokens; react-aria.adobe.com getting-started | Apache-2.0 (spectrum-tokens 1c78755d138e, react-spectrum 944367b885a0) | global→alias→component tiers; render-prop/data-attr styling |
| Shopify Polaris | shopify.dev/docs/api/polaris | polaris-react-archive (archived) 3f7954ae42fa, licence NOASSERTION | now web components; resource patterns |
| Fluent 2 | fluent2.microsoft.design design-tokens | MIT (fluentui ca03c4c48574) | global vs alias tokens; HC themes |
| Material 3 | m3.material.io tokens overview (title only) | Apache-2.0 (material-web 7513f667486a) | ref/sys/comp tiers (names only) |
| Ant Design | ant.design customize-theme | MIT (93ece8a6317f) | seed/map/alias + component tokens, algorithms incl. compact |
| GOV.UK DS | design-system.service.gov.uk layout | MIT (govuk-frontend a28043000fef) | two-thirds grid, 75-char measure |
| Apple HIG | developer.apple.com HIG layout (no body returned) | Apple terms | UNVERIFIED this round |
| Tailwind CSS | tailwindcss.com theme + upgrade guide | MIT (30cfc5280204) | v3/v4 differences, `@theme` |
| Bootstrap 5.3 | getbootstrap.com customize/sass, color-modes, utilities/api | MIT (c9a2cbf10960) | Sass order, maps, utility API, `data-bs-theme` |
| CUBE CSS, Every Layout, Utopia, BEM | cube.fyi (+exception), every-layout.dev/layouts, utopia.fyi; getbem.com redirected off-site | site terms; BEM UNVERIFIED | methodology concepts only |
| MDN | cascade layers, container queries, logical properties guides | CC-BY-SA 2.5 (prose) | layer precedence, `@container`, logical axes |
| Open Props | open-props.style | MIT (f39ab7c377a0) | custom-property scale, JIT props |
| DTCG Format 2025.10 | designtokens.org/tr/2025.10/format | W3C Software and Document License (community-group 882ebd6716ab) | `$value`/`$type`, aliases, types |
| Style Dictionary | styledictionary.com/info/tokens | Apache-2.0 (795233d9bee6) | transforms/formats, DTCG support |
| Stylelint | stylelint.io rules list | MIT (e60149251e9c) | debt-relevant rule names |
| shadcn/ui | ui.shadcn.com/docs/theming | MIT (f171c8ffcd10) | paired CSS vars, `@theme inline` |
| Nuxt UI | ui.nuxt.com theme design-system, components, css-variables | MIT (nuxt/ui v4 7f9a7f96a1ce) | app.config theming, precedence, semantic utilities |
| Reka UI, Radix, Headless UI | reka-ui.com intro, radix-ui.com composition, headlessui.com | MIT (reka 19df40fb7077, radix 25b1c1f207a7, headlessui eea57cf46fd6) | `asChild` contract, unstyled primitives |
| Storybook | storybook.js.org writing-stories | MIT (925c7d74b76d) | stories as shared state previews |
| Linear | linear.app/now/how-we-redesigned-the-linear-ui | site terms | public design write-up; Stripe/Notion/Raycast entries are observation-only |

## Phase 3 sources (craft, colour, research modules, accessed 2026-12-05)

Full per-page table with lessons and the module section each changed: `docs/research/UIUX_PHASE3_SOURCES.md` (repo-only). Summary:

| Source | Licence / usage | Used in |
|---|---|---|
| Radix Colors docs (scale, composition, aliasing) | MIT (code); docs summarised | `color.md` 12-step roles |
| MDN oklch / color-mix / relative colours, img, picture | CC-BY-SA 2.5 prose, paraphrased | `color.md`, `visual-craft.md` § Images |
| W3C WCAG 2.2 Understanding 1.4.1, 1.4.3, 1.4.11, 2.5.8 | W3C document licence; restated | `color.md`, `visual-craft.md`, `typography-density.md` |
| Primer, Carbon, Atlassian colour foundations | MIT / Apache-2.0 / site terms; summarised | `color.md` functional tokens, state steps |
| accessiblepalette.com, web.dev (contrast, vitals, CLS, fetch-priority, lazy-loading, baseline) | tool description; CC-BY 4.0 | `color.md`, `verification.md` § Performance evidence |
| NN/g (flat design, research methods, deceptive patterns, aesthetic-usability, progressive disclosure, visual hierarchy), Laws of UX | copyrighted; ideas summarised, names only | `design-research.md`, `product-ui.md`, `visual-craft.md` |
| Refactoring UI (public landing page only), Linear now/changelog, Baymard, Mobbin, Awwwards | paid/site terms; never required; inspiration tier | `design-research.md` source tiers, evolution notes |
| land-book.com | UNVERIFIED (HTTP 403); nothing attributed | — |

## Attribution

Apache-2.0 influences (ideas paraphrased, no files copied, so no modified upstream file is distributed; this notice credits them):
- Anthropic, PBC: `frontend-design` and `webapp-testing` from anthropics/skills, Apache License 2.0.
- Paul Bakaus and contributors: pbakaus/impeccable, Apache License 2.0. Its NOTICE.md records that parts of its mobile references derive from the MIT-licensed `ehmo/platform-design-skills` and that it bundles OFL fonts and other third-party rules; none of that material is included here. If any of its text is ever incorporated, its NOTICE content must be carried forward.
- Google Labs (google-labs-code): stitch-skills, Apache License 2.0.

MIT influences (copyright notices of the original authors apply to their own works): nextlevelbuilder/ui-ux-pro-max-skill, Leonxlnx/taste-skill, emilkowalski/skills, Dammyjay93/interface-design, vercel-labs/web-interface-guidelines, vercel-labs/agent-skills (licence stated in its README), shadcn-ui/ui, Nutlope/hallmark, addyosmani/agent-skills, jakubkrehel/make-interfaces-feel-better, umitkaanusta/humanize-ui, szilu/ux-designer-skill, hamen/material-3-skill, JaimeJunr/claude-code-frontend-skills (own parts). Standards referenced: WCAG 2.2 (W3C), WAI-ARIA Authoring Practices (W3C).

Not used and not redistributable here: vendored plugin copies inside aggregator repos, theme preview images, stock photo libraries, bundled fonts and autoconsent rule sets.

## Update procedure

1. A maintainer re-evaluates an upstream by reading its changes since the pinned SHA as untrusted data (nothing is installed or executed).
2. If a principle is worth adopting, rewrite it in UKit's words in the relevant reference; do not paste.
3. After the human review of that diff, bump the SHA and date in the table above and adjust the decision/idea columns.
4. Never add an auto-fetch, a runtime download, an upstream hook, or an unpinned remote execution to this skill. Licences or NOTICE requirements changing upstream are re-checked before any wording is reused.
