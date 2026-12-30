# Handoff Rules

## Token Budget (MANDATORY)

- **Combined handoff reads must stay under 200 lines per request.**
- Read order: `ACTIVE.md` (if needed) → `INDEX.md` (scan tasks) → single `tasks/TASK-xxx.md` (implement one task).
- Do NOT read `RULES.md` every request — only when you need flow clarification.
- Do NOT read multiple task files in one request.
- If ACTIVE.md + INDEX.md + task file would exceed budget, read only the task file.
- If a state file exceeds the working context budget, read bounded sections and checkpoint/split work without discarding records. Context pressure never authorizes `clear handoff`, archive, or loss of requirements.

## How Human Submits Ideas

- Natural language is enough: `ukit:handoff`, `gom ý tưởng`, `chia task`, `đưa vào handoff`.
- If request is already a concrete task (clear file/logic/output, small enough to do now), bypass handoff and execute directly.
- If request is broad/ambiguous/multi-step, use handoff.

## Hard rule — All work stays in `docs/AI_HANDOFF/`

Mọi giao tiếp giữa các AI trong handoff CHỈ qua file dưới `docs/AI_HANDOFF/`:

- `SPEC.md` — spec chi tiết (15 section, viết ở handoff-create trước PLAN tasks). Executor implement theo SPEC + task file, không theo prompt thô.
- `PLAN.md` — brainstorm + Test Plan tổng (Phase 1).
- `INDEX.md` — bảng task + status (mọi phase đọc/ghi).
- `tasks/TASK-xxx.md` — nơi sống của từng task: Goal + Test Cases + Verification + Executor Report + Reviewer Verdict + **Discussion thread**.
- `ACTIVE.md` — snapshot cycle hiện tại.
- `RUN.md` — run cursor của `/ukit:handoff-fullstack`; `Phase:` ≠ `done`/`blocked` với `Paused: no` và session thuộc ownership = run còn sống; executor chạy tiếp bước `Next:`. UKit v4 không chặn Stop — kết thúc lượt không phải completion, cursor giữ nguyên để resume. `Paused: yes` dừng dispatch mới nhưng không mint completion.
- `ARCHIVE/` — completed-only history; new cycles archive to `ARCHIVE/cycle-NN/`; legacy history is read from lowercase `archive/` (read-only provenance). Active scans exclude both.
- `SOURCE.md` / `NOTES.md` / `LEDGER.md` — durable owner source, classified decisions/rationale and requirement coverage; `queued/` holds preserved plans, not permission to execute them.

**Cấm**: AI gửi câu hỏi/comment qua chat tool khác, qua commit message, hay qua file ngoài thư mục này. Lý do: cross-tool/cross-subagent chỉ đồng bộ được qua file. AI nào không đọc folder này = không tham gia handoff.

### Discussion thread (AI-to-AI comments)

Khi cần hỏi-lại / push-back / gợi ý cho phase khác, AI ghi vào `## Discussion` của task file (template ở `tasks/_TEMPLATE.md`). Format:

```
### <YYYY-MM-DD> · <role: planner|executor|reviewer> · <tool/model>
<nội dung — gửi @planner / @executor / @reviewer nếu có người nhận>
```

Phase kế tiếp PHẢI đọc Discussion trước khi tiếp tục — coi như inbox.

## Autonomy Model — hỏi một lần, chạy tới hết

Handoff được thiết kế để chạy **không cần người ngồi canh**. Config: `.ukit/storage/config.json` → `handoff.autonomy`.

**Cửa sổ hỏi duy nhất là lúc plan.** `/ukit:handoff-create` (và bước P0 của `/ukit:handoff-fullstack`) gom mọi câu hỏi vào **một** lần `AskUserQuestion` rồi đóng cửa sổ. Câu trả lời ghi nguyên văn vào `PLAN.md §1` — các phase sau coi đó là lời của người dùng và không hỏi lại.

Từ sau đó, mọi ngã ba đều có cách giải quyết tự động:

| Tình huống | Xử lý tự động |
|-----------|---------------|
| Scope nhiều subsystem | tách module, plan module 1, queue phần còn lại vào `INDEX.md` |
| Plan review còn `Issues Found` sau 2 vòng | repair/replan rồi fresh independent escalation review; không tự Approved, affected tasks chưa ready |
| 2 task cùng wave đụng 1 file | đẩy task sau xuống wave kế (thêm dependency) |
| Working tree bẩn | KHÔNG blanket-commit và KHÔNG unstage/revert thay đổi không thuộc run. Chỉ commit checkpoint cho file thuộc scope đang chạy; file không liên quan giữ nguyên, ghi vào RUN/Discussion, rồi chạy tiếp |
| Reviewer trả `changes_requested`/`critical_block` | vào vòng auto-fix, tối đa 2 vòng |
| Task vẫn fail sau 2 vòng fix | đổi strategy, investigate/replan và tiếp tục independent tasks; local failure không phải external blocked |

Chỉ cần user-only action khi thật sự thiếu quyền/credential, service/network ngoài repo không hoạt động, hoặc requirement conflict thật cần owner quyết định. Test/lint/review/plan failures đi vào FIX (bounded strategies), không giả external blocker; vẫn hoàn tất independent in-scope work trước khi báo.

**Quality gate không bị nới.** Bỏ chỗ *hỏi người*, không bỏ chỗ *kiểm tra*: TDD RED→GREEN vẫn bắt buộc, reviewer vẫn phải khác model executor, vẫn re-run Verification Commands, vẫn cấm claim DONE khi chưa có PASS tươi.

### Run cursor — `RUN.md`

Mỗi command ghi lại `docs/AI_HANDOFF/RUN.md` sau **mỗi bước**:

```
Command: <handoff-fullstack|handoff-implement|handoff-review>
Goal: <1 câu>
Base: <branch>
Phase: <phase hiện tại | done>
Cursor: wave <N> batch <M> — <vừa xong cái gì>
Next: <bước kế tiếp chính xác>
```

`Phase:` khác `done` = có run đang dở. Command được gọi lại sẽ **chạy tiếp từ cursor**, không plan lại, không hỏi. Hook `SessionStart` (`handoff-resume.sh`) chỉ inject lệnh chạy tiếp khi `Phase:` ≠ `done`/`blocked`, `Paused: no` và session thuộc ownership (resume marker sau compact/resume, hoặc `/ukit:handoff-fullstack` tường minh). Session startup/clear mới chỉ nhận ghi chú, không bị inject. Compact giữa run không làm mất cursor vì RUN.md nằm trên đĩa.

### Context: không bao giờ dừng giữa nhiệm vụ

- Subagent ghi **full log vào task file trên đĩa**, chỉ trả về orchestrator ≤10 dòng (executor) / ≤6 dòng (reviewer). Paste log ngược lại orchestrator là nguyên nhân số 1 làm run chết vì hết context.
- Hết mỗi wave: commit, ghi cursor, **collapse** wave đó còn 1 dòng/task trong bộ nhớ làm việc, rồi chạy tiếp.
- Không bao giờ dừng run để xin `/compact` hay session mới: state đã nằm hết ở git + `INDEX.md` + `RUN.md`, host tự auto-compact và run chạy tiếp từ disk. Tối đa một dòng cuối report nói `/compact` là nên làm nếu context vẫn cao sau compaction.
- Context tiers do UKit sở hữu, không phụ thuộc context window của model (`compact.bestTokens/okTokens/mandatoryTokens/stopTokens` = 150k/180k/210k/240k; khoá cũ `tokenThreshold` → `bestTokens`, `hardCapTokens` → `stopTokens` và thắng khoá mới): <150k xanh (im lặng) · 150–180k vàng (nhắc 1 dòng) · 180–210k cam BẮT BUỘC (hạ cánh việc đang làm, ghi phần còn lại vào `docs/STATUS.md`, giao việc rộng cho subagent, không mở việc mới inline) · 210–240k đỏ (vượt vạch bắt buộc, persist ngay) · ≥240k STOP: `context-hardcap-gate` chặn (exit 2) việc mới trừ ghi state ra đĩa (`docs/STATUS.md`, `docs/AI_HANDOFF/**`, `.ukit/**`). Không bao giờ yêu cầu người dùng chạy `/compact`: compaction luôn tự động, host auto-compact rồi UKit khôi phục việc (`RUN.md`/`docs/STATUS.md`).
- Không hook nào gọi được `/compact` — đó là lệnh client-only. Settings render `env.CLAUDE_CODE_AUTO_COMPACT_WINDOW` = `compact.hostAutoCompactTokens` (220000; Claude Code trừ buffer tóm tắt nên nén thực tế quanh 187–220k) và `compaction.thresholdTokens` của omp = `compact.ompCompactionThresholdTokens` (200000), cả hai trong dải 180–240k và < `stopTokens`, nên **host tự auto-compact trước khi gate chặn**. `contextWindowTokens` khác 240000 thì các tier và số render cho host (số bạn chưa đổi) đổi theo tỉ lệ, lên hay xuống (chủ dự án đổi trong `.ukit/storage/config.json` rồi `ukit install`). Đường thường: auto-compact chạy → `handoff-resume.sh` replay cursor / resume intent và `reinject-context` dựng lại context → chạy tiếp, không cần người gõ gì.
- Bất biến: `hostAutoCompact < stopTokens`. Đảo thứ tự là deadlock: gate chặn tool trước → transcript ngừng lớn → ngưỡng auto-compact không bao giờ tới. `tests/core/autoCompactWindow.test.js` khóa bất biến này. Ngoại lệ: Claude Code có sàn 100k riêng, nên với window/stop <= 100k host có thể bằng hoặc vượt stop; ngưỡng omp luôn bị kẹp dưới stop.

### Git

- `handoff-implement`: **1 commit / wave**, không push. Mỗi wave revert độc lập được.
- `handoff-review` / `handoff-fullstack`: commit thêm mỗi vòng auto-fix, rồi **push 1 lần** ở cuối. Push không hỏi (`Bash(git push:*)` nằm trong `allow`); force-push vẫn bị `deny`.

## Handoff Flow (tool-agnostic, file-based state machine)

UKit handoff hoạt động qua **file state**. Anh tự chọn tool nào cho từng phase — Claude Code / Codex / omp / tool mới sau này — đều được. UKit chỉ care về **role của model**, không care tool.

3 phase × 3 role model:

- **Plan** — model mạnh nhất anh có (reasoning model). Có thể chạy ở bất kỳ tool nào hỗ trợ planning tốt.
- **Execute** — model rẻ-mà-vẫn-thông-minh (code model). Có thể là subagent code của omp, hay feature-implementer của Claude Code.
- **Review** — **MODEL KHÁC executor** (reasoning model thường tốt hơn). Có thể là tool khác, hoặc cùng tool nhưng subagent khác model.

Hai mô hình triển khai đều hợp lệ:
- **Cross-tool**: ví dụ Claude (plan) → Codex (execute) → Claude (review). Bridge qua file.
- **Same-tool different-subagent**: ví dụ omp:plan → omp:task → omp:code-reviewer, miễn 3 subagent dùng MODEL khác nhau ở role tương ứng.

Mỗi tool/subagent đọc cùng `INDEX.md` + `tasks/TASK-xxx.md` → chọn task theo `status` → cập nhật status khi xong.

> **Quan trọng — UKit không enforce model:** `handoff.executor.cheapSmartModelHint` và `handoff.reviewer.model` trong `.ukit/storage/config.json` chỉ là **nhãn** để anh biết MUỐN dùng gì. Tool nào dùng model nào là do anh chọn trong settings của tool đó. UKit enforce contract bằng cách bắt executor TỰ KHAI `EXECUTOR_MODEL` trong Executor Report; reviewer so với chính nó và refuse nếu trùng. Vì vậy nếu anh để cả executor-subagent và review-subagent đều dùng cùng model → reviewer sẽ tự refuse, không silent-pass.

### Status state machine

```
brainstorm ──[plan approved]──▶ ready ──[executor pick]──▶ in_progress
                                                              ├─[PASS]──▶ pending_review
                                                              └─[FAIL]──▶ in_progress (fix/replan, tối đa 2 strategy; `blocked` chỉ cho external blocker hoặc requirement conflict cần owner)
pending_review ──[reviewer]──▶ approved | approved_minor ──▶ done
                            ├▶ changes_requested ──[fix]──▶ in_progress
                            └▶ critical_block      ──[fix]──▶ in_progress
<any stuck state> ──[record không resume được]──▶ cancelled_superseded → TASK-xxx-R<n> mới
```

### Recovery — `cancelled_superseded` + `-R<n>`

Task ở `pending`, stale `in_progress`, hay `blocked` mà record không resume sạch được
(worktree mất, report mâu thuẫn, state invalid): **không bỏ lơi**. Đánh
`cancelled_superseded`, tạo `TASK-xxx-R1` (`-R2`, …) giữ nguyên spec references +
acceptance + verification, link `## Discussion` hai chiều, chạy task mới ngay trong
cycle hiện tại.

### Handoff-fullstack loop (autonomous)

`/ukit:handoff-fullstack` = create → implement → review → recovery → docs → archive,
chạy **đến khi không còn gì để làm**:

- Chỉ 2 output kết thúc hợp lệ: `HANDOFF FULLSTACK COMPLETE` hoặc
  `HANDOFF FULLSTACK BLOCKED`. Recap/checkpoint không phải điểm dừng — dùng form
  `CHECKPOINT — WORK CONTINUING` rồi làm tiếp ngay.
- Phase 0 chỉ nhận unfinished work trong scope owner giao, ghi ScopePlans/ScopeQueue và Authorization vào RUN. Không tự nhập HISTORY/ARCHIVE, `docs/TASKS.md`, plan ngoài scope hay unrelated WIP. Late independent creates nằm ngoài frozen scope; repair/replan cần để hoàn tất scope vẫn tiếp tục.
- Quiet-period: chỉ đóng run khi **frozen scope** (ScopePlans/ScopeQueue trong RUN) rỗng + `handoff.fullstack.quietScansRequired`
  (mặc định 2) scan liên tiếp trong scope đó không thấy việc mới. Lịch sử HISTORY/ARCHIVE và backlog ngoài scope không nằm trong quiet scan.
- Không còn Stop gate (UKit v4): Stop không bao giờ chặn hay yêu cầu thêm lượt. `RUN.md` `Phase:` ≠ `done`/`blocked`
  với `Paused: no` chỉ nghĩa là run còn mở; executor của session sở hữu chạy tiếp `Next:`. Session mới
  (startup/clear) chỉ nhận ghi chú; muốn nối run cũ thì chạy `/ukit:handoff-fullstack`.
- **Tách ý định — create CHỈ plan**: `/ukit:handoff-create` chỉ viết SPEC.md/PLAN.md/tasks, không sửa
  code sản phẩm, không gọi executor, không tự escalate sang implement; plan dài cứ queue ở `ready`
  chờ lệnh tường minh. Ý định handoff tính theo **lệnh gần nhất** trong transcript, chỉ từ structured
  evidence của đúng host: Claude Code (`<command-name>` tag), omp (`message` role user có dòng đầu là
  heading mở rộng `# /ukit:handoff-*`, và `custom_message` `ukit-hook-context`), Codex (`response_item`
  message `input_text`). Format transcript lạ → trả `null` (không đoán), nên caller giữ nguyên thế
  fail-closed. Kết quả: session vừa chạy create — kể cả khi trước đó từng chạy fullstack — có ý định hiện
  tại là *planning*, nên hook compact/resume không ép nó chạy lại `RUN.md` cũ.
  `/ukit:handoff-fullstack` gọi tường minh sẽ giành lại quyền sở hữu và resume việc đã queue; run đang
  implement được resume bởi hook compact/resume. Không đọc được transcript → nghiêng về resume (chỉ là
  ghi chú ngữ cảnh, không bao giờ chặn Stop), không release nhầm run thật.
- **Create không bao giờ ghi đè run sống**: `RUN.md` có `Phase:` ≠ `done`/`blocked` = run fullstack đang
  sống. `/ukit:handoff-create` lúc đó KHÔNG được chạm `RUN.md`/`INDEX.md`/`PLAN.md`/`SPEC.md`/`ACTIVE.md`/
  `tasks/TASK-*.md` — kể cả khi mọi task canonical đang `ready` (luật "re-run allowed" không áp dụng).
  Thay vào đó ghi plan mới vào **queued path** `docs/AI_HANDOFF/queued/<slug>/` (SPEC/PLAN/INDEX/HANDOFF
  + tasks/) như một blueprint ngủ đông, rồi báo đường dẫn. Chỉ khi human **tường minh** ra lệnh bỏ run
  mới được thay scope; `/ukit:handoff-clear` chỉ pause và giữ unfinished records, không cấp quyền ghi đè canonical. Executor không
  bao giờ được kích hoạt ở phase này; planner chỉ ghi dưới đúng một output root được chỉ định.
- **Không drop việc đã queue**: `/ukit:handoff-fullstack` P2 sweep các blueprint `queued/*/` — cycle mới
  kéo chúng vào `tasks/TASK-xxx.md` như mọi việc khác, hoặc ghi rõ lý do out-of-scope trong `PLAN.md §1/§2`.
  Resume (RUN.md đang sống) giữ nguyên blueprint cho cycle sau, không ghi đè.
- `handoff-clear` khi còn việc mở đặt `Paused: yes`, giữ actual phase/scope và recovery action; pause giải phóng continuation nhưng không mint completion.
- Phase F: docs sync (WORKLOG luôn; PROJECT/CODE_MAP/CHANGELOG khi đổi surface) →
  chỉ archive completed cycle vào `ARCHIVE/cycle-NN/` (khi `autoArchive=true`, không còn review/integration/release debt) → `Phase: done` →
  Final Report với marker.

### 4 Phases

**Phase 1 — Idea + Plan** (smart/reasoning model)
- Human submit ideas (natural language).
- AI ghi vào `PLAN.md`: §1 Intent, §2 Scope, §3 Approach, **§4 Test Plan (bắt buộc TDD-style)**, §5 Verification Commands, §6 Acceptance Criteria.
- Đây là **cửa sổ hỏi duy nhất** của cả pipeline: gom mọi câu hỏi vào 1 lần `AskUserQuestion` trước khi viết, ghi câu trả lời vào §1.
- Output: PLAN.md đầy đủ + Planner Self-Audit. Chạy standalone (`/ukit:handoff-create`) thì dừng ở đây chờ human xem; chạy trong `/ukit:handoff-fullstack` thì đi thẳng tiếp sang Phase 2 — plan review độc lập là gate thay cho human.

**Phase 2 — Create Tasks (TDD-embedded, MANDATORY)** (smart/reasoning model, thường cùng phase 1)
- Human approve plan → AI split `PLAN.md` sang nhiều `tasks/TASK-xxx.md`.
- **Mỗi TASK file BẮT BUỘC có Test Plan của riêng nó**, không chỉ trỏ về PLAN.md. Cụ thể:
  - `§ Test Cases`: bảng test (loại, tên test, expected) cho phần task này — happy + ≥2 edge case KHÁC loại nhau (vd null/empty + boundary/concurrent, không tính 2 case gần giống nhau) + regression (nếu fix bug).
  - `§ Test Files`: đường dẫn cụ thể file test sẽ tạo/sửa (ví dụ `tests/auth/login.test.js`).
  - `§ Verification Commands`: lệnh executor sẽ chạy để xác nhận PASS. Nếu project có sẵn lint/typecheck script → BẮT BUỘC liệt kê ở đây, không chỉ lệnh test. Project không có thì ghi rõ N/A, không được bỏ qua im lặng.
  - `§ Acceptance Criteria`: checklist.

#### Test selection (which tests the Verification Commands run)

Resolution order — exactly three steps, in this order. A task's Verification Commands MUST NOT default to the full suite:

1. Target File under `src/` or `scripts/` → read `.cache/index/tests-map.json` and take the `tests` array for that `sourceFile`.
2. Target File under `template_project/.claude/**` or `.claude/**` → `tests-map.json` has no coverage of these paths, so use the path convention: hooks → `tests/hooks/` + `tests/handoff/cycle*/`; manifest/settings → `tests/manifest/`; runtime `.mjs` mirrors → `tests/core/*Parity*` + `tests/index/`.
3. **Mandatory non-empty floor** — if steps 1–2 resolve to fewer than one test file, the task MUST fall back to the project's broadest declared test script: `test:release-core` where the project defines it (the UKit repo), otherwise its `test` script (`yarn test`, `npm test`, ...). An empty selection is never permitted. This floor is a fallback for a single task's narrowed selection, not a default — most tasks resolve via steps 1–2 and never reach it.

**Wave/cycle boundary regression net** — the three steps above narrow one task's Verification Commands only; they are not a substitute for full-suite coverage. The batched full suite (`node .claude/ukit/index/test-batches.mjs run`) plus any test lane the default suite excludes (in the UKit repo: `yarn test:handoff`, because `vitest.config.js` excludes `tests/handoff/**`) at each wave/cycle boundary MUST happen and is the regression net for every per-task narrowed selection made under this policy. `code-reviewer.md`'s "wave-boundary full `yarn test` ... is the regression net" sentence refers to this paragraph.

- Nếu split mà task nào không kèm được Test Cases + Test Files cụ thể → task đó chưa đủ `ready`, đánh `needs_breakdown`.
- Update `INDEX.md`: thêm row mỗi task với status `ready`.
- Đây là **điểm cắt cuối trước khi code chạy**: phase này xong, executor được phép pick. Trong `/ukit:handoff-fullstack`, gate ở đây là plan review độc lập (model mạnh, context riêng) chứ không phải human — vì người dùng đã chủ động chọn chạy one-shot.
- Mục tiêu: executor (cheap-smart model) đọc task file là biết NGAY test gì cần viết trước, KHÔNG phải tự suy diễn.

**Phase 3 — Implement + Test** (cheap-smart/code model)
- User: "execute next task" / "làm TASK-001" / "implement task 1".
- Executor đọc `INDEX.md` → pick `ready` task → đổi `in_progress` → **viết test trước → RED (paste output failing thật, không chỉ khai đã confirm) → implement → GREEN** → chạy Verification Commands fresh trong turn → append `## Executor Report` (gồm `EXECUTOR_TOOL`/`EXECUTOR_MODEL`/`EXECUTOR_SUBAGENT`/`RED_OUTPUT` + verification output) vào cuối task file → đổi status `pending_review`.
- KHÔNG được claim DONE nếu chưa có PASS fresh.

**Phase 4 — Review + Test** (reviewer model — KHÁC model executor)
- User: "review pending tasks" / "review TASK-001".
- Reviewer đọc INDEX → pick `pending_review` → đọc task file + diff → **so model với `EXECUTOR_MODEL`, refuse nếu trùng/unknown** → **re-run Verification Commands fresh** (không tin executor) → áp `code-review` skill → append `## Reviewer Verdict` vào task file (verdict + findings + reviewer model dùng) → đổi status:
  - `approved` / `approved_minor` → cho phép `done`.
  - `changes_requested` → executor phải fix Important → lặp Phase 3-4.
  - `critical_block` → executor PHẢI fix → lặp Phase 3-4.

Nếu `handoff.reviewer.enabled=false`, Phase 4 skip nhưng phải log lý do vào task — bỏ Phase 4 là bỏ lưới an toàn cuối.

## Task Gate

A task is `ready` only when it has:
- Clear target files
- Clear action
- Dependencies stated
- **Interfaces** — Consumes/Produces với chữ ký thật (function/endpoint/type), không placeholder;
  `(none)` hợp lệ nếu task không có input/output liên task
- **Test Plan** (PLAN.md §4) — happy path + ≥2 edge case khác loại (+ regression test nếu fix bug); hoặc `N/A` kèm lý do
- Verification command (lệnh executor sẽ chạy) — PHẢI gồm lint/typecheck nếu project có sẵn
- Acceptance criteria

Missing any → `needs_breakdown`, `blocked`, or `needs_human`.

**`ready` là verdict, không phải default:** planner viết task với `needs_breakdown`; task chỉ
được chuyển `ready` khi CẢ hai gate đã pass — (1) `node .claude/ukit/index/task-budget-validator.mjs
docs/AI_HANDOFF/tasks/TASK-xxx.md` (một lệnh đơn giản mỗi file, đường dẫn literal, không `cd`/loop/
biến shell/pipe) in `VERDICT: ok` (hoặc dismissal được ghi trong `## Discussion`), và (2) plan review
độc lập kết thúc `Approved`. Budget cạn / lệnh bị denial / gián đoạn trước khi đủ gate → task vẫn
`needs_breakdown`, và `INDEX.md` + `ACTIVE.md` phải ghi rõ gate nào còn thiếu — executor chỉ bao giờ
pick `ready`.


## Clear Handoff

1. Clear là pause/cancel, không phải completion. Giữ nguyên unfinished work, source, decisions và evidence dưới `docs/AI_HANDOFF/`.
2. Khi còn pending/blocked/pending-review/pending-release hoặc integration chưa pass: giữ INDEX/tasks/PLAN/SPEC/LEDGER, đặt `Paused: yes` trong RUN và ghi lý do + next recovery action. Không giả `Phase: done` hay xóa cursor.
3. Chỉ cycle hoàn tất có independent review + verification + delivery evidence mới vào `ARCHIVE/cycle-NN/`. Move task records trước, chạy `archive-cycle` snapshot trước khi reset INDEX; kiểm tra snapshot và giữ đầy đủ source/requirements/reviews.
4. Không prune/delete lịch sử. Legacy `archive/` và `cycle-NNN.md` chỉ là provenance read-only; không tự chạy lại hay coi summary là completion proof.
5. Chỉ reset active templates sau khi completed archive được kiểm chứng; giữ mọi queued plan, amendment và record chưa nằm trong archive đó. Cleanup worktree dùng receipt gate, không force-remove.
6. Không unstage/revert unrelated owner changes. Verify mỗi state-file write trước khi báo kết quả.

## Docs Sync

After cycle, update affected docs only: `WORKLOG.md`, `PROJECT.md`, `CODE_MAP.md`, `CHANGELOG.md`.
