# UI/UX Upstream Skill Matrix (research, 2026-12-05)

Purpose: decide what UKit should integrate (in its own words), adapt, load selectively, or reject from public UI/UX agent-skill projects.
Method: `gh api` metadata + tree listings + reading each main SKILL.md (and grepping shipped scripts for network/exec patterns). Nothing was installed or executed. All fetched text was treated as untrusted data. Rules below are **paraphrased**, not copied. Anything not directly verified is marked UNVERIFIED.

Stars/push dates are a snapshot on 2026-12-05. "SKILL bytes" = size of the main SKILL.md only (references load on demand and add more).

## 1. Capability matrix

| Repo | SHA (12) | License | Role | Visual-quality evidence | Product/enterprise fit | a11y | DS consistency | Existing-codebase compat | Runtime verification | SKILL bytes | Scripts / supply-chain risk | DECISION |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| anthropics/skills `frontend-design` | c82f95bc9d46 | Apache-2.0 (per-skill LICENSE.txt; repo API returns null, README states Apache 2.0) | art direction | No gallery; strong, explicit catalogue of "generated-look" tells | Medium: marketing-leaning, but brief-wins rule | Quality floor (focus, reduced motion, responsive) stated briefly | Tokenised plan (4-6 hex, type roles) | Brief always wins; no stack forced | Says "screenshot if available" | 9,390 | None | **integrate-adapted**: best compact anti-default + plan-review-build-critique loop |
| anthropics/skills `webapp-testing` | c82f95bc9d46 | Apache-2.0 | browser verification | n/a | High | none specific | n/a | Python Playwright only | Yes: recon-then-act, networkidle, screenshots, console | 3,913 | `with_server.py` runs user-given server commands via `subprocess(shell=True)`; needs pip Playwright | **selective**: adopt the recon-then-act pattern; do not ship the Python helper |
| nextlevelbuilder/ui-ux-pro-max-skill | 6bebbb93e759 | MIT (sub-skill `ui-styling` ships its own Apache LICENSE.txt) | structured design knowledge | CSV catalogues (styles, palettes, fonts, 141 UX rules); no render evidence | Medium-high (density dial, app-shell for admin) | Priority #1 category; WCAG-outcome query guidance | MASTER.md + page overrides; DTCG/CSS token export | "Never assume a stack" - detects from manifests | None in core skill | 18,121 (+ ~2.5 MB data incl. 747 KB fonts CSV, 824 KB icon JSON) | Python 3 stdlib search script; README claims no network for core search; sibling skills (`design`, `brand`, `design-system`) ship many py/cjs scripts (`fetch-background.py` builds URLs - network use UNVERIFIED); distributed via `npm i -g ui-ux-pro-max-cli` | **selective/reference-only**: borrow the priority table + MASTER/override persistence idea; do not vendor data or scripts |
| Leonxlnx/taste-skill | 952435f63ace | MIT | art direction (marketing sites) + browser gate | Large asset kit (effects, scenes, components), browser gate | Low for product UI (it is a company-website builder) | Gate checks tap-size/overflow; keyboard/forms in starter | Its own `system.css` kit, "deal" randomiser | Weak: copies its kit into `public/assets`; hard house rules (one section per screen, no captions, mandatory hover lift) | Strong (headless Chrome checker at 5 widths, perf) | 30,970 | **High**: SKILL frontmatter registers a **Stop hook** that `exec node gate.mjs` (600 s timeout); scripts fetch Wikimedia/picsum photos and jsdelivr icons; `node -e` random picks; Node 22 + Chrome required | **reject** (as code); reference-only for the "generated-look" tells and the multi-width check idea |
| pbakaus/impeccable | 9aee5b937113 | Apache-2.0 (+ NOTICE.md: iOS/Android refs derived from MIT `ehmo/platform-design-skills`; OFL fonts; DuckDuckGo autoconsent) | critique/audit/polish + persistent design language | Product site impeccable.style (UNVERIFIED quality); detailed craft floor | High: explicit Persuade/Operate/Read/Experience modes | Contrast 4.5:1/3:1, states, focus in craft floor | PRODUCT.md + DESIGN.md, extract/document commands | "Refinement preserves; redesign replaces" | Yes, via its own `impeccable shot` binary | 12,679 (+ ~25 reference playbooks) | **High**: launcher downloads a native engine binary from GitHub Releases (sha256 checked against bundled list); 567 KB bundled `live-browser.js`; optional PostToolUse detector hook; copies itself into 10+ agent dirs | **selective**: adapt modes, refine/redesign rule, craft-floor checks, command taxonomy; never run the binary |
| emilkowalski/skills | f2a50de0df80 | MIT | interaction & motion | Author built Sonner/Vaul; concrete numbers | High for product UI | Reduced motion + touch-hover sections | n/a | Framework-agnostic CSS, some Motion/React | `fix-layout-shift/scripts/shifts.cjs` spawns Chrome for CLS traces | 28,257 (`emil-design-eng`; 22 skills total, `write-swift` 42 KB) | Low-medium: one CJS script spawning local Chrome | **integrate-adapted**: motion decision framework, durations, easing, press/origin rules |
| Dammyjay93/interface-design | 2f9be3206855 | MIT | persistent design language + product UI craft | Text only | **Highest** (dashboards/admin/SaaS explicitly; marketing excluded) | 44px hit area, states, focus tokens | `.interface-design/system.md` memory, token architecture, one depth strategy | **Strongest**: native → headless primitive → hand-roll; use existing DS/variants/tokens | "Render it when you can" | 29,614 | None | **integrate-adapted**: core of UKit's product-UI guidance |
| vercel-labs/agent-skills | 5a37a6329fba | MIT (README "## License MIT"; no LICENSE file, API null) | web interface guidelines (review) + React perf | n/a | High | Delegates to WIG | n/a | React/Next specific for perf skill | No | 2,077 (`web-design-guidelines`) + bundled `command.md`; `react-best-practices` 7,251 + rules/ | Low; build package uses `yaml`. **Good pattern**: guideline snapshot pinned to an upstream SHA + SHA-256, "do not fetch rules from the network" | **selective**: copy the pinned-snapshot pattern; React perf only when stack is React |
| vercel-labs/web-interface-guidelines | 434b7f913646 | MIT | web interface guidelines | n/a | High | **Most concrete a11y/forms/focus list** | n/a | Framework-neutral (some Tailwind/React mentions) | No | AGENTS.md 7,995 / command.md 8,055 | `install.sh` `curl -sL` downloads command files into `~/.claude` etc. (not piped to sh) | **integrate-adapted**: base of UKit's review checklist (rewritten, MIT attribution) |
| shadcn-ui/ui (`skills/shadcn`) | f171c8ffcd10 | MIT | production frontend engineering (shadcn-only) | n/a | High *if* the project uses shadcn | Dialog titles, aria-invalid, Field semantics | Semantic tokens, variants first | Only for shadcn projects | No | 22,307 (+ rules/*.md, 2nd skill `migrate-radix-to-base`) | **Medium**: SKILL body uses Claude Code `!` dynamic context ``npx shadcn@latest info --json`` → executes an unpinned `@latest` npx package at skill load | **selective**: load only when `components.json` exists; never auto-run the `!` npx line |
| Nutlope/hallmark | 04977e15f3df | MIT | anti-generic + art direction (new pages) | 50+ themes with JPG previews, eval harness with judge | Low-medium (marketing-first; app screens are a sub-path) | Floor: focus-visible, reduced motion, no-JS visible content | Tokens at `:root` mandatory; DESIGN.md lock | "Never on an existing design unless named" | sloplint `--render` (puppeteer, resolves global npm root) | 18,239 (+ ~600 KB refs/themes, 232 KB sloplint) | **Medium-high**: `imagegen.mjs` posts to `api.together.xyz` with `TOGETHER_API_KEY`; `install-hook.mjs` writes a PostToolUse hook into `.claude/settings.json`; photos.json stock library; "Powered by Together AI" | **reference-only**: floor rules worth paraphrasing; no scripts/hooks/themes |
| addyosmani/agent-skills | 57d90c8b288b | MIT | production frontend engineering + a11y + browser verification | n/a | High | Strong: axe + pa11y + manual SR/keyboard phases | Use project palette/spacing | "Verify with what the project has" | DevTools-MCP workflow; untrusted-content boundaries | 12,573 FE / 7,846 a11y / 14,684 browser | Medium: `npx --yes` **pinned** `@axe-core/cli@4.13.0`, `pa11y@9.1.1`; `chrome-devtools-mcp` via `npx -y`; repo also ships bash hooks | **integrate-adapted**: a11y phases, browser security boundaries, anti-AI-aesthetic table |
| jakubkrehel/make-interfaces-feel-better | 7e2fab591128 | MIT | critique/audit/polish | n/a | High | Hit area, motion-not-sole-cue | "Express fix in the project's existing styling system" | Strong | Replay at 10% speed; verdict lists unverified checks | 11,818 | None | **integrate-adapted**: polish checklist + review output contract |
| umitkaanusta/humanize-ui | 29f3eb9dc093 | MIT | anti-generic + component scouting | n/a | High (workflow-first litmus) | Listed in verify step | Adapt into existing language | Strong ("LEGO, not a theme") | Render + review desktop/mobile | 11,128 | None, but directs agent to browse 5 external component sites and inspect registry installs | **selective**: adapt workflow/litmus/anti-tells; drop external-site scouting by default |
| google-labs-code/stitch-skills | 15545974e710 | Apache-2.0 | persistent design language (DESIGN.md extraction) | n/a | Medium | Low | DESIGN.md schema (atmosphere, roles, components, layout) | Source-only mode needs no build | Live-URL mode uses puppeteer locally | 19,780 (`extract-design-md`) | Medium: `fetch-stitch.sh` uses `curl` (https-only, timeouts) against Stitch; TS snapshot scripts; most skills require Stitch MCP/Google account | **reference-only**: DESIGN.md section schema + source-only extraction approach |
| JaimeJunr/claude-code-frontend-skills | aa068b5db205 | NOASSERTION in API; LICENSE text = MIT for own `frontend-stack` + scripts/docs; vendored plugins keep upstream licenses | orchestration/router (meta) | n/a | Medium | Puts a11y at ladder rank 3 | Precedence ladder | User brand > project system > a11y | Screenshot gate + audit | 22,929 (`frontend-stack`) | Low itself, but redistributes Taste/Hallmark/Impeccable (inherits their risks); 16 stars | **reference-only**: precedence ladder + load-budget idea validate UKit's own router design |
| Alt: szilu/ux-designer-skill | 342ccb82d01f | MIT | structured design knowledge (WCAG 2.2 AA, EAA) | n/a | High | Strong (WCAG 2.2, EAA) | Decision trees | Neutral | No | 16,686 | None | **reference-only** (newer, 102 stars; decision trees modal-vs-panel worth reading) |
| Alt: hamen/material-3-skill | 14385f2bf380 | MIT | design-system specific (MD3) | n/a | High for Android/MD3 | MD3 compliance audit | MD3 tokens | Only MD3 projects | No | 31,358 | Low (test shell script) | **selective** pointer when project uses Material 3 |

Article: medium.com/@hii_mohit "9 best UI skills for Claude Code in 2026" → **HTTP 403 (blocked/paywalled); contents UNVERIFIED**.
Other search hits (bergside/awesome-design-skills 67 DESIGN.md presets, mae616/design-skills, JuanEliasJabib02/ui-design-skill) were judged low-signal (style presets or tiny repos) and not read in depth.

## 2. Distilled principles (paraphrased; UKit will write its own text)

### 2.1 Art direction
- (Anthropic FD) If the brief does not name the subject/audience/primary job, propose them first; distinctive choices come from the subject's own world, not a style.
- (Anthropic FD) Two passes: write a compact plan (4-6 named colours, typeface roles, layout as one-line prose + ASCII wireframe, alignment, principles), then check it against "what would I produce for any similar prompt?" and revise those parts before coding.
- (Anthropic FD) Calibrated list of current generated defaults: warm cream + serif + terracotta; near-black + single acid accent; broadsheet hairlines; identical rounded SaaS cards with one soft shadow; template chrome (all-caps eyebrows, middle-dot meta, trailing arrows, mono labels). All are legal when the brief asks; they are wrong only when chosen by default.
- (Anthropic FD) Spend boldness once: one memorable element, everything else quiet; remove one accessory before shipping.
- (Anthropic FD) Copy is design: user vocabulary over system names, verb+object CTAs, same verb through the flow (Publish → "Published"), errors state cause + fix without apologising.
- (Anthropic FD) Numbered markers only when content really is a sequence; structural devices must encode information.
- (Impeccable) Pick a **mode** from the surface (not the company): Persuade (marketing), Operate (app/admin), Read (docs), Experience (portfolio). Operate/Read show ambition as precision and restraint.
- (Impeccable) Refinement keeps the incumbent identity and everything out of scope; redesign replaces the world entirely - never half-polish a discarded look.
- (interface-design) Before proposing direction, list domain vocabulary (5+), the domain's natural colour world (5+), one signature element unique to this product, and the 3 obvious defaults you will avoid; test by hiding the product name.
- (Hallmark) Facts are never invented: no made-up metrics, testimonials, logo walls; missing material becomes a labelled slot.

### 2.2 Structured design knowledge
- (UUPM) Priority order for UI checks: accessibility → touch/interaction → performance → style fit → layout/responsive → type/colour → animation → forms → navigation → charts.
- (UUPM) Never assume a stack; detect from manifests (`package.json`, `pubspec.yaml`, `composer.json`, Xcode/Package.swift) and ask only if undetectable and it matters.
- (UUPM) Query one observable outcome at a time for a11y (e.g. "focus not obscured"), then the component, then the stack; do not accept a generic a11y answer for a specific criterion.
- (UUPM) Density is a dial: dense dashboards use a tighter spacing scale (≈8-32px) and an app-shell, exclude blur-heavy styles; marketing uses a spacious scale.
- (UUPM) RTL: classify whether a style mirrors fully, partially (icons, carousels, charts need checks) or encodes reading direction.
- (szilu, UNVERIFIED depth) Explicit decision trees (modal vs side panel vs full page; notification type) are a useful format for UKit references.

### 2.3 Persistent design language
- (interface-design) After a task, offer to persist direction, depth strategy, spacing unit, type scale, and measured component specs (e.g. "primary button 36px h, 12/16 pad, 6px radius") to a project file; later work must hold to it.
- (UUPM) Master file + per-page override files; never overwrite an existing master without explicit authorisation - read it first.
- (Impeccable) Separate product context (PRODUCT.md: users, purpose) from visual system (DESIGN.md); a missing DESIGN.md does not mean greenfield - inspect incumbent visual truth (code, goldens, screenshots) first.
- (Stitch) DESIGN.md sections: atmosphere, colour roles (primary/accent/text/functional), type hierarchy, component stylings, layout/whitespace/responsive; can be extracted from source without building.
- (Hallmark) An existing DESIGN.md is a locked system that overrides skill taste.

### 2.4 Critique / audit / polish
- (make-interfaces-feel-better) Express every fix in the project's existing styling system (Tailwind vs CSS vs CSS-in-JS); never add a second system for polish.
- (MIFB) Review output: state scope + what was actually inspected per category ("Not reviewed" with reason), findings table with severity/location/before/after/why, "considered but rejected", verification commands, verdict Block/Needs changes/Approve with unverified checks listed.
- (MIFB) Concentric radii: outer = inner + padding.
- (MIFB) Icon stroke tracks adjacent text weight; one `currentColor` SVG per icon with state via CSS; outline default, fill for active.
- (MIFB) Image edge outline: 1px pure black/white at ~10% alpha, not a tinted neutral.
- (Impeccable) Theme the "browser surfaces" nobody draws: selection, caret, scrollbars, focus ring, underline offset, tabular numerals.
- (Impeccable) Craft checks on the render: body ≥4.5:1, large ≥3:1, more space above a heading than below, body measure ~65-75ch, all states (hover/disabled/loading/error/empty).
- (Impeccable) Nested cards are always wrong; a side-stripe accent bar on a rounded box is a cheap tell - use full border, tint or leading icon.
- (Emil) Review in a Before/After/Why table; check work again the next day.

### 2.5 Anti-generic techniques
- (humanize-ui) Litmus: a user landing on the screen should be inside their real task; if the screen mainly says "nicely designed page", redo around the workflow.
- (humanize-ui) Swapping purple gradients for cream + sage + serif is still a default.
- (humanize-ui) A decorative treatment (grain, blur, distinctive shadow) applies to the whole surface or none.
- (humanize-ui) Charts/figures computed from real numbers; never invent precision.
- (Addy FE) AI-default table: purple/indigo everything, excessive gradients, max rounding, generic hero, lorem copy, oversized uniform padding, stock card grids → use the project's palette, radius scale and content-first layouts.
- (Hallmark) Mechanical floor ideas: all colours/fonts via tokens; `overflow-x: clip` not `hidden`/`100vw`; image grid tracks `minmax(0,1fr)` + `min-width:0` on display heads; hero headline + one sentence + primary action visible at ~1280×800; container width capped at very wide screens.
- (Taste) Every visual must render at each target width (no empty grounds) - useful as a verification rule, not as an aesthetic.

### 2.6 Interaction & motion
- (Emil) Decide whether to animate at all: actions repeated 100+ times/day (shortcuts, command palette) get none; occasional surfaces get standard motion; rare moments may delight.
- (Emil) Easing: entering/exiting → strong ease-out; on-screen movement → ease-in-out; hover/colour → ease; constant motion → linear; never ease-in for UI.
- (Emil) Durations: press 100-160ms; tooltip/popover 125-200ms; dropdown 150-250ms; modal/drawer 200-500ms; general UI under 300ms.
- (Emil) Press feedback `scale(~0.97)` (never below 0.95); never enter from `scale(0)` - start ~0.95 + opacity 0.
- (Emil) Popovers scale from their trigger (`transform-origin`), modals stay centred.
- (Emil) First tooltip delayed, adjacent ones instant without animation.
- (Emil) Use transitions (retargetable) rather than keyframes for interruptible/rapidly repeated UI.
- (Emil) Asymmetric timing: slow where the user decides (hold-to-confirm), fast where the system responds.
- (MIFB/humanize) Stagger 30-120ms only for infrequent entrances; siblings share duration/easing, vary only delay; exits softer than enters.
- (MIFB) Motion is never the only feedback channel - pair with a static cue.
- (Anthropic FD) One orchestrated moment beats fade-up on every section.

### 2.7 Production frontend engineering
- (interface-design) Controls: native element → trusted headless primitive (Radix/React Aria/Ark/Headless UI or the framework's equivalent) → hand-roll only with the full keyboard/focus/ARIA/click-outside/scroll-lock contract.
- (interface-design) Styling: existing DS component/variant → extract component on second real reuse → semantic tokens → inline utilities only for one-offs.
- (interface-design) Token primitives: foreground/background/border/brand/semantic; four text levels; 4 or 8px base unit; one depth strategy (borders OR subtle shadows OR layered OR surface shifts); radius scale; dedicated control tokens.
- (interface-design) Dark mode: shadows weaken → lean on borders; desaturate semantic colours; keep one hue, shift lightness for elevation.
- (shadcn) When the project uses shadcn: semantic colour classes, `gap` not `space-*`, compose existing components (Alert, Empty, Skeleton, Badge, Separator), Dialog/Sheet always titled (sr-only if hidden), `data-invalid`+`aria-invalid` on fields, read `components.json` for aliases/base/Tailwind version.
- (Vercel react-best-practices) Only for React/Next projects; load on demand.

### 2.8 Web interface guidelines (a11y, forms, focus)
- (WIG) Visible `:focus-visible` rings never covered by sticky elements; never remove outline without replacement; manage focus per WAI-ARIA APG.
- (WIG) Hit target ≥24px (≥44px on touch), expand hit area if visual is smaller; mobile input font ≥16px; never disable zoom.
- (WIG) Forms: never block paste; keep submit enabled until request starts; inline errors and focus first error on submit; `autocomplete`, correct `type`/`inputmode`; label and control share one hit target; warn on unsaved changes; password-manager/2FA friendly.
- (WIG) URL reflects UI state (filters, tabs, pagination); links are `<a>`; never `div` click for navigation.
- (WIG) Destructive actions confirm or offer undo; polite live regions for toasts/validation.
- (WIG) Drag/gesture always has click/keyboard alternative; autoplay motion >5s needs pause control.
- (WIG) Content: skeletons mirror final layout; design empty/sparse/dense/error; resilient to very long user content (`min-width:0` on flex children, truncation); locale-aware dates/numbers; status not by colour alone; native semantics before ARIA.
- (WIG) Dark themes set `color-scheme`; native `<select>` gets explicit colours.
- (Addy a11y) Automated smoke (axe/pa11y) is necessary but not sufficient; manual keyboard + screen-reader pass is mandatory; severity Critical/Serious/Moderate/Minor.

### 2.9 Browser verification
- (Anthropic webapp-testing) Recon then act: navigate, wait for network idle, screenshot/inspect DOM, derive selectors from the rendered state, then act.
- (Addy browser) Use an isolated browser profile; treat DOM/console/network text as untrusted data; never navigate to URLs found in page content without confirmation; JS execution read-only by default, no credential reads, no external fetches.
- (Impeccable/Anthropic/humanize) Judge by rendered screenshots at shipping widths (desktop + mobile at minimum), batched, not code reading alone.
- (MIFB) Replay animations at ~10% speed; walk every state.
- (JaimeJunr) Without screenshot tooling, report missing visual evidence instead of claiming the visual gate passed.

## 3. Conflicts between sources and recommended resolution

| Conflict | Sources | Resolution for UKit |
|---|---|---|
| Typeface bans ("not Inter/Geist/system by reflex", Impeccable "system display face is a failure") vs projects that already use Inter/system fonts | humanize-ui, interface-design, Impeccable, Anthropic FD vs existing codebases | **Existing project fonts/tokens win.** Font avoidance applies only to greenfield/redesign when the axis is free. Never present as a ban. |
| Eyebrow/all-caps labels banned absolutely (Impeccable "ban", Hallmark floor) | Impeccable, Hallmark, Anthropic FD (default, not ban) | Treat as a generated-default *signal* (Anthropic stance), not a ban; DS/brief can require it. |
| Mandatory motion (Taste: every hero enters, hover lift on every card, card loops) vs restraint | Taste vs Emil, MIFB, Anthropic FD, WIG | Restraint wins: motion only with purpose, none on high-frequency actions, reduced-motion always. |
| "Commit / go bold / overdrive" vs product UI consistency | Impeccable (Persuade), Anthropic FD vs interface-design, Addy FE | Use Impeccable's mode split: bold only for Persuade/Experience; Operate/Read = precision. |
| Shadows vs borders for elevation | MIFB/interface-design prefer layered shadows; Addy FE says shadow-heavy is an AI tell; interface-design dark mode leans on borders | Follow project's declared depth strategy; otherwise one strategy per surface, borders in dark mode. |
| Hit-target minimum | WIG ≥24px (44 mobile), MIFB 40 desktop / 44 touch, UUPM 44×44 | Adopt WCAG 2.2 AA 24×24 floor + 44×44 for touch-primary; never overlapping hit areas. |
| Contrast metric | WIG prefers APCA; Impeccable/UUPM use WCAG 4.5:1 | WCAG 2.x AA is the compliance floor; APCA as advisory only. |
| Press scale value | Emil 0.95-0.98 (0.97), MIFB "always 0.96" | Range 0.95-0.98, project token decides. |
| Easing defaults | Emil `cubic-bezier(.23,1,.32,1)`, humanize `(.2,.8,.2,1)`, MIFB icon `(.2,0,0,1)` | Use project motion tokens; one house ease-out if none exists. |
| Stack forcing | shadcn skill, Vercel React perf, Stitch build skills (React/RN/shadcn), MIFB Motion-specific bits, Taste kit copy | Never introduce a library/stack; load stack-specific guidance only when the stack is detected. |
| Persistent design file name/format | `.interface-design/system.md`, `design-system/<slug>/MASTER.md`, PRODUCT.md+DESIGN.md (Impeccable), DESIGN.md (Stitch/Hallmark) | UKit reads any existing one; writes a single `DESIGN.md` (Stitch/Impeccable-compatible headings) only on user request. |
| "Ask once before building" (Hallmark asks 4 questions) vs "do not stop to ask" (humanize, UKit autonomy) | Hallmark vs humanize, UKit rules | Infer, state assumptions in one line, proceed; ask only for decisions that materially change the result. |
| Randomised "dealing" of layouts/themes for variety | Taste, Hallmark | Reject for product work: consistency with the existing system outranks novelty. |
| Dark vs light chosen by category | Taste (dark only for tech) vs Impeccable (choose by use scene) | Choose from use context or existing theme; never by category. |
| Scouting external component sites / registry installs | humanize-ui, shadcn `@latest` | Off by default; any dependency add follows project approval and pinning. |

Accessibility-conflicting rules spotted: none of the sources tell the agent to break WCAG directly, but these weaken a11y if followed literally: Taste's mandatory perpetual card loops and per-section entrances (motion load); "no caption under any image" (Taste - captions can carry needed context, though alt text is separate); MIFB 40px desktop hit area is fine above WCAG 24px. Hallmark and WIG explicitly protect focus and reduced motion.

## 4. Licensing / attribution notes

- **MIT** (adapt text with copyright + licence notice retained): nextlevelbuilder/ui-ux-pro-max-skill, Leonxlnx/taste-skill, emilkowalski/skills, Dammyjay93/interface-design, vercel-labs/web-interface-guidelines, vercel-labs/agent-skills (licence stated in README only - no LICENSE file; attribute "Vercel, MIT" and note this), shadcn-ui/ui, Nutlope/hallmark, addyosmani/agent-skills, jakubkrehel/make-interfaces-feel-better, umitkaanusta/humanize-ui, JaimeJunr `frontend-stack` (own work only), szilu/ux-designer-skill, hamen/material-3-skill.
- **Apache-2.0** (adapt with attribution, include licence, mark modified files, carry forward NOTICE content): anthropics/skills `frontend-design` + `webapp-testing` (per-skill LICENSE.txt), pbakaus/impeccable (NOTICE.md must be preserved if derived text is shipped; its iOS/Android refs are themselves derived from MIT `ehmo/platform-design-skills`), google-labs-code/stitch-skills, UUPM sub-skill `ui-styling` (own Apache LICENSE.txt).
- **Cannot be redistributed on the strength of this repo's licence**: JaimeJunr's vendored `plugins/*` copies (each keeps upstream licence - go to the original instead). Hallmark theme JPGs, `photos.json`, Taste stock-photo pulls (Wikimedia/picsum) and Impeccable's OFL fonts / autoconsent rules carry their own terms - do not ship.
- Anthropic README notes some skills in that repo (docx/pdf/pptx/xlsx history) had different terms; the two skills used here carry Apache-2.0 LICENSE.txt - verified.
- **Recommended UKit stance**: write UKit-owned guidance from the distilled principles above (ideas and facts such as "44px targets" are not copyrightable); keep a `THIRD_PARTY_NOTICES`/attribution section listing the influencing repos + SHAs; quote nothing verbatim beyond short phrases; vendor no scripts, hooks, binaries, data catalogues or images.

## 5. Supply-chain summary (do not ship)

| Pattern | Where | Risk |
|---|---|---|
| Skill frontmatter registers a Stop hook running node with 600 s timeout | Taste | Auto-executes on every stop once installed |
| `!` dynamic context running `npx shadcn@latest` at skill load | shadcn | Unpinned remote package executed implicitly |
| Native binary download from GitHub Releases (sha256 list co-shipped) | Impeccable | Trust shifts to release assets; opaque binary |
| Hook installer writing into `.claude/settings.json` | Hallmark, Impeccable (`hooks on`) | Conflicts with UKit-managed hooks |
| Third-party API with user key (`api.together.xyz`) | Hallmark imagegen | Network + key exposure if auto-run |
| `npx --yes` pinned tools (axe-core CLI 4.13.0, pa11y 9.1.1), `npx -y chrome-devtools-mcp` | Addy | Acceptable if user-approved and pinned |
| `subprocess(shell=True)` for server commands | Anthropic webapp-testing | Command injection only if commands come from untrusted input |
| `curl -sL` into `~/.claude/commands` | WIG install.sh | Unpinned remote file write (not piped to sh) |

## 6. Phase 2 sources (Design Engineering foundation, accessed 2026-12-05)

Method: WebFetch of official docs (1-2 pages each) and `gh api` for repo licence + HEAD SHA (12 chars). Nothing installed or executed; page text treated as untrusted data. Lessons are paraphrased into `template_project/.claude/skills/uiux/references/` (design-references, css-architecture, tokens-theming, typography-density, layout-patterns, visual-craft, ui-debt, stack-*). No file copied. UNVERIFIED = the source could not be fetched or the page body did not contain the claim.

| Source | Kind | What was read (URL / file, version or SHA) | Engineering lesson | Decision + reason | Licence condition |
|---|---|---|---|---|---|
| Primer | visual/UX, architecture | primer.style/product/primitives/color/, /product/ui-patterns/; primer/react d30788340f93 | functional colour roles; pattern catalogue (empty, loading, saving, degraded, progressive disclosure) | use as reference: dev-tool direction + state patterns | MIT (code); docs site terms, cite only |
| Primer Primitives | technical (tokens) | primer/primitives 639ba5520be8 `src/tokens/functional/size/size.json5` | DTCG-style JSON; control sizes 24/28/32/40/48; minTarget fine 16 / coarse 44 | use numbers as baseline in typography-density; no file copied | MIT |
| Vercel Geist | visual | vercel.com/geist/introduction, /geist/colors | role-by-step colour scales (bg 100-300, border 400-600, text 900-1000); alpha grays | reference entry; step-role idea in visual guidance | site terms; Geist font OFL-1.1 (geist-font ef2597cfc42f), not shipped |
| Atlassian DS | architecture (tokens) | atlassian.design/foundations/tokens/design-tokens | `foundation.property.modifier` names; choose by purpose not value; themes incl. density | use as naming example | site terms, cite only |
| IBM Carbon | visual/UX, architecture | carbondesignsystem.com 2x-grid, typography/type-sets, patterns/overview; repo a8bedf3ce585 | 8px mini unit; spacing 8-80; breakpoints 320/672/1056/1312/1584; productive 14px vs expressive 16px | use: enterprise reference + type baselines | Apache-2.0 |
| SAP Fiori | UX (floorplans) | sap.com Fiori floorplan pages returned 403; read SAP-docs/sapui5 913009e3b095 `docs/06_SAP_Fiori_Elements/standard-floorplans-797c323.md` + search snippet of "When to use which floorplan" | list report + object page pairing; worklist; analytical list; overview page; wizard | use in layout-patterns; Fiori web guideline pages themselves UNVERIFIED (403) | SAP-docs repo CC-BY-4.0 (attribute); guideline site terms |
| Adobe Spectrum | architecture (tokens) | spectrum.adobe.com/page/design-tokens/; adobe/spectrum-tokens 1c78755d138e | global → alias → component tiers; never repurpose component tokens | use in tokens-theming | Apache-2.0 |
| Shopify Polaris | UX | shopify.dev/docs/api/polaris; Shopify/polaris-react-archive 3f7954ae42fa (archived) | Polaris now web components; React impl deprecated | reference entry only; token names UNVERIFIED | repo NOASSERTION in API; cite only |
| Fluent 2 | architecture (tokens) | fluent2.microsoft.design/design-tokens; microsoft/fluentui ca03c4c48574 | global vs alias tokens; light/dark/HC themes | naming cross-check only | MIT (LICENSE file; API NOASSERTION) |
| Material 3 | architecture | m3.material.io/foundations/design-tokens/overview (title only; JS-rendered); layout page 404 | ref/sys/comp tier names only | tier names only; body UNVERIFIED | material-web Apache-2.0 (7513f667486a) |
| Ant Design | architecture (theming) | ant.design/docs/react/customize-theme; repo 93ece8a6317f | seed/map/alias + component tokens; default/dark/compact algorithms; cssVar | use as density/theming example | MIT |
| GOV.UK DS | UX / a11y | design-system.service.gov.uk/styles/layout/ | mobile-first single column; two-thirds main column; ≤75 chars measure | use for measure rule | MIT (govuk-frontend a28043000fef); content OGL |
| Apple HIG | visual/UX | developer.apple.com/design/human-interface-guidelines/layout (no body returned) | none verified this round | UNVERIFIED; entry relies on phase-1 known 44pt baseline only | Apple terms |
| Tailwind CSS | technical | tailwindcss.com/docs/theme, /docs/upgrade-guide; repo 30cfc5280204 | v4 CSS-first `@theme`, `@theme inline`, namespace reset, `@config`, `@utility`/`@custom-variant`, renamed scales, browser floor | use in css-architecture | MIT |
| Bootstrap 5.3 | technical | getbootstrap.com/docs/5.3/customize/sass/, /customize/color-modes/, /utilities/api/; repo c9a2cbf10960 | variables before import; map merge/remove; utility API options; `data-bs-theme`, `$color-mode-type` | use in stack-bootstrap | MIT |
| CUBE CSS | architecture | cube.fyi, cube.fyi/exception.html | composition/utility/block/exception; exceptions via data attributes | use as methodology lesson | site terms, cite only |
| Every Layout | architecture | every-layout.dev/layouts/ | intrinsic layout primitives without breakpoints | use as primitive list | book/site terms, names only |
| BEM | architecture | getbem.com/naming redirected to an unrelated domain (not followed) | none fetched | UNVERIFIED; rule written from general knowledge, applies only where project uses BEM | n/a |
| MDN | technical | developer.mozilla.org cascade layers, container queries, logical properties guides | layer precedence (unlayered wins, `!important` reverses), `@container`/`cqi`, logical axes | use in css-architecture | prose CC-BY-SA 2.5; facts only |
| Utopia | technical | utopia.fyi | fluid type/space interpolated between min/max viewport | use: content/marketing only | site terms; trys/utopia-core 135c05142be2 licence null |
| Open Props | technical (tokens) | open-props.style; repo f39ab7c377a0 | custom-property scale; subset imports; JIT props | mention only as optional token layer; never alongside another | MIT |
| DTCG format | technical (tokens) | designtokens.org/tr/2025.10/format/ (first 100k chars) ; community-group 882ebd6716ab | stable CG report 2025-10-28; `$value`/`$type`/`$extensions`; `{a.b}` + `$ref`; types; colour/dimension objects | use in tokens-theming interop | W3C Software and Document License |
| Style Dictionary | technical | styledictionary.com/info/tokens/; repo 795233d9bee6 | transforms + formats; DTCG support; don't mix formats (v4) | use only when multiple outputs | Apache-2.0 |
| Stylelint | technical (debt) | stylelint.io/user-guide/rules/; repo e60149251e9c | confirmed rule names for literals, specificity, duplicates, `!important` | use in ui-debt (when project already has Stylelint) | MIT |
| shadcn/ui | components | ui.shadcn.com/docs/theming; repo f171c8ffcd10 | paired `--x`/`--x-foreground` vars; `.dark`; `@theme inline` mapping | use in stack-react | MIT |
| Nuxt UI | components | ui.nuxt.com theme/design-system, theme/components, theme/css-variables; nuxt/ui v4 branch 7f9a7f96a1ce | app.config `ui.colors` + `ui.<comp>` slots/variants; precedence defaults → app.config → UTheme → ui/class; semantic utilities; `--ui-radius`, `--ui-container` | use in stack-vue-nuxt | MIT |
| Reka UI | components / a11y | reka-ui.com/docs/overview/introduction; repo v2 19df40fb7077 | renamed from Radix Vue at v2; unstyled; `asChild` | use; Nuxt UI dependency asserted from package knowledge, not this page | MIT |
| Radix Primitives | components / a11y | radix-ui.com/primitives/docs/guides/composition; repo 25b1c1f207a7 | `asChild` requires prop spread + ref forwarding + suitable element | use in stack-react | MIT |
| React Aria | components / a11y | react-aria.adobe.com/getting-started; react-spectrum 944367b885a0 | unstyled components; className render props; `data-*` state attributes | use in stack-react | Apache-2.0 |
| Headless UI | components / a11y | headlessui.com; repo eea57cf46fd6 | React + Vue unstyled components list | use as an option only when present | MIT |
| Storybook | technical (verification) | storybook.js.org/docs/writing-stories; repo 925c7d74b76d | CSF stories = isolated states; visual/a11y/interaction tests | use as preview source when present | MIT |
| Linear (extra) | visual | linear.app/now/how-we-redesigned-the-linear-ui | themes from base/accent/contrast; reduced chrome; alignment | reference entry | site terms, cite only |
| SAP-docs/sapui5 (extra) | UX | see Fiori row | floorplan definitions | replaces blocked Fiori site | CC-BY-4.0 |
| Stripe, Notion, Raycast (extra) | visual | not fetched | public-observation hints only | marked "(obs)" in design-references | n/a |
