# SPEC — C74 data-foundation W4 G4 (DF-08/09 support)

> Normative target for cycle C74 on main @ `96f23ade`. Source: queued
> roadmap `docs/AI_HANDOFF/queued/data-foundation/PLAN.md` §3 W4 + §4–6 +
> `queued/data-foundation/tasks/DF-08.md`, `DF-09.md`. The C54 support
> stack already exists (`src/core/observability/support/{paths,projector,
> retention,manifest,renderer,import}.js` + `support.test.js` 24 cases +
> `import.test.js` 25 cases). This cycle is **audit + gap-close + proof**,
> not re-implementation. Exit evidence below is the gate, not the file list.

## 1. Scope

Close W4 G4: a cross-platform path/ownership resolver, a sanitized atomic
projection to the OS Documents support view, a user-readable bundle
(readme/import safety), and the six exit evidences. Recorder flag stays
`off`; zero producer migration; zero `template_project/` changes; the
support view is a **derived sanitized projection, never canonical state,
never an upload path** (no network calls in `support/` — audited clean).

## 2. Functional requirements (G4-FR)

| ID | Requirement | Audit status on main |
|---|---|---|
| G4-FR01 | OS-native Documents resolution per platform with typed failure reasons, no leakier fallback | EXISTS — `paths.js` darwin/linux/win32 candidates, 6 tests green |
| G4-FR02 | Platform-correct path semantics | **GAP-a** — `paths.js`/`projector.js` build and join with host `path` (posix on dev host); an injected `platform: 'win32'` must resolve/join with `path.win32`, posix/darwin with `path.posix`; verify `C:\…` + `\` separators and `~/…` + `/` semantics |
| G4-FR03 | Atomic sanitized projection under caps | EXISTS — `projectSupport` double gate (`validateSemanticRecord` → `sanitizeForSupport`), temp-rename writes, manifest last |
| G4-FR04 | Ownership discipline: never overwrite/traverse/delete foreign files; symlinked dir/file refused | EXISTS — lstat checks, manifest-confers-ownership rule, pruning allowlist |
| G4-FR05 | Multi-project isolation | **GAP-b** — all projects share `Documents/UKit Support`; second projection's manifest loses ownership of the first's files → skipped/blocked. Fix: per-project subdirectory `UKit Support/proj-<sha256(projectKey).slice(0,12)>`; key = `options.projectKey`/`snapshot.project_key` else `.ukit`-rooted stable hash via `options.projectRoot`, else `'unknown'` (never basename-derived — rename/two-basename collision rule from DF-08). Manifest declares `project_id_source` (`project_key\|project_root\|unknown`); coverage stays honest, unknown ≠ invented identity |
| G4-FR06 | Size/age/lag coverage + failure promotion | EXISTS — `DEFAULT_CAPS`, `lagMs` in SUMMARY, cap-eviction tests green |
| G4-FR07 | Disable projector + invalidate unsafe snapshots | **GAP-c** — `stage off` skips but never invalidates; redaction-bump invalidation exists inside a projection run only. Add `invalidateSupportView(dir)` exported from `projector.js` (removes ONLY owned names per retention.js allowlist + manifest list; foreign files untouched; typed result `{ok, removed, reason?}`). Wire: when `resolveStage === 'off'`, projector MUST attempt invalidation of prior owned material (best-effort, never blocks the `stage_off` result, never touches foreign files) so disabling cannot leave unsafe snapshots behind |
| G4-FR08 | No auto-upload | EXISTS by design — no http/fetch/socket refs in `support/` (audited). Pin with a source-scan consistency assertion in the contract test |
| G4-FR09 | Self-describing AI-readable bundle + untrusted import | EXISTS — `AI_README`, `validateSupportBundle` (EOCD/CD parse, name/traversal/dup/method/size/ratio/CRC/manifest/extension/JSONL checks, strict unlisted-entry rejection) |
| G4-FR10 | One-folder nontechnical zip import | **GAP-d** — OS "Compress/Zip" produces `FolderName/file` entries; flat-namespace reject makes real zips fail. Import MUST unwrap **exactly one** shared top-level prefix; zero-or-multi-prefix archives unchanged/rejected; traversal under the prefix still rejected after unwrap |
| G4-FR11 | Hostile-zip real tests | PARTIAL — traversal/abs path/bomb/oversized/truncated/dup/method green. **GAP-e**: no zip **symlink-entry** test (external-attr mode `0120000`; entries are in-memory only but MUST be flagged/rejected — decided rule: reject `symlink_entry` on mode bit); no **nested-archive** entry test (a `.zip` member MUST fail `unsupported_entry_type`, not pass name check and die elsewhere silently — already extension-rejected; pin it explicitly); EOCD-at-offset/trailing-garbage edge case to pin |
| G4-FR12 | W4 contract doc | **GAP-f** — `docs/AI_HANDOFF/inventory/w4-support-contract.md` (resolver semantics table, per-project layout, ownership + invalidation rules, import unwrap rule, hostile-vector reason map, explicit unknowns) |

## 3. Non-goals

No recorder enablement, no canonical-store changes, no memory-identity
migration (per-project fallback is the DF-08-sanctioned safe unlinked
default), no telemetry upload path, no nested-archive *parsing* (bundles
stay plain md/json/jsonl), no W5/W6 evaluation work.

## 4. Acceptance (gate evidence)

1. `yarn vitest run tests/core/observability/support.test.js tests/core/observability/import.test.js tests/consistency/w4Support.test.js` green.
2. Zip-1-folder nontechnical test: real zip buffer with `proj-*/file` entries unwraps, verifies checksums, imports.
3. Secret/path scan: bundle bytes contain zero forbidden strings + zero raw absolute paths (existing test stays green; still green after FR05/FR10 changes).
4. Size/age/lag coverage tests stay green.
5. Multi-project ID: two `projectKey`s → two `proj-*` dirs, both owned, neither clobbers the other; rename/basename-collision case distinct pseudonyms.
6. Hostile zip: traversal + symlink-entry + nested-archive + oversized tests all reject with typed reasons, zero filesystem escape.
7. Disable projector → `stage_off` result AND prior owned snapshot invalidated; foreign files survive.
8. `yarn test` clean at wave boundary; reviewer APPROVED/APPROVED-WITH-MINOR.

## 5. Verification commands

See PLAN §5. Planning-review only: `git diff --check`, `git status`.

## 6. Explicit unknowns carried forward

- Whether memory W1 ships a canonical `project_id` this cycle — per-project
  layout uses the unlinked fallback regardless (SPEC §2 FR05), memory key
  adoption is a later seam, never required for G4.
- Win32 `EACCES`/long-path behavior asserted semantically via injected
  platform; a real Windows run remains future host evidence, not a G4 blocker.
- `lagMs`/`maxAgeMs` budget values are heuristic, not benchmark-derived.
