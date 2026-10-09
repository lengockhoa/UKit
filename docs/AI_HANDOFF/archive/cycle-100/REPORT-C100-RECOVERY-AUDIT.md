# REPORT-C100-RECOVERY-AUDIT — 2026-10-09

Status: **REPORT ONLY — chờ duyệt.** Không source change, không version bump, không merge, không push, không xóa dữ liệu, không đụng release đã phát hành trong lượt này.

Label: OBSERVED = đã xác thực trực tiếp lần này · HYPOTHESIS = chưa tái hiện/chưa chứng minh · UNKNOWN = chưa có dữ liệu.

---

## Phần 1 — Chốt post-release validation v3.4.27

### 1.1 Parity 3 nguồn — PASS (OBSERVED, kiểm tra trực tiếp 2026-10-09)

| Nguồn | Giá trị | Kết quả |
|---|---|---|
| npm registry | `@ngockhoale/ukit` version `3.4.27`, dist-tag latest `3.4.27` | PASS |
| GitHub Release | `UKit v3.4.27` (Latest, tag `v3.4.27`) | PASS |
| Git tag | `v3.4.27` → commit `aa67638e` ("release: 3.4.27 — stop-gate evidence loop hardening and linked-worktree isolation") | PASS |
| `package.json` **bên trong tag** | `3.4.27` | PASS |

→ **Release v3.4.27 = SHIPPED, hoàn chỉnh theo chuỗi Git → GitHub Release → npm.** Không còn bước publish nào treo. Phần còn lại của báo cáo **không thay đổi** kết luận này.

### 1.2 Local main mất nội dung release line — FAIL (OBSERVED), không ảnh hưởng artifact đã phát hành

Diff `v3.4.27..main` (28 commit C100 chưa push) cho thấy ngoài addition của C100, main **bị lùi về trạng thái trước release line**:

- **9 file bị xóa** (toàn bộ là nội dung 3.4.25–3.4.27): `scripts/dev/worktree-preflight.mjs`, `tests/scripts/worktreePreflight.test.js`, `tests/hooks/{bashMutationEvidence, executionLedgerReleaseVerify, hookChainJsonOutput, safePatchLinkedWorktree, safePatchWorktreeBackupIsolation, stopGateEvidenceScope, stopHookWorktreeIsolation}.test.js`.
- **Revert nội dung (M)**: `package.json` 3.4.27→**3.4.24** + mất script entry `worktree:preflight`; `CHANGELOG.md` −31 dòng (mất mục 3.4.25/3.4.26/3.4.27); `docs/WORKLOG.md` −20 dòng (mất entry release); `manifests/documentation.yaml` −13; cap artifact trong `tests/integration/packageArtifact.test.js` lùi 3.220.000→3.170.000; runtime `template_project/.claude/ukit/runtime/{hook-chain-runner (+/−74), safe-patch-core (−71), stop-coordinator (±25), execution-ledger, handoff-intent}` + `src/core/docContracts.js` + hooks `auto-allow-bash.sh`/`handoff-resume.sh` + `pre-edit-backup.mjs`/`post-edit-verify.mjs` lệch so với tag.
- **Artifact đã phát hành nguyên vẹn** — hư hỏng nằm ở main cục bộ (ahead 28, chưa push). `origin/main` = `451ca777` (C99, 17:42 ngày 08/10) — quan hệ topology origin↔release line chưa rõ (committer date trái ngược thứ tự lịch sử, nghi vấn rebase/force-push đã xảy ra trên origin) → **UNKNOWN, forensic ở MB-0; cấm push đến khi làm rõ**.
- Cơ chế revert (HYPOTHESIS): các task branch C100 gốc từ `658d408c` (19:23 ngày 08/10 — trước release line 01:34 ngày 09/10); 6 land merges đã áp cây cũ lên main. Đã xác nhận: không commit thường nào trong 28 commit chạm 9 file bị xóa. Merge/rebase cụ thể nào gây xoá → forensic MB-1.
- Test targeted trên main hiện tại (đo 06:56, 2026-10-09): 8 file / 74 test — **73 PASS / 1 FAIL**. FAIL duy nhất = `packageArtifact` size 3.208.233 > cap-reverted 3.170.000 → **triệu chứng revert** (cap 3.220.000 đã phát hành kèm đo đạc trong release line; giữ nguyên cap đó khi phục hồi — không nâng cap, không hạ gate). Suite c100 6/6 file xanh; `stopHookInterruption` xanh.

### 1.3 NODE_TLS_REJECT_UNAUTHORIZED=0 — security issue cấu hình, USER xử lý

- Đã ghi nhận là configuration security issue. **Không tự sửa bất kỳ settings nào.**
- Đã soát (không thấy biến): session env hiện tại, `~/.zshrc`/`~/.zprofile`/`~/.zshenv`, `.claude/settings.json` + `.claude/settings.local.json` (repo), `~/.claude/settings.json` + `.claude/settings.local.json` (host), `.ukit/storage/config.json` → nguồn nằm ngoài các vị trí này (launchctl / IDE / tool khác) — **UNKNOWN origin**.
- Bằng chứng nó từng bật trong quá trình verify: `docs/AI_HANDOFF/benchmark/C97-release-readiness.json:7` dùng workaround `env -u NODE_TLS_REJECT_UNAUTHORIZED` cho npm; tee logs `b-tmp-ukit-iso-validate-*` cũng nhắc biến này.
- Rủi ro: tắt TLS verify toàn cục → MITM cho npm/HTTPS. Đề nghị user tự定位 và gỡ. UKit không được set/unset biến này trong code hay hook.

### 1.4 User Layer test contamination + registry growth — BACKLOG P1

- Ghi nhận theo owner; **không xóa/sửa dữ liệu** trong lượt này.
- Containment đề xuất (thực hiện sau duyệt): cô lập User Layer tests khỏi storage dùng chung (tmp `UKIT_HOME`/`HOME` per-run) để test không ghi vào registry thật.
- Bằng chứng registry/worktree growth (OBSERVED): 19 worktree `.claude/worktrees/agent-*` (C97 và trước đó) + 5 worktree release/fix (`ukit-rel-3.4.25`, `ukit-fix-evidence`, `UKit-integration`, `UKit-micro`, `UKit-stopgate` @ chính tag 3.4.27) + 2 worktree C100 (`task-c100-006/007`). Dọn dẹp = destructive → **đề xuất, chờ user duyệt**, không tự xóa.

### 1.5 Hook-chain decision-output edge case — HYPOTHESIS, chưa được gọi là regression

- Chưa tái hiện trên hook thật → chỉ xếp loại giả thuyết.
- Lý do quan sát hiện không kết luận được: `hook-chain-runner.mjs` trên main đang lệch ±74 dòng vs tag (mảnh revert 1.2) — chạy thử trên main bây giờ không phản ánh released 3.4.27.
- Kế hoạch (repro-first, thuộc MB-5): dựng fixture tái hiện edge case trên **hook chain thật của runtime đã phát hành** (hoặc main đã phục hồi MB-1); chỉ khi RED tái được trên code released mới xếp là regression và mới có fix task.

### 1.6 Tổng hợp PASS / chưa kiểm chứng

| Hạng mục | Trạng thái |
|---|---|
| Release parity (npm / GH Release / tag / package.json@tag) | **PASS — OBSERVED** |
| Artifact v3.4.27 trên npm | **PASS — OBSERVED** (nguyên vẹn) |
| Local main so với tag v3.4.27 | **FAIL** — mất nội dung release line (1.2) |
| Targeted tests trên main (74 test) | 73 PASS / 1 FAIL (artifact cap — triệu chứng revert) |
| Full consolidated suite trên main sau merges | **CHƯA KIỂM CHỨNG** (lần green đầy đủ gần nhất: thời C97/v3.4.22) |
| Quan hệ origin/main ↔ release line | **UNKNOWN** — forensic MB-0; cấm push đến khi rõ |
| Gỡ NODE_TLS | **USER ACTION — pending** |
| User Layer contamination root cause | BACKLOG P1 — chưa điều trị |
| Hook-chain decision-output edge case | **HYPOTHESIS** — chưa tái hiện |

---

## Phần 2 — C100 Recovery Audit (chỉ đọc local main)

### 2.1 Phạm vi

- Chỉ đánh giá 28 commit C100 trong local main (`1da72d5d` plan → tip `13c2483c`) + 2 branch worktree `handoff/task-c100-006/007`. Không merge, không resume, không push.
- Deliverable dự kiến của C100: `docs/analysis/SUBAGENT-COST-C100-VALIDATION.md` — **CHƯA tồn tại** (ExitPredicate chưa thỏa).

### 2.2 So sánh với nền tảng v3.4.27

- C100 đúng phạm vi "analysis only": additions = `scripts/audit/c100/` ×4 extractor, `tests/scripts/c100/` ×6 test file, `docs/analysis/c100/` ×7 (JSON ~35k dòng + 2 fragment md), 11 task docs, handoff docs (PLAN/SPEC/INDEX/RUN/ACTIVE).
- **Không có thay đổi src/runtime thuộc scope C100** — toàn bộ lệch runtime vs tag là hư hỏng revert (mục 1.2), không phải sản phẩm C100. Phân tách này là cơ sở của MB-1.

### 2.3 Đã hoàn thành / thiếu verification / xung đột

- **Hoàn thành (đã merge, suite green):** TASK-001 usage-provenance, 002 trees/lifetimes, 003 implementer attribution, 010 attribution-gap, 004 frag-A+D, 005 frag-B+C. INDEX đang `pending_review` cho cả 6.
- **In-flight UNMERGED (worktree, clean, suite green):** 006 (`94006da9`, 3 commit, suite 53/53, frag-lifetime) · 007 (`0105229b`, 2 commit, suite 55/55, frag-E+F). Merge-base cả hai = `658d408c` (trước release line) → **merge thẳng sẽ tái diễn revert** — bắt buộc rebase/land base-relative onto repaired main.
- **Chưa bắt đầu:** 008 (assembly — bị chặn bởi 006, 007, 011), 009 (consistency checker), 011 (user pause: "do NOT spawn 011 until user lifts pause").
- **Thiếu verification:** independent review cho 6 task landed; full consolidated suite sau merges; artifact gate đang FAIL (triệu chứng revert).
- **Xung đột:** mục 1.2 — repair main trước, merge 006/007 sau. RUN.md hiện trạng (Phase I3, pause) giữ nguyên trong lượt này.

### 2.4 Micro-batches đề xuất (độc lập, có regression tests, rollback được)

Mỗi MB chạy trên nhánh riêng từ repaired main; rollback = bỏ nhánh; không MB nào đụng artifact đã phát hành; không MB nào hạ gate.

| MB | Nội dung | Regression tests / exit criteria |
|---|---|---|
| **MB-0** | Freeze baseline: anchor branch `recovery/c100-baseline` @ `13c2483c`; chốt metrics (mục 2.5); forensic chính xác cơ chế revert (log -m per file, thứ tự merge, xác định merge phạm tội, làm rõ origin/main vs release line) | Output: bản đồ hunk cần phục hồi + quyết định an toàn cho push. Không đổi source |
| **MB-1** | Phục hồi nội dung release line trên main (hunk-level từ tag `v3.4.27`, giữ nguyên C100 additions): 9 file bị xóa + `package.json` 3.4.27 + script entry + CHANGELOG/WORKLOG + manifests + cap 3.220.000 + các runtime/test file M | Exit: `git diff v3.4.27 main --name-status` chỉ còn file C100-legit; 9 file test restored xanh; **guard test mới**: (a) chặn package.json lùi version, (b) land/copy-back không được xóa file có ở HEAD mà branch không có; targeted suite 100% xanh; `release:verify` chạy đúng 1 lần |
| **MB-2** | Independent review 6 task landed (reviewer model khác executor, theo RULES.md); cập nhật INDEX verdicts | Exit: verdict cho 001–005, 010 |
| **MB-3** | Rebase + land 006, 007 onto repaired main (base-relative); chạy lại suite c100 trên main sau merge; INDEX/RUN cập nhật | Exit: frag-lifetime + frag-E+F trên main, suite green; dọn 2 task worktree sau khi user duyệt xóa |
| **MB-4** | (Sau khi user gỡ pause 011) 011 fragment → 008 assembly (`SUBAGENT-COST-C100-VALIDATION.md`) → 009 consistency pass → cycle close/archive | Exit: ExitPredicate RUN.md thỏa (index all-done, git clean, file tồn tại) |
| **MB-5** | Lanes P1 song song, không chặn: TLS (user tự xử lý) · User Layer contamination containment (test isolation) · worktree/registry policy + đề xuất dọn 19 agent worktrees (chờ duyệt) · hook-chain edge-case repro-first task | Mỗi lane có task/test riêng; không đụng dữ liệu thật khi chưa duyệt |

Thứ tự đề xuất: **MB-0 → MB-1 → (MB-2 ∥ MB-3) → MB-4; MB-5 song song mọi lúc.**

### 2.5 Baseline đo token / latency / chất lượng

- **Latency:** targeted suite 8 file / 74 test = **17.58s** (đo 06:56 2026-10-09, máy này). Full suite re-baseline ở MB-1 (mốc cũ 478s / 7.446 test @ v3.4.22 — đã stale). Hook elapsed đo từ execution-ledger sẵn có.
- **Token:** ledger pipeline `.ukit` (executor report per task); đối chiếu chéo bằng chính extractor C100 (usage-provenance, implementer attribution).
- **Chất lượng:** số test (74 targeted hiện tại; full chốt lại ở MB-1), review verdicts, artifact cap **3.220.000 giữ nguyên** (chỉ nâng khi có đo đạc mới + duyệt), parity script `scripts/release/verify-release.mjs`.
- Nguyên tắc: mọi tuyên bố hiệu suất phải kèm measured evidence; **không giảm UKit Core, security, quality gates, review, correctness** — quality > speed > token.

---

## Phần 3 — Chờ duyệt

1. Duyệt chạy **MB-0 → MB-1** (phục hồi main về nội dung release line, giữ C100 additions)?
2. Duyệt **MB-2 review** chạy song song MB-3?
3. **TASK-C100-011**: gỡ pause khi nào?
4. Phần user tự xử lý: gỡ `NODE_TLS_REJECT_UNAUTHORIZED=0` khỏi môi trường; duyệt (hoặc từ chối) việc dọn worktree cũ ở MB-5.
