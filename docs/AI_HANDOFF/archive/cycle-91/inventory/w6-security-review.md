# W6 Security/Privacy Review — ukit-memory stack

- Cycle: C62 (ukit-memory W6), TASK-003
- Scope: `src/core/memory/*`, `src/core/token/index.js` (prompt cache), `src/cli/commands/memory.js` (purge/export lanes)
- Suite: `tests/security/memorySecurity.test.js` — 11 tests, all PASS
- Date: 2026-09-25

## 1. Threat model

| # | Threat | Attacker control | Boundary | Mitigation |
|---|--------|------------------|----------|------------|
| T1 | Prompt injection via stored record text | Record body content | Memory → context injection | Record text renders only as a labeled `- <type>=<text>` bullet under `## Previous Context`; never an instruction block (case 1) |
| T2 | Evidence locator escape (`..`, absolute, symlink) | `evidence[].locator` in records.json | Freshness resolver → filesystem | `resolveLocator` rejects anything outside `projectRoot`; `lstat`+`realpath` containment rejects symlinks pointing outside → `unknown`, never followed (case 2) |
| T3 | Secret/body leakage via telemetry | Any write/search path | Receipts, logs, hook stdout | `appendRolloutReceipt` whitelists `plane/stage/outcome/code/latencyBand` + `ts`; content fields stripped before persist (case 3, 7) |
| T4 | Stale/ineligible memory served as fact | Cross-project, expired, archived, unapproved records | Retrieval → `eligible()` | Deny-by-default policy: status/expiry/provenance/trust-tier/project-binding all gate before ranking (case 4) |
| T5 | Backup/export path escape | Crafted record id, crafted manifest `file` entry | Backup/restore → filesystem | Backup filenames derive from store `kind` only; restore resolves `entry.file` inside `backupDir` and skips out-of-boundary entries (case 5) |
| T6 | Purged data resurrection | Backup restore, prompt cache, index | Purge → all read lanes | Tombstone precedence in restore; CLI purge sweeps `deletePromptCacheEntries`; index is generation-bound + in-memory only (case 6) |

## 2. Data-flow

```
record write → guardWritePayload (reject secrets) → mutateMemory (tombstone check, RMW lock)
             → shadow receipt (counts/codes/bands only)
record read  → loadV2Records (eligibility stage gate) → eligible() → rankHits
             → resolveRecordFreshness (locator containment, ≤8 stats/record)
             → getContextInjection (labeled snippet, prompt cache keyed on ids+freshness)
purge        → mutateMemory 'purge' (record removed, tombstone written)
             → deletePromptCacheEntries (cached content swept)
backup       → createBackup (byte copy + sha256 manifest, mode 0600, under memoryRoot/backups/)
restore      → manifest verify → boundary check → sha256 → parse → mutateMemory 'restore'
             (fingerprint dedupe + tombstone precedence)
```

## 3. Findings & severity

| Sev | Finding | Status |
|-----|---------|--------|
| High | `resolveLocator` passed lexical containment but `fsp.stat` followed symlinks — a symlink inside `projectRoot` pointing outside was stat'd/read and could report `fresh` on outside evidence | **Fixed** (lstat+realpath containment, `locator-unverifiable`) |
| High | `restoreBackup` joined `entry.file` to `backupDir` without containment — a crafted manifest could make restore read any readable file and merge it as records | **Fixed** (`backup-file-out-of-boundary` skip) |
| Med | `recordIndexes` map used but never declared in `retrieval.js` — `resetRecordIndexForTests`/indexed path threw `ReferenceError` | **Fixed** (module-scope `Map` declared) |
| Low | Receipt rotation rewrites whole file at >64KB; bounded, acceptable | Accepted |
| Low | `sha1:` fingerprint path stats the file to distinguish missing vs unreadable — still inside containment, no escape | Accepted |

**Open high-severity issues: 0.**

## 4. Known limitations

- Receipt whitelist strips content but `code` is an unbounded string (schema-bounded keys, not values); rotation caps total size.
- Prompt-cache sweep runs in the CLI purge lane (`memory purge`); a direct `mutateMemory` purge without the sweep leaves a stale cache entry until expiry — callers must use the CLI lane or call `deletePromptCacheEntries`.
- Freshness `unknown` is a label, never an upgrade — callers must not treat it as fresh.
- User-scope purge requires `confirmScope: 'user'`; enforced in `mutateMemory`, not re-tested here (covered by userMemory tests).

## 5. Sign-off

- Suite: `tests/security/memorySecurity.test.js` — 11/11 PASS; regressions `memoryPolicy`, `memoryRetrieval`, `memoryFreshness`, `memoryBackup`, `memoryFlags` all PASS.
- Reviewer: executor (devin/swe-2), 2026-09-25 — pending maintainer sign-off at G6.
