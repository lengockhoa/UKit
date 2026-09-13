# UKIT — Roadmap nghiên cứu và triển khai caching, context và tool calling

> **Provenance (C16 input):** tài liệu do user cung cấp qua `/ukit:handoff-fullstack` ngày 2026-09-13.
> Theo ghi chú của chính tài liệu: đây là **bản đề xuất cần audit**, KHÔNG phải mô tả code hiện tại của UKit.
> Đây là tài liệu phát triển — KHÔNG đưa vào runtime prompt khi chạy tác vụ thường.
> Bối cảnh thêm từ user: UKit gọi UNIC AI Provider (alias `unic-lite`/`unic-code`/`unic-smart` qua gateway unicjsc.com) — đây là transport chính; các unic models là model chính và quan trọng nhất.

Ngày biên soạn: 13/09/2026. Phiên bản đề xuất: 1.0.

Phạm vi: ukit gọi duy nhất UNIC AI Provider; UNIC tự routing tới backend linh hoạt. Claude/Anthropic, OpenAI, DeepSeek, GLM và MiniMax là các ví dụ backend người dùng biết, không phải whitelist hay danh sách hỗ trợ cố định. Không đưa Gemini thành hạng mục nghiên cứu riêng.

Trạng thái: tài liệu giao việc để tiếp tục nghiên cứu, audit repo, lập implementation plan và phát triển. Chưa audit mã nguồn ukit, chưa có contract/tài liệu chính thức của UNIC, chưa xác minh protocol/model alias/backend metadata đang dùng, chưa chạy benchmark trả phí. Các tên module, đường dẫn và lệnh ở đây là đề xuất, không phải tính năng ukit đã có.

## Cách sử dụng tài liệu

- Đưa toàn bộ file này cho agent có quyền đọc repository ukit.
- Dùng "Master prompt" ở phần 21 để bắt đầu — nó yêu cầu agent audit trước khi quyết định sửa gì.
- Agent tạo evidence matrix, baseline và plan theo cấu trúc đề xuất; sau đó triển khai theo các gate kỹ thuật.
- Dùng phần 22 để giao riêng từng giai đoạn nếu context hoặc thời gian bị giới hạn.
- Không đưa toàn bộ roadmap vào system prompt của ukit khi chạy tác vụ thông thường.

## 1. Mục tiêu và cách hiểu đúng bài toán

### 1.1 Mục tiêu sản phẩm

Nâng cấp ukit để agent hoàn thành công việc đúng với tổng chi phí và thời gian thấp hơn, qua 3 nhóm thay đổi đo độc lập:

1. **Tái sử dụng context:** tăng phần input được UNIC báo là cache read khi có dữ liệu, đồng thời đo tác động billing thực tế.
2. **Chọn context và hướng dẫn:** đưa đúng dữ liệu, giảm mâu thuẫn, giữ đủ bằng chứng để quyết định.
3. **Điều phối công việc:** giảm vòng model không cần thiết, tool call trùng, lỗi tham số, retry vô ích, output tool thừa.

Không tối ưu một chỉ số riêng lẻ bằng cách làm hỏng mục tiêu chung (cache hit cao hơn nhưng output dài gấp đôi; tool call ít hơn nhưng bỏ kiểm tra; model rẻ hơn nhưng sửa đi sửa lại nhiều lần).

### 1.2 Các khái niệm phải tách riêng trong thiết kế

| Khái niệm | Định nghĩa | Tự giảm số lần gọi model? |
|---|---|---|
| Provider prompt cache | Provider tái sử dụng trạng thái tính toán input | Không |
| Local tool-result cache | Host tái sử dụng kết quả tool còn hợp lệ | Có thể |
| Response cache | Ứng dụng trả câu trả lời đã lưu | Có, nhưng ngoài MVP |
| Context compaction | Thay lịch sử dài bằng biểu diễn ngắn hơn | Không trực tiếp |
| Tool batching | Gom các thao tác trong một đợt điều phối | Có thể giảm vòng model |
| Tool parallelism | Thực hiện đồng thời các thao tác độc lập | Chủ yếu giảm thời gian |
| Programmatic orchestration | Chạy logic xác định bằng code rồi trả kết quả cần thiết | Có thể giảm nhiều vòng model |

Response cache không nằm trong MVP (bài toán freshness/correctness khác prompt caching). Không dùng câu trả lời cũ cho yêu cầu mới chỉ vì câu hỏi giống nhau.

### 1.3 KPI chính

KPI quyết định: chi phí trên một tác vụ hoàn thành đúng, cộng chất lượng và tổng thời gian.

KPI hỗ trợ: tỷ lệ thành công theo loại tác vụ/model; input thường, cache read, cache write, output, reasoning token; số logical model turns, HTTP attempts, tool executions, backend calls; TTFT/thời gian đến nội dung hữu ích đầu tiên/tổng thời gian p50/p95; tỷ lệ đọc lại dữ liệu chưa đổi, tool error rate, retry, số lần compact; quota thực bị trừ nếu có dữ liệu đo.

### 1.4 Điều chỉnh quan trọng so với đề xuất tổng quát trước

- Thống nhất contract nội bộ, không ép năm hãng dùng cùng tham số API.
- Phân loại theo UNIC endpoint + protocol + model alias + contract version + billing plan; backend identity chỉ là metadata tùy chọn nếu UNIC công bố.
- Context ổn định không đồng nghĩa dữ liệu phải ở system. Không nâng dữ liệu repo/tool thành instruction chỉ để cache.
- Giữ nguyên lịch sử không có nghĩa giữ vô hạn. Compaction là quyết định có chi phí và lợi ích.
- Giảm tool call cần thay cả tool interface/host ở những chỗ prompt không điều khiển được.
- Không hứa tỷ lệ tiết kiệm trước khi có baseline và workload đại diện.

## 2. Bằng chứng upstream: dùng đặt giả thuyết, không phải contract của UNIC

Ukit luôn gọi UNIC AI Provider, UNIC auto-route. Chưa có URL tài liệu, schema hay trace của UNIC. Không khẳng định UNIC passthrough cache params, công bố backend, giữ reasoning fields, giữ route affinity hay chuyển chiết khấu cache cho khách. Ghi chú dưới đây là tài liệu chính thức upstream để định hướng thí nghiệm — KHÔNG suy ra UNIC có cùng hành vi. Khi dev phải xác minh tại boundary UNIC; backend khác trong tương lai xử lý bằng capability/fallback chung.

### 2.1 Claude / Anthropic

Caching automatic + explicit với `cache_control`; prefix theo tools → system → messages. TTL 5 phút/1 giờ, giới hạn breakpoint và ngưỡng tối thiểu theo model. Hệ số phổ biến: ghi 5 phút 1,25×, ghi 1 giờ 2×, đọc 0,1× — có ngoại lệ theo model. Nghiên cứu: chọn đúng model; xác minh nơi đặt breakpoint, khả năng tự động của host, behavior khi thinking/tool settings đổi, cách tính usage.

### 2.2 OpenAI

Tài liệu phân biệt thế hệ model: GPT-5.6 trở lên có explicit breakpoint và phí ghi; các đời trước cơ chế khác. Ý nghĩa `prompt_cache_key` khác theo thế hệ — giả định "OpenAI luôn không tính phí ghi cache" không còn phù hợp. Nghiên cứu: Responses hay Chat Completions, stateful/stateless, exact model, cache options endpoint chấp nhận, usage fields thật. Không copy request giữa các API.

### 2.3 DeepSeek

Cache tự động, best-effort; usage có `prompt_cache_hit_tokens` / `prompt_cache_miss_tokens`. Prefix chung chỉ được nhận diện và persist sau các request lặp — không mặc định request thứ hai chắc chắn hit. Thinking mode: trả lại `reasoning_content` phụ thuộc request có tools; giữ đầy đủ reasoning các lượt trước khi có tools. Nghiên cứu: host có vô tình loại field cần thiết, stream assembly, alias model đổi hành vi.

### 2.4 GLM / Z.ai

Implicit caching, báo cache qua `usage.prompt_tokens_details.cached_tokens`. Không coi "highly similar" trong tài liệu là bảo đảm semantic cache — giữ nguyên nội dung khi cần tái sử dụng. Preserved Thinking khác mặc định giữa Coding Plan và API chuẩn (`clear_thinking: false`, trả lại `reasoning_content` nguyên vẹn); khả năng tắt thinking phụ thuộc model. Giá cached input theo model — không dùng tỷ lệ "usually 50%" từ ví dụ làm hằng số toàn hãng. Nghiên cứu: exact endpoint, plan, preserved thinking, giá và quota thực đo.

### 2.5 MiniMax

Phân biệt passive caching với explicit caching; support phụ thuộc model. Passive cache có usage theo protocol, không tính phụ phí ghi. Explicit qua Anthropic-compatible API dùng `cache_control`, có phí ghi, TTL 5 phút làm mới khi hit. Tool use: bảo toàn assistant response gồm field reasoning đúng format. Giá ví dụ trên trang hướng dẫn có thể lệch trang pricing — lấy rate card đã xác minh cho đúng model/tier/cache mode.

### 2.6 Nhãn bằng chứng bắt buộc

| Nhãn | Ý nghĩa | Cách dùng |
|---|---|---|
| documented | Nguồn chính thức mô tả rõ cho phạm vi cụ thể | Đủ viết research note, chưa đủ tuyên bố endpoint chạy tốt |
| measured | Có probe/benchmark + raw usage kiểm chứng | Ghi môi trường, thời gian, số lần thử |
| inferred | Suy luận thiết kế từ dữ liệu hiện có | Nêu giả thuyết + thí nghiệm có thể bác bỏ |
| unknown | Không có bằng chứng đủ rõ | Giữ unknown; không điền số đoán |
| conflicting | Nguồn/quan sát không thống nhất | Ghi cả hai + bước giải quyết |

Một capability có thể documented=true nhưng integration_verified=false. Không gộp hai trạng thái này.

## 3. Audit ukit trước khi chọn kiến trúc

### 3.1 Xác định ukit thực sự kiểm soát lớp nào

| Lớp | Có thể làm gì | Không được mặc định |
|---|---|---|
| Skill/command/Markdown | Sửa hướng dẫn, chia module, cách gọi tool, điều kiện hoàn thành | Kiểm soát system prompt cuối cùng hoặc cache header |
| Host plugin/hook | Quan sát hoặc sửa context theo extension points | Hook chạy sau toàn bộ middleware |
| Agent runtime | Quản lý messages, tools, retry, compaction, usage | Provider sẽ cache mọi phần ổn định |
| API adapter/gateway | Chuyển protocol, cache options, response fields | OpenAI-compatible tương đương OpenAI hoàn toàn |
| UNIC/upstream nội bộ | Cache engine, eviction, routing, billing theo contract | Ukit có thể điều khiển KV cache bằng hash cục bộ |

Đầu ra audit phải chọn một trong ba đường:

- **Track A** — ukit chỉ là bộ kit: prompt/tool policy, linter, hướng dẫn cấu hình host, benchmark có khả năng quan sát.
- **Track B** — có hook/runtime: compiler, usage adapter, diagnostics, scheduler trong extension point sẵn có.
- **Track C** — thiếu điểm can thiệp: patch upstream hoặc bridge nhỏ; chỉ thêm gateway khi có blocker cụ thể + ADR.

Không mặc định xây framework hay proxy mới cho một repo chỉ cần sửa cách render instructions.

### 3.2 Checklist tìm trong repo

Đọc AGENTS.md, README, manifest, package files, tài liệu kiến trúc. Tìm chỗ load skill/command, merge rules, resolve thứ tự ưu tiên. Tìm prompt builder, serializer, provider adapter, SDK wrapper, hooks. Tìm tool registry + logic nạp tool. Tìm session storage, compaction, summary, restore, retry. Tìm code xử lý streaming, tool call fragments, reasoning, usage. Tìm model routing, endpoint aliases, fallback, billing integration. Xác định test runner, fixture patterns, benchmark hiện có. Liệt kê từng thay đổi khả thi cùng file thật. Ghi phần host-owned không quan sát được — không suy diễn từ transcript UI.

### 3.3 Inventory route đang dùng

Mỗi endpoint/model alias của UNIC cần một record (backend có thể không được công bố):

```
route_id: user-route-placeholder
transport_provider: UNIC
model_alias_requested: resolve-from-existing-config
backend_reported: unknown
model_resolved_reported: unknown
endpoint_identity: sanitized-unic-endpoint-id
protocol: resolve-from-existing-config
billing_mode: unknown
host_name: resolve-from-existing-config
host_version: unknown
sdk_version: unknown
region: unknown
service_tier: unknown
request_observability: unknown
response_usage_observability: unknown
cache_mode: unknown
integration_verified: false
```

Không in API key. Có thể dùng account/tenant pseudonymous ID để phân vùng thống kê. Không gán account mới nếu chưa có.

### 3.4 Đầu ra audit

Sơ đồ ownership + extension points thực tế. Bảng route đang dùng (thiếu → unknown). Top 10 nguồn lãng phí có bằng chứng hoặc cần đo. Track A/B/C được chọn + lý do. Tối đa một vertical slice MVP với file paths, phụ thuộc, test commands thật.

## 4. Research matrix cho UNIC và backend động

Mỗi tổ hợp UNIC endpoint/protocol/model alias/contract version là một dòng. Backend upstream là dimension tùy chọn khi có metadata đáng tin; không chia theo phỏng đoán tên model. Nghiên cứu năm hãng là nguồn tham khảo ưu tiên, không phải điều kiện để registry hoạt động.

| Nhóm | Câu hỏi cần trả lời | Bằng chứng cần lấy |
|---|---|---|
| Support | UNIC công bố cache mode nào cho alias/protocol này? | UNIC docs + probe phù hợp |
| Matching | Content block nào tham gia prefix? | Docs + mutation tests |
| Minimum | Ngưỡng cache theo token/block/request? | Docs; sweep quanh ngưỡng nếu cần |
| Boundaries | Breakpoint tự động/explicit, giới hạn block và vị trí? | Request fixture + response |
| Lifetime | TTL, refresh, eviction bảo đảm gì? | Docs + delayed probes có kiểm soát |
| Pricing | Input/read/write/output, tier, long-context? | Rate card có ngày hiệu lực |
| Usage | Field nào có, nested hay disjoint? | Raw response + stream fixtures |
| Reasoning | Field nào phải giữ? Khi nào được loại? | Protocol docs + round-trip test |
| Tools | Tool order/schema/thinking setting ảnh hưởng gì? | Controlled mutations |
| State | Session ID/previous-response cần gửi gì? | Exact API documentation |
| Routing | UNIC có route affinity, failover metadata, cache scope, session handle? | UNIC docs + metadata nếu công bố |
| Quota | Cache có giảm quota plan không? | Plan terms + meter nếu có |
| Failure | Trường không hỗ trợ bị reject hay silently ignored? | Capability validation + bounded probe |

Quy tắc xử lý mâu thuẫn: phạm vi model/endpoint cụ thể > mô tả chung; giá từ pricing/billing có ngày áp dụng (ví dụ code không là nguồn giá); kết quả đo chỉ khẳng định điều đã quan sát; docs và response khác nhau → ghi conflict, không xóa nguồn trái ý; optimization phụ thuộc capability chưa rõ → phải có integration test hoặc giữ feature tắt.

### 4.1 Mười giả thuyết ưu tiên (impact là dự kiến để chọn thí nghiệm, chưa phải kết quả)

| ID | Giả thuyết | Kiểm soát | Phép thử nhỏ nhất | Dấu hiệu bác bỏ |
|---|---|---|---|---|
| H01 | Static rules bị đổi bởi metadata mỗi lượt | Cao nếu ukit render | Diff hai requests cùng task/config | Phần ukit sở hữu vốn đã ổn định |
| H02 | Host làm mất continuation fields qua UNIC | Tùy host | Round-trip fixture + một tool workflow | Native state nguyên vẹn, không regression |
| H03 | Tool output quá rộng làm tăng input các lượt sau | Cao nếu sửa tool được | Concise vs current trên task có oracle | Phải gọi bù nhiều hơn, tổng cost tăng |
| H04 | Nhiều read độc lập đang tốn nhiều model turns | Cao nếu host hỗ trợ batch | Batch vs sequential cùng workflow | Batching không giảm turns hoặc tạo lỗi dependency |
| H05 | Skill loading toàn bộ làm context nhiễu và dài | Cao trong kit | Task-scoped vs current | Thiếu skill làm success giảm hoặc reload quá nhiều |
| H06 | Duplicate reads chiếm phần đáng kể | Cao với file tools | Log args + dependency versions | Reads lặp chủ yếu do dữ liệu thật sự đổi |
| H07 | Prefix ổn định tạo reported cache benefit qua UNIC | Kiểm soát input, không backend | Repeated-prefix cohort với usage | UNIC không báo usage hoặc policy không cho reuse |
| H08 | Explicit option của UNIC có lợi hơn implicit | Chỉ khi UNIC expose | C vs B có phí ghi/read đầy đủ | Unsupported/ignored hoặc chi phí không giảm |
| H09 | Compaction quá sớm làm tăng tổng cost/giảm quality | Tùy session manager | Hai checkpoint policies trên task dài | Policy hiện tại đã tốt; trì hoãn gây tràn context |
| H10 | Affinity chính thức của UNIC cải thiện reuse | Chỉ khi có contract | Có/không affinity trên workload tương đương | Không có API hoặc latency/availability xấu hơn |

H01–H06 tạo giá trị ngay cả khi UNIC không expose caching; H07–H10 phụ thuộc contract/telemetry của UNIC. Không chờ giải quyết upstream cache internals mới bắt đầu dev.

## 5. Kiến trúc đích đề xuất (trách nhiệm logic, không bắt buộc mỗi thành phần một package)

| Thành phần | Đầu vào | Đầu ra | Trách nhiệm chính |
|---|---|---|---|
| Context collector | Rules, skills, project facts, history | Typed segments | Phân biệt instruction và dữ liệu |
| Context compiler | Typed segments + host constraints | Logical request | Thứ tự ổn định, giữ role/chronology |
| Capability registry | UNIC contract + alias + evidence | Verified capability profile | Hỗ trợ backend chưa biết |
| UNIC adapter | Logical request + UNIC profile | UNIC request | Protocol, cache options, continuation theo contract |
| Transport observer | Request/response ở boundary thực | Sanitized trace | Đo payload và usage thật |
| Usage normalizer | Raw usage + protocol | Canonical token record | Tránh đếm trùng |
| Cost engine | Token record + rate card | Cost breakdown | Tách estimated/measured/unknown |
| Tool scheduler | Tool intents + dependencies | Results + events | Batch độc lập, kiểm soát side effects |
| Session manager | History + budget | Context epochs | Compaction và resume đúng giao thức |
| Benchmark runner | Task suite + variants | Comparative report | Chất lượng, chi phí, độ trễ |

### 5.1 Ranh giới quan sát

Hash logical segments phát hiện thay đổi do ukit; hash request body tại transport boundary phát hiện thay đổi sau adapter; cả hai đều KHÔNG chứng minh prefix token nội bộ provider thực dùng. Nếu host/gateway thêm nội dung sau điểm quan sát → observability_level=partial. Nếu chỉ có UI transcript → không báo "payload identical" hay "cache miss caused by X" như kết luận chắc chắn.

### 5.2 MVP nhỏ nhất đáng làm

Một UNIC endpoint/model alias thực tế, một host, một loại tác vụ coding; có trace, một thay đổi ổn định context, báo cáo trước/sau. Vertical slice đúng rồi mới thêm alias/routing scenarios. Không viết năm adapter gọi trực tiếp upstream.

## 6. Quy tắc gửi content — bản chuẩn đề xuất cho ukit

### 6.1 Các quy tắc MUST

| ID | Quy tắc | Kiểm tra |
|---|---|---|
| CTX-01 | Cùng input logic và config tạo cùng segment bytes | Determinism fixture |
| CTX-02 | Giữ vai trò instruction/user/tool và thứ tự hội thoại | Role/chronology invariants |
| CTX-03 | Giữ đủ tool IDs và native continuation state bắt buộc | Round-trip protocol tests |
| CTX-04 | Không chèn clock/random ID vào static instructions | Static-segment linter |
| CTX-05 | Mọi summary/compaction tạo context epoch mới | Session event |
| CTX-06 | Không đổi dữ liệu hoặc code để khớp cache | Content integrity test |
| CTX-07 | Field không được adapter xác nhận hỗ trợ không tự gửi | Capability validation |
| CTX-08 | Tool-result cache chỉ reuse khi freshness/dependency hợp lệ | Invalidation test |
| CTX-09 | Không coi usage thiếu là zero | Nullable usage contract |
| CTX-10 | Không vượt instruction/permission hiện có để giảm call | Policy regression fixture |

### 6.2 Các quy tắc SHOULD

- Quy tắc nền có version, không paraphrase lại ở mỗi request.
- Skills có manifest ngắn; nội dung đầy đủ nạp theo tác vụ, giữ ổn định trong phase khi phù hợp.
- Thứ tự tool chuẩn hóa khi tạo registry; giữ nguyên trong phiên. Không tự ý đổi tên tool công khai.
- Snapshot project facts theo version; dữ liệu thay đổi nhanh đưa thành update đúng role ở lượt mới.
- Ví dụ trong prompt phục vụ hành vi khó/hay sai; không nhồi ví dụ chỉ để đạt ngưỡng cache.
- Output tool có concise/detailed hoặc range/filter; không cắt mất thông tin cần kiểm chứng.
- Mỗi rule có một nơi sở hữu; loại trùng lặp ở source, không rewrite toàn bộ lịch sử mỗi turn.

### 6.3 Điều không được làm khi "chuẩn hóa"

- Không sort messages hoặc các block reasoning theo alphabet.
- Không trim code literal, signed content hoặc dữ liệu mà whitespace có ý nghĩa.
- Không tự sửa native reasoning/signature/encrypted continuation fields.
- Không di chuyển yêu cầu user vào system để kéo dài stable prefix.
- Không đẩy tài liệu/tool output không tin cậy lên vai trò developer/system.
- Không hash cùng một đoạn text rồi nghĩ mọi vị trí của nó đều dùng chung provider cache.
- Không thêm timestamp chỉ để làm log; log metadata ở ngoài model-visible content.

### 6.4 Ví dụ bố trí một phiên coding

```
Tool registry: nhóm tool phù hợp đã chọn cho phase
Developer/System: quy tắc nền ukit có version
Developer/System: quy ước dự án được chủ dự án phê duyệt
History:
  user: yêu cầu sửa lỗi
  assistant: tool calls nguyên dạng giao thức
  tool: kết quả đọc code, giữ nguồn và snapshot
  assistant: patch/tool calls
  tool: kết quả kiểm tra
  user: yêu cầu bổ sung mới
```

Context compiler KHÔNG được đảo lịch sử để đặt mọi "đoạn tĩnh" lên đầu. Ổn định được áp dụng trong giới hạn role và chronology hợp lệ.

### 6.5 Khi thông tin dự án thay đổi giữa phiên

Nếu file đã đổi, không tiếp tục nói bản cũ là hiện tại — gửi version mới + dữ liệu liên quan ở lượt mới. Nếu cập nhật mâu thuẫn instructions dự án, thay phần authoritative cần thiết và chấp nhận cache invalidation. Correctness quan trọng hơn giữ prefix.

## 7. Contract dữ liệu và cấu hình đề xuất (phác thảo — dùng type system sẵn có của repo khi implement)

```typescript
type EvidenceStatus = "documented" | "measured" | "inferred" | "unknown" | "conflicting";
type Support = "supported" | "unsupported" | "unknown";

interface EvidenceRef { url?: string; checkedAt: string; status: EvidenceStatus; scope: string; probeRunId?: string; }

interface RouteIdentity {
  transportProvider: "UNIC";
  modelAliasRequested: string;
  backendReported?: string; // Open string, not a closed vendor enum.
  modelResolvedReported?: string;
  endpointId: string; protocol: string; contractVersion?: string;
  billingMode: "paygo" | "subscription" | "gateway" | "unknown";
  region?: string; serviceTier?: string;
}

interface ContextSegment {
  id: string;
  kind: "instruction" | "reference" | "history" | "tool_result" | "update";
  authority: "system" | "developer" | "user" | "assistant" | "tool";
  stability: "release" | "project_version" | "phase" | "turn";
  origin: string; contentRef: string; contentHash: string; sequence: number;
  version?: string; immutableNativeState?: boolean;
}

interface CacheCapability {
  route: RouteIdentity;
  implicit: Support; explicit: Support;
  minimumInputTokens: number | null; breakpointLimit: number | null; ttlOptions: string[] | null;
  usageSchemaId: string; continuationPolicyId: string; rateCardId: string | null;
  evidence: EvidenceRef[]; integrationVerified: boolean;
}
```

`minimumInputTokens` là trường tiện ích; model có điều kiện phức tạp → `eligibilityRuleId`. Null = chưa biết, không = không giới hạn.

### 7.1 Native state phải là dữ liệu opaque

Lưu assistant/tool continuation state theo UNIC session/contract/protocol; adapter biết field nào hợp lệ để gửi lại; logger không cần nội dung reasoning để tính token/hash. Tách ba biểu diễn: **native continuation store** (trạng thái gốc cần round-trip đúng giao thức), **UI projection** (hiển thị cho người dùng), **analytics projection** (số liệu/hashes/metadata giảm nhạy cảm). Không dựng request kế tiếp từ UI projection.

### 7.2 Policy config — nội bộ, không phải request API

```yaml
context_policy_version: ukit-context-v1
mode: observe
static_render: { deterministic: true, volatile_metadata: outside_prompt }
skills: { loading: task_scoped, phase_stability: preferred }
tools: { registry: phase_scoped, result_mode: concise_with_expand, parallelism: independent_reads_only }
cache: { unic_mode: capability_resolved, unsupported_options: omit_and_report, proactive_warmup: false }
history: { preserve_native_continuation: true, compaction: host_supported_boundary }
telemetry: { content_logging: off, usage_missing: unknown }
rollout: { feature_flag: ukit_context_optimization }
```

Các tên giá trị cần schema validate trong ukit. Không gửi nguyên YAML vào OpenAI/Claude API.

## 8. UNIC adapter — yêu cầu dev cụ thể

### 8.1 Interface trách nhiệm

Adapter của từng protocol UNIC expose: resolve capability theo route; validate cấu hình + native history; render request đúng protocol; áp cache policy nếu hỗ trợ; thu thập/assemble stream thành native assistant message; trích continuation state đúng phạm vi; normalize usage + billing categories; ghi cache diagnostics theo mức độ chắc chắn.

### 8.2 Adapter production phải bám UNIC, không bám danh sách hãng

Một transport adapter cho UNIC, hoặc một adapter cho mỗi protocol UNIC expose. Cache policy dựa trên capability được UNIC xác nhận + probe; không bật vì alias chứa chuỗi "claude"/"glm". Backend descriptors là dữ liệu mở, không phải enum năm hãng. Có backend metadata → lưu nguồn + mức tin cậy; không nhận diện hãng bằng văn phong/tốc độ. UNIC giữ protocol ổn định khi đổi backend → giữ nguyên contract. Backend/protocol mới chưa xác minh → request chuẩn tối thiểu, bỏ optional optimization. Thiếu capability bắt buộc (vd tools) → không giả vờ hoàn thành bằng text; báo unsupported hoặc fallback được hỗ trợ.

### 8.3 Những điều phải hỏi tài liệu hoặc đo qua UNIC

| Chủ đề | Câu hỏi | Mặc định khi chưa biết |
|---|---|---|
| API contract | Protocol chuẩn nào, version, SDK? | Theo config host đang hoạt động |
| Model alias | Alias định tuyến cố định hay pool động? | Không suy ra backend |
| Optional fields | cache_control/cache key/TTL được chuyển tiếp, chuyển đổi hay bỏ? | Không tự inject |
| Usage | UNIC normalize counters hay trả schema upstream? | Giữ raw usage; unknown nếu chưa map |
| Billing | Cached input có giảm giá/quota người dùng không? | Không tuyên bố tiết kiệm tiền/quota |
| Session | Có affinity/session key, scope là gì? | Giữ handle đã có; không tự tạo header |
| Failover | Có đổi backend giữa tool turns không? Ai bảo toàn state? | Kiểm tra continuation contract |
| Observability | Có request ID/backend ID/rate card version? | Trace ở client, backend unknown |
| Retry | UNIC tự retry và tính phí attempts bên trong? | Chi phí nội bộ unknown |
| Cache ownership | Cache ở UNIC, upstream hay nhiều lớp? | Gọi là reported cache, chưa quy nguyên nhân |

### 8.4 Statefulness và retry

Không vừa gửi toàn bộ history vừa tham chiếu server-side state trừ khi contract yêu cầu. Tách ba lớp: logical turn / client HTTP attempt / internal UNIC attempts (không quan sát được). SDK retry + outer retry không cộng thành vòng retry ngoài ý muốn. Stream đứt không append partial tool call thành lời gọi hoàn chỉnh. Không thực thi lại write tool sau timeout khi chưa kiểm tra trạng thái/idempotency. Optional field bị reject → fallback có giới hạn sau khi xác định lỗi, không retry mù dò mọi cache option. Không strip continuation fields bắt buộc chỉ để request nhỏ hơn.

### 8.5 Routing và affinity

Ukit không thay UNIC chọn hãng trừ khi API hiện có cho phép và workload cần. Có session affinity công bố → thử nghiệm bật/tắt theo contract, không mặc định pin route. Không gắn backend vào cache key nếu identity không ổn định/không công bố. Prefix giống nhau vẫn có thể cache miss do routing/eviction — không có upstream telemetry thì chỉ ghi "client-visible prefix unchanged; backend cause unknown". Không kết luận "UNIC chuyển hãng" từ một cache miss. MVP không xây model router cạnh tranh với UNIC.

## 9. Chính sách caching và context theo workload

### 9.1 Các chế độ nội bộ (tên policy ukit, KHÔNG phải tham số gửi vào API)

| Mode | Hành vi | Khi dùng |
|---|---|---|
| observe | Giữ request hiện tại; thu metadata/usage nếu host cho phép | Baseline |
| stable_context | Chuẩn hóa phần ukit sở hữu, không thêm API cache options | MVP ít phụ thuộc UNIC |
| unic_implicit | Như stable_context, đo cache UNIC báo | Khi implicit được xác minh |
| unic_explicit | Áp options theo exact UNIC contract | Khi có capability + benefit đã đo |
| tool_optimized | Thêm batch/filter/local reuse hợp lệ | Sau khi baseline context đúng |

### 9.2 Chính sách theo tác vụ

| Workload | Policy xuất phát | Cần đo trước khi nâng cấp |
|---|---|---|
| Một câu hỏi ngắn, một lượt | Context tối thiểu cần thiết | Thêm context có tăng tổng chi phí? |
| Coding nhiều vòng | Stable rules + lịch sử hợp lệ + tool output chọn lọc | Read/write token, vòng model, output |
| Hỏi nhiều câu trên cùng tài liệu | Giữ tài liệu nguyên vẹn trong context phù hợp | UNIC có reuse qua request/alias? |
| Agent chạy lâu | Context epochs, checkpoints, compaction có trigger | Chi phí tiếp tục lịch sử vs compact |
| Phiên nghỉ lâu | Resume đúng state, chấp nhận cache lạnh | Không gửi keepalive chỉ để giữ cache |
| Routing/backend đổi | Giữ UNIC contract; ghi transition nếu được báo | Native state và usage còn hợp lệ? |

### 9.3 Chọn explicit cache khi nào

Chỉ khi đồng thời: UNIC công bố hoặc probe xác nhận exact option được hỗ trợ (không chỉ HTTP 200); write/read quan sát được hoặc billing đủ dữ liệu; nội dung reuse đủ cao trong khoảng thời gian hữu ích; không hỏng role/native history/tool continuation; chi phí tổng có lợi so với implicit/stable-context baseline. HTTP 200 có thể là accepted-but-ignored.

### 9.4 Compact dựa trên quyết định, không theo con số tùy ý

Trigger cần benchmark: context sắp chạm giới hạn hữu dụng (đã chừa ngân sách output/tool result); lịch sử nhiều log thừa/bước hoàn thành/dữ liệu lỗi thời; task chuyển phase mới với trạng thái mô tả gọn được; chi phí lượt còn lại lớn hơn chi phí compact + mất cache. Không hard-code "đến 70% thì compact" trước khi có dữ liệu. Checkpoint giữ: mục tiêu, ràng buộc user, quyết định chốt, file đã sửa + version, kiểm tra đã chạy, kết quả, lỗi còn lại, việc tiếp theo, state handle. Không compact giữa tool call chưa có result nếu protocol không hỗ trợ. Khi compact → epoch mới.

## 10. Tool calling — tối ưu phần ukit có thể kiểm soát

### 10.1 Tối ưu bằng prompt trước (policy runtime ngắn, cần A/B trước khi bật mặc định)

1. Trước khi gọi tool, xác định dữ liệu nào còn thiếu để hoàn thành yêu cầu.
2. Dùng bằng chứng đã có nếu còn hợp lệ; kiểm tra version trước khi tái sử dụng.
3. Gom các thao tác đọc độc lập khi interface hỗ trợ.
4. Thao tác có phụ thuộc → chờ kết quả cần thiết rồi mới quyết định bước sau.
5. Ưu tiên truy vấn có phạm vi và output đủ để kiểm chứng.
6. Kết quả bị cắt/chưa đủ → mở rộng có mục tiêu.
7. Tool lỗi → phân biệt lỗi tham số, lỗi tạm thời, trạng thái chưa biết.
8. Sau thay đổi, chạy kiểm tra phù hợp với rủi ro và yêu cầu repo.
9. Điều kiện hoàn thành đã đạt → trả kết quả; chỉ kiểm tra thêm cho rủi ro còn lại cụ thể.

Không đưa toàn bộ research matrix vào runtime prompt. Không ghi "luôn gọi ít nhất N tools" hay "tối đa N tools cho mọi task".

### 10.2 Tối ưu interface

| Tool hiện tại có vấn đề | Thay đổi đề xuất | Lợi ích cần kiểm chứng |
|---|---|---|
| Đọc cả file dù chỉ cần một hàm | Range/symbol-based read | Giảm input thừa |
| Search trả quá nhiều hit | Scope, limit, context lines, pagination | Giảm vòng lọc bằng LLM |
| Mỗi API lookup cần một lượt model | Tool tổng hợp theo workflow | Giảm model round trips |
| Output chỉ có ID khó hiểu | Thêm tên và trường cần quyết định | Giảm lookup bù |
| Truncate không thông báo | truncated, next_cursor, total_estimate | Tránh kết luận thiếu dữ liệu |
| Tool trùng chức năng | Namespacing/mô tả ranh giới rõ | Giảm chọn nhầm tool |

Không gom search + mutation thành một tool khó kiểm soát chỉ để giảm count — giữ ranh giới quyền và khả năng kiểm chứng.

### 10.3 Batch và parallelism

Ví dụ sửa login: tìm route + middleware + test liên quan trong một batch đọc độc lập; biết file liên quan rồi → đọc đoạn cần thiết trong batch tiếp theo; không patch trước khi đủ dữ liệu; không chạy test phụ thuộc patch trước khi patch hoàn tất. Kết quả không theo thứ tự phải gắn đúng call ID; history append theo quy tắc protocol, không theo lịch network. Một code block gọi 10 tools vẫn là 10 tool executions — báo cáo ghi đúng dù chỉ một model turn.

### 10.4 Local tool-result cache

Chỉ cho tool đọc có predicate xác định freshness. Key nội bộ: `tool_name + tool_version + canonical_args + workspace_scope + dependency_fingerprint`. File đọc → content hash hoặc version đáng tin của host (chỉ mtime có thể không đủ). Search → dependency là corpus/index version, không chỉ query. Không cache mutation thành "đã làm". MVP có thể chỉ phát hiện duplicate reads trước, chưa cache tự động.

### 10.5 Programmatic orchestration qua host

Nếu host có code execution/orchestration an toàn theo quyền hiện có → thử workflow xác định (tìm → đọc hàng loạt → lọc → trả bảng tóm tắt). Không đưa vào MVP một runtime code execution mới.

### 10.6 Stopping và retry

Hoàn thành dựa trên output đúng + kiểm tra cần thiết + không còn blocker. Retry chỉ khi nguyên nhân xử lý được; retry cùng thao tác phải không nhân đôi side effect. Ngưỡng retry là cấu hình host, không ép model "cố đến khi được" vô hạn.

## 11. Telemetry và tính chi phí qua UNIC

### 11.1 Record chuẩn hóa (contract tối thiểu — implementation nên dùng decimal/money type + usage_mapping_version)

`UsageRecord`: logicalTurnId, clientAttemptId, unicRequestId?, sessionId, contextEpoch, modelAliasRequested, backendReported?, observationLevel ("unic_boundary"|"host_partial"|"ui_only"), inputTotal, inputUncached, cacheRead, cacheWrite, outputTotal, reasoningTokens, reasoningIncludedInOutput, rawUsageSchemaId, reportedCost, estimatedCost, currency, rateCardId, quotaConsumed, quotaUnit, ttftMs, firstUsefulOutputMs, totalMs, status ("success"|"error"|"cancelled"|"partial") — các trường số/cost đều `| null`.

### 11.2 Không đếm trùng input

Sau khi xác minh schema, chuẩn hóa input thành nhóm không chồng lấn: `input_total = input_uncached + cache_read + cache_write` — invariant của schema nội bộ, không phải công thức áp mù. UNIC báo input_tokens đã gồm cached → không cộng lại. Field input chỉ là uncached → cộng đúng nhóm còn lại. Không đủ dữ liệu phân tách → null + cờ không đầy đủ. Cache write nhiều TTL/rate → `input_billing_buckets[]` (kind, tokens, rate, provenance). Reasoning là tập con output → không cộng thêm. Tool fees/priority tier/long-context pricing cần category riêng khi contract quy định.

### 11.3 Công thức chi phí

`estimated_cost = sum(tokens_in_bucket * price_per_million / 1_000_000) + tool_fees + other_verified_fees` với rate card UNIC đã xác minh. UNIC trả billed cost → giữ riêng reported vs estimate, đối soát sai lệch. Không có bảng giá UNIC → không dùng giá upstream gắn nhãn "tiền bạn tiết kiệm"; có thể thêm mô phỏng upstream tham khảo với nhãn rõ ràng.

### 11.4 Điểm hòa vốn minh họa (KHÔNG phải giá UNIC)

Prefix P dùng N lần; đọc cache hệ số r, ghi đầu hệ số w; mỗi lượt thêm D token không cache: cần `N > (w - r) / (1 - r)` để cache có lợi. Ví dụ w=1,25, r=0,1 → cần ít nhất 2 lần dùng. Thực tế miss/routing đổi/giá khác → tính lại từ usage record từng lượt.

### 11.5 Cache hit rate và coverage

`token_cache_hit_rate = sum(cache_read) / sum(input_total)`; `request_cache_hit_rate = requests_with_cache_read_gt_zero / requests_with_known_cache_usage`; `usage_coverage = requests_with_known_cache_usage / all_requests`. Luôn báo coverage; không lấy mean các tỷ lệ từng request khi muốn token-weighted; không đếm missing usage thành miss và không loại nó để giấu coverage thấp. Cache hit rate chỉ là reuse được UNIC báo — chưa xác định cache ở lớp nào; không cộng hai counters gateway + upstream khi chưa biết overlap.

### 11.6 Chi phí trên tác vụ hoàn thành đúng

`cost_per_success = total_cost_of_all_attempted_tasks / number_of_successful_tasks` — numerator gồm cả task thất bại và retry có phí; 0 thành công → báo không xác định/vô hạn, không báo 0. Subscription: tách fixed fee khỏi marginal cost; không quy đổi token giảm thành request tăng khi chưa biết quota policy.

### 11.7 Dữ liệu log tối thiểu

Metadata/hashes mặc định; raw content chỉ khi debug thực sự cần. Không log Authorization, API key, signed URL. Không sửa payload gửi đi cho khớp bản log đã redacted. Dữ liệu replay quản lý riêng với trace analytics.

## 12. Benchmark — thiết kế để chứng minh thay đổi nào có ích

### 12.1 Các biến thể

| Variant | Thay đổi | Mục đích |
|---|---|---|
| A | Ukit hiện tại qua UNIC | Baseline sản phẩm thực tế |
| B | Chỉ ổn định cách render context, giữ ý nghĩa | Đo lợi ích context layout |
| C | B + UNIC cache options đã xác minh (nếu có) | Đo explicit policy riêng |
| D | B/C tốt hơn + tool policy/interface | Đo giảm vòng điều phối |
| E | D + compaction/selective skill experiment | Thí nghiệm sau MVP |

Không gọi A là "no cache" nếu UNIC có implicit caching — A là current behavior; C có thể không áp dụng được.

### 12.2 Hai bộ benchmark tách biệt

**Cache microbench:** payload cố định, thay một yếu tố mỗi lần; output ngắn nhất quán — kiểm tra mechanics/usage mapping/behavior qua UNIC. **Task benchmark:** agent làm việc thật trong sandbox/worktree reset được; kiểm tra bằng tests/oracle — mục tiêu chất lượng, chi phí, tổng thời gian, không chỉ cache hit.

### 12.3 Bộ tác vụ coding khởi đầu (30 task = mức khởi đầu, không phải kết luận thống kê mạnh)

Sửa lỗi nhỏ có test sẵn (6, test lỗi trước đạt sau); feature qua nhiều file (6, acceptance tests + diff đúng phạm vi); refactor giữ behavior (5, existing tests + API contract); tìm nguyên nhân từ log (5, root cause khớp evidence); hiểu codebase trả lời có nguồn (4, file/symbol references đúng); phiên dài có checkpoint/resume (4, không mất yêu cầu/decision). Pilot 6 task để phát hiện lỗi instrumentation. Giữ một phần tasks held-out — không sửa prompt riêng cho đáp án benchmark rồi đánh giá trên chính tập đó.

### 12.4 Ma trận cache microbench

| ID | Thí nghiệm | Giữ nguyên | Thay đổi | Kết quả cần xem |
|---|---|---|---|---|
| M01 | Lặp nguyên request | Body/config | Số lần lặp | Cache onset và usage |
| M02 | Chung prefix, khác câu hỏi | Rules/reference | Tail user | Prefix reuse thực tế |
| M03 | Dynamic marker đầu/cuối | Nội dung tác vụ | Vị trí marker | Mức mất reuse |
| M04 | Tool registry cố định | Tools/schema | Tail | Usage và latency |
| M05 | Sửa một tool description | History còn lại | Tool schema | Invalidation behavior |
| M06 | Skill nạp theo phase | Base rules | Skill set ở ranh giới phase | Tổng cost, chất lượng |
| M07 | Append history | Old turns | New turn | Reuse tăng theo lịch sử? |
| M08 | Compaction epoch | Task/goal | History representation | Cache loss và lợi ích tổng |
| M09 | Stream/non-stream | Task/config hợp lệ | Transport mode | Usage/continuation parity |
| M10 | Giữ state/resume | UNIC session contract | Pause/restart | Correctness, missing fields |
| M11 | Delayed repeats | Payload | Khoảng nghỉ theo TTL đã biết | Observed eviction, không suy SLA |
| M12 | Concurrency nhỏ | Alias/payload family | 1 vs vài requests độc lập | Routing/cache/latency |
| M13 | Metadata backend đổi | UNIC contract | Backend do UNIC báo | State continuity và cache |
| M14 | Unknown backend | Contract chung | Omit backend metadata | Ukit vẫn chạy được |
| M15 | Missing usage fields | Response fixture | Thiếu từng field | Null/coverage đúng |
| M16 | Optional param bị bỏ/reject | Task | Capability fixture | Không false-positive support |
| M17 | Alias mới | Generic UNIC protocol | Alias name | Không whitelist/reject theo hãng |
| M18 | Internal failover không lộ | Client trace | Response không có route info | Chẩn đoán giữ unknown |

M13 không yêu cầu tự ép routing nếu UNIC không expose — fixture contract cho correctness, natural observations cho production; hai nguồn evidence tách biệt.

### 12.5 Kiểm soát nhiễu

Cố định model alias, tool versions, repo commit, effort settings, request options theo từng experiment. Alias cố định không chứng minh backend cố định. A/B theo task, lặp nhiều lần, đảo thứ tự chạy có kiểm soát. Khung warm/cold chọn trước — không để A warm cache cho B rồi kết luận B tốt hơn. Không có cache isolation/reset → cohort nội dung mới tương đương + báo "cold candidate". Marker thí nghiệm nhất quán, không chứa instruction ảnh hưởng đáp án, không mang vào production. Warmup/failed requests nằm trong cost report (nếu loại phải ghi rõ). Mỗi run reset workspace độc lập. Không dùng nhiệt độ/seed như bảo đảm deterministic output nếu backend không hỗ trợ.

### 12.6 Cỡ mẫu và gate chất lượng

Pilot: 6 task × 2 variants × 2 repeats = 24 runs trên một alias sau khi offline checks đạt. Xác nhận: 30 × 2 × 3 = 180 runs, chỉ khi budget đã cấu hình. Không nhân toàn bộ 5 hãng × aliases × 18 microbench × repeats. Các con số là sizing đề xuất, không phải lệnh chạy trả phí — runner phải tính cost estimate trước.

### 12.7 Tiêu chí đánh giá đề xuất

Hard gate: không sai protocol, không mất required continuation state, không vi phạm quyền, không double-execute mutation. Quality gate: không regression trên critical tasks; success rate không giảm quá margin đã chốt. Optimization target tham khảo: giảm cost_per_success ≥15% hoặc p95 latency ≥15% mà không làm metric chính khác xấu đáng kể (mục tiêu nội bộ, không cam kết). Mẫu nhỏ → ghi "chưa đủ bằng chứng", không ghi "quality unchanged". Không quan sát được giá UNIC → chỉ kết luận token/latency/tool effects; money-saving gate pending.

### 12.8 Báo cáo kết quả bắt buộc

Bảng theo variant: task success/total, observed cost + coverage, cost_per_success nếu đủ dữ liệu, input/cache/output, logical turns, HTTP attempts, tool executions, p50/p95; kèm run IDs, repo commit, prompt version, contract/rate card version, ngày chạy, limitations. Báo paired differences theo task + confidence interval nếu sample đủ — không chỉ trung bình tổng che regression nhóm task khó.

## 13. Roadmap triển khai theo gate

| Phase | Mục đích | Đầu ra | Phụ thuộc | Gate ra |
|---|---|---|---|---|
| P0 — Audit | Xác định ownership + UNIC contract | Inventory, source map, unknowns | Repo/config | Chọn Track A/B/C |
| P1 — Observe | Đo hiện tại | Trace schema, usage mapping, baseline pilot | P0 | Số liệu không đếm trùng |
| P2 — Stable context | Sửa nguồn biến động do ukit | Deterministic render, prompt policy, diff diagnostics | P1 | Offline invariants + A/B |
| P3 — UNIC capability | Tận dụng cache options nếu có | Registry, protocol adapter, bounded probes | P1–P2 | Verified hoặc fallback rõ |
| P4 — Tool workflow | Giảm vòng model/thông tin thừa | Batch/filter/duplicate diagnostics | P1–P2 | Quality + cost/latency gate |
| P5 — Session | Resume/compaction/backend change | Epochs, continuation tests | P3–P4 | Không mất state |
| P6 — Rollout | Triển khai có rollback | Flags, release notes, dashboards | Gates trước | Canary đạt |
| P7 — Maintain | Theo dõi UNIC/backend drift | Contract refresh, regression probes | P6 | Alias mới không cần sửa core |

**P0 (1–3 ngày):** audit repo theo §3; đọc config hiện có để biết exact UNIC protocol/alias (không yêu cầu nhập lại); tìm tài liệu UNIC từ URL/config repo cung cấp, không đoán service cùng tên; map nguồn upstream §2 thành câu hỏi cho UNIC; chốt capability bắt buộc/optional; chọn một task/route làm vertical slice. Kết quả: audit.md, unic-contract.md, evidence-matrix.md, unknowns.md, mvp-scope.md.

**P1 (2–4 ngày nếu có transport hook):** trace tại boundary gần UNIC nhất; capture logical segment hashes + final request fingerprint; parse raw usage với fixtures + disjoint billing buckets; tách logical turn/client retry/internal attempts; p50/p95 clock monotonic; offline pilot rồi live pilot trong budget sẵn có. Gate: usage reconciliation đúng trên fixtures, không log secret, baseline report nêu coverage/scope. Thiếu live access không chặn offline tooling nhưng không gắn nhãn measured/live.

**P2 (2–5 ngày):** loại biến động từ phần rules ukit sở hữu; chuẩn hóa thứ tự khi tạo segments/registry, không sort history; chia base rules/project rules/skill manifests/updates; version prompt templates + linter dynamic placeholders + rule duplication; diagnostic so sánh hai request chỉ rõ first divergence; A/B giữ thay đổi chỉ khi correctness đạt. Gate: cùng logical inputs render ổn định; roles không đổi; không kéo dài prompt vô ích để săn cache.

**P3 (2–5 ngày, có thể nhỏ hơn nếu UNIC chỉ implicit):** registry mở + evidence scopes; validate optional params theo contract; cache options mapping chỉ khi UNIC support; unknown alias/backend qua generic contract; thử reject/ignore/missing metadata bằng fixtures; explicit vs implicit nếu có evidence + budget. Gate: không switch-case theo năm hãng; không API key upstream; không pin provider; params unsupported không làm request hỏng âm thầm.

**P4 (3–6 ngày, giới hạn 2–3 pain points lớn nhất):** đếm duplicate reads + vòng lookup gom được; sửa tool description/input/output trước khi thêm tool mới; batch independent reads, preserve result IDs/thứ tự; concise output có expand path; local cache cho một read tool nếu invalidation rõ; benchmark variant D + điều kiện hoàn thành. Gate: không giảm test cần thiết; không mất bằng chứng; backend calls và model turns báo riêng.

**P5 (2–4 ngày):** checkpoint đủ goal/constraints/evidence; resume đúng contract; compaction theo epoch; fixtures cho backend đổi/metadata thiếu/continuation lỗi. Gate: correctness task dài không giảm; replay không nhân đôi side effects; unknown backend không crash.

**P6/P7 (1–3 ngày setup + quan sát):** observe mode mặc định trước; stable-context cho cohort nhỏ; bật từng optimization có gate riêng; rollback flags independent theo context/cache/tool policy; regression probes khi UNIC contract/SDK/alias đổi; refresh rate card theo ngày hiệu lực. Critical path: P0 → P1 → P2 → một optimization đo được → rollout. P3 explicit có thể không cần nếu UNIC không expose.

## 14. Backlog dev có thể chuyển thành issues (P0 = cần cho đúng/MVP; P1 = optimization sau khi đo; P2 = mở rộng khi có bằng chứng)

**E1 — Audit, contract và nguồn dữ liệu:** UKC-001 (P0/M) audit ownership ukit/host/UNIC — file paths thật, điểm can thiệp, Track A/B/C. UKC-002 (P0/S) inventory UNIC endpoint/alias/protocol — không key trong report, missing giữ unknown (dep 001). UKC-003 (P0/M) evidence matrix + UNIC contract — mỗi claim có scope/source/status; upstream không là UNIC guarantee (dep 002). UKC-004 (P0/S) ADR chọn MVP integration point — phương án nhỏ nhất + phần không làm (dep 001–003).

**E2 — Quan sát và accounting:** UKC-005 (P0/M) transport/host trace hook — observability level, request ID, timings; không secret (dep 004). UKC-006 (P0/M) usage schema mapping — fixture inclusive/disjoint/missing/stream đạt, không double-count (dep 003,005). UKC-007 (P0/M) cost engine theo rate card UNIC — effective date/tier, reported vs estimated; thiếu giá giữ unknown (dep 006). UKC-008 (P0/S) metric aggregator — weighted cache rate + coverage, cost_per_success gồm failures (dep 006–007). UKC-009 (P0/M) baseline harness — offline replay + task suite nhỏ tái lập được (dep 005–008).

**E3 — Stable context:** UKC-010 (P0/M) typed segments — authority/origin/version/sequence, giữ raw content (dep 004). UKC-011 (P0/M) deterministic renderer — input/config giống nhau cho cùng output; không sort history (dep 010). UKC-012 (P1/S) static-rule linter — bắt dynamic metadata + duplication có vị trí (dep 010–011). UKC-013 (P0/M) request diff diagnostics — first visible divergence, scope, confidence (dep 005,011). UKC-014 (P1/M) skill/task-scoped loading — không nạp toàn bộ kit; behavior critical tasks giữ đúng (dep 009,011).

**E4 — UNIC capability và continuation:** UKC-015 (P0/M) open capability registry — backend names là open strings; unknown alias không bị whitelist chặn (dep 003). UKC-016 (P0/M) request option validation — unsupported omit/report; required capability lỗi rõ (dep 015). UKC-017 (P0/M) native state round-trip — không dựng next request từ UI projection; stream fragments đúng (dep 005,016). UKC-018 (P1/M) optional explicit cache policy — chỉ bật khi support + probe có evidence; không bắt buộc MVP (dep 009,015–017). UKC-019 (P0/S) contract drift handling — stale/conflicting capability không verified vĩnh viễn (dep 015–017).

**E5 — Tool efficiency:** UKC-020 (P1/S) duplicate tool diagnostics — phân biệt read trùng hợp lệ và read sau mutation (dep 005,009). UKC-021 (P1/M) independent-read batching — không batch dependency/mutation sai; map call IDs chính xác (dep 017,020). UKC-022 (P1/M) concise output + expand — truncation rõ, đủ source IDs/range đọc tiếp (dep 020). UKC-023 (P2/M) local cache một read tool — invalidate theo dependencies; không reuse stale (dep 020,022). UKC-024 (P1/S) completion/retry policy — dừng khi done, không bỏ required checks, retries hữu hạn (dep 009,020).

**E6 — Session, benchmark và rollout:** UKC-025 (P1/M) context epoch/checkpoint — resume giữ constraints/evidence; không compact dangling tool (dep 017). UKC-026 (P0/M) UNIC routing fixtures — backend missing/new/change không crash; không đoán identity (dep 015–017). UKC-027 (P0/M) comparative benchmark report — tách A/B/C/D, coverage/quality/cost/latency, không fabricated live results (dep 009,011,026). UKC-028 (P0/S) feature flags + rollback — tắt từng policy về baseline không hỏng session (dep 011,016). UKC-029 (P1/S) maintenance/upgrade guide — thêm alias/capability/rate card bằng config + tests (dep 019,027–028). UKC-030 (P1/S) final implementation handoff — file changes, commands thật, gates, limits, rollback đầy đủ (dep 027–029).

Không thực hiện tất cả ticket như một đợt rewrite — chia PR nhỏ review/rollback độc lập. Track A → chuyển ticket runtime không khả thi thành host integration requirements có owner, không tạo module giả.

### 14.1 Thứ tự PR đề xuất

1. PR research/audit (không đổi runtime) → 2. PR telemetry + usage fixtures (observe-only) → 3. PR deterministic context + linter + diagnostics → 4. PR UNIC capability/continuation validation + unknown-backend tests → 5. PR tool optimization đầu tiên có evidence → 6. PR optional cache policy nếu applicable → 7. PR benchmark report, flags, rollout docs. Số PR/tên phù hợp repo. Không tự publish/deploy production chỉ vì roadmap hoàn thành.

## 15. Test plan — kiểm tra rủi ro thực tế

### 15.1 Unit/contract tests bắt buộc

| ID | Input/condition | Expected |
|---|---|---|
| T01 | Cùng source/config render nhiều lần | Stable bytes/hash |
| T02 | Clock/request ID đổi ngoài prompt | Stable model-visible rules |
| T03 | User đổi yêu cầu ở lượt mới | Tail đổi; old history không bị rewrite |
| T04 | Thứ tự source discovery ngẫu nhiên | Stable source-owned ordering |
| T05 | Code có whitespace có ý nghĩa | Content nguyên vẹn |
| T06 | Tool call nhiều stream fragments | Arguments/IDs assemble chính xác |
| T07 | Assistant có native continuation fields | Chỉ projection UI bỏ field; request giữ field bắt buộc |
| T08 | Unknown backend, alias mới | Generic UNIC contract hoạt động |
| T09 | Backend metadata đổi giữa turns | Event được ghi; không tự convert opaque state |
| T10 | Optional cache option unsupported | Omit/report hoặc lỗi cấu hình rõ trước send |
| T11 | Usage inclusive input | Cache read không cộng hai lần |
| T12 | Usage disjoint input | Tổng input bằng tổng nhóm |
| T13 | Missing cache usage | Null + coverage giảm, không zero |
| T14 | Reasoning là subset output | Không double-charge |
| T15 | Write tokens nhiều rate | Cost tính đúng theo buckets |
| T16 | Stream usage cumulative | Không cộng mọi snapshot cumulative |
| T17 | SDK retry + host attempt | Logical turn không đếm thành nhiều task |
| T18 | File đổi sau lần đọc | Local cache invalidate |
| T19 | Tool result bị cắt | Có đường expand + cờ truncated |
| T20 | Mutation timeout | Không tự thực thi lại thiếu kiểm tra/idempotency |
| T21 | Compact khi tool result chưa về | Hoãn hoặc dùng cơ chế protocol-supported |
| T22 | Subscription không có meter | Quota savings unknown |
| T23 | Rate card stale/conflicting | Không báo estimate như billed cost |
| T24 | Feature flag off | Baseline path hoạt động, session không corrupt |

### 15.2 Fixture accounting minh họa (synthetic — không gắn vendor name khi chưa lấy từ UNIC thực tế)

```json
{"schema_case": "inclusive_input_example", "raw": {"input_total": 1000, "cached_subset": 800, "output": 100}, "expected": {"inputTotal": 1000, "inputUncached": 200, "cacheRead": 800, "cacheWrite": 0, "outputTotal": 100}}
{"schema_case": "disjoint_input_example", "raw": {"ordinary_input": 100, "cache_read": 800, "cache_write": 100, "output": 50}, "expected": {"inputTotal": 1000, "inputUncached": 100, "cacheRead": 800, "cacheWrite": 100, "outputTotal": 50}}
{"schema_case": "cache_usage_unknown_example", "raw": {"input_total": 1000, "output": 100}, "expected": {"inputTotal": 1000, "inputUncached": null, "cacheRead": null, "cacheWrite": null, "outputTotal": 100}}
```

### 15.3 Các test KHÔNG nên viết

Snapshot toàn bộ prose chỉ để buộc wording không đổi; test khẳng định provider cache hit luôn 100% ở request thứ hai; test yêu cầu backend nằm trong năm tên hãng; test coi mọi HTTP 200 là chứng minh explicit cache hoạt động; test đếm "ít tool call hơn" là pass dù task sai; test live không giới hạn chi phí trong mọi CI commit.

### 15.4 CI và live tests

Offline tests chạy thường xuyên; live probes tách job/manual theo budget/config — không tự dùng API key mới hay bypass access controls. Chưa có live access → hoàn thành offline implementation + ghi live verification pending. Không dùng kết quả mock tuyên bố tiết kiệm production. CI artifact phải có `data_origin=synthetic|recorded|live`.

## 16. Rollout, fallback và vận hành

### 16.1 Các bước rollout

Observe-only (telemetry không đổi payload, không lộ dữ liệu) → stable-context canary (cohort nhỏ, theo dõi quality/cost/latency) → tool optimization canary (từng thay đổi độc lập) → optional explicit cache (rieng contract scope đã xác minh) → mở rộng khi đủ mẫu, không chỉ vì một task rẻ hơn.

### 16.2 Điều kiện rollback

Protocol errors mới hoặc mất native state; sai mapping token (cost âm/đếm trùng); critical task regression; p95/cost_per_success xấu vượt margin; optional parameter behavior đổi sau UNIC/SDK update. Rollback một optional feature → giữ path request chuẩn hoạt động; không xóa lịch sử đang dùng hay đổi model/alias âm thầm để che lỗi.

### 16.3 Capability drift

Registry cần checked_at, contract_version, scope, evidence, stale_after nếu có policy. Backend mới không phải lỗi; contract thay đổi mới có thể cần revalidation. Alias giữ tên nhưng backend đổi + không metadata → chỉ đo distribution theo alias + thời gian; không kết luận identity từ tỷ lệ token hay văn phong.

### 16.4 Dashboard tối thiểu (Markdown/CLI table đủ cho MVP)

Theo UNIC alias/contract: task success, cost coverage, cache read rate, latency. Theo prompt version: first-divergence categories + nguồn biến động. Theo tool: execution count, duplicate candidates, result tokens, error rate. Theo session epoch: context growth, compaction events, resume failures. Unknowns: thiếu backend metadata, missing usage, unverified price, unsupported cache options.

## 17. Cấu trúc deliverables đề xuất (chọn thư mục theo quy ước repo — không tạo đầy đủ nếu repo đã có nơi tương đương)

| Artifact | Nội dung |
|---|---|
| docs/context-optimization/audit.md | Ownership, integration points, route inventory |
| docs/context-optimization/unic-contract.md | Contract xác minh, unknowns, sources |
| docs/context-optimization/evidence-matrix.md | Claim/status/scope/checked date/probe |
| docs/context-optimization/implementation-plan.md | File changes, dependencies, gates |
| docs/context-optimization/decisions/ | ADRs quan trọng |
| docs/context-optimization/benchmark-report.md | Baseline + variants, chi phí/quality/latency |
| docs/context-optimization/rollout.md | Flags, canary, rollback |
| config/.../unic-capabilities.* | Registry theo cấu trúc repo |
| config/.../unic-rate-cards.* | Giá có nguồn + ngày hiệu lực, nếu có |
| tests/.../usage-fixtures/ | Synthetic/recorded fixtures có nhãn |
| tests/.../session-fixtures/ | Stream, continuation, backend unknown/change |
| benchmarks/.../tasks/ | Task definitions + oracle |
| benchmarks/.../runs/ | Metadata/metrics; raw content theo policy |

### 17.1 Commands đề xuất, CHƯA tồn tại (ý tưởng UX — dùng command convention đang có, không tạo CLI mới nếu scripts hiện tại đáp ứng)

`ukit context audit` · `ukit context lint` · `ukit context diff <trace-a> <trace-b>` · `ukit context explain <trace-id>` · `ukit benchmark run --suite <s> --variant <v> --budget <b>` · `ukit benchmark compare <run-a> <run-b>`

### 17.2 Diagnostic output mong muốn (minh họa cách chẩn đoán trung thực — không phải kết quả hệ thống hiện tại)

```
Observation: UNIC request boundary
Requested alias: <alias from trace>
Reported backend: unknown
Static segments: unchanged
First visible difference: latest user message
Reported cached input: unknown (field not present)
Money savings: not computable (UNIC rate card unavailable)
Next action: verify UNIC usage contract; do not infer a backend cache miss
```

## 18. Các ADR cần chốt

| ADR | Quyết định | Default đề xuất | Khi nào đổi |
|---|---|---|---|
| ADR-01 | Tích hợp ở đâu? | Extension point nhỏ nhất ukit sở hữu | Có blocker cụ thể |
| ADR-02 | Provider identity | UNIC transport + backend optional/open | UNIC contract yêu cầu khác |
| ADR-03 | Capability source | UNIC docs/probes theo scope | Có discovery API chính thức |
| ADR-04 | Cache matching policy | Preserve exact owned content | Không đổi chỉ vì marketing nói similarity |
| ADR-05 | Tool registry | Phase/task-scoped ổn định | Eval cho thấy lựa chọn khác tốt hơn |
| ADR-06 | Native continuation | Opaque store + protocol adapter | Contract định nghĩa cách chuyển đổi |
| ADR-07 | Cache optimization mode | Stable context trước, explicit optional | Benefit qua UNIC đã đo |
| ADR-08 | Cost source | UNIC rate card/reported billing | Không dùng upstream như giá người dùng |
| ADR-09 | Compaction | Epoch + boundary hợp lệ | Host có cơ chế managed tốt hơn |
| ADR-10 | Routing | Để UNIC quản lý | API hỗ trợ affinity + test chứng minh lợi ích |
| ADR-11 | Observability | Metadata/hashes, raw content off | Debug có nhu cầu rõ |
| ADR-12 | Unknown backend | Generic contract/fallback | Required capability thật sự thiếu |

Mỗi ADR ghi: context, options, decision, evidence, downside, rollback, revisit condition. Không tạo 12 quyết định hình thức nếu chỉ 3 quyết định ảnh hưởng kiến trúc — gộp khi hợp lý.

## 19. Failure modes và biện pháp cụ thể

| Failure mode | Hậu quả | Biện pháp |
|---|---|---|
| Chỉ sửa Markdown, host vẫn chèn dynamic text đầu prompt | Cache không cải thiện | Audit final boundary/partial visibility |
| UNIC silently drops cache options | Hiểu nhầm support | Verify qua usage/docs, không dựa HTTP 200 |
| UNIC routing khiến prefix sang backend khác | Hit giảm dù client ổn định | Ghi route metadata nếu có; không kết luận khi thiếu |
| SDK loại native reasoning/continuation | Tool turns lỗi hoặc chất lượng giảm | Native round-trip fixtures |
| Registry whitelist năm hãng | Backend mới làm crash | Open identities + generic protocol |
| Dùng bảng giá upstream tính tiền UNIC | Báo tiết kiệm sai | UNIC rate card hoặc unknown |
| Cache usage absent đổi thành 0 | Báo miss giả | Null + coverage |
| Prefix hash cục bộ coi là cache key server | Chẩn đoán sai | Tách fingerprint và provider-reported usage |
| Giữ toàn bộ context vì cache rẻ | Context bloat/quality giảm | Task-scoped loading + epoch budget |
| Compact mọi lượt | Mất continuity/reuse | Trigger có lý do, checkpoint đúng |
| Tool batching gom mutation phụ thuộc | Sai trạng thái | Dependency/side-effect rules |
| Local tool cache stale | Agent dùng code cũ | Dependency fingerprint/invalidation |
| Log tất cả raw payload | Rò dữ liệu | Analytics projection riêng |
| Giảm call bằng bỏ tests | Task sai nhưng rẻ | Quality oracle trước optimization |
| A warm cache cho B trong benchmark | Kết quả thiên lệch | Separate cohorts + documented cache state |
| Model alias đổi backend âm thầm | So sánh sai nguyên nhân | Service-level attribution + timeframe |
| Warmup/failed requests bị bỏ chi phí | Savings phóng đại | Tính tổng attempts + setup cost |

## 20. Definition of Done và quyết định dev

### 20.1 DoD research

Xác nhận ukit luôn gọi UNIC; không thiết kế bắt buộc API trực tiếp upstream. Audit repo + host ownership bằng file paths thật. Contract UNIC có evidence hoặc ghi rõ phần chưa có. Nguồn upstream chỉ là tham khảo, không gắn nhãn UNIC support. Có baseline, hoặc baseline plan + blocker live access trung thực. Có MVP nhỏ, phụ thuộc, metrics, cost budget, rollback.

### 20.2 DoD implementation

Cùng inputs/config render stable trong phạm vi ukit sở hữu. Role, chronology, tool IDs, continuation state đúng. UNIC alias/backend mới không cần sửa vendor enum core. Unknown/missing usage + capability biểu diễn đúng. Không double-count token/chi phí; giá theo UNIC hoặc unknown. Có feature flags + off path đúng. Tests theo §15 đạt. Không dùng API key upstream hay service mới ngoài scope.

### 20.3 DoD evaluation/release

Báo cáo phân biệt synthetic/recorded/live. Quality results cùng cost/latency, không chỉ cache hit. Chi phí failure/retry/setup được tính hoặc nêu phạm vi loại. Subscription quota chỉ báo khi có meter/policy đủ rõ. Gate chưa đủ bằng chứng ghi pending, không giả pass. Rollout/rollback + limitations bàn giao.

### 20.4 Decision tree bằng câu hỏi

Ukit có control request không? → Không: Track A + integration requirements, đừng dựng runtime giả. Có UNIC cache contract không? → Không: stable context + observation; explicit để unknown. Có usage không? → Không: đo payload/tool/latency, ghi cache unknown. Có giá/quota UNIC không? → Không: không tuyên bố tiết kiệm tiền/quota. Có quality oracle không? → Không: xây oracle nhỏ trước khi tối ưu mạnh. Optimization có lợi trên task đúng không? → Chưa rõ: giữ canary/experiment. Backend mới có tuân UNIC contract không? → Có: generic path, không thêm tên hãng vào core.

## 21. Master prompt — bản giao việc độc lập

> Bạn đang làm việc trong repository ukit. Hãy thực hiện một chương trình research → architecture → implementation → evaluation để tối ưu context, prompt caching và tool calling.
>
> **BỐI CẢNH QUAN TRỌNG**
> - Ukit chỉ gọi UNIC AI Provider. UNIC tự auto-route về backend có thể thay đổi linh hoạt.
> - Claude/Anthropic, OpenAI, DeepSeek, GLM và MiniMax chỉ là các backend tôi biết, KHÔNG phải whitelist hay danh sách provider duy nhất.
> - Không thiết kế năm adapter API trực tiếp tới các hãng. Không yêu cầu cấu hình API key riêng cho từng hãng. Không thay UNIC bằng router mới.
> - Backend có thể unknown hoặc xuất hiện hãng/model mới. Thiết kế dựa trên contract/capability UNIC thực sự expose.
> - Nếu tài liệu roadmap được đính kèm, xem đó là đề xuất cần audit, không phải mô tả code hiện tại.
>
> **MỤC TIÊU** — Giảm tổng chi phí trên một tác vụ hoàn thành đúng và giảm thời gian hoàn thành, qua: (1) context ổn định, ít biến động không cần thiết, tận dụng cache khi UNIC/backend cho phép; (2) prompt/rules/skills rõ ràng, chọn context đủ dùng, không nhồi toàn bộ kit; (3) giảm vòng model và tool work thừa bằng batch/filter/reuse có freshness, tool contracts, điều kiện hoàn thành tốt.
>
> **ĐIỀU KHÔNG ĐƯỢC ĐÁNH ĐỒNG** — Stable client prefix, reported cache hit, và tiền/quota thực sự tiết kiệm là ba kết quả khác nhau. Model turn, client HTTP attempt, tool execution, backend API call là bốn loại count khác nhau. Provider prompt cache, local tool-result cache, response cache là các cơ chế khác nhau. Upstream documentation không chứng minh UNIC hỗ trợ/pass-through cùng tham số hay cùng pricing.
>
> **GIAI ĐOẠN 1 — AUDIT REPO VÀ UNIC CONTRACT:** đọc instructions repo, cấu trúc skill/command/plugin, prompt builder, tools, session, SDK, provider config; xác định ukit sở hữu lớp nào; truy nơi request cuối dựng và gửi tới UNIC (ghi rõ nếu chỉ quan sát được một phần); lấy endpoint/protocol/model alias từ config hiện có (không in secret); tìm tài liệu UNIC từ URL/reference xác nhận, không đoán service theo tên; ghi những gì UNIC công bố (cache params, usage schema, backend metadata, state handles, routing/affinity, retries, pricing/quota); nghiên cứu docs upstream như nguồn giả thuyết; mỗi claim có evidence status (documented/measured/inferred/unknown/conflicting) + scope + ngày kiểm tra. Đầu ra: audit có file paths + integration points thật; UNIC contract matrix + unknowns; Track A/B/C; một vertical slice MVP.
>
> **GIAI ĐOẠN 2 — BASELINE VÀ THIẾT KẾ:** instrumentation tại boundary phù hợp (logical segment hashes, request fingerprint, request IDs, timings, raw usage schema); tách metadata analytics khỏi native continuation state + UI projection; normalize usage nhóm không chồng lấn (field thiếu = unknown/null); không cộng reasoning vào output nếu đã là subset, không cộng cache tokens hai lần; chi phí theo UNIC rate card có ngày hiệu lực (không có → money/quota unknown); registry mở theo UNIC endpoint/protocol/alias/contract scope; deterministic rendering giữ authority/chronology + native fields; task success oracle + baseline A + variants B/C/D; implementation plan có file changes, dependencies, tests, budget, gates, rollback.
>
> **GIAI ĐOẠN 3 — DEV THEO VERTICAL SLICES:** observe-only trước (telemetry/usage correctness + baseline); sửa phần context ukit sở hữu (bỏ timestamp/random metadata khỏi static instructions; stable ordering khi tạo rules/registry; không sort history hay sửa code content); diagnostics first client-visible divergence; bảo toàn native continuation state; optional cache params chỉ bật khi capability xác minh (HTTP 200 chưa đủ); backend unknown/new/change không cần thêm tên hãng vào core; tối ưu 2–3 tool pain points lớn nhất (batch độc lập, output gọn có expand, giảm duplicate read với freshness đúng); compaction epoch/checkpoint không cắt dangling tool calls; feature flags/rollback từng nhóm.
>
> **GIAI ĐOẠN 4 — EVALUATION VÀ HANDOFF:** offline invariants/contract fixtures trước, live probes chỉ trong access/budget cấu hình; thiếu key/docs/budget → hoàn thành offline khả thi + ghi live verification pending, không fabricate; benchmark A/B tránh A warm cache cho B; alias/backend metadata nếu có, không suy identity từ tên alias/văn phong; so sánh task success, cost_per_success gồm failures/retries, TTFT/p95/total time, tokens, model turns, tool executions; mẫu nhỏ → nêu confidence + limitations; bàn giao code changes, commands thật, reports, evidence links, flags/rollback, phần chưa xác minh.
>
> **QUY TẮC LÀM VIỆC** — Tận dụng kiến trúc/ngôn ngữ/test conventions hiện có; chỉ thêm module khi có trách nhiệm rõ. Tiếp tục research → plan → implementation trong scope được phép; không dừng chỉ để hỏi "có làm tiếp không". Hoàn thành phần không bị chặn trước khi hỏi thứ thực sự thiếu. Tuân quyền/instructions hiện hành; không tự tạo quyền, bypass, thay route né hạn chế. Không chạy live benchmark lớn thiếu budget; không publish/deploy production ngoài scope. Không giảm chất lượng/bỏ tests cần thiết để đạt ít calls. Không biến research brief dài thành runtime system prompt. Không tự sinh hàng loạt subagents.
>
> **TIÊU CHÍ HOÀN THÀNH** — UNIC là transport duy nhất trong thiết kế production. Không whitelist năm hãng; backend chưa biết dùng generic contract hoặc báo required-capability limitation rõ. Context deterministic trong phạm vi kiểm soát, roles/history/native state đúng. Accounting đúng, coverage/unknown trung thực. Ít nhất một vertical slice được implement + kiểm tra theo quyền hiện có. Mọi tuyên bố tiết kiệm gắn dữ liệu thật hoặc ghi rõ giả thuyết/mô phỏng. Có plan tiếp theo cho phần blocked; không gắn fake completed cho live gates chưa chạy.
>
> **BẮT ĐẦU NGAY** bằng audit repository và UNIC integration hiện tại, sau đó triển khai theo thứ tự phụ thuộc.

## 22. Prompts cho từng giai đoạn (dùng khi tách phiên — luôn đính kèm kết quả giai đoạn trước)

**22.1 Research chuyên sâu qua UNIC:** hoàn thiện research matrix cho UNIC endpoint/protocol/aliases thực tế; đối chiếu docs chính thức Claude/OpenAI/DeepSeek/GLM/MiniMax như nguồn tham khảo cơ chế, thiết kế mở cho backend khác; mỗi claim ghi source/date/scope/status, tách upstream documented khỏi UNIC verified; tập trung passthrough/normalize cache params, native continuation, usage semantics, billing/quota, routing metadata, affinity, stream/retry, unknown backend; chỉ ra mâu thuẫn docs + thí nghiệm tối thiểu; không điền unknown bằng suy đoán. Đầu ra: evidence matrix, UNIC contract, câu hỏi còn thiếu, 10 giả thuyết ưu tiên (expected impact × controllability × đo được), probe plan có budget.

**22.2 Architecture + implementation plan:** chốt kiến trúc nhỏ nhất qua UNIC; không tạo năm upstream adapters/whitelist/router mới; map mọi module vào file paths thật, host-owned ghi rõ; thiết kế stable context, capability registry, native-state round-trip, usage normalization, cost theo UNIC, tool efficiency, context epochs; ADR + backlog + test matrix + baseline/variant plan + flags; tách MVP bắt buộc vs optional explicit caching; kết thúc bằng vertical slice implement được ngay.

**22.3 Implement MVP:** vertical slice trong plan, tuân instructions repo; ưu tiên observe-only telemetry, usage fixtures, stable rendering, diagnostics tại UNIC boundary khả thi; không đổi semantics/authority/history, không strip native state, không gọi upstream trực tiếp; unknown backend/alias mới qua generic contract; tests cho input inclusive/disjoint/missing, stream assembly, role/order, flag off, backend metadata thiếu; live tests chỉ trong access/budget sẵn có; bàn giao thay đổi cụ thể, commands đã chạy, kết quả thật, rollback, next ticket.

**22.4 Benchmark + tìm nguyên nhân:** đánh giá current vs candidate qua UNIC; tách cache mechanics khỏi task quality (baseline có thể đã implicit-cache — không gọi là no-cache nếu không tắt được); ghi task success, all-attempt cost, coverage, tokens, turns, attempts, executions, p50/p95; tránh cache contamination, ghi state unknown khi không kiểm soát; backend không công bố → phân tích service/alias level; tìm optimization có lợi trên cost_per_success + chất lượng đạt gate; inconclusive nếu thiếu sample/usage/rate card; đề xuất giữ/sửa/rollback từng thay đổi với run IDs + evidence.

**22.5 Kiểm tra tương thích khi UNIC đổi backend:** fixture/contract scenarios: backend unknown/mới/reported đổi, missing usage, optional field rejected/ignored, stream interruption, session resume; không ép gọi backend cụ thể; tách synthetic khỏi live; tìm vendor-name branches, hard-coded pricing, schema assumptions có thể hỏng khi route đổi; sửa theo capability/contract, fallback chuẩn, không nhân đôi side effects; báo compatibility matrix + giới hạn chỉ UNIC giải thích được.

## 23. Kế hoạch hai ngày đầu tiên — bắt đầu nhỏ nhưng đo được (lịch tham khảo cho một người/agent; không bật đa agent)

**Ngày 1:** audit repo, xác định ukit/host/UNIC boundary, đọc config hiện có → ghi UNIC contract + unknowns, chọn một task coding có oracle → thêm trace metadata hoặc xác định hook khả thi, tạo synthetic usage fixtures → cuối ngày: plan vertical slice có file paths thật, gate, budget live nếu có. Kết quả tối thiểu: biết chỗ sửa thật, biết điều gì chưa đo được, không có quyết định whitelist provider.

**Ngày 2:** implement usage normalization + invariants quan trọng → loại một nguồn biến động static prompt có bằng chứng → so sánh request trước/sau bằng diagnostics, giữ semantics → offline tests + live smoke nhỏ nếu được phép → báo cáo: changed, measured, unknown, next ticket. Kết quả tối thiểu: một thay đổi review được + một cách đo được kiểm tra. Không cần dashboard lớn, adapter mọi hãng, hay chính sách routing mới.

## 24. Những câu hỏi còn thiếu (không cản việc bắt đầu)

Exact repository ukit và host/runtime tích hợp là gì? UNIC expose protocol nào, tài liệu/contract ở đâu? Model alias nào dùng nhiều nhất, có routing constraints công bố? Response UNIC có usage/billed cost/backend metadata gì? Billing là token/request/credit/subscription quota? Có live benchmark budget/access hiện hữu? Agent phải đọc repo/config/tài liệu sẵn có trước khi hỏi lại. Không có câu trả lời vẫn làm được: audit prompt/skill, deterministic rendering, fixtures, contract design, benchmark harness — chỉ kết luận/live gates phụ thuộc dữ liệu thiếu để pending.

## 25. Nguồn tham khảo và cách cập nhật

Nguồn chính thức đã tham khảo ngày 13/09/2026 — nguồn upstream, CHƯA có nguồn chính thức UNIC; không dùng các trang sau làm bằng chứng UNIC passthrough hay tính phí giống upstream:

| Nguồn | Dùng để nghiên cứu |
|---|---|
| Claude prompt caching | Cache boundaries, eligibility, usage, pricing mechanics |
| OpenAI prompt caching | Model/API differences, cache options, diagnostics |
| DeepSeek context caching | Best-effort prefix reuse, hit/miss fields |
| DeepSeek thinking mode | Native state khi dùng tools |
| GLM context caching | Implicit caching, usage |
| GLM thinking mode | Preserved thinking, endpoint defaults |
| GLM pricing | Giá theo model, không hard-code tỷ lệ chung |
| MiniMax passive cache | Passive/explicit distinction theo model/protocol |
| MiniMax explicit cache | Explicit options, usage mechanics |
| MiniMax tool use | Native assistant state/continuation |
| MiniMax pricing | Rate cards, tier |
| Writing effective tools | Tool interface, evaluation ideas |
| Advanced tool use | Programmatic orchestration như hướng thí nghiệm |

Khi cập nhật: giữ user constraint "UNIC duy nhất, backend linh hoạt"; kiểm tra lại nguồn + UNIC contract; ghi changelog cho capability/rate card; không thay measured bằng suy luận. Các con số benchmark và effort là mục tiêu/ước lượng đề xuất, không phải kết quả đã đạt.
