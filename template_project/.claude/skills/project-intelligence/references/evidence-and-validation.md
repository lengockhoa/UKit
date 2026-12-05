# Evidence statuses and validation

## Evidence statuses (tag every important claim: `status: <value>`)

| Status | Meaning | Minimum evidence |
|---|---|---|
| observed-runtime | seen running (log, trace, command output this session or recorded) | the artefact path/command |
| test-verified | a test covering it passed with trustworthy evidence | test path + run evidence |
| source-confirmed | code implements it and is reachable from an entry point you traced | `path:line — symbol` + caller |
| partial-verification | implemented, verification incomplete | refs + what is unverified |
| partial | only part of the behaviour exists | refs + missing part |
| configured-not-connected | config/flag/registry entry exists, no reachable consumer | config ref + "no consumer found" |
| documented-only | stated in docs/plans/roadmap, no implementation found | doc ref |
| legacy | deprecated or superseded, still present | ref + replacement |
| suspected-dead | no reachable caller found | ref + search done |
| unknown | could not determine — list in PI-A2 | — |
| inference | architectural conclusion from cited facts | the facts it rests on |
| hypothesis | improvement idea or unconfirmed explanation | — |

Rules: source existence ≠ active; a test file ≠ passing test; docs/plans/handoffs show intent, not implementation; never collapse statuses into "implemented". Static analysis must say so.

## Reference format

`` `path/to/file.ext:42-85 — resolveRequest()` `` — repository-relative, line range, stable symbol. The helper checks file exists, range within the file, and that the symbol occurs at the cited lines (warns if it exists elsewhere = moved).

## Deterministic validation (`project-intel.mjs validate`)

Errors: missing frontmatter, body edited after snapshot (content_sha256), broken/out-of-range/outside-workspace refs, no refs at all, invalid pi-facts JSON, secret-like values. Warnings: missing/empty sections, unknown evidence status, symbol not at cited lines, absolute home paths, components (≥3 source files) not covered, cited files changed since the snapshot commit. Info: source fingerprint changed.

## Semantic validation (your pass, after the helper is clean)

1. Support: for each high-impact claim (PI-01 summary, PI-05 responsibilities, PI-06 flows, PI-08 security), open the cited lines — does the code actually support the claim? A valid line that does not support it is a defect.
2. Coverage: every candidate component from collect is in PI-05 or explicitly out of scope; every entry point and integration appears; no significant uncited subsystem.
3. Consistency: diagrams match PI-05 relationships; versions match manifests; numbers match pi-facts.
4. Intent vs implementation: roadmap/plan items are `documented-only` unless code proves otherwise.
5. Drift severity (validating an older doc): **material** = changed behaviour, contract, dependency, component boundary, security; **minor** = moved lines, renamed internals; **editorial** = wording only. Report drift by severity, not as a raw changed-file count.
6. Freshness: evidence older than the snapshot commit for changed files → re-check or downgrade the status.

## Completion gate

Not "complete" while: helper errors remain, any section is empty without a not-applicable reason, PI-A2 hides nothing (all unknowns listed), or the snapshot status is `inconsistent`/`partial` — report those states honestly instead.
