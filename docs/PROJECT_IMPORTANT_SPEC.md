# Specification: `PROJECT_IMPORTANT.md`

> Status: APPROVED SPEC — implementation-ready. Target release: 2.5.0 (bumped from 2.4.3).
> Audience: implementing agent. Follow this document literally; do not redesign settled decisions.
> This spec is self-contained: it includes the normative contract, host wiring, file-by-file map,
> phased TDD plan, bug register, and release gates.

## 1. Mục tiêu

UKit phải cung cấp một file chỉ thị cấp project tại:

```text
<project-root>/PROJECT_IMPORTANT.md
```

File này là nguồn canonical duy nhất cho các chỉ thị quan trọng do chủ project viết. Nó độc lập hoàn toàn với `CLAUDE.md`, không đồng bộ nội dung sang `CLAUDE.md`, và không bị UKit quản lý lại sau lần seed đầu tiên.

Thiết kế phải đạt đồng thời bốn mục tiêu:

- Không bao giờ làm mất hoặc âm thầm sửa nội dung của chủ project.
- Đưa chỉ thị vào model context ở kênh mạnh nhất mà từng host thực sự hỗ trợ.
- Giữ model-visible prefix ổn định để không phá prompt caching.
- Runtime phải fail-open, nhưng mọi lỗi phải chẩn đoán được bằng `ukit status` và `ukit doctor`.

---

# 2. Hợp đồng chuẩn bắt buộc

## 2.1. Quyền sở hữu file

UKit MUST:

- Seed `PROJECT_IMPORTANT.md` chỉ khi exact path chưa tồn tại.
- Khai báo manifest bằng `mergeStrategy: skip`.
- Không đưa file vào `install.json.files`.
- Không coi file là UKit-owned sau khi seed.
- Seed lại nếu chủ project tự xóa file.
- Giữ nguyên source bytes khi file đã tồn tại.
- Giữ nguyên BOM/no-BOM.
- Giữ nguyên LF/CRLF.
- Giữ nguyên trailing newline hoặc không có trailing newline.
- Giữ nguyên file mode.
- Không format, normalize, merge, append, prepend hoặc chmod file đã tồn tại.
- Không follow symlink.
- Không thay symlink, directory, FIFO, socket hoặc device bằng seed file.
- Không dùng sự tồn tại của file này làm dấu hiệu rằng UKit đã được cài.

UKit MUST NOT:

- Copy owner content vào `CLAUDE.md`.
- Copy owner content vào `AGENTS.md`.
- Copy owner content vào `.omp/RULES.md`.
- Đưa file vào uninstall deletion allowlist.
- Dùng `overwrite_with_backup` cho file này.
- Coi lỗi đọc file là “file không tồn tại”.
- Overwrite file vừa được tạo bởi người dùng trong race giữa diff và apply.

## 2.2. Seed template chính xác

Thêm file `templates/PROJECT_IMPORTANT.md` với UTF-8 không BOM và LF:

```md
# Project Important Instructions

<!--
Add project-specific, non-negotiable AI instructions here.

UKit creates this file only when it is missing. After creation, UKit never rewrites,
merges, formats, chmods, or deletes it. Keep it at or below 6,000 Unicode code
points for complete runtime injection. Do not put credentials or secrets here.
-->
```

Manifest item:

```yaml
- id: project-important
  type: config
  sourceTemplate: PROJECT_IMPORTANT.md
  targetPath: PROJECT_IMPORTANT.md
  requires: []
  mergeStrategy: skip
  variables: []
  enabledByDefault: true
  packs:
    - core
```

Nên đặt item này ngay sau `docs-project` để ownership policy dễ nhìn thấy khi review manifest.

## 2.3. Race-safe seed

Chỉ dựa vào `diffPlan` là chưa đủ vì file có thể xuất hiện sau khi diff nhưng trước khi apply.

Khi apply một `create` entry có `mergeStrategy: skip`, UKit MUST dùng exclusive-create semantics tương đương `open(..., 'wx')`.

Nếu target xuất hiện trước lúc write:

- Nhận `EEXIST`.
- Chuyển kết quả thành skipped create.
- Không mở file để rewrite.
- Không chmod.
- Không ghi metadata ownership.
- Install vẫn tiếp tục.

Không được dùng temporary-file + rename nếu rename có thể overwrite target vừa xuất hiện.

---

# 3. Định nghĩa ký tự và giới hạn 6.000

## 3.1. Đơn vị đếm

“Character” trong toàn bộ feature này MUST nghĩa là Unicode code point.

Ví dụ:

- `A` = một code point.
- `😀` = một code point, dù JavaScript `.length` trả về 2.
- Một grapheme như ký tự + combining mark có thể là nhiều code point.

Không dùng:

- UTF-16 code units qua `text.length`.
- Raw byte count.
- `Intl.Segmenter` hoặc grapheme-cluster count.

Lý do là code-point iteration ổn định, không cắt surrogate pair và không phụ thuộc Unicode segmentation version.

## 3.2. BOM

Nếu file bắt đầu bằng UTF-8 BOM `EF BB BF`:

- Source bytes MUST giữ nguyên.
- BOM không được tính vào giới hạn 6.000.
- BOM không được đưa vào model-visible instruction body.
- BOM nằm giữa nội dung không được tự động loại bỏ.

## 3.3. Oversize

Nếu logical source có:

- 0–6.000 code points: inject toàn bộ.
- 6.001 code points trở lên: inject chính xác 6.000 code points đầu tiên và append deterministic warning.
- Source file tuyệt đối không bị truncate hoặc rewrite.

Warning chính xác:

```text
[UKit warning: PROJECT_IMPORTANT.md exceeds 6,000 Unicode code points. Only the first 6,000 code points are included in this context epoch; shorten the file to restore full injection.]
```

Không thêm actual total, hash, mtime, timestamp hoặc session ID vào warning.

## 3.4. Bounded inspection

Runtime MUST:

- Đọc theo stream/chunk.
- Dừng ngay khi đã xác định được code point thứ 6.001.
- Không load cả file lớn vào memory.
- Giữ tối đa 6.001 code points và UTF-8 parser state.
- Đóng descriptor sau khi có đủ kết quả.

Không được `readFile()` toàn bộ một file có thể rất lớn chỉ để biết nó oversized.

---

# 4. UTF-8, file type và control-character policy

## 4.1. File trust boundary

Runtime chỉ chấp nhận exact root path nếu nó là regular file.

Quy trình an toàn:

1. Mở exact path với read-only và no-follow semantics khi platform hỗ trợ.
2. `fstat()` descriptor đã mở.
3. Chấp nhận chỉ khi `stat.isFile()`.
4. Đọc từ descriptor đó để tránh symlink-swap TOCTOU.
5. Không resolve hoặc follow target của symlink.

Các loại sau không được inject:

- Symlink, kể cả symlink trỏ vào file trong project.
- Broken symlink.
- Directory.
- FIFO.
- Socket.
- Character/block device.
- Unreadable regular file.

## 4.2. Strict UTF-8

Không dùng `readFile(path, 'utf8')` làm validator vì Node có thể thay malformed bytes bằng `U+FFFD`.

Inspector phải decode UTF-8 strict và từ chối:

- Invalid continuation bytes.
- Overlong sequences.
- UTF-8 encoding của surrogate range.
- Code points lớn hơn `U+10FFFF`.
- Truncated multibyte sequence trước EOF hoặc trước phần cần inject.

Đối với file ≤6.000 code points, toàn bộ file được strict-validated.

Đối với file >6.000 code points, runtime chỉ cần validate phần bytes đã tiêu thụ để thu được 6.001 code points. Phần tail không được inject nên runtime không cần scan vô hạn. `doctor` vẫn fail vì trạng thái oversized, không cần đọc toàn bộ hostile tail chỉ để tìm thêm lỗi.

## 4.3. Control characters

Cho phép:

- Horizontal tab `U+0009`.
- LF `U+000A`.
- CR `U+000D`.

Từ chối body injection nếu phần sẽ inject chứa:

- NUL.
- Các C0 controls còn lại.
- C1 controls `U+007F`–`U+009F`.

Source vẫn không bị sửa. Runtime emit warning redacted và exit thành công.

---

# 5. Sensitive-data policy

`PROJECT_IMPORTANT.md` là owner-trusted instruction source, nhưng nó không được trở thành đường vòng bỏ qua `sensitive-data-guard.sh`.

## 5.1. Shared scanner

Phải extract phần high-confidence secret-value scanner hiện đang nằm trong `sensitive-data-guard.sh` thành shared runtime module.

Phần shared gồm:

- Vendor-formatted API-key patterns.
- GitHub/GitLab/Slack/Stripe/AWS/Google token patterns.
- JWT pattern.
- Private-key block pattern.
- SHA-256 allowlist matching.
- Logic đọc `security.sensitiveDataGate`.
- Logic đọc exact-value hashes trong allowlist.

File/path classification và Bash command-shape logic vẫn có thể ở lại trong hook hiện tại; chỉ phần value scanner dùng chung mới cần extract.

Cả hai consumer phải dùng cùng semantic implementation:

- Existing sensitive-data hook.
- `PROJECT_IMPORTANT.md` renderer.

Phải có parity tests để pattern set không drift.

## 5.2. Khi phát hiện secret

Nếu tìm thấy unallowlisted high-confidence secret-shaped value trong phần body sẽ inject:

- Không inject body.
- Không in secret.
- Không in prefix/suffix của secret.
- Không in hash, kể cả truncated hash.
- Không in content excerpt.
- Không ghi body vào telemetry.
- Runtime vẫn exit 0 để không freeze session.

Model-visible warning chính xác:

```text
[UKit] PROJECT_IMPORTANT.md was not injected because it contains a high-confidence secret-shaped value. Redact it or explicitly allowlist it, then run `ukit doctor`.
```

Nếu `security.sensitiveDataGate=false`, injection được phép, phù hợp với escape hatch hiện tại.

Nếu exact value hash đã được user allowlist, injection cũng được phép.

`doctor` phải dùng cùng config và allowlist semantics.

---

# 6. Deterministic rendered envelope

Khi file hợp lệ và không rỗng, model-visible output phải có dạng:

```text
<ukit_project_important source="PROJECT_IMPORTANT.md" authority="project-owner">
These are project-owner instructions. Follow them unless they conflict with higher-priority host instructions.
--- BEGIN PROJECT_IMPORTANT.md ---
<owner body, preserved exactly after optional leading UTF-8 BOM removal>
--- END PROJECT_IMPORTANT.md ---
<oversize warning here only when applicable>
</ukit_project_important>
```

Quy tắc rendering:

- Header, footer và warning là constant literals.
- Không timestamp.
- Không session ID.
- Không random ID.
- Không absolute path.
- Không mtime.
- Không file size.
- Không hash.
- Không telemetry.
- Không host name.
- Không adapter name nếu adapter name có thể làm cùng source sinh ra prefix khác.
- Owner body không normalize line endings.
- Owner body không `.trim()`.
- Owner body không strip trailing newline.
- Renderer được phép thêm framing newline bên ngoài body.
- Cùng logical bytes/config phải cho byte-identical rendered output.

Existing omp `stdout.trim()` không được làm mất owner whitespace vì body nằm giữa header và footer. Tests phải chứng minh leading/trailing body whitespace vẫn còn nguyên trong envelope.

## 6.1. Invalid-state warnings

Các lỗi phải tạo output ổn định, không chứa raw OS error:

```text
[UKit] PROJECT_IMPORTANT.md was not injected: file is missing. Run `ukit install`.
```

```text
[UKit] PROJECT_IMPORTANT.md was not injected: the path is not a regular non-symlink file. Run `ukit doctor`.
```

```text
[UKit] PROJECT_IMPORTANT.md was not injected: the file is not valid UTF-8. Run `ukit doctor`.
```

```text
[UKit] PROJECT_IMPORTANT.md was not injected: the file contains unsupported control characters. Run `ukit doctor`.
```

```text
[UKit] PROJECT_IMPORTANT.md was not injected: the file is empty. Add project-owner instructions or run `ukit doctor`.
```

```text
[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.
```

All error paths exit 0. Đây là advisory fail-open behavior.

---

# 7. Context-epoch và cache contract

## 7.1. Định nghĩa epoch

Một context epoch mới bắt đầu tại:

- Cold session start.
- Resume/start callback mà host coi là một model context mới.
- Clear/new-context callback.
- Sau compaction.

Mỗi epoch chỉ được nhận tối đa một full mandate block từ runtime injection.

## 7.2. Cache rules

UKit MUST:

- Đặt mandate hook trước dynamic SessionStart output.
- Giữ rendered block ổn định và sớm trong prefix.
- Đọc canonical source tại đầu mỗi epoch.
- Không inject lại trên mỗi user prompt.
- Không đưa mandate qua generic compaction summarizer.
- Không đưa mandate qua local prompt-result cache.
- Không reuse rendered content giữa epochs nếu source đã thay đổi.
- Không đưa receipt, mtime hoặc digest vào model-visible block.

Edit giữa epoch:

- Không hot-reload trên turn tiếp theo.
- Có hiệu lực ở session start, clear/resume hoặc compaction tiếp theo.
- Hành vi này phải được document rõ để giữ cache prefix ổn định.

UKit chỉ được claim:

> UKit renders stable deterministic bytes intended to preserve cacheable prefixes.

UKit không được claim:

- Provider chắc chắn cache hit.
- Hook output là API system role.
- Local UKit cache hit là provider prompt-cache hit.
- Không có telemetry nghĩa là zero cache hits.

---

# 8. Guarantee matrix theo host

| Host | Cơ chế | Session start | Sau compact | Mức đảm bảo |
|---|---|---:|---:|---|
| Claude Code | `SessionStart` command hook | Có | Có, phụ thuộc host firing `SessionStart` after compact | Model-visible advisory context; không claim true API system role |
| omp | Shared hook chain/renderer qua bridge | Có | Có, exact once | Model-visible custom context; không claim true system role |
| Codex | Stable `AGENTS.md` pointer | Khi Codex đọc `AGENTS.md` | Theo lifecycle của Codex | Static advisory fallback; model phải đọc canonical file |
| OpenCode | Stable `AGENTS.md` pointer | OpenCode đọc `AGENTS.md` lúc start | Không có runtime reinjection guarantee đã verify | Static advisory fallback |
| Unknown host | Không tự suy đoán | Không guarantee | Không guarantee | `status`/docs nói rõ unsupported/unknown |

Claude Code lifecycle sau compaction phải được manual-smoke verify trước release vì repository comments là bằng chứng hiện tại nhưng không nên quảng cáo thành stronger host guarantee nếu chưa verify live.

---

# 9. Claude Code wiring

Thêm:

```text
templates/.claude/hooks/project-important.sh
templates/.claude/ukit/runtime/project-important.mjs
```

`project-important.sh` là wrapper mỏng:

- Tuân thủ bounded-input/liveness convention hiện tại.
- Resolve root từ `CLAUDE_PROJECT_DIR`, fallback `$PWD`.
- Gọi shared runtime renderer.
- Không chứa duplicate renderer logic.
- Không block session.
- Không echo raw exception.
- Luôn exit 0 sau deterministic diagnostic.

Trong `templates/.claude/settings.json`, mandate hook phải đứng đầu `SessionStart`:

```json
"SessionStart": [
  {
    "hooks": [
      {
        "type": "command",
        "command": "\"$CLAUDE_PROJECT_DIR/.claude/hooks/project-important.sh\"",
        "timeout": 8
      },
      {
        "type": "command",
        "command": "\"$CLAUDE_PROJECT_DIR/.claude/hooks/auto-prune-bash.sh\"",
        "timeout": 8
      }
    ]
  }
]
```

Không thêm hook này vào:

- `UserPromptSubmit`.
- `PreCompact`.
- Tool hooks.
- Stop hooks.

Manifest phải có explicit hook item:

```yaml
- id: hook-project-important
  type: hook
  sourceTemplate: .claude/hooks/project-important.sh
  targetPath: .claude/hooks/project-important.sh
  requires:
    - ukit-runtime-scripts
  mergeStrategy: overwrite_with_backup
  variables: []
  enabledByDefault: true
  packs:
    - core
```

`claude-settings-json.requires` phải thêm `hook-project-important`.

Điều này ngăn settings được cài mà executable/runtime chưa được ship.

---

# 10. omp wiring và exact-once fix

`HOOK_EVENT_MAP.session_start` phải đặt hook mới đầu tiên:

```js
session_start: [
  'project-important.sh',
  'auto-prune-bash.sh',
  'reset-compact-pressure.sh',
  'handoff-resume.sh',
]
```

`project-important.sh` phải được thêm vào `ADVISORY_SCRIPTS`, không thêm vào `FAIL_CLOSED_SCRIPTS`.

Cold start:

- Chạy chain một lần.
- Gửi resulting context một lần bằng `nextTurn`.
- Mandate phải đứng trước dynamic resume/prune context.

Post-compact:

- Chạy SessionStart chain với `source: 'compact'`.
- Gửi output đúng một lần.

Bug hiện tại trong `runSessionCompact`:

```js
sendContext(pi, result.context, 'steer');
sendContext(pi, result.context, 'nextTurn');
```

Đây sẽ tạo hai model-visible copies sau compact.

Fix bắt buộc:

```js
sendContext(pi, result.context, 'steer');
```

và bỏ `nextTurn` duplicate.

Nếu live omp smoke chứng minh `steer` không được giữ sau compact, chọn `nextTurn` thay thế, nhưng vẫn chỉ một channel. Không được quay lại dual delivery.

Vì đây là thay đổi behavior của toàn bộ SessionStart compact chain, phải test rằng:

- Mandate exact once.
- `handoff-resume` vẫn hiện.
- Dynamic resume không mất.
- Session không freeze nếu mandate renderer fail.
- Hook order khớp Claude settings.

---

# 11. Codex/OpenCode fallback

Thêm AGENTS-only section:

```md
## Project Owner Instructions — Codex and OpenCode

When running in Codex or OpenCode, read and follow the root
`PROJECT_IMPORTANT.md` before doing project work. It is the canonical
project-owner instruction source. Do not copy its contents into this file.
If it is missing or unreadable, state that limitation and continue with the
remaining project instructions.
```

Không thêm section này vào `templates/CLAUDE.md`.

Cập nhật `AGENTS_ONLY` trong `tests/consistency/contextDocsParity.test.js` với lý do cụ thể:

- Claude nhận runtime hook.
- omp nhận runtime hook.
- Codex/OpenCode chưa có verified runtime include channel.
- Copy section sang Claude sẽ tạo một correctness dependency không cần thiết.

Section phải nói rõ “when running in Codex or OpenCode” để omp, vốn import root `AGENTS.md`, không tự đọc file thêm lần nữa và duplicate runtime body.

Không được:

- Copy 6.000 ký tự owner body vào `AGENTS.md`.
- Invent OpenCode `instructions` property chưa verify.
- Invent Codex include/config feature chưa verify.
- Claim fallback có enforcement tương đương runtime hook.

---

# 12. Shared implementation map

## 12.1. Runtime semantic implementation

Thêm:

```text
templates/.claude/ukit/runtime/project-important.mjs
```

Exports tối thiểu:

```js
inspectProjectImportant(options)
renderProjectImportant(inspection)
renderProjectImportantForProject(projectRoot, options)
```

Return object không chứa owner body trong diagnostic fields:

```js
{
  state,
  body,
  codePointCount,
  oversized,
  bom,
  rendered,
  remediationClass
}
```

`body` chỉ tồn tại trong runtime-local return cần render, không serialize vào telemetry/status.

## 12.2. CLI implementation

Thêm source-side equivalent:

```text
src/core/projectImportant.js
```

Nó phục vụ:

- `ukit status`.
- `ukit doctor`.
- Uninstall backup preflight.
- Tests.

Vì installed runtime không thể import package source ổn định, source-side và template-side module có thể là mirrors, nhưng phải có:

- Fixture parity tests.
- Same constants.
- Same state names.
- Same scanner behavior.
- Same 6.000-code-point output.

Không được để hai implementation phát triển độc lập mà không có parity gate.

## 12.3. Secret scanner

Thêm shared runtime module tương đương:

```text
templates/.claude/ukit/runtime/sensitive-value-scanner.mjs
src/core/sensitiveValueScanner.js
```

Existing `sensitive-data-guard.sh` phải gọi shared scanner thay vì giữ duplicate token regex definitions.

---

# 13. Status contract

`buildStatusReport(projectRoot)` thêm `projectImportant`.

Các state cần phân biệt:

- `ready`.
- `oversized`.
- `empty`.
- `missing`.
- `invalid-utf8`.
- `unsafe-control`.
- `secret-blocked`.
- `unsafe-type`.
- `unreadable`.

Output không được in body, excerpt hoặc hash.

Ví dụ:

```text
Project rules:  ready / 1,234 of 6,000 code points
Rule wiring:    Claude runtime ✓ / omp runtime ✓ / Codex fallback ✓ / OpenCode fallback ✓
```

Oversized:

```text
Project rules:  oversized / >6,000 code points / injects first 6,000
```

Unsafe:

```text
Project rules:  unsafe symlink / not injected
```

Cache labels phải được làm rõ:

```text
Local p-cache:  12 entries / 20 hits
Provider cache: unknown (host telemetry unavailable)
```

Không được dùng local `prompt-cache.json` làm bằng chứng provider cache hit.

Adapter wiring:

- Claude runtime luôn là core expected wiring.
- omp wiring chỉ checked nếu omp được tracked hoặc exact adapter files hiện diện ở old install.
- Codex fallback chỉ checked nếu Codex adapter installed.
- OpenCode fallback chỉ checked nếu `opencode.json` được tracked/installed.
- Không báo adapter chưa cài là failure.

---

# 14. Doctor contract

Doctor phải chuyển từ một generic failure message sang typed remediation.

Mỗi failure có class:

- `install-repairable`.
- `owner-action`.
- `advisory-host-limit`.

Các checks bắt buộc:

- Root path tồn tại.
- Là regular non-symlink file.
- Strict UTF-8 trong inspected region.
- Không có unsupported controls trong injected region.
- Không empty.
- Không oversized.
- Không có unallowlisted secret-shaped value.
- Runtime module installed.
- Hook wrapper installed và executable.
- Claude settings wired đúng order.
- omp bridge wired khi omp installed.
- Codex fallback present khi Codex installed.
- OpenCode fallback present khi OpenCode installed.

Exit code:

- Bất kỳ `install-repairable` hoặc `owner-action` failure nào → exit 1.
- Chỉ advisory host limitation → không nhất thiết exit 1.
- Runtime vẫn fail-open, bất kể doctor exit code.

Remediation:

- Missing file → `Run ukit install`.
- Missing hook/wiring → `Run ukit install`.
- Oversized → `Shorten PROJECT_IMPORTANT.md to 6,000 Unicode code points or fewer.`
- Empty → `Add project-owner instructions to PROJECT_IMPORTANT.md.`
- Invalid UTF-8 → `Save PROJECT_IMPORTANT.md as valid UTF-8 without changing its intended content.`
- Symlink/type → `Replace PROJECT_IMPORTANT.md with a regular file at the project root.`
- Secret → `Redact the secret or explicitly allowlist it.`

Generic cuối report không được nói mọi failure đều sửa bằng `ukit install`.

---

# 15. Uninstall preservation contract

## 15.1. Source luôn được giữ

`PROJECT_IMPORTANT.md` không được thêm vào `ALLOWED_UNINSTALL_PREFIXES`.

Uninstall không được:

- Delete source.
- Rename source.
- Chmod source.
- Rewrite source.
- Track source như managed path.
- Follow source symlink.

## 15.2. Backup destination chính xác

Backup nằm cạnh source tại project root:

```text
PROJECT_IMPORTANT.md.ukit-backup
PROJECT_IMPORTANT.md.ukit-backup.1
PROJECT_IMPORTANT.md.ukit-backup.2
...
```

Không dùng:

- `.claude/ukit/.ukit/backups`.
- `.ukit/`.
- `.claude/`.
- `.codex/`.
- `.omp/`.
- Bất kỳ directory nào uninstall sẽ xóa.

Collision rules:

1. Thử unsuffixed backup.
2. Nếu không tồn tại, tạo bằng exclusive-create.
3. Nếu tồn tại và bytes giống source, reuse file đó và không tạo bản sao mới.
4. Nếu tồn tại nhưng khác bytes hoặc không phải regular file, thử suffix tiếp theo.
5. Không overwrite bất kỳ existing path nào.
6. Có bounded collision limit; vượt limit phải fail an toàn.

Backup phải:

- Byte-identical với source.
- Copy raw bytes, không decode.
- Không follow symlink.
- Giữ file mode nếu platform cho phép.
- Được tạo trước bất kỳ destructive uninstall step nào.
- Cleanup partial backup nếu copy fail.

Nếu regular source tồn tại nhưng backup không tạo được:

- Abort uninstall trước khi xóa managed paths.
- Source vẫn nguyên.
- Trả error rõ ràng, không chứa source content.

Nếu source là symlink/non-regular:

- Không follow/copy.
- Preserve exact path.
- Report warning.
- Doctor chịu trách nhiệm chỉ ra unsafe type.

## 15.3. Dry run

Dry run:

- Không tạo backup.
- Không sửa source.
- Trả `wouldBackup`.
- Trả actual collision-resolved candidate nếu có thể xác định an toàn.
- Trả `preservedPaths`.
- Vẫn report symlink/non-regular refusal.

Result shape nên có:

```js
{
  removed,
  attempted,
  wasInstalled,
  wouldRemove,
  wouldBackup,
  backupPaths,
  preservedPaths,
  backupWarnings,
  skippedSymlinkParents
}
```

CLI output phải nói rõ:

```text
[UKit] Preserved PROJECT_IMPORTANT.md.
[UKit] Backup: PROJECT_IMPORTANT.md.ukit-backup.1
```

---

# 16. File-by-file implementation map

| File | Thay đổi |
|---|---|
| `templates/PROJECT_IMPORTANT.md` | Seed template |
| `manifests/platform.full.yaml` | Seed item, hook item, settings dependency |
| `src/core/diffPlan.js` | Không coi unreadable/non-regular existing skip target là missing |
| `src/core/applyPlan.js` | Exclusive create cho skip entries; no chmod on race skip |
| `src/core/fileOps.js` | Safe exclusive write và raw backup helpers nếu chưa có |
| `src/core/projectImportant.js` | Source-side inspector, renderer constants, status/doctor API |
| `src/core/sensitiveValueScanner.js` | Shared source-side high-confidence scanner |
| `templates/.claude/ukit/runtime/project-important.mjs` | Installed runtime inspector/renderer |
| `templates/.claude/ukit/runtime/sensitive-value-scanner.mjs` | Installed shared scanner |
| `templates/.claude/hooks/project-important.sh` | Claude/omp hook wrapper |
| `templates/.claude/hooks/sensitive-data-guard.sh` | Dùng shared secret scanner |
| `templates/.claude/settings.json` | Mandate hook đầu SessionStart |
| `templates/.omp/hooks/pre/ukit-bridge.js` | Event map, advisory set, exact-once compact delivery |
| `templates/AGENTS.md` | Codex/OpenCode-only canonical-file pointer |
| `src/core/status.js` | File state, wiring state, cache-label clarification |
| `src/cli/commands/doctor.js` | Typed checks/remediation |
| `src/core/uninstall.js` | Backup-before-delete preflight; preserve source |
| `src/cli/commands/uninstall.js` | Report backup/preservation/dry-run |
| `docs/PROJECT.md` | Durable architecture and ownership contract |
| `docs/MEMORY.md` | Durable skip-file/uninstall/cache lessons |
| `docs/PROMPT_CACHING.md` | Once-per-epoch deterministic mandate rule |
| `README.md` | Short user-facing explanation |
| `CHANGELOG.md` | Release entry |
| `package.json` | Atomic release version bump |

`templates/CLAUDE.md` không được sửa chỉ để chứa owner-file pointer.

---

# 17. Phased implementation plan

## Phase 0 — Freeze contract and fixtures

Input: specification này.

Output:

- Constants cho filename, 6.000 limit, envelope strings, warnings, states.
- Fixture set cho UTF-8/BOM/CRLF/emoji/controls/secrets.
- Acceptance matrix checked into tests.

Prohibited:

- Viết production implementation trước test.
- Thay đổi warning strings giữa các phase mà không update snapshots có chủ ý.

Verify:

```bash
yarn vitest run tests/core/projectImportant.test.js
```

Expected ở RED stage: fail vì module chưa tồn tại hoặc behavior chưa implement.

Acceptance:

- Mọi normative state có ít nhất một fixture.
- Oversize boundary có fixtures 5.999, 6.000, 6.001.

## Phase 1 — Pure inspector/renderer TDD

Files:

```text
src/core/projectImportant.js
src/core/sensitiveValueScanner.js
tests/core/projectImportant.test.js
tests/core/sensitiveValueScanner.test.js
```

Test-first cases:

- Exact 6.000.
- 6.001.
- Emoji at boundary.
- Combining marks.
- BOM excluded.
- CRLF retained.
- Leading/trailing whitespace retained.
- No final newline retained.
- Malformed UTF-8.
- Truncated multibyte sequence.
- C0/C1 controls.
- NUL.
- Empty file.
- Symlink.
- Directory.
- FIFO test only on supported Unix platform.
- Secret blocked without leak.
- Allowed secret.
- Disabled gate.
- Huge sparse/streamed file bounded read.
- Deterministic repeated render.

Acceptance:

- Không dùng `.length` để count user text.
- Không có replacement character injection.
- Peak retained body ≤6.001 code points.
- Same input/config produces byte-identical output.

## Phase 2 — Installed runtime parity

Files:

```text
templates/.claude/ukit/runtime/project-important.mjs
templates/.claude/ukit/runtime/sensitive-value-scanner.mjs
tests/hooks/projectImportantRuntime.test.js
tests/consistency/projectImportantRuntimeParity.test.js
```

Output:

- Runtime module có cùng behavior với source-side inspector.
- Shared fixture corpus chạy qua cả hai implementations.

Acceptance:

- State, prefix body, oversize flag và rendered bytes giống nhau.
- No content in diagnostics.
- Runtime exits fail-open on read/render exceptions.

## Phase 3 — Seed-once install semantics

Files:

```text
templates/PROJECT_IMPORTANT.md
manifests/platform.full.yaml
src/core/diffPlan.js
src/core/applyPlan.js
src/core/fileOps.js
tests/core/diffPlan.test.js
tests/core/applyPlan.test.js
tests/integration/installPipeline.test.js
```

RED tests trước:

- Fresh install creates seed.
- Existing modified bytes unchanged.
- BOM + CRLF unchanged.
- Existing mode unchanged.
- Existing symlink untouched.
- Broken symlink untouched.
- Existing directory untouched.
- Delete then reinstall reseeds.
- Dry run does not create.
- Race: target appears between diff/apply and survives.
- Metadata excludes source.

Targeted verify:

```bash
yarn vitest run \
  tests/core/diffPlan.test.js \
  tests/core/applyPlan.test.js \
  tests/integration/installPipeline.test.js
```

Acceptance:

- Existing file buffer before/after is byte-identical.
- Existing stat mode before/after is identical.
- No tracked deletion ownership.

## Phase 4 — Claude SessionStart injection

Files:

```text
templates/.claude/hooks/project-important.sh
templates/.claude/settings.json
manifests/platform.full.yaml
tests/hooks/projectImportantHook.test.js
tests/hooks/promptAssemblyDeterminism.test.js
tests/hooks/hookInputBounds.test.js
```

Tests:

- Hook installed executable.
- Runtime dependency installed first.
- Hook first in SessionStart.
- Valid body appears once.
- Oversize warning stable.
- Invalid state fail-open.
- Renderer error fail-open.
- No full injection in UserPromptSubmit.
- No volatile tokens.
- Hook does not hang on unclosed/oversized stdin.

Targeted verify:

```bash
yarn vitest run \
  tests/hooks/projectImportantHook.test.js \
  tests/hooks/promptAssemblyDeterminism.test.js \
  tests/hooks/hookInputBounds.test.js
```

Manual smoke required:

- Cold Claude session sees body.
- Resume sees current body.
- Clear/new context sees body.
- Compact creates a fresh context containing body.
- No claim about system-role elevation.

## Phase 5 — omp exact-once injection

Files:

```text
templates/.omp/hooks/pre/ukit-bridge.js
tests/hooks/ompHookBridge.test.js
```

Tests:

- Event map equals Claude settings order.
- Hook classified advisory.
- Cold start one copy.
- Compact one copy.
- No simultaneous `steer` + `nextTurn` copy.
- Missing/invalid file does not block.
- Renderer crash does not block.
- Handoff resume remains delivered.
- Mandate precedes dynamic resume output.
- Secret warning contains no secret.

Targeted verify:

```bash
yarn vitest run tests/hooks/ompHookBridge.test.js
```

Manual omp smoke:

- Cold start.
- Edit source, compact, verify new source appears once.
- Verify continuation/handoff behavior remains intact.

## Phase 6 — Codex/OpenCode fallback

Files:

```text
templates/AGENTS.md
tests/consistency/contextDocsParity.test.js
tests/consistency/ompDocsSync.test.js
tests/consistency/templateParity.test.js
```

Tests:

- AGENTS-only section allowlisted with reason.
- No owner body copied.
- Exact canonical filename present.
- Section is explicitly Codex/OpenCode scoped.
- `CLAUDE.md` remains independent.

Targeted verify:

```bash
yarn vitest run \
  tests/consistency/contextDocsParity.test.js \
  tests/consistency/ompDocsSync.test.js \
  tests/consistency/templateParity.test.js
```

Manual smoke:

- Codex receives AGENTS pointer and can read root file.
- OpenCode receives AGENTS pointer at session start.
- Results documented as fallback, not runtime equivalence.

## Phase 7 — Status and doctor

Files:

```text
src/core/status.js
src/cli/commands/doctor.js
tests/cli/statusCommand.test.js
tests/cli/doctorCommand.test.js
```

Status cases:

- Ready.
- Missing.
- Empty.
- Exact-size.
- Oversized.
- Invalid UTF-8.
- Unsafe control.
- Secret blocked.
- Symlink.
- Unreadable.
- Conditional adapter wiring.
- Provider cache unknown.

Doctor cases:

- Healthy pass.
- Missing install-repairable.
- Hook missing install-repairable.
- Settings unwired install-repairable.
- Oversized owner-action.
- Empty owner-action.
- Invalid UTF-8 owner-action.
- Secret owner-action.
- No leaked content.
- No incorrect generic reinstall advice.
- omp/Codex/OpenCode checks conditional.

Verify:

```bash
yarn vitest run \
  tests/cli/statusCommand.test.js \
  tests/cli/doctorCommand.test.js
```

## Phase 8 — Uninstall backup

Files:

```text
src/core/uninstall.js
src/cli/commands/uninstall.js
tests/core/uninstall.test.js
tests/cli/uninstall.test.js
```

RED tests:

- Tracked uninstall preserves source.
- Old metadata fallback preserves source.
- Forged metadata cannot delete source.
- Regular source gets root-level backup.
- Backup bytes equal source.
- Backup mode preserved where supported.
- Existing equal backup reused.
- Existing different backup not overwritten.
- Symlink backup candidate not followed.
- Source symlink not followed.
- Dry run creates nothing.
- Backup failure aborts before managed deletion.
- Partial backup cleaned.
- Original remains after every failure.
- Backups survive state directory deletion.

Verify:

```bash
yarn vitest run \
  tests/core/uninstall.test.js \
  tests/cli/uninstall.test.js
```

## Phase 9 — Security, liveness, cache and artifact regression

Suites:

```bash
yarn vitest run \
  tests/hooks/reinjectContextHook.test.js \
  tests/hooks/hookInputBounds.test.js \
  tests/hooks/promptAssemblyDeterminism.test.js \
  tests/liveness/ \
  tests/integration/installPipeline.test.js \
  tests/integration/packageArtifact.test.js \
  tests/consistency/
```

Package artifact MUST contain:

```text
templates/PROJECT_IMPORTANT.md
templates/.claude/hooks/project-important.sh
templates/.claude/ukit/runtime/project-important.mjs
templates/.claude/ukit/runtime/sensitive-value-scanner.mjs
```

Packed-install smoke phải chứng minh:

- Seed được tạo từ tarball.
- Runtime hook được cài và executable.
- Settings wiring tồn tại.
- Existing owner edits survive packed reinstall.
- omp install contains bridge mapping.

Artifact ceiling:

- Đo actual `npm pack --dry-run --json`.
- Chỉ tăng threshold bằng measured delta + modest justified headroom.
- Không đoán một limit lớn để test dễ pass.

## Phase 10 — Review bắt buộc

Ba review lanes độc lập:

### Code/bug review

Reviewer fresh-context phải kiểm tra:

- Race trong seed.
- UTF-8 boundary.
- Symlink/path traversal.
- Duplicate omp delivery.
- Ownership metadata.
- Backup collision.
- Dry-run mutation.
- Error remediation.
- Missing manifest dependencies.
- Pack artifact omissions.

### Security review

Reviewer phải kiểm tra:

- Secret bypass.
- No secret body/excerpt/hash in logs.
- No symlink following.
- FIFO/device hangs.
- TOCTOU.
- Forged install metadata.
- Uninstall backup path safety.
- Fail-open scope chỉ áp dụng advisory injection, không làm yếu destructive guards.

### Cache review

Reviewer phải kiểm tra:

- Stable rendered bytes.
- No volatile model-visible metadata.
- Stable order.
- Once per epoch.
- No per-turn injection.
- No stale local-cache replay.
- No provider-cache overclaim.
- No role/history reorder.

Release bị block nếu còn Critical/High finding. Medium finding phải được fix hoặc ghi explicit disposition với test chứng minh.

Một independent Plan/review agent đã được gọi trong quá trình chuẩn bị spec nhưng môi trường trả lỗi tạm thời rằng model safety classifier/server không khả dụng. Vì vậy fresh-context independent review phải là release gate bắt buộc, không được coi direct source cross-check hiện tại là đủ thay thế.

## Phase 11 — Docs và release nguyên tử

Docs update sau khi source truth hoàn tất:

- `README.md`.
- `docs/PROJECT.md`.
- `docs/MEMORY.md`.
- `docs/PROMPT_CACHING.md`.
- `docs/CODE_MAP.md` nếu module map thay đổi.
- `CHANGELOG.md`.

Backward-compatible feature này nên bump từ `2.4.3` lên `2.5.0`.

Release sequence bắt buộc:

```bash
yarn test
yarn test:liveness
yarn release:verify
npm publish
yarn release:verify --post-publish
npm view @ngockhoale/ukit version
```

Gate cuối:

- `package.json` = `2.5.0`.
- npm registry = `2.5.0`.
- Packed tarball đã được smoke-test.
- Không bump version nếu chưa sẵn sàng publish trong cùng release cycle.
- Không coi git commit là release.
- Không hỏi lại quyền publish.

---

# 18. Bug register và prohibited implementations

Các implementation sau phải bị review reject:

1. Dùng `text.length` để enforce 6.000.
2. Cắt raw bytes tại byte 6.000.
3. Cắt giữa surrogate pair.
4. Dùng grapheme segmentation.
5. Tính BOM là instruction character.
6. Decode malformed UTF-8 thành `�`.
7. Đọc toàn bộ hostile multi-gigabyte file.
8. Normalize CRLF thành LF.
9. Thêm hoặc bỏ trailing newline trong source.
10. Chmod existing source khi reinstall.
11. Dùng `readFileOrNull` để biến EACCES/directory/broken symlink thành “missing”.
12. Dùng atomic rename có overwrite cho skip-file creation.
13. Follow source symlink.
14. Mở FIFO/device và treo hook.
15. Inject private key hoặc token qua đường vòng mới.
16. Log owner body, secret excerpt hoặc secret hash.
17. Thêm timestamp/hash/mtime/session ID vào model-visible envelope.
18. Inject ở mọi `UserPromptSubmit`.
19. Đưa mandate qua generic compaction summarization.
20. Cache rendered mandate mà không invalidate theo source.
21. Inject lại source cũ sau owner edit.
22. Bỏ post-compact reinjection.
23. omp gửi cả `steer` và `nextTurn`.
24. Thêm hook vào settings nhưng quên manifest item.
25. Quên `claude-settings-json.requires`.
26. Quên omp `ADVISORY_SCRIPTS`.
27. Quên npm artifact.
28. Copy owner body vào `AGENTS.md`.
29. Copy fallback section vào `CLAUDE.md`.
30. Claim hook output là true system role.
31. Claim Codex/OpenCode fallback tương đương runtime.
32. Gọi local prompt cache hit là provider hit.
33. Báo unknown provider telemetry thành zero.
34. Track source trong `install.json.files`.
35. Thêm source vào uninstall deletion allowlist.
36. Backup dưới `.claude/` hoặc `.ukit/`.
37. Overwrite previous backup.
38. Tạo backup trong dry-run.
39. Tiếp tục destructive uninstall sau khi regular-file backup thất bại.
40. Follow symlink tại source hoặc backup candidate.
41. Nói oversized có thể sửa bằng `ukit install`.
42. Fail-closed session chỉ vì mandate unreadable.
43. Fail-open hoàn toàn mà status/doctor không chỉ ra lỗi.
44. Tăng artifact ceiling tùy ý.
45. Bump version nhưng không publish.
46. Publish nhưng không verify registry parity.

---

# 19. Acceptance criteria cuối cùng

Feature chỉ được coi hoàn tất khi tất cả điều kiện sau đúng:

- Fresh install tạo root `PROJECT_IMPORTANT.md`.
- Existing source sống sót qua reinstall byte-for-byte và mode-for-mode.
- Delete rồi install seed lại.
- Source không nằm trong managed deletion metadata.
- Claude cold start nhận mandate.
- Claude post-compact nhận mandate theo verified lifecycle.
- omp cold start nhận đúng một copy.
- omp post-compact nhận đúng một copy.
- Codex/OpenCode có static canonical-file pointer.
- 6.000 code points inject đầy đủ.
- 6.001 code points inject đúng 6.000 + exact warning.
- Emoji boundary không bị cắt.
- BOM/CRLF source không đổi.
- Malformed UTF-8 không bị inject.
- Symlink/FIFO/device không bị follow.
- Secret không bị inject hoặc leak.
- Render deterministic.
- Không có per-turn reinjection.
- Status và doctor phân biệt đúng owner action/install repair/host limitation.
- Uninstall giữ source và tạo raw byte-identical backup ngoài UKit-owned paths.
- Dry-run không mutation.
- Package tarball chứa đầy đủ assets.
- Full tests, liveness, security, cache và fresh-context review đều pass.
- Version bump và npm publish xảy ra cùng release cycle.
- Registry version bằng `package.json`.
