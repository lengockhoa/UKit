# PRD — UKit Adaptive Context + Analog Retrieval for Faster Claude Code / Codex

**Status:** Draft v2  
**Date:** 2026-04-14  
**Product:** UKit  
**Primary users:** Người dùng UKit trên **Claude Code** và **OpenAI Codex**  
**Vision:** Tăng tốc độ hoàn thành task thực tế theo hướng **“nói ngắn, hiểu đúng, làm đúng theo pattern codebase”** mà **không giảm chất lượng**.

---

## 1) Executive Summary

UKit hiện đã có nền tốt về:

- manifest/template install
- docs guidance
- index-first bug triage
- cross-tool adapters cho Claude Code, Codex, Antigravity

Tuy nhiên, cảm giác “chậm” hiện tại chủ yếu đến từ:

1. **overhead mặc định quá nặng** cho task đơn giản  
2. **context được nạp chưa đủ thông minh**
3. **index hiện tại mới mạnh cho bug triage**, chưa mạnh cho:
   - clone web
   - follow-pattern
   - “làm tương tự màn A / module B”
4. **reasoning / verification / hook policy** đang áp khá rộng

### Quyết định sản phẩm
UKit cần chuyển từ:

> “mặc định đọc và nghĩ nhiều”

sang:

> **“mặc định chọn đúng context trước, rồi mới suy nghĩ và sửa nhanh theo phạm vi phù hợp.”**

### Điểm không được phép mất
Hệ thống **vẫn phải tự động đọc file liên quan / file tương tự** trước khi code, đặc biệt với:

- fix bug
- clone web
- add field / add page / add flow tương tự
- follow style/project pattern

---

## 2) Clarification quan trọng: “Nhanh hơn” là nhanh cái gì?

PRD này **không hứa chắc** sẽ làm:

- token generation nhanh hơn hẳn
- model backend nhanh hơn hẳn
- UI app phản hồi nhanh hơn hẳn

Vì các phần đó phụ thuộc nhiều vào **Claude Code / Codex runtime**.

### PRD này nhắm vào:
1. **Time-to-correct-context**
   - từ lúc user nói → agent mở đúng file liên quan

2. **Time-to-first-good-patch**
   - từ lúc user nói → có patch đầu tiên đúng hướng

3. **Time-to-complete-task**
   - tổng thời gian đến lúc xong task, gồm đọc code, sửa, verify

### Kỳ vọng thực tế
Nếu làm đúng, hệ thống có thể:
- không làm raw model “thần tốc”
- nhưng **làm task hoàn thành nhanh hơn rõ rệt**, vì đỡ:
  - mở sai file
  - đọc lan man
  - hỏi lại không cần thiết
  - viết patch generic lệch codebase
  - verify quá rộng

---

## 3) Product Goal

### Goal chính
Làm UKit nhanh hơn cho **task trivial và simple**, đặc biệt trên Claude Code và Codex, mà vẫn:

- giữ độ đúng
- giữ fidelity với codebase hiện có
- giữ safety ở task risky
- giữ bắt buộc đọc file liên quan / tương tự

### Goal trải nghiệm
Tiến gần cảm giác:

> **“Chỉ cần nói sơ là agent tự hiểu đúng intent, tự tìm đúng file giống nhau, và làm đúng theo style project.”**

---

## 4) Non-Negotiable Constraints

## C1. Không giảm chất lượng
Không được tối ưu bằng cách:
- bỏ đọc code liên quan
- bỏ verification cần thiết
- patch theo đoán mò
- clone UI mà không xem component/page tương tự

## C2. Related-file reading là bắt buộc
Mọi flow coding phải có cơ chế tự động lấy:
- file target
- file tương tự
- shared abstraction
- test liên quan nếu có

## C3. Risky task vẫn phải xử lý sâu
Các task sau không được “rút gọn cho nhanh”:
- auth
- security
- migration
- uninstall
- core file-system logic
- data-loss risk
- flaky/race/timeout bug
- shared runtime/config

## C4. Source code vẫn là truth
Docs chỉ hỗ trợ định hướng.

---

## 5) Current Assets UKit Already Has

Đây là phần rất quan trọng: **không xây lại từ đầu**. Tận dụng cái đang có.

## 5.1 Existing index core
Hiện UKit đã có:

- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/buildIndex.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/queryIndex.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/bug/triageBug.js`

và bản shipped vào target project:

- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/lib/index-core.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/query-index.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/triage.mjs`

### Artifact hiện có
- `files.json`
- `symbols.json`
- `imports.json`
- `tests-map.json`
- `hotspots.json`

### Nghĩa là hiện tại UKit đã biết:
- file nào tồn tại
- symbol ở đâu
- import nào liên quan
- test nào gần source nào
- file nào hay bị đụng / hotspot

## 5.2 Existing policy/document scaffolding
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/CLAUDE.md`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/AGENTS.md`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.antigravity/rules/rules.md`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/settings.json`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.codex/settings.json`

=> Tức là UKit đã có “đường để lái behavior”, nhưng chưa tận dụng đủ mạnh cho **analog retrieval**.

---

## 6) Core Product Hypothesis

### Hypothesis chính
Nếu UKit:
1. **phân loại task tốt hơn**
2. **bắt buộc đọc đúng 2–5 file liên quan nhất**
3. **mở rộng index hiện tại thành index hiểu cấu trúc và file tương tự**
4. **verification theo scope**
5. **giảm overhead mặc định không cần thiết**

thì:
- Claude Code và Codex sẽ **không nhất thiết nhanh hơn ở inference**
- nhưng sẽ **nhanh hơn rõ ở task completion**, đặc biệt với:
  - bug nhỏ
  - clone web
  - add feature theo pattern có sẵn

---

# 7) Proposed Solution

## 7.1 Adaptive Task Policy

Thay vì một policy nặng áp cho mọi task, chia task thành 3 lớp:

### A. Trivial
Ví dụ:
- sửa text
- đổi label
- rename nhỏ
- chỉnh config rõ ràng

**Policy:**
- reasoning nhẹ hoặc vừa
- context budget nhỏ
- verify tối thiểu đúng scope

### B. Simple
Ví dụ:
- fix bug 1–2 file
- clone page/section tương tự
- add field nhỏ
- sửa flow đã có pattern rõ

**Policy:**
- reasoning vừa
- bắt buộc auto-open related files
- verify targeted
- không deep read lan man quá sớm

### C. Non-trivial / Risky
Ví dụ:
- auth
- migration
- uninstall
- shared runtime
- flaky bug

**Policy:**
- reasoning sâu
- context rộng hơn
- verify mạnh hơn

---

## 7.2 Related Context Resolver — BẮT BUỘC

Đây là epic quan trọng nhất.

### Mục tiêu
Khi user nói ngắn, hệ thống phải tự động chọn và mở đúng context trước khi patch.

### Related Context Resolver phải luôn cố lấy:
1. **primary target**
2. **nearest analogous file**
3. **shared abstraction**
4. **nearest relevant test**
5. **style/config file** nếu thật sự liên quan

### Context budget mặc định
- trivial: 1–2 file
- simple: 2–5 file
- non-trivial/risky: 4–8 file hoặc hơn nếu cần

### Không được làm
Không được “cho nhanh” bằng cách bỏ bước này.

---

## 7.3 Index V2 — Structure + Analog Retrieval

Index hiện tại dùng được, nhưng mới là **Index v1** thiên về bug triage.  
PRD này yêu cầu mở rộng thành **Index v2**.

## Index V2 phải thêm các lớp mới:

### A. Archetype classification
Mỗi file cần được gắn archetype tương đối, ví dụ:
- page
- component
- composable
- util
- API handler
- service
- test
- style
- config
- migration
- schema

Đặc biệt với FE:
- list page
- detail page
- form page
- modal
- grid/table component
- layout wrapper

### B. Feature relations
Index cần biết các quan hệ như:
- page ↔ component
- page ↔ composable
- source ↔ test
- route ↔ page
- page ↔ API/service
- sibling files trong cùng feature slice

### C. Analog candidates
Index phải trả lời được:
- file nào giống file này nhất?
- page nào cùng kiểu?
- component nào cùng structure?
- form nào cùng lifecycle?
- API nào cùng pattern?

### D. Related-file recommendation
Từ intent/user prompt, hệ thống phải xuất ra:
- top suspect files
- top analogous files
- shared abstractions nên mở
- test liên quan

---

## 7.4 Tool-Specific Fast Profiles

UKit dùng chung core retrieval/index, nhưng profile execution nên điều chỉnh theo tool.

## Claude Code profile
Trọng tâm:
- giảm reasoning overhead mặc định
- related-file auto-open nhanh
- verify targeted
- giảm hook tax nếu có thể

## Codex profile
Trọng tâm:
- index-first mạnh hơn
- retrieval/analogy trước deep reading
- tránh broad search không cần thiết
- ưu tiên codebase-following hơn generic generation

## Antigravity-compatible profile
Mục tiêu không phải copy behavior Antigravity, mà là:
- học cách đạt cảm giác “nói sơ, hiểu đúng”
- bằng shared retrieval core và slimmer context policy

---

## 7.5 Verification by Scope

Verification phải thông minh hơn, không blanket.

### Rule
- task nhỏ → verify nhỏ nhưng đúng
- task risk cao → verify rộng

### Ví dụ
| Change type | Verification baseline |
|---|---|
| text/docs/config nhỏ | syntax/format check nếu cần |
| UI nhỏ 1 file | targeted lint/typecheck hoặc equivalent check |
| bug đã có test | chạy targeted test trước |
| shared/core module | broader test + lint/typecheck |
| risky FS/data/auth | full or expanded verification |

### Nguyên tắc
Không under-verify.  
Chỉ bỏ **verification dư thừa**, không bỏ verification cần thiết.

---

## 7.6 DuraOne Activation Redesign

Hiện DuraOne đang quá nặng cho baseline.

### Yêu cầu mới
DuraOne không nên always-on cho mọi project.

### Hai lựa chọn chấp nhận được
1. **Detect-only activation**
2. **Explicit profile activation**

### Nhưng khi DuraOne active:
- vẫn phải giữ full rule quality
- vẫn đọc reference phù hợp trước khi code
- không được “rút gọn đến mức sai style”

---

## 7.7 Hook Overhead Reduction

Hook safety vẫn phải giữ.  
Nhưng pipeline hook cần nhẹ hơn.

### Mục tiêu
- parse command ít lần hơn
- tránh process duplication
- tránh write file vô ích
- giữ nguyên block dangerous behavior

---

# 8) Functional Requirements

## FR1 — Adaptive classification
Hệ thống phải classify task thành trivial / simple / risky-nontrivial.

## FR2 — Mandatory related-file reading
Mọi flow coding phải auto-open related files trước patch.

## FR3 — Bug/debug flow
Bug flow phải tận dụng index hiện có để:
- query suspect files
- mở top suspects
- mở analog/sibling liên quan
- lấy test hint

## FR4 — Clone/follow-pattern flow
Clone flow phải tận dụng analog retrieval để:
- tìm page/component tương tự
- mở shared abstraction
- giữ naming/layout/pattern đồng bộ

## FR5 — Structure-aware index
Index phải hỗ trợ:
- archetypes
- relations
- analog candidates

## FR6 — Scope-based verification
Verification phải phụ thuộc loại thay đổi.

## FR7 — Conditional DuraOne activation
DuraOne chỉ bật khi đúng domain/profile.

## FR8 — Tool-specific profiles
Claude Code và Codex phải cùng được hưởng lợi từ retrieval core, nhưng có thể có policy khác nhau.

## FR9 — Observability
Phải đo được:
- time-to-correct-context
- time-to-first-good-patch
- number of files auto-opened
- verification cost
- escalation rate

---

# 9) Acceptance Scenarios

## Scenario A — Fix bug nhỏ
User: “Sửa bug này giúp tôi, lỗi ở phần save user.”

### Expected behavior
- hệ thống query index
- lấy suspect files
- mở 1 test liên quan nếu có
- mở 1 analog/sibling file
- patch theo pattern hiện có
- không đọc lan man quá nhiều docs/file

### Pass criteria
- patch đầu tiên đúng hướng nhanh hơn hiện tại
- không lệch naming/style/project pattern

---

## Scenario B — Clone web/page
User: “Làm màn này giống màn customer detail.”

### Expected behavior
- tìm page customer detail
- tìm components/composables/service liên quan
- mở 2–5 file đúng nhất
- tạo code mới theo structure hiện có

### Pass criteria
- output giống style/layout/flow project hiện tại
- không sinh page generic kiểu AI

---

## Scenario C — Add field vào form đang có
User: “Thêm field status ở form này giống form approval.”

### Expected behavior
- mở current form
- mở form approval
- mở shared input/validation/save logic nếu có
- patch theo pattern cũ

### Pass criteria
- field được thêm đúng chỗ
- đúng naming/validation/data flow
- không cần đọc quá rộng

---

## Scenario D — Risky core FS logic
User: “Sửa uninstall path logic.”

### Expected behavior
- classify là risky
- đọc context sâu hơn
- verify rộng hơn
- không tối ưu kiểu “cho nhanh”

### Pass criteria
- chất lượng không giảm
- safety guardrail giữ nguyên

---

# 10) Success Metrics

## Primary metrics
1. **Median time-to-correct-context**
2. **Median time-to-first-good-patch**
3. **Median time-to-complete-task** cho task simple
4. **First-pass acceptance rate** của patch
5. **Pattern fidelity rate** cho clone/follow-pattern task

## Quality metrics
1. regression rate không tăng
2. rework rate không tăng
3. risky-task failure rate không tăng
4. verification coverage phù hợp scope

## Suggested target
- giảm **25–40%** thời gian cho task trivial/simple
- giữ hoặc tăng first-pass correctness
- với clone/follow-pattern, luôn auto-open **ít nhất 1–3 file tương tự có ý nghĩa**

---

# 11) Priority Order

## Priority 1
**Related Context Resolver + Index V2 analog retrieval**

Đây là đòn mạnh nhất để đạt cảm giác kiểu Antigravity.

## Priority 2
**Adaptive task policy + scope-based verification**

Đây là đòn mạnh nhất để giảm “tax” không cần thiết.

## Priority 3
**DuraOne decouple + lighter default baseline**

Giảm context overload.

## Priority 4
**Hook latency optimization**

Tối ưu thêm sau khi retrieval/policy đã đúng.

---

# 12) Likely Files to Change in Future Implementation

Các file sau rất có khả năng bị động tới khi implement PRD này:

## Index / retrieval core
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/buildIndex.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/index/queryIndex.js`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/src/bug/triageBug.js`

## Installed runtime for target projects
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/lib/index-core.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/query-index.mjs`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/ukit/index/triage.mjs`

## Behavior/profile templates
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/settings.json`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.codex/settings.json`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/CLAUDE.md`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/AGENTS.md`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.antigravity/rules/rules.md`

## Manifest / pack activation
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/manifests/platform.full.yaml`

## Hook optimization
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/auto-allow-bash.sh`
- `/Users/lenk/DATA/WORKING/AI PROJECT/UKit/templates/.claude/hooks/block-dangerous.sh`

---

# 13) Risks and Mitigations

## Risk 1 — Tăng tốc nhưng đọc thiếu context
**Mitigation:** Related-file reading là mandatory requirement.

## Risk 2 — Index V2 quá phức tạp
**Mitigation:** build trên artifact hiện có, không làm semantic engine quá tham.

## Risk 3 — Clone flow vẫn generic
**Mitigation:** analog retrieval phải là core requirement, không optional.

## Risk 4 — DuraOne tách khỏi core làm project DuraOne bị hụt style
**Mitigation:** detect/profile activation rõ, khi active vẫn full quality.

## Risk 5 — Tool behavior không đồng nhất
**Mitigation:** dùng shared retrieval core, chỉ khác profile execution.

---

# 14) Final Decision Statement

> **UKit sẽ được tối ưu theo hướng “Adaptive Context + Analog Retrieval”: dùng index hiện có làm nền để tự động mở đúng file liên quan và file tương tự trước khi code, qua đó tăng tốc thực chiến cho Claude Code và Codex mà không hạ chất lượng.**

---

# 15) Handoff Note for the Implementing AI

Nếu bạn đem PRD này cho AI khác implement, có 4 guardrail bắt buộc phải nhấn mạnh:

1. **Không được tối ưu bằng cách giảm chất lượng**
2. **Related-file reading là bắt buộc, không optional**
3. **Index hiện có phải được mở rộng, không bỏ đi làm lại từ đầu**
4. **Mục tiêu là tăng “time-to-correct-patch”, không chỉ giảm số bước bề mặt**
