---
name: duraone
description: >
  DuraOne coding style — bộ quy tắc lập trình cá nhân của LeNK. Đây là skill CHÍNH và được dùng
  nhiều nhất trong UKit. LUÔN dùng skill này khi làm việc trên bất kỳ dự án nào theo phong cách
  DuraOne: tạo trang Vue mới, tạo component, viết composable, tạo API endpoint, viết SQL view /
  function / procedure, đặt tên file/folder, viết backend Python Sanic, tạo form, tạo grid/list,
  load dropdown data, xử lý datetime, validate form, thiết kế luồng tính năng, hay bất kỳ task code
  nào liên quan đến FE_DuraOne, BE_DuraOne, hoặc dự án cùng stack (Nuxt 3 + Sanic + PostgreSQL).
  Skill này là nguồn sự thật duy nhất — không đoán mò, không dùng raw input, không dùng new Date().
  Đọc reference phù hợp TRƯỚC KHI code bất kỳ thứ gì.
---

# DuraOne Skill — Phong Cách Code Cá Nhân

Đây là bộ quy tắc lập trình của **LeNK** cho toàn bộ hệ thống DuraOne.
Stack: **Nuxt 3 (Vue 3 Options API) + Python Sanic + PostgreSQL**.

---

## TRIẾT LÝ DURAONE: "NHÌN TÊN ĐOÁN VỊ TRÍ — DATA MAPPING 1:1"

> Đây là kim chỉ nam xuyên suốt. Mọi quy tắc bên dưới đều phục vụ triết lý này.

### 1. Kiến Trúc Độc Lập (Cross-Project)
- FE (Nuxt 3) và BE (Python Sanic) là **2 project tách biệt hoàn toàn**.
- **CẤM** tạo/đẻ file Python hoặc SQL vào project FE.
- **CẤM** viết mã Vue/JS vào project BE.
- Mỗi project có repo riêng, deploy riêng, không share code trực tiếp.

### 2. Data Mapping 1:1 với Database
- Thuộc tính trong object chứa data (đặc biệt `workingObj`) **BẮT BUỘC giữ nguyên gốc `snake_case`** y chang tên cột PostgreSQL.
- **CẤM AI tự ý convert sang camelCase** khi map data từ DB.
- ĐÚNG: `workingObj.id_user`, `workingObj.created_at`, `workingObj.full_name`
- SAI: `workingObj.idUser`, `workingObj.createdAt`, `workingObj.fullName`

### 3. Quy Tắc workingObj & Cấm Từ "form"
- Mọi trang chứa form bắt buộc dùng đúng một biến tên là **`workingObj`**.
- **CẤM từ khóa "form" trong tên biến:**
  - SAI: `formData`, `userForm`, `isFormValid`, `formErrors`, `submitForm`
  - ĐÚNG: `workingObj`, `userDetail`, `isValid`, `errors`, `saveData`
- workingObj chứa toàn bộ fields của form, mapping 1:1 với DB columns (xem mục 2 ở trên).

### 4. Đặt Tên Hàm — Phân Biệt Global vs Local
- **Global (Composables — `masterApi.js`, `utils.js`):** dùng `snake_case` + động từ hành động.
  - Ví dụ: `get_master_data()`, `format_date_string()`, `check_is_null_or_blank()`, `convert_to_dropdown()`
- **Local (methods trong Pages/Components):** dùng `camelCase`.
  - Ví dụ: `saveData()`, `closeModal()`, `loadDropdowns()`, `resetWorkingObj()`

---

## Tổng Quan Stack

| Layer | Technology |
|-------|-----------|
| Frontend | Nuxt 3, Vue 3 **Options API**, JavaScript, Ant Design Vue |
| HTTP Client | Axios + GZIP compression (`useRequest.js`) |
| State | `reactive()` trực tiếp — KHÔNG dùng Vuex/Pinia |
| Backend | Python Sanic (async), Blueprint pattern |
| DB Driver | `asyncpg` (async) / `psycopg2` + pandas (sync) |
| Database | PostgreSQL với schema `qas` (test) và `prd` (production) |
| UI Components | Ant Design Vue, AG Grid, ECharts |
| CSS | Bootstrap grid + SCSS |
| Package | Yarn (FE), pip (BE) |

---

## Quy Tắc Đặt Tên — QUAN TRỌNG

### Files & Folders
| Loại | Convention | Ví dụ |
|------|-----------|-------|
| Vue pages | PascalCase | `AgreementTodo.vue`, `UserList.vue` |
| Vue components | PascalCase | `ControlInput.vue`, `GridAG.vue` |
| Composables | camelCase | `masterApi.js`, `useRequest.js`, `state.js` |
| Folders (FE pages) | PascalCase | `Agreement/`, `Master/Users/` |
| Python files | snake_case | `db.py`, `v2_api.py`, `string_manage.py` |
| SQL files | snake_case | `v_agreement.sql`, `fn_get_agreement.sql` |

### Variables & Functions
| Loại | Convention | Ví dụ |
|------|-----------|-------|
| JS hàm LOCAL (methods trong page/component) | camelCase | `saveData()`, `closeModal()`, `loadDropdowns()` |
| JS hàm GLOBAL (composables: masterApi, utils) | snake_case + động từ | `get_master_data()`, `format_date_string()`, `check_is_null_or_blank()` |
| JS variables | camelCase | `workingObj`, `fromDate` |
| Data properties (map DB) | snake_case gốc | `workingObj.id_agreement`, `workingObj.created_at` — KHÔNG convert sang camelCase |
| DB field names | snake_case | `id_agreement`, `created_at` |
| ID fields | `id_` prefix | `id_agreement`, `id_user`, `id_type_of_media` |
| Boolean fields | `can_`/`is_`/`has_`/`show_` | `can_edit`, `is_locked`, `has_files` |
| API functions | `get_` prefix | `get_agreement_by_id`, `get_user_list_dropdown` |
| Dropdown functions | `_list_dropdown` suffix | `get_branch_list_dropdown()` |
| Constants | UPPER_SNAKE_CASE | `SESSION_KEY`, `MAX_RETRIES` |
| Python functions | snake_case | `get_table_columns`, `run_proc` |
| SQL views | `v_` prefix | `v_agreement`, `v_clearance_request` |
| SQL functions | `fn_` prefix | `fn_get_agreement`, `fn_get_review_list` |
| SQL procedures | `sp_` prefix | `sp_generate_running_no` |

---

## Khi Nào Đọc Reference Nào

Trước khi code bất kỳ thứ gì, đọc reference phù hợp:

- **Tạo trang Vue, component, form, grid** → đọc `references/frontend.md`
- **Viết API endpoint, backend logic, Python** → đọc `references/backend.md`
- **Viết SQL view, function, procedure** → đọc `references/sql.md`
- **Thiết kế luồng tính năng mới, project flow** → đọc `references/workflow.md`

---

## Luồng Tạo Tính Năng Mới (Quick Reference)

```
1. SQL Layer
   ├── Tạo view: qas.v_[entity]
   ├── Tạo function nếu cần filter: qas.fn_get_[entity]
   └── Tạo stored proc nếu cần logic: qas.sp_[action]_[entity]

2. Backend Layer
   ├── Generic endpoints đã có (/api/select, /api/save, /api/delete)
   └── Custom endpoint nếu cần business logic đặc biệt

3. Frontend Layer
   ├── masterApi.js: thêm function get_[entity]_by_id / get_[entity]_list
   ├── pages/[Feature]/[PageName].vue: trang chính
   └── components/: reuse ControlInput, ControlButton, GridAG, v.v.
```

Xem chi tiết trong `references/workflow.md`.

---

## Quick Rules (Không Được Vi Phạm)

1. **Vue dùng Options API** — KHÔNG dùng `<script setup>` hay Composition API
2. **ID field luôn prefix `id_`** — `id_agreement`, không phải `agreement_id`
3. **Boolean field luôn prefix** — `can_edit`, `is_locked`, không phải `editable`, `locked`
4. **Datetime LUÔN dùng `dayjs()`** — KHÔNG dùng `new Date()`, `Date.now()`, `.getFullYear()`, v.v.
   - `dayjs().year()` thay `new Date().getFullYear()`
   - `dayjs().startOf("month").format("YYYY-MM-DD")` thay chuỗi string thủ công
   - Mọi biến date trong `data()` phải khởi tạo bằng dayjs
5. **CẤM TUYỆT ĐỐI GỌI API RAW — KHÔNG fetch(), KHÔNG axios.get/post/put/delete():**
   - MỌI luồng giao tiếp với server BẮT BUỘC phải dùng các hàm định nghĩa sẵn từ `composables/useRequest.js`.
   - **Nếu phát hiện code sinh ra chứa `fetch(...)`, `axios(...)`, `axios.get(...)`, `axios.post(...)` → LÀM LẠI NGAY LẬP TỨC.**
   - Ba hàm hợp lệ DUY NHẤT:
     - `request(url, data, method)` — Gọi API chuẩn có GZIP + loading state (mặc định GET/POST qua wrapper này)
     - `requestForm(url, formData)` — Dành riêng cho upload file (multipart/form-data)
     - `request_origin(url, data)` — Gọi custom endpoint (không qua generic `/api/select`)
   - KHÔNG CÓ NGOẠI LỆ. Kể cả khi "chỉ test nhanh", "chỉ gọi 1 lần", hay "endpoint bên ngoài" — vẫn phải dùng 3 hàm trên.
6. **Schema luôn dùng `get_schema()`** — không hardcode `qas` hay `prd`
7. **Không dùng Vuex/Pinia** — dùng `state.js` reactive trực tiếp
8. **Error handling**: trả về `[]` hoặc `{}` — không throw exception lên UI
9. **SQL views luôn có `COALESCE`** cho numeric fields để tránh null
10. **Dropdown data format**: `{ value: ..., label: ... }` — không đổi key khác
11. **workingObj pattern** cho form data — một object chứa toàn bộ form fields
    - Tên biến BẮT BUỘC là `workingObj` — **CẤM dùng từ "form" trong tên biến** (SAI: `formData`, `userForm`, `isFormValid`. ĐÚNG: `workingObj`, `isValid`)
    - Thuộc tính bên trong **giữ nguyên snake_case** mapping 1:1 với DB columns (SAI: `workingObj.idUser`. ĐÚNG: `workingObj.id_user`)
12. **Primary Key luôn là UUID varchar** — dùng uuid_in(overlay(...)) pattern, KHÔNG dùng SERIAL/INT
13. **Foreign key cũng là varchar** — tham chiếu đến UUID của table khác
14. **workingObj.id mới = `''`** — KHÔNG dùng `= 0`. UUID là varchar, empty string = record mới chưa có id
15. **Dùng `check_is_null_or_blank(val)`** để check null/blank/array rỗng/object rỗng — hàm này xử lý mọi loại dữ liệu

---

## Nguyên Tắc Tái Sử Dụng — QUAN TRỌNG

### 1. Không Tự Tạo Input / UI Thô
LUÔN dùng Control components đã có. KHÔNG viết `<input>`, `<select>`, `<button>` raw.
Xem đầy đủ danh sách trong `references/frontend.md` → mục 4 (Controls), mục 5 (Popups), mục 6 (Grids).

### 2. Phân Loại Logic — Đặt Đúng Chỗ

| Logic thuộc loại | Đặt ở đâu |
|-----------------|-----------|
| Get data cho nhiều trang | `composables/masterApi.js` |
| Format, convert, validate (dùng nhiều nơi) | `composables/utils.js` |
| UI pattern dùng lại ≥ 2 trang | `components/Control/` hoặc `components/Grid/` |
| State toàn app (user, language, loading) | `composables/state.js` |
| HTTP request | `composables/useRequest.js` — KHÔNG gọi axios trực tiếp |
| Logic chỉ dùng riêng 1 file | `methods` trong component đó |

### 3. Quyết Định Khi Tạo Function Mới

```
Trước khi viết function mới, hỏi:

  Đã có sẵn trong utils.js / masterApi.js / state.js chưa?
  ├── CÓ → dùng trực tiếp (auto-import, không cần import)
  └── KHÔNG
       ├── Dùng ở 1 file duy nhất? → viết vào methods: {} của component đó
       └── Dùng ở ≥ 2 file?
            ├── Logic get data từ DB → thêm vào composables/masterApi.js
            ├── Logic UI/format → thêm vào composables/utils.js
            └── UI component → tạo mới trong components/Control/
```

### 4. Ưu Tiên Thứ Tự

```
1. Dùng component/composable đã có       ← ưu tiên tuyệt đối
2. Thêm function vào composable hiện có  ← nếu logic chung
3. Tạo component mới trong Control/      ← nếu UI tái dùng
4. Viết method riêng trong component     ← chỉ khi logic đặc thù 1 file
```
