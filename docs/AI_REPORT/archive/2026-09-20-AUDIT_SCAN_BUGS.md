# AI Audit Scan — Báo Cáo Phát Hiện Bug Mới (2026-09-20)

> **Mục đích**: Báo cáo kết quả audit scan toàn bộ codebase UKit theo chỉ thị độc lập.
> **Nguyên tắc**: 100% dựa trên bằng chứng thực nghiệm (live testing / reproduction code), chỉ rõ file:line, phân tích root cause chính xác, tuyệt đối không suy đoán, không ghi đè lên các tài liệu bug đã có sẵn.

---

## 1. Tổng Quan Kết Quả Audit

| ID | Tiêu đề Bug | Mức độ | Vị trí | Bằng chứng | Trạng thái |
|---|---|---|---|---|---|
| **B1** | `hook-chain-runner` không short-circuit khi hook emit permission decision (`hookSpecificOutput`) với `exit 0` → rò rỉ side-effects & hỏng stdout JSON | **CRITICAL** | `templates/.claude/ukit/runtime/hook-chain-runner.mjs:221-224`, `345-348`, `385-388`<br/>`.claude/ukit/runtime/hook-chain-runner.mjs:221-224`, `345-348`, `385-388` | Live test qua runner: probe file tạo bởi script sau + stdout bị chèn plain text trước JSON | **MỚI (Confirmed)** |
| **B2** | `taskBudgetValidator` bỏ qua alias `yarn test <files>` trong bộ tính thời gian verification → luôn fallback về 1 phút flat | **MEDIUM** | `src/core/taskBudgetValidator.js:54-64`<br/>`templates/.claude/ukit/index/task-budget-validator.mjs:40-49` | Live test so sánh: `yarn vitest run` ra 2.5 phút, `yarn test` cùng 5 files ra 1 phút | **MỚI (Confirmed)** |
| **B3** | `unattendedDoctor.js` parse trực tiếp YAML template chứa placeholder `{{compact.autoCompactWindow}}` → Node emit process warning trên mọi lần chạy `doctor` | **LOW** | `src/core/unattendedDoctor.js:53-54`<br/>`templates/.omp/config.yml:128` | Output thực tế từ `node ./bin/ukit doctor`: 2 warnings emit từ YAML parser | **MỚI (Confirmed)** |

---

## 2. Chi Tiết Các Bug Phát Hiện

### B1. [CRITICAL] `hook-chain-runner` không short-circuit khi hook emit permission decision với `exit 0`

#### 1. Vị trí mã nguồn
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs:221-224` và `.claude/ukit/runtime/hook-chain-runner.mjs:221-224`
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs:345-348` và `385-388`
- `templates/.claude/ukit/runtime/hook-chain-runner.mjs:231-233` và `353-362`

#### 2. Hiện tượng & Bằng chứng thực nghiệm (Reproduction Evidence)
Dưới hợp đồng trực tiếp của Claude Code (`--emit-verdict`), các hook script khi muốn chặn hoặc cấp quyền sẽ gọi `ukit_emit_permission_decision` (từ `hook-input.sh`), in JSON `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny",...}}` và thoát với mã `exit 0` (vì Claude Code sẽ bỏ qua stdout nếu hook thoát khác 0).

Chạy thử nghiệm độc lập qua `node hook-chain-runner.mjs --emit-verdict - script1:8 script2:8`:
- `script1.sh`: emit `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"blocked"}}` và `exit 0`.
- `script2.sh`: ghi log vào file probe `/tmp/.../probe.txt` và in `[ukit:context] some context emitted`, sau đó `exit 0`.

**Kết quả đo được**:
```text
Probe file created (did script2 run?): true (SCRIPT2_WAS_RUN)
stdout received by harness:
[ukit:context] some context emitted
{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"blocked"}}
exitCode: 0
```

#### 3. Root Cause Phân Tích
Có 3 lỗi logic liên hoàn bên trong `hook-chain-runner.mjs`:
1. **Thiếu điều kiện dừng vòng lặp**:
   Tại dòng 221 của `hook-chain-runner.mjs`:
   ```javascript
   if (code === 2 || killed || (code !== 0 && FAIL_CLOSED_SCRIPTS.has(scriptName))) {
     break;
   }
   ```
   Runner chỉ kiểm tra `code === 2`, `killed`, hoặc `code !== 0`. Khi một script emit `hookSpecificOutput` và thoát `exit 0`, `code` là 0, nên vòng lặp **không dừng** mà tiếp tục chạy script tiếp theo trong chuỗi. Dù tại dòng 333 có comment ghi: `// and a deny short-circuits.`, code thực tế lại không có logic short-circuit này.
2. **Hỏng định dạng stdout JSON của Claude Code**:
   Tại dòng 345-348 và 385-386:
   ```javascript
   const contextStdout = chain.results
     .filter((r) => r !== decisionResult && r !== last && typeof r.stdout === 'string' && r.stdout.length > 0)
     .map((r) => r.stdout)
     .join('');
   ...
   if (contextStdout) process.stdout.write(contextStdout);
   if (last.stdout) process.stdout.write(last.stdout);
   ```
   Vì script phía sau vẫn chạy và in text (ví dụ `skill-router.sh` in `[ukit:route] ...`), `contextStdout` gom chuỗi này và in ra **trước** JSON `hookSpecificOutput`. Khi Claude Code nhận stdout bắt đầu bằng text thay vì `{`, parser JSON thất bại và báo lỗi `Hook JSON output validation failed`.
3. **Mâu thuẫn với `skippedFailClosed`**:
   Tại dòng 231-233:
   ```javascript
   const skippedFailClosed = scriptPaths
     .slice(results.length)
     .some((p) => FAIL_CLOSED_SCRIPTS.has(path.basename(p)));
   ```
   Nếu chỉ đơn thuần thêm `break` khi có `decisionResult`, thì toàn bộ các fail-closed gate phía sau (như `stale-spec-guard.sh`, `handoff-model-guard.sh`, `context-hardcap-gate.sh` trong chuỗi `Edit|Write`) chưa kịp chạy sẽ khiến `skippedFailClosed = true`. Khi đó, dòng 353 sẽ ép thoát với `exitCode = 2` và in stderr, làm Claude Code vứt bỏ stdout JSON chứa quyết định deny hợp lệ của gate đầu tiên. `skippedFailClosed` bị thiếu ngoại lệ: không được tính là lỗi nếu một gate phía trước đã emit quyết định hoàn chỉnh (`decisionResult`).

#### 4. Hậu quả thực tế (Impact)
- Trong chuỗi `PreToolUse Edit|Write`: Khi `protect-files.sh` chặn sửa `.env` hoặc `id_rsa`, script `pre-edit-backup.sh` phía sau **vẫn chạy và tạo file backup** cho file nhạy cảm dù lệnh sửa đã bị cấm.
- `skill-router.sh` vẫn chạy tốn tới 20 giây tính toán skill route cho một tool call đã bị từ chối.
- Output stdout bị nhiễm text làm hỏng validation JSON của Claude Code.

---

### B2. [MEDIUM] `taskBudgetValidator` bỏ qua alias `yarn test <files>` trong bộ tính verification minutes

#### 1. Vị trí mã nguồn
- `src/core/taskBudgetValidator.js:54-64`
- `templates/.claude/ukit/index/task-budget-validator.mjs:40-49`

#### 2. Hiện tượng & Bằng chứng thực nghiệm (Reproduction Evidence)
Trong `package.json`, lệnh `test` được định nghĩa là `"test": "vitest run"`. Do đó, hầu hết các task file handoff đều viết lệnh verification dạng:
`yarn test file1.test.js file2.test.js file3.test.js ...`

Chạy kiểm chứng thực tế:
```javascript
import { estimateVerificationMinutes } from './src/core/taskBudgetValidator.js';

const cmd1 = 'yarn vitest run tests/a.test.js tests/b.test.js tests/c.test.js tests/d.test.js tests/e.test.js';
const cmd2 = 'yarn test tests/a.test.js tests/b.test.js tests/c.test.js tests/d.test.js tests/e.test.js';

estimateVerificationMinutes([cmd1]); // Trả về: 2.5 phút (0.5 phút/file)
estimateVerificationMinutes([cmd2]); // Trả về: 1 phút flat!
```

#### 3. Root Cause Phân Tích
Tại dòng 54 của `src/core/taskBudgetValidator.js`:
```javascript
if (/^yarn\s+vitest(\s+run)?\b/.test(cmd)) {
  const tokens = cmd.split(/\s+/);
  const runIdx = tokens.indexOf('run');
  const tail = runIdx >= 0 ? tokens.slice(runIdx + 1) : tokens.slice(2);
  const fileArgs = tail.filter((t) => !t.startsWith('-') && t.length > 0);
  total += fileArgs.length * 0.5;
  continue;
}
total += 1;
```
Regex chỉ bắt `yarn vitest` hoặc `yarn vitest run`. Lệnh phổ biến nhất trong toàn bộ repo và task template là `yarn test <files>` hoàn toàn bị rơi vào nhánh `total += 1`.

#### 4. Hậu quả thực tế (Impact)
Dù task file có danh sách verification lên tới 25 file test (đáng lẽ tốn 12.5 phút và bị chặn bởi ngưỡng `maxVerificationMinutes: 10`), validator vẫn tính là 1 phút flat, dẫn đến lọt lưới kiểm soát chất lượng (false-negative violation), làm task quá tải vẫn được đánh dấu `ready`.

---

### B3. [LOW] `unattendedDoctor.js` parse trực tiếp YAML template chứa placeholder `{{compact.autoCompactWindow}}`

#### 1. Vị trí mã nguồn
- `src/core/unattendedDoctor.js:53-54`
- `templates/.omp/config.yml:128`

#### 2. Hiện tượng & Bằng chứng thực nghiệm (Reproduction Evidence)
Chạy `node ./bin/ukit doctor`:
```text
(node:78885) Warning: Keys with collection values will be stringified due to JS Object restrictions: "{ compact.autoCompactWindow }". Set mapAsMap: true to use object keys.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:78885) Warning: Keys with collection values will be stringified due to JS Object restrictions: "{ compact.autoCompactWindow }". Set mapAsMap: true to use object keys.
```
Cảnh báo xuất hiện 2 lần ngay trước khi in `[UKit] Unattended-mode checks:`.

#### 3. Root Cause Phân Tích
Tại dòng 53-54 của `src/core/unattendedDoctor.js`:
```javascript
const text = await fs.readFile(path.join(PACKAGE_ROOT, 'templates', '.omp', 'config.yml'), 'utf8');
const parsed = parse(text);
```
File `templates/.omp/config.yml` chứa template literal:
`thresholdTokens: {{compact.autoCompactWindow}}`
Trong cú pháp YAML, `{}` là ký hiệu flow mapping. Chuỗi `{{...}}` được thư viện `yaml` hiểu là một dictionary lồng nhau dùng làm key của dictionary cha. Do JavaScript Object không cho phép key là Object, Node.js cảnh báo ép kiểu thành string.
Trong các file test (như `tests/consistency/ompAgentParity.test.js:204-206`), tác giả đã phải xử lý bằng cách: `replace(/\{\{[^}]+\}\}/g, '0')` trước khi parse. Nhưng `unattendedDoctor.js` đã đọc và parse thẳng mà không thay thế placeholder.

#### 4. Hậu quả thực tế (Impact)
Làm bẩn stderr/stdout của lệnh `ukit doctor` với cảnh báo nội bộ Node.js, gây hoang mang cho người dùng và CI linter.

---

## 3. Kiến Nghị Hướng Fix (Actionable Recommendations)

1. **Cho B1 (`hook-chain-runner.mjs`)**:
   - Thêm kiểm tra `if (result.stdout && result.stdout.includes('"hookSpecificOutput"')) break;` vào vòng lặp `run()`.
   - Cập nhật biến `skippedFailClosed`: nếu trong chuỗi đã có `decisionResult` hợp lệ, không đánh dấu chuỗi là `skippedFailClosed` vì quyết định đã được đưa ra dứt khoát.
   - Khi có `decisionResult`, chỉ in duy nhất stdout của `decisionResult` để bảo toàn JSON hợp lệ tuyệt đối cho Claude Code.
2. **Cho B2 (`taskBudgetValidator.js`)**:
   - Cập nhật regex để chấp nhận cả `yarn test`: `/^yarn\s+(?:vitest(\s+run)?|test)\b/`.
   - Nếu token là `yarn test`, lấy danh sách file từ `tokens.slice(2)`.
3. **Cho B3 (`unattendedDoctor.js`)**:
   - Trước khi gọi `parse(text)`, thay thế các placeholder template `{{...}}` thành chuỗi hoặc số hợp lệ (ví dụ `text.replace(/\{\{[^}]+\}\}/g, '0')`).
