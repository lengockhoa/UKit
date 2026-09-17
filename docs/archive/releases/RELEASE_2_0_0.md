# UKit 2.0.0 Release Notes

Date: 2026-08-10
Audience: public / GitHub release readers
Status: ready for release packaging / publish
Release name: **Superpowers Upgrade**

## Headline

**UKit 2.0.0 folds in eight "superpowers"-inspired quality capabilities, adds project pattern learning, and trims skill token weight by 17% — all while the teammate workflow stays exactly the same: `ukit install`.**

## Summary

This is a major-version release (1.6.8 → 2.0.0) because it adds meaningful new capability surfaces — new agent responsibilities, two new skills, and new CLI report/memory surfaces — even though nothing about the core install/workflow contract changes.

## What's new in 2.0.0

### 1) `skill-quality` skill (maintainer-only)

Adversarial pressure-testing process for any template skill/agent before shipping changes to it: pressure-scenario templates, a rationalization-table template, and a trigger-accuracy template, backed by `scripts/skill/audit-skill.mjs` (`yarn skill:audit`) for scaffolding and recording results. Not a `ukit` command — a maintainer dev-tool.

### 2) Sharper `executing-plans` and `handoff-planner`

- `executing-plans` gained a structured Preflight checklist and a formal Blocker Classifier, replacing an unstructured "When to Stop" list.
- `handoff-planner` gained a Scope Explosion Detector (flags oversized multi-subsystem requests) and a task Right-Sizing rule, on top of existing wave-dependency logic.
- `RULES.md` and the task template gained an Interfaces block (`Consumes`/`Produces`) for explicit task-to-task data contracts.
- `code-reviewer` now branches on `REVIEW_TARGET_TYPE` (`code` / `spec`), so it can review specs, not just code diffs.

### 3) `ukit doctor --skills`

New report flag surfaces a word-count budget check for every `templates/.claude/skills/*/SKILL.md`, flagging anything over a 500-word default threshold. Default `ukit doctor` output is unchanged.

### 4) Project Pattern Learning

New schema + `ukit memory list --pending` / `approve` / `reject` CLI surface lets UKit propose project-local conventions it notices repeating, gated on explicit human approval — nothing is ever auto-applied, and scope is project-local only for this release. The new `project-learning` skill guides the propose/confirm flow.

### 5) Hygiene wiring

`runHygiene()` (decision-superseding + session consolidation) existed but was never called. It's now wired into the live memory flow.

### 6) Skill simplification pass

Trimmed `templates/.claude/skills/**/SKILL.md` word count 31,227 → 25,900 words (17%) via companion-file extraction (reference tables, worked examples, diagrams moved to companion `.md` files with a pointer left behind) and in-place deduplication (collapsed/removed restatements that duplicated content stated in full elsewhere in the same file). No skill behavior was deleted — only relocated or de-duplicated. Full per-skill breakdown in `docs/WORKLOG.md`.

### 7) Cross-plan de-duplication review

Formal check (this plan's Task 14) confirming none of the above duplicates existing UKit mechanisms — reused `hygiene.js`'s existing conflict-detection logic instead of rebuilding it, reused an existing worked pressure-test example instead of authoring a new one, and confirmed no second implementation of an existing concern was introduced.

## What does not change

UKit 2.0.0 does **not** change:

- the CLI binary name (`ukit`)
- the teammate-facing workflow (`ukit install`)
- the owned npm package scope (`@ngockhoale/ukit`)
- source-code index priority for code/file/test discovery
- pattern-learning's human-approval-required, project-local-only scope

## Bottom line

**UKit 2.0.0 is a maintainer-tooling and quality-depth release:** sharper plan execution, project-aware learning with a human approval gate, a leaner skill library, and a formal duplication check — all invisible to the one-command teammate workflow.

## Verification snapshot

Fresh local release verification completed in-repo:

- `yarn release:verify`

At the time of this release note, the verified repo state is:

- artifact smoke: **1 test file / 6 tests passed**
- full suite: **810/810 tests passed** (`npx vitest run`)
- local `npm pack --dry-run --json`: **passed**
  - package id: **`@ngockhoale/ukit@2.0.0`**
  - packed size: **1,684,771 bytes**
  - unpacked size: **5,292,105 bytes**
  - packed file count: **411**
  - tarball filename: **`ngockhoale-ukit-2.0.0.tgz`**
