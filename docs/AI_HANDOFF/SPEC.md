# SPEC — C57 ukit-memory W1: identity, eligibility, typed loader, policy parity

Cycle C57 · 2026-09-25 · Baseline: UKit `3.0.8` @ `8bef6bde` (main).
Blueprint: `docs/AI_HANDOFF/queued/ukit-memory/PLAN.md` §W1 (M01-01..M01-05).
W0 evidence: `docs/AI_HANDOFF/inventory/` (memory-io-inventory, baseline-report,
policy-definitions). Read-path only; **no write-path changes** (W2 scope).

## 1. Problem and context

Memory recall/search/injection currently bind records to a project via
`package.json.name`/basename (`detectProjectContext.js:5-11`,
`route-task.mjs:5638`, `reinject-context.mjs:994`). That identity is unstable
(rename breaks it) and forgeable (same-name repos collide). Separately:
`recordWithinScope` (retrieval.js:220-230) lets `project_id=null` records pass
into any project query; `loadV2Records` collapses missing/corrupt/disabled into
`[]` so corrupt stores trigger blind legacy fallback; and three divergent
scope/rank copies exist (retrieval.js, route-task.mjs, reinject-context.mjs).

## 2. Goals

- G1: host-owned stable project identity surviving rename/worktree, never
  derived from `package.json.name` as authority.
- G2: one pure policy module (`resolveEffectiveScope` + `eligible`,
  deny-by-default) used by CLI retrieval and shipped mirrors.
- G3: typed loader result (`ok|empty|missing|corrupt|disabled|migrating`) so
  corrupt ≠ empty and corrupt never triggers legacy injection.
- G4: callsites fixed — `search`/`recall`/`expand`/`getContextInjection`/
  route-task/reinject all apply the same policy; no v2/legacy duplicate; a
  null/absent project ID never widens to cross-repo results.

## 3. Non-goals

- Write-path changes (mutation envelope, locks, tombstones, purge): W2.
- Storage engine changes (SQLite/FTS/vector/graph): W3+.
- Schema changes to records (evidence refs, lineage): W2.
- Deleting legacy v1 lanes or changing `memoryV2.enabled` defaults.
- Auto-episode, decision-plane, canary flags: later waves.
- No real user data in fixtures; synthetic only.

## 4. User journeys

- `ukit memory search <q>` / `ukit memory recall <t>` in a repo: results bound
  to the resolved stable project ID; records from other repos never appear;
  corrupt store → empty result + no legacy resurrection.
- Route-task / PreCompact reinject on claude-code, codex, omp: previous-context
  snapshot applies the same eligibility policy and same identity resolution
  (read-only) as the CLI.
- Repo renamed or opened as a linked worktree: same logical project ID.

## 5. Functional requirements

- FR-001 (M01-01): `src/core/memory/projectIdentity.js` (new) exports
  `resolveProjectIdentity(projectRoot, {homeDir?, mint?})` →
  `{projectId, source, ambiguous}` where `source ∈
  'registry'|'git-common-dir'|'alias'|'unverified'`; `projectId` may be `null`.
  Identity persists in a user-level registry `~/.ukit/storage/projects/registry.json`
  (audited: `uninstallUkit` removes project `.ukit/` recursively —
  `src/core/uninstall.js:277` — so project-local storage cannot hold the ID;
  `~/.ukit` is user-layer data preserved by install/update/uninstall).
- FR-002: rename keeps ID (registry keyed by canonical realpath + git
  common-dir binding); linked worktrees sharing `commondir` share the logical
  project; same-name different repos never share; alias collisions set
  `ambiguous:true` and `projectId:null` instead of guessing.
- FR-003: `detectProjectContext` gains `project.id` from the resolver;
  `project.name` unchanged (display only). `runtimePaths` gains
  `projectIdentityPath` (project-local hint file `.ukit/storage/memory/project.json`
  is NOT used for identity authority — see §14 decision).
- FR-004 (M01-02): `src/core/memory/policy.js` (new, pure, no I/O) exports
  `POLICY_VERSION`, `resolveEffectiveScope(hostContext, requestedScope)` →
  `{scope, projectId, includeUser, denied}` and `eligible(record, context,
  policy)` → `{ok, reason}`. Deny-by-default: repo/task/session-scoped records
  require a non-null, non-ambiguous `context.projectId` match; `scope:'user'`
  requires `includeUser:true`; non-`active` status, expired `valid_until`,
  candidate/observation provenance, and `project_id:null` legacy records are
  denied unless `policy.legacyNullProjectId === 'compat'` (default `'deny'`).
- FR-005 (M01-03): `readRecordStore` returns `{records, invalidSkipped, state}`
  with `state ∈ 'ok'|'empty'|'missing'|'corrupt'`; `storeV2` gains
  `loadRecordsDetailed(projectRoot)` → `{state, records}` adding
  `'disabled'|'migrating'`; `storeV2Loader.loadV2Records` returns
  `{state, records}` (breaking change internal — all callers updated in
  TASK-004/005); `userMemory` gains `loadUserRecordsDetailed({homeDir})`.
  Corrupt store bytes are never written on a read path.
- FR-006 (M01-04): `retrieval.js` imports `policy.js` for all scope/status/TTL
  decisions (replaces `recordWithinScope`/`withinScope` internals); a
  self-contained mirror `template_project/.claude/ukit/runtime/memory-policy.mjs`
  (new; the runtime dir ships via directory manifest item
  `ukit-runtime-scripts`, no manifest edit) carries the same `POLICY_VERSION`,
  `resolveEffectiveScope`, `eligible`, and a read-only
  `resolveProjectIdentityMirror(rootDir)` (never mints, never writes).
- FR-007 (M01-05): `memory search`/`recall` resolve identity and pass
  `projectId`; `expand` filters related items through `eligible`;
  `getContextInjection` applies `eligible` to the v2 lane and includes the
  policy version + projectId in the cache key; route-task and reinject-context
  consume `memory-policy.mjs` (record lane: `project_id===projectId` required
  when scope is repo-bound; null-ID records denied by default); no v2/legacy
  duplicate results.
- FR-008: shadow + legacy compatibility — when v2 state is `missing`/`empty`
  the legacy lane still serves; when `corrupt`/`disabled`/`migrating` it does
  not. All new behavior gated by existing `memoryV2.enabled` /
  `memory.progressiveRetrieval` flags; no new flags this cycle.

## 6. Fullstack scope

- src: `src/core/memory/{projectIdentity.js,policy.js}` (new),
  `recordStore.js`, `storeV2.js`, `storeV2Loader.js`, `userMemory.js`,
  `retrieval.js`, `src/context/detectProjectContext.js`,
  `src/core/runtimePaths.js`, `src/cli/commands/memory.js`.
- template: `template_project/.claude/ukit/runtime/memory-policy.mjs` (new),
  `index/route-task.mjs`, `runtime/reinject-context.mjs`.
- tests: new `tests/core/projectIdentity.test.js`,
  `tests/core/memoryPolicy.test.js`, `tests/core/memoryLoaderStates.test.js`,
  `tests/consistency/memoryPolicyParity.test.js`,
  `tests/cli/memoryScopeBinding.test.js`; updates to existing memory tests.

## 7. Data model

Registry `~/.ukit/storage/projects/registry.json`:
`{schemaVersion:1, projects:{<projectId>:{roots:[realpath], gitCommonDirs:[abs],
aliases:[name], createdAt, updatedAt}}, aliasIndex:{<name>:[<projectId>|'ambiguous']}}`.
`projectId` format: `prj_<sha256(realpath|rand).slice(0,16)>`. Loader result:
`{state, records, invalidSkipped?}`.

## 8. API contract

```
resolveProjectIdentity(projectRoot, {homeDir?, mint?=true}) ->
  Promise<{projectId: string|null, source: 'registry'|'git-common-dir'|'alias'|'unverified', ambiguous: boolean}>
resolveEffectiveScope(hostContext, requestedScope) ->
  {scope: 'repo'|'user'|'session'|'task'|'all', projectId: string|null,
   includeUser: boolean, denied: boolean}
eligible(record, context, policy?) -> {ok: boolean, reason: string}
  context = {projectId, includeUser, now?}; policy = {legacyNullProjectId: 'deny'|'compat'}
loadV2Records(projectRoot, filter?) -> Promise<{state: 'ok'|'empty'|'missing'|'corrupt'|'disabled'|'migrating', records: record[]}>
readRecordStore(recordsPath) -> Promise<{records, invalidSkipped, state}>
```

## 9. UI behavior

CLI output format unchanged; only result membership changes (cross-repo and
null-ID records no longer appear). No new flags or output fields this cycle.

## 10. Edge cases

- Missing/corrupt registry → `unverified`, `projectId:null`, never throws;
  corrupt registry is never overwritten by a read.
- `package.json` absent/corrupt → basename alias only, `source:'unverified'`
  unless registry/git binding exists.
- Two repos with same basename → alias collision → `ambiguous:true`, deny.
- Worktree (`.git` file → `commondir`) → same projectId as main checkout.
- `project_id:null` record + resolved projectId → denied (default) /
  admitted only under explicit `compat` policy.
- Corrupt `records.json` → `state:'corrupt'`, zero records, no legacy
  fallback, file bytes unchanged.
- `memoryV2.enabled:false` → `state:'disabled'`, legacy lane only.

## 11. Test matrix

See PLAN §4 — per-task tables in tasks/TASK-001..005. Negative fixtures reuse
`tests/fixtures/memory-baseline/` (corrupt-json, same-name-repos, rename,
legacy-v1); no real user data.

## 12. Acceptance criteria

- Zero cross-repo/null-ID records admitted under default policy (negative
  fixtures); rename/worktree keep ID; corrupt store never falls back to legacy
  injection; CLI/route/reinject share `POLICY_VERSION`; all W0 baseline
  invariants hold (`corruptStore` read-degrades-safely, `writeBurst` 0 lost).
- `yarn test` green at each wave boundary; `npm pack --dry-run` still passes.

## 13. Migration / upgrade steps

None — additive modules + read-path policy. Existing `records.json` untouched;
`project_id:null` records become invisible to repo queries by default
(documented behavior change, compat flag reserved).

## 14. Open questions and chosen defaults

- Identity location: **user-level registry** chosen (uninstall deletes project
  `.ukit/` — verified `uninstall.js:277`; project-local file would lose the ID
  on uninstall, violating the blueprint's protected-path requirement).
- `project_id=null` default: `deny` (policy-definitions.md leaves this to W1;
  deny-by-default matches the blueprint; `compat` escape hatch kept).
- Mirror packaging: `runtime/` dir item ships new module without manifest
  edits; `index/` would require one — runtime chosen.
- Mirrors never mint IDs (read-only); minting is CLI/src-side only.
- SMB/network-FS registry writes: unmeasured (W0 unknown); registry write is
  best-effort with lock via `withFileLock`; failure degrades to `unverified`.

## 15. Review checklist

- [ ] No `package.json.name` used as identity authority anywhere.
- [ ] `eligible` deny-by-default on every read lane (src + 2 mirrors).
- [ ] Typed states propagated; corrupt ≠ empty; no write on read.
- [ ] Parity test pins `POLICY_VERSION` and behavior across src/mirror.
- [ ] No write-path, schema, flag, or storage-engine changes.
- [ ] Multi-engine: claude-code/codex/omp all consume the same `.claude`
      mirrors — verified by existing conformance tests.
