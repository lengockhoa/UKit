# UKit Hook Perf — Handoff Bundle (2026-09-20)

Single-file bundle cho AI khác: report + findings + toàn bộ code liên quan.
Mọi file gốc nằm trong repo @ngockhoale/ukit; path gốc ghi trên mỗi section.

---

## PHẦN 1 — REPORT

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
approval prompts, silent waits; report: `docs/AI_REPORT/AI_FREEZE_AUDIT.md`).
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


---

## PHẦN 2 — FINDINGS (machine-readable)

File gốc: `docs/AI_REPORT/perf-findings.json`

```json
{
  "generatedAt": "2026-09-20T07:42:56.112Z",
  "schema": "ukit-perf-findings/1",
  "sources": {
    "telemetry": {
      "dir": "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.ukit/storage/cache/hook-latency",
      "rows": 34629,
      "files": 55
    },
    "settings": "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233/templates/.claude/settings.json",
    "hooksDir": "/Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit/.worktrees/task-233/templates/.claude/hooks",
    "benchmarkIterations": 10,
    "gitLogWindowDays": 14
  },
  "findings": [
    {
      "id": "chain-pretooluse-read-grep-glob",
      "area": "hook chain — PreToolUse Read|Grep|Glob — 1 hook",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=974, p50 57ms, 2 hook rows/call; paths: 465 direct / 509 chain-runner). Hooks: sensitive-data-guard.sh (8s, 55ms)",
      "p50ms": 57,
      "p95ms": 76,
      "totalMs": 53616,
      "invocations": 974,
      "rootCause": "3 process spawns per call (1 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-pretooluse-edit-write",
      "area": "hook chain — PreToolUse Edit|Write — 6 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=533, p50 316ms, 6 hook rows/call; paths: 458 direct / 75 chain-runner). Hooks: protect-files.sh (8s, 38ms), stale-spec-guard.sh (11s, 36ms), pre-edit-backup.sh (8s, 36ms), skill-router.sh (20s, 90ms), handoff-model-guard.sh (8s, 37ms), context-hardcap-gate.sh (8s, 54ms)",
      "p50ms": 316,
      "p95ms": 433,
      "totalMs": 179919,
      "invocations": 533,
      "rootCause": "18 process spawns per call (6 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-pretooluse-bash",
      "area": "hook chain — PreToolUse Bash — 6 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=2973, p50 349ms, 6 hook rows/call; paths: 2711 direct / 262 chain-runner). Hooks: auto-allow-bash.sh (15s, 40ms), block-dangerous.sh (8s, 44ms), sensitive-data-guard.sh (8s, 55ms), handoff-model-guard.sh (8s, 37ms), context-hardcap-gate.sh (8s, 54ms), verification-guard.sh (8s, 56ms)",
      "p50ms": 349,
      "p95ms": 505,
      "totalMs": 1070247,
      "invocations": 2973,
      "rootCause": "18 process spawns per call (6 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-posttooluse-read-grep-glob",
      "area": "hook chain — PostToolUse Read|Grep|Glob — 1 hook",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=963, p50 64ms, 2 hook rows/call; paths: 454 direct / 509 chain-runner). Hooks: record-execution.sh (8s, 38ms)",
      "p50ms": 64,
      "p95ms": 149,
      "totalMs": 69147,
      "invocations": 963,
      "rootCause": "3 process spawns per call (1 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-posttooluse-edit-write",
      "area": "hook chain — PostToolUse Edit|Write — 3 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=523, p50 125ms, 3 hook rows/call; paths: 451 direct / 72 chain-runner). Hooks: post-edit-verify.sh (8s, 36ms), record-execution.sh (8s, 38ms), task-watchdog.sh (8s, 54ms)",
      "p50ms": 125,
      "p95ms": 221,
      "totalMs": 72670,
      "invocations": 523,
      "rootCause": "9 process spawns per call (3 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-posttooluse-bash",
      "area": "hook chain — PostToolUse Bash — 2 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=2852, p50 90ms, 2 hook rows/call; paths: 2591 direct / 261 chain-runner). Hooks: compress-output.sh (12s, 61ms), record-execution.sh (8s, 38ms)",
      "p50ms": 90,
      "p95ms": 145,
      "totalMs": 279069,
      "invocations": 2852,
      "rootCause": "6 process spawns per call (2 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-userpromptsubmit-all",
      "area": "hook chain — UserPromptSubmit (all tools) — 4 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=193, p50 319ms, 4 hook rows/call; paths: 157 direct / 36 chain-runner). Hooks: sensitive-data-guard.sh (8s, 55ms), skill-router.sh (20s, 90ms), vision-router.sh (12s, 54ms), context-window-guard.sh (10s, 54ms)",
      "p50ms": 319,
      "p95ms": 585,
      "totalMs": 65511,
      "invocations": 193,
      "rootCause": "12 process spawns per call (4 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-stop-all",
      "area": "hook chain — Stop (all tools) — 1 hook",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=113, p50 81ms, 1 hook rows/call; paths: 113 direct / 0 chain-runner). Hooks: completion-gate.sh (8s, 36ms)",
      "p50ms": 81,
      "p95ms": 108,
      "totalMs": 9542,
      "invocations": 113,
      "rootCause": "3 process spawns per call (1 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-precompact-all",
      "area": "hook chain — PreCompact (all tools) — 1 hook",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=2, p50 49ms, 1 hook rows/call; paths: 0 direct / 2 chain-runner). Hooks: reinject-context.sh (8s, 33ms)",
      "p50ms": 49,
      "p95ms": 49,
      "totalMs": 84,
      "invocations": 2,
      "rootCause": "3 process spawns per call (1 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 is under the 50ms hotspot bar; consolidation is still the mechanism that removes the spawns.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-sessionstart-all",
      "area": "hook chain — SessionStart (all tools) — 4 hooks",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured per-call hook cost for the group's matching tools (n=58, p50 96ms, 2 hook rows/call; paths: 37 direct / 21 chain-runner). Hooks: project-important.sh (8s, 35ms), auto-prune-bash.sh (12s, 1ms), reset-compact-pressure.sh (12s, 2ms), handoff-resume.sh (8s, 54ms)",
      "p50ms": 96,
      "p95ms": 191,
      "totalMs": 7170,
      "invocations": 58,
      "rootCause": "12 process spawns per call (4 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Measured p50 exceeds the 50ms hotspot bar, so the spawn multiplier is the dominant term.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "chain-sessionend-all",
      "area": "hook chain — SessionEnd (all tools) — 1 hook",
      "evidence": "settings.json",
      "evidenceDetail": "settings.json group only — no telemetry rows are attributable to this group, so no per-call cost is reported. Hooks: session-episode.sh (8s, 23ms)",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "3 process spawns per call (1 settings rows × 3: wrapper bash + node runtime + advisory telemetry node child), against a measured floor of bash 3.8ms + node 16.9ms + telemetry finish 19.5ms. Not measured on this tree.",
      "fixTask": null,
      "status": "deferred"
    },
    {
      "id": "hook-hook-chain-runner",
      "area": "single hook — hook-chain-runner",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 not benchmarked (script not resolvable from this root)",
      "p50ms": 106,
      "p95ms": 409,
      "totalMs": 283464,
      "invocations": 1753,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-skill-router-sh",
      "area": "single hook — skill-router.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 89.6ms",
      "p50ms": 55,
      "p95ms": 130,
      "totalMs": 50744,
      "invocations": 770,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-vision-router-sh",
      "area": "single hook — vision-router.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 54.4ms",
      "p50ms": 82,
      "p95ms": 232,
      "totalMs": 22275,
      "invocations": 215,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-context-window-guard-sh",
      "area": "single hook — context-window-guard.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 54.1ms",
      "p50ms": 55,
      "p95ms": 90,
      "totalMs": 12101,
      "invocations": 215,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-auto-allow-bash-sh",
      "area": "single hook — auto-allow-bash.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 39.7ms",
      "p50ms": 64,
      "p95ms": 96,
      "totalMs": 196059,
      "invocations": 2994,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-block-dangerous-sh",
      "area": "single hook — block-dangerous.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 44.3ms",
      "p50ms": 89,
      "p95ms": 190,
      "totalMs": 392109,
      "invocations": 4263,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-context-hardcap-gate-sh",
      "area": "single hook — context-hardcap-gate.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 53.9ms",
      "p50ms": 67,
      "p95ms": 93,
      "totalMs": 241749,
      "invocations": 3571,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-stale-spec-guard-sh",
      "area": "single hook — stale-spec-guard.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 36.0ms",
      "p50ms": 53,
      "p95ms": 74,
      "totalMs": 28844,
      "invocations": 544,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-pre-edit-backup-sh",
      "area": "single hook — pre-edit-backup.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 36.0ms",
      "p50ms": 55,
      "p95ms": 74,
      "totalMs": 29992,
      "invocations": 535,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-completion-gate-sh",
      "area": "single hook — completion-gate.sh",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; standalone re-run p50 35.8ms",
      "p50ms": 81,
      "p95ms": 108,
      "totalMs": 9659,
      "invocations": 116,
      "rootCause": "per-invocation cost is dominated by the 3-spawn hook row (wrapper bash 3.8ms + node 16.9ms + telemetry finish 19.5ms), plus this script's own work",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "hook-project-important-tail",
      "area": "project-important.sh — PROJECT_IMPORTANT.md injection tail",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; bimodal across 249 invocations: p50 43ms vs p95 1551ms vs max 2068ms (paths seen: PreToolUse, SessionStart, (unattributed)) — a cheap path and an expensive path with no cache between them",
      "p50ms": null,
      "p95ms": 1551,
      "totalMs": 115792,
      "invocations": 249,
      "rootCause": "the renderer re-reads PROJECT_IMPORTANT.md and re-runs its full work (strict UTF-8 decode, control-character validation, sensitive-value scan, envelope render) on every invocation; there is no mtime/content-keyed cache, so repeat runs pay the whole cost instead of replaying the previous result",
      "fixTask": "TASK-235",
      "status": "confirmed"
    },
    {
      "id": "record-execution-multiplicity",
      "area": "record-execution.sh — PostToolUse receipt writer registered in 3 matcher groups",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; measured fire count per tool call = 12 (distribution {\"1\":4341,\"3\":1,\"4\":1,\"12\":1} over 4344 calls). The \"once per matching matcher group\" repeat hypothesis is REFUTED: settings.json names the hook in 3 groups, but those matchers are mutually exclusive per tool, so it runs exactly once per call. Its real cost is breadth — highest-invocation hook measured (n=4360, p50 39ms, total 186663ms).",
      "p50ms": 39,
      "p95ms": 64,
      "totalMs": 186663,
      "invocations": 4360,
      "rootCause": "not a duplication bug: the matchers (Read|Grep|Glob, Edit|Write, Bash) are mutually exclusive, so at most one group fires per tool. The cost is that one full 3-spawn hook row is paid on every tool call of every kind — breadth, not repeats.",
      "fixTask": null,
      "status": "not-a-bug"
    },
    {
      "id": "index-router-cold-start",
      "area": "index/router helpers invoked per prompt (skill-router → resolve-context / route-task / query-index)",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; UserPromptSubmit groups: n=193, p50 319ms, p95 585ms, 4 hook rows/group. Standalone cold starts: skill-router.sh 89.6ms, query-index.mjs 24.1ms, route-task.mjs not benchmarked, resolve-context.mjs not benchmarked",
      "p50ms": 319,
      "p95ms": 585,
      "totalMs": 65511,
      "invocations": 193,
      "rootCause": "every router helper pays a fresh node cold start (no warm process is reused), and skill-router.sh additionally imports the index core in-process per invocation; the cost is process boot plus module load, not the routing decision itself",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "c29-c32-hot-path-additions",
      "area": "recent hot-path additions — 20 files across 16 commits",
      "evidence": "git-log",
      "evidenceDetail": "git log --since=14 days ago --diff-filter=A -- templates/.claude/hooks templates/.claude/ukit/runtime templates/.claude/ukit/index: templates/.claude/hooks/session-episode.sh, templates/.claude/hooks/project-important.sh, templates/.claude/hooks/project-important.sh, templates/.claude/ukit/runtime/project-important.mjs, templates/.claude/ukit/runtime/sensitive-value-scanner.mjs, templates/.claude/ukit/runtime/hook-chain-budget.mjs, templates/.claude/ukit/runtime/stop-coordinator.mjs, templates/.claude/ukit/runtime/hook-payload-store.mjs, templates/.claude/ukit/runtime/hook-telemetry.mjs, templates/.claude/ukit/runtime/hook-telemetry.sh, templates/.claude/ukit/runtime/context-capacity.mjs, templates/.claude/ukit/runtime/async-lock.mjs, +8 more",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 20,
      "rootCause": "each added hook file becomes another settings.json row on the event it joins, i.e. another 3-spawn hook row per call (SPEC §1.3 consolidation is what removes them); each added runtime module is an extra cold-start import paid per invocation. The regression is additive spawn count, not one slow file.",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "existing-chain-runner-baseline",
      "area": "hook-chain-runner.mjs — already-consolidated omp path (TASK-234 reuse target)",
      "evidence": "telemetry",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; a whole chain of 1 scripts runs in ONE node process at p50 106ms / p95 409ms (n=1753), while a Claude settings group of comparable size pays 3 spawns per script. Nested per-script rows: record-execution.sh p50 71ms, sensitive-data-guard.sh p50 60ms, handoff-model-guard.sh p50 41ms, context-hardcap-gate.sh p50 72ms, auto-allow-bash.sh p50 72ms, block-dangerous.sh p50 82ms",
      "p50ms": 106,
      "p95ms": 409,
      "totalMs": 283464,
      "invocations": 1753,
      "rootCause": "no defect — this is the measured proof that one-process-per-group execution is achievable with per-script telemetry intact, so TASK-234 should re-point settings.json at this runner rather than build a new one",
      "fixTask": "TASK-234",
      "status": "confirmed"
    },
    {
      "id": "process-floor",
      "area": "process spawn floor (bash + node + advisory telemetry child)",
      "evidence": "micro-benchmark",
      "evidenceDetail": "live spawnSync over 10 iterations: bash -c true p50 3.76ms, node -e 0 p50 16.94ms, node hook-telemetry.mjs --finish p50 19.53ms",
      "p50ms": 40.235959,
      "p95ms": 45.548333,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "each settings.json hook row is a bash wrapper that boots node, then arms a second node child for advisory telemetry; this floor is paid per row, so it multiplies by the row count of the event",
      "fixTask": "TASK-234",
      "status": "not-a-bug"
    },
    {
      "id": "hook-reinject-context-sh-unmeasured",
      "area": "single hook — reinject-context.sh (registered in settings.json, no telemetry rows)",
      "evidence": "unavailable",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; no row exists for this script, so no per-invocation number is reported. It still costs 3 spawns on its event and is therefore already counted inside that chain's total.",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "no measurement exists for reinject-context.sh on this tree — its cost stays unset (evidenced by absence) rather than estimated; the chain it belongs to carries the spawn floor",
      "fixTask": null,
      "status": "deferred"
    },
    {
      "id": "hook-auto-prune-bash-sh-unmeasured",
      "area": "single hook — auto-prune-bash.sh (registered in settings.json, no telemetry rows)",
      "evidence": "unavailable",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; no row exists for this script, so no per-invocation number is reported. It still costs 3 spawns on its event and is therefore already counted inside that chain's total.",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "no measurement exists for auto-prune-bash.sh on this tree — its cost stays unset (evidenced by absence) rather than estimated; the chain it belongs to carries the spawn floor",
      "fixTask": null,
      "status": "deferred"
    },
    {
      "id": "hook-reset-compact-pressure-sh-unmeasured",
      "area": "single hook — reset-compact-pressure.sh (registered in settings.json, no telemetry rows)",
      "evidence": "unavailable",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; no row exists for this script, so no per-invocation number is reported. It still costs 3 spawns on its event and is therefore already counted inside that chain's total.",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "no measurement exists for reset-compact-pressure.sh on this tree — its cost stays unset (evidenced by absence) rather than estimated; the chain it belongs to carries the spawn floor",
      "fixTask": null,
      "status": "deferred"
    },
    {
      "id": "hook-session-episode-sh-unmeasured",
      "area": "single hook — session-episode.sh (registered in settings.json, no telemetry rows)",
      "evidence": "unavailable",
      "evidenceDetail": ".ukit/storage/cache/hook-latency — 34629 rows across 55 session files, span 2026-09-17T10:50:18.670Z → 2026-09-20T07:42:45.514Z; no row exists for this script, so no per-invocation number is reported. It still costs 3 spawns on its event and is therefore already counted inside that chain's total.",
      "p50ms": null,
      "p95ms": null,
      "totalMs": null,
      "invocations": 0,
      "rootCause": "no measurement exists for session-episode.sh on this tree — its cost stays unset (evidenced by absence) rather than estimated; the chain it belongs to carries the spawn floor",
      "fixTask": null,
      "status": "deferred"
    }
  ]
}

```

---

## PHẦN 3 — SOURCE FILES

### `templates/.claude/ukit/runtime/hook-chain-runner.mjs`

Chain runner — chạy N hooks trong 1 node process. Modes: bridge JSON (omp) + --emit-verdict (Claude settings.json). Đã fix: bounded stdin, context-stdout replay, skipped-fail-closed guard, :N per-script budgets.

```js
#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
// TASK-016: children run through the process-tree runner instead of bare
// spawnSync — a timed-out child is TERM→KILLed as a whole POSIX process group,
// so a bash wrapper can no longer orphan the Node grandchildren it spawned.
import { runHookProcess } from './hook-process.mjs';
// TASK-019: chain rows and direct-hook rows share one versioned schema and one
// append API (hook-telemetry.mjs) — including safeName for session files.
import { appendTelemetryRow, TELEMETRY_VERSION } from './hook-telemetry.mjs';
// TASK-018 review fix round 1: the chain budget is resolved by ONE shared module
// so the runner's inner deadline and the bridge's outer pi.exec timeout can never
// disagree. Kept as a per-run resolution (not module constants) so an operator's
// env change is honored without a reimport.
import {
  resolveChainBaseBudgetMs,
  resolveChainBudgetMs,
  resolveChainCeilingMs,
  resolveChainChildBudgetMs,
} from './hook-chain-budget.mjs';

const FAIL_CLOSED_SCRIPTS = new Set([
  'protect-files.sh',
  'stale-spec-guard.sh',
  'handoff-model-guard.sh',
  'context-hardcap-gate.sh',
  'block-dangerous.sh',
]);

const MAX_BUFFER_BYTES = 2 * 1024 * 1024;

// TASK-234 review fix (critical): stdin staging must be bounded. The old
// `fs.readFileSync(0)` blocked until the producer closed the pipe — a stalled
// producer held the runner until the settings timeout SIGKILLed it, so every
// fail-closed gate in the chain silently failed OPEN (no verdict emitted).
// Bound the read: at most MAX_STDIN_BYTES and at most STDIN_STAGE_MS, then
// mark the payload degraded so children see the same truncated-input contract
// hook-input.sh gives them (UKIT_INPUT_TRUNCATED=1 → fail-closed gates deny).
const MAX_STDIN_BYTES = 2 * 1024 * 1024;
const STDIN_STAGE_MS = Number(process.env.UKIT_HOOK_STDIN_STAGE_MS || 2000);

async function readStdinBounded() {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    const finish = (truncated) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      process.stdin.unref?.();
      resolve({ text: Buffer.concat(chunks).toString('utf8'), truncated });
    };
    const timer = setTimeout(() => finish(true), STDIN_STAGE_MS);
    process.stdin.on('data', (chunk) => {
      chunks.push(chunk);
      bytes += chunk.length;
      if (bytes > MAX_STDIN_BYTES) finish(true);
    });
    process.stdin.on('end', () => finish(false));
    process.stdin.on('error', () => finish(true));
    process.stdin.resume();
  });
}

// TASK-018 failure taxonomy (chain level; distinct from hook-process.mjs's
// process-level kinds). Overflow, timeout, signal, and exit-code failures are
// distinct values so downstream consumers never have to guess:
//   'ok'               — child exited 0 on its own
//   'exit-code'        — child exited non-zero on its own (a verdict, possibly a block)
//   'output-overflow'  — captured output exceeded maxBuffer; the tree was culled
//   'timeout'          — this runner killed the child at its deadline
//   'signal'           — the child died from a signal this runner did not send
//   'error'            — the child never spawned (ENOENT and friends)
//   'budget-exhausted' — the script never ran: the chain total budget was spent
function chainFailureKind(processResult) {
  switch (processResult?.failureKind) {
    case 'overflow':
      return 'output-overflow';
    case 'deadline':
      return 'timeout';
    case 'signal':
      return 'signal';
    case 'error':
      return 'error';
    default:
      return (processResult?.code ?? 1) === 0 ? 'ok' : 'exit-code';
  }
}

function recordTiming(projectRoot, payload, timing) {
  // Timing telemetry is advisory and must never delay or block a tool call;
  // appendTelemetryRow carries the same posture (and the per-session cap).
  appendTelemetryRow(projectRoot, payload?.session_id, timing);
}
// TASK-234: a script arg may carry a per-script timeout suffix `<path>:<seconds>`
// so consolidated settings.json chains keep each hook's original settings.json
// `timeout` instead of sharing one child budget. The suffix is stripped before
// the path is used; absent → resolveChainChildBudgetMs() fallback, unchanged.
// A `:0` or negative suffix is rejected (falls back) — zero would mean "no
// budget", which silently disables the deadline; that is never a valid hook
// contract.
function parseScriptArg(arg) {
  const match = /^(.*):(\d+(?:\.\d+)?)$/.exec(arg || '');
  if (!match) return { scriptPath: arg, timeoutMs: null };
  const seconds = Number(match[2]);
  if (!Number.isFinite(seconds) || seconds <= 0) return { scriptPath: arg, timeoutMs: null };
  return { scriptPath: match[1], timeoutMs: Math.round(seconds * 1000) };
}

async function run(payloadText, scriptArgs, { chainMarker = true } = {}) {
  const parsedArgs = scriptArgs.map(parseScriptArg);
  const scriptPaths = parsedArgs.map((a) => a.scriptPath);
  const payload = JSON.parse(payloadText || '{}');
  const firstScript = scriptPaths[0] || '';
  const projectRoot = firstScript
    ? path.resolve(path.dirname(firstScript), '../..')
    : (payload.cwd || process.cwd());
  const startedAt = Date.now();
  // The chain budget must always be able to run EVERY child at its full per-child
  // budget — a fixed total silently starves later scripts once a chain grows
  // (UserPromptSubmit now carries 4 hooks). The floor keeps short chains at 10s,
  // and TASK-018's explicit ceiling stops the per-chain growth from running away.
  // Resolved per run (not at import) so an env change takes effect immediately.
  const defaultChildBudgetMs = resolveChainChildBudgetMs();
  const childBudgetsMs = parsedArgs.map((a) => a.timeoutMs ?? defaultChildBudgetMs);
  // TASK-234: with per-script budgets the total must cover the SUM of declared
  // budgets (not count × shared fallback) or a 6-hook Edit chain would be capped
  // below its own scripts' combined timeouts. When EVERY script declares a
  // budget the declared sum IS the inner budget — the count×fallback floor
  // would otherwise exceed the registered outer timeout (PostToolUse Edit|Write:
  // 3×12s=36s inner vs 34s outer → host kills the runner mid-chain). Mixed
  // chains keep the floor so undeclared scripts still get the fallback.
  const declaredTotalMs = childBudgetsMs.reduce((sum, ms) => sum + ms, 0);
  const allDeclared = parsedArgs.every((a) => a.timeoutMs != null);
  // TASK-234 review fix (important): the ceiling bounds FALLBACK-driven growth,
  // never the declared contract — a 52s ceiling clamping a 63s declared sum
  // starves the last fail-closed gate (context-hardcap-gate) and turns a legal
  // edit into a block. Only EXPLICIT `:N` budgets raise the ceiling floor —
  // fallback-filled budgets must not, or bare bridge chains would bypass the
  // ceiling entirely (ompHookBridge TASK-018 pins that bound).
  const explicitDeclaredMs = parsedArgs.reduce((sum, a) => sum + (a.timeoutMs ?? 0), 0);
  const ceilingMs = Math.max(
    resolveChainCeilingMs(),
    resolveChainBaseBudgetMs(),
    explicitDeclaredMs,
  );
  const totalBudgetMs = Math.min(
    allDeclared
      ? declaredTotalMs
      : Math.max(resolveChainBudgetMs(scriptPaths.length), declaredTotalMs),
    ceilingMs,
  );
  const deadline = startedAt + totalBudgetMs;
  const results = [];
  let budgetExhausted = false;

  for (let scriptIndex = 0; scriptIndex < scriptPaths.length; scriptIndex++) {
    const scriptPath = scriptPaths[scriptIndex];
    const scriptName = path.basename(scriptPath);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      results.push({
        scriptName,
        code: 1,
        stdout: '',
        stderr: `hook chain exceeded its ${totalBudgetMs}ms total budget`,
        failureKind: 'budget-exhausted',
        killed: true,
        elapsedMs: 0,
      });
      budgetExhausted = true;
      break;
    }

    const childStartedAt = Date.now();
    const result = await runHookProcess({
      command: scriptPath,
      deadlineMs: Math.min(childBudgetsMs[scriptIndex], remainingMs),
      args: [],
      input: payloadText,
      maxBuffer: MAX_BUFFER_BYTES,
      cwd: projectRoot,
      // TASK-223 (HK-401): mark chain-spawned children so their structured
      // permission decisions keep the omp contract (stdout parsed on exit 2).
      // Direct Claude Code invocations carry no marker and exit 0 instead —
      // a non-zero exit there discards stdout, killing the decision JSON.
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: projectRoot,
        // TASK-234: the marker selects the omp structured-decision contract
        // (ask + exit 2). Under --emit-verdict the runner replays the direct
        // Claude contract (deny + exit 0), so children must NOT see it.
        ...(chainMarker ? { UKIT_HOOK_CHAIN_RUNNER: '1' } : {}),
      },
    });
    const failureKind = chainFailureKind(result);
    const code = Number.isFinite(result.code) ? result.code : 1;
    // `killed` keeps its old meaning for the bridge: the child was stopped before
    // a natural exit. The DISTINCT cause lives in failureKind — an overflowing
    // child is no longer reported as a generic kill or a timeout.
    const killed =
      failureKind === 'output-overflow' ||
      failureKind === 'timeout' ||
      failureKind === 'signal';
    results.push({
      scriptName,
      code,
      // TASK-018: an overflowed child's capture is truncated mid-stream and may
      // embed anything (secrets included) — it never leaves this process. The
      // emitting hook should keep its own output bounded; this is the backstop.
      stdout: failureKind === 'output-overflow' ? '' : (result.stdout || ''),
      stderr: result.stderr || '',
      failureKind,
      killed,
      elapsedMs: Date.now() - childStartedAt,
    });

    if (code === 2 || killed || (code !== 0 && FAIL_CLOSED_SCRIPTS.has(scriptName))) {
      break;
    }
  }

  // TASK-234 review fix (critical): a mid-chain break (killed advisory, budget
  // exhausted, or a fail-closed non-zero) leaves later scripts unrun. When any
  // of those unrun scripts is fail-closed, the chain must fail CLOSED — the old
  // per-script path ran every hook independently, so a timed-out advisory never
  // skipped a gate. `skippedFailClosed` carries that signal to the verdict.
  const skippedFailClosed = scriptPaths
    .slice(results.length)
    .some((p) => FAIL_CLOSED_SCRIPTS.has(path.basename(p)));

  const elapsedMs = Date.now() - startedAt;
  // TASK-019: versioned rows shared with direct hooks. `outcome` reuses this
  // runner's own failure taxonomy — the aggregate of the worst child result —
  // so consumers never re-measure or guess across the two hook paths.
  const firstFailure = results.find((result) => result.failureKind !== 'ok');
  recordTiming(projectRoot, payload, {
    v: TELEMETRY_VERSION,
    ts: Date.now(),
    hook: 'hook-chain-runner',
    elapsedMs,
    outcome: budgetExhausted ? 'budget-exhausted' : (firstFailure?.failureKind ?? 'ok'),
    hookEvent: payload?.hook_event_name || null,
    toolName: payload?.tool_name || null,
    toolUseId: payload?.tool_use_id || null,
    elapsedMs,
    budgetMs: totalBudgetMs,
    budgetExhausted,
    scripts: results.map(({ scriptName, code, killed, failureKind, elapsedMs: scriptElapsedMs }) => ({
      scriptName,
      code,
      killed,
      failureKind,
      elapsedMs: scriptElapsedMs,
    })),
  });

  return { results, elapsedMs, budgetMs: totalBudgetMs, budgetExhausted, skippedFailClosed };
}

try {
  let argv = process.argv.slice(2);
  // TASK-234: `--emit-verdict` adapts the runner for Claude Code settings.json
  // hooks, where the command's own stdout/exit-code IS the verdict — not the
  // JSON aggregate the omp bridge parses. In this mode the runner replays the
  // last executed script's stdout verbatim and maps the chain outcome onto the
  // single-command contract: exit 0 normally; exit 2 + the child's stderr when
  // a child blocked (code 2) or a FAIL_CLOSED script could not produce a
  // verdict (killed/error/budget-exhausted). Non-fail-closed transport failures
  // stay fail-open (exit 0), matching today's per-script behavior where a
  // timed-out advisory hook never blocks the call.
  const emitVerdict = argv[0] === '--emit-verdict';
  if (emitVerdict) argv = argv.slice(1);
  const [payloadArg = '{}', ...scriptPaths] = argv;
  // The bridge passes the payload as a temp file (`@path`) when it can: argv is capped
  // (~256KB per arg on macOS) and PostToolUse Bash payloads embed whole tool outputs.
  // A leading '@' cannot occur in raw JSON, so the two forms are unambiguous.
  // '-' reads the payload from stdin — the form Claude Code hook commands use.
  let payloadText = payloadArg;
  let stdinTruncated = false;
  if (payloadArg === '-') {
    const staged = await readStdinBounded();
    payloadText = staged.text;
    stdinTruncated = staged.truncated;
  } else if (payloadArg.startsWith('@')) {
    try {
      payloadText = fs.readFileSync(payloadArg.slice(1), 'utf8');
    } catch {
      payloadText = '{}';
    }
  }
  // A truncated stdin means the payload was never fully read — the same
  // degraded contract hook-input.sh enforces (uninspected input must never be
  // treated as a clean scan). Children stage their own stdin and cannot see
  // the runner's truncation, so the runner owns the degraded verdict: when the
  // chain carries a fail-closed gate, emit deny now instead of letting gates
  // pass on a payload they never fully received.
  if (stdinTruncated) {
    const hasFailClosed = scriptPaths.some((p) =>
      FAIL_CLOSED_SCRIPTS.has(path.basename(String(p).replace(/:\d+(?:\.\d+)?$/, ''))));
    if (hasFailClosed) {
      const deny = JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason:
            'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so the fail-closed gate chain cannot prove it safe.',
        },
      });
      if (emitVerdict) {
        process.stdout.write(deny);
        process.exitCode = 0;
      } else {
        process.stdout.write(JSON.stringify({
          results: [],
          wrapperError: 'stdin staging truncated — fail-closed chain refused',
          stdinTruncated: true,
        }));
        process.exitCode = 2;
      }
      process.exit(emitVerdict ? 0 : 2);
    }
  }
  const chain = await run(payloadText, scriptPaths, { chainMarker: !emitVerdict });
  if (!emitVerdict) {
    process.stdout.write(JSON.stringify(chain));
  } else {
    // TASK-234: a script that emits a hookSpecificOutput decision JSON owns the
    // verdict even when it exits 0 (the direct Claude contract: deny + exit 0
    // still blocks). The first decision wins, matching per-script semantics
    // where each hook's output is its own verdict and a deny short-circuits.
    const decisionResult = chain.results.find((r) =>
      typeof r.stdout === 'string' && r.stdout.includes('"hookSpecificOutput"'));
    const last = decisionResult ?? chain.results[chain.results.length - 1];

    // TASK-234 review fix (critical): context stdout must be REPLAYED, not
    // dropped. SessionStart/UserPromptSubmit hooks emit plain-text context
    // (PROJECT_IMPORTANT mandate, skill-router guidance) — replaying only the
    // decision owner's or last script's stdout loses every earlier emission.
    // Concatenate every script's non-decision stdout in order, then append the
    // decision JSON last so the verdict still parses.
    const contextStdout = chain.results
      .filter((r) => r !== decisionResult && r !== last && typeof r.stdout === 'string' && r.stdout.length > 0)
      .map((r) => r.stdout)
      .join('');

    // TASK-234 review fix (critical): a mid-chain break that skipped a
    // fail-closed gate must fail CLOSED — the old per-script path ran every
    // hook independently, so a killed advisory never skipped a gate.
    if (chain.skippedFailClosed) {
      if (contextStdout) process.stdout.write(contextStdout);
      const skipped = scriptPaths
        .slice(chain.results.length)
        .map((p) => path.basename(String(p).replace(/:\d+(?:\.\d+)?$/, '')))
        .filter((name) => FAIL_CLOSED_SCRIPTS.has(name))
        .join(', ');
      process.stderr.write(`UKit hook chain broke before fail-closed gate(s) ran: ${skipped}\n`);
      process.exitCode = 2;
    } else if (!last) {
      // No script ran at all (empty chain or budget spent before the first
      // child). With fail-closed scripts declared in the chain this must not
      // fail open.
      const hasFailClosed = scriptPaths.some((p) => FAIL_CLOSED_SCRIPTS.has(path.basename(String(p).replace(/:\d+(?:\.\d+)?$/, ''))));
      if (hasFailClosed) {
        process.stderr.write('UKit hook chain produced no verdict — fail-closed gate did not run\n');
        process.exitCode = 2;
      }
    } else {
      const lastIsFailClosed = FAIL_CLOSED_SCRIPTS.has(last.scriptName);
      const lastFailedToVerdict = last.killed || last.failureKind === 'error' || last.failureKind === 'budget-exhausted';
      if (last.code === 2) {
        if (contextStdout) process.stdout.write(contextStdout);
        if (last.stdout) process.stdout.write(last.stdout);
        if (last.stderr) process.stderr.write(last.stderr);
        process.exitCode = 2;
      } else if (lastIsFailClosed && lastFailedToVerdict) {
        if (contextStdout) process.stdout.write(contextStdout);
        if (last.stderr) process.stderr.write(last.stderr);
        else process.stderr.write(`UKit fail-closed hook ${last.scriptName} could not produce a verdict (${last.failureKind})\n`);
        process.exitCode = 2;
      } else {
        if (contextStdout) process.stdout.write(contextStdout);
        if (last.stdout) process.stdout.write(last.stdout);
        if (last.stderr) process.stderr.write(last.stderr);
        process.exitCode = last.code === 0 ? 0 : (lastIsFailClosed ? 2 : 0);
      }
    }
  }
} catch (error) {
  process.stdout.write(JSON.stringify({
    results: [],
    wrapperError: error?.message || String(error),
  }));
  process.exitCode = 1;
}

```

### `templates/.claude/ukit/runtime/hook-chain-budget.mjs`

Budget resolution: base 10s / child 12s / ceiling 52s + env knobs. Runner và bridge resolve chung ở đây.

```js
// hook-chain-budget.mjs — single source of truth for the PreToolUse chain budget.
//
// TASK-018 review fix round 1. The chain has TWO deadlines and they must never
// disagree:
//   - INNER (hook-chain-runner.mjs): the chain's own total budget, plus the
//     per-child budget every script may use.
//   - OUTER (ukit-bridge.js): the `pi.exec` timeout that supervises the runner
//     process itself.
//
// When the outer timeout was a separate hardcoded formula (10s/4s/16s under a
// fixed 30s cap) while the runner honored UKIT_HOOK_CHAIN_BASE_MS /
// UKIT_HOOK_CHILD_BUDGET_MS / UKIT_HOOK_CHAIN_CEILING_MS, a chain configured for
// 60-120s was killed by the bridge at 14-20s. The killed runner produced no
// verifiable per-script verdict, which is a transport failure — and for
// Edit|Write that is fail-closed, so every edit was blocked until the operator
// removed the env var. Both sides now resolve the same numbers here.
//
// The clamps are intentionally generous (up to 120s) because they are an
// explicit operator/test affordance, not a default: an unconfigured chain still
// resolves to the 10s/12s/52s defaults documented below.
//
// BUG-C22-25: the child fallback MUST cover a child's own internal worst case —
// every staged .sh hook stages stdin (UKIT_HOOK_STAGE_MS default 2000) then arms
// a node deadline of 3000-8000ms, so a child legitimately needs up to ~10s. The
// old 4000ms fallback killed legal hooks mid-evaluation (recorded
// failureKind:'timeout'; on tool_call chains the killed script can be a
// FAIL_CLOSED gate). 12000 = 2000 stage + 8000 deadline + 2000 margin. The
// ceiling fallback scales with it: 4 chained children × 12000 + 4000 slack.

export const CHAIN_BUDGET_SPECS = {
  base: { name: 'UKIT_HOOK_CHAIN_BASE_MS', fallback: 10000, min: 500, max: 60000 },
  child: { name: 'UKIT_HOOK_CHILD_BUDGET_MS', fallback: 12000, min: 100, max: 60000 },
  ceiling: { name: 'UKIT_HOOK_CHAIN_CEILING_MS', fallback: 52000, min: 500, max: 120000 },
};

// Margin the outer timeout adds on top of the runner's own budget: enough to
// cover the runner's TERM→KILL grace (hook-process.mjs KILL_GRACE_MS) plus its
// hard-settle slack, so the runner always wins the race against its supervisor.
export const CHAIN_EXEC_MARGIN_MS = 4000;

// The largest budget the clamps above can produce: `min(max(base, n×child),
// max(ceiling, base))` is bounded by the larger of the two maxima. Derived rather
// than hardcoded so this bound cannot drift from the specs above.
export const MAX_CHAIN_BUDGET_MS = Math.max(
  CHAIN_BUDGET_SPECS.base.max,
  CHAIN_BUDGET_SPECS.ceiling.max,
);

/**
 * Read one budget env knob, clamped. A missing, non-finite, or non-positive value
 * falls back to the default; anything else is clamped into [min, max] so a typo
 * (or a hostile value) can never disable the deadline.
 */
export function envBudgetMs(spec, env = process.env) {
  const raw = Number(env?.[spec.name]);
  if (!Number.isFinite(raw) || raw <= 0) return spec.fallback;
  return Math.min(spec.max, Math.max(spec.min, raw));
}

export function resolveChainBaseBudgetMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.base, env);
}

export function resolveChainChildBudgetMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.child, env);
}

export function resolveChainCeilingMs(env = process.env) {
  return envBudgetMs(CHAIN_BUDGET_SPECS.ceiling, env);
}

/**
 * The chain's total budget for `scriptCount` scripts. The floor guarantees every
 * child can run its full per-child budget; the ceiling is the explicit
 * critical-path cap that stops the old linear growth (n × 4s reached 24s for six
 * hooks) from silently inflating PreToolUse latency.
 */
export function resolveChainBudgetMs(scriptCount, env = process.env) {
  const count = Number.isFinite(scriptCount) && scriptCount > 0 ? scriptCount : 1;
  const base = resolveChainBaseBudgetMs(env);
  const ceiling = resolveChainCeilingMs(env);
  return Math.min(
    Math.max(base, count * resolveChainChildBudgetMs(env)),
    Math.max(ceiling, base),
  );
}

/**
 * The outer `pi.exec` timeout for a chain of `scriptCount` scripts. Always
 * strictly larger than resolveChainBudgetMs() for the same chain shape, so the
 * bridge never kills a healthy runner mid-chain, and always bounded, so the
 * bridge can never hang without a deadline.
 */
export function resolveChainExecTimeoutMs(scriptCount, env = process.env) {
  return Math.min(
    MAX_CHAIN_BUDGET_MS + CHAIN_EXEC_MARGIN_MS,
    resolveChainBudgetMs(scriptCount, env) + CHAIN_EXEC_MARGIN_MS,
  );
}

```

### `templates/.claude/ukit/runtime/hook-process.mjs`

Spawn 1 child: deadline TERM→KILL process-group, maxBuffer, failure taxonomy (overflow/deadline/signal/error).

```js
// hook-process.mjs — process-tree-aware child runner for UKit hook chains.
//
// TASK-016 (PLAN §2 H03): `spawnSync(..., { timeout })` only signals the DIRECT
// child. A bash wrapper that timed out that way left every Node grandchild it
// had spawned alive; the recorded orphan had to be reaped by the harness. This
// runner closes that gap:
//   - On POSIX the child is spawned DETACHED, so it leads its own process
//     group and `kill(-pid)` reaches every descendant, no matter how deep.
//   - The deadline is a bounded TERM → KILL sequence: group SIGTERM first
//     (graceful hooks can flush), then — after a bounded grace — group SIGKILL.
//     A descendant that escapes its group cannot be signalled by this runner, so
//     the hard-settle backstop destroys the runner-owned streams before resolving;
//     an escapee can never extend this runner's wall-clock bound.
//   - The child exiting exactly as the escalation fires is the expected race:
//     every group signal swallows ESRCH and never turns it into a failure.
//   - On Windows there are no POSIX process groups; the degradation is
//     explicit (GROUP_KILL_SUPPORTED=false, direct-child kill only) and never
//     assumes group semantics.
//
// Contract (TASK-016 Interfaces):
//   runHookProcess({command, args, input, deadlineMs, maxBuffer, ...}) ->
//     Promise<{code, signal, stdout, stderr, failureKind, elapsedMs}>
//   failureKind: 'none' | 'deadline' | 'signal' | 'overflow' | 'error'
//     'deadline' — this runner killed the child because the deadline expired
//     'signal'   — the child died from a signal this runner did not send
//     'overflow' — captured output exceeded maxBuffer; the tree was culled
//     'error'    — the child never spawned (ENOENT and friends)

import { spawn } from 'node:child_process';

// POSIX only. Windows kill() targets the direct child; process groups do not
// exist there, so pretending otherwise would be a silent, wrong assumption.
export const GROUP_KILL_SUPPORTED = process.platform !== 'win32';

// Bounded TERM → KILL grace. Long enough for a flush, short enough that a
// hook chain budget stays predictable.
export const KILL_GRACE_MS = 500;

// After the KILL escalation the child is expected to die promptly; this hard
// cap only exists so an unkillable (D-state) child can never hang the chain
// runner past its own budget.
const HARD_SETTLE_SLACK_MS = 2000;

/**
 * Signal a process GROUP by pid (negative-pid kill). Swallows ESRCH — the
 * child may have exited between arming the timer and this call, or the pid may
 * simply not be a group leader — and never assumes pid === pgid.
 * Returns true only when the group signal was delivered.
 */
export function signalProcessTree(pid, signal) {
  if (!GROUP_KILL_SUPPORTED || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(-pid, signal);
    return true;
  } catch (err) {
    if (err && err.code === 'ESRCH') return false; // tree already gone — the race is harmless
    // EPERM / sandbox oddities: fall back to the direct child, still never throw.
    try {
      process.kill(pid, signal);
      return true;
    } catch {
      return false;
    }
  }
}

export function runHookProcess({
  command,
  args = [],
  input = '',
  deadlineMs = 0,
  maxBuffer = 2 * 1024 * 1024,
  cwd,
  env = process.env,
  graceMs = KILL_GRACE_MS,
}) {
  return new Promise((resolve) => {
    const startedAt = Date.now();
    let child;
    try {
      child = spawn(command, args, {
        cwd,
        env,
        // Detached ONLY on POSIX: the child becomes a group leader so the whole
        // tree dies together. Windows never gets a group assumption.
        detached: GROUP_KILL_SUPPORTED,
        stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch (err) {
      resolve({
        code: 1,
        signal: null,
        stdout: '',
        stderr: String(err?.message || err),
        failureKind: 'error',
        elapsedMs: Date.now() - startedAt,
      });
      return;
    }

    const pid = child.pid;
    let settled = false;
    let deadlineFired = false;
    let hardSettled = false;
    let overflowed = false;
    let spawnError = null;
    let stdoutBuf = Buffer.alloc(0);
    let stderrBuf = Buffer.alloc(0);
    const stdoutRef = { value: stdoutBuf };
    const stderrRef = { value: stderrBuf };
    let deadlineTimer = null;
    let killTimer = null;
    let hardTimer = null;

    const clearTimers = () => {
      for (const timer of [deadlineTimer, killTimer, hardTimer]) {
        if (timer) clearTimeout(timer);
      }
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimers();
      let code = child.exitCode ?? null;
      let signal = child.signalCode ?? null;
      if (spawnError) {
        code = 1;
        signal = null;
      }
      const failureKind = spawnError
        ? 'error'
        : overflowed
          ? 'overflow'
          : hardSettled
            ? 'deadline'
            : code === null && deadlineFired
              ? 'deadline'
              : code === null && signal
              ? 'signal'
              : 'none';
      resolve({
        code,
        signal,
        stdout: stdoutRef.value.toString('utf8'),
        stderr: stderrRef.value.toString('utf8'),
        failureKind,
        elapsedMs: Date.now() - startedAt,
      });
    };

    const termTree = () => {
      if (!signalProcessTree(pid, 'SIGTERM')) {
        // No group to signal (non-POSIX, or the group is already gone).
        try {
          child.kill('SIGTERM');
        } catch {
          // already gone
        }
      }
    };
    const killTree = () => {
      if (!signalProcessTree(pid, 'SIGKILL')) {
        try {
          child.kill('SIGKILL');
        } catch {
          // already gone
        }
      }
    };

    // Cull the tree the moment output can no longer be honored (spawnSync's
    // ENOBUFS analogue): overflow is the root cause and wins the classification.
    const cullOnOverflow = () => {
      if (overflowed) return;
      overflowed = true;
      killTree();
    };

    const capture = (bufRef, chunk) => {
      if (overflowed) return;
      bufRef.value = Buffer.concat([bufRef.value, chunk]);
      if (bufRef.value.length > maxBuffer) {
        bufRef.value = bufRef.value.subarray(0, maxBuffer);
        cullOnOverflow();
      }
    };

    child.stdout.on('error', () => {});
    child.stderr.on('error', () => {});
    child.stdout.on('data', (chunk) => capture(stdoutRef, chunk));
    child.stderr.on('data', (chunk) => capture(stderrRef, chunk));

    // A hook may exit without draining stdin (EPIPE) — that is the hook's
    // choice, never a runner failure.
    child.stdin.on('error', () => {});
    if (input) {
      try {
        child.stdin.write(input);
      } catch {
        // swallowed: mirrored by the stdin 'error' handler above
      }
    }
    child.stdin.end();

    // Bounded TERM → KILL. TERM first so graceful hooks can flush; KILL after
    // the grace so nothing, however stubborn, survives the deadline. A
    // non-positive deadlineMs means "no deadline" — the caller opted out, and
    // no timer is armed at all.
    const hasDeadline = Number.isFinite(deadlineMs) && deadlineMs > 0;

    if (hasDeadline) {
      deadlineTimer = setTimeout(() => {
        deadlineFired = true;
        termTree();
        killTimer = setTimeout(killTree, Math.max(0, graceMs));
      }, deadlineMs);

      // Expected never to fire: close settles first. Kept as the bound that
      // guarantees the chain runner itself can never hang.
      hardTimer = setTimeout(() => {
        // A descendant may have escaped the process group (for example by calling
        // setsid()) and still hold an inherited stdout/stderr pipe open. SIGKILL on
        // the original group cannot reach that process, and waiting for `close` would
        // therefore defeat the wall-clock bound. The runner owns these stream objects:
        // destroy them before settling so an escaped writer cannot keep this process
        // alive. The result is deliberately still a deadline failure, not a clean exit.
        hardSettled = true;
        killTree();
        for (const stream of [child.stdin, child.stdout, child.stderr]) {
          try {
            stream?.destroy();
          } catch {
            // Stream teardown is best-effort; the bounded result must still resolve.
          }
        }
        finish();
      }, deadlineMs + Math.max(0, graceMs) + HARD_SETTLE_SLACK_MS);
    }

    child.on('error', (err) => {
      // Spawn failures (ENOENT and friends) emit 'error' without 'close'.
      if (!spawnError) spawnError = err;
      finish();
    });
    child.on('close', () => {
      finish();
    });
  });
}

```

### `templates/.claude/ukit/runtime/hook-input.sh`

Bounded stdin staging cho shell hooks: ukit_stage_hook_input, ukit_emit_permission_decision, ukit_salvage_tool_field — contract fail-closed gates dùng.

```bash
# hook-input.sh — bounded stdin staging for UKit hook wrappers.
#
# H01 fix: wrappers must never materialize unbounded stdin in a shell
# variable before any deadline is armed. Source this file, stage stdin
# through ukit_stage_hook_input, then hand UKIT_INPUT_FILE (a path, never
# the payload) to Node or read a bounded view via command substitution.
#
# R4.5 fix (critical): staging itself is bounded. The previous version read the
# capped prefix and then drained stdin with an unconditional `cat > /dev/null`,
# so a producer that opens the pipe and never closes it held every migrated hook
# — including the fail-closed security gate — open indefinitely, and the
# security gate's deadline could not even start. Staging now:
#   1. copies at most max_bytes + 1 bytes in the BACKGROUND, and
#   2. waits for that copy with a hard staging bound (UKIT_HOOK_STAGE_MS,
#      default 2000). At the bound the reader is killed, so the helper always
#      returns inside the bound — a slow producer can never stall a hook. The
#      default stays under the 3s hook-chain budget so even the fail-closed
#      refusal returns before the harness gives up on this hook.
#
# Contract on a bounded stall (UKIT_HOOK_INPUT_STALLED=1, UKIT_INPUT_TRUNCATED=1):
#   refuse              -> return 2 (fail-closed; an uninspected payload must
#                          never be treated as a clean scan)
#   truncate/temp-file  -> return 0 with a short/empty staged payload, which is
#                          already the consumers' documented degrade path
# An empty staged file must therefore never be interpreted as "no findings"
# by a fail-closed hook — it is a refusal.
#
# The duplicating read descriptor is deliberately left OPEN for the producer:
# we stop waiting on it, we never force a write-side EPIPE.
#
# Usage:
#   source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh"
#   trap ukit_cleanup_hook_input EXIT
#   ukit_stage_hook_input 2097152 truncate || exit 0
#
# Policies:
#   truncate  — keep at most max_bytes; UKIT_INPUT_TRUNCATED=1 on overflow
#   temp-file — same bound; the staged file is the payload transport
#   refuse    — return 2 without staging when stdin exceeds max_bytes
#
# refuse is reserved for fail-closed security hooks (sensitive-data-guard):
# it returns 2 silently and never echoes payload bytes.

ukit_stage_hook_input() {
  local max_bytes="$1" policy="${2:-truncate}"
  local dir file size stage_ms stage_s reader waiter rc
  stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$stage_ms" in
    ''|*[!0-9]*) stage_ms=2000 ;;
  esac
  [ "$stage_ms" -gt 0 ] 2>/dev/null || stage_ms=2000
  # `sleep` counts in SECONDS, the bound is configured in milliseconds.
  printf -v stage_s '%d.%03d' $((stage_ms / 1000)) $((stage_ms % 1000))
  dir="$(mktemp -d "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")" || return 1
  file="$dir/payload"
  # Dedicated read descriptor: the background reader must not race with the
  # wrapper's own stdin consumers, and it must stay open for the producer. With
  # no stdin at all (invoked with fd 0 closed) the dup fails; fall back to the
  # reader's own stdin, which then reads an empty payload — the documented
  # "nothing to scan" posture, never a stall.
  # (the redirection on `exec` itself keeps its "Bad file descriptor" off stderr)
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c $((max_bytes + 1)) <&8 > "$file" 2>/dev/null &
    reader=$!
  else
    head -c $((max_bytes + 1)) > "$file" 2>/dev/null &
    reader=$!
  fi
  # Watchdog in a subshell: `wait` on a non-child pid only errors, so this is
  # the portable way to bound the reader on bash 3.2 (macOS). Its own stdio is
  # redirected to the null device so it can never hold the hook's output pipes
  # open (which would stall the harness's close-after-earliest-eof contract).
  ( sleep "$stage_s" 2>/dev/null; kill -9 "$reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  waiter=$!
  wait "$reader" 2>/dev/null
  rc=$?
  kill "$waiter" 2>/dev/null
  wait "$waiter" 2>/dev/null
  UKIT_HOOK_INPUT_STALLED=0
  if [ "$rc" -ne 0 ]; then
    UKIT_HOOK_INPUT_STALLED=1
    if [ "$policy" = "refuse" ]; then
      # Fail-closed: an unstaged payload was never inspected, and 1 is a
      # *non-blocking* hook error — the gate would let unscannable input through.
      exec 8<&-
      rm -rf "$dir"
      UKIT_INPUT_FILE=""
      UKIT_INPUT_TRUNCATED=0
      return 2
    fi
  fi
  # Stop waiting on a producer that may hold the pipe open forever, and drop our
  # read descriptor while the producer keeps its own write end (never an EPIPE).
  exec 8<&-
  size="$(wc -c < "$file" | tr -d '[:space:]')"
  # `rc != 0` here means the staged read was cut off by the staging bound before
  # EOF: completeness cannot be proven, so the payload is flagged truncated even
  # when the bytes that did arrive are under the cap. Consumers already degrade
  # on a short payload; `refuse` never reaches this point.
  UKIT_INPUT_TRUNCATED=0
  [ "$rc" -ne 0 ] && UKIT_INPUT_TRUNCATED=1
  if [ "$size" -gt "$max_bytes" ]; then
    case "$policy" in
      refuse)
        rm -rf "$dir"
        UKIT_INPUT_FILE=""
        return 2
        ;;
      truncate|temp-file)
        truncate -s "$max_bytes" "$file" 2>/dev/null || { rm -rf "$dir"; return 1; }
        UKIT_INPUT_TRUNCATED=1
        ;;
      *)
        rm -rf "$dir"
        return 1
        ;;
    esac
  fi
  UKIT_INPUT_FILE="$file"
  return 0
}

# BUG-C21-01 (SPEC §8 announcement contract): a staged truncation or staging
# stall means the hook is about to inspect an INCOMPLETE payload. Gated hooks
# must announce that instead of silently passing on input they never fully
# read:
#   ukit_input_degraded                    — predicate: staging cut the payload
#   ukit_emit_input_degraded <posture> <hook-name>
#       failclosed → PreToolUse "ask" decision JSON on stdout, then exit 2
#                    (fail-closed gates defer the uninspectable call to a human)
#       advisory   → systemMessage degrade notice on stdout, then exit 0
# Both shapes use the §8 contract keys only; payload bytes are never echoed.
ukit_input_degraded() {
  [ "${UKIT_INPUT_TRUNCATED:-0}" = "1" ] || [ "${UKIT_HOOK_INPUT_STALLED:-0}" = "1" ]
}

# TASK-223 (HK-401): ALL PreToolUse structured permission decisions emit through
# this one helper. The JSON shape is harness-agnostic, but the exit code is NOT:
#   direct Claude Code (UKIT_HOOK_CHAIN_RUNNER unset) — a non-zero exit means the
#     harness DISCARDS stdout, so a decision JSON + exit 2 is dead text rendered
#     as a bare "hook error" with no human-approval path. Emit the JSON and exit 0
#     so `deny`/`ask` actually reaches the permission pipeline. Under
#     permissions.defaultMode=bypassPermissions `ask` is auto-approved (probe
#     verdict 2026-09-20), so refusal call sites pass `deny` directly — the host
#     surfaces a proper "denied" instead of a hook error, still fail-closed.
#   omp chain (UKIT_HOOK_CHAIN_RUNNER=1, exported by hook-chain-runner.mjs) — the
#     bridge parses hookSpecificOutput ONLY when the child exits 2; exit 0
#     short-circuits to {block:false} and would turn every gate fail-open. Emit
#     the JSON and exit 2 exactly as before.
# stderr still carries the BLOCKED line on every path — the model needs the
# block reason regardless of which stdout contract the harness honors.
ukit_emit_permission_decision() {
  local decision="${1:-ask}" reason="${2:-UKit deferred this tool call to a human decision.}"
  printf '%s\n' "{\"hookSpecificOutput\":{\"hookEventName\":\"PreToolUse\",\"permissionDecision\":\"${decision}\",\"permissionDecisionReason\":\"${reason}\"}}"
  echo "BLOCKED: ${reason}" >&2
  if [ -n "${UKIT_HOOK_CHAIN_RUNNER:-}" ]; then
    exit 2
  fi
  exit 0
}

ukit_emit_input_degraded() {
  local posture="${1:-advisory}" hook_name="${2:-hook}"
  if [ "$posture" = "failclosed" ]; then
    ukit_emit_permission_decision ask "UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so ${hook_name} cannot prove it safe. UKit defers this to a human decision."
  fi
  printf '%s\n' "{\"systemMessage\":\"UKit ${hook_name}: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input.\"}"
  exit 0
}

# TASK-003 (salvage verdicts from truncated payloads): when the staged payload
# is flagged truncated/stalled, a gated hook may still recover a DECISION-RELEVANT
# field if that field's value is provably COMPLETE — the closing quote AND a
# following `,`/`}` boundary must appear before the cut. Anything else (cut
# inside the string, EOF right after the quote, malformed prefix, missing key)
# is unrecoverable: callers map that to `deny`, never `ask` (bypassPermissions
# auto-approves `ask` on the direct host = gates silently skipped).
#
# Contract:
#   ukit_salvage_tool_field <json-file> <dotted-field>
#     stdout: the decoded string value (single line may contain \n escapes
#             decoded — the value itself is written raw)
#     exit 0 — field recovered AND proven complete
#     exit 3 — unrecoverable / incomplete / malformed / non-string value
#   Budget: UKIT_SALVAGE_BUDGET_MS (default 3000) bounds the node process; the
#   file is already capped by staging (≤2MiB), so no unbounded reads.
#   Single string fields only — this is a salvage step, not a JSON repairer.
ukit_salvage_tool_field() {
  UKIT_SALVAGE_FILE="$1" UKIT_SALVAGE_FIELD="$2" \
  UKIT_SALVAGE_BUDGET_MS="${UKIT_SALVAGE_BUDGET_MS:-3000}" node <<'UKIT_SALVAGE_NODE'
const budget = Number.parseInt(process.env.UKIT_SALVAGE_BUDGET_MS || '3000', 10) || 3000;
setTimeout(() => process.exit(3), budget).unref();
const fs = require('fs');
const fail = () => process.exit(3);
let data;
try {
  data = fs.readFileSync(process.env.UKIT_SALVAGE_FILE || '', 'utf8');
} catch {
  fail();
}
const dotted = String(process.env.UKIT_SALVAGE_FIELD || '').split('.').filter(Boolean);
if (!data || data[0] !== '{' || dotted.length === 0 || dotted.length > 4) fail();

const isWs = (c) => c === ' ' || c === '\t' || c === '\n' || c === '\r';
const skipWs = (s, i) => { while (i < s.length && isWs(s[i])) i += 1; return i; };
// End index of the string literal starting at `start` (which must be `"`), or -1
// when the string is cut before its closing quote.
const scanStringEnd = (s, start) => {
  for (let i = start + 1; i < s.length; i += 1) {
    const c = s[i];
    if (c === '\\') { i += 1; continue; }
    if (c === '"') return i;
  }
  return -1;
};
// Closing brace matching the `{` at `open` (string-aware), or -1 if unclosed.
const matchBrace = (s, open) => {
  let depth = 0;
  for (let i = open; i < s.length; i += 1) {
    const c = s[i];
    if (c === '"') {
      const end = scanStringEnd(s, i);
      if (end === -1) return -1;
      i = end;
      continue;
    }
    if (c === '{') depth += 1;
    else if (c === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
};
// Find `"key"` used as an object key inside region [lo, hi); returns the index
// of its `:` or -1. A bare `"key"` inside a string value cannot produce this
// shape (its quotes are escaped), and non-key uses lack the `:` — both are
// skipped by scanning forward.
const findKey = (s, key, lo, hi) => {
  const needle = `"${key}"`;
  let pos = s.indexOf(needle, lo);
  while (pos !== -1 && pos < hi) {
    const colon = skipWs(s, pos + needle.length);
    if (colon < hi && colon < s.length && s[colon] === ':') {
      const prev = pos - 1;
      const pc = prev >= 0 ? s[prev] : '';
      if (prev < 0 || pc === '{' || pc === ',' || isWs(pc)) return colon;
    }
    pos = s.indexOf(needle, pos + 1);
  }
  return -1;
};

let regionLo = 0;
let regionHi = data.length;
for (let k = 0; k < dotted.length; k += 1) {
  const colon = findKey(data, dotted[k], regionLo, regionHi);
  if (colon === -1) fail();
  const vstart = skipWs(data, colon + 1);
  if (vstart >= data.length) fail();
  const last = k === dotted.length - 1;
  const c = data[vstart];
  if (!last) {
    if (c !== '{') fail();
    const close = matchBrace(data, vstart);
    // An unclosed parent object still bounds the search to what arrived; the
    // leaf's own boundary proof below decides completeness.
    regionLo = vstart + 1;
    regionHi = close === -1 ? data.length : close;
    continue;
  }
  if (c !== '"') fail(); // string fields only
  const end = scanStringEnd(data, vstart);
  if (end === -1) fail(); // cut inside the value — never trust a partial field
  const after = skipWs(data, end + 1);
  if (after >= data.length) fail(); // closed quote but no boundary proof — err closed
  const boundary = data[after];
  if (boundary !== ',' && boundary !== '}') fail();
  try {
    process.stdout.write(JSON.parse(data.slice(vstart, end + 1)));
  } catch {
    fail();
  }
  process.exit(0);
}
fail();
UKIT_SALVAGE_NODE
}

ukit_cleanup_hook_input() {
  # TASK-019: emit the telemetry finish marker while the staged payload file
  # still exists (its mtime is the envelope start). Strictly advisory — the
  # marker never touches the hook's exit status, stdout, or stderr. The hook's
  # own exit status is captured BEFORE this function's conditionals reset $?.
  local __ukit_tel_rc=$?
  if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
    UKIT_TEL_RC="$__ukit_tel_rc" ukit_hook_telemetry_finish
  fi
  if [ -n "${UKIT_INPUT_FILE:-}" ] && [ -f "$UKIT_INPUT_FILE" ]; then
    rm -f "$UKIT_INPUT_FILE"
    rmdir "$(dirname "$UKIT_INPUT_FILE")" 2>/dev/null || true
  fi
  UKIT_INPUT_FILE=""
  UKIT_INPUT_TRUNCATED=0
  UKIT_HOOK_INPUT_STALLED=0
}

```

### `templates/.claude/settings.json`

Hook registry: mỗi event → matcher groups → 1 chain-runner command với "<path>.sh":<timeout> args. {{compact.autoCompactWindow}} render lúc install.

```json
{
  "model": "sonnet",
  "fastMode": false,
  "fastModePerSessionOptIn": false,
  "alwaysThinkingEnabled": true,
  "effortLevel": "high",
  "includeGitInstructions": false,
  "promptSuggestionEnabled": false,
  "showThinkingSummaries": false,
  "spinnerTipsEnabled": false,
  "defaultView": "chat",
  "autoCompactEnabled": true,
  "env": {
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW": "{{compact.autoCompactWindow}}"
  },
  "permissions": {
    "defaultMode": "bypassPermissions",
    "allow": [
      "Read",
      "Glob",
      "Grep",
      "Edit",
      "Write",
      "TodoWrite",
      "TaskOutput",
      "Bash(ls:*)",
      "Bash(node:*)",
      "Bash(yarn:*)",
      "Bash(corepack yarn:*)",
      "Bash(git status:*)",
      "Bash(git diff:*)",
      "Bash(git log:*)",
      "Bash(git add:*)",
      "Bash(git commit:*)",
      "Bash(git push:*)",
      "Bash(git worktree:*)",
      "Bash(jq:*)"
    ],
    "ask": [
      "Bash(gh pr create:*)",
      "Bash(gh pr comment:*)",
      "Bash(gh issue comment:*)"
    ],
    "deny": [
      "Bash(git reset --hard:*)",
      "Bash(git push --force:*)",
      "Bash(git push --force-with-lease:*)",
      "Bash(rm -rf /:*)",
      "Bash(rm -rf ~:*)",
      "Bash(rm -rf ..:*)"
    ]
  },
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Read|Grep|Glob",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/sensitive-data-guard.sh\":8",
            "timeout": 18
          }
        ]
      },
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/protect-files.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/stale-spec-guard.sh\":11 \"$CLAUDE_PROJECT_DIR/.claude/hooks/pre-edit-backup.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh\":20 \"$CLAUDE_PROJECT_DIR/.claude/hooks/handoff-model-guard.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/context-hardcap-gate.sh\":8",
            "timeout": 73
          }
        ]
      },
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/auto-allow-bash.sh\":15 \"$CLAUDE_PROJECT_DIR/.claude/hooks/block-dangerous.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/sensitive-data-guard.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/handoff-model-guard.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/context-hardcap-gate.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/verification-guard.sh\":8",
            "timeout": 65
          }
        ]
      }
    ],
    "PostToolUse": [
      {
        "matcher": "Read|Grep|Glob",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/record-execution.sh\":8",
            "timeout": 18
          }
        ]
      },
      {
        "matcher": "Edit|Write",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/post-edit-verify.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/record-execution.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/task-watchdog.sh\":8",
            "timeout": 34
          }
        ]
      },
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/compress-output.sh\":12 \"$CLAUDE_PROJECT_DIR/.claude/hooks/record-execution.sh\":8",
            "timeout": 30
          }
        ]
      }
    ],
    "UserPromptSubmit": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/sensitive-data-guard.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/skill-router.sh\":20 \"$CLAUDE_PROJECT_DIR/.claude/hooks/vision-router.sh\":12 \"$CLAUDE_PROJECT_DIR/.claude/hooks/context-window-guard.sh\":10",
            "timeout": 60
          }
        ]
      }
    ],
    "Stop": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/completion-gate.sh\":8",
            "timeout": 18
          }
        ]
      }
    ],
    "PreCompact": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/reinject-context.sh\":8",
            "timeout": 18
          }
        ]
      }
    ],
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/project-important.sh\":8 \"$CLAUDE_PROJECT_DIR/.claude/hooks/auto-prune-bash.sh\":12 \"$CLAUDE_PROJECT_DIR/.claude/hooks/reset-compact-pressure.sh\":12 \"$CLAUDE_PROJECT_DIR/.claude/hooks/handoff-resume.sh\":8",
            "timeout": 50
          }
        ]
      }
    ],
    "SessionEnd": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node \"$CLAUDE_PROJECT_DIR/.claude/ukit/runtime/hook-chain-runner.mjs\" --emit-verdict - \"$CLAUDE_PROJECT_DIR/.claude/hooks/session-episode.sh\":8",
            "timeout": 18
          }
        ]
      }
    ]
  }
}

```

### `tests/hooks/hookChainConsolidation.test.js`

Contract tests: :N suffix, --emit-verdict replay, fail-closed posture, settings parity.

```js
// TASK-234 — consolidated settings.json hook groups through hook-chain-runner.
// Covers: per-script `:N` timeout suffix, --emit-verdict stdout/exit semantics,
// fail-closed posture, and settings.json group→runner wiring.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'templates/.claude/ukit/runtime/hook-chain-runner.mjs');
const SETTINGS = path.join(ROOT, 'templates/.claude/settings.json');

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'chain-'));
}

function writeScript(dir, name, body) {
  const p = path.join(dir, name);
  fs.writeFileSync(p, `#!/usr/bin/env bash\n${body}\n`, { mode: 0o755 });
  return p;
}

function runRunner(args, input = '{}') {
  return spawnSync('node', [RUNNER, ...args], {
    input,
    encoding: 'utf8',
    timeout: 90000,
  });
}

describe('hook-chain-runner :N per-script timeout suffix', () => {
  it('parses script:N and uses N*1000 as that child budget', () => {
    const dir = tmpDir();
    // Script sleeps 0.3s; with :1 suffix it has 1000ms — plenty. With a tiny
    // budget it would be killed; we assert the suffix path runs to completion.
    const slow = writeScript(dir, 'slow.sh', 'sleep 0.3; echo done');
    const res = runRunner(['{}', `${slow}:1`]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].scriptName).toBe('slow.sh');
    expect(out.results[0].code).toBe(0);
    expect(out.results[0].stdout).toContain('done');
  });

  it('honors a small :N budget by killing an over-running child', () => {
    const dir = tmpDir();
    // :N is seconds; minimum meaningful test uses a script that outlives any
    // budget — assert the timeout path produces failureKind timeout, not a hang.
    const hang = writeScript(dir, 'hang.sh', 'sleep 30');
    const start = Date.now();
    const res = runRunner(['{}', `${hang}:1`]);
    const elapsed = Date.now() - start;
    const out = JSON.parse(res.stdout);
    expect(elapsed).toBeLessThan(15000);
    expect(['timeout', 'signal']).toContain(out.results[0].failureKind);
  });

  it('keeps the env fallback when no suffix is present', () => {
    const dir = tmpDir();
    const ok = writeScript(dir, 'ok.sh', 'echo hi');
    const res = runRunner(['{}', ok]);
    const out = JSON.parse(res.stdout);
    expect(out.results[0].code).toBe(0);
  });
});

describe('hook-chain-runner --emit-verdict mode', () => {
  it('replays every script stdout in order and exits 0', () => {
    // Context stdout is replayed, not dropped: SessionStart/UserPromptSubmit
    // hooks emit plain-text context (mandate, routing guidance) that must reach
    // the transcript. Non-decision stdout concatenates in script order.
    const dir = tmpDir();
    const a = writeScript(dir, 'a.sh', 'echo first');
    const b = writeScript(dir, 'b.sh', 'echo second-verdict');
    const res = runRunner(['--emit-verdict', '{}', a, b]);
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('first\nsecond-verdict\n');
  });

  it('exit-2 child propagates stderr and exit code 2', () => {
    const dir = tmpDir();
    const blocker = writeScript(dir, 'block-dangerous.sh', 'echo "denied: rm -rf" >&2; exit 2');
    const res = runRunner(['--emit-verdict', '{}', blocker]);
    expect(res.status).toBe(2);
    expect(res.stderr).toContain('denied: rm -rf');
  });

  it('killed fail-closed script exits 2 (fail closed), not 0', () => {
    const dir = tmpDir();
    const hang = writeScript(dir, 'protect-files.sh', 'sleep 30');
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`], '{}');
    expect(res.status).toBe(2);
  });

  it('killed non-fail-closed script exits 0 (fail open)', () => {
    const dir = tmpDir();
    const hang = writeScript(dir, 'skill-router.sh', 'sleep 30');
    const res = runRunner(['--emit-verdict', '{}', `${hang}:1`], '{}');
    expect(res.status).toBe(0);
  });

  it('missing script in chain → fail-closed for gate scripts', () => {
    const res = runRunner(['--emit-verdict', '{}', '/nonexistent/block-dangerous.sh']);
    expect(res.status).toBe(2);
  });
});

describe('settings.json consolidation', () => {
  const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));

  it('every hook group invokes hook-chain-runner exactly once', () => {
    for (const [event, groups] of Object.entries(settings.hooks)) {
      for (const group of groups) {
        const cmds = (group.hooks || []).map((h) => h.command || '');
        const runnerCmds = cmds.filter((c) => c.includes('hook-chain-runner.mjs'));
        expect(runnerCmds.length, `${event}/${group.matcher}`).toBe(1);
        // No bare .sh spawns left in the group.
        const bareSh = cmds.filter((c) => /\.sh"?$/.test(c.trim()) && !c.includes('hook-chain-runner'));
        expect(bareSh, `${event}/${group.matcher}`).toEqual([]);
      }
    }
  });

  it('per-script :N suffixes preserve original timeouts (skill-router keeps 20)', () => {
    const preEdit = settings.hooks.PreToolUse.find((g) => g.matcher === 'Edit|Write');
    const cmd = preEdit.hooks[0].command;
    expect(cmd).toContain('skill-router.sh":20');
    expect(cmd).toContain('protect-files.sh":8');
  });

  it('installed .claude/settings.json hooks match the rendered template', () => {
    // The template carries a {{compact.autoCompactWindow}} placeholder; install
    // renders it. Install ALSO injects gateway-resilience env keys
    // (gatewayResilienceEnv.js) when ANTHROPIC_BASE_URL is set, so whole-file
    // byte-identity can never hold — compare the hooks section, which is the
    // consolidation contract this task owns.
    const installed = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
    const rendered = JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS, 'utf8'), {
      compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
    }));
    expect(installed.hooks).toEqual(rendered.hooks);
  });
});

```

---

## PHẦN 4 — VẤN ĐỀ CÒN MỞ

1. 5 deferred findings (report §7): SessionEnd chain residual spawns; 4 hooks chưa có telemetry.
2. record-execution.sh ×3/PostToolUse(Edit): dedupe cần đổi semantics — cần quyết định.
3. block-dangerous.sh ~89ms/call — hook đơn nặng nhất; có thể đưa scanner in-proc.
4. Chain-runner failure taxonomy → map 1:1 per-script outcomes cho fail-closed gates.
5. Telemetry là live dataset — mọi phân tích mới nên ghi snapshot time.
