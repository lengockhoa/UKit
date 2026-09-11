# TASK-009 — Release record 2.3.12: changelog, version, worklog, status

- Status: `ready`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1 Success + §6 (last two bullets) + §7 (inherited by reference)

## Goal

Record the cycle as release 2.3.12: bump the version, document all four vision-lane fixes in the
changelog, and leave `docs/WORKLOG.md` / `docs/STATUS.md` stating what is fixed and what remains
unverified (no live end-to-end dispatch under a real gateway in the test suite).

## Target Files

- `package.json` — version `2.3.11` → `2.3.12`.
- `tests/core/packageVersion.test.js` — assertion `2.3.11` → `2.3.12`.
- `CHANGELOG.md` — new `## 2.3.12 - <date>` section following the existing format (P1-style
  bold lead-ins, one paragraph per fix), covering: absolute-path resolution (in/out of project,
  punctuation-tolerant), marker/image contract (`images[]` materialized-only + `pendingMarkers[]`),
  session handoff (`--session` forwarding + discovery fix), lane fallback (advisory honored at
  both consumers, native-read preference), agent-file mode hygiene.
- `docs/WORKLOG.md` — one cycle entry per its Budget Rules.
- `docs/STATUS.md` — current-state update: vision lane fixed; explicitly note the residual
  unknown (the cycle10/cycle4 scripts prove the plumbing; a real UNIC round-trip dispatch is not
  covered by the suite).

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | regression | version gate tracks the bump | `yarn test tests/core/packageVersion.test.js` passes with `version is 2.3.12`. RED before the bump (asserts 2.3.11) | current package.json at 2.3.11 |
| 2 | edge — content | changelog documents all four fixes | `CHANGELOG.md` contains a `## 2.3.12` section mentioning path resolution, marker contract, session discovery, and lane fallback (assert all four substrings) | CHANGELOG.md head at `## 2.3.11` |
| 3 | happy | release gate | `yarn release:verify` exits 0 after all edits | full working tree of this cycle |

## Test Files

- `tests/core/packageVersion.test.js` — updated assertion (case 1).
- No new test file: cases 2-3 are verified by the commands below (repo's own gates), consistent
  with C9's release-record task.

## Verification Commands

```bash
yarn test tests/core/packageVersion.test.js
yarn release:verify
yarn test:release-core
# full vision cycle net (cycle10 + cycle4) — mandatory final gate for the cycle
node tests/handoff/cycle10/extract-image-contract.test.mjs
node tests/handoff/cycle10/vision-router-hint.test.mjs
node tests/handoff/cycle10/vision-lane-fallback.test.mjs
node tests/handoff/cycle4/extract-image.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
```

(No lint/typecheck script exists in this repo — PLAN §5; `yarn release:verify` is the static
gate.)

## Acceptance Criteria

- [ ] Version is `2.3.12`; version gate test green (RED first, pasted in Executor Report).
- [ ] `CHANGELOG.md` `## 2.3.12` section names all four fixes and matches the file's existing
      style.
- [ ] `docs/STATUS.md` records the residual unknown (no real-gateway dispatch coverage in the
      suite) instead of implying full end-to-end proof.
- [ ] `docs/WORKLOG.md` entry added per its Budget Rules.
- [ ] Full vision net (7 scripts) + `yarn test:release-core` + `yarn release:verify` all green.

## Dependencies

- TASK-006, TASK-007, TASK-008 — the release record documents their changes and runs the full
  cycle net over their test files.

## Interfaces

- Consumes: the completed TASK-006/007/008 deliverables (their test files must exist and pass)
  and the final diff they produced.
- Produces: release 2.3.12 (package.json + CHANGELOG + version gate) — the record later cycles
  and `ukit diff`/release tooling read.

---

## Discussion

### 2026-09-11 · planner · bao-opus

→ @executor: Keep the changelog section in the file's existing voice (see the 2.3.11 entry:
bold problem statement, then the fix). Four bold lead-ins, no trailing TODOs.

(chưa có comment khác)

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.
-->
