# Báo cáo benchmark UVE (chọn test theo thay đổi) — v1

Ngày chạy: 2026-12-08/09 · Host: macOS 15.2 (Darwin 24.2.0), Apple M4 10 nhân, 24 GiB, Node v22.22.1, vitest 2.1.9 · workers 3.
Revisions: nguồn case 90839ebd · cây replay 90839ebd đã `ukit install` (`/Volumes/KHOA_EXTENAL/ukit-release-tmp/uvereplay`) · UVE rulesHash `c9cd04ff…e042` (uve.mjs **không sửa**) · deliverables commit trong 5.2.13.
Protocol đóng băng trước khi score: `docs/release/uve-evidence/benchmark-protocol-v1.json`.

## Ba kết luận

### 1. 29 case gốc: 29/29 đã chạy thực nghiệm (28 nhãn chính xác, 1 nhãn sai), 11 case phải sửa nhãn hoặc ghi chú, 0 bị chặn

- **23 case positive: 23/23 đã xác nhận.** File witness có nhãn pass trên base, fail khi mutate, rồi pass lại sau khi restore. Lần chạy lại có giới hạn không cần dùng tới, vì mọi witness đều fail ngay lần đầu.
  - 6 case là lỗi hành vi: const-breaker, env-hook-shell-platform, env-safe-patch-advisory, env-cli-deadline, cli-marker-store, reexport-memory-validity.
  - 17 case là lỗi tính nhất quán: contract/parity/doc pin.
- **6 case negative: 6/6 xác nhận rằng file có nhãn negative vẫn xanh** (base, mutate và restore đều pass, đều chạy >0 test).
  - Riêng `neg-codeintel-diagnostics` thì nhãn `hidden=[]` **sai**: `tests/core/diagnostics.test.js` fail ("expected … to have a length of 50 but got 40"), xem bảng.
- **24 case trước đây là static-only:** gồm 19 positive và 5 negative. Cả 24 đều đã được chạy:
  - 19/19 positive xác nhận.
  - 5/5 negative có file nhãn xanh.
  - 1 trong 5 negative đó (`neg-codeintel-diagnostics`) phải đổi sang positive.
- **Đã sửa (11 = 9 sửa nhãn + 2 ghi chú cơ chế):**
  - 8 case có `hidden` thiếu file. Cụ thể là const-breaker-threshold, env-hook-shell-platform, env-safe-patch-advisory, env-cli-deadline, 3 case settings-timeout và shell-cleanup-fn-name.
  - 1 negative bị đổi thành positive: neg-codeintel-diagnostics.
  - Cơ chế của 2 case mirror được ghi lại cho đúng: lỗi chỉ đến từ parity, không đến từ biến môi trường (xem 4A).
- **Vẫn inconclusive:** tính đầy đủ của `hidden`. Tập discovery bị giới hạn 30 file mỗi case (17/29 case bị cắt), và chưa chạy full suite riêng cho từng case.
- **Bị chặn / platform-unavailable:** 0. Host là darwin, nên điều kiện "không phải win32" thỏa.

### 2. Chất lượng chọn test (mù nhãn), 40 thay đổi, 29 thay đổi có lỗi đã xác minh

| Phương pháp | Phát hiện ở mức thay đổi | False green | Recall ở mức lỗi | Witness | Negative đã biết bị chọn | Số file trung bình | Tỉ lệ chi phí (ms tham chiếu) |
|---|---|---|---|---|---|---|---|
| **UVE** | **29/29** (CI95 0.883–1) | **0** | **42/42** (0.916–1) | 30/30 | 12/14 | 998.5 / 1159 | 0.963 |
| grep (stem + token bị xoá) | 29/29 | 0 | 40/42 (0.842–0.987) | 28/30 | 7/14 | 165.9 | 0.210 |
| import-path (tests-map) | 4/29 (0.055–0.306) | **25** | 4/42 | 2/30 | 9/14 | 1.6 | 0.001 |
| select-all | 29/29 | 0 | 42/42 | 30/30 | 14/14 | 1159 | 1.000 |

- **UVE không có false green nào.** Kết luận này đúng với tập nhỏ đã biết từ trước; đây chưa phải holdout độc lập.
  - 13 thay đổi có lỗi trong đó UVE **không** chọn toàn bộ: 13/13 được phát hiện, recall 19/19 file.
  - 16 thay đổi có lỗi còn lại được phát hiện vì UVE chọn toàn bộ 1159 file. Lý do là `conservative-fallback` cho settings.json, config.json, các file .md và .sh, hoặc `non-literal-dynamic-load` trong file bị đổi.
- **Chi phí: UVE gần như select-all.** Ngay cả khi native-impact quyết định, UVE vẫn chọn 837–920/1159 file. Lý do chủ yếu là các test "starts a child process … not cacheable" (khoảng 349 file) và "uncertain | no import path" (khoảng 185 file).
- **grep rẻ hơn khoảng 5 lần nhưng bỏ sót 2 witness:** hookChainSpawnUnavailable (env-hook-shell-platform) và safePatchModuleSteps (env-safe-patch-advisory).
- **import-path thuần** có 25/29 false green, nên không dùng được làm tiêu chí.
- **Phân theo split:**
  - Nhóm dev (G-settings-timeout, G-config-json, G-pm-detect) có 8 thay đổi lỗi, UVE phát hiện 8/8.
  - Nhóm blind có 21 thay đổi lỗi, UVE phát hiện 21/21.
  - Nhóm holdout `paired-new` ở split blind có 3 thay đổi lỗi, phát hiện 3/3. Mẫu quá nhỏ để kết luận.

### 3. Mục tiêu 10 phút: **KHÔNG đạt.** Trong 8 lần đo, lần nhanh nhất là 12.8 phút, p50 14.3 phút, p95 18.2 phút (lấy theo nearest-rank, n=8 nên p95 = max). Không lần nào dưới 10 phút.

| # | Thay đổi | State | End-to-end (phút) | Suite (phút) | Index + plan (ms) | File chạy / tổng | Load trước → sau | Phát hiện |
|---|---|---|---|---|---|---|---|---|
| 01 | revert 01bc6691 | warm | 14.2 | 14.1 | 747 + 626 | 1159 / 1159 (required 988) | 1.65 → 5.72 | có |
| 02 | env-cli-deadline | warm | 14.4 | 14.3 | 1406 + 612 | 1159 / 1159 (required 837) | 5.72 → 5.60 | có (2/2 expected) |
| 03 | revert e3675ab0 | warm | 13.7 | 13.6 | 1123 + 546 | 1159 / 1159 | 5.60 → 5.87 | có |
| 04 | docs-readme-install-line | warm | 13.5 | 13.5 | 1342 + 591 | 1159 / 1159 | 5.80 → 6.49 | có (1/1 expected) |
| 05 | revert 047bed06 | warm | 18.2 | 18.1 | 682 + 811 | 1159 / 1159 (required 840) | 4.66 → 6.20 | có |
| 06 | settings-timeout-auto-allow-bash | warm | 16.1 | 16.0 | 919 + 772 | 1159 / 1159 | 6.43 → 7.26 | có |
| 07 | revert 19241267 | warm | 12.8 | 12.8 | 983 + 729 | 1159 / 1159 | 7.26 → 4.86 | có |
| 08 | revert 254f0cb6 | cold | 15.4 | 15.4 | 846 + 629 | 1159 / 1159 | 4.86 → 5.09 | có |

- **Thời gian gần như toàn bộ nằm ở suite.** Index + plan cộng lại chỉ 1.4–2.0 giây. UVE không làm chậm, nhưng cũng không bớt được gì.
- **Vì sao chạy 1159/1159 file:**
  - Gate UVE lúc đó đang đóng: 1 miss đã xác nhận trên win32-x64 đóng gate trên mọi platform. Khi gate đóng, `run --changed` chạy toàn bộ. (Ghi chú 2026-12-24: gate đã mở trên cả 5 platform sau lần so sánh 51432550376. Các số trong báo cáo này vẫn là số đo lúc gate đóng.)
  - Kể cả khi gate mở, UVE cũng chỉ bỏ được 0–322 file (required 837–1159). Theo lần chạy tham chiếu, thời gian ước tính vẫn khoảng 0.96 lần full suite.
- **Không bỏ lần nào.** Load của máy (1 phút) ghi theo từng lần. Chỉ lần 01 bắt đầu khi máy rảnh (1.65). Các lần còn lại có agent khác chạy song song, load 4.7–7.3 lúc bắt đầu. Lần 05 và 06 chậm nhất (18.2 và 16.1 phút). Bỏ 2 lần này thì max vẫn 15.4 phút. Lần 01, chạy trên máy rảnh, cũng mất 14.2 phút. Vì vậy kết luận không đổi.
- **Phát hiện 8/8.**
  - Từ lần 05 trở đi, `c91ThumbnailArgs` và `testPythonSite` fail ở cả 4 thay đổi không liên quan. Đây là nhiễu môi trường (python trên host) xuất hiện giữa chừng, không phải tín hiệu của thay đổi.
  - Kể cả loại 2 file này, cả 4 lần vẫn có file fail đúng thay đổi: 05 templateParity/postEditSelectionOptIn, 06 nhóm settings/chain, 07 hookWatchdogCoverage/templateParity, 08 playbookDelivery/publishGuard.
- **Cần gì để đạt 10 phút trên host này:** bớt ít nhất 30% thời gian suite. Có hai cách:
  - Gate mở và UVE chọn hẹp hơn nhiều so với hiện nay. Hai nhóm làm UVE chọn nhiều nhất là "spawns child process" (khoảng 349 file) và "no import path" (khoảng 185 file).
  - Hoặc giảm thời gian của từng file test.
  - Thêm worker không phải cách: host chỉ có 10 nhân, và release:verify đã chạy sát giới hạn 3 slot nặng.

## Bảng: chỗ bỏ sót và nhãn gây hiểu lầm

| Case | Nhãn cũ | Thực nghiệm | Hệ quả |
|---|---|---|---|
| neg-codeintel-diagnostics | negative, hidden=[] (review: check) | `tests/core/diagnostics.test.js` fail, kiểm định deadline phải trả về 50 diagnostics | Đổi sang positive. UVE (861 file) và grep đều chọn file này; import-path cũng chọn |
| neg-techintel-lifecycle | negative (review: **issue**, "có thể sai") | `tests/techIntel/lifecycle.test.js` và `operationLifecycle` vẫn xanh | Nhãn negative **đúng**; review bị bác |
| env-salvaged-tool-name, env-ledger-sweep-probability | env-var+mirror-parity | Chỉ test parity fail. Biến thể `@both-copies` (sửa cả template lẫn mirror) **không làm test nào fail** (139 và 19 test xanh) | Case chỉ chứng minh parity. Đường biến môi trường **không có test xác định nào bắt**: đây là lỗ hổng coverage, không phải lỗi của UVE |
| const-breaker-threshold | hidden 1 file | +blockBreaker, +chainRound2Bugs | hidden thiếu 2 file |
| env-hook-shell-platform | hidden 1 file | +hookProcessWindowsBash | hidden thiếu 1 file; grep bỏ sót witness |
| env-safe-patch-advisory | hidden 1 file | +c97ExternalSpecChain, +safePatchProtocol | hidden thiếu 2 file; grep bỏ sót witness |
| env-cli-deadline | hidden 1 file | +cliDeadline | hidden thiếu 1 file |
| settings-timeout-* (3 case) | hidden chainTimeoutSuffixes (±settingsTimeoutBudget) | +autoCompactWindow (so mirror đã cài với template). settingsTimeoutBudget **không** fail ở stale-spec 9 và owner-stop 8 | hidden thiếu 1 file mỗi case; trả lời được câu hỏi của review |
| shell-cleanup-fn-name | hidden 1 file (review: issue) | +chainTelemetrySpawn, +hookTelemetryWiring | Review đúng: hidden thiếu file |
| reexport-memory-validity-label | review: issue (nghi ngờ hoà rank) | memoryValidity fail (lỗi hành vi) | Xác nhận |
| src-diff-with-codegraph | review: issue ("hidden thiếu") | Trong 30/229 file discovery, không có lỗi thêm | Chưa chứng minh được là đủ (bị cắt) |

Không có false green nào của UVE nên bảng không có dòng "UVE bỏ sót".

## Phương pháp (tóm tắt)

- Manifest: `scripts/bench/data/uve-real-cases.v3.json`, schema 3, 40 case.
  - 29 case gốc, giữ provenance sha từ `reviewed-cases.json`.
  - 2 biến thể mirror, ghi rõ việc sửa một bản hay cả hai bản (4A).
  - 9 case `paired-new` theo cặp positive/negative (4C).
  - Mỗi case được gán `mechanismClass` là runtime, contract hoặc parity (4B). Split chia theo `mechanismGroup`.
- Verify: chạy base trên 377 file, gồm toàn bộ file có nhãn cộng tập discovery.
  - Rồi với từng case: mutate → chạy → chạy lại 1 lần nếu kết quả lệch nhãn → restore → `git status` sạch → chạy lại.
  - Kết quả base: 376 pass. 1 file fail sẵn là `tests/hooks/blockDangerous.test.js` (baseline rm-allowlist có từ trước), không phải file có nhãn.
  - **Nguyên nhân 3 file baseline-failing** (`blockDangerous`, `blockDangerousModule`, `guardRound1Bugs`): đây là lỗi fixture của test, không phải lỗi sản phẩm.
    - 3 test dùng chính checkout làm project root, rồi kỳ vọng xoá `node_modules` được cho phép.
    - Trên worktree, `node_modules` là symlink sang cây khác. Containment gate (TASK-013) **chặn đúng**, vì realpath nằm ngoài project root.
    - 5.2.13 chuyển 3 test sang project tạm có `node_modules` thật: 194/194 pass, hook không đổi.
    - Benchmark chạy trên cây 90839ebd nên vẫn thấy 3 file này. Summary timing tách riêng chúng (`baselineFailing`) khỏi file fail do thay đổi (`detection.observedNewFailing`).
- Select (mù nhãn): case chỉ đi qua `projectChange` (id, path, from, to, mirror).
  - Index được refresh incremental, sau đó gọi `planWithUve` của `.claude/ukit/index/uve.mjs` đã cài, với semantic tắt và evidence cache tạm cất đi.
  - Digest `5b99097e…d38a` được đóng băng trước khi score đọc nhãn. Test leakage kiểm tra điều này.
- 4D:
  - Re-export: reexport-memory-validity được chọn qua đường native-impact (898 file).
  - Host: darwin-arm64.
  - Deadline CLI và timeout của runner: env-cli-deadline và pair-cli-* fail đúng assertion, không phải timeout của runner (runner 15 phút, không lần nào chạm).
- Hạn chế:
  - Nhãn của case `paired-new` do cùng tác giả viết trước khi chạy select. Vì vậy chúng là holdout cho selector, không phải holdout độc lập về nhãn.
  - 29 case gốc là "replay mù của case đã biết".

## Lệnh tái lập

```bash
cd /Volumes/KHOA_EXTENAL/ukit-release-tmp/uvebench
node scripts/bench/uve-benchmark.mjs anchors --root ../uvereplay
node scripts/bench/uve-benchmark.mjs select  --root ../uvereplay --out docs/release/uve-evidence/benchmark/selections-v1.json
node scripts/bench/uve-benchmark.mjs verify  --root ../uvereplay --out docs/release/uve-evidence/benchmark/verify-ledger-v1.json
node scripts/bench/uve-benchmark.mjs score   --root ../uvereplay --verify docs/release/uve-evidence/benchmark/verify-ledger-v1.json \
  --select docs/release/uve-evidence/benchmark/selections-v1.json --ref docs/release/uve-evidence/benchmark/reference-full-run-warm.json \
  --out docs/release/uve-evidence/benchmark/score-v1.json
node scripts/bench/uve-benchmark.mjs timing  --root ../uvereplay --change <case-id|revert:SHA> --state warm|cold \
  --dir docs/release/uve-evidence/benchmark/timing/<tag> --out docs/release/uve-evidence/benchmark/timing/<tag>.json
node node_modules/vitest/vitest.mjs run tests/bench/uveBenchmarkScorer.test.js tests/bench/uveBenchmarkLeakage.test.js
```

Chuẩn bị cây replay:

```bash
git worktree add <dir> 90839ebd
ukit install --tools=all
```

`node_modules` symlink tới w522e.

## Evidence

- `docs/release/uve-evidence/benchmark-protocol-v1.json`: protocol đóng băng, kèm 2 ghi chú corrections.
- `docs/release/uve-evidence/benchmark/selections-v1.json` (+ `.sha256`): sha `e0e398d2…2b6`.
- `docs/release/uve-evidence/benchmark/verify-ledger-v1.json`: sha `42a24e55…c421b1c`.
- `docs/release/uve-evidence/benchmark/score-v1.json`.
- `docs/release/uve-evidence/benchmark/reference-full-run-warm.json`: full suite trên cây đã cài, warm.
  - 763.7 s, 1159 file, 17749 test, workers 3.
  - Verdict INCOMPLETE do 1 id không đếm được (safePatchQuietNoise có đường dẫn tmp ngẫu nhiên trong tiêu đề) và 3 file baseline-failing rm-allowlist.
- `docs/release/uve-evidence/benchmark/timing/*.json`: 8 summary (phases, suite, batch, `baselineFailing`, detection, host load). Thư mục raw (khoảng 10 MB mỗi lần chạy) **không commit**; summary giữ sha256 của từng file raw (`raw.committed: false`).
- Không file nào tên `shadow-*.json`. Gate ledger không bị chạm.

## Khuyến nghị

1. **Dùng UVE cho early feedback, chưa dùng để thay đổi release policy.** Release vẫn chạy full suite (đã như vậy, không đổi).
   - UVE phát hiện 29/29 và 8/8, 0 false green trên tập đã biết, nên an toàn để báo lỗi sớm.
   - Nhưng chi phí hiện nay gần bằng select-all, nên chưa có lợi ích về thời gian.
2. **Tiếp tục phát triển độ chọn lọc** trước khi kỳ vọng mục tiêu 10 phút. Các hướng theo thứ tự:
   - Phân loại lại các test "spawns child process" có đầu vào xác định, để chúng được cache.
   - Bớt nhóm "no import path" bằng cách khai báo phụ thuộc cho test fixture.
   - Không file kiểu .md/.sh/settings nào được đi qua conservative-fallback khi đã có map phụ thuộc rõ ràng.
3. **Mở gate theo đúng quy trình hiện có** (đã xong ngày 2026-12-24). Owner dispatch `uve-shadow.yml` sau khi có flaky policy cho các miss trên Windows. Không reclassify miss bằng tay.
4. **Holdout độc lập:** cần một bộ nhãn mới do người khác viết trước khi tuyên bố recall cho production.

## Những gì chưa chứng minh được

- **Tính đầy đủ của tập lỗi** cho từng thay đổi: chưa chạy full suite riêng cho mỗi case, và discovery bị giới hạn 30 file.
  - Với các thay đổi UVE chọn toàn bộ thì không ảnh hưởng.
  - Với 13 thay đổi native-impact có chọn lọc, recall 19/19 chỉ là cận trên.
- **Holdout độc lập:** không có. 29 case đã biết từ trước. 9 case `paired-new` do cùng tác giả viết nhãn.
- **Các platform khác** (linux, win32): chưa đo. Gate đang đóng vì có miss trên platform khác, và benchmark này không tái hiện miss đó.
- **p95 sản xuất:** chỉ có 8 lần đo trên 1 host darwin-arm64, nên p95 = max. Linux/Windows chưa đo.
- **Gate mở:** chi phí khi chỉ chạy tập required mới là ước tính từ thời gian từng file của lần chạy tham chiếu, chưa đo trực tiếp.
