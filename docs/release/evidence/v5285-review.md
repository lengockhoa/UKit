# Independent release review: UKit 5.2.85

Candidate commit: `38803037eeca41ae1b116f48c1de01a6f6bf600b`
Candidate fingerprint: `45a6af008ab4eafca26037458ff7df93e388137c58345978cd3eefb45e81f1a1` (matches `candidate` in `result.json`)

Final verdict: APPROVED

I found no required change in this candidate. All the minor findings below are optional.

REVIEWER_MODEL: unic-sonnet. EXECUTOR_MODEL: unic-opus.

**Verification**
- **`release:verify`:** `result.json` shows `passed` on this git head, 16 of 16 phases with native exit 0, argv `--collect-all` only. The only recorded setting is the step timeout of 45 minutes. I found no failed tests in the phase summaries and no `[flaky]` mark.
- **CI:** run 51515502421 is on this SHA, and all five jobs succeeded.
- **My own run:** I did not repeat `release:verify`. I ran four targeted test files (37 passed) on `opus/int3` at `7abe9ead4`, whose shipped files match the candidate.
- **Coverage:** 214 shipped files changed since 5.2.84. I reviewed the areas named below across the review rounds, not every file.

## V5-01: Admit the complete owner master through sol-review

**Diff** I read the changes to prompt capture, the mission journal and store, Sol review and advisor, mission hooks, classification, restore, closure and the `mission` command, including the later classification and publish-duty fixes.

**Effects** In earlier rounds the master intake and journal tests passed (233 tests), and a 183 KB master with CRLF and BOM was kept byte for byte with 3001 requirements; the change affects how long prompts are stored and reach Sol.

**Owner state** From reading the code, Sol takeover is refused after an owner STOP, while a review job runs, or when the new session has its own open task; the owner-ban tests passed today.

**Claims** The release note about a new session taking along the open Sol task matches what I tested for Claude Code, omp was checked only with a synthetic session id, and the matrix keeps V5-01 `partial`, so it must not be called complete.

## V5-16: Support Rust projects and measured native implementation

**Diff** The Rust engine now also supervises test batches, selects and schedules tests, follows imports and counts mentions; all eight prebuilds were replaced and `serde_json` went to 1.0.157.

**Effects** Earlier I matched the eight binaries to their recorded checksums, and 76 cargo tests and 394 native tests passed; native code has not changed since, and only the darwin-arm64 binary ran on my side.

**Owner state** Restricted file access and background calibration are opt-in, `UKIT_NATIVE=0` turns the native engine off, and background hashing uses at most a quarter of the processors.

**Claims** The release notes claim no speed gain and their timing medians match the records, the advisory claim is backed by the passing security phase, and the matrix keeps V5-16 `partial`.

## Open minor findings (optional)
1. **Native `discover` speed** is no longer required to beat JavaScript (`tests/trace/b46/lane6-profile-baseline-b.test.js`). No tracked current ratio exists, and I have not checked whether the 250-file threshold still fits.
2. **Folded table tests** (`ownerEffectBan`, `l2-worker-parity`) lose per-row results, and the design audit counts fewer cases.
3. **Two concurrency tests** are weaker in the candidate. The fix in `7abe9ead4` reads well and passed, but it is not part of this release. A child row overwritten before any child has closed would still go unnoticed.
4. **Whole-suite pin** (`l4-full-suite.test.js:52`): declining it is accepted for this release. Once the delivery record exists, that test says nothing about later code and is not to be cited for it.
5. **Audit exceptions** are on record, but a clean checkout still has to copy them into its untracked config.
6. **Overlapping global installs** could delete each other's rollback copy (`src/core/update.js:238`).
7. **Order wording edge cases** reported in earlier rounds remain, and I did not probe them again on this SHA. They include unusual "publish ..." phrases, and a "cannot" clause turning a work order into a restriction, which dates from 5.2.84.
8. **Missing notice:** no "newer accepted revision" message appears when a session's only earlier prompt is the master (`template_project/.claude/ukit/runtime/mission/hooks.mjs:164` onwards).

**Publishing condition:** tag and publish from exactly `38803037eeca41ae1b116f48c1de01a6f6bf600b`. The later commits `52975d945` and `7abe9ead4` are covered by neither this review nor the verification.

Records are in `/Volumes/KHOA_EXTENAL/ukit-release-tmp/op48/rel85`.