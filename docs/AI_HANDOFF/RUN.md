Command: handoff-fullstack
Goal: Full UKit codebase bug sweep — find ≥20 real execution-path bugs with root cause + evidence; report only, no fixes.
Base: main
Phase: I3
Cursor: 6 audit agents died on model rate limit; partial leads recovered — orchestrator verifying + sweeping inline
Next: verify candidate bugs (cache-utils touch-write, CLI no-catch, refresh-index race, replace.py clear(), useRequest stuck-loading, token/compact corrupt-file crashes) then widen
ExitPredicate: all(index:all-done, git:clean)
QuietScans: 0/2
