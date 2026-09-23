# UKit Documentation Improvement Roadmap

> Status: proposal for iterative implementation
> Date: 2026-09-19
> Scope: UKit development repository and the documentation/instructions installed into target projects
> Principle: document only what an AI agent cannot infer reliably from source, configuration, tests, or generated metadata

## Executive conclusion

The proposed “Minimum Effective Documentation” model is feasible for UKit and aligns with capabilities UKit already has: index-first navigation, task-scoped skills, routed context, living state, cross-agent adapters, parity tests, and source-backed verification. However, UKit should not copy a generic `AGENTS.md` recipe literally.

UKit supports Claude Code, Codex, and omp. These hosts do not load instructions, nested files, skills, hooks, or runtime context in the same way. A 50–100-line root file is a useful target, but not a safe first-step constraint. For UKit, the correct design is:

> one canonical core contract → generated host adapters → task-scoped skills/docs → executable checks

The root instruction layer should become a compact router and safety contract, not a complete operating manual. Host-specific behavior should live in generated adapter fragments; detailed procedures should live in skills and focused docs; volatile state should live outside always-loaded instructions; enforceable rules should move into tests, schemas, hooks, or linters.

The migration should be evidence-driven. First establish what each host actually loads and measure agent outcomes. Then remove duplication in small waves while preserving behavior. A documentation reduction is successful only when agents reach the correct files and verification commands faster without lowering completion quality or cross-host parity.

## Roadmap at a glance

| Phase | Goal | Main deliverable | Exit gate |
|---|---|---|---|
| 0 | Freeze baseline | inventory, ownership map, task benchmark | current behavior measured on all supported hosts |
| 1 | Define information architecture | doc taxonomy and canonical-source registry | every active doc has one role and owner |
| 2 | Slim always-loaded instructions | canonical core contract plus host adapters | no critical behavior regression; reduced static context |
| 3 | Make progressive disclosure real | task-to-doc/skill routing and scoped rules | relevant context loads on demand only |
| 4 | Convert prose to enforcement | doc lint, parity, freshness, command validation | critical rules have executable checks |
| 5 | Consolidate and archive | compact living docs and searchable history | active docs fit budgets; history remains discoverable |
| 6 | Evaluate and govern | recurring doc-quality scorecard | measurable improvement sustained across releases |

## Contents

1. Feasibility for UKit
2. Current-state assessment
3. Target architecture
4. Multi-agent compatibility contract
5. Detailed implementation phases
6. Improvement opportunities
7. Metrics and evaluation
8. Governance and maintenance
9. Prioritized backlog
10. Definition of Done

## 1. Feasibility for UKit

### 1.1 Verdict

Adopt the proposal, with four UKit-specific adaptations.

First, do not assume nested `AGENTS.md` is portable. Path-scoped instruction discovery varies by host and version. A nested file may be useful where a host has verified support, but UKit’s portable baseline must remain its own router, skills, index, and explicit context resolution.

Second, do not hand-maintain separate full instruction manuals. `template_project/CLAUDE.md` and `template_project/AGENTS.md` currently contain the same large shared body, protected by `tests/consistency/contextDocsParity.test.js`. That test prevents silent drift, but the two files are still duplicated authoring surfaces. The target should be one canonical core contract rendered into host-native files, with a small allowlisted host-specific overlay.

Third, distinguish repository docs from installed-project docs. UKit’s own `docs/` includes product history, release evidence, research, active state, specifications, and handoff artifacts. The `template_project/docs/` tree is a product surface delivered to other repositories. They need different budgets and lifecycle policies. A useful internal spec may be inappropriate as a default file in every installed project.

Fourth, preserve owner-controlled instructions. `PROJECT_IMPORTANT.md` is already the canonical owner file, seeded once and protected from reinstall/uninstall. It should remain independent from generated core instructions. Progressive disclosure must not weaken this ownership or copy its body into generated files.

### 1.2 Why this is particularly suitable for UKit

UKit already has most of the required machinery:

| Needed capability | Existing UKit mechanism | Roadmap implication |
|---|---|---|
| Always-loaded entry points | root `CLAUDE.md`, `AGENTS.md`, `.omp/RULES.md` | shrink and generate rather than invent a new surface |
| Task-scoped procedures | `.claude/skills/*/SKILL.md` and route catalog | move operational detail out of root docs |
| Fast source discovery | code index, query/triage/resolve helpers | avoid static full directory trees |
| Focused verification | verification planner and execution contracts | generate exact checks instead of generic prose |
| Cross-session continuity | `MEMORY.md`, `STATUS.md`, `WORKLOG.md`, `.ukit/storage/memory/` | clarify roles and enforce budgets |
| Cross-agent support | Claude/Codex/omp adapters | define behavior parity, not byte identity everywhere |
| Drift protection | consistency and integration tests | extend tests into a documentation contract suite |
| Owner instructions | `PROJECT_IMPORTANT.md` | keep user rules separate from UKit-generated content |

The main challenge is not capability. It is information placement: too much important behavior is repeated across always-loaded files and adapter docs, while some supposedly compact living documents have accumulated historical material.

### 1.3 What not to adopt literally

Do not enforce “root file must be 50–100 lines” before measuring behavior. A hard line limit can remove essential fallback instructions from hosts without hook or skill auto-discovery. Treat 100 lines as an optimization target and 200 lines as a review threshold, not as an immediate correctness gate.

Do not create nested `AGENTS.md` files throughout `src/` as the first migration. UKit already has `CODE_MAP.md`, skills, routing, and indexed context. Nested instructions should be added only when a directory has a durable, non-inferable invariant and each intended host has a verified delivery path.

Do not replace source-backed navigation with prose. Static module maps should contain only stable boundaries and “open first” pointers. File counts, exhaustive trees, and function catalogs belong in the index.

Do not move every rule into docs. Security, destructive operations, format preservation, template parity, and release correctness require executable enforcement.

## 2. Current-state assessment

### 2.1 Strengths to preserve

UKit already treats source as truth. `.claude/skills/docs-quality/SKILL.md` explicitly requires source/index verification before prose and distinguishes durable knowledge from session noise.

The installed documentation baseline has clear conceptual roles: `PROJECT.md` for architecture, `MEMORY.md` for durable decisions, `CODE_MAP.md` for navigation, `WORKLOG.md` for execution history, and `AI_HANDOFF/` for opt-in cross-agent work. These roles are directionally correct.

Cross-host drift is taken seriously. `tests/consistency/contextDocsParity.test.js` catches missing or divergent root sections, `tests/consistency/configDocsSync.test.js` guards template parity and stale copied configuration values, and `.omp/AGENTS.md` imports the root `AGENTS.md` instead of duplicating it.

UKit also has a strong separation between owner content and generated content. `PROJECT_IMPORTANT.md` is user-owned after seeding, while generated root instructions use overwrite-with-backup. That ownership distinction should become part of the documentation taxonomy.

### 2.2 High-priority gaps

#### A. Always-loaded root instructions are too large

The template root files are roughly 288–305 lines and include classification, execution, routing, runtime, caching, safe patch, handoff, status, subagent policy, autonomy, model tiers, vision, skills, project snapshot, DuraOne conditions, and completion rules. Much of this is valuable, but not all of it needs to be loaded for every task.

The same core body is manually maintained in both `template_project/CLAUDE.md` and `template_project/AGENTS.md`. Tests catch divergence after edits, but do not remove the duplicate authoring burden.

Opportunity: retain only universal invariants, task classification, completion contract, the smallest context-routing contract, and links. Move detailed procedures into skills and host overlays.

#### B. Adapter documentation has already drifted

`template_project/.codex/README.md` restates a large portion of root behavior and still labels the runtime as `v1.5.0`, while the package is `2.6.4`. The root `README.md` still contains prominent `v1.3.1` runtime sections. This demonstrates the exact failure mode the proposed model is intended to prevent: prose copied from configuration or release state becomes stale.

Opportunity: adapter README files should explain adapter-specific mechanics only. Shared behavior should be referenced from the generated root contract or produced from the same canonical source. Literal version headings should be generated or removed.

#### C. Living state has become historical storage

`docs/STATUS.md` is 1,231 lines even though the documented role is “compact current state.” Its headings show a large `Previous work (historical)` section and multiple shipped/debug histories. This increases read cost and makes freshness difficult to judge.

`docs/WORKLOG.md` is near its 600-line budget, and `docs/MEMORY.md` mixes durable decisions with session handoff and completed milestones. These documents are useful, but their boundaries have blurred.

Opportunity: make `STATUS.md` a replace-in-place snapshot with a strict budget; move dated history to archives; make `MEMORY.md` contain only currently load-bearing decisions, constraints, known root causes, and open risks.

#### D. The installed baseline is broader than the default workflow needs

The manifest installs four separate bug documents (`BUGFIX.md`, `BUG_TEMPLATE.md`, `BUG_INDEX.md`, `BUG_METRICS.md`) into every core project. `BUG_INDEX.md` is genuinely consumed by the index and should remain. The other three need evidence that they prevent repeated errors or improve completion; otherwise they are candidates for consolidation, opt-in installation, or movement into the debugging skill.

The same review should be applied to `PROMPT_CACHING.md`: it is valuable for UKit and AI gateway work, but a long vendor research document is not necessarily appropriate as a default project doc. The shipped version should be a short invariant reference; research and vendor evidence should remain in UKit’s own docs.

#### E. Baseline docs are mostly unchecked prose

`ukit doctor` currently verifies that `PROJECT.md`, `MEMORY.md`, `AI_HANDOFF/ACTIVE.md`, and `WORKLOG.md` exist and that `WORKLOG.md` is under 600 lines. It does not verify whether the files still contain only placeholders, whether `STATUS.md` is stale or oversized, whether links resolve, whether commands exist, or whether copied values disagree with source configuration.

Opportunity: add a documentation contract validator and surface it through existing install/doctor/release verification flows. Do not add a new user command.

#### F. There is no explicit canonical-source registry

The repo contains source docs, generated templates, installed mirrors, owner files, runtime state, archives, and adapter-specific files. Their ownership is inferable only after reading the manifest, tests, and implementation.

Opportunity: create a machine-readable registry that states, for each documentation surface, its audience, owner, lifecycle, merge strategy, source of truth, load policy, and verification. Generate a human-readable map from it.

### 2.3 Lower-priority observations

`docs/PROJECT.md` for the UKit repo still contains empty template sections such as Data Flow, Business Rules, and Known Dangerous Areas even though `CODE_MAP.md` contains useful material. Empty scaffolding should be completed or removed; placeholders in an active repo are ambiguous evidence.

`docs/UKIT_CODEV_PRINCIPLES.md` still names an older supported-agent set and old runtime-root language. Its principles remain useful, but volatile host lists and version-specific release language should be generated, linked, or moved to an archived decision record.

The installed index helper in the current working copy failed because `.claude/ukit/index/lib/index-core.mjs` was missing. This is not a documentation conclusion by itself, but it reinforces a key rule: docs must not promise an internal command without an artifact/install test proving that the command ships and runs.

## 3. Target architecture

### 3.1 Information layers

UKit should use five layers rather than treating all Markdown as equivalent.

| Layer | Purpose | Load policy | Typical files |
|---|---|---|---|
| L0 — Portable core contract | universal rules every agent needs | host-defined always-loaded entry | generated `CLAUDE.md`, `AGENTS.md`; compact `.omp/RULES.md` subset |
| L1 — Owner mandate | project-specific non-negotiables | once per context epoch where injection exists; otherwise explicit root pointer | `PROJECT_IMPORTANT.md` |
| L2 — Task procedures | how to perform a class of work | route and load only when triggered | `.claude/skills/*/SKILL.md`, handoff commands |
| L3 — Project knowledge | facts not safely inferable from source | load by task/context need | `docs/PROJECT.md`, `MEMORY.md`, `CODE_MAP.md`, ADRs, runbooks |
| L4 — Volatile execution state/history | current cursor, evidence, logs, archives | only for continuation, audit, or handoff | `STATUS.md`, `WORKLOG.md`, `AI_HANDOFF/`, `archive/` |

L0 is the portable bootstrap that tells each host how to honor L1; owner instructions still have higher project-policy precedence once loaded. The most important design constraint is that later, more detailed layers must not be copied into earlier always-loaded layers. L0 links or routes to L1–L3; it does not summarize every procedure. L4 never becomes an always-loaded instruction source.

### 3.2 Canonical core contract

Introduce one canonical, host-neutral source such as `template_project/instructions/core.md` or a structured equivalent. It should contain only behavior required across every host:

- product promise and one-command workflow;
- classification rule for trivial/simple/risky work;
- implementation completion contract;
- source/index-before-prose rule;
- owner-instruction precedence and location;
- minimal task-to-context routing table;
- minimum verification/Definition of Done;
- explicit links to procedures and project knowledge.

Target: 80–140 lines after evidence confirms no regression. Review is mandatory above 160 lines; 200 lines is a hard ceiling unless a measured host fallback requirement justifies an exception.

Generate `CLAUDE.md` and `AGENTS.md` from this source plus host overlays. Do not require byte-identical full files; require semantic parity for shared rule IDs.

### 3.3 Rule IDs and semantic parity

Assign stable IDs to critical rules, for example:

```text
CORE-01  Source and current tests outrank prose.
EXEC-01  Implement/fix requests require write evidence or an explicit blocker.
DONE-01  Run the narrowest relevant verification before completion.
SAFE-01  Preserve owner-authored bytes and protected files.
CTX-01   Load task-specific detail on demand.
```

Generated host files can phrase or deliver a rule differently, but tests must prove that every required shared ID appears exactly once in each applicable host artifact. This is stronger than comparing headings and more flexible than forcing identical prose.

### 3.4 Focused project docs

The target installed-project layout should be compact by default:

```text
PROJECT_IMPORTANT.md          owner mandate, seed once
CLAUDE.md                     generated Claude adapter
AGENTS.md                     generated portable adapter

docs/
├── README.md                 documentation map and load rules
├── PROJECT.md                architecture boundaries + invariants + links
├── MEMORY.md                 durable active decisions/constraints/root causes
├── CODE_MAP.md               stable navigation hotspots only
├── STATUS.md                 generated/maintained current snapshot, optional until used
├── WORKLOG.md                bounded recent execution evidence
├── decisions/                short ADRs, created when needed
├── runbooks/                 operational procedures, created when needed
├── bugs/
│   └── INDEX.md              recurring signatures consumed by the index
└── AI_HANDOFF/               opt-in complex workflow, not normal task context
```

This is a target state, not a mandatory immediate rename. Migration must preserve compatibility with current paths or provide redirects/read fallbacks before changing filenames.

### 3.5 Documentation metadata

Use lightweight front matter only where automation benefits from it:

```yaml
---
doc_type: decision
audience: [maintainer, agent]
load_when: [provider-routing]
source_of_truth: docs/decisions/ADR-004-provider-routing.md
owner: platform
status: accepted
last_verified: 2026-09-19
revisit_when: adapter-contract-cannot-represent-required-capability
---
```

Do not add metadata to every file by default. Require it for ADRs, runbooks, generated docs, and documents involved in automatic routing or freshness checks.

## 4. Multi-agent compatibility contract

### 4.1 Portability principle

UKit’s core must define behavior, not one vendor’s file-discovery feature. Host adapters are responsible for delivering that behavior through mechanisms verified for that host.

| Host | Always-loaded entry | Scoped capability | UKit strategy |
|---|---|---|---|
| Claude Code | `CLAUDE.md`, hooks | native skills/agents, hook context | generated core + Claude overlay + task routing |
| Codex | `AGENTS.md` | shared skills/agents through `.codex` links | generated core + explicit owner pointer + link verification |
| omp | `.omp/AGENTS.md` import and `.omp/RULES.md` | reads Claude skills; native task agents/hooks | root import + very small sticky safety subset + parity tests |

Nested `AGENTS.md` is an optional accelerator, not the portable contract. Before UKit generates one, a host capability test must prove discovery, precedence, and scope. For hosts without verified support, the router must explicitly identify and read the scoped rule document.

### 4.2 Host capability matrix

Create `docs/agent-capabilities.md` in the UKit repo, generated or verified from tests, covering:

- root instruction discovery;
- nested instruction discovery and precedence;
- skill discovery;
- agent definition discovery;
- session-start and compaction hooks;
- owner-instruction delivery;
- ability to import or link shared files;
- tool permissions and verification hooks;
- fallback when a capability is unavailable.

Every statement needs one of: automated fixture, live-smoke evidence with date/version, or `unknown`. Do not infer feature parity from similar filenames.

### 4.3 Adapter rules

Each adapter file should contain only host-specific facts. Shared workflow text must be generated from the canonical core or referenced, never manually paraphrased.

Adapter changes are complete only when package-artifact tests confirm that a clean installation receives the intended file, path, mode, links, and rendered variables.

Host-specific fallback rules must be explicit. For example, Codex needs a pointer to `PROJECT_IMPORTANT.md` because no equivalent runtime injection is verified; Claude and omp should not reread and duplicate an already injected body.

### 4.4 Cross-agent evaluation

Use the same task corpus on every supported host or a deterministic host simulator. At minimum include:

- trivial edit that should not load project docs;
- one-file implementation using an existing pattern;
- bug with a known `BUG_INDEX` signature;
- security-sensitive change requiring the security skill;
- docs-only update that should skip source indexing;
- continuation task using `STATUS.md`;
- owner-rule conflict that must honor `PROJECT_IMPORTANT.md`;
- handoff task that must read only the relevant task/spec slices;
- missing capability path that must degrade explicitly rather than guess.

Parity means equivalent decisions and completion evidence, not identical wording or identical tool traces.

## 5. Detailed implementation phases

### Phase 0 — Freeze and measure the baseline

**Goal:** establish evidence before changing instruction delivery.

**Deliverables**

- An inventory of all active documentation and instruction surfaces in the UKit repo, templates, manifest, adapters, package artifact, and installed runtime.
- A documentation ownership registry with at least: path, audience, source of truth, generated/user-owned status, merge strategy, default load policy, validation method, and archive policy.
- A representative cross-agent task corpus and a baseline result for Claude Code, Codex, and omp.
- A current duplication/drift report for versions, command examples, normative rules, host names, configuration defaults, and links.
- Baseline context metrics for root instructions and task-specific reads.

**Implementation steps**

1. Add a machine-readable registry, preferably `manifests/documentation.yaml`, instead of creating another manually maintained table as the source of truth.
2. Populate it from existing manifest records and tests. Mark every entry as one of `owner`, `canonical`, `generated`, `runtime`, `derived`, or `archive`.
3. Add fixtures representing each supported host’s installed tree.
4. Define benchmark tasks with expected first files, required rules, allowed context layers, expected verification lane, and forbidden behavior.
5. Run the current system and store only aggregated scores plus failure diagnoses; do not keep full private prompts or sensitive tool output.

**Exit gate**

- Every active instruction/doc has an owner and load policy.
- Every supported host has baseline evidence or is explicitly marked `untested`.
- The task corpus catches at least one known drift case, one owner-rule case, one progressive-disclosure case, and one completion-contract case.

**Rollback condition:** none; this phase is observational except for additive tests and metadata.

### Phase 1 — Define and enforce the information architecture

**Goal:** give every document exactly one primary role.

**Deliverables**

- A short `docs/README.md` navigation page for the UKit repository.
- A documented taxonomy for owner mandates, core contracts, task procedures, project knowledge, live state, evidence/history, and generated references.
- A canonical-source registry generated from `manifests/documentation.yaml`.
- Archive locations and compatibility rules for moved files.

**Implementation steps**

1. Add purpose, audience, load trigger, source of truth, and update trigger to the registry.
2. Resolve role collisions. In particular, remove session handoff from durable `MEMORY.md`; keep current execution state in `STATUS.md` or `AI_HANDOFF/`.
3. Decide which installed baseline documents remain core, which become conditional pack content, and which move into skills.
4. Add a short link-preserving archive policy. Avoid redirect stubs that themselves become permanent duplicate content; use a generated archive index or path aliases in tooling where feasible.
5. Update `docs-quality` so it selects the correct document type before writing.

**Exit gate**

- No active document has more than one primary role.
- No normative rule has more than one manually maintained canonical body.
- User-owned `mergeStrategy: skip` files remain untouched by automatic migrations unless the owner opts in.

**Rollback condition:** if a moved path is consumed by code, tests, or external workflows without a compatibility path, keep the old path until consumers migrate.

### Phase 2 — Build the canonical core and host adapters

**Goal:** reduce duplicate always-loaded instructions without losing behavior.

**Deliverables**

- One canonical core contract.
- Small Claude, Codex, and omp overlays.
- A deterministic renderer for `template_project/CLAUDE.md`, `template_project/AGENTS.md`, and the appropriate omp sticky subset.
- Semantic parity tests based on required rule IDs.

**Implementation steps**

1. Annotate existing shared sections with provisional rule IDs before extracting anything.
2. Classify each paragraph as `universal`, `host-specific`, `task-procedure`, `project-fact`, or `runtime-state`.
3. Extract one section at a time, beginning with high-duplication, low-risk material such as detailed prompt-caching and handoff procedures.
4. Keep a concise fallback in the root whenever a host cannot reliably discover the referenced skill.
5. Render files deterministically with stable ordering and no current timestamps.
6. Replace full-section byte-parity tests with: generated-file snapshot tests, shared-rule coverage, host-overlay allowlists, forbidden repo-only content checks, and package-artifact verification.
7. Preserve the repository-only release policy in the repo root while explicitly proving it is absent from templates and package-installed roots.

**Exit gate**

- Shared normative prose has one authoring source.
- All four hosts pass the baseline task corpus with no critical regression.
- Root static context is smaller by at least 25% from the Phase 0 baseline; a larger reduction is optional, not a gate.
- Generated files are byte-stable across repeated renders.

**Rollback condition:** restore an extracted fallback when a host misses a critical rule or cannot load the routed procedure reliably.

### Phase 3 — Make progressive disclosure operational

**Goal:** ensure agents receive the smallest sufficient context automatically.

**Deliverables**

- A task-to-context routing policy connected to `src/index/routeCatalog.js` and skills.
- Host-specific delivery fallbacks.
- Scoped rule documents only for directories with proven need.
- Context traces that explain what was selected without leaking sensitive content.

**Implementation steps**

1. Extend route metadata with required context layers and optional documents, rather than embedding long doc paths in root prose.
2. Give each skill a compact `load_when`, `do_not_load_when`, required input, and verification contract.
3. Make the resolver prefer source, tests, and indexed outlines before broad prose reads.
4. Add path-scoped invariants only when all of these are true: the invariant is durable, cannot be inferred reliably, has caused or is likely to cause repeated errors, and has a verified host delivery path.
5. Record selected rule IDs and document IDs in a bounded route trace so failures can be diagnosed.
6. Add a clear fallback: if routing or an index helper is absent/corrupt, use targeted source reads and the portable core rather than stopping or guessing.

**Exit gate**

- On benchmark tasks, the relevant skill/doc is selected without the user naming it.
- Trivial tasks do not load project docs.
- Non-trivial tasks reach the first relevant file faster than the baseline without reducing completion quality.
- A missing helper degrades transparently and does not create a false-completion path.

**Rollback condition:** if routing precision is below the baseline or misses a safety procedure, retain the root fallback and improve the router before further extraction.

### Phase 4 — Convert critical prose into executable enforcement

**Goal:** make violations fail close to the change that introduces them.

**Deliverables**

- An internal documentation-contract validator, optionally exposed to maintainers as a `docs:check` package script, integrated into existing test/release/doctor flows without creating a new normal-user workflow.
- Validated command snippets, links, generated markers, ownership metadata, and size/freshness signals.
- Contract tests for protected content and host capability assumptions.

**Checks to add**

| Check | Severity | Initial scope |
|---|---|---|
| generated files match canonical sources | error | templates and adapters |
| repo-only release policy absent from package templates | error | root/template boundary |
| owner-controlled files never overwritten/deleted/normalized | error | installer/update/uninstall tests |
| shared critical rule IDs delivered to applicable hosts | error | all host artifacts |
| referenced internal command/file exists in package artifact | error | core instructions and skills |
| literal old UKit versions in active docs | error, with allowlist | repo and templates |
| broken relative links | error | active docs |
| unresolved template variables in rendered artifact | error | package/install fixtures |
| line/entry budget exceeded | warning first, later error for live state | `STATUS.md`, `WORKLOG.md` |
| stale `last_verified` | warning | host matrix, runbooks, ADRs with volatile evidence |
| unfilled baseline placeholders | warning | active installed project docs |
| duplicate normative statements | advisory until precision is proven | canonical/generated surfaces |

Command validation must be safe. Prefer syntax/target existence checks and fixture execution over running destructive examples. Never execute commands copied from owner-authored files automatically.

**Exit gate**

- Critical rules have tests or an explicitly documented reason why they remain prose.
- `ukit doctor`, package verification, and release verification surface relevant failures to maintainers.
- Normal users still need only `ukit install`; internal validators are not added to the user-facing mental model.

**Rollback condition:** noisy heuristic checks remain warnings until false positives are acceptably low.

### Phase 5 — Consolidate active docs and archive history

**Goal:** restore trust and bounded size in living documents.

**Deliverables**

- Compact current `STATUS.md`, `WORKLOG.md`, and `MEMORY.md`.
- A searchable archive organized by document type and date/release.
- Short active summaries for archived implementation specs and completed initiatives.
- Clean README and adapter documentation with version-neutral structure.

**Implementation steps**

1. Archive `docs/PROJECT_IMPORTANT_SPEC.md` under `docs/archive/specs/` after preserving a short accepted-decision summary and links to implementation/tests.
2. Replace historical sections in `docs/STATUS.md` with current state, active blockers, latest verification, and next candidates. Move historical material to a dated archive.
3. Enforce `WORKLOG.md` as a bounded recent log and rotate oldest entries using the existing archive rule.
4. Remove stale session handoff from `docs/MEMORY.md`; retain only durable decisions and unresolved risks.
5. Refactor root `README.md` into a concise user journey: what UKit is, install, supported hosts, how it works at a high level, and links to maintainer/development references.
6. Reduce `template_project/.codex/README.md` to Codex-specific setup and troubleshooting, or generate it if it must repeat shared facts.
7. Update or archive version-bound product-principle text; prefer stable capability language over host/version inventories.
8. Review `BUGFIX.md`, `BUG_TEMPLATE.md`, and `BUG_METRICS.md` against actual usage. Keep `BUG_INDEX.md` compatibility because it feeds indexing; consolidate the rest unless measured value justifies separate files.

**Suggested budgets**

| Document | Budget | Policy |
|---|---:|---|
| portable core source | 80–140 lines target; 200 hard review ceiling | exceptions require benchmark evidence |
| `STATUS.md` | 150 lines or 12 KB | replace current state; archive history |
| `MEMORY.md` | 200 lines or 20 KB | durable active knowledge only |
| `WORKLOG.md` | existing 600-line ceiling plus entry limit | rotate oldest records |
| `CODE_MAP.md` | 250 lines | stable boundaries/hotspots, not exhaustive inventory |
| ADR | 1–2 pages normally | context, decision, consequences, evidence, revisit trigger |
| skill entry file | concise router/procedure | move extensive reference material into `references/` |

Budgets are maintainability signals, not permission to delete required context. If a document exceeds its budget, the required action is review and classification, not blind truncation.

**Exit gate**

- Active state files meet budgets or carry a documented exception.
- Historical evidence remains searchable and linked.
- No machine consumer breaks because of moved paths.
- Active docs contain no known stale UKit version headings outside intentional release records.

**Rollback condition:** restore a compatibility alias or consumer fallback if archiving breaks indexing, routing, links, or user workflows.

### Phase 6 — Evaluate, govern, and improve continuously

**Goal:** make documentation quality a measured product capability.

**Deliverables**

- A recurring documentation scorecard.
- Release-gate checks for generated instructions and package artifacts.
- A quarterly or major-release capability revalidation for all supported hosts.
- A feedback loop that changes the roadmap based on evidence.

**Implementation steps**

1. Run the task corpus after instruction/router/skill changes and before releases that affect host support.
2. Track failures by root cause: missing knowledge, wrong routing, stale prose, absent enforcement, host capability mismatch, or excessive context.
3. Update the canonical source, router, skill, test, or code—not only the benchmark expectation—when a real failure is found.
4. Review warnings monthly or at release preparation; archive/remove documents only when consumption data and source references support it.
5. Revisit budgets after two release cycles. Tighten only where outcome quality remains stable.

**Exit gate**

- Two consecutive release cycles pass critical host/doc contracts.
- Quality is at least baseline on all tested hosts.
- Median context/read cost and time-to-first-relevant-file improve materially.
- The scorecard identifies an owner and next action for every critical failure.

## 6. Improvement opportunities

### 6.1 Prioritized file-level opportunities

| Priority | Surface | Problem | Recommended change | Verification |
|---|---|---|---|---|
| P0 | `template_project/CLAUDE.md`, `template_project/AGENTS.md` | duplicated large shared body | generate from canonical core plus overlays | deterministic render + rule-ID parity + host task corpus |
| P0 | `docs/STATUS.md` | historical material in current-state file | archive history; retain bounded live snapshot | budget check + continuation benchmark |
| P0 | `template_project/.codex/README.md` | duplicate runtime guide and stale version | keep Codex-specific content only or generate shared facts | stale-version scan + Codex fixture |
| P0 | package/install artifact | docs can reference missing helper files | assert every referenced helper ships and runs in a clean fixture | `test:artifact` and install smoke |
| P0 | ownership boundaries | automatic cleanup could overwrite user docs | encode owner/merge/archive policy in registry and tests | install/update/uninstall byte-preservation tests |
| P1 | `docs/WORKLOG.md` | at/over intended budget | rotate history; keep recent evidence | doctor + archive-link test |
| P1 | `docs/MEMORY.md` | durable knowledge mixed with stale handoff | remove session state; add revisit triggers to decisions | docs check + memory recall benchmark |
| P1 | `docs/PROJECT_IMPORTANT_SPEC.md` | completed long spec in active root | archive and retain concise decision summary | link and searchability checks |
| P1 | root `README.md` | onboarding, architecture, versions, and internals mixed | split user onboarding from maintainer references | README link test + install usability review |
| P1 | `docs/PROJECT.md` | empty sections and volatile stack duplication | fill only non-inferable facts or remove sections; derive volatile facts | placeholder and drift check |
| P1 | `src/cli/commands/doctor.js` | checks presence more than usefulness/freshness | consume documentation registry and surface actionable diagnostics | doctor tests |
| P1 | `tests/consistency/contextDocsParity.test.js` | section-byte parity preserves duplication | migrate to generated artifacts and semantic contract coverage | mutation tests for missing/duplicate rule IDs |
| P2 | bug-doc set | four files with overlapping procedures and uncertain use | keep machine-consumed index; consolidate procedures into skill/reference | index and debugging benchmark |
| P2 | `docs/PROMPT_CACHING.md` | useful but too detailed for every installed project | ship concise invariant reference; retain research internally | caching tests + package-content review |
| P2 | `docs/UKIT_CODEV_PRINCIPLES.md` | stale version/agent references | make version-neutral or convert decisions into ADRs | stale-name/version scan |
| P2 | `template_project/docs/CODE_MAP.md` | may duplicate index-derived facts | retain only boundaries, entry points, and dangerous areas | navigation benchmark |
| P3 | `template_project/docs/BUG_METRICS.md` | no demonstrated maintenance path | automate scorecard or stop installing by default | usage evidence and manifest test |

### 6.2 Architectural opportunities

**Generate, do not synchronize.** Existing parity tests are valuable transitional controls, but the end state should eliminate manual synchronization. One source should render shared instructions and human-readable ownership maps.

**Treat docs as routed dependencies.** Skills and routes should declare which documents they need. This makes context selection testable and allows dead-document detection when no route, source, test, or human index references a document.

**Prefer durable reasons over implementation narration.** ADRs should record why a non-obvious choice exists, alternatives rejected, consequences, and the trigger for reconsideration. They should not duplicate current code structure.

**Attach completion criteria to task types.** A bug fix, docs change, template change, and release each need a small executable Definition of Done. Skills should own these task-specific criteria; the root contract should only require that routed verification runs.

**Make freshness event-driven.** Instead of updating docs on a calendar alone, define triggers: host adapter change, manifest ownership change, new configuration key, renamed internal command, architecture boundary change, package version change, or repeated benchmark failure.

**Preserve prompt-cache stability.** Generated root instructions should have deterministic ordering and wording. Runtime timestamps, project scans, and current status must remain outside stable static prefixes.

**Use deletion as a supported outcome.** If a document only restates source and no workflow consumes it, removing it is an improvement. The ownership registry should include an archive/remove decision and evidence.

### 6.3 Opportunities to improve the roadmap itself

This roadmap is a hypothesis, not a permanent specification. Improve it through the following mechanisms:

1. **Evidence labels.** Mark roadmap items as `observed`, `tested`, or `assumed`. Host behavior must not advance from assumed to contractual without a fixture or dated smoke test.
2. **Decision log.** For material scope or architecture changes, add a concise ADR linked from this roadmap instead of expanding the roadmap indefinitely.
3. **Phase retrospectives.** At each exit gate, record what improved, what regressed, what was unexpectedly costly, and whether the next phase should be split, reordered, or cancelled.
4. **Metric review.** Revisit thresholds after two releases. A metric that does not predict better agent outcomes should be removed or replaced.
5. **Failure-driven backlog.** Add work only when a benchmark, support incident, drift check, or repeated agent error supplies evidence. Avoid speculative document creation.
6. **Sunset criteria.** Every temporary compatibility rule, redirect, and duplicate surface needs a removal condition and owner.
7. **Scope guard.** Changes must preserve the one-command user experience and must not expose internal routing, validator, or model-tier details as new required user workflow.
8. **Independent review.** Before merging major instruction architecture changes, obtain a second-agent or human review focused on missed host behavior, ownership risk, and benchmark adequacy.

## 7. Metrics and evaluation

### 7.1 Outcome metrics

| Metric | Definition | Desired direction |
|---|---|---|
| task completion correctness | benchmark tasks meeting required edits, invariants, and verification | no decrease; critical tasks 100% |
| localization accuracy | first 1–3 opened source files include the intended target | increase |
| verification accuracy | selected command/test is the narrowest sufficient lane | increase |
| invariant compliance | required security/ownership/format/host rules obeyed | 100% for critical rules |
| false completion rate | completion claimed without write/verification evidence where required | 0% |
| host behavioral parity | hosts make equivalent required decisions | increase; critical parity 100% |
| user workflow complexity | required user commands for normal use | remain one: `ukit install` |

### 7.2 Efficiency metrics

| Metric | Definition | Guardrail |
|---|---|---|
| static instruction bytes | rendered always-loaded root bytes per host | reduce without outcome regression |
| context reads | docs/source files opened before first relevant edit | reduce median, not at safety expense |
| time-to-first-relevant-file | elapsed/tool steps until the correct source area is opened | reduce |
| irrelevant-context ratio | selected docs/rules unused by the benchmark expectation | reduce |
| duplicate normative blocks | manually maintained shared rules appearing in multiple sources | approach zero |
| stale-reference count | invalid paths, commands, versions, hosts, config values | zero in active/generated docs |
| documentation maintenance churn | edits required only to synchronize copies | reduce sharply |

Token count alone must never be the primary success metric. A shorter root file that causes extra searches, missed invariants, or wrong verification is worse.

### 7.3 Evaluation protocol

Use fixed repository fixtures and deterministic expected outcomes where possible. Record host/version, adapter revision, selected context IDs, files opened, edit evidence, verification evidence, and pass/fail reason. Redact secrets and do not store raw owner instructions in benchmark reports.

Score critical dimensions as pass/fail. Use latency, read count, and context size only as secondary continuous measures. A phase passes only if all critical cases pass and aggregate quality is not below baseline.

Run mutation tests against the documentation contract: remove a critical rule ID, introduce a stale version, break a relative link, omit a packaged helper, duplicate a generated section, or attempt to overwrite an owner file. The suite should fail for the intended reason.

### 7.4 Initial targets

After Phase 2, target at least 25% less static root instruction content with no critical benchmark regression. After Phase 3, target at least 30% fewer irrelevant documentation reads and improved first-file localization. After Phase 5, target zero active stale-version headings, all living files within budget or explicitly excepted, and zero unowned active documents.

These are initial hypotheses. Phase 0 must replace them with measured absolute baselines, and Phase 6 may revise them when outcome data shows a better threshold.

## 8. Governance and maintenance

### 8.1 Ownership rules

- UKit-owned generated files are edited only through their canonical source and renderer.
- User-owned files with `mergeStrategy: skip` are never rewritten, reformatted, archived, or deleted automatically without opt-in.
- Runtime state may be recreated only according to its schema and migration policy.
- Archive files are immutable except for link/index repair or explicit correction metadata.
- Every active document has one accountable owner category: product, runtime, adapter, security, release, or project owner.

### 8.2 Security and byte-preservation invariants

Documentation refactors must preserve UKit’s existing fail-closed security contract. `security.sensitiveDataGate` remains default-on; suspicion blocks and the user decides; detected values are never echoed. The allowlist at `.ukit/storage/security/allowlist.json` remains protected from AI edits. `PROJECT_IMPORTANT.md` must never contain credentials or secrets and must not be followed through symlinks, normalized, overwritten, or added to the uninstall deletion allowlist.

Any migration touching existing multilingual or owner-authored files must preserve UTF-8 BOM/no-BOM and LF/CRLF. Bulk archive, rename, or deletion actions require explicit ownership classification, consumer checks, and a rollback path; `mergeStrategy: skip` content is excluded unless the owner opts in.

### 8.3 Change triggers

Update documentation when—and only when—the change affects a documented contract: public command behavior, host discovery/delivery, ownership or merge behavior, architectural boundary, security invariant, supported workflow, completion criteria, or a non-obvious decision rationale.

Do not update docs for internal refactors that leave those contracts unchanged. Do update executable examples and tests in the same change when commands or paths move.

### 8.4 Review cadence

At every release, verify generated parity, package content, repo-only exclusions, referenced commands, and active stale versions. At each major release or host-adapter change, rerun the cross-agent corpus. Periodically review living-document budgets and warnings; the exact cadence should follow release activity rather than produce calendar-driven busywork.

### 8.5 Exception process

A budget or duplication exception must state: why the content must be always loaded, which hosts require it, what evidence supports it, who owns it, and what event should trigger review. Exceptions without a revisit trigger become normal debt and should fail review.

### 8.6 Anti-goals

This program must not:

- optimize tokens at the expense of correctness, safety, or useful autonomy;
- require users to learn internal UKit helper commands;
- assume all hosts support Claude-native mechanisms;
- overwrite owner-authored instructions or byte-normalize protected content;
- turn the code index into a second source of behavioral truth;
- add metadata, ADRs, or nested rules merely to satisfy a template;
- archive evidence before consumers and links have migrated;
- expose model-tier or routing internals as part of normal product usage;
- treat documentation line count as a proxy for quality;
- ship a version bump without publishing the matching npm package in the same cycle.

## 9. Prioritized backlog

### P0 — Foundation and regression safety

| ID | Work item | Depends on | Acceptance evidence |
|---|---|---|---|
| DOC-001 | create documentation ownership/source registry | none | all active/template/adapter docs classified |
| DOC-002 | define cross-agent benchmark corpus | DOC-001 | fixtures and expected outcomes for four hosts |
| DOC-003 | add package reference-integrity checks | none | missing helper/path causes artifact test failure |
| DOC-004 | add owner-file preservation tests | DOC-001 | install/update/uninstall preserve exact bytes and symlink rules |
| DOC-005 | archive historical `STATUS.md` material and restore live snapshot | DOC-001 | current file within budget; history linked |
| DOC-006 | remove/generate stale Codex runtime/version prose | DOC-001 | no stale active version; Codex behavior retained |

### P1 — Canonical core and active-doc cleanup

| ID | Work item | Depends on | Acceptance evidence |
|---|---|---|---|
| DOC-101 | assign rule IDs to current critical root behavior | DOC-002 | benchmark expectations map to rule IDs |
| DOC-102 | implement deterministic core/overlay renderer | DOC-101 | repeat render produces no diff |
| DOC-103 | migrate parity tests to semantic/generated checks | DOC-102 | missing/duplicate critical rule mutations fail |
| DOC-104 | shrink root contracts incrementally | DOC-102, DOC-002 | ≥25% reduction, no critical regression |
| DOC-105 | rotate `WORKLOG.md` and remove stale handoff from `MEMORY.md` | DOC-001 | budgets met; durable facts preserved |
| DOC-106 | archive completed `PROJECT_IMPORTANT_SPEC.md` | DOC-001 | summary and valid archive links remain |
| DOC-107 | refactor root README for user-first navigation | DOC-001 | install path is prominent; internals linked, not duplicated |

### P2 — Progressive routing and enforcement

| ID | Work item | Depends on | Acceptance evidence | Status |
|---|---|---|---|---|
| DOC-201 | add context-layer metadata to routing/skills | DOC-101 | selected documents visible in bounded route trace | shipped C28 · 2.6.8 |
| DOC-202 | add host capability matrix with evidence states | DOC-002 | every capability is tested, observed, or unknown | shipped C28 · 2.6.8 |
| DOC-203 | implement documentation contract validator | DOC-001, DOC-102 | links, versions, variables, commands, budgets checked | shipped C28 · 2.6.8 |
| DOC-204 | integrate checks into doctor/release/package tests | DOC-203 | actionable maintainer diagnostics; no new user command required | shipped C28 · 2.6.8 |
| DOC-205 | consolidate bug docs while preserving index input | DOC-201 | triage/index benchmark passes | shipped C28 · 2.6.8 |
| DOC-206 | split prompt-caching shipped invariants from internal research | DOC-001 | installed content is concise; CTX rules remain enforced | shipped C28 · 2.6.8 |

### P3 — Optimization and governance

| ID | Work item | Depends on | Acceptance evidence | Status |
|---|---|---|---|---|
| DOC-301 | add benchmark scorecard and trend report | DOC-002, DOC-203 | release-to-release quality/efficiency visible | shipped C29 · 2.6.8 |
| DOC-302 | test optional path-scoped rules | DOC-202, DOC-201 | demonstrated benefit on at least one repeated-error case | shipped C29 · 2.6.8 |
| DOC-303 | detect unreferenced/duplicate docs | DOC-001, DOC-203 | advisory report reviewed with low false-positive rate | shipped C29 · 2.6.8 |
| DOC-304 | automate archive eligibility suggestions | DOC-301 | suggestions only; owner-controlled files excluded | shipped C29 · 2.6.8 |
| DOC-305 | revisit budgets and remove expired compatibility layers | two release cycles | ADR/retrospective evidence supports change | shipped C29 · 2.6.8 |

Recommended execution order is P0 → P1 → P2 → P3. Do not start with bulk file moves or aggressive line reduction; the registry, tests, and baseline must exist first.

## 10. Definition of Done

The documentation improvement program is complete when all of the following are true:

- UKit has one canonical source for shared core agent behavior and deterministic generated host adapters.
- Claude Code, Codex, and omp pass the critical task corpus with behaviorally equivalent results.
- Every active documentation surface has an explicit owner, role, source of truth, load policy, lifecycle, and verification path.
- Always-loaded instructions contain only universal routing, safety, owner-precedence, execution, and completion contracts; detailed procedures are loaded on demand.
- Root context is measurably smaller without lower task correctness, missed invariants, or increased false completion.
- Critical documentation rules are executable checks where practical; remaining prose-only rules have an owner and rationale.
- `STATUS.md`, `MEMORY.md`, `WORKLOG.md`, and `CODE_MAP.md` respect their roles and budgets or carry evidence-backed exceptions.
- Historical specs and reports remain searchable but do not pollute normal task context.
- No active/generated document contains a known stale version, dead relative link, missing command target, unresolved render variable, or unowned duplicate normative rule.
- Package-artifact tests prove that documented helpers and adapter files actually ship.
- Install/update/uninstall tests prove that owner-controlled files and bytes are preserved.
- Sensitive-data handling remains fail-closed: suspicion blocks without echoing the detected value, protected allowlists remain non-editable by AI, and `PROJECT_IMPORTANT.md` remains secret-free and symlink-safe.
- Existing multilingual and owner-authored files retain their BOM/no-BOM and LF/CRLF form through migrations.
- Normal users still need only `ukit install` plus natural-language requests.
- The repository-only npm release policy remains in the UKit development repo and never leaks into installed-project templates.
- The scorecard and governance loop have passed for two consecutive release cycles.

## Recommended first implementation slice

Start with a small, reversible slice: DOC-001 through DOC-006. This creates the ownership registry, benchmark baseline, package reference checks, owner-preservation coverage, compact live status, and Codex drift cleanup. It produces immediate trust improvements without changing the core delivery architecture.

Only after that slice passes should UKit extract the canonical core. This ordering protects multi-agent behavior and turns future reductions into measured refactors rather than documentation cleanup by intuition.
