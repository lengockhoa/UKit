# docs/AI_HANDOFF/queued/ — queued blueprints

A queued blueprint is a plan written while a live run owns the canonical lane, or a plan
whose tasks exceed the 10-task active threshold. It is a draft: it carries no runnable
admission until `/ukit:handoff-fullstack` folds it into the canonical lane.

```
queued/<slug>/
├── SPEC.md      — spec of record for this blueprint
├── PLAN.md      — plan with §1-§6 and the Planner Report footer
├── INDEX.md     — draft index: rows are status=queued_blueprint, never ready
├── HANDOFF.md   — activation notes (what it depends on, when to start) + queue header
└── tasks/       — TASK-<id>.md blueprints, Status: queued_blueprint
```

`queued_blueprint` marks a spec-of-record, never a runnable task. The queued `INDEX.md` and
`tasks/` are not canonical admission; the canonical `docs/AI_HANDOFF/INDEX.md` and
`tasks/` are the only runnable lane.

## Mandatory overflow (consumable)

When `/ukit:handoff-create` plans more than 10 tasks, the overflow of `feasible`/`adapted`
LEDGER rows is queued here WITHOUT any `QueueIntent` / `Queue*` header line. It is consumable
work: `/ukit:handoff-fullstack` folds it into the cycle like any legacy blueprint.

## Deliberate-future queue (backlog)

A blueprint that is planned work for a LATER cycle — `deferred` LEDGER rows only — carries
these header lines at the top of its `HANDOFF.md`:

```
QueueIntent: deliberate-future
QueueOrder: <int>              # drain order, lowest first
QueueDrain: separate-backlog
QueueSource: <R-IDs/epics>     # ledger rows / epics this blueprint covers
```

Semantics:

- `/ukit:handoff-fullstack` does **not** fold these blueprints into the current cycle.
  It reports each one as `Backlog: <slug>` and leaves it untouched; Backlog items never
  count toward `index:all-done` / `ExitPredicate`.
- An explicit slug in the invocation overrides this: the named blueprint is drained,
  one blueprint per invocation.
- No new INDEX status exists for this. The metadata lives in the blueprint header only;
  the status vocabulary in `RULES.md` is unchanged.
- Blueprints WITHOUT `QueueIntent` keep the legacy fold-in behaviour.

## Stale / superseded blueprints (no longer work)

A blueprint whose work was delivered by an archived cycle, or replaced by another queued
blueprint, is marked in its `HANDOFF.md` header instead of being deleted or archived:

```
QueueIntent: superseded            # or: stale
QueueSupersededBy: archive:cycle-12[, archive:cycle-13]   # or: queue:<replacement-slug>
```

- `archive:cycle-NN` counts only when `ARCHIVE|archive/cycle-NN/` exists inside
  `docs/AI_HANDOFF/` (no symlink escape), carries an 8-column `# Archived INDEX snapshot
  (cycle-NN)` INDEX.md, and **every** task of the blueprint (`tasks/TASK-*.md` plus its
  INDEX rows) is archived there with a delivered or grounded-cancelled status. A partial
  archive proves nothing: the blueprint stays counted.
- `queue:<slug>` counts only when the replacement exists (queued or consumed under
  `archive/blueprints/<slug>`), is not the blueprint itself, and the chain has no cycle.
- Paths, URLs, `..`, other projects and free text are never accepted as provenance.
- Invalid or unprovable metadata **fails closed**: the blueprint keeps counting as unfinished
  work, with a diagnostic naming why. Never archive or delete a blueprint to silence it.
- A frozen `ScopeQueue` that names a stale/superseded blueprint gets a warning; it is not
  consumed silently.
- Blueprints without these lines keep the legacy behaviour.

Inspect the lane read-only (no mutation, no archiving):
`node .claude/ukit/runtime/resumable-run.mjs queue-status <projectRoot> [--scope <slug,slug|none>]`
prints `allKnownHandoffs`, `eligiblePendingHandoffs`, `excludedWithReasons`,
`invalidOrBlockedHandoffs`, `warnings` and `diagnostics`.

`queued/` is the canonical lane. A sibling `docs/AI_HANDOFF/queue/` directory is reported as a
diagnostic and is never read or migrated automatically.

## Naming

Use a unique `<slug>`. If `queued/<slug>/` already exists, append `-2`, `-3`, … and never
overwrite an existing blueprint.
