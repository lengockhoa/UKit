# Review checklist for new or changed tests

For `code-review` on test diffs and as the writer's self-check. Run `node .claude/ukit/index/test-batches.mjs audit --changed` and (any project) `node .claude/ukit/index/test-speed-audit.mjs --root . --tests <changed dir>` first, then read.

## Blockers (P0/P1)
- [ ] Touches real data, real network, real credentials, or a non-test DB.
- [ ] Deleted, skipped, `xfail`ed, weakened (looser matcher, removed assertion) or excluded test without a recorded reason.
- [ ] Silent retry/rerun (`--reruns`, `retryTimes`, `retry:`), or sleep added to "fix" flakiness; quarantine without owner + expiry.
- [ ] Global mutation without automatic restore (`process.env`, `os.environ`, `chdir`, `sys.path`, module singletons, fake timers not restored).
- [ ] Fixture builds app/server/client/DB/browser/thread/task without teardown.
- [ ] Test cannot fail: no assertion, asserts only that a mock was called, or asserts the mock's own return.
- [ ] Only the e2e layer proves new logic (no unit/in-process test).

## Speed and shape (P2)
- [ ] spawn/subprocess/install/`git init`/template copy/schema create per test or in a loop/`each`/`parametrize`.
- [ ] Real sleep/`Atomics.wait`/unbounded polling; no fake timers or condition wait.
- [ ] Expensive setup could be module/session scoped (read-only) but is per test.
- [ ] File over its case or time budget (table "Sizes and budgets" in `SKILL.md`) or exceeds the resources of its declared `@test-size`; ratchet raised without reason.
- [ ] Vue: children stubbed without a reason (stub only problem children); queries by class/`wrapper.vm` instead of role/label; wrapper not unmounted; waits via `setTimeout` instead of `await trigger`/`nextTick`/`flushPromises`.
- [ ] Test file has no `@test-size` header, or uses more than its declared size allows (`size-violation`).
- [ ] Double ladder: mock/stub used where a real or fake would do; assertion on call counts instead of state; mock of a boundary you do not own; helper-heavy test that is not DAMP.
- [ ] Real-DB test without a per-suite container/template and per-test rollback, or a DB test faked where SQL is the behaviour.
- [ ] Playwright: `waitForTimeout`/fixed sleep instead of web-first `expect(locator)` assertions.
- [ ] Pure parser/serializer/router logic with only a handful of examples and no property test, or a property test without a pinned seed.
- [ ] No seed/frozen clock where output depends on random/time/ordering; unordered output asserted unsorted.

## Quality (P2/P3)
- [ ] Name states behaviour; one behaviour per test; arrange via factory/helper, not copy-pasted literals.
- [ ] Mocks mirror the real response shape; mocks sit at the boundary, not inside the unit under test.
- [ ] Mutation check done or obvious: flipping the guarded condition would fail this test.
- [ ] Test passes alone and in any order; no dependence on another test's state.
- [ ] Converted legacy file: case count >= before, old->new assertion map, median of 3 before/after, one boundary e2e kept.
