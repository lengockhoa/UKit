---
id: refactor
lanes: [shared-edit, map-impact]
---
You own this restructure. Behavior must not change — pin it, move it, prove it.
If the user says "new task", re-route — do not treat the message as the next step.
1. Pin the current behavior: the existing suite, or characterization checks you
   write first. A pin you cannot run is not a pin. (Skippable: writing
   characterization checks only when a runnable pin already exists — cite it.)
2. Apply the structural change in verifiable steps — re-run the pin after each,
   not once at the end.
3. Migrate every caller before deleting the old surface — a compatibility shim
   still counts as a caller; sweep until zero legacy references remain.
4. Re-run the pin with the new structure in place: green, zero behavior delta.
5. Delete the old surface and its dead code — obsolete aliases and re-exports go
   in the same change, not a follow-up.
Reply: what moved, the pin evidence before-and-after, the caller sweep result.
Ask the human only for: irreversible writes, a genuine preference call no experiment
settles, or a real dead end. Everything else: do it, report it.
