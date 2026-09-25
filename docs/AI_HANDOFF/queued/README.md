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
