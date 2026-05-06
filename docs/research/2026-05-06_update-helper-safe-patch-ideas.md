# Research: Update Helper Safe Patch Ideas for UKit v1.3.0

Date: 2026-05-06  
Imported into: `/Users/lenk/DATA/WORKING/AI PROJECT/UKit`  
Source context: research originally drafted while inspecting installed UKit runtime assets inside `/Volumes/KHOA_EXTENAL/OpenClawIdea` (`UAssistIDE/OpenClawIdea`), not this source repo.

## Why this belongs in UKit

External reference: [`pitroytech/update-helper-skills`](https://github.com/pitroytech/update-helper-skills), especially its update-helper safe patch protocol.

The useful idea is not to copy Update Helper directly, but to adapt a UKit-native safe mutation layer for agent edits. UKit already has routing, impact labels, protected-path hooks, dangerous shell blocking, and verification recommendations, but `Edit|Write` is still allowed through only:

- `.claude/hooks/protect-files.sh`
- `.claude/hooks/skill-router.sh`

Initial source check at import time confirmed `package.json` was `1.2.2`; the implementation was later promoted to `1.3.0`, which adds dedicated Safe Patch helpers and `Edit|Write` hook wiring.

## UKit principles to preserve

1. Fast path stays fast: tiny typo/doc edits should not become ceremony-heavy.
2. Humans remember `ukit install`; safe patch complexity stays inside UKit.
3. Source/index truth first: current file bytes beat stale pasted specs or line numbers.
4. Risk-based guardrails: strict for large/shared-risk/runtime/security files, advisory for low-risk small docs edits.
5. Smallest correct change: safe patching should prevent accidental broad rewrites.
6. Use UKit state: manifests/backups belong under `.ukit/storage/...`.
7. Preserve user/runtime-authored text profiles; generated cache/state can remain canonical UTF-8 no-BOM + LF.

## Candidate v1.3.0 feature definition

> UKit v1.3.0 — Safe Patch Protocol release: adds text profile preservation, stale-spec detection, anchor-first guidance, rollback manifests, and delta-aware verification for large/shared-risk agent edits.

Core invariant:

> For large/shared-risk edits, UKit must not silently patch stale or ambiguous text. It should preserve file text profile, require or recommend unique anchors, keep rollback data, and verify the actual delta after edit.


## Top 3 non-negotiable design points

The v1.3.0 Safe Patch work should prioritize these three ideas first. Backup and delta checks are useful, but they are support mechanisms; these three are the core safety behavior.

### 1. Anchor Search: never trust stale line numbers

Goal: prevent wrong-location edits when line numbers drift or when a pasted block no longer reflects current source.

UKit behavior should be:

- Do not treat `line 800` or a large pasted block as source truth.
- For risky/large/shared files, find a unique current-file anchor first.
- Prefer rare stable anchors:
  - function/class/export names
  - uncommon config keys
  - unique log/error strings
  - Markdown headings
  - rare variable/constant names
- If an anchor has exactly one match, read a bounded window around it and patch only inside that window.
- If an anchor has multiple matches, require a second anchor, a tighter bounded window, or human confirmation.
- If no anchor matches, stop: the file may have been refactored or the spec may be stale.

Recommended implementation shape:

- `templates/.claude/ukit/index/anchor-search.mjs`
- route hints from `src/index/taskRouting.js` / `templates/.claude/ukit/index/route-task.mjs`, for example `editGuard=anchor-required`
- shared-risk classification reused from `src/index/impactCatalog.js`, extended for installed paths like `.claude/hooks/**` and `.claude/ukit/**`

Acceptance tests:

- unique anchor returns count `1` and a bounded context window
- duplicate anchor returns `ambiguous` with sample line numbers/snippets
- missing anchor returns `not-found` and does not recommend blind patching
- risky target route summary includes an anchor guard hint

### 2. Stale-spec detection: current source wins over user/agent spec

Goal: prevent silent merges when a human or another AI already changed the file.

UKit behavior should be:

- For `Edit` payloads, count `old_string` occurrences in the current file bytes/text before allowing the edit.
- `0` matches means stale spec: block/ask instead of silently adapting.
- `>1` matches means ambiguous spec: block/ask for a better anchor or narrower edit.
- `1` match is eligible to proceed, but risky files should record the before hash/profile.
- For shared-risk files, if the user-provided block differs from the current anchor window, present a compact decision point:
  - `Spec says: ...`
  - `Current code is: ...`
  - `Difference: ...`
  - `Choose: Apply as-is / Adapt to current code / Skip`

Recommended implementation shape:

- `templates/.claude/ukit/index/stale-spec-check.mjs` parses Claude hook JSON directly.
- `templates/.claude/hooks/stale-spec-guard.sh` is only a thin wrapper.
- Wire before backup in `Edit|Write` hook order so stale/ambiguous edits do not create unnecessary manifests.

Hook order target:

```text
protect-files → stale-spec-guard → pre-edit-backup → skill-router
```

Important `Write` distinction:

- `Write` has no `old_string`, so existing shared-risk files should be treated as stricter than `Edit`.
- New files can be allowed.
- Existing low-risk docs can be advisory.
- Existing shared-risk/runtime/security files should require backup + anchor/delta evidence, or recommend using `Edit` instead of whole-file `Write`.

Acceptance tests:

- exact single `old_string` occurrence passes
- missing `old_string` on shared-risk existing file blocks or warns strictly
- zero occurrence is stale and blocks/asks
- duplicate occurrence is ambiguous and blocks/asks
- whitespace-only drift can be classified separately from semantic/unknown drift

### 3. Encoding/text-profile safety: Vietnamese/CJK/emoji/BOM must survive edits

Goal: preserve existing file bytes semantics when patching multilingual text or BOM-sensitive scripts.

UKit behavior should be:

- Read bytes first, not just text.
- Detect UTF-8 BOM vs no-BOM.
- Detect LF/CRLF/mixed newline style.
- Decode UTF-8 strictly; do not allow replacement-character corruption.
- Preserve BOM/no-BOM and newline style for existing user/runtime-authored text files.
- Reject or strongly warn if a shebang script has BOM before `#!`.
- Keep generated UKit cache/state canonical UTF-8 no-BOM + LF.

Recommended implementation shape:

- `templates/.claude/ukit/runtime/text-profile.mjs` for installed hook/runtime use.
- Optionally a source-side helper under `src/core/` if tests should import it directly instead of shelling into the template helper.
- Use the helper from stale-spec/backup/patch helper paths before writing manifests or allowing risky edits.

Minimum profile schema:

```json
{
  "hasBom": false,
  "newline": "LF",
  "hasFinalNewline": true,
  "binaryLike": false,
  "utf8Valid": true,
  "sha256": "...",
  "size": 12345
}
```

Acceptance tests:

- UTF-8 BOM + Vietnamese/CJK/emoji remains BOM after helper-mediated patch
- UTF-8 no-BOM remains no-BOM
- CRLF remains CRLF
- LF remains LF
- invalid UTF-8/binary-like target is not decoded with replacement characters
- shebang+BOM is rejected/warned

### Enforcement boundary: guard vs mutation helper

A hook can detect and block unsafe edits, but it cannot reliably preserve encoding if the underlying agent `Edit`/`Write` tool performs the write itself. For strongest protection, UKit should provide a safe patch helper that performs the mutation byte-first.

Recommended rule:

- Low-risk files: allow normal `Edit`; safe patch guard stays advisory/lightweight.
- Shared-risk existing files: require exact single `old_string` and record profile/backup before allowing normal `Edit`; block ambiguous/stale edits.
- BOM/CRLF/multilingual or very large shared-risk files: prefer/require a UKit safe patch helper that reads bytes, applies anchor-bounded replacement, and writes bytes with the original profile.
- Existing shared-risk `Write`: block or require safe patch helper unless explicitly configured otherwise.

This avoids a false sense of safety where UKit detects BOM/newline state but still lets another write path normalize the file.

### Priority implication

For v1.3.0 MVP, implement in this order:

1. text profile helper
2. stale-spec guard for `Edit`
3. anchor-search helper and route hint
4. backup manifests as support for the above
5. post-edit delta verification

This ordering keeps the release focused on preventing wrong/stale/corrupt patches first.

## Adaptation lanes

### 1. Text profile preservation

Problem: files containing Vietnamese, CJK, emoji, CRLF, or UTF-8 BOM can be corrupted or normalized by broad rewrites.

UKit adaptation:

- Add byte-first text profile detection, likely `.claude/ukit/runtime/text-profile.mjs`.
- Track `hasBom`, `newline`, `hasFinalNewline`, `binaryLike`, `sha256`, and `size`.
- Preserve BOM/no-BOM and newline style for existing user/runtime-authored text files.
- Reject or warn on shebang scripts with BOM before `#!`.
- Decode relevant text as UTF-8 strict; do not allow replacement character corruption after patch.

Tests:

- UTF-8 BOM + Vietnamese/CJK/emoji remains BOM.
- UTF-8 no-BOM remains no-BOM.
- CRLF remains CRLF.
- LF remains LF.
- Shebang file with BOM is rejected/warned.

### 2. Anchor-first patching

Problem: line numbers and pasted blocks drift after refactors or earlier patches.

UKit adaptation:

- Add `.claude/ukit/index/anchor-search.mjs`.
- For large/shared-risk files:
  1. search a unique current-file anchor,
  2. confirm occurrence count,
  3. read a bounded window,
  4. patch only in that window,
  5. re-check anchor/new token after patch.
- Route hints in `.claude/ukit/index/route-task.mjs` can surface `editGuard=anchor-required`.
- Reuse impact/shared-risk metadata in `.claude/ukit/index/lib/index-core.mjs` instead of creating a second risk engine.

Good anchors include unique function names, rare config keys, uncommon log strings, and Markdown headings. Bad anchors include raw line numbers, generic names such as `config`/`handler`, and stale long pasted blocks.

Tests:

- Unique anchor returns occurrence count `1`.
- Duplicate anchor returns ambiguous.
- Large/shared-risk route summary includes an anchor guard hint.

### 3. Stale-spec detection

Problem: an `old_string` or user-provided block may no longer match current code, causing silent deletion of newer work.

UKit adaptation:

- Add `.claude/ukit/index/stale-spec-check.mjs`.
- Add a PreToolUse hook such as `.claude/hooks/stale-spec-guard.sh` for `Edit`.
- For `old_string` payloads:
  - occurrence count `0` => stale spec
  - occurrence count `>1` => ambiguous spec
  - occurrence count `1` => safe enough to proceed and record hash
- Strict mode for shared-risk files should stop or ask before semantic/unknown drift is merged.

Tests:

- Missing `old_string` in shared-risk file is blocked/advised.
- Duplicate `old_string` is ambiguous.
- Exact single occurrence passes.
- Whitespace-only drift can be classified separately from semantic/unknown drift.

### 4. Backup and rollback manifests

Problem: UKit blocks some dangerous paths, but allowed risky edits do not automatically keep exact rollback bytes.

UKit adaptation:

- Add backups under `.ukit/storage/backups/<session-or-date>/`.
- Add manifests under `.ukit/storage/cache/edit-manifests/` or the backup folder.
- Likely hooks:
  - `.claude/hooks/pre-edit-backup.sh`
  - `.claude/hooks/post-edit-verify.sh`
- Manifest fields: `file`, `beforeHash`, `afterHash`, `profile`, `tool`, `timestamp`, `anchor`, `specStatus`, `rollbackPath`.

Tests:

- Backup bytes match the original exactly.
- BOM/newline preserved in backup.
- Backup is created for large/shared-risk files.
- Tiny low-risk edits can skip backup unless configured otherwise.

### 5. Delta-aware post-edit verification

Problem: a patch can technically succeed while rewriting too much or touching unrelated hunks.

UKit adaptation:

- Add delta checks in `.claude/hooks/post-edit-verify.sh`.
- Compute changed line count and hunk count.
- Flag unexpected broad rewrites on shared-risk files.
- Update manifest with after hash and delta summary.
- Feed touched file/risk labels into existing verification recommendation logic in `.claude/ukit/index/verify-context.mjs` and `.claude/ukit/index/lib/index-core.mjs`.

Tests:

- One-hunk edit passes.
- Whole-file rewrite on shared-risk file warns/blocks.
- Shared-risk file emits recommended tests from existing impact metadata.

## Proposed risk classification

Strict mode candidates:

- `.claude/ukit/**`
- `.claude/hooks/**`
- `scripts/**` install/update/runtime patching scripts
- `templates/**`
- `.claude/skills/**/SKILL.md`
- `skills/**/SKILL.md`
- auth/security/config/runtime files
- any text file above configured size/line threshold

Advisory mode candidates:

- small docs typo edits
- low-risk new files
- generated UKit cache/state JSON
- files below threshold without shared-risk label

## Suggested implementation phases

### Phase 1 — Guardrail MVP

Deliver:

- `.claude/ukit/runtime/text-profile.mjs`
- `.claude/hooks/pre-edit-backup.sh`
- `.claude/hooks/stale-spec-guard.sh`
- `Edit|Write` hook wiring
- UTF-8/BOM/newline tests
- `old_string` occurrence tests

Acceptance:

- Existing source text files decode as UTF-8 strict.
- BOM/no-BOM and CRLF/LF are preserved by helper tests.
- Missing/duplicate `old_string` is detected.
- Trivial small edits remain low-friction.

### Phase 2 — Anchor and manifest lane

Deliver:

- `.claude/ukit/index/anchor-search.mjs`
- `.claude/ukit/index/stale-spec-check.mjs`
- `.ukit/storage/cache/edit-manifests/` schema
- route hints for large/shared-risk files

Acceptance:

- Anchor candidates are surfaced for large UKit files.
- Ambiguous anchors are reported.
- Stale-spec check can show spec vs current window.

### Phase 3 — Delta and verification integration

Deliver:

- `.claude/hooks/post-edit-verify.sh`
- delta budget checks
- impact-aware verification recommendation integration
- backup manifest after-hash/delta update

Acceptance:

- One-hunk expected edits pass.
- Unexpected broad rewrites of shared-risk files are flagged.
- Verification recommendations reuse existing UKit impact metadata.

### Phase 4 — Runtime patcher safe-write helpers

Only apply where UKit actually owns scripts/templates. Replace risky `read_text(...)/write_text(...)` patch sites that modify existing user/runtime-authored files. Keep generated new files canonical UTF-8 no-BOM + LF.

## Initial verification commands to add/use

Adjust after implementation:

```bash
bash -n .claude/hooks/*.sh
node .claude/ukit/index/anchor-search.mjs --file .claude/ukit/index/route-task.mjs --query buildHelperCommand
node .claude/ukit/index/stale-spec-check.mjs --help
yarn test
```

Add targeted Node tests for helper modules and hook behavior.

## Current caution

The original research was generated in an installed/runtime UKit environment inside another product repo. This file is now in the real UKit source repo, but implementation must still re-inspect current source before coding because source structure may differ from installed assets.

## Source audit notes — 2026-05-06

This section compares the idea with the current UKit source repo.

### No major conceptual conflict

The Safe Patch Protocol fits current UKit architecture. Current source already has:

- `templates/.claude/settings.json` `Edit|Write` hook wiring, but only for `protect-files.sh` + `skill-router.sh`.
- `templates/.claude/hooks/protect-files.sh`, which blocks sensitive paths only.
- `src/index/impactCatalog.js`, `src/index/impactContext.js`, and `src/index/verificationPlan.js`, which already provide shared-risk labels, mirror-pair awareness, and test recommendations.
- `.ukit/storage/...` runtime state for config/cache/memory, which is the right home for agent-edit manifests/backups.

### Source-specific corrections

- Implement against source templates, not just installed/runtime files:
  - `templates/.claude/settings.json`
  - `templates/.claude/hooks/*`
  - `templates/.claude/ukit/runtime/*`
  - `templates/.claude/ukit/index/*`
  - `manifests/platform.full.yaml`
  - `tests/hooks/*` and `tests/integration/installPipeline.test.js`
- Local `.claude/**` files in this repo are useful installed mirrors, but package source truth is under `templates/**`, `src/**`, and `manifests/**`.
- UAssistIDE-specific paths from the original research are absent in this repo and should not be implemented here:
  - `scripts/update-uassistide.sh`
  - `scripts/install-uassistide.sh`
  - `scripts/patch_uassistide_runtime.py`
  - `notes_memory/notes_memory.py`

### Current source friction to account for

- Existing install-time backups use `src/core/paths.js` `backupRoot = .claude/ukit/.ukit/backups`, while runtime state has moved to `.ukit/storage/...`. Agent-edit rollback should use a clearly separate `.ukit/storage/backups` or `.ukit/storage/cache/edit-manifests` lane to avoid confusing install backups with edit backups.
- `src/core/applyPlan.js` already backs up managed install overwrites. Do not replace that with Safe Patch semantics unless deliberately refactoring install behavior; install-managed templates are meant to become the package's canonical content.
- `src/core/buildPlan.js` / `src/core/diffPlan.js` read text templates and existing text targets as `utf8`. That is acceptable for managed templates, but it is not enough for a general agent-edit safe patch helper that must preserve BOM/newlines.
- Current impact catalog classifies source/template surfaces such as `templates/.claude/hooks/**` and `templates/.claude/ukit/**`; a safe patch risk helper should also classify installed runtime paths such as `.claude/hooks/**` and `.claude/ukit/**` because hooks receive installed target paths.
- New hook work must respect the current 8-second hook timeout in `templates/.claude/settings.json`. Keep checks bounded, avoid full-repo scans, and prefer small Node helpers over fragile shell/JQ parsing for multiline `old_string`.
- `Write` has no `old_string`; for existing shared-risk files it should be stricter than `Edit`: require backup + delta budget at minimum, and possibly block/recommend `Edit` unless the file is new or low-risk.
- `PostToolUse` currently only runs for Bash. Delta verification needs explicit `PostToolUse` wiring for `Edit|Write` if Claude's hook payload provides enough result context; otherwise record pre-edit manifests in `PreToolUse` and verify on next Bash/route/explicit helper call.

### Best improvement path

1. Add a shared Node helper module first, likely `templates/.claude/ukit/runtime/text-profile.mjs`, with tests copied/aliased from a source-side helper if one is added under `src/core/`.
2. Add `templates/.claude/ukit/index/stale-spec-check.mjs` as the first guard helper; it can parse Claude hook JSON directly and avoid shell quoting issues.
3. Add `templates/.claude/hooks/stale-spec-guard.sh` as a thin shell wrapper around the Node helper.
4. Add `templates/.claude/hooks/pre-edit-backup.sh` after stale-spec guard in `Edit|Write` hook order: `protect-files` → `stale-spec-guard` → `pre-edit-backup` → `skill-router`.
5. Add manifest entries and install tests for the new hooks/helpers before widening to anchor search and post-edit delta.
