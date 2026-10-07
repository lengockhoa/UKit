# SPEC — C97 module 3 guard safety (additive)
## 1. Problem and context
Committed candidate-only guard/path probes show null redirect with adjacent ||true false refusal, grep cp argument false refusal, missing sed --in-place/unlink/find -delete coverage, and backslash protected paths ignored on Darwin. Commands were never executed. No confirmed count until actual RED/GREEN/review.
## 2. Goals
Remove proven read-only false blocks while strengthening actual writer coverage; equal lexical protection for Windows-shaped separators; preserve all safety/host decision contracts.
## 3. Non-goals
No quota inflation, native Windows smoke claim, skills/agent edits, shared state mutation, classifier changes, broad shell grammar rewrite or worktree cleanup. Header-in-hunk candidate now grounded by canonical verdict probe; TASK011 requires independent baseline RED before repair. Already allowed read-only substitution symptom rejected.
## 4. User journeys
Create session reads docs/diagnostics without accidental write refusal; attempts real shell write still blocks. Explicit implementation reacquisition bypasses only create restriction, not other safety. Protected path in either slash spelling receives same manual-action decision; example/lookalike source path remains allowed.
## 5. Functional requirements
- FR-M3-001 (007): In exact latest create intent, shellWriteHit treats unquoted redirect control delimiter as destination boundary: ls 2>/dev/null||true allowed; actual file redirect and actual writer after ||/;/pipe remain blocked. Match cp/mv/rm/etc at actual command position, not grep arguments; preserve prefix wrappers/absolute executable path/segments/substitution real writers and interpreter write APIs. Explicit verdict-only negative controls `echo "$(cp src/a src/b)"` and ``echo "`cp src/a src/b`"`` must each exit2 with shell-write refusal, even inside double-quoted arguments. Paired `echo 'cp src/a src/b'`, `echo "cp src/a src/b"`, `echo '$(cp src/a src/b)'`, and ``echo '`cp src/a src/b`'`` are literal/read-only and must exit0 without shell-write refusal. Command-position narrowing or argument masking must not hide executing substitutions; never execute any fixture command (no eval or shell -c). Detect sed --in-place and --in-place=backup, unlink, find -delete as real writers, including ordinary option ordering. Read-only sed/find remain allowed. Planning docs/tests Edit remains allowed and source Edit refused. Latest actual implement after create retains module2 reacquisition; do not alter that shared classifier. Three candidate root causes recorded separately: destination boundary, lexical command-position false match, writer coverage. Multiple writer spellings not separate count by default. Unknown/ambiguous constructs stay conservative, no broad allow.
- FR-M3-002 (008): For tool_input.file_path, normalize backslash to slash for lexical basename/component matching only. Existing sensitive exact names (.env/.env.local/.env.production/package-lock.json/yarn.lock), .git/node_modules descendants, .claude/settings.local.json and .ukit/storage/security descendants must yield same verdict for drive/backslash, forward slash, mixed or UNC spelling. Preserve .env.example allow and benign .env.d.ts/app.envrc/not-node_modules/.git-not paths. Empty path retains silent exit0. No filesystem resolution or path writes. Original path may remain stderr diagnostic; stdout generic reason never exposes it. Direct host exit0 permissionDecision deny; UKIT_HOOK_CHAIN_RUNNER chain exit2 ask; existing truncated-unrecoverable deny contract/no-jq fallback unchanged.
- FR-M3-003 (011): `patchTargets(input)` distinguishes real patch metadata from hunk payload across unified, git diff and apply_patch formats and existing input/patch/diff keys. Valid docs/ok.md counted hunks with serialized `--- src/not-a-target.js` removed content or `+++ src/not-a-target.js` added content are docs-only and allow exit0. Genuine subsequent source file headers, moves and deletes remain exit2 deny-exec-surface. Unified/git old/new counts (omitted count means one; zero allowed), multiple hunks and no-newline markers determine completed hunk boundaries; malformed, truncated or overrun ambiguous apparent patches set unparseable and exit2. apply_patch uses its own section delimiters, not unified count syntax; real Add/Update/Delete/Move metadata remains enforced and valid content is not a target. No patch applied. One parsing candidate root cause; actual baseline RED required.
## 6. Fullstack scope
Backend hooks: template_project/.claude/hooks/handoff-model-guard.sh + .claude/hooks twin (007); template_project/.claude/hooks/protect-files.sh + active twin (008). Database/UI/services N/A — local hooks. Integration real subprocess hook payloads, Claude-shaped direct/omp chain modes; Codex not falsely claimed native pretool gate. Security preserve tier guards, source planning denial, secret protection/privacy, incomplete input refusal. Performance five matched samples ms/output UTF8 bytes; >10% and >20ms median growth needs reviewer explanation. Observability per-task JSON. Deployment paired template/active update via future release; no migration.
## 7. Data model
No runtime schema change. New docs/AI_HANDOFF/benchmark/C97-007-evidence.json and C97-008-evidence.json use canonical SPEC §7 fields.007 multiple candidate entries with separate actual RED logs;008 one separator cause. TASK011 adds new docs/AI_HANDOFF/benchmark/C97-011-evidence.json with the same fields and tests/hooks/c97PatchScopeParsing.test.js. Probe results remain candidate-only; stale read-only substitution rejected, patch-hunk awaits executor RED/GREEN/review. Coordinator alone merges shared ledger.
## 8. API contract
Existing internal `shellWriteHit(rawCommand)` → boolean and `createScopeVerdict({toolName:tool,filePath,filePaths,command,projectDir,intent,patchUnparseable})` unchanged. Shell hooks consume same JSON; permissionDecision/output exit semantics in FR-M3-002. No exports/options/config added.
## 9. UI behavior
N/A — hooks only. Existing BLOCKED/create reason unchanged for actual writers; read-only false positives removed. Protected generic manual-action reason unchanged, path excluded from stdout.
## 10. Edge cases
Adjacent operators, real write after read-only command, quoted cp argument, wrappers, actual cp paths, long sed option, read-only find versus -delete, empty file path, mixed/UNC/drive separators, basename/component lookalikes, no jq, truncated payload.
## 11. Test matrix
| Area | Cases | File |
|---|---|---|
| Shell scope | three separate RED causes; negative actual writer controls; planning/implementation | tests/hooks/c97ShellScopeDetection.test.js (new) |
| Path scope | slash variants; exact sensitive names; exceptions; direct/chain privacy | tests/hooks/c97ProtectedPathSeparators.test.js (new) |
| Patch scope | counted content versus metadata, malformed counts, real multi-file/move/delete, apply_patch | tests/hooks/c97PatchScopeParsing.test.js (new) |
Existing createScopeGuard/protectFiles/permissionDecisionEmit tests mandatory targeted regressions.
## 12. Acceptance criteria
FR-M3-001→007, FR-M3-002→008 and FR-M3-003→011 actual RED/GREEN, five samples/twin cmp and independent targeted review. No payload command execution; no settings/safety weakening or unrelated edits; source/tests ownership disjoint.
## 13. Migration / upgrade steps
N/A — no data or flag migration. Future release/install ships reviewed template twins; planner performs no product changes.
## 14. Open questions and chosen defaults
| Question | Default | Reason |
|---|---|---|
| Distinct writer symptoms? | one coverage cause unless independently distinct mechanisms proven | honest count |
| Windows live evidence? | labelled Darwin verdict fixtures | no native host available claim |
| Patch hunk? | TASK011 after007; actual executor RED before edits | canonical verdict probe now grounds one parsing candidate |
| Substitution old symptom? | rejected already allowed | stale finding |
| Parser scope? | minimal conservative command/destination boundaries | preserve safety, avoid unbounded shell engine |
## 15. Review checklist
FR mapped, distinct evidence gated, negative controls effective, exact existing paths/new parents verified, tests grounded, no shared state/file collision, predicate unchanged, no native/quota fabrication.
