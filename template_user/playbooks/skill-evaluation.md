---
id: skill-evaluation
lanes: [local-build, review-release]
---
You own the skill: author it, measure if it helped, or audit agent guidance. Finish = a validated discoverable skill, or a scored verdict with recorded fixtures and arms.
If the user says "new task", re-route.
Authoring ("make this a skill"):
1. Shape `.claude/skills/<name>/SKILL.md` with `name:` + `description:` frontmatter stating *when* to load it.
2. `yarn skill:audit init <name>` scaffolds `docs/skill-audits/<name>/` templates (UKit repo; elsewhere copy the three `*-template.md` files from `.claude/skills/skill-quality/` into `docs/skill-audits/<name>/` and track results there by hand).
3. Pressure-test: RED run without the skill, record the verbatim rationalization; GREEN re-run with it, expect compliance; REFACTOR each new rationalization gets an explicit counter. Log via `yarn skill:audit record <name>`; `yarn skill:audit status <name>` is clean only when open rationalizations = 0.
4. Trigger accuracy, judged on `description` alone: should-load prompts load it, should-not prompts don't; fix until both hold.
Measurement ("did this change help"):
5. Name the fixture set (fixture IDs), identical for both arms, decided before scoring.
6. Arms: control = baseline (`baselineRef`), changed = new skill/playbook/prompt/route; record assignment before scoring.
7. Judge each fixture per arm blinded; deltas: quality, rework, latency, calls.
8. Record `emitExperimentScorecard` (`src/core/experiments/scorecard.js`): `net-gain`|`neutral`|`negative` + fixture IDs, per-arm scores, arm assignment; a `net-gain` without them is invalid (not promotable). Promotion = maintainer review.
Instruction audit (AGENTS.md/CLAUDE.md/skills/playbooks):
- Inventory: `yarn audit:instructions inventory` (UKit repo; elsewhere `node <ukit pkg>/scripts/audit/instruction-audit.mjs … --root .`).
- Classify each claim: restates-code | enforceable | judgment.
- Land the check first: it catches a violation, accepts legit use.
- Pre-register A/B/C, 3 isolated reps per task x arm, blind judge + mandatory probes.
- Apply the rule: `yarn audit:instructions scorecard <results.json>` (UKit repo; elsewhere the same `scorecard` arg via `<ukit pkg>/scripts/audit/instruction-audit.mjs`; details `docs/INSTRUCTION_AUDIT.md` in the UKit repo).
Reply: authoring: skill path, audit status, trigger-accuracy. Measurement: fixture IDs, per-arm scores, arm assignment, verdict + promotion eligibility. Audit: inventory totals, enforced rules + proving checks, scorecard + winning arm, removed/retained guidance.
Ask the human only for: shipping a skill that failed its audit, promoting an experiment, a preference no fixture settles, or a dead end. Else do it.
