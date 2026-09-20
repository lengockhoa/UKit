# AI Review — UKit Performance Bugs Report

Date: 2026-09-20 · Scope: cảm giác "AI chạy chậm hẳn" trong ~10 ngày gần đây, cả trong
handoff lẫn dùng thường. Chất lượng output KHÔNG nằm trong phạm vi review này.

## 1. Summary

Độ chậm có thật và đo được. Nguyên nhân chính **không phải model** mà là overhead
của chính UKit quanh mỗi tool call:

- Mỗi tool call spawn **6–10 process** (bash + node) chỉ để chạy hooks →
  **~127ms (Read) → ~486ms (Bash) → ~550ms (Edit)** cộng thêm mỗi call.
- `project-important.sh` có tail **p95 = 1.5s** mỗi lần chạy.
- Một số hook chạy **lặp** trong cùng một event (`record-execution.sh` ×3 mỗi
  PostToolUse trên Edit).
- Các lane mới thêm trong C29–C32 (retriever/code-intel, feedback/learning,
  skill-router mở rộng) tăng số hook + số file I/O trên hot path.

Fix khả dĩ lớn nhất: consolidate hook groups qua `hook-chain-runner.mjs` đã có sẵn
(omp bridge đã dùng) — giảm ~10 spawn xuống 1 per group, giữ nguyên verdicts.

## 2. Method

- Telemetry: `.ukit/storage/cache/hook-latency/*.jsonl` — **30,065 invocations**,
  span 2026-09-17 → 2026-09-20 (~2.85 ngày).
- Process floor đo trực tiếp: `node` boot ≈27ms, `bash` ≈10ms, shared per-hook
  floor ≈36ms.
- End-to-end per tool call (đo bằng cách chạy hook chain thật): Read ≈127ms,
  Bash ≈486ms, Edit ≈550ms.
- Hook chain structure: `.claude/settings.json` (installed) +
  `templates/.claude/settings.json` (shipped).

## 3. Findings

| # | Area | Evidence | Cost | Verdict |
|---|------|----------|------|---------|
| F1 | PreToolUse chain — Edit\|Write (7 hooks: protect-files, stale-spec-guard, pre-edit-backup, skill-router, handoff-model-guard, context-hardcap-gate + PostToolUse 3) | settings.json + latency jsonl | ~550ms/call | **fixable — chain consolidation** |
| F2 | PreToolUse chain — Bash (6 hooks: auto-allow-bash, block-dangerous, sensitive-data-guard, handoff-model-guard, context-hardcap-gate, verification-guard + PostToolUse 2) | settings.json + latency jsonl | ~486ms/call | **fixable — chain consolidation** |
| F3 | `project-important.sh` tail | jsonl: n=199, p50=46ms, **p95=1539ms, max=1552ms** | ~1.5s spikes | **fixable — mtime/hash cache** |
| F4 | `record-execution.sh` fires once per matcher group → ×3 per PostToolUse(Edit), ×2 per PostToolUse(Bash) | settings.json groups + jsonl n=3564 | ~80–120ms/call wasted | **fixable — dedupe inside chain** |
| F5 | Per-hook process floor (bash+node spawn ≈36ms shared floor × N hooks) | measured floor + jsonl p50s 25–89ms | dominant term of F1/F2 | root cause of F1/F2 |
| F6 | `block-dangerous.sh` heaviest single hook | jsonl: n=3845, total=356s, p50=89 p95=194 | ~89ms/call on Bash | partially fixable (in-proc) |
| F7 | `hook-chain-runner` already exists & used by omp bridge only | `templates/.claude/ukit/runtime/hook-chain-runner.mjs`, `.omp/hooks/pre/ukit-bridge.js` | — | reuse, don't rebuild |
| F8 | SessionStart chain (4 hooks incl. project-important) | settings.json | ~1.6s worst case | covered by F3 |
| F9 | C29–C32 additions (retriever lanes, feedback/learning, record-execution, session-episode) | git log + hook list | adds hooks+IO per event | audit-complete; fix via F1/F2/F4 |
| F10 | Stop/PreCompact/UserPromptSubmit chains | settings.json (1–4 hooks each) | ~50–250ms/event | minor; same consolidation applies |

### Timeout mapping constraint (found during plan review)

`settings.json` per-hook `timeout` ≠ chain-runner child budget (fixed 12s):
skill-router=20s, auto-allow-bash=15s, compress-output/auto-prune-bash/
reset-compact-pressure/vision-router=12s, stale-spec-guard=11s,
context-window-guard=10s, rest=8s. Consolidation MUST pass per-script budgets
(e.g. `script.sh:20` arg suffix → `N*1000`ms child budget) or skill-router loses
8s of headroom — a behavior regression.

## 4. Root causes

1. **Structural:** every `settings.json` hook row = one `bash <script>` spawn;
   each script then boots `node` for its `.mjs` runtime. N hooks → N×(bash+node).
   The omp bridge already solved this with `hook-chain-runner.mjs` (one node
   process, sequential children, budgets, telemetry); the Claude settings path
   was never migrated.
2. **Growth:** C29–C32 added lanes (record-execution ×3, feedback/learning,
   retriever) — each individually cheap, collectively +N spawns per call.
3. **Tail:** `project-important.sh` re-does full work every invocation (no cache).

## 5. Fixes applied

**None yet in this repo state** — a parallel handoff session superseded the C33
perf plan (`archive/cycle-33-plan-superseded/` referenced; plan preserved in git
commit `4b843f8d`, tasks TASK-233..236 on disk). That session's plan targets the
freeze/stall side of the same complaint (approval prompts, silent waits) — it does
NOT cover the hook-spawn overhead measured here.

Recommended fix order (from superseded plan, still valid):

1. Route each settings.json hook group through `hook-chain-runner.mjs` with
   per-script `:N` timeout suffix (F1, F2, F5, F10) — biggest win, ~400–500ms/call.
2. Dedupe `record-execution.sh` inside the PostToolUse chain (F4).
3. `project-important.sh` mtime+size (or hash) cache with exact invalidation (F3).
4. Re-measure with the same harness; record before/after in this file §6.

Behavior-preservation contract for any fix: identical verdicts (allow/deny/ask),
fail-closed gates unchanged, telemetry rows still written, no hook skipped.

## 6. Before/after

| Metric | Before (measured) | After | Δ |
|--------|-------------------|-------|---|
| Edit tool-call hook overhead | ~550ms | _pending fix_ | — |
| Bash tool-call hook overhead | ~486ms | _pending fix_ | — |
| Read tool-call hook overhead | ~127ms | _pending fix_ | — |
| project-important.sh p95 | 1539ms | _pending fix_ | — |
| Process spawns per Edit call | ~10 | _pending fix_ | — |

## 7. Remaining risks / not fixed

- Consolidation changes failure surface: chain-runner failure taxonomy
  (`timeout`/`budget-exhausted`/`output-overflow`) must map 1:1 to today's
  per-script outcomes for fail-closed gates (protect-files, stale-spec-guard,
  handoff-model-guard, context-hardcap-gate, block-dangerous).
- Per-script timeout suffix must be honored or skill-router regresses (§3 note).
- Parallel-session risk: two handoff runs wrote `docs/AI_HANDOFF/` concurrently;
  the perf plan (commit `4b843f8d`) was superseded by the freeze plan. Whoever
  implements next should salvage TASK-233..236 or fold F1–F5 into the active cycle.
- Quality of output was explicitly out of scope — not verified.
