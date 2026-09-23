# Principle Index — Implementation Spec (v3 mechanic #5)

> Status: ready-to-implement spec. Ported from pstack's two-level principle system
> (`skills/poteto-mode/SKILL.md` §Principles + `skills/principle-*/SKILL.md`, v0.15.3).
> Owner: skill-router (index emission) + `.claude/skills/principle-*/` (leaves).
> Class: advisory — costs ~20 lines of context; no runtime machinery.

## 1. How pstack's Version Works (evidence)

- `poteto-mode/SKILL.md` carries an inline `## Principles` section: ~23 one-line entries grouped **Core (10) / Architecture (6) / Verification (4) / Delegation (2) / Meta (1)**.
- Each entry: `**Name** (**principle-skill-id**). <trigger condition>.` — the trigger doubles as activation rule and one-line summary, so the index is self-sufficient at skim level.
- Leaves are lazy-loaded: "Read the leaf skill in full for any principle you apply." Leaf frontmatter has `disable-model-invocation: true` — reference material, not independently triggerable.
- Leaf body shape: short **Why** paragraph → imperative bullets → one memorable test (e.g. test-behavior-not-implementation: "If the test would still pass when every imported function returns `undefined`, rewrite the assertion or delete the test").
- Enforcement is the reply contract: "name each principle that shaped a decision and the specific choice it changed. Cite only principles whose leaf SKILL.md you read this session." A citation with no decision behind it is the tell of name-dropping.
- Three fire paths: (a) event-conditioned routing rules ("Any code → name the data shape first per principle-model-the-domain"), (b) agent self-selects from index triggers, (c) human steers by name — cheap because the name points at a rule already read.

## 2. UKit Port — Components

### 2.1 Index block (always in context)

Emitted by the skill-router alongside the route line (or appended to `.omp/RULES.md`-style always-on block). Format, one line per principle:

```text
Principles (cite only leaves read this session; name the decision it changed):
Core — laziness-protocol: smallest change that solves it; bias to deletion.
      foundational-thinking: pick core types/data structures before logic.
      subtract-before-you-add: remove dead weight before building.
      minimize-reader-load: collapse one-caller wrappers; shrink mutable scope.
      attack-the-premise: 2+ fixes sharing one premise failed → question the premise.
Arch — model-the-domain: encode domain in structure, not scattered conditionals.
      boundary-discipline: guards at boundaries; pure functions inside.
      migrate-callers-then-delete: migrate every caller, delete old API same wave.
Verify — prove-it-works: verify the real artifact, not proxy/self-report/compiles.
      fix-root-causes: reproduce first; no nil-guards that silence crashes.
      sequence-verifiable-units: small units each ending verifiable.
      test-behavior-not-implementation: assert what consumers observe.
Exec — guard-the-context-window: bulk to subagents; summaries in main thread.
      never-block-on-the-human: proceed, report, course-correct after.
      encode-lessons-in-structure: rule → lint/flag/script, not more prose.
```

~16 lines. Group headers double as the index's own compression. Emission rules:

- Emitted on every non-trivial route (taskType `non-trivial`/`shared-simple`, or any mutating lane). Suppressed on `tiny-fix` Fast Path — a one-line edit does not need a principle index (this is the ceremony budget applied to the index itself).
- Emitted as part of the existing route stdout block in `skill-router.sh` / `route-task.mjs` — no new file, no new hook.
- Static text: identical bytes every emission → prompt-cache friendly.

### 2.2 Leaf skills

Location: `template_project/.claude/skills/principle-<name>/SKILL.md` (mirrored to `.claude/skills/` on install like every skill). Frontmatter:

```yaml
---
name: principle-laziness-protocol
description: Bias toward deletion and the smallest change that solves the problem. Apply when refactoring, evaluating diff size, or tempted to add abstractions.
disable-model-invocation: true
---
```

Body template (≤40 lines):

```markdown
# <Principle Name>

**Why:** <one paragraph — the failure mode it prevents>

<3-7 imperative bullets>

**Test:** <one memorable falsifiable check>
```

15 leaves for v3 (from V3_RESHAPE §7): laziness-protocol, foundational-thinking, subtract-before-you-add, minimize-reader-load, attack-the-premise, model-the-domain, boundary-discipline, migrate-callers-then-delete-legacy-apis, prove-it-works, fix-root-causes, sequence-verifiable-units, test-behavior-not-implementation, guard-the-context-window, never-block-on-the-human, encode-lessons-in-structure.

Overlap check against existing skills (avoid a second convention): `test-behavior-not-implementation` overlaps `testing-anti-patterns` — leaf cites it instead of duplicating; `fix-root-causes` overlaps `root-cause-tracing`/`systematic-debugging` — leaf is the one-line trigger + pointer, not a re-implementation; `prove-it-works` overlaps `verification-before-completion` — same treatment. Principle leaves are *triggers + pointers*, never duplicated workflow.

### 2.3 Citation contract (the enforcement)

One line appended to the index block and to mutating-lane route output:

```text
When a principle shapes a decision, cite it and the choice it changed — only if you read the leaf this session.
```

No runtime check in v3. Optional later: a Stop-gate lint flagging `principle-*` citations in the final message when no leaf read appears in the transcript — defer until citation volume justifies it (encode-lessons-in-structure applied to itself).

### 2.4 Human steering

Index entries are stable names: "use subtract-before-you-add" redirects work in one phrase. Documented in the index header so users learn the vocabulary from the output itself.

## 3. Files Touched (implementation map)

| File | Change |
|---|---|
| `src/index/taskRouting.js` | `PRINCIPLE_INDEX` const + emit on non-trivial routes inside `routeSummary` text block (behind existing route emission — no new stage key needed; additive stdout line) |
| `template_project/.claude/ukit/index/route-task.mjs` | literal mirror of the index block + emission predicate (parity-locked by executionContractSync) |
| `template_project/.claude/skills/principle-*/SKILL.md` | 15 new leaf skills |
| `template_project/.claude/skills/` manifest/install list | register the 15 skills |
| `tests/index/taskRouting.test.js` | index emitted on non-trivial, suppressed on tiny-fix |
| `tests/consistency/executionContractSync.test.js` | mirror parity for the index block |

Non-goals: no principle engine, no per-principle config keys, no citation lint in v3, no changes to existing skill bodies.

## 4. Acceptance

- Non-trivial route output contains the index block; tiny-fix output does not.
- Each leaf ≤40 lines, `disable-model-invocation: true`, contains Why/bullets/Test.
- Mirror parity green; route payload delta ≤ ~1.2KB static text.
- No principle duplicates an existing skill's workflow — overlapping leaves cite the canonical skill.
