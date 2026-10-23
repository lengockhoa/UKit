# docs/AI_HANDOFF/queued/ — roadmap queue (live)

Drop a new roadmap blueprint here as a sub-folder. Layout convention:

```
queued/<name>/
├── HANDOFF.md   — activation notes (what it depends on, when to start)
├── PLAN.md      — wave plan
├── INDEX.md     — task index (optional)
├── SPEC.md      — spec (optional)
└── tasks/       — TASK-<id>.md or <ID>-xx.md blueprints, Status: queued_blueprint
```

Rules: entries here are *blueprints*, not executed work — a cycle consumes
them by copying into `tasks/TASK-xxx.md` at planning time, executes, then the
consumed blueprint moves to `archive/blueprints/<name>/`. Status
`queued_blueprint` marks a spec-of-record, never a runnable task.

## Deliberate-future queue

A blueprint that is planned work for a LATER cycle — not leftover work of the live run —
carries these header lines at the top of its `HANDOFF.md`:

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

## Mandatory overflow (consumable, not backlog)

When `/ukit:handoff-create` plans more than 10 tasks, the overflow of `feasible`/`adapted`
(mandatory) LEDGER rows is queued here WITHOUT any `QueueIntent`/`Queue*` header line.
It is consumable work: `/ukit:handoff-fullstack` folds it into the cycle like any legacy
blueprint. Only `deferred` rows carry the deliberate-future header above.
