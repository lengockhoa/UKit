Command: handoff-fullstack
Goal: C19 full run (TASK-013..033) + archive plan/proposals cuối run. C18 DONE: pushed a9a4092.
Base: main
Phase: R4.5 (round 2 reviews)
Cursor: Resumed 2026-09-17 after session loss. Round-2 verdicts on disk: 013,014,015,016,017,018,019,020,021(changes_requested→fix round 2),022,023,024,025,026,027(changes_requested→fix round 2),028,029,030(approved_minor, regenerated),031,033,034. TASK-032 reviewer still in flight. Then fix round 2 for 021+027, re-review, then R5. All C19 code on main (~20 commits unpushed to origin/main=a9a4092).
REVIEW QUEUE (code-reviewer ≠ executor bao-sonnet; follow R2-R4 of .claude/commands/ukit/handoff-fullstack.md): done 013,014,015,016,017,018,019,020,021,022,023,024,025,026,027,028,029,030,031,033,034; in-flight 032; pending none.
FIX ROUND 2 QUEUE (final allowed round — after all reviews land): TASK-021 — rethrow IndexDiscoveryTimeoutError in "broken symlink, skip" catch{} at src/index/buildIndex.js:1260 + mirror .claude/ukit/index/lib/index-core.mjs:2376 (inner rethrow is dead code) + stalled-symlink regression test. TASK-027 — execution-ledger.mjs:844-855 drain-side commit rewrites/removes journal outside journal-local withAsyncLock; a journaled:true append landing between readFile(:847) and rm/rename(:854-855) is silently deleted — fix the consumer-side race (hold the lock across drain commit).
Known gaps to fix during reconcile: TASK-030 lost its Reviewer Verdict section (clobber) — round-2 review must regenerate it. Some task-file `Status:` fields need flipping to final (approved*->done at R5); INDEX rows carry stale statuses.
R5: after all verdicts appended, set INDEX rows to done/blocked, commit, `git push origin main` (single push; approved in settings), archive C19 PLAN + C12/C17/C18 proposals into docs/AI_HANDOFF/archive/, set this RUN.md Phase: done.
Cleanup asserts before finishing: `git worktree list` shows ONLY main; no handoff/* branches except `handoff/fix-task-018` (preserve for user).
