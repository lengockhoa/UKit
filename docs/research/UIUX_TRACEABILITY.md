# UI/UX Capability — Requirement Traceability Matrix

Date 2026-12-05 · Worktree `UKit-uiux` · Released 3.9.0 (npm latest, tag v3.9.0) built on 3.8.3.

**Sources:** P1 = Phase 1 brief (Permanent UI/UX Design Intelligence Upgrade) · P2 = Phase 2 (Design Engineering, CSS, Reference Intelligence, Reuse) · P3 = Phase 3 (Craftsmanship, Taste, Adaptive Research) · F = Final Review/Consolidation/Release brief. `§n` = section number in that brief.

**Evidence base**
- `yarn -s vitest run tests/uiux` → **11 files, 232/232 passed** (8.59 s, this review). These are the only tests executed here. The full suite and `release:verify` were **not** run.
- Host runs (gathered earlier, consumer repo):
  - Claude Code `claude -p`: the UI prompt named `uiux and delivery`; the backend prompt named `delivery` only.
  - omp headless: the 240 s timeout was hit, but the transcript showed `skills: uiux and delivery` for the UI prompt and no uiux for the backend prompt.
  - Codex `route-task`: routed uiux for UI prompts and not for the negatives.
- `docs/research/UIUX_EVAL.md` (untracked): A/B, **n=1** per scenario, sonnet, 3.8.2 vs candidate, self-built judge. Result: 5 wins, 2 ties, 0 losses. The skill was read in only 1 of 7 runs, and 0 of 7 runs used the helpers.
- npm: `npm view @ngockhoale/ukit dist-tags` = latest 3.8.3 (the brief's 3.8.2 baseline predates it). A/B baseline arm used npm 3.8.2. The release rows below are updated after the 3.9.0 publish.
- Paths: `T/` = `template_project/.claude/`; `U/` = `T/ukit/uiux/`; `R/` = `T/skills/uiux/references/`; tests are under `tests/uiux/`.

**Status key:**
- **V** = VERIFIED
- **IbNV** = IMPLEMENTED BUT NOT VERIFIED
- **PART** = PARTIALLY IMPLEMENTED
- **MISS** = MISSING
- **REG** = REGRESSION
- **N/A** = NOT APPLICABLE
- **EXT** = BLOCKED BY EXTERNAL PREREQUISITE
- **RIP** = REMEDIATION IN PROGRESS — see note

**Notes**
- **[N1]** Another agent is currently editing `src/index/routeCatalog.js`, `src/index/taskRouting.js`, `T/hooks/skill-router.sh`, `T/ukit/index/*` and `tests/uiux/activation.test.js`. Those edits are uncommitted.
- **[N2]** Already fixed in this worktree (uncommitted):
  - `clipped-text` no longer flags sr-only elements (covered by `verify.test.js` "poor.html: objective findings…").
  - `product-ui.md:24` now forbids editing backend/mock behaviour to hide states.

---

## Phase 1 — Design Intelligence Upgrade

| ID | Requirement | Canonical implementation | Activation | Evidence | Status | Gap / remediation |
|---|---|---|---|---|---|---|
| P1-§2 | Discover existing codebase before building | `U/context.mjs` `discoverDesignContext`; route `Reuse`/`Stack` lines | Any routed UI task | context-memory "vue + antd", "next + shadcn + tailwind", "plain html…"; cli "route prints Stack, Reuse…" | V | — |
| P1-§3 | Research and evaluate upstream projects; licences; pinned SHAs | `docs/research/UIUX_UPSTREAM_MATRIX.md` §1–§6; `R/PROVENANCE.md` | Maintainer, one time | Doc sections | IbNV | Medium article returned 403 and its content is unverified (marked in §1) |
| P1-§4.1 | UKit-owned architecture: one skill, refs, helper, command | `T/skills/uiux/SKILL.md`, `R/*` (24), `U/*.mjs`, `T/commands/ukit/uiux.md` | — | activation "replaces frontend-design and is mirrored"; cli tests | V | — |
| P1-§4.2 | Replace frontend-design, no parallel skill | Manifest drops `frontend-design-skill`; adds `uiux-skill`, `uiux-references`, `command-uiux`, `ukit-uiux-scripts` | Install/update | activation "replaces frontend-design and is mirrored" | V | Overlap with the `frontend` pack skill remains — see Architecture check |
| P1-§5.1 | Detect UI vs backend vs mixed work | `U/detect.mjs` `detectUiTask`, `isUiFile`, `isBackendFile` | Prompt, files, plan | detect "UI: %s", "backend-only: %s", "mixed UI + backend is UI", "plan text can establish UI work", "windows paths" | V | — |
| P1-§5.2 | Proportional depth light/standard/deep | `detect.mjs` depth; SKILL depth table | Routed | detect "deep for redesign…", "standard for a new screen", "light for small tweaks" | V | — |
| P1-§5.3 | Route modules by phase; support cap 2; exceptions recorded | `U/route.mjs` `routeDesign`, `DEFAULT_SUPPORT_CAP=2` | Routed | route "cap of 2 plus recorded exception…", "phase modules…", "stack not counted in the supporting cap" | V | — |
| P1-§5.4 | 7-level precedence ladder | `route.mjs` `PRECEDENCE`; SKILL §precedence | Always | route "precedence ladder is the exact 7 rules", "reduced-motion and marketing/density conflicts are explicit" | V | — |
| P1-§5.5 | Stack-aware hints; never React hints on non-React; never auto-run the shadcn CLI | `route.mjs` `STACK_IDS`; `R/stack-*.md` | Stack detected | route "vue gets the vue skill hint…", "shadcn hint never auto-runs the CLI", "stack for %j is %s" | V | — |
| P1-§5.6 | Non-UI routes to nothing | `routeDesign` empty load | Backend prompt | route "non-UI detection routes to nothing"; cli "route on a backend prompt says no design work" | V | — |
| P1-§6.1 | `/ukit:uiux` modes improve/audit/polish/system/redesign/mobile/a11y, EN+VI | `T/commands/ukit/uiux.md` | Slash command | Doc only | IbNV | No test drives the command markdown; behaviour comes through the helpers |
| P1-§6.2 | Empty-args behaviour, plain yes/no confirmation, report format | `uiux.md` | Slash command | Doc only | IbNV | Same as above |
| P1-§6.3 | Helper CLI exit codes 0/2/3/4/1 | `U/uiux.mjs` `main` | CLI | cli "help exits 0; no command / unknown command exit 4", "capabilities exit code follows canRender…", "verify usage errors exit 4…" | V | — |
| P1-§6.4 | Helper writes only to own storage (+DESIGN.md) | `uiux.mjs` | CLI | cli "writes only under .ukit/storage/uiux (and DESIGN.md on memory init)" | V | — |
| P1-§7.1 | Automatic routing from UI prompts (no skill naming) | uiux entry `src/index/routeCatalog.js:46` (+ mirror `route-catalog.mjs`); `skill-router.sh` | UserPromptSubmit / route-task | activation "prompt fires: %s", "backend prompt stays silent: %s"; host runs gathered earlier | V | — |
| P1-§7.2 | Automatic routing from UI file evidence | Catalog file regex; `taskRouting.js` | Target files | activation "UI file fires: %s", "vague prompt + UI target file loads uiux…" | V | — |
| P1-§7.3 | Domain skills keep their slot (yield logic) | `taskRouting.js:1842`, `route-task.mjs:3633`, `skill-router.sh:1828` (score -6) | Non-visual domain prompt | activation "non-visual domain prompt keeps its domain skill slot: %s", "design intent keeps uiux even with a test/docker word" | V | Logic is triplicated in 3 runtimes (JS/MJS/bash) — see Architecture check |
| P1-§7.4 | Edit-time advisory once per task (Claude + omp) | `T/hooks/edit-hint.mjs` `uiuxAdvisory` (line 163); omp `.omp/hooks/pre/ukit-bridge.js` | PostToolUse Edit/Write | activation "first UI-file edit emits one Claude advisory…", "omp gets plain text", "silent for backend files…" | V | Codex has no hooks; it relies on the instruction line |
| P1-§7.5 | Routing gaps: AI-chat (F) and landing-page (G) prompts | AI-workspace catalog signals; imperative "Design …" gate in `isInformationalPrompt` (3 copies) | Prompt | activation.test.js (F/G prompts, regression test fails on old code); EVAL round 2: F, G routed `uiux` | VERIFIED | commits 448694b8, 59f97cc9 |
| P1-§7.6 | Hook injection under `claude -p` | `skill-router.sh` | Headless | EVAL round 2: router state persisted `uiux` in 4/4 headless runs | VERIFIED | round 1 cause was the informational misclassification, not the hook |
| P1-§7.7 | Routed skill actually followed by the model | `firstSteps` compact block, `skill-router.sh`, `route-task.mjs` | Router injection | EVAL round 2: helper `route` used 4/4 (round 1 0/7), browser verify 3/4, honest disclosure 4/4 | PART | n=1; verification advisory, not enforced (F skipped it, disclosed) |
| P1-§8.1 | DESIGN.md memory: sections, tokens referenced by path | `U/memory.mjs` `SECTIONS`, `initDesignMemory` | `memory init` / route | context-memory "init creates DESIGN.md referencing tokens by path…", "memory skeleton has Architecture layers…" | V | — |
| P1-§8.2 | Never overwrite; reuse an existing equivalent | `initDesignMemory` | init | context-memory "never overwrites, even with force", "reuses an existing equivalent and creates no second file" | V | — |
| P1-§8.3 | Approved decisions immutable; scoped overrides | `recordDecision`, `scopeMatches` | decide | context-memory "approved decision is not silently changed…", "scope override only visible to a matching route", "approved without evidence is not "verified"…" | V | — |
| P1-§8.4 | Memory consistency across sessions / consumers | DESIGN.md on disk | — | None | PART | No cross-session or consumer-repo run recorded |
| P1-§9 | Professional standards (typography, colour, layout, a11y, anti-defaults) | `SKILL.md` anti-default list; `R/typography-density`, `color`, `layout-patterns`, `accessibility`, `web-interface-guidelines` | Loaded by phase | Doc only; route loads modules (route tests) | IbNV | Quality only evidenced by n=1 eval; density regressions in A and E; contrast 3.82:1 in new-C |
| P1-§10.1 | Lean UI engineering: reuse before create, inventory | `U/inventory.mjs`; `R/engineering-reuse.md` | `inventory` cmd | inventory "duplicates: same name in two paths…", "usage counts update live…", "cache is incremental…" | V | EVAL: 0/7 runs invoked inventory (see P1-§7.7) |
| P1-§10.2 | UI debt detection | `U/debt.mjs` `FILE_RULES` | `debt` cmd; edit-hint debt line | debt (8 tests); activation "emits a compact debt line with line numbers" | V | — |
| P1-§11 | Interaction/UX quality: states, focus, motion, feedback | `R/interaction-motion.md`, `product-ui.md` | Phase modules | verify "keyboard + steps on a form: submit shows success, focus returns" | PART | Only focus/submit is verified by a test; loading/empty/error state coverage is instruction-only |
| P1-§12.1 | Zero-dependency browser verify, screenshots, multiple viewports | `U/verify.mjs` `runVerify`, `U/cdp.mjs`, `U/browser.mjs` | `verify` cmd | verify "poor.html: objective findings, PNG screenshots, browser process gone", "parseViewports…" | V | — |
| P1-§12.2 | Objective rules (overflow, contrast, labels, alt, clipped, …) | `U/audit-script.mjs` (13 rules) | verify | verify "poor.html…" (sr-only not flagged) | V | `focus-style-missing` is heuristic only |
| P1-§12.3 | Graceful fallback without Chromium | `discoverBrowserCapabilities` | verify | verify "env pointing to nothing: exit 2, limitation…", "found executable that cannot launch…" | V | — |
| P1-§12.4 | Visual honesty: `pending-model` until reviewed | `visualInspection` status; `U/review.mjs` | verify/review | verify "poor.html…" (pending-model), "partial review reports not all screenshots reviewed" | V | — |
| P1-§13 | Bounded critique cap light 1 / standard 2 / deep 3; continue only while objective findings shrink | `review.mjs` `MAX_CYCLES`, `critiquePlan` | `critique` cmd | verify "critique: continue on first cycle…", "critique: stops on unchanged objective set…", "critique with no runs does not continue" | V | — |
| P1-§14.1 | Target authorization (no external hosts unless opted in; file:// inside root; redirect guard) | `verify.mjs` `authorizeTarget`, `LIMITS` | verify | verify "allow-host opts in explicitly", "file:// only inside the project root", "CLI exits 4 for an external host…", "redirect to a non-allowed origin aborts…" | V | — |
| P1-§14.2 | Supply chain: no auto-fetch, pinned provenance, licences | `R/PROVENANCE.md` Update procedure; no fetch in `U/*` (grep) | — | grep for fetch calls (none) + doc | IbNV | No test asserts the absence of network calls |
| P1-§15 | Context efficiency: load by phase, compact lines, caches | `route.mjs` load list; `context.mjs` cache; `inventory` incremental | Routed | context-memory "cache hit, invalidated by token-file change…"; inventory "cache is incremental…"; cli "route prints Load line…" | V | Token cost not measured (EVAL new-E: $2.07 / 43 turns) |
| P1-§16 | Tests + acceptance | `tests/uiux/*` (11 files) | CI | 232/232 pass | V | The full suite was not run in this review |
| P1-§17.1 | Remove obsolete frontend-design on update | `pruneObsoleteManagedPaths`, `AUTO_PRUNE_OBSOLETE_PREFIXES` (`src/core/runInstallPipeline.js:25`) | `ukit update` | None specific | IbNV | Add an install-pipeline test: old `frontend-design` dir pruned on update |
| P1-§17.2 | Clean stale references | — | — | grep | VERIFIED | 3.9.1: stale dogfood copy removed and test titles renamed; `docs/_baseline` and `docs/pstack` are historical snapshots, intentionally kept |
| P1-§17.3 | Document the canonical architecture | `R/PROVENANCE.md`; research docs; `docs/UIUX_DESIGN_INTELLIGENCE.md` | — | Doc | VERIFIED | Added in 3.9.0: CHANGELOG, CODE_MAP, STATUS, WORKLOG entries |
| P1-§18 | Release: version bump + npm publish same cycle | `package.json` 3.9.0 | — | npm 3.9.0 published 2026-12-05; dist-tag latest=3.9.0; gitHead a5ec3a9a = tag v3.9.0; integrity sha512-6k/dGKvv…eTarMg== matches dry-run; `verify-release --post-publish` PASS | VERIFIED | — |
| P1-§19 | Final deliverable report | — | — | — | MISS | Due after release |

## Phase 2 — Design Engineering, CSS, Reference Intelligence, Reuse

| ID | Requirement | Canonical implementation | Activation | Evidence | Status | Gap / remediation |
|---|---|---|---|---|---|---|
| P2-§2 | Learn from real design systems (foundations, CSS, components) | `R/design-system.md`, `css-architecture.md`, `engineering-reuse.md`; PROVENANCE Phase 2 sources | Phase modules | Doc | IbNV | — |
| P2-§3.1 | Reference catalog (Linear, Vercel, Primer, Stripe, Notion, Raycast, Fiori, Carbon, …) with fit/limits/do-not-use-when | `R/design-references.md` | "like X" prompt | route '"like Linear" adds design-references as a recorded exception…' | V (routing) / IbNV (content) | Content accuracy only doc-sourced |
| P2-§3.2 | User-provided references | `design-references.md` § User-provided references | Prompt | Doc | IbNV | — |
| P2-§4 | CSS framework selection policy (keep existing; greenfield choice) | `R/css-architecture.md:11`; route precedence | Routed | context-memory "competingCss only with 2+ frameworks", "tailwind v3 … vs v4…" (detection) | PART | Detection verified; the selection decision itself is instruction-only |
| P2-§5 | Canonical DS architecture layers | `memory.mjs` Architecture layers; `R/design-system.md` | memory init | context-memory "memory skeleton has Architecture layers mapped to detected paths" | V | — |
| P2-§6 | Tokens as single source (primitive/semantic/component) | `R/tokens-theming.md`; debt `raw-color`, drift | debt | debt "raw-color hit…", "raw-color exceptions…", "drift rules fire above thresholds" | V (enforcement) | Token-tier guidance itself is IbNV |
| P2-§7.1 | CSS maintainability: no `!important`, deep selectors, arbitrary values | `debt.mjs` rules | debt | debt "arbitrary-tailwind, important, inline-static-style…", "deep-selector over 3 compound levels", "magic-number repeated 3x…" | V | — |
| P2-§7.2 | Competing CSS frameworks detection | `debt.mjs` competing-css; `context.mjs` | debt/context | debt "competing-css and duplicate-component…" | V | — |
| P2-§7.3 | Unused / dead CSS detection | `debt.mjs` `unused-class` (3.9.1) | `uiux.mjs debt` | debt tests: dead class flagged; markup/classList/@extend/dynamic-prefix/token/vendor/keyframes skipped; >64 KiB reference → INCOMPLETE; cap 30 | VERIFIED | Static name match only; advisory |
| P2-§8 | Typography & visual rhythm | `R/typography-density.md`, `visual-craft.md` | Phase modules | route "theme / css / layout / typography prompts surface their modules" | PART | Routing verified; outcomes unverified (EVAL density regressions) |
| P2-§9 | Density / adaptive layout intelligence | `typography-density.md`; `product-ui.md:44` | Routed | EVAL A and E density regressions | PART | Needs an objective density check or a re-evaluation |
| P2-§10 | Systematic component reuse | `inventory.mjs` `findDuplicates`, `queryInventory`; debt duplicate-component | inventory/debt | inventory "duplicates…", "detects sibling stories/docs and @limitation; query filters…" | V | EVAL: not invoked by the model (0/7) |
| P2-§11 | Reusable layout/screen patterns | `R/layout-patterns.md`, `data-dense-patterns.md`; inventory pattern classification | Routed | inventory "pattern classification, layouts and hooks kinds" | V (classification) / IbNV (patterns) | — |
| P2-§12 | Project UI inventory & catalog | `inventory.mjs` | `inventory` cmd | inventory (8 tests); cli "inventory text + json, query, live usage" | V | — |
| P2-§13 | Framework-specific guidance (React, Vue/Nuxt, bootstrap) | `R/stack-react.md`, `stack-vue-nuxt.md`, `stack-bootstrap.md`; `frontend-vue` hint | Stack detected | route "stack for %j is %s"; context-memory "nuxt-ui, reka-ui…", "bootstrap 5 + data-bs-theme…" | V (routing) / IbNV (content) | Svelte/Angular have no stack module |
| P2-§14 | Frontend craftsmanship | `R/visual-craft.md`, `art-direction.md` | Routed | route "greenfield landing page: art-direction", "ui-debt joins verify and visual-craft joins critique…" | PART | Craft outcomes only n=1 eval |
| P2-§15 | CSS/UI debt detection with baseline delta | `debt.mjs` baseline | debt | debt "baseline saves then reports delta; bundle and css bytes"; cli "debt text/json, advisory exit 0, baseline delta" | V | — |
| P2-§16 | Visual + engineering quality together | verify + debt + inventory; SKILL "Before done" line | Routed | cli "route prints … Before done lines" | PART | Both halves are not enforced together; the model skipped both in the eval |
| P2-§17.1 | Performance: lab perf (LCP, CLS, long tasks, requests, bytes) | `audit-script.mjs` `perfObserverSource` | verify | perf-palette "counts exactly document + 2 resources per viewport…" | V | — |
| P2-§17.2 | INP / interaction latency | `audit-script.mjs` event/first-input observers; `verify.mjs` `perf.inpMs` (3.9.1) | verify steps/keyboard | perf-palette: real chromium, 100 ms slow click → inpMs > 0; no steps → null | VERIFIED | Lab proxy, not field INP |
| P2-§17.3 | Lean JS: dedupe requests, code-split | `R/engineering-reuse.md:54-55` | Routed | Doc | IbNV | — |
| P2-§18.1 | Permanent integration: manifest, mirrors, instructions | `manifests/platform.full.yaml`; trigger line in `T/../CLAUDE.md`, `AGENTS.md`, `instructions/core.md` | Install | activation "replaces frontend-design and is mirrored" | V | — |
| P2-§18.2 | Packaged artifact stays lean | uiux ~305,620 B / 835 files (3.9.0 measurement) | pack | `tests/integration/packageArtifact.test.js:336` comment | IbNV | Not run in this review; no uiux-specific assertion |
| P2-§19 | Practical evaluation | `docs/research/UIUX_EVAL.md` | — | A/B n=1, 5 wins / 2 ties / 0 losses | PART | n=1, self-built judge; rerun with n≥3 |
| P2-§20 | Completion + npm release | 3.9.0 | — | npm 3.9.0 published 2026-12-05; dist-tag latest=3.9.0; gitHead a5ec3a9a = tag v3.9.0; integrity sha512-6k/dGKvv…eTarMg== matches dry-run; `verify-release --post-publish` PASS | VERIFIED | — |

## Phase 3 — Craftsmanship, Taste, Adaptive Research

| ID | Requirement | Canonical implementation | Activation | Evidence | Status | Gap / remediation |
|---|---|---|---|---|---|---|
| P3-§2 | Four perspectives (visual, UX, FE, product) in review | `review.mjs` `PERSPECTIVE_KEYS` (10 lenses); SKILL lenses | `review record` | review-perspectives "stores perspectives in the review record", "unknown key exits 4…", "non-string value…", "still requires an existing named screenshot" | V (storage) | Quality of perspective judgment is model-dependent |
| P3-§3 | Design is not decoration (purpose-first) | `SKILL.md` direction step; `R/art-direction.md` | Routed | Doc | IbNV | — |
| P3-§4 | Visual taste development | `R/visual-craft.md`, `design-references.md` | Routed | Doc | IbNV | — |
| P3-§5.1 | Colour intelligence module | `R/color.md`; route colour detection | Colour prompt | research-route "colour prompt adds the color module (also vietnamese)" | V (routing) | Content IbNV |
| P3-§5.2 | Contrast correctness | audit `low-contrast` | verify | verify "poor.html…" | V | EVAL new-C shipped 3.82:1 (model did not run verify) |
| P3-§5.3 | Palette facts from page | `paletteInPage` | verify | perf-palette "…palette facts" | V | — |
| P3-§6 | Spatial intelligence, comfortable density | `typography-density.md`; `touch-target-size`, `overlapping-controls` rules | verify | verify "poor.html…" | PART | Comfort/density is not objectively checked; EVAL regressions |
| P3-§7 | Project-first discovery (Design brief) | `memory.mjs` Design brief; context prefill | memory init | research-route "has the Design brief section with all fields and unknown markers", "prefills Palette source from detected token files" | V | — |
| P3-§8.1 | Adaptive research depth (skip/light/focused) | `route.mjs` `researchHints` | Routed | research-route "light-depth edit: skip…", "deep redesign: focused…", "greenfield with explicit brand/palette intent: focused", "visual-direction intent…", "new significant screen…: light", "non-UI task has a skip research field" | V | — |
| P3-§8.2 | Research log, reuse fresh, stale >180 d, never promote | `addResearch`, `researchStatus`, `RESEARCH_STALE_DAYS` | research add/show | research-route "creates memory when missing…", "show lists age and flags stale > 180 days…", "never promotes into decisions", "researchStatus: fresh match…", "fresh matching entry: reuse…", "reuse is reported after…" | V | — |
| P3-§8.3 | Seeds privacy (no codenames/paths/urls) | `researchHints` seeds | Routed | research-route "seeds never contain prompt codenames, project names, paths or urls" | V | — |
| P3-§8.4 | Live internet research by the model | Host WebSearch/WebFetch (model-side); `R/design-research.md` | Focused depth | None | IbNV | No recorded run where the model researched and logged |
| P3-§9 | Research sources (NN/g, DS sites, …) | `R/design-research.md`; `UIUX_PHASE3_SOURCES.md` | — | Doc | IbNV | Some claims marked "not verified" in Phase 3 sources |
| P3-§10 | Trend intelligence without chasing | `R/design-research.md`, `art-direction.md` | Routed | Doc | IbNV | — |
| P3-§11 | Design synthesis (4 lenses → direction) | `SKILL.md` step 4 | Routed | Doc | IbNV | — |
| P3-§12.1 | Preserve functionality: inventory before/after | `R/product-ui.md:21` | Routed | Doc | IbNV | No automated before/after functionality diff |
| P3-§12.2 | Never edit backend/mocks to hide states | `product-ui.md:24` [N2] | Routed | Doc; EVAL new-F tampering observed pre-fix | IbNV | Rule only; no guard detects fixture edits |
| P3-§13 | Image & visual asset craft | `R/visual-craft.md` § Images and visual assets; `image-alt` rule | Routed / verify | verify "poor.html…" (alt) | PART | Alt verified; asset quality instruction-only |
| P3-§14 | Engineer the design (tokens, components, no one-off CSS) | debt + inventory + `R/css-architecture.md` | Routed | debt/inventory tests | V (detectors) | Model adoption unproven (EVAL 0/7 helper use) |
| P3-§15 | Human-like visual review of screenshots | `review record` ledger; `pending-model` | After verify | verify "records a review by basename…", "refuses unknown screenshot and missing reviewer…" | PART | Ledger verified; the actual image review is model-side with no automation/vision routing check |
| P3-§16 | Continuous learning without context bloat | Research log + DESIGN.md decisions; load-by-phase | Routed | research-route + context-memory tests | V | — |
| P3-§17 | Automatic development behaviour | Router + `firstSteps` + edit-hint | Prompt/edit | activation tests; host runs | PART | Skill-following PART (P1-§7.7) |
| P3-§18 | Prevent process/architecture regressions | Single skill + helper; mirror test | — | activation "replaces frontend-design and is mirrored" | VERIFIED | 3.9.1: frontend/frontend-vue point visual work to uiux; triplicated guard is a deliberate mirror kept identical by tests |
| P3-§19 | Acceptance & release | 3.9.0 | — | npm 3.9.0 published 2026-12-05; dist-tag latest=3.9.0; gitHead a5ec3a9a = tag v3.9.0; integrity sha512-6k/dGKvv…eTarMg== matches dry-run; `verify-release --post-publish` PASS; GitHub Release v3.9.0 | VERIFIED | — |

## Final Review (F)

| ID | Requirement | Canonical implementation | Activation | Evidence | Status | Gap / remediation |
|---|---|---|---|---|---|---|
| F-§2 | Recover all previous requirements | This matrix | — | This doc | V | — |
| F-§3 | One canonical architecture, no duplicates | See Architecture check | — | grep + manifest | VERIFIED | 3.9.1: frontend pointers, stale copy removed |
| F-§4 | Real command behaviour | `uiux.mjs` CLI | CLI | cli.test.js (all) | V | Slash-command markdown flow not driven end-to-end |
| F-§5.1 | Automatic activation on real hosts (Claude, omp, Codex) | Router/hook/route-task | Prompt | Host runs gathered earlier (Claude `-p`, omp transcript, Codex route-task) | V (routing) | omp run timed out at 240 s (task incomplete) |
| F-§5.2 | Activation → skill + helpers actually used | `firstSteps` injection | Prompt | EVAL round 2: helpers 4/4, verify 3/4 | PART | n=1; verify advisory |
| F-§5.3 | F/G scenario prompts route | Catalog + informational gate | Prompt | activation tests + EVAL round 2 | VERIFIED | — |
| F-§6 | Audit professional knowledge (refs accuracy, provenance) | `R/*`, PROVENANCE | — | Doc | IbNV | No independent content review recorded |
| F-§7 | Project-first research verification | P3-§7/§8 rows | — | research-route tests | V | Live research run missing (P3-§8.4) |
| F-§8 | Multidisciplinary thinking | `PERSPECTIVE_KEYS` | review | review-perspectives tests | PART | Outcome quality unproven |
| F-§9 | Actual visual craftsmanship | — | — | EVAL n=1 (density/contrast regressions) | PART | Re-evaluate at n≥3 |
| F-§10 | Functional completeness | `product-ui.md:21,24` | — | EVAL new-F tampering (pre-fix) | PART | Rule added [N2]; no re-run |
| F-§11 | CSS architecture audit | debt rules | — | debt tests | VERIFIED | Dead CSS added in 3.9.1 (P2-§7.3) |
| F-§12 | Component/layout reuse audit | inventory | — | inventory tests | V | Adoption unproven |
| F-§13 | JS, data loading, perf | perf observers; `engineering-reuse.md` | verify | perf-palette test | VERIFIED | INP lab proxy added in 3.9.1; request-dedupe is still rule-only |
| F-§14 | Accessibility + responsive | audit rules; viewports; reduced-motion/dark | verify | verify "poor.html…", "baseline comparison after a fix, dark theme + reduced motion accepted", "keyboard + steps on a form…" | V | `focus-style-missing` heuristic |
| F-§15 | Design memory verification | memory.mjs | — | context-memory + research-route tests | V | Cross-session not shown (P1-§8.4) |
| F-§16 | Before/after evaluation scenarios A–G | `UIUX_EVAL.md` | — | n=1, 5W/2T/0L; F/G unrouted; new-D only `node --check` | PART | Rerun n≥3 with external judge; round 2 = process only |
| F-§17 | Visual evidence + regression testing (baseline) | verify baseline | verify | verify "baseline comparison after a fix…" | V | — |
| F-§18.1 | Routing precision (negatives silent) | Catalog + yield | Prompt | activation "backend prompt stays silent: %s", "backend file stays silent: %s", "backend-only prompt + backend file does not load uiux" | V | — |
| F-§18.2 | Resource efficiency (tokens/turns) | load-by-phase, caches | — | EVAL new-E $2.07 / 43 turns | PART | Not measured post-fix |
| F-§19.1 | Owner STOP honoured | `uiux.mjs` `stopped` | CLI | cli "verify exits 3 and starts nothing", "guard: other session / none is not stopped" | V | — |
| F-§19.2 | Sol advisor / lifecycle compatibility (no approval loops) | `SKILL.md` roles | — | Doc | IbNV | — |
| F-§20 | Lean code, final consolidation | — | — | grep | PART | See Architecture check |
| F-§21 | Remediate findings | [N1], [N2] | — | clipped-text fixed (verify test); rule added | PART | RIP items closed except advisory verification |
| F-§22 | Testing strategy (batched full suite) | `test-batches.mjs`; `scripts/release/verify-release.mjs` | — | `yarn release:verify` on main @19c3810a: consistency 95 files/1263 pass, artifact smoke, doc contracts, handoff lane, core suite 4/4 batches, pack dry-run — "All release checks passed" (exit 0, 878 s) | VERIFIED | First two gate runs failed on stale gitignored live mirrors (root CLAUDE/AGENTS render, `.claude/` copies) — synced, not weakened |
| F-§23.1 | npm publish candidate | publish guard (verify PASS + independent APPROVED receipt, reviewer claude-sonnet-5-5) | — | npm 3.9.0 published 2026-12-05; dist-tag latest=3.9.0; gitHead a5ec3a9a = tag v3.9.0; integrity sha512-6k/dGKvv…eTarMg== matches dry-run; `verify-release --post-publish` PASS | VERIFIED | — |
| F-§23.2 | Consumer registry install verification | `npm install @ngockhoale/ukit@3.9.0` from registry (no tarball/link) + `ukit install` in a fresh temp git project | UserPromptSubmit hook | `/ukit:uiux` command, uiux skill (24 refs) + helper present, `frontend-design` absent; hook routes uiux + first-steps for employee page / AI chat / Vietnamese settings screen; migration, CLI, API pagination, README prompts route no uiux | VERIFIED | `ukit update` upgrade path from 3.8.3 covered by install-pipeline tests, not re-run on a consumer |
| F-§24 | Final acceptance criteria | — | — | — | PART | Depends on release |
| F-§25 | Final owner report (Vietnamese) | — | — | — | MISS | After release |

---

## Architecture check

**Canonical chain**
1. **command:** `T/commands/ukit/uiux.md`, or no command at all (natural-language prompt).
2. **router:** the uiux catalog entry, mirrored in `src/index/routeCatalog.js:46` and `T/ukit/index/route-catalog.mjs`. Consumed by:
   - `T/hooks/skill-router.sh` (Claude Code / omp)
   - `route-task.mjs` (Codex / manual)
   - `taskRouting.js` (src)
   - Router injection includes the `firstSteps` block.
3. **edit-time hint:** `T/hooks/edit-hint.mjs`.
4. **skill:** `T/skills/uiux/SKILL.md` plus `references/*` (24 files), loaded by phase.
5. **helper:** `U/uiux.mjs`, which runs detect → route → context → inventory → debt.
6. **memory:** `DESIGN.md` (via `memory.mjs`), plus `.ukit/storage/uiux/` for caches, runs and reviews.
7. **verify:** `verify.mjs` + `cdp.mjs` + `audit-script.mjs` (Chromium over CDP).
8. **review:** `review.mjs` (review ledger, perspectives, critique cap).
9. **wiring and distribution:**
   - Codex reaches the skill through the `.codex/skills` → `.claude/skills` symlink.
   - omp reads `.claude/skills`.
   - There are no separate command copies to drift.

**Duplicate, competing or obsolete mechanisms**

| # | Finding | Paths | Severity | Remediation |
|---|---|---|---|---|
| A1 | `frontend` pack skill competes with uiux on UI prompt/file signals (catalog order 3 vs uiux 2.5). The manifest has `enabledByDefault: true` (line ~375) but its SKILL.md frontmatter says `false`, which is inconsistent. | `manifests/platform.full.yaml` (`frontend-pack-skill`); `template_project/.claude/skills/frontend/SKILL.md` | High | Decide: fold into uiux, or narrow `frontend` to non-visual FE plumbing. Reconcile the `enabledByDefault` flag. |
| A2 | uiux yield logic is triplicated across three runtimes. Mirroring is by design, but there is a drift risk. | `src/index/taskRouting.js:1842`, `T/ukit/index/route-task.mjs:3633`, `T/hooks/skill-router.sh:1828` | Medium | Keep the parity tests (activation route-task + hook cases). Consider generating the bash rules from the catalog. |
| A3 | Dogfood copy `.claude/skills/uiux/SKILL.md` in this repo is stale vs template (08:10 vs 09:36). | `.claude/skills/uiux/SKILL.md` (gitignored) | Low | Refresh via `ukit update` in the repo. |
| A4 | Leftover "frontend-design" names | `docs/_baseline/skill-wordcounts.txt:14`; `docs/pstack/c82/GAP_ANALYSIS.md:147`; test names "premium frontend design" in `tests/index/taskRouting.test.js:571`, `tests/hooks/skillRouterHook.test.js:545`, `tests/integration/installPipeline.test.js:5135` | Low | Rename the tests; mark the baseline/history docs as historical. |
| A5 | Obsolete `frontend-design` install removed only by generic prefix pruning, with no specific test | `src/core/runInstallPipeline.js:25` | Medium | Add a regression test. |
| — | Complementary, not duplicates: `webapp-testing` (Python Playwright; referenced by `R/verification.md:43`), `canvas-design` (static art), `frontend-vue` (stack hint) | — | — | Keep. |

---

## Gaps summary (non-V rows, by priority)

**P0 — blocks the release claim**
1. P1-§7.7 / F-§5.2: skill-following improved to helpers 4/4, verify 3/4 in round 2 (n=1); verification stays advisory. **PART**
2. P1-§7.5 / F-§5.3: F and G now route (tests + round 2). **VERIFIED**
3. P1-§7.6: hook injection under `claude -p` confirmed in round 2 (4/4). **VERIFIED**
4. F-§22: `yarn release:verify` PASS on the merged main (core suite in 4 batches). **VERIFIED**
5. P1-§18 / P2-§20 / P3-§19 / F-§23.1: 3.9.0 published, registry parity checked. **VERIFIED**
6. F-§23.2: clean registry consumer install + hook routing probe. **VERIFIED**

**P1 — quality claims not proven**
7. F-§16 / P2-§19 / F-§9: evaluation is n=1 with a self-built judge; density regressions (A, E) and contrast 3.82:1 (C). **PART** Rerun with n≥3.
8. A1 / F-§3 / P3-§18: `frontend` pack skill overlap and the inconsistent `enabledByDefault`. **PART**
9. P2-§9 / P3-§6 / P2-§8: density and typography outcomes are not objectively checked. **PART**
10. F-§10 / P3-§12.1–2: functionality preservation and the no-fixture-tampering rule are instruction-only and have not been re-evaluated. **IbNV/PART**
11. P3-§15 / F-§8: the actual screenshot review is model-side; only the ledger is verified. **PART**
12. P1-§11: loading/empty/error state coverage is instruction-only. **PART**

**P2 — engineering gaps**
13. P2-§7.3 / F-§11: dead/unused CSS detection — `unused-class` rule in 3.9.1. **VERIFIED**
14. P2-§17.2 / F-§13: INP lab proxy `perf.inpMs` in 3.9.1. **VERIFIED**
15. P1-§17.1 / A5: real registry upgrade 3.8.3 → 3.9.0 (`ukit update`): frontend-design pruned, backup under `.claude/ukit/.ukit/backups/`, user skill kept. **VERIFIED**
16. P2-§4: framework selection decision is instruction-only. **PART**
17. F-§18.2: tokens/turns were not re-measured. **PART**
18. P1-§8.4: cross-session memory consistency not shown. **PART**
19. P3-§8.4: no recorded live-research run. **IbNV**
20. P2-§18.2: pack size assertion is a comment only. **IbNV**
21. P1-§14.2: no test asserts "no network". **IbNV**

**P3 — docs and hygiene**
22. P1-§17.3: CHANGELOG, CODE_MAP, STATUS, WORKLOG entries added for 3.9.0. **VERIFIED**
23. P1-§17.2 / A3 / A4: stale dogfood copy and leftover names. **PART**
24. P1-§3: Medium article unverified (403). **IbNV**
25. P1-§6.1–2: command markdown not driven end-to-end. **IbNV**
26. P1-§9, P2-§2, §3.2, §17.3, P3-§3, §4, §9–§11, F-§6, F-§19.2: knowledge and markdown-only rows. **IbNV** These need a content review, not code.
27. P1-§19 / F-§25: final owner report. **MISS** (after release)
