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

<!-- milestone entries per template format -->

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

---

<!-- Phase 3 executor append `## Executor Report` below this separator. -->
