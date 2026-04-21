# So sánh UKit 1.1.2 vs 1.1.0

Date: 2026-04-22
Audience: maintainer / release / product / internal technical review
Status: internal comparison note

## Kết luận ngắn

Nếu nói thật và gọn:

- **UKit 1.1.0** là bản **runtime foundation production-safe**
- **UKit 1.1.2** là bản **foundation + live compact/compress runtime slice đầu tiên**

Nói cách khác:

- **1.1.0 mạnh ở nền tảng an toàn**
- **1.1.2 mạnh hơn rõ ở tiết kiệm token, giảm lặp, giảm noise runtime, và continuity giữa agent/tool/session**

Quan trọng nhất:

> **1.1.2 tốt hơn 1.1.0 ở runtime behavior thực chiến**, không chỉ ở vision/config nữa.

---

## Bảng so sánh tổng quan

| Mảng | UKit 1.1.0 | UKit 1.1.2 | 1.1.2 tốt hơn ở đâu |
|---|---|---|---|
| Định vị release | Production-safe runtime foundation | Foundation + live compact/compress runtime slice | Có thêm tối ưu runtime thực sự hoạt động |
| Shared runtime `ukit/` | Có | Có, dùng đậm hơn | Runtime được khai thác thực chiến hơn thay vì chỉ là nền |
| Memory recall | Có recall an toàn | Recall có compaction, prompt-cache, canonical compact display | Ít lặp hơn, gọn hơn, reuse tốt hơn |
| Prompt cache | Có nền cache runtime | Cache được dùng thực chiến trong compact/recall/output flows | Giảm token waste do lặp context |
| Output compression | Chưa live rộng | Live qua Bash `PostToolUse` hook + output history | Giảm noise terminal output rõ rệt |
| Input compaction | Safe recall compact block | Live hơn trong recall / reinject / previous context flows | Bớt repeated context drag |
| Threshold auto-compact | Chưa có lane live rõ | Có soft/hard compact-pressure lane | Session dài bắt đầu tự gọn hơn khi tới ngưỡng |
| PreCompact runtime | Chưa phải lane tối ưu live đầy đủ | Claude `PreCompact` reinject sống bằng compact state thật | Context continuation tốt hơn |
| Previous context bridge | Mới ở mức recall lane | Shared previous-context bridge qua route state | Cross-agent continuity tốt hơn rõ |
| Recent output reuse | Hầu như chưa có | Recent compressed output bridge + invalidation | Tool output reuse tốt hơn |
| Route state richness | Có shared runtime foundation | Route state chứa previous context, recent output, adapter identity | Routing continuity và cache correctness tốt hơn |
| Verify display | An toàn, còn verbose | Compact repeated verify commands + docs-only notes | Bớt token waste trong helper/CLI verify lane |
| Status observability | Có status runtime | Có thêm prompt-cache / output-compression metrics | Maintainers thấy được savings thật |
| Adapter consistency | Có nền shared runtime | Claude / Codex / Antigravity / OpenCode dùng route state đồng nhất hơn | Cross-tool consistency tốt hơn |
| End-user UX | Vẫn là `ukit install` | Vẫn là `ukit install` | Tối ưu thêm nhưng không tăng gánh nặng user |
| Production risk posture | Cực kỳ an toàn | Vẫn an toàn nhưng có thêm runtime intelligence live | Giá trị cao hơn mà không phá UX |

---

## So sánh theo từng nhóm cải tiến

## 1) Runtime foundation

| Hạng mục | 1.1.0 | 1.1.2 |
|---|---|---|
| Shared runtime `ukit/` | Có | Có |
| Runtime config | Có | Có |
| Cache files | Có | Có và được dùng thực chiến hơn |
| Cross-agent memory | Có nền | Có nền + bridge vào route/reinject/runtime |

### Nhận xét

**1.1.0** tạo ra “đường ray”.
**1.1.2** bắt đầu “cho tàu chạy thật” trên đường ray đó.

Tức là:

- 1.1.0 đúng và cần thiết
- nhưng 1.1.2 mới bắt đầu chuyển lợi ích nền tảng thành lợi ích runtime đo được bằng hành vi thực tế

---

## 2) Compact / compress live runtime

Đây là khác biệt lớn nhất.

| Hạng mục | 1.1.0 | 1.1.2 | Ý nghĩa |
|---|---|---|---|
| `src/core/token/` | Chưa live thật | Có | Token estimation / cache / compression sống thật |
| `src/core/compact/` | Chưa live thật | Có | Compact block builder / compact history thật |
| `src/core/output/` | Chưa live thật | Có | Output compression profiles sống thật |
| Threshold compact planner | Chưa có | Có | Soft/hard threshold, hysteresis, cooldown |
| Input compaction | Chủ yếu ở recall block an toàn | Có trong recall / reinject / previous-context flows | Giảm repeated context |
| Output compression | Chưa live | Live qua hook + runtime module | Giảm noise terminal output |
| Prompt-cache reuse | Có config & nền | Có reuse thật trên compact/output/recall paths | Giảm token lặp lại |

### Điểm 1.1.2 hơn rõ

1. **Không còn là optimization “để dành trong config”**
2. **Có runtime modules thật**
3. **Có cache/history/metrics thật**
4. **Có safe-zone compression profiles thay vì chỉ nói vision**

### Threshold compact ở 1.1.2 cụ thể hơn gì?

1. **Có soft threshold** lấy từ `compact.tokenThreshold`
2. **Có hard threshold** khoảng **+20%** so với soft
3. **Có hysteresis + cooldown** để tránh compact rung lắc liên tục
4. **Có memory bridge ngắn gọn hơn**:
   - `task=...`
   - `decision=...`
   - `rule=...`
   - `next=...`
5. **Không replay nguyên block previous context** vào runtime nữa nếu chỉ cần anchor ngắn

Đây là khác biệt product quan trọng vì nó bám đúng chủ trương:

- không nén bừa
- không hy sinh quality
- chỉ cắt phần lặp/noise khi runtime thực sự bị pressure

---

## 3) Memory recall và previous context

| Hạng mục | 1.1.0 | 1.1.2 | 1.1.2 hơn ở đâu |
|---|---|---|---|
| `ukit memory recall` | Có, an toàn, compact cơ bản | Có compaction tốt hơn + prompt cache + compact history | Nhẹ token hơn và reuse tốt hơn |
| Previous context surface | Chủ yếu recall lane | Shared previous-context bridge vào route state | Không phải lúc nào cũng phải recall lại từ đầu |
| Display format | Compact cơ bản nhưng còn prose | Canonical compact display `project=...`, `session=...` | Bớt prose dư thừa |
| Pressure-aware recall | Chưa có | Có | Hard pressure thì co budget nhưng vẫn giữ project anchor |
| Cross-agent continuity | Có nền file-based memory | Có continuity tốt hơn qua routed shared state | Claude/Codex/OpenCode/Antigravity nối flow tốt hơn |

### Điểm thật sự đáng tiền

Ở 1.1.0, memory recall chủ yếu là:
- “có thì tốt”
- “an toàn là chính”

Ở 1.1.2, memory bắt đầu thành:
- **một phần của runtime orchestration**
- không chỉ là lệnh recall thủ công

---

## 4) Recent output / terminal output compression

Đây là mảng 1.1.2 ăn tiền rất rõ so với 1.1.0.

| Hạng mục | 1.1.0 | 1.1.2 |
|---|---|---|
| Bash output hook | Chưa có live lane | Có `PostToolUse` compression hook |
| Output history | Hầu như chưa có giá trị runtime rõ | Có `ukit/storage/cache/output-history.json` |
| Search/list/tree/git compression | Chưa live | Có safe-zone profiles |
| Recent output reuse | Chưa phải flow rõ | Có route-task bridge + invalidation |

### 1.1.2 tốt hơn vì

Rất nhiều token bị đốt ở:

- `rg`
- `find`
- `git status`
- `git diff --stat`
- `tree`
- test output dài

1.1.2 đã bắt đầu nén đúng các vùng này theo kiểu:

- giữ anchor path
- giữ signal lỗi/test
- bỏ phần spam lặp

Đây là đúng hướng product hơn nhiều so với 1.1.0.

---

## 5) Route-task / reinject / verify runtime integration

| Hạng mục | 1.1.0 | 1.1.2 |
|---|---|---|
| Route-task helper | Có foundation hỗ trợ runtime | Có richer shared route state |
| Previous-context in route state | Chưa live rõ | Có |
| Recent-output in route state | Chưa live rõ | Có |
| Adapter identity in route cache | Chưa rõ ràng như 1.1.2 | Có |
| Verify output compaction | Còn verbose | Compact command-family + note canonicalization |
| Reinject behavior | Có nền | Có compact reinject live hơn |

### Tác dụng của 1.1.2

1. **Giảm context lặp giữa các lượt**
2. **Giảm rebuild lại cùng một state**
3. **Giảm nguy cơ reuse sai do adapter khác nhau**
4. **Giảm token waste ở verify helper**

---

## 6) Observability / maintainer visibility

| Hạng mục | 1.1.0 | 1.1.2 |
|---|---|---|
| `ukit status` | Có runtime status nền | Có breakdown rõ hơn cho compact/cache/output |
| Metrics nhìn thấy savings | Chưa mạnh | Có prompt-cache và output-compression metrics |
| Khả năng giải thích “tiết kiệm được gì” | Còn hạn chế | Tốt hơn rõ |

### Vì sao quan trọng

Nếu không có metrics:
- maintainer chỉ “cảm giác” runtime tốt hơn

Nếu có metrics:
- maintainer bắt đầu chứng minh được:
  - có cache hit
  - có compact history
  - có output compression savings

1.1.2 tiến thêm 1 bước lớn ở chỗ này.

---

## 7) Adapter support và consistency

| Hạng mục | 1.1.0 | 1.1.2 |
|---|---|---|
| Claude | Có | Có, dùng runtime state mạnh hơn |
| Codex | Có | Có, route/previous-output/context continuity tốt hơn |
| Antigravity | Có | Có native helper lane tốt hơn |
| OpenCode | Có | Có internal command entrypoints + shared route integration tốt hơn |

### Điểm hơn của 1.1.2

1. Không chỉ “hỗ trợ nhiều adapter”
2. Mà còn **làm chúng dùng chung state hợp lý hơn**
3. Và **ít lệch hành vi hơn giữa tool này với tool kia**

---

## 8) Tác động product thực tế

## 1.1.0 mạnh ở đâu

- an toàn hơn
- production-ready hơn
- shared runtime rõ ràng hơn
- memory recall usable hơn
- install/doctor/uninstall lifecycle tốt hơn

## 1.1.2 mạnh hơn ở đâu

- đỡ lặp context hơn
- đỡ lặp terminal noise hơn
- có compression live trong safe zones
- continuity giữa route / recall / reinject / output reuse tốt hơn
- maintainers nhìn thấy savings rõ hơn

---

## Bảng “1.1.2 tốt hơn 1.1.0 ở điểm gì?”

| Tiêu chí | 1.1.2 có tốt hơn không? | Mức độ |
|---|---|---|
| End-user simplicity (`ukit install`) | Không đổi, vẫn giữ được | Tốt bằng hoặc hơn |
| Production safety | Có, vẫn giữ | Tốt bằng |
| Runtime usefulness | Có | Tốt hơn rõ |
| Token efficiency | Có | Tốt hơn rõ |
| Output noise reduction | Có | Tốt hơn rất rõ |
| Cross-session continuity | Có | Tốt hơn rõ |
| Cross-agent continuity | Có | Tốt hơn rõ |
| Maintainer observability | Có | Tốt hơn rõ |
| “PRD vision đi vào runtime” | Có | Tốt hơn rõ |

---

## Điều gì 1.1.2 vẫn chưa phải “full optimization engine”?

Để giữ messaging honest, cần nói rõ:

1. **1.1.2 chưa phải full aggressive auto-compact toàn runtime**
2. **1.1.2 chưa phải universal auto-compress mọi loại context**
3. **1.1.2 chưa phải full router/advisor/escalation optimization engine**
4. **1.1.2 vẫn ưu tiên safe-zone compression hơn là nén toàn hệ thống**

Tức là:

> **1.1.2 là một bước nhảy đáng kể so với 1.1.0, nhưng vẫn là bước nhảy có kiểm soát.**

Điều này là tốt, vì đúng với chủ trương UKit:

- chất lượng đầu ra quan trọng nhất
- speed phải tối ưu nhưng không phá quality
- tiết kiệm token nhưng không “sung quá”
- end user vẫn chỉ biết `ukit install`

---

## Nói thế nào cho đúng nhất về 1.1.2 so với 1.1.0

### Câu mô tả chính xác

**UKit 1.1.0 đặt nền runtime an toàn.
UKit 1.1.2 là bản đầu tiên biến nền đó thành compact/compress runtime behavior sống thật trong các safe zones quan trọng.**

### Câu mô tả product-facing

**Nếu 1.1.0 làm UKit ổn định hơn và nhớ việc tốt hơn, thì 1.1.2 làm UKit bớt lãng phí hơn, gọn hơn, và liên tục hơn trong các flow thật.**

### Câu mô tả maintainer-facing

**1.1.2 không chỉ có config cho compact/compress; nó đã có runtime modules, hooks, bridges, metrics, và shared-state reuse đủ để tạo ra improvement thực chiến mà vẫn giữ production safety.**

---

## Recommendation

Nếu cần chọn một câu chốt để dùng nội bộ:

> **1.1.0 = safe foundation**
> **1.1.2 = safe foundation + first real optimization slice**

Nếu cần nói về bản nào “tốt hơn”:

- **1.1.0 đúng hơn cho việc đặt nền**
- **1.1.2 tốt hơn rõ cho runtime value thực chiến**

Vì vậy, nếu không có blocker chất lượng:

> **1.1.2 nên được xem là bản vượt trội hơn 1.1.0 cho production usage thực tế.**
