# Project Memory

## Protocol

- **Source code is ground truth.** If this file contradicts source → source wins, update this file.
- Update after: architecture decisions made, bug root causes found, new constraints discovered.
- Keep entries concise and actionable — future sessions must be able to act on this immediately.
- Do NOT record temporary session notes here. Only durable knowledge.

## Architecture Decisions

<!-- WHY choices were made. Prevents future sessions from re-debating settled questions. -->
<!-- Format: [YYYY-MM-DD] Decision: X. Reason: Y. Do NOT change because: Z. -->
- [2026-03-23] Decision: Adopt index-first bugfix workflow (`index:build`, `index:query`, `bug:triage`) before deep doc/source reading. Reason: reduce over-exploration and cut bug MTTR. Do NOT change because: speed gains depend on consistent evidence-first intake and lane switching.

## Active Constraints

<!-- Rules AI must respect during implementation. Non-obvious limits not visible in the code. -->
<!-- Example: Never bypass validate() in users/ — it's a security boundary, not optional. -->
<!-- Example: Do not add direct DB calls in controllers — always go through service layer. -->
- Bugfix flow constraint: run index triage first; escalate to deep debugging only after 2 failed 15-minute loops or flaky/race signals.

## Known Bugs & Root Causes

<!-- Prevents re-investigating the same issues across sessions. -->
<!-- Format: [YYYY-MM-DD] Bug: X. Root cause: Y. Fix applied: Z. Watch for: W. -->

## Open Risks

<!-- Unresolved questions, known fragile areas, or deferred decisions. -->
<!-- Clear this entry once the risk is resolved. -->

## Session Handoff

- Last worked on: —
- Next step: —

## Completed Milestones

<!-- Significant shipped work. For historical context. One line per milestone. -->
<!-- Format: [YYYY-MM-DD] Milestone: X. Verified by: Y. -->
