# UKit — Mô tả dự án, kiến trúc, hiện trạng và lộ trình

> **Ngày phân tích:** 2026-09-27  
> **Package:** `@ngockhoale/ukit`  
> **Version:** tài liệu này mô tả chu kỳ **3.3.0 đang thực hiện**; bản phát hành công bố gần nhất là **3.2.0** (package.json = tag `v3.2.0` = npm, đã parity).  
> **Git baseline:** `6d24fefa`  
> **Nguồn số liệu:** mọi con số "đo ngày 2026-09-27" lấy từ bản findings đo trực tiếp trên repo này, đối chiếu lại với source, `CHANGELOG.md`, `docs/AI_HANDOFF/*`, manifest và template hiện hành. Còn lại là đọc source.  
> **Lưu ý:** nhánh chính đang cài đặt thay đổi 3.3.0 ("mọi mặc định bật, tự cải tiến") song song với tài liệu này. Phần 5 mô tả phạm vi chu kỳ theo findings — chưa phải tuyên bố đã publish (publish phải đi đủ chuỗi Git → GitHub Release → npm theo `PROJECT_IMPORTANT.md` §4).

---

## 1. UKit là gì

**UKit là một lớp copilot AI cục bộ, cài một lần vào repository, chuẩn bị workspace cho các coding agent được hỗ trợ, rồi tự lùi ra khỏi đường đi của người dùng.** Sau một lệnh `ukit install`, project có sẵn bộ instruction, skills, agents, hooks, code index, memory, handoff workflow và cấu hình tương thích với cả ba engine: **Claude Code, OpenAI Codex và omp (Oh My Pi)**. Người dùng chỉ cần làm việc bằng ngôn ngữ tự nhiên trong engine bất kỳ; UKit tự cung cấp đúng context, kỹ năng, guardrail và ghi dữ liệu tự cải tiến phía sau. UKit không phải web app, API hay database runtime — nó là tooling platform chạy local.

Điểm khác biệt so với mô tả cũ (2.6.7): triết lý vận hành đã đổi từ "nhiều tính năng, nhiều flag, người dùng tự bật" sang **"zero-config: mọi tính năng mặc định bật, UKit tự ghi dữ liệu và tự cải tiến từ dữ liệu đó"** (chi tiết ở phần 5).

## 2. Bức tranh toàn cảnh

### 2.1 Kiến trúc phân lớp

```text
┌────────────────────────────────────────────────────────────────────┐
│ Người dùng: 1 lệnh `ukit install`, sau đó chỉ nói ngôn ngữ tự nhiên │
│ trong Claude Code / Codex / omp                                     │
└──────────────────────────────┬─────────────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│ PACKAGE (npm)  @ngockhoale/ukit                                     │
│  bin/ukit · src/ (~60k dòng JS: installer, CLI, library)            │
│  template_project/ · template_user/ · manifests/ · scripts/         │
└──────────────────────────────┬─────────────────────────────────────┘
              ukit install     ▼
┌────────────────────────────────────────────────────────────────────┐
│ WORKSPACE ĐÃ CÀI (trong từng project)                               │
│  CLAUDE.md / AGENTS.md + .claude/ (skills 52, hooks 27, agents 6)   │
│  .codex/ (settings + link sang .claude) · .omp/ (config + bridge)   │
│  .claude/ukit/  ← runtime mirror chạy theo hook của từng engine     │
│  .ukit/storage/ ← state runtime: config, memory, telemetry, backup  │
│  .cache/index/  ← code index artifacts                              │
└──────────────────────────────┬─────────────────────────────────────┘
                               ▼
┌────────────────────────────────────────────────────────────────────┐
│ USER LAYER ~/.ukit/ (từ 3.0): playbook/memory/config cá nhân,       │
│ không bị `ukit update` ghi đè                                       │
└────────────────────────────────────────────────────────────────────┘
```

Bốn lớp trạng thái cần phân biệt:

| Lớp | Đường dẫn | Vai trò | Ai ghi |
|---|---|---|---|
| Package | `src/`, `template_project/`, `manifests/` | mã nguồn + asset shipped | maintainer, theo release |
| Runtime mirror | `.claude/ukit/` đã cài | hook của engine chạy các `.mjs`/`.sh` ở đây | copy từ template khi install |
| State runtime | `.ukit/storage/` | config hiệu lực, memory, telemetry, route/execution ledger, backup | hooks + CLI khi chạy |
| User layer | `~/.ukit/` | dữ liệu cá nhân theo người dùng | CLI, sống qua mọi update |

Không có database; persistence là JSON + atomic write + lock directory.

### 2.2 Các subsystem và mức trưởng thành

| # | Subsystem | Vị trí chính | Mục đích một dòng | Mức trưởng thành (đo 2026-09-27) |
|---|---|---|---|---|
| 1 | Installer/manifest | `src/core/`, `src/manifest/`, `manifests/platform.full.yaml` | cài/refresh/diff/doctor/uninstall 167 item theo manifest | **production-live** |
| 2 | Code index + routing | `src/index/`, `.claude/ukit/index/*` | build/query index, route task → skill/context/contract | **production-live** |
| 3 | Hooks an toàn | `template_project/.claude/hooks/` (27 file) | block-dangerous, sensitive-data-guard, protect-files, safe patch | **production-live** |
| 4 | Compact/token/output | `src/core/{compact,token,output}/` + runtime mirror | kiểm soát context, nén output, prompt cache | **production-live** |
| 5 | Handoff workflow | `docs/AI_HANDOFF/`, 6 commands, 6 agents | chạy chu kỳ đa task có review; đã tới C82 | **production-live** |
| 6 | Memory v2 | `src/core/memory/` (23 module) | record store v2, policy, freshness, backup, write guard, episode | **live-but-was-report-only** — engine cắm được nhưng ngày 2026-09-27 vẫn 0 record (xem phần 4); 3.3.0 nối trigger |
| 7 | Observability / flight recorder | `src/core/observability/` | telemetry cục bộ: segments, analytics, anomalies, support bundle | **live-but-was-report-only** — pipeline đầy đủ nhưng không thứ nào trong hook path gọi recorder; 3.3.0 nối ingest |
| 8 | Decision plane (`unic-decision`) | `src/decision/` (11 module) | quyết định có chặn (classify/select/rank/score) qua model local của owner | **live-but-gated** — client đã chạy live trên UNIC từ 3.1.2, nhưng 22 registry key đều `rolloutStage: 'off'` ở mức key |
| 9 | Agent VM runtime | `src/core/agentRuntime/` (19 module) | VM biên dịch plan (IR v1/v2), supervisor, promotion, support bundle per-run | **library-only-not-wired** — mọi flag `decisionRuntime.*` đang `off`, chạy omp-scoped trong test |
| 10 | Learning / self-improve | `src/learning/`, `ukit metrics/feedback` | tuning, pattern proposals, route-outcome join | **live-but-report-only** → 3.3.0 biến thành chu trình tự cải tiến thật (`ukit self-improve`, auto-apply có kẹp bước) |
| 11 | Experiments | `src/core/experiments/` | deliberation, dynamic workflow | **experimental** — `enabled: false`, 3.3.0 bật `true` nhưng vẫn là vùng chưa có consumer production |

> `unic-decision` là **model local do owner tạo trong UNIC Provider bằng công nghệ Lava/JEV, không phải LLM**. API tương thích OpenAI chỉ là lớp vận chuyển cho dễ tích hợp — không phải bằng chứng model là LLM bên ngoài hay tính phí như LLM generative. `laya` trong checkpoint ID là tên model trên API, không phải cách viết của Lava/JEV. Các đánh giá "rất nhanh, gần như miễn phí, hiệu quả hơn LLM generic cho workload quyết định có chặn" là nhận định của owner, không phải benchmark UKit đo (PROJECT_IMPORTANT §2.4, `docs/pstack/UNIC_DECISION_GUIDE.md`).

### 2.3 Ba engine được hỗ trợ (bắt buộc theo PROJECT_IMPORTANT §3)

| Engine | Tích hợp | Trigger vòng đời có thể dùng |
|---|---|---|
| Claude Code | native: settings, hooks, skills, agents | toàn bộ lifecycle hook, kể cả `SessionEnd` |
| omp (Oh My Pi) | native config/agents + bridge chuẩn hóa event về dạng Claude | `session_stop` qua bridge + `session-episode.sh` |
| OpenAI Codex | settings + link sang asset Claude + `helperCommand` (`route-task.mjs`) | **không có hook lifecycle** — chỉ chặn được trên đường route-task (ràng buộc quan trọng khi thiết kế trigger, xem phần 6) |

Mọi thay đổi phải chạy được trên cả ba engine; nếu một engine thiếu cơ chế, phải có adapter/fallback thay vì bỏ qua.

## 3. Chuyện gì đã xảy ra — từ 2.6.7 đến 3.2.0

Khoảng **8 ngày** (2026-09-19 → 2026-09-26), **614 commit**, các bản phát hành 2.6.8 → 3.2.0, handoff cycle chạy tới **C82**. Gộp theo làn công việc:

| Giai đoạn | Version | Nội dung chính |
|---|---|---|
| Code intel + telemetry nền | 2.6.8–2.6.11 | Code Intelligence Plane P1–P3 (retriever RRF, graph, impact, cochange, summaries); tự cải tiến giai đoạn 1–4: `ukit metrics`, `ukit feedback`, `ukit memory learn/promote/episode` |
| omp + hiệu năng + sửa stall | 2.7.x | omp unattended mode; gỡ OpenCode; permission policy compiler; hook perf (session-episode 2084 ms → ~14–40 ms); loạt sửa stall/hang C42–C45; token diet (AGENTS.md −23%) |
| Hai lớp user/project | 2.8.0 / 3.0.0 | Lớp `~/.ukit/` riêng cho dữ liệu cá nhân; đổi tên layout lớn: legacy templates → `template_project/` + `template_user/` |
| Chắc chắn hóa nền móng | 3.0.1–3.0.12 | Full source audit sửa ~86 defect (C53, mỗi fix có test RED→GREEN); Data Foundation + flight recorder (C54); memory v2 W1–W6 kèm security review và gate GO; bug sweep C80 sửa 23 lỗi đường thực thi |
| Decision plane lên UNIC | 3.1.0–3.1.9 | `ukit telemetry` CLI; họ review/workflow decision key S1–S4; endpoint riêng cho decision lane; `ukit decision` setup; khóa checkpoint duy nhất `unic-decision`; bật observability + episode autoWrite mặc định khi install |
| Agent VM phase 2 | 3.2.0 | V-01..V-06: IR v2 flag-gated, máy promotion `off→shadow→canary→default`, plan library có pin, decision node qua `unic-decision`, host adapter trung thực (`supported` chỉ khi có live E2E), support bundle per-run. **Tất cả surface mới ship `off`.** |

### Mẫu lỗi publish lặp lại

Nhiều version **đã staged nhưng chưa publish được** trên npm — npm trả E409 "previously staged version" — buộc re-publish y hệt nội dung với version bump: `2.7.12→13`, `3.0.2→3.0.3`, `3.0.7→8`, `3.0.9→10`, `3.0.11→12` (CHANGELOG ghi 5 lần; findings ghi nhận 4 lần chính). Đây là điểm yếu quy trình cần xử lý (phần 6, P0-3).

## 4. Hiện trạng thật (đo ngày 2026-09-27, trước khi 3.3.0 vào)

Kể từ 3.1.7, config mặc định đã "bật ghi dữ liệu" — nhưng đo trên chính repo này, dữ liệu hầu như không chảy:

| Chỉ số | Giá trị đo được | Kỳ vọng nếu mọi thứ hoạt động |
|---|---|---|
| `ukit telemetry status` | stage `default` (config) nhưng **1 record** sau nhiều ngày dùng | hàng nghìn record/segment tăng dần |
| Memory v2 `records.json` | **0 record**; `ukit memory doctor` → `state=empty` | mỗi session có ít nhất 1 episode |
| `ukit metrics` | 200 execution ledger, **route-outcome join coverage 22,2%**, skill accuracy: none, learning suggestions: n/a | join >80%, failure patterns + skill accuracy có số |
| `.ukit/storage/` | **171 MB**, trong đó backup Safe Patch **141 MB** (retention 30 ngày, ~5–23 MB/ngày) | có cap theo dung lượng, không phóng theo ngày |

### Nguyên nhân gốc (đã xác minh trong source)

1. **Flight recorder không được nuôi:** không có gì trong đường hook sống gọi `getRecorder`/`ingestStoredTelemetry`/`maybeRefreshSupport`; `startLifecycle` có 0 caller. Ingest chỉ chạy khi người dùng tự gõ `ukit telemetry collect`.
2. **Episode không ghi được trên omp:** `session-episode.sh` chạy đúng (27–520 ms, exit 0) nhưng `session_id` của event `session_stop` trên omp **khác** với session key mà execution ledger dùng → `ukit memory episode --session X` không tìm thấy ledger → "nothing to record". Trước 3.1.7 autoWrite còn tắt sẵn. Codex thì không có hook lifecycle nào để móc.
3. **Learning 100% report-only:** tuning/pattern proposals/learning candidates/delta overlays chỉ gợi ý, không tự áp; `learningCandidates`/`deltaOverlays` không có caller production; `applyMode` chỉ `manual|off`.
4. **Flag bật nhưng không có consumer:** nhiều stage ship `off`/`shadow`; `decisionRuntime.*`, `memoryV2.decision`, `experiments.*` không có đường dùng production. `skill-router.sh` của Claude không đọc các stage `routing.*/decisionPlane` — chỉ `route-task.mjs` (đường Codex) đọc.
5. **Code default lệch template:** `observability.stage` thiếu trong code default (→ `off`), `routing.rigor/fastPath/escalation` `off` trong code dù template là `shadow`, help text template vẫn ghi autoWrite mặc định false.

**Kết luận trung thực:** giai đoạn 2.6.8–3.2.0 xây rất nhiều cỗ máy đúng, nhưng cỗ máy chưa được nối vào đường chạy sống — nên owner nhìn vô thấy "đã bật hết mà không có dữ liệu".

## 5. Thay đổi 3.3.0 — mọi thứ mặc định bật, tự cải tiến

Quyết định owner: *"mọi setting mặc định, đơn giản nhất có thể, cài và dùng; UKit phải tự bật mọi tính năng và tự thu dữ liệu để tự cải tiến."* Chu kỳ 3.3.0 đang cài đặt đúng điều đó.

### 5.1 Điều gì giờ xảy ra tự động

- **Mọi feature stage mặc định ON** trong cả config shipped lẫn code default (hết tình trạng lệch code/template).
- **Vòng tự cải tiến `ukit self-improve`** (mới, `src/learning/selfImprove.js`), chạy tự động sau mỗi session:
  1. Backfill episode cho mọi exec-ledger chưa có episode — **engine-agnostic, hết lỗi lệch session id trên omp** (khắc phục nguyên nhân gốc #2).
  2. Refresh diagnostics: failure patterns, feedback events, skill accuracy.
  3. Ingest telemetry + flush + refresh support view (khắc phục nguyên nhân gốc #1).
  4. Tính tuning và **tự áp** (mới: `learning.tuning.applyMode: 'auto'` là default).
  5. Ghi pattern proposals dưới dạng candidate **pending**.
  6. Rate-limit stamp 10 phút để không chạy dồn.
- **Trigger tự động trên cả 3 engine** qua `.claude/ukit/runtime/self-improve-trigger.mjs` (chạy detached, không bao giờ block session): Claude `SessionEnd` + omp `session_stop` (qua `session-episode.sh`), Codex qua `route-task.mjs` (đường `helperCommand`).
- Install ghi `.ukit/storage/cli.json` chứa **đường dẫn tuyệt đối** tới node + binary `ukit`, nên hook không phụ thuộc PATH/nvm.

### 5.2 Tự áp vs. vẫn chờ owner duyệt

| Hành vi | Chế độ | Ghi chú |
|---|---|---|
| Backfill episode, refresh diagnostics/telemetry | **tự động** | thu thập dữ liệu thuần, không đổi hành vi AI |
| Tuning (kẹp 1 bước, chỉ key whitelist: `codeIntel.retriever.weights.*`, `orchestration.escalation.debugLoopThreshold`) | **tự động, có giới hạn** | ghi vào `.ukit/storage/learning/tuned.json`, merge đè config cho đúng key đó; **rollback = xóa file hoặc đặt `manual`/`off`** |
| Pattern proposals | **chỉ pending** | chờ owner duyệt; không tự promote (lý do ở phần 6, P2-3) |
| Stage promotion `off→shadow→canary→default` cho `decisionRuntime.*` | **chỉ khi có evidence** | `promotion.js` promote theo tiêu chí đã đăng ký trên ≥ số run lấy mẫu; `off` không bao giờ tự promote; rollback tức thì về `off` |
| Safe Patch, hard safety gates | **giữ nguyên** | xem 5.3 |

### 5.3 Cố ý giữ nguyên và lý do

- **`safePatch.advisoryOnly: true`**: đặt `false` nghĩa là hard block trên mọi Edit/Write — chính là bug stall giữa task trong lịch sử dự án. Advisory + backup đủ an toàn, giữ advisory.
- **Hard safety gates không đổi**: `block-dangerous`, `protect-files`, `sensitive-data-guard` vẫn fail-closed.
- **Cổng deterministic vẫn là chủ**: `unic-decision` chỉ trả **data** (chọn/rank/score trong số candidate code đã chứng minh); authorization, verification, completion gate vẫn là code deterministic, không bao giờ bị model đè.

### 5.4 Bảng flag: cũ → mới

Giá trị "cũ" là config shipped 3.2.0 + code default đã kiểm chứng trong repo; "mới" là phạm vi 3.3.0:

| Flag | Cũ (3.2.0) | Mới (3.3.0) | Tác động |
|---|---|---|---|
| `routing.routeSchema.stage` | `off` | `default` | route schema v1 thành đường chính |
| `routing.rigor.stage` | `shadow` | `default` | route kèm limits/rigor info |
| `routing.fastPath.stage` | `shadow` | `default` | fast path bật hẳn |
| `routing.escalation.stage` | `shadow` | `default` | **enforcing**: route rủi ro cao phải có bằng chứng verification trước khi Stop |
| `continuity.resumableRun.stage` | `off` | `default` | run dài resume được |
| `learning.candidates.stage` | `shadow` | `default` | ghi candidate từ dữ liệu thật |
| `learning.overlays.stage` | `off` | `default` | delta overlays có caller |
| `learning.episodes.autoWrite` | `true` | `true` (giữ) | episode tự ghi cuối session |
| `learning.tuning.applyMode` | `manual` | **`auto`** | tuning tự áp (kẹp 1 bước, whitelist, rollback dễ) |
| `memoryV2.decision.stage` | `off` | `default` | họ quyết định memory dùng `unic-decision` |
| `observability.stage` | config `default`, **code `off`** | `default` **cả code** | flight recorder thực sự ghi |
| `experiments.deliberation.enabled` | `false` | `true` | vùng thử nghiệm mở |
| `experiments.dynamicWorkflow.enabled` | `false` | `true` | vùng thử nghiệm mở |
| `decisionRuntime.*` | `off` | `shadow` | ghi evidence cho promotion; chưa can thiệp runtime |
| `decisionRuntime.diagnostics.stage` | `off` | `default` | export được support bundle per-run |
| `safePatch.advisoryOnly` | `true` | `true` (giữ) | tránh bug stall lịch sử |

## 6. Nên làm gì tiếp theo (câu trả lời nghiên cứu)

Ưu tiên theo bằng chứng đo được. Nguyên tắc: **đo trước, nối trước, trừ trước khi cộng.**

### P0 — làm ngay sau khi 3.3.0 ship

**P0-1. Chạy 3.3.0 thực tế 1–2 tuần trước khi xây thêm bất cứ thứ gì.**
- *Vì sao:* mọi cỗ máy vừa được nối lần đầu vào đường sống; chưa ai biết chúng hành vi ra sao trên dữ liệu thật. Xây thêm khi chưa có số = lặp lại đúng sai trước (nhiều feature, không dữ liệu).
- *Bằng chứng:* phần 4 — 1 telemetry record, 0 memory record, join 22,2% trong khi config "đã bật" từ 3.1.7.
- *Bước đầu:* dùng repo thật hàng ngày; cuối mỗi tuần chạy bộ ba lệnh ở phần 7 (`ukit metrics`, `ukit telemetry status`, `ukit memory doctor`) và chép số vào WORKLOG.
- *Biết thành công:* sau 2 tuần, episode ≥ số session, segments tăng liên tục, join coverage tăng so với 22,2%; nếu vẫn ≈0 → bug nối, phải sửa trước khi làm gì khác.

**P0-2. Nâng route↔ledger join coverage từ 22,2%.**
- *Vì sao:* mọi số tự cải tiến (skill accuracy, tuning, failure patterns) đều ăn vào cặp route-audit ↔ exec-ledger; join thấp thì học từ dữ liệu nhiễu hoặc không có gì để học.
- *Bằng chứng:* `ukit metrics` — 200 ledger nhưng chỉ 22,2% join được.
- *Bước đầu:* đọc `src/diagnostics/routeOutcomes.js` + hook ghi ledger, tìm trường khóa join bị thiếu/mismatch (khu vực session id tương tự bug episode omp), viết test hồi phục cho từng ca miss.
- *Biết thành công:* `ukit metrics` join coverage > 80% trên 2 tuần dữ liệu thật, ổn định giữa 3 engine.

**P0-3. Làm chắc quy trình release (E409 limbo đã xảy ra nhiều lần).**
- *Vì sao:* 5 lần phải re-publish chỉ để đổi số version (2.7.13, 3.0.3, 3.0.8, 3.0.10, 3.0.12) — lãng phí chu kỳ và làm lịch sử version nhiễu.
- *Bằng chứng:* CHANGELOG các mục "staged, never published".
- *Bước đầu:* thêm bước pre-publish vào `scripts/release/` kiểm tra npm registry xem version đã bị stage chưa (`npm view @ngockhoale/ukit versions`) và nhảy version trước khi stage; chuẩn hóa "nếu E409 → bump patch ngay, không thử lại version cũ".
- *Biết thành công:* 3 release liên tiếp không cần re-publish; `verify-release.mjs --post-publish` pass lần đầu.

### P1 — ngay sau P0 có số

**P1-1. Đầu tư vào vòng verification runtime, không phải thêm chữ hướng dẫn.**
- *Vì sao:* PT-06 (`docs/AI_HANDOFF/benchmark/pt06-ab-pilot-report.md`): Arm A (trần) 53/54, Arm B (chỉ thêm wording UKit) 51/54 — **wording không nâng điểm**; Arm C (wording + cổng verification ép chạy trước khi yield + scope gate) **54/54**. Cả 2 điểm hụt đều được vòng sửa tự bắt.
- *Lưu ý trung thực:* delta chỉ có 2 data point (11/12 fixture xanh ở mọi arm) — đủ định hướng, chưa đủ kết luận thống kê.
- *Bước đầu:* (1) biến verification gate thành điều kiện ép buộc trước yield cho các route rủi ro cao (đã mở đường bởi `routing.escalation=default`); (2) mở rộng fixture suite với **prompt cố ý thiếu thông số** (đúng giả thuyết của report: prompt đã quá đầy đủ nên không đo được khác biệt) — thực repo, đề mục mơ hồ.
- *Biết thành công:* fixture under-specified cho thấy arm có gate > arm không gate với chênh lệch ổn định; không còn case "claim done không có evidence" qua `completion-gate`.

**P1-2. Chặn tăng bề mặt feature: wire-hoặc-xóa các module library-only.**
- *Vì sao:* nhiều cỗ máy được xây nhưng không có caller production (`decisionRuntime`, `experiments`, `learningCandidates`/`deltaOverlays` trước 3.3.0, các decision key `rolloutStage: 'off'` ở mức key). Mỗi module không nối là một gánh nặng parity/test/docs vĩnh viễn — và chính là nguồn gốc "bật hết mà không có gì chạy".
- *Bằng chứng:* phần 2.2 (mức trưởng thành), phần 4 (nguyên nhân gốc #3, #4).
- *Bước đầu:* với từng module library-only, quyết định theo evidence P0-1: có kế hoạch nối + chỉ số cần nó → lên kế hoạch nối; không → xóa. "Trừ trước khi cộng."
- *Biết thành công:* không còn module nào ở trạng thái "library-only, không caller, không kế hoạch" trong phần 2.2; test suite giảm số file mà không mất coverage hành vi thật.

**P1-3. Vệ sinh storage: cap backup theo dung lượng.**
- *Vì sao:* 141/171 MB storage là backup Safe Patch, tăng 5–23 MB/ngày, retention theo ngày (30) chứ không theo dung lượng — mãi mãi phình.
- *Bước đầu:* thêm cap kích thước cho `.ukit/storage/backups` (ví dụ 100 MB, ưu tiên giữ backup mới nhất) chạy trong `ukit self-improve` hoặc doctor; đo lại sau 1 tuần.
- *Biết thành công:* `du -sh .ukit/storage/backups` ổn định dưới cap trên 2 tuần dùng thật.

**P1-4. Codex: theo dõi hook lifecycle chính thức; tạm chấp nhận trigger route-task.**
- *Vì sao:* Codex không có hook lifecycle, nên vòng tự cải tiến trên Codex chỉ nổ khi có lệnh đi qua `route-task.mjs` — session kết thúc mà không route gì thì không tự backfill.
- *Bước đầu:* giữ trigger route-task làm fallback; theo dõi Codex thêm notify/hooks; khi có, thêm adapter đúng PROJECT_IMPORTANT §3 (adapter/fallback, không bỏ rơi engine nào).
- *Biết thành công:* số episode backfill từ ledger Codex ≈ số session Codex thực tế (đối chiếu qua `ukit metrics`).

**P1-5. Sửa docs drift.**
- *Vì sao:* `docs/STATUS.md` dừng ở C77 (2026-09-25) trong khi đã tới C82 + chu kỳ 3.3.0; `docs/PROJECT.md` còn placeholder trống ở Data Flow, Business Rules, Dangerous Areas — AI đọc vô sẽ suy đoán từ phần trống. (QUICK_START đã dùng đúng `@ngockhoale/ukit` — drift cũ đã được sửa; không cần làm lại.)
- *Bước đầu:* cập nhật STATUS.md theo RUN.md hiện hành; lấp 3 mục placeholder của PROJECT.md bằng nội dung ngắn có thật (dòng dữ liệu chính: hook → storage → metrics → self-improve).
- *Biết thành công:* `ukit doctor --docs` không còn FAIL về docs; STATUS.md ngày cập nhật ≤ 72h so với commit mới nhất.

### P2 — sau khi P0/P1 cho số

**P2-1. Giảm trùng lặp source ↔ installed mirror.**
- *Vì sao:* mỗi module có "twin" (`src/core/compact/threshold.js` ↔ `.claude/ukit/runtime/compact-threshold.mjs`…) là hai chỗ phải sửa và một vùng drift tiềm tàng; parity test đang là tuyến phòng thủ duy nhất.
- *Bước đầu:* chọn 1–2 twin nóng, thử generator build-time (từ 1 nguồn sinh ra cả hai) thay vì copy tay + parity test; mở rộng dần nếu nhẹ gánh.
- *Biết thành công:* parity test chuyển từ "so lệch rồi báo" sang "bất khả thi lệch" (same-source generation).

**P2-2. Giữ nền tảng decisionplane trung thực.**
- *Vì sao:* decision plane live trên UNIC nhưng các key vẫn `off` ở mức key — đúng nguyên tắc "stage promotion cần evidence". Sau 1–2 tuần data của P0-1, đây là lúc chọn: promote key nào đang được gọi thật, hoặc xóa key không ai gọi.
- *Bước đầu:* rà `ukit telemetry digest` + decision ledger shadow; bảng key: được-gọi/nở-evidence → promote; 0 gọi → xóa khỏi registry.
- *Biết thành công:* registry thu về đúng các key có consumption thật; không có key "off vĩnh viễn".

**P2-3. Tự động hóa pattern proposals CHỈ sau khi đo precision.**
- *Vì sao:* 3.3.0 cố ý để proposal ở pending. Tự áp pattern sai còn nguy hơn không áp: nó đổi hành vi AI trên mọi session sau đó.
- *Bước đầu:* chạy 2–4 tuần pending; owner duyệt thủ công và ghi lại tỉ lệ đúng; chỉ bật auto-promote khi precision đo được ≥ ngưỡng thống nhất (ví dụ ≥ 90% trên ≥ 20 proposal).
- *Biết thành công:* auto-promote bật với ngưỡng precision được ghi trong config + có rollback (tương tự tuned.json), hoặc quyết định giữ pending vĩnh viễn có lý do rõ.

## 7. Cách đọc số liệu tự cải tiến

| Lệnh | Cho biết điều gì | "Tốt" trông thế nào |
|---|---|---|
| `ukit metrics [--json]` | route-outcome (join coverage, write/verify), failure patterns, số record memory v2 | join > 80%; failure patterns có mục; memory total tăng đều |
| `ukit telemetry status` | stage, snapshot segment/counter, support lag, số crash | stage `default`; segments tăng liên tục; lag nhỏ; crash ≤ giới hạn FIFO |
| `ukit telemetry collect` | tự nạp dữ liệu hook/ledger vào segments (giờ đã tự chạy trong vòng self-improve) | không cần gọi tay nữa; gọi tay chỉ để kiểm tra |
| `ukit telemetry digest` | analytics + anomalies (outlier thời lượng, retry storm, verification-fail cluster…) | có digest; anomaly nếu có đều kèm evidence refs |
| `ukit memory doctor` | tình trạng memory store | **không** còn `state=empty`; episodes theo session |
| `ukit self-improve` (mới 3.3.0) | vòng tự cải tiến: backfill episode, diagnostics, tuning tự áp, proposals | in ra "backfilled N episodes, applied K tuning keys, M proposals pending"; stamp 10 phút ngăn chạy dồn |
| `ukit decision --status` | endpoint/credential decision lane đã resolve chưa | confirm 1 dòng khi có key; install cảnh báo đỏ khi thiếu |
| `ukit doctor` | tổng thể: manifest, runtime, docs, hooks, gateway, flight recorder | không FAIL mới |

Nhịp xem đề xuất: hàng ngày không cần xem gì (hệ thống tự chạy); cuối tuần đọc `ukit metrics` + `ukit memory doctor`; cuối tháng đọc `ukit telemetry digest` và quyết định promote/xóa theo P2-2.

## 8. Giao thức refresh, lịch sử phiên bản, file evidence

### 8.1 Protocol theo dõi Git để cập nhật tài liệu này

1. Đọc `Ngày phân tích`, `Git baseline`, `Version` ở đầu file.
2. `git rev-parse HEAD` và `git status --short` — so với baseline `6d24fefa`.
3. `git diff <baseline>..HEAD --stat` và `git diff <baseline>..HEAD -- src template_project template_user manifests scripts tests package.json`.
4. Kiểm tra thay đổi chưa commit riêng (`git diff --stat`, liệt kê `??` vì `git diff` không hiện untracked).
5. Chỉ đọc lại module/mirror/test bị đổi; cập nhật các phần tương ứng.
6. Thêm 1 dòng Revision History (ngày, commit, version, thay đổi chính, evidence release).
7. `docs/STATUS.md` không phải source truth nếu mâu thuẫn Git/source; source + Git hiện hành thắng.

### 8.2 Revision History

| Ngày | Git/version | Nội dung |
|---|---|---|
| 2026-09-19 | `f45eab2` / `2.6.7` | Phân tích toàn repository đầu tiên: baseline 2.6.7, C26 active, architecture adapter/skill/hook/runtime/index. |
| 2026-09-27 | `6d24fefa` / 3.3.0 (đang làm; đã publish 3.2.0) | Viết lại toàn bộ: 614 commit 2.6.8→3.2.0 trong 8 ngày tới C82; số đo hiện trạng (1 telemetry record, 0 memory record, join 22,2%, storage 171 MB/141 MB backup) + 5 nguyên nhân gốc; phạm vi 3.3.0 mọi-mặc định-bật + `ukit self-improve` tự áp; lộ trình P0–P2 dựa trên bằng chứng (PT-06, E409, join coverage). |

### 8.3 File evidence quan trọng

**Kích thước/manifest/install:**
- `package.json` — version/bin/scripts; `manifests/platform.full.yaml` — 167 item (config 64, skill 59, hook 27, agent 6, command 6, link 5).
- `src/core/runInstallPipeline.js`, `buildPlan.js`, `diffPlan.js`, `applyPlan.js`, `fileOps.js` — install/plan/apply.
- `PROJECT_IMPORTANT.md` — ràng buộc owner: chất lượng đầu ra, 3 engine, chuỗi phát hành Git → GitHub → npm.

**Observability / memory / decision / VM / learning:**
- `src/core/observability/` — rollout, emit/recorder, segments, analytics, privacy (`allowlist.js`), support; `docs/OBSERVABILITY.md` — contract stages + privacy.
- `src/core/memory/` — storeV2, policy, freshness, writeGuard, storeBackup, learningCandidates, deltaOverlays.
- `src/decision/` — client, registry (22 key), preflight, lease, shadow, reviewVerdict, runtimeDecide; `docs/pstack/UNIC_DECISION_GUIDE.md` — hợp đồng `unic-decision` (Lava/JEV, không phải LLM).
- `src/core/agentRuntime/` — planCompiler (IR v1/v2), vmEngine, supervisor, promotion, diagnostics (support bundle per-run); `docs/plans/AGENT_VM_RUNTIME_PLAN.md`.
- `src/learning/` — `tuning.js`, `patternProposals.js`; `src/learning/selfImprove.js` (3.3.0, đang thêm); hook runtime `template_project/.claude/ukit/runtime/self-improve-trigger.mjs` (3.3.0).

**Hook/runtime mặc định:**
- `template_project/.claude/settings.json` — lifecycle hook Claude (kể cả `SessionEnd` → `session-episode.sh`).
- `template_project/.claude/hooks/` — 27 hook file (3 dual-mode `.mjs`: block-dangerous, sensitive-data-guard, record-execution).
- `template_project/.claude/ukit/index/route-task.mjs` — đường Codex: routing + trigger tự cải tiến.
- `template_project/ukit/storage/config.json` + `src/core/runtimeConfig.js` — defaults shipped và code.
- `~/.ukit/` + `manifests/platform.user.yaml` — lớp user.

**Hiện trạng/lịch sử/lộ trình:**
- `docs/AI_HANDOFF/RUN.md`, `HISTORY.md` — C82, trạng thái cycle hiện hành.
- `docs/AI_HANDOFF/benchmark/pt06-ab-pilot-report.md` — PT-06 A/B/C, bằng chứng "runtime loop > wording".
- `CHANGELOG.md` — 2.6.8→3.2.0, các lần E409 re-publish.
- `scripts/release/verify-release.mjs` — kiểm tra parity post-publish.
