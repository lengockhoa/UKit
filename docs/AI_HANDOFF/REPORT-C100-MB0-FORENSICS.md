# REPORT-C100-MB0-FORENSICS — 2026-10-09

MB-0: Git Topology Forensics + C100 Baseline. **Đã thực hiện trong giới hạn:** chỉ đọc git/source; duy nhất file báo cáo này được tạo; `RUN.md`/`STATUS.md` uncommitted giữ nguyên; không checkout/reset/merge/cherry-pick trên main; không push/publish; không resume C100; không chạy lại release tests; không đụng worktree.

Label: OBSERVED = lệnh git đã chạy và đọc kết quả trực tiếp · HYPOTHESIS · UNKNOWN.

---

## A. Git topology đã xác minh (toàn bộ OBSERVED)

### A.1 Ma trận ancestry

| Kiểm tra (`git merge-base --is-ancestor`) | Kết quả |
|---|---|
| v3.4.24 → main | **IS ancestor** (C98 làm trên main) |
| v3.4.25 → main | **NOT ancestor** |
| v3.4.26 → main | **NOT ancestor** |
| v3.4.27 (`aa67638e`) → main | **NOT ancestor** |
| `451ca777` (origin/main) → main | IS ancestor (main ahead đúng 28 commit C100) |
| `451ca777` → v3.4.27 | IS ancestor (cả 3 release mọc từ origin/main) |

- `git merge-base main v3.4.27` = **`451ca777`** ("C99: regression test for check-doc symlink entry guard") — điểm fork duy nhất.
- `git rev-list --left-right --count main...v3.4.27` = **28 | 23** — 28 commit C100 (main-side), 23 commit release (release-side), chia sẻ đúng đến `451ca777`.
- Tags chứa `451ca777`: v3.4.25, v3.4.26, v3.4.27. Branch chứa release tip `aa67638e`: chỉ `fix/stop-gate-evidence-loop` (local) + `origin/release/3.4.27` — **main và origin/main KHÔNG chứa**.

### A.2 Chuỗi release (độc lập với main)

```
451ca777 (origin/main, fork point)
   └─ 923e5dc5 fix: stop-hook interruption  ← cherry-pick của 13c2483c
      ─ 88b373dd → dee34629 (release: 3.4.25) → 07f1999f = tag v3.4.25
         └─ 8a7c156e → fa02b9f7 → … → df6e8377 = tag v3.4.26
            └─ f40b10a5 → … 14 commit … → aa67638e = tag v3.4.27
```

- `fix/stop-evidence-3.4.26` @ `8236a08f` = branch 3.4.26 đi tiếp **sau** tag (1 commit docs/worklog 22:26) — vô hại, không nằm trên đường vào 3.4.27.
- Remote: `origin/main` = `451ca777`; `origin/release/3.4.25`, `origin/release/3.4.27`, `origin/fix/stop-evidence-3.4.26` tồn tại. Releases đi qua release branches + tags — **đúng như owner phát biểu**.

### A.3 Cherry-pick twin (bằng chứng quan trọng)

- Main-side `13c2483c` và release-side `923e5dc5` cùng message, cùng content:
  `git diff 923e5dc5 13c2483c -- template_project/.claude/ukit/runtime/stop-coordinator.mjs` = **rỗng**;
  `git diff 923e5dc5 13c2483c -- tests/hooks/stopHookInterruption.test.js` = **rỗng**.
  → Fix P0 3.4.25 đã có sẵn trên main (bản gốc 19:55); release mang bản sao.

## B. Kết luận: BRANCH_DIVERGENCE + MISSING_INTEGRATION — KHÔNG phải TRUE_REGRESSION

- **Bản sửa trước đây SAI ở mục 1.2** (REPORT-C100-RECOVERY-AUDIT.md): không có "revert", không có merge gây mất nội dung. 9 file "bị xóa" thực chất **chưa từng tồn tại trên main** (chỉ được tạo trên release line); `package.json` 3.4.24 trên main = **chưa từng được bump trên main**; cap 3,170,000 = **bản raise chưa từng integrate**. Báo cáo cũ được giữ nguyên theo giới hạn MB-0; báo cáo này **thay thế mục 1.2/1.6** của báo cáo đó.
- Phân loại: toàn bộ khác biệt giữa main và v3.4.27 = **BRANCH_DIVERGENCE** (2 dòng phát triển độc lập từ `451ca777`); phần release-side chưa có trên main = **MISSING_INTEGRATION** (bản đã phát hành chưa tích hợp vào nhánh C100).
- **TRUE_REGRESSION = 0.** Không có chức năng nào từng tồn tại rồi bị hỏng.
- UNKNOWN còn lại (không ảnh hưởng phân loại): edge case hook-chain (vẫn HYPOTHESIS, tái hiện sau integration).

## C. Thay đổi C100 có thể tái sử dụng

| Nhóm | Trạng thái |
|---|---|
| 001 usage-provenance · 002 trees/lifetimes · 003 implementer attribution · 010 attribution-gap · 004 frag-A+D · 005 frag-B+C | Đã trên main; RED→GREEN milestone commits đầy đủ (8/8, 9/9, 39/39 test); INDEX = `pending_review` → **chưa có independent review** |
| 006 (`handoff/task-c100-006` @ `94006da9`) | Worktree clean; RED→GREEN 7/7; suite 53/53; chỉ đụng 3 file riêng (task doc, frag-lifetime.md, fragLifetime.test.js) → **tái sử dụng 100%, zero conflict** |
| 007 (`handoff/task-c100-007` @ `0105229b`) | Worktree clean; RED→GREEN; suite 55/55; chỉ đụng 3 file riêng → **tái sử dụng 100%, zero conflict** |
| 008 assembly · 009 consistency · 011 (user pause) | Chưa bắt đầu; deliverable `SUBAGENT-COST-C100-VALIDATION.md` chưa tồn tại (ExitPredicate chưa thỏa) |
| 35 file C100-side | Toàn bộ analysis-only (4 extractor `scripts/audit/c100/`, 6 test file, JSON data, task/handoff docs) — **không đụng src/runtime** |

Thiếu bằng chứng chất lượng: independent review 6 task landed; 1 lần full suite trên kết quả integration; verdicts vào INDEX.

## D. Thay đổi v3.4.27 phải giữ nguyên (31 file release-side, OBSERVED)

- **Package/docs/cap (4 M):** `package.json` 3.4.27; `CHANGELOG.md` (+3.4.25–27); `docs/WORKLOG.md` (entry release); `manifests/documentation.yaml`.
- **Cap artifact:** 3,170,000 do `56dd62ae` (release 3.4.23 — shared history) đặt; **3,220,000 do `07f1999f` (tip v3.4.25, release-only)** đặt, kèm đo đạc: origin/main đã pack **3,180,952 > 3,170,000 TRƯỚC C100** → gate FAIL trên main không phải do C100 gây ra chủ yếu.
- **Runtime/hooks (10 M):** stop-coordinator (twin + 3.4.27 cursor scoping `df6940c5`), hook-chain-runner (multi-doc coalescing `5ba9a2e8`), safe-patch-core, execution-ledger (Bash write evidence + release:verify receipt), handoff-intent, auto-allow-bash (journal + lock `1b02d816`), handoff-resume, pre-edit-backup, post-edit-verify, `src/core/docContracts.js`.
- **Tests (9 A + 6 M):** bashMutationEvidence, executionLedgerReleaseVerify, hookChainJsonOutput, safePatchLinkedWorktree, safePatchWorktreeBackupIsolation, stopGateEvidenceScope, stopHookWorktreeIsolation, stopHookInterruption (twin), worktreePreflight + sửa trên 6 file test sẵn có; `scripts/dev/worktree-preflight.mjs`.

## E. Rủi ro và conflicts

- **Mặt cắt xung đột = đúng 2 file** (giao của 35 file C100-side × 31 file release-side): `stop-coordinator.mjs` + `stopHookInterruption.test.js` — cả hai là identical-change trên 2 nhánh (twin, empty diff) → git 3-way tự resolve sạch; kết quả dự kiến = phiên bản release (superset, có thêm `df6940c5`).
- Merge dự kiến **0 conflict**; mọi file còn lại chỉ đổi trên một phía.
- Rủi ro vận hành: (1) lần đầu main chứa runtime 3.4.25–27 → cần đúng 1 lần full gate sau merge; (2) hook-chain edge case phải tái kiểm trên runtime sau integration; (3) `RUN.md`/`STATUS.md` uncommitted — giữ nguyên, quyết định commit/stash thuộc user; (4) push sau integration là fast-forward + 1 merge commit, không rewrite — nhưng vẫn chờ duyệt; (5) cap 3,220,000 giữ nguyên — không chỉnh threshold để "làm PASS".

## F. Baseline đã đo (OBSERVED trừ khi ghi chú)

| Metric | Giá trị | Ghi chú |
|---|---|---|
| Targeted tests (main hiện tại) | 8 file / 74 test: **73 pass / 1 FAIL**, 17.58s | FAIL duy nhất = artifact cap (MISSING_INTEGRATION symptom); c100 6/6 file xanh; stopHookInterruption xanh |
| Artifact size (main) | **3,208,233 B** | vs cap-main 3,170,000 (FAIL) vs cap-released **3,220,000 (PASS, dư 11,767 B)**; fork-point baseline 3,180,952 B (ghi trong `07f1999f`) |
| C100 đóng góp packed | ≈ +27,281 B | 4 extractor `scripts/audit/c100/`; JSON `docs/analysis/` không vào package (`files` field) |
| Hook latency | exec-ledger tồn tại: **204 entries** tại `.ukit/storage/cache/exec-ledger/` | Trích xuất per-hook elapsed = đầu MB-1 (schema entry chưa khớp grep nhanh) |
| Token/cost | Dữ liệu thật sẵn sàng: `usage-provenance.json` (stats/byModel/byAgentType), `subagent-cost-report.json` (window/metrics/headline) | Đối chiếu khi tổng hợp MB-4 |
| Chất lượng | 6 task landed chưa review; 006/007 suite xanh trên base riêng | Review gates = MB-2 |

## G. Kế hoạch MB-1 đề xuất (CHƯA được duyệt — không thực hiện)

**Phương án khuyến nghị — merge hai chiều, bảo toàn cả hai lịch sử:**
1. Anchor: `git branch recovery/pre-mb1 13c2483c` (rollback point).
2. Trên nhánh integration `integration/c100-recovery` (từ main): `git merge v3.4.27` — kỳ vọng clean; nếu 2 file twin hỏi → giữ phía release (superset).
3. Verify: targeted suites (c100 + hooks + packageArtifact) → kỳ vọng ~100+ test **toàn xanh, kể cả artifact gate ở cap 3,220,000**; `git diff v3.4.27 integration/c100-recovery --name-status` = chỉ đúng 33 file C100; **1 lần duy nhất** `yarn release:verify`.
4. Regression test mới (1 cái, nhỏ): consistency test `package.json version == heading CHANGELOG mới nhất` — chặn drift 3.4.24 kiểu này; (optional, backlog): land/copy-back guard.
5. Sau khi user duyệt kết quả: fast-forward main; mới đến MB-3 (rebase 006/007 — zero overlap nên sạch) và MB-2 review song song.
6. Rollback: xóa nhánh integration; main không bao giờ di chuyển giữa chừng; released refs (tags/GH/npm) không bị đụng — verify `git rev-parse v3.4.27` trước/sau.

Phương án thay thế: branch mới từ v3.4.27 + cherry-pick ~15 commit phi-merge của C100 (kết quả tree tương đương, nhiều bước hơn, mất topology land-merge) — chỉ chọn nếu owner muốn main = release-tip + C100 phẳng.

**Điều kiện dừng khẩn trong MB-1:** conflict ở bất kỳ file nào ngoài 2 file twin; bất kỳ test nào FAIL sau merge; bất kỳ thay đổi nào vào tag/release refs → abort, báo cáo, giữ anchor.

## H. Điều kiện PASS/FAIL để được phép chạy MB-1

**PASS (tất cả phải đạt — đã xác minh trong MB-0):**
1. Topology = divergence chứng minh bằng ancestry (mục A) — đã đạt.
2. Giao sự cố = 2 file, đã chứng minh identical twin — đã đạt.
3. Mọi kết luận không phụ thuộc假设 chưa kiểm chứng — đạt (edge case hook-chain tách riêng).
4. Working tree preserved; không worktree bị đụng — đạt (`git status` trước = sau + 2 file báo cáo).
5. Owner chấp nhận phân loại **BRANCH_DIVERGENCE / MISSING_INTEGRATION** và phương án merge hai chiều — **CHỜ OWNER**.

**FAIL (bất kỳ mục nào ⇒ không chạy MB-1):** owner không chấp nhận phân loại; muốn phương án cherry-pick phẳng; muốn xử lý 006/007 trước integration; muốn chạy thêm forensic nào đó trước.

---

**Căn với mục tiêu cuối cùng:** integration xong (MB-1) mới đo được baseline thật của C100 trên nền 3.4.27; các kết luận token/latency/hiệu quả orchestrator của C100 (MB-4) sẽ đứng trên nền đã integrate, không giảm quality gates hay UKit Core safeguards.

**Dừng tại đây — chờ duyệt MB-1.**
