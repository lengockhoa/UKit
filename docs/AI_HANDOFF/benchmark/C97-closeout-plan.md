# C97 closeout preparation — not completion

Prepared 2026-10-08 from independent lite-tier read-only disposition review. RUN.md remains authoritative; immutable `all(index:all-done, git:clean)` unchanged. No publication or task completion is implied.

## Placeholder disposition (after actual acceptance)
- MODULE-C97-04: `cancelled_superseded`, successors TASK-C97-009/010, grounded by MODULE04-PLAN.md. Wait for010 final review.
- MODULE-C97-05: `cancelled_superseded`, successors TASK-C97-012/013/014, grounded by MODULE05-PLAN.md and approved pressure addendum. TASK015 rejected, not quota/backlog.
- MODULE-C97-06: `cancelled_superseded`, successors TASK-C97-016/017, only after integration, actual ship and parity.
- Executable approved tasks may transition to done only with their required verification/review and shipping evidence. Placeholders are not falsely marked done.

## Evidence-gated legacy deferrals
SO-008, SO-009, GO-MEASURE and PLANNER-PARITY remain deliberate-future backlog, not completed bugs. Preserve explicit rationale/prerequisites and successor/revisit paths before mechanically resolving active rows. References: benchmark/subagent-orchestrator-verdict.md (C89 INCOMPARABLE:8 sampled versus floor9, missing scored fixtures/usage), archive/blueprints/subagent-orchestrator/{INDEX,PLAN}.md, prior C94–C96 plans and current C97 PLAN/INDEX. Do not consume dormant deliberate-future blueprints merely to empty the index. Use existing backlog mechanism and verify preserved metadata.

## Final sequence
1. Finish selected product tasks and independent reviews; count distinct original roots only, not repair regressions.
2. Run016 all-engine/install/update/artifact integration and final consolidated017 release gate once; fix actual failures before shipping.
3. Fresh version availability; version/changelog/render/living-doc sync; record RELEASE_COMMIT; Git push/tag → GitHub Release → npm dry-run/publish with TLS validation → package/tag/GH/npm parity and postpublish verifier.
4. Record every surviving worktree/branch with truthful retained reason; preserve pre-existing exploration and task recovery history. No forced removal.
5. Apply honest placeholder/legacy dispositions, sync affected docs, archive complete C97 task/spec/plan/evidence under archive/cycle-97/ without overwriting prior archives, verify archive, update HISTORY as applicable.
6. Two quiet scans with no new actionable work or intended uncommitted changes; reset/clear canonical state only after evidence retained, set RUN Phase done with unchanged predicate, commit and push closure evidence. Cancel watchdog on actual completion.

Pre-close cheap checks on ce7d12e1: `yarn docs:render:check` exit0;17 changed shipped Claude/omp files have present byte-identical active twins,0 missing/0 drift. This is not final integration or release verification.
