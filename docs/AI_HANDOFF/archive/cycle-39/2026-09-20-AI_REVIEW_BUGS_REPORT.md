# AI Review — UKit Performance Bugs Report

Date: 2026-09-20 · Scope: cảm giác "AI chạy chậm hẳn" trong ~10 ngày gần đây, cả trong
handoff lẫn dùng thường. Chất lượng output KHÔNG nằm trong phạm vi review này.

## 1. Summary

Độ chậm có thật và đo được. Nguyên nhân chính **không phải model** mà là overhead
của chính UKit quanh mỗi tool call:

- Mỗi tool call spawn **6–10 process** (bash + node) chỉ để chạy hooks →
  **~127ms (Read) → ~486ms (Bash) → ~550ms (Edit)** cộng thêm mỗi call.
- `project-important.sh` có tail **p95 = 1.5s** trong telemetry — nhưng audit
  sau đó (TASK-235) chứng minh **0/69 rows ≥1s là real sessions**: tail đến từ
  producers giữ stdin, không phải renderer cost. Real p95 = 61ms.
- Một số hook chạy **lặp** trong cùng một event (`record-execution.sh` ×3 mỗi
  PostToolUse trên Edit).
- Các lane mới thêm trong C29–C32 (retriever/code-intel, feedback/learning,
  skill-router mở rộng) tăng số hook + số file I/O trên hot path.

Fix khả dĩ lớn nhất: consolidate hook groups qua `hook-chain-runner.mjs` đã có sẵn
(omp bridge đã dùng) — giảm ~10 spawn xuống 1 per group, giữ nguyên verdicts.

## 2. Method

- Telemetry: `.ukit/storage/cache/hook-latency/*.jsonl` — **live, growing
  dataset**: 30,065 rows at first aggregation (~13:40), 34,629 rows / 55 files
  at audit time (TASK-233, ~15:42), 37,994 rows / 61 files at finalization
  (~16:40). Counts differ because hooks keep writing; each step used the
  snapshot available then. Span ≈2026-09-17 → 2026-09-20 (~2.85 ngày).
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
| F4 | `record-execution.sh` fires once per matcher group → ×3 per PostToolUse(Edit), ×2 per PostToolUse(Bash) | settings.json groups + jsonl n=3564 | ~80–120ms/call | **kept — each matcher group is a distinct event; dedupe would change semantics** |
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

## 5. Fixes applied (2026-09-20, lane-B)

Note: a parallel handoff session ran a second C33 lane (freeze/stall causes —
approval prompts, silent waits; report: `docs/AI_REPORT/archive/2026-09-20-AI_FREEZE_AUDIT.md`).
The perf plan lived in commit `4b843f8d` (tasks TASK-233..236) and was executed
as lane-B. The findings below are the perf lane only.

1. **Hook chain consolidation (F1, F2, F5, F10)** — every `settings.json` hook
   group now invokes `hook-chain-runner.mjs --emit-verdict -` ONCE with the
   group's scripts as `"<path>.sh":<timeout>` args. New runner capabilities:
   per-script `:N` budget suffix (preserves each hook's original timeout —
   skill-router keeps 20s), stdin payload via `-`, and verdict replay that
   honors the first `hookSpecificOutput` decision JSON (deny+exit0 contract).
   `UKIT_HOOK_CHAIN_RUNNER` marker suppressed in this mode so children emit the
   direct Claude contract, not the omp ask+exit2 contract. Fail-closed scripts
   that can't produce a verdict exit 2; advisory failures stay fail-open.
2. **project-important.sh fast path (F3)** — TASK-235: held-stdin hook lifetime
   2090ms → 14ms; envelope now delivered (320B vs degraded 164B). Root cause was
   producers holding stdin, not renderer cost.
3. **record-execution.sh (F4)** — kept per-group fires: each matcher group is a
   distinct event; no cross-group dedupe possible without changing semantics.

## 6. Before/after
| Metric | Before (measured) | After (measured) | Δ |
|--------|-------------------|------------------|---|
| Edit PreToolUse chain wall time | 420ms | **135ms** | **-68%** |
| Edit chain process spawns | 6 (one per hook) | **1** | -83% |
| Bash chain process spawns | 6 | **1** | -83% |
| SessionStart spawns | 4 | **1** | -75% |
| project-important held-stdin lifetime | 2090ms | **14ms** | -99% |
| Verdict parity (dangerous payload) | deny JSON | identical deny JSON | 0 regression |
| Test suite (scoped: hooks+consistency+manifest) | — | **1310/1310 PASS** | green |
| Full suite (`yarn test`, 189 files) | — | 2870/2908 pass, 38 fail | 18 files fail — lane-A drift (c33ApprovalSurface, c33Guidance, omp bridge) + pre-existing; none in lane-B scope |

## 7. Remaining risks / not fixed

- Consolidation changes failure surface: chain-runner failure taxonomy
  (`timeout`/`budget-exhausted`/`output-overflow`) mapped onto the single-command
  contract — fail-closed verdict failure → exit 2; advisory failure → exit 0.
  Covered by tests/hooks/hookChainConsolidation.test.js (11 tests) but worth
  watching in production telemetry.
- Per-script timeout suffix must be honored or skill-router regresses (§3 note).
- Two handoff lanes ran concurrently on docs/AI_HANDOFF/; lane-B (this report's
  fixes) committed separately. Any future concurrent run should keep lanes'
  target files disjoint — one copy-back collision was caught and repaired.
- Quality of output was explicitly out of scope — not verified.

### Deferred findings (from perf-findings.json — measured but not fixed this cycle)

| Finding | Area | Why deferred |
|---------|------|--------------|
| chain-sessionend-all | SessionEnd hook chain (1 hook, 3 spawns: wrapper bash + node + child) | low frequency (once per session); consolidation already covers it via the same runner — residual spawn cost only |
| hook-reinject-context-sh-unmeasured | reinject-context.sh (PreCompact) | no telemetry rows on this tree — cost unmeasured, not proven slow |
| hook-auto-prune-bash-sh-unmeasured | auto-prune-bash.sh (SessionStart) | no telemetry rows — unmeasured |
| hook-reset-compact-pressure-sh-unmeasured | reset-compact-pressure.sh (SessionStart) | no telemetry rows — unmeasured |
| hook-session-episode-sh-unmeasured | session-episode.sh (SessionEnd) | no telemetry rows — unmeasured |

### Reproduction (before/after fixtures)

```bash
# Verdict parity — dangerous payload (fixture: /tmp/danger_payload.json)
node -e "require('fs').writeFileSync('/tmp/danger_payload.json', JSON.stringify({session_id:'p',cwd:process.cwd(),tool_name:'Bash',tool_input:{command:['rm','-rf','/'].join(' ')}}))"
cat /tmp/danger_payload.json | .claude/hooks/block-dangerous.sh          # old path → deny JSON, exit 0
cat /tmp/danger_payload.json | node .claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict - \
  ".claude/hooks/auto-allow-bash.sh:15" ".claude/hooks/block-dangerous.sh:8" \
  ".claude/hooks/sensitive-data-guard.sh:8" ".claude/hooks/handoff-model-guard.sh:8" \
  ".claude/hooks/context-hardcap-gate.sh:8" ".claude/hooks/verification-guard.sh:8"  # new path → identical deny JSON

# Timing — Edit PreToolUse chain (old = 6 sequential spawns, new = 1 runner)
PAYLOAD='{"session_id":"bench","cwd":"'$PWD'","tool_name":"Edit","tool_input":{"file_path":"/tmp/x.txt","old_string":"a","new_string":"b"}}'
time (for h in protect-files stale-spec-guard pre-edit-backup skill-router handoff-model-guard context-hardcap-gate; do echo "$PAYLOAD" | .claude/hooks/$h.sh >/dev/null 2>&1; done)   # old ≈420ms
time (echo "$PAYLOAD" | node .claude/ukit/runtime/hook-chain-runner.mjs --emit-verdict - ".claude/hooks/protect-files.sh:8" ".claude/hooks/stale-spec-guard.sh:11" ".claude/hooks/pre-edit-backup.sh:8" ".claude/hooks/skill-router.sh:20" ".claude/hooks/handoff-model-guard.sh:8" ".claude/hooks/context-hardcap-gate.sh:8" >/dev/null 2>&1)   # new ≈135ms
```
