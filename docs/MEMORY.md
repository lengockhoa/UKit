# Project Memory

## Quick Memory Protocol
- Capture only durable project knowledge (not temporary chat notes).
- Update after major milestones, architecture changes, and bug root-cause discoveries.
- Keep entries concise, specific, and actionable for the next session.
- When behavior changes ship, include what changed and how it was verified.

## Session Handoff Essentials
- Current known state of critical modules
- Open risks or unresolved questions
- Immediate next implementation step

## Decisions
- Record architectural and workflow decisions.

## Tasks Completed
- Log significant completed implementation tasks.

## Learnings
- Capture technical learnings and constraints discovered.

## Next Steps
- Keep immediate next actions current and actionable.

## Documentation Discipline
- Every significant AI-assisted action should be recorded in `docs/WORKLOG.md`.
- After major milestones, summarize state changes in this memory file.
# Project Memory

## Quick Memory Protocol
- Store durable project knowledge, not temporary conversation notes.
- Update this file after architecture decisions, root-cause discoveries, and major behavior changes.
- Keep entries short, specific, and actionable for the next session.

## Session Handoff Essentials
- Current state of key modules and workflows
- Open risks and unresolved decisions
- Immediate next implementation action

## Persistent Project Facts
- UKit install is manifest-driven with auto-discovery for additional template files.
- Managed updates use backup-first behavior before overwriting files.
- Install metadata and history are stored under `.claude/ukit/`.

## Decisions
- Record architectural and workflow decisions.
- **Smart Routing:** Adopted impact-aware routing (0-5 score) to fast-path simple edits.
- **Skill Consolidation:** Merged debugging/testing/PDF skills to reduce context bloat.
- **Pack Filtering:** Restrict installed skills to detected stack (e.g. no Vue skills in core-only projects).

## Tasks Completed
- Log significant completed implementation tasks.

## Learnings
- Capture technical learnings and constraints discovered.

## Next Steps
- Keep immediate next actions current and actionable.

## Documentation Discipline
- Every significant AI-assisted action should be recorded in `docs/WORKLOG.md`.
- After major milestones, summarize state changes in this memory file.
