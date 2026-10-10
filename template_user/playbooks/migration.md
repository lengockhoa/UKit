---
id: migration
lanes: [shared-edit, map-impact]
---
You own this move. Land it on the new shape, verify it there, and prove the way
back.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pin the current state and behavior — counts, checksums, or the characterization
   suite you will re-check after the move.
2. Define the target shape and the rollback path before touching anything — a
   migration with no demonstrated way back is not ready.
3. Migrate in verifiable steps; re-check the pin on the target after each step,
   not from memory.
4. Verify on the target: read and exercise the moved data/system through the new
   shape; the pin holds.
5. Demonstrate rollback on a safe surface — run it or dry-run it and capture the
   output; then schedule the legacy path for removal — it does not linger.
SQL discovery: when the move is a database shape change (column, table, view,
stored procedure — "sửa cột", ALTER/DROP), pin the current schema and row
counts before writing DDL, draft the change as a verifiable step, and inspect
the live schema — never assume it matches the declared migrations.
Reply: what moved, the verification evidence on the target, the rollback
demonstration, and the legacy-path removal plan.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
