# UKit v5 — báo cáo cuối V5-03 (Auto Decision theo vòng đời task)

Ngày đo: 2026-12-09. Ứng viên của báo cáo này: **5.2.20** (bản nền đã ship: 5.2.19, GH Release Latest v5.2.19 @1d7c581e;
npm `latest` = 5.2.19). Số liệu bên dưới lấy từ dữ liệu chạy thật của repo này. Chỗ nào không quan sát được thì ghi
`UNKNOWN`, không coi là 0.

Nguồn dữ liệu:

- `docs/release/evidence/v5-03-live-decision-trace-2026-12-09.json` và `…-hook-2026-12-09.json` (bản 5.2.20 đi qua hook), sinh bởi `scripts/bench/v5-03-live-decision-trace.mjs`.
- `docs/release/evidence/v5-03-lifecycle-metrics-2026-12-09.json`, sinh bởi `scripts/bench/v5-03-lifecycle-metrics.mjs`.
  Script này đọc mission journal thật (8.2 triệu event, 2016 MB), `decisions.tsv` (2222 dòng) và 188 transcript Claude Code.

## 1. Đường đã triển khai và quan sát thực tế (494)

- **Quyết định → dispatch → hiệu lực (500).** Đã chạy một batch fix-loop thật qua `unic-decision` (gateway UNIC):
  - Model quan sát được: `gpt-6-luna`, status `accepted`, contract hợp lệ.
  - Câu trả lời: `lane.deepening.v1=find-cause`, `verification.depth.v1=runnable`, cả hai `valid`. Thời gian 2.1 s, latencyClass `slow`.
  - Code production `applyFixLoopEscalation` nâng lane `local-fix` lên `find-cause`, với lý do "laneDeepening=find-cause"
    (model dùng được, không phải fallback).
  - `decisions.tsv` ghi receipt `route-applied … accepted agree=model`.
  - `dispatchStart` của mission ghi event `dispatch` có `lane=find-cause` và `laneReason`. `dispatchEnd` ghi `completed`.
  - Cả 8 check đọc lại từ đĩa đều PASS.
  - Giới hạn: dispatch được ghi qua đúng API mà hook PreToolUse/SubagentStop gọi, nhưng không có agent host thật được khởi chạy trong lần đo này.
  - **5.2.20 (500 = done):** hook dispatch production (`dispatchStep` trong `mission/hooks.mjs`) giờ tự đọc `routeSummary.escalatedLane` từ route state của chính session, chỉ khi: stage escalation là `canary`/`default`, lease escalation còn hiệu lực (còn lượt, chưa hết TTL), và dispatch đó đúng là việc đang lặp (lane gốc của nó trùng `lease.baseLane`); dispatch khác trong cùng session (review, đọc, lane khác) giữ nguyên lane. Lần chạy live thứ hai (`docs/release/evidence/v5-03-live-decision-trace-hook-2026-12-09.json`): `gpt-6-luna` trả `find-cause`, hook PreToolUse ghi dispatch `lane=find-cause`, lý do `lane local-fix->find-cause fix-loop: …`, 8/8 check PASS. Test `tests/mission/v5EscalatedLaneDispatch.test.js` phủ đường này và các trường hợp không được đổi lane (shadow, `blocked`, session khác, dispatch không liên quan, review, lease hết hạn/hết lượt/thiếu, publication dở dang); bỏ phần nối, kiểm tra lease, kiểm tra phạm vi lane hay chặn review thì đều có test fail.
- **Lane/tier của dispatch thật.** Journal có 242 dispatch, mỗi dispatch mang lane/tier/effort do router chọn
  (ví dụ review 5.0.0: `lane=find-cause tier=code requestedTier=smart`).
- **Đường shadow/policy:** 1346 dòng `route-shadow`, 765 dòng `review-policy` (deterministic), 111 dòng completion-gate.

## 2. Thay đổi đo được: thời gian, số lần gọi model, chạy lại, tương tác owner (495, 444, 445, 446, 449, 456)

| Chỉ số | Giá trị đo | Ghi chú |
|---|---|---|
| 444 dispatch foreground: admitted→completed | n=41, p50 75.7 s, p90 962 s | journal mission |
| 444 dispatch background | n=194, p50 252.4 s, p90 869 s | |
| 444 review dispatch | n=56, p50 228 s, p90 640 s | |
| 444 release-verify/full-suite job | n=13, p50 898 s, p90 1257 s | |
| 445 lần gọi model (stage ≠ deterministic) | 1457 | model trả lời 509; không dùng được (timeout/unsupported) 24 |
| 445 lần gọi model **đổi hành động** trên dữ liệu thật | **0** | toàn bộ 1346 dòng route là shadow, nên theo thiết kế không đổi hành động; đường applied chỉ có trong trace 500 (1/1 agree=model) |
| 445 tỉ lệ đồng ý shadow | 292 agree / 217 disagree (57%) | 813 partial không so được |
| 446 câu hỏi preference cho owner (AskUserQuestion) | 26 (25 được trả lời) | 188 transcript |
| 446 permission bị từ chối / owner từ chối tool call | 8 / 13 | permission được duyệt: UNKNOWN (host không ghi lại) |
| 446 hook chặn (không cần owner) | 329 | |
| 449 replay mission thật (loadGraph) | **full read 14.1 s, +3.8 GB RSS; tail read 2.4 s, +509 MB** (đo cùng lần, cùng journal; `m449.tailPath` / `m449.fullReadPath`) | 11 742 req, 2 630 440 edge. Nguyên nhân: `readEvents` đọc toàn bộ journal 2 GB (9.7 s) chỉ để lấy 23 event sau snapshot. Đã sửa bằng tail-read (`readEventsTail` + kiểm anchor/liên tục, fallback full read). Xem mục 4 |
| 449 invalidation | 123 task cancelled, 0 AC stale | |
| 456 chờ provider (tool result → assistant) | n=56 774, p50 5.1 s, tổng 151.0 h | |
| 456 chờ test (Bash test-like) | n=9 362, p50 2.4 s, p90 46.4 s, tổng 64.4 h | |
| 456 chờ owner (AskUserQuestion) | n=25, p50 296 s, p90 5.5 h, tổng 124.6 h | thời gian chờ dài nhất trên mỗi câu hỏi |
| 456 queue job nền | n=462, p50 360 s, tổng 61.9 h | |
| 456 chờ permission | UNKNOWN | host gộp vào thời gian tool |

Đánh giá (495):

- Số liệu đo được **không chứng minh** auto-decision đã giảm thời gian hay số lần gọi model trên dữ liệu thật, vì đường route vẫn
  chạy shadow (0 quyết định đổi hành động).
- Có thể khẳng định hai điều:
  - Mỗi câu hỏi preference cho owner tốn trung vị khoảng 5 phút chờ, p90 5.5 giờ. Vì vậy giảm câu hỏi là đòn bẩy lớn nhất.
  - Tốc độ test runner đã được đo ở `docs/release/v5-speed.md` (A24: 1→4→8 worker, 15.4→4.7→3.3 s).
- Không có claim nhanh hơn ngoài phạm vi đã đo (459).

## 3. Ứng viên cuối và kết quả kiểm chứng (496, 497)

- Bản nền đã ship: 5.2.19, fingerprint `670df896…` (ứng viên 5.2.20 ghi trong CHANGELOG/STATUS khi ship).
- `yarn release:verify` PASS (538.4 s); review độc lập APPROVED trên cùng fingerprint.
- Đã ship đủ chuỗi: push → tag → GH Release Latest → npm publish → `verify-release --post-publish` PASS.
- Consumer test 5.1.4→5.2.19 PASS. npm channel `latest`.

## 4. Blocker còn lại, điều kiện tiên quyết và cách resume (498)

| Mục | Blocker thật | Điều kiện để resume |
|---|---|---|
| V5-03 auto-decision đổi hành động trên route | Route escalation chỉ ở default/shadow. Chưa có dữ liệu thật nào cho thấy model đổi hành động. | Bật `routing.escalation.stage` applied cho repo thật, rồi chạy lại `v5-03-lifecycle-metrics.mjs` và so `actionChanging` |
| 449 chi phí replay | Mission lâu đời mang 2.63 triệu edge `RELATES_TO` từ lỗi fan-out trước fix 95209109. Lỗi đã dừng phát sinh (≈5 edge/req sau fix). Từ 5.2.19 journal không còn bị đọc lại toàn bộ (14.1 s → 2.4 s, đo trong evidence m449; snapshot cũ chưa có anchor id đi full read một lần rồi được ghi lại), nhưng snapshot 187 MB vẫn bị parse ở mỗi lần capture/compact. | Một bước compaction edge cho mission cũ (migration riêng, có test và backup) hoặc bắt đầu mission mới |
| V5-04 306-320 bằng chứng 8 luồng chạy thật | Host chưa quan sát được 8 subagent cùng chạy hữu ích trên một task | Chạy trên host cho phép ≥8 agent đồng thời |
| UVE 500/800 | Selection gate còn đóng (2 miss win32-x64) | Owner dispatch `uve-shadow.yml` và có kết quả không miss |

## 5. Cập nhật 5.2.22: A/B cho 460 và A10 trên dự án đã cài

- **460 (done).** Đo A/B trên cùng 6 prompt, hook thật `skill-router.sh`, gateway thật (`gpt-6-luna`), root tạm mới cho mỗi lượt (`scripts/bench/v5-03-accept-ab.mjs`, evidence `docs/release/evidence/v5-03-accept-ab-2026-12-09.json`).
  - Lần đo đầu cho thấy một lỗi thật: câu hỏi accept không hề xin xác suất, nên mọi câu trả lời đều bị policy từ chối (`no-confidence`) và auto-accept không bao giờ áp dụng được. Đã sửa: `encodeBatch` thêm trường tùy chọn `<key>#probabilities` chỉ cho câu hỏi accept; giá trị được kiểm fail-closed và gắn nhãn `uncalibrated`. Trong lần đo A/B, cả hai cách đều nhận được câu trả lời cho 3/4 prompt hợp lệ, và mọi câu trả lời đều trùng với kết quả deterministic, nên A/B chỉ đo thời gian giao, không đo việc đổi hành động.
  - Sau review: theo spec §7/§11, đầu ra `uncalibrated` không được vượt ngưỡng cứng. Vì vậy policy giờ từ chối với lý do `uncalibrated`, chỉ ghi xác suất vào receipt làm bằng chứng shadow, và không hiện danh sách lựa chọn khi hai nhãn gần bằng nhau. Muốn auto-accept áp dụng thật cần một bước hiệu chuẩn held-out đánh dấu `eligible`; bản này chưa có bước đó.
  - So sánh: hỏi inline trong hook (ngân sách ~1.9 s trong hạn 3 s) giao 0/4 ngay trong lượt, vì gateway mất 1.7–3 s, mà vẫn cộng ~1.8 s vào mỗi prompt (hook trung vị 2.07 s so với 0.22 s). Cách chỉ dùng cache giao sớm hơn (trung vị 3.5 s, là cận dưới vì cần gửi lại đúng prompt đó) so với inline (5.4 s).
  - Quyết định: hook mặc định chỉ dùng cache; hỏi inline trong hook thành tùy chọn `decisionPlane.accept.hookInline: true`. Phạm vi: một máy, một phiên gateway, bộ prompt này.
- **V5-04 335, 336, 420 (done), 340 (partial).** `tests/e2e/journeys/v5AcceptanceA10.test.js` (7 test) chạy trên dự án đã cài qua `bin/ukit`, hook đã cài, claim task, `test-batches`, `land-worktree` với git worktree thật, `mission verify`/`close-check`. 340 vẫn partial: worker là kịch bản, ngân sách bộ nhớ của job nặng chỉ kiểm ở mức planner, chưa có lần chạy 8 agent thật trên host.
- **A11 (route theo từng việc).** `tests/e2e/journeys/v5AcceptanceA11.test.js` (7 test) chạy trên dự án đã cài: dưới một task chính, việc điều tra hẹp đi lane `find-cause` (tier code), việc sửa code đi `local-fix`, còn quyết định migration rủi ro cao đi `shared-edit` với tier smart, effort high và lý do là mã rủi ro. Khi xin model rẻ hơn, tier được route vẫn là smart: model rẻ được ghi vào `requestedTier` và hook chỉ khuyên dùng agent tier smart (chỉ khuyên, không ép); alias trong `modelTiers` quyết định `requestedTier`; escalation fix-loop chỉ áp cho đúng việc đang lặp khi có lease còn hiệu lực. Chưa chứng minh: tier chỉ là khuyến nghị, không bị ép (model rẻ vẫn chạy); bản ghi dispatch không ghi model cụ thể cho từng lane, chưa có đường dự phòng khi provider không sẵn sàng, và lease được tạo bằng code escalation đã cài chứ chưa từ một vòng lỗi thật.
