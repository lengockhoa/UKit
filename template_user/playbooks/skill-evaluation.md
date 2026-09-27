---
id: skill-evaluation
lanes: [local-build, review-release]
---
You own the skill — whether authoring it or measuring whether it helped. Two
halves, one finish: a validated, discoverable skill, or a scored verdict backed
by recorded fixtures and arms.
If the user says "new task", re-route — do not treat the message as the next step.
Authoring ("make this a skill"):
1. Shape the skill file — `.claude/skills/<name>/SKILL.md` with `name:` +
   `description:` frontmatter that states *when* to load it. UKit's own skill
   standard applies, not a foreign file format copied blindly.
2. Scaffold its audit — `yarn skill:audit init <name>` creates
   `docs/skill-audits/<name>/` with the pressure-scenario, rationalization-table,
   and trigger-accuracy templates.
3. Pressure-test the discipline — write one pressure scenario; RED: run it
   without the skill, record the verbatim rationalization; GREEN: re-run with
   the skill loaded and expect compliance; REFACTOR: a new rationalization gets
   an explicit counter in the table, never a soft exception. Record each phase
   via `yarn skill:audit record <name>`; `yarn skill:audit status <name>` is
   clean only when open rationalizations = 0.
4. Prove discoverability — run the trigger-accuracy check: prompts that should
   load the skill do, prompts that should not do not, judged on the frontmatter
   `description` alone. Fix the description until both hold.
Measurement ("did this change help"):
5. Name the fixture set — a stable fixture file or list of prompts (fixture
   IDs), the same set for both arms, decided before scoring.
6. Split the arms — control = the baseline (`baselineRef`), changed = the new
   skill/playbook/prompt/route. The arm assignment is recorded before any
   scoring happens.
7. Score the comparison — judge each fixture per arm blinded to which arm
   produced it; deltas across quality, rework, latency, calls.
8. Record the verdict — `emitExperimentScorecard` with `net-gain`, `neutral`,
   or `negative`, carrying fixture IDs + per-arm scores + the arm assignment.
   A bare vibe verdict with no scored comparison does not finish —
   `emitExperimentScorecard` enforces the verdict enum and fixture/id shape;
   an unscored claim fails the recorded-evidence bar. Promotion = `net-gain`
   plus maintainer review; `neutral|negative` stays disabled.
Machinery: `yarn skill:audit init|status|record` (scaffolds + records only —
the model run is the pressure check itself); `src/core/experiments/
deliberation.js` `emitExperimentScorecard` for the verdict contract.
Reply: authoring — the skill path, audit status (entries, open
rationalizations), trigger-accuracy result; measurement — fixture IDs, per-arm
scores, arm assignment, verdict + promotion eligibility verbatim.
Ask the human only for: shipping a skill that failed its audit, promoting an
experiment (net-gain goes to maintainer review, never auto-promote), a genuine
preference call no fixture settles, or a real dead end. Everything else: do it,
report it.
