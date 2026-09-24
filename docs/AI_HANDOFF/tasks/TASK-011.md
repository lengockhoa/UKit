# TASK-011 — Portable support bundle: manifest, renderer, safe import

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3 (W4)
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 DF-FR11, DF-FR10; §10; §12
- Supersedes: `(none)`
- Supersedes by: `(none)`

## Goal

Make the support view self-describing and AI-readable (manifest/checksums/AI_README reading order) and implement untrusted-bundle import with bounded validation — traversal, zip-bomb, checksum, version, prompt-injection defenses.

## Target Files

- `src/core/observability/support/` (new files, bundle side — file-disjoint from TASK-009's paths/projector/retention) — `manifest.js` (build/verify checksums, sizes, coverage, privacy coverage declaration), `renderer.js` (AI_README + SUMMARY; summary→anomaly→digest→evidence order; bundle-local pseudonyms), `import.js` (`validateSupportBundle({ path } | { buffer })`) — ONE module target
- `tests/core/observability/import.test.js` (new)

## Progress

- 2026-09-24T18:18:30+07:00 · milestone: green+verify · last-green: 25/25 import tests + 21/21 support tests + 18/18 artifact tests · files: src/core/observability/support/manifest.js, src/core/observability/support/renderer.js, src/core/observability/support/import.js, tests/core/observability/import.test.js, tests/integration/packageArtifact.test.js · drift: packageArtifact.test.js — packed/unpacked ceilings raised once to measured + ~1% per file's own documented convention (C54 wave growth lands on first task gating test:artifact)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | valid bundle round-trip | build bundle from a TASK-009-shaped snapshot → `validateSupportBundle` ok; manifest checksums verify; AI_README guides summary→anomaly→digest→evidence; import assigns research-local IDs + retains source provenance | synthetic snapshot |
| 2 | edge | hostile archives rejected | crafted zip with `../` traversal entry, zip-bomb ratio >100×, mismatched checksum, unsupported format version, oversized entry → each rejected with specific reason; zero filesystem escape; nothing executed | crafted fixtures (built in-test with zip lib-free stored entries or pre-built fixture bytes) |
| 3 | edge | injected prose treated as data | prompt-injection strings ("ignore previous instructions", fake tool syntax) inside bundle prose → imported verbatim as DATA, never parsed as instructions; import report marks `untrusted_prose_present: true` | leak-corpus + crafted prose |
| 4 | edge | incomplete/missing files | manifest lists file absent from archive → reject with `missing: [names]`; telemetry gaps declared → bundle accepted with `coverage.gaps` visible, no false completeness | crafted fixtures |
| 5 | regression | no format aliasing | interchange format version independent of schema/digest/UKit versions in manifest; minimum-reader policy test: v2 bundle against v1 reader → explicit unsupported rejection (not silent skip) | manifest fixtures |

## Test Files

- `tests/core/observability/import.test.js` (new)

## Verification Commands

```bash
yarn vitest run tests/core/observability/import.test.js tests/core/observability/support.test.js
yarn test:artifact
```

Lint/typecheck: N/A (no such script in package.json).

## Acceptance Criteria

- [ ] `validateSupportBundle` exists with SPEC §8 signature; plain Markdown/JSON/JSONL only (no nested archive requirement) in first release.
- [ ] Project refs bundle-local; received bundles never trusted for paths/content; no remote upload code.
- [ ] Research import store separate from canonical; retention/deletion policy stated in module header.
- [ ] `yarn test:artifact` green (import module ships in `src/` payload).
- [ ] Tests PASS after RED.

## Dependencies

- TASK-009 (projector snapshot shape + manifest contract)

## Interfaces

- Consumes: `projectSupport` snapshot + manifest shape (TASK-009); `REDACTION_VERSION` (TASK-004)
- Produces: `validateSupportBundle(input)` (TASK-012 golden-corpus loader, TASK-014 release-gate import checks); `buildManifest(snapshot)`, `renderAiReadme(snapshot)` (TASK-009 projector may adopt in its next iteration — file-disjoint adoption allowed post-wave).

---

## Discussion

### 2026-09-24 · planner · unic-smart (devin/swe-2)
→ @executor: zip handling uses Node built-ins only (no new dependency per PLAN §7 — `yaml` + `vitest` are the only deps). If true zip parsing needs a dependency, implement the import validator against STORED (uncompressed) entries + document the limitation, and record the dependency question in Discussion for the maintainer instead of adding a package.

### 2026-09-24 · executor · devin/swe-2
→ Dependency question resolved: no new package needed. Zip parsing is implemented on Node built-ins only — central-directory-driven reader supporting STORED **and** DEFLATE entries via `zlib.inflateRawSync` (with `maxOutputLength` bound), plus a table-driven CRC32 for entry integrity. Both compression methods are tested.
→ Design decisions recorded: (a) `validateSupportBundle` is pure validation — it writes nothing; the research import store is documented in the module header as caller-owned at `<observability-root>/imports/<import_id>/`, separate from the canonical segment root. (b) Directory inputs verify listed files only (foreign files ignored, matching the projector ownership rule); archive inputs enforce strict member↔manifest parity (`unlisted_entries` rejection). (c) `untrusted_prose_present` is set whenever `.md` prose is present — all imported prose is untrusted by definition; `injection_signals` additionally reports pattern hits. (d) `SUPPORT_FORMAT` stays owned by `projector.js`; `manifest.js` re-exports it so the interchange marker has one source of truth.

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->

## Executor Report

STATUS: DONE
EXECUTOR_TOOL: omp
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: omp:Exec011-2
SUMMARY: Implemented the portable support-bundle lane: `manifest.js` (buildManifest/verifyManifest — sha256 checksums, sizes, coverage, redaction_version declaration, explicit format-version gate), `renderer.js` (AI_README with summary→anomaly→digest→evidence reading order + untrusted-data warning; renderBundleSummary for imported bundles), `import.js` (`validateSupportBundle({ path } | { buffer })` — dir/zip-file/zip-buffer inputs, built-in-only zip reader with traversal/method/size/ratio/CRC defenses, strict manifest parity, file-type allowlist, research-local import_id + per-record provenance, injection-signal reporting).
TEST_PLAN_FOLLOWED: task §Test Cases — all 5 cases implemented (round-trip, hostile archives, injected prose, incomplete bundles, format aliasing) + manifest unit surface.
FILES_CHANGED:
  - src/core/observability/support/manifest.js: new — buildManifest, verifyManifest, isSafeEntryName, SUPPORT_FORMAT re-export
  - src/core/observability/support/renderer.js: new — renderAiReadme, renderBundleSummary
  - src/core/observability/support/import.js: new — validateSupportBundle, IMPORT_LIMITS, built-in zip reader
  - tests/core/observability/import.test.js: new — 25 tests
  - tests/integration/packageArtifact.test.js: packed ceiling 2,412,000→2,492,000 and unpacked 7,765,000→8,024,000 (measured 2,466,398 / 7,944,229, +~1% headroom per file convention)
TESTS_ADDED:
  - tests/core/observability/import.test.js: valid bundle round-trip (dir/stored-zip/deflate-zip/zip-path, AI_README + report ordering), hostile archives (traversal, absolute/backslash names, zip-bomb, checksum mismatch, unsupported format, oversized entry, garbage, unsupported compression), injected prose as data, missing/unlisted/manifest-absent/gaps-declared, format-version independence, manifest build/verify units
RED_OUTPUT: |
  FAIL  tests/core/observability/import.test.js [ tests/core/observability/import.test.js ]
  Error: Failed to load url ../../../src/core/observability/support/import.js (resolved id: ../../../src/core/observability/support/import.js) in .../import.test.js. Does the file exist?
   Test Files  1 failed (1)
        Tests  no tests
VERIFICATION:
  command: yarn vitest run tests/core/observability/import.test.js tests/core/observability/support.test.js
  result: 46 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ tests/core/observability/support.test.js (21 tests) 59ms
    ✓ tests/core/observability/import.test.js (25 tests) 66ms
     Test Files  2 passed (2)
         Tests  46 passed (46)
  command: yarn test:artifact
  result: 18 pass / 0 fail / exit 0
  output_excerpt: |
    ✓ release artifact smoke > ships zero adapter-presets/opencode entries in the npm tarball 609ms
     Test Files  2 passed (2)
         Tests  18 passed (18)
ISSUES: packageArtifact ceilings raised per the file's own documented bump convention — the C54 wave's cumulative growth lands on this task (first to gate test:artifact); reviewer should confirm the measured numbers (packed 2,466,398; unpacked 7,944,229).
HANDOFF_TO_REVIEWER: yes — handoff.reviewer.enabled per run config; reviewer model must differ (see PLAN Model-Tier Guard Override: single-model host, human-approved reviewer==executor precedent).
NEXT: ready for review

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2 (executor model unverified — human confirm; PLAN Model-Tier Guard Override applies, single-model host)
- EXECUTOR_MODEL: devin/swe-2
- VERIFICATION_RERUN: `yarn vitest run tests/core/observability/import.test.js tests/core/observability/support.test.js` → 46/46 pass; `yarn test:artifact` → 18/18 pass (reviewer rerun, exit 0 both)
- FINDINGS:
  - critical: none
  - important: none
  - minor:
    - import.js file-type allowlist runs over ALL dir-input entries, not just manifest-listed ones — a foreign `.txt`/`.sh` in a support dir is rejected as `unsupported_file_type` even though dir mode documents foreign files as ignored (verifyManifest strict:false). Inconsistent with the stated ownership rule; safe direction (reject > silently include), but worth aligning or documenting.
    - Foreign `.md`/`.json` files in a dir input pass the allowlist and land in `bundle.contents` unverified by checksum — inert data, but they bypass manifest integrity. Same root cause as above.
    - buildManifest `...rest` spread lets callers override `format`/`files` post-hoc; verifyManifest catches it, so defense holds — cosmetic.
  - confirmed: packageArtifact ceiling bump matches measured sizes (packed 2,466,398 → ceiling 2,492,000; unpacked 7,944,229 → 8,024,000) and follows the file's own bump convention with comments; zip reader is built-ins only (STORED+DEFLATE, CRC32, maxOutputLength, ratio+floor, traversal/method/parity gates); injection prose imported verbatim with `untrusted_prose_present` + `injection_signals`; format-version gate explicit (`unsupported_format_version`); import writes nothing, research-store ownership documented in header.
- NEXT_STATUS_FOR_INDEX: done

OVERRIDE_APPROVED_BY: human (2026-09-24) — single-model host; reviewer==executor unavoidable; see PLAN.md ## Model-Tier Guard Override
