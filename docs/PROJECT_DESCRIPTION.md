# UKit — Mô tả dự án, kiến trúc và trạng thái

> **Ngày phân tích:** 2026-09-19  
> **Package:** `@ngockhoale/ukit`  
> **Version trong `package.json`:** `2.6.7`  
> **Git baseline:** `f45eab2d9aff7b1ca82603e724828ebd363d9560`  
> **Phạm vi:** đọc source, templates, manifest, hooks, adapters, tests và tài liệu hiện có.  
> **Lưu ý:** working tree tại thời điểm phân tích không sạch; C26 đang có thay đổi chưa commit. Vì vậy tài liệu này mô tả cả baseline đã commit và phần source đang hiện diện trong working tree.

## 1. Mô tả ngắn có thể gửi cho khách hàng hoặc AI Advisor

**UKit là một CLI Node.js dùng để cài đặt và duy trì một AI workspace dùng chung ngay trong từng repository.** Sau một lệnh `ukit install`, project có sẵn bộ instruction, skills, agents, hooks, memory, code index, handoff workflow và cấu hình tương thích với Claude Code, OpenAI Codex, OpenCode và omp (Oh My Pi). Mục tiêu không phải xây dựng web app, API hay database; mục tiêu là biến một repository bình thường thành môi trường làm việc có quy trình cho AI: AI tự định tuyến skill theo yêu cầu, tìm đúng source/test bằng code index, bảo vệ secret và file người dùng, kiểm soát context/token, thực hiện verification, lưu memory/handoff và phối hợp nhiều agent.

UKit theo triết lý **one-command onboarding**: người dùng thông thường chỉ cần cài package rồi chạy `ukit install`; sau đó mô tả công việc bằng ngôn ngữ tự nhiên trong AI tool. Phần phức tạp — manifest, template rendering, adapter bridge, hook lifecycle, index freshness, compaction, safe patch, execution ledger, handoff và model-tier routing — được UKit cài và vận hành phía sau.

UKit hiện là một **tooling platform/local orchestration layer**, không phải runtime production của ứng dụng khách hàng. Nó không cung cấp HTTP server, business API, database, queue hay dịch vụ cloud runtime.

## 2. Mục tiêu sản phẩm

UKit giải quyết các vấn đề sau:

- Chuẩn hóa cách AI làm việc trong nhiều repository và nhiều AI host.
- Không phải copy thủ công `CLAUDE.md`, `AGENTS.md`, skill, hook, agent và config giữa các tool.
- Giúp AI tìm context từ codebase nhanh hơn bằng index thay vì đọc lan man.
- Biến prompt tự nhiên thành route: skill phù hợp, context cần đọc, execution contract và verification plan.
- Bảo vệ secret, project-owner instruction, user-owned files và các lệnh nguy hiểm.
- Giảm lỗi do context quá lớn bằng compact pressure, output compression, reinjection và token pipeline.
- Hỗ trợ làm việc dài ngày/nhiều session bằng memory, worklog và handoff cursor.
- Bảo đảm template và runtime mirror không drift nhờ manifest, parity test, semantic test và artifact test.
- Giữ trải nghiệm người dùng đơn giản dù maintainer có nhiều cơ chế kiểm soát nội bộ.

## 3. Cách sử dụng end-user

```bash
npm install -g @ngockhoale/ukit
cd /path/to/project
ukit install
```

`ukit install` dùng cho cả cài lần đầu và refresh workspace sau khi UKit được nâng cấp. Sau khi cài, người dùng mở Claude Code, Codex, OpenCode hoặc omp và làm việc bằng natural language.

Các lệnh maintainer/debug đã có nhưng không phải đường onboarding chính:

- `ukit install` — cài/refresh workspace.
- `ukit diff` — xem kế hoạch thay đổi trước khi apply.
- `ukit doctor` — kiểm tra manifest, runtime, docs, adapter, hook và gateway.
- `ukit uninstall` — gỡ phần UKit quản lý, vẫn bảo toàn owner files.
- `ukit status` — xem runtime, compact, memory, cache và wiring.
- `ukit memory ...` — list/search/recall/forget/export/hygiene và pattern candidate.
- `ukit index build|refresh|query|triage|context|verify|route|hooks` — code index và routing helpers.
- `ukit update` — nâng cấp CLI global từ npm.
- `ukit version`, `ukit help`; `ukit build index` là alias của `ukit index build`.

## 4. Kiến trúc tổng thể

```text
npm package @ngockhoale/ukit
  ├─ bin/ukit
  ├─ src/                         package-side installer/CLI/library
  ├─ templates/                   shipped project assets
  ├─ manifests/                   machine-readable installation contracts
  └─ scripts/                    maintainer/index/release entrypoints

ukit install
  ├─ detect project + stack + providers
  ├─ load/validate/select manifest items
  ├─ render templates with project variables
  ├─ build diff plan
  ├─ apply safely with backup/lock/metadata
  ├─ build .cache/index
  └─ install index refresh hooks

project sau khi cài
  ├─ CLAUDE.md / AGENTS.md
  ├─ .claude/                     canonical Claude workspace
  ├─ .codex/                      Codex settings + links
  ├─ opencode.json                OpenCode integration
  ├─ .omp/                        omp config/agents/bridge
  ├─ .ukit/storage/               shared mutable runtime state
  ├─ .cache/index/                generated code-index artifacts
  ├─ docs/                        project memory/status/handoff/worklog baseline
  └─ PROJECT_IMPORTANT.md         owner-owned project rules
```

### Hai lớp runtime

1. **Package-side `src/`**: chạy trực tiếp từ npm để cài, update, diff, doctor, uninstall, index, memory và release tooling.
2. **Install-side `templates/.claude/ukit/`**: được copy vào project. Các hook của AI host chạy các `.mjs`/`.sh` trong cây này ở process riêng và ghi state vào `.ukit/storage`.

Một số module có source twin: ví dụ compact threshold có cả `src/core/compact/threshold.js` và `templates/.claude/ukit/runtime/compact-threshold.mjs`. Đây là vùng cần parity test vì source package và runtime đã cài phải cùng semantics.

### Persistence namespaces

- `.claude/ukit/.ukit/` — installer metadata, managed paths, backup của file UKit-managed.
- `.ukit/storage/` — runtime state dùng chung: config, cache, memory, compact history, output history, prompt cache, backups.
- `.cache/index/` — code index JSON artifacts.
- `docs/` — knowledge/handoff/status/worklog của project.
- Không có database; persistence chủ yếu là JSON + atomic write + lock directory.

## 5. Luồng cài đặt end-to-end

Entry point `bin/ukit` đọc version package, cwd và argv, đặt watchdog CLI mặc định 120 giây (`UKIT_CLI_DEADLINE_MS` có thể override), rồi gọi `src/cli/index.js`.

Luồng `install`:

1. Parse adapter/tool flags.
2. Detect project context: tên project, package manager, OS, Node version.
3. Detect stack bằng dependency/file signals: frontend, backend API, PostgreSQL, Nuxt/Vue, Next, Flutter, React Native, Docker, monorepo, TypeScript, DuraOne và các pack liên quan.
4. Detect provider context. Hiện tại provider detection vẫn tối giản và xác nhận Unic supported; chưa phải discovery layer đầy đủ.
5. Load và validate `manifests/platform.full.yaml`.
6. Chọn item theo `enabledByDefault`, detected packs, adapter selection và dependency `requires`; topo-sort và phát hiện cycle/missing dependency.
7. Build variables project/runtime/stack/provider/compact rồi render template `{{dotted.path}}`.
8. Build plan: path containment, text/binary handling, links, skip/overwrite/append/merge strategy.
9. Diff state hiện tại với desired state.
10. Apply plan với atomic write, exclusive seed, backup, link handling, lock, TCC protection và user-content protection.
11. Ghi `.claude/ukit/.ukit/install.json` với version, manifest, stack, providers, summary và managed relative paths.
12. Migrate legacy runtime nếu phát hiện layout cũ, ensure `.gitignore`, repair broken hooks, xử lý gateway resilience và prune obsolete managed paths.
13. Build code index vào `.cache/index`.
14. Cài refresh hooks cho index.

`ukit diff` dừng ở plan; `doctor/status/memory/index` chủ yếu inspect hoặc cập nhật state/cache tùy command.

## 6. Manifest và số lượng asset

`manifests/platform.full.yaml` là manifest cài đặt chính, `version: 1`, `autoDiscoverTemplates: false`. Tại mốc phân tích có **144 item**, trong đó **137 item enabled mặc định**:

| Loại item | Số lượng | Vai trò |
|---|---:|---|
| `config` | 60 | docs, settings, runtime, adapter config |
| `skill` | 44 | SKILL.md và specialist bundles |
| `link` | 5 | shared trees như Codex/OXML |
| `agent` | 6 | agent definitions |
| `command` | 6 | handoff commands |
| `hook` | 23 | lifecycle/safety/verification hooks |

Các pack chính:

- `core`: 133 item manifest entries.
- `duraone`: 5 item.
- `frontend`: 2 item.
- `backend-api`: 1 item.
- `postgres`: 3 item.

Các merge strategy quan trọng:

- `skip`: seed-once; file trở thành owner/user property, reinstall không rewrite và uninstall không xóa.
- `overwrite_with_backup`: cập nhật asset UKit với backup trước khi ghi.
- `merge_env_overwrite_with_backup`: merge có kiểm soát cho settings/env.
- `append`/`prepend`: dùng ở các item khai báo tương ứng.
- `link`: tạo link cho cây dùng chung giữa host.

`PROJECT_IMPORTANT.md` là invariant quan trọng: tạo bằng exclusive `wx` khi path thật sự vắng, không rename-overwrite, không theo symlink; uninstall backup vào root dưới dạng `PROJECT_IMPORTANT.md.ukit-backup[.n]` thay vì xóa.

## 7. Các host được hỗ trợ

| Host | Cách tích hợp | File chính | Đặc điểm |
|---|---|---|---|
| Claude Code | native settings, hooks, skills, agents, commands | `.claude/settings.json`, `.claude/hooks`, `.claude/skills`, `.claude/agents`, `CLAUDE.md` | canonical source cho hook behavior và shared assets |
| OpenAI Codex | host settings + links sang Claude assets | `.codex/settings.json`, `.codex/skills`, `.codex/ukit`, `.codex/agents` | tái sử dụng asset, có Codex-specific README/settings |
| OpenCode | một JSON project config | `opencode.json`, `AGENTS.md`, shared `.claude/skills` | commands `ukit-route/context/verify/triage/query/index` và handoff |
| omp / Oh My Pi | native config/agents + Claude provider + bridge | `.omp/config.yml`, `.omp/AGENTS.md`, `.omp/RULES.md`, `.omp/agents`, `.omp/hooks/pre/ukit-bridge.js` | agent phải là file native; skills/commands không nhân đôi |

### Adapter bridge

- Codex chủ yếu dùng link tới `.claude/skills`, `.claude/agents`, `.claude/ukit`.
- OpenCode dùng preset `templates/adapter-presets/opencode/opencode.template.json`.
- omp bridge chuẩn hóa event/tool của omp về payload kiểu Claude, gọi lại cùng `.claude/hooks`, map verdict `allow/ask/deny`, phân biệt fail-closed với advisory, bounded payload và diagnostic redaction.
- Không có plugin marketplace hay plugin registry tổng quát. Extension points thực tế là manifest item, adapter, template, skill, agent, command và hook.

## 8. Skills hiện có

Canonical skills nằm trong `templates/.claude/skills/`, sau đó được cài vào `.claude/skills/`. Có **37 thư mục `SKILL.md`** hiện diện trong template tree:

- **Core workflow/quality:** `delivery`, `docs-quality`, `repo-maintenance`, `next-step`, `update-status`, `executing-plans`, `project-learning`, `skill-quality`, `verification-before-completion`, `testing-quality`, `testing-anti-patterns`, `test-driven-development`, `subagent-driven-development`.
- **Debug/review/security:** `debugging-toolkit`, `root-cause-tracing`, `code-review`, `discover-security`, `research`.
- **Application stacks:** `frontend`, `frontend-vue`, `backend-api`, `postgres`, `duraone`, `docker-packaging`, `sql-optimization-patterns`.
- **UI/document assets:** `frontend-design`, `webapp-testing`, `file-organizer`, `canvas-design`, `pdf`, `pdf-processing`, `pdf-processing-pro`, `pptx`, `docx`.
- **Supporting bundles:** `_shared/ooxml`, `docs-manager`, `systematic-debugging`.

Nhiều skill có reference, examples, scripts và asset riêng. `SKILL.md` là activation contract; route engine không chỉ đọc prompt mà còn xem command/tool signals và target file.

### Auto-routing

`src/index/routeCatalog.js` có **27 route entries**. Ví dụ:

- DuraOne, Vue/Nuxt, frontend, backend API, PostgreSQL.
- Docker/containerization.
- security, code review, debugging, testing, webapp testing, root-cause, research.
- docs-quality, next-step, update-status, repo-maintenance, delivery.
- executing-plans, file-organizer, PDF, PPTX, sharing-skills, canvas-design.

`taskRouting.js` còn suy ra:

- intent mode: informational, implementation, debugging, docs, status, handoff…
- execution mode: `tiny-fix`, `local-fix`, `local-build`, `find-cause`, `shared-edit`, `map-impact`, `review-release`.
- context recommendation và verification recommendation.
- delegation/tier lane.
- handoff/worklog budget.

## 9. Agents và handoff commands

Sáu agent canonical:

1. `feature-implementer` — implement feature bounded, có verification.
2. `code-reviewer` — review evidence-first, khác model với executor khi handoff yêu cầu.
3. `handoff-planner` — lập plan/task waves và test plan.
4. `bug-debugger` — reproduce, trace root cause, fix và verify.
5. `ukit-vision-analyst` — lane chuyên đọc image; không để model không có vision đoán nội dung ảnh.
6. `ukit-small-task-maintainer` — chore nhỏ, docs/task cleanup, classification; non-blocking và hand-back khi gặp risk.

Sáu command handoff:

- `handoff-create`
- `handoff-implement`
- `handoff-review`
- `handoff-status`
- `handoff-clear`
- `handoff-fullstack`

Handoff state machine dùng `docs/AI_HANDOFF/RUN.md`, `INDEX.md`, `ACTIVE.md`, `PLAN.md`, task files và archive cycle. Runtime config yêu cầu test plan, test-first, verification trong cùng turn, review bằng model khác, block critical/changes-requested và commit/push theo wave khi flow fullstack được bật.

## 10. Hooks và plugin-like behavior

Claude settings khai báo lifecycle `PreToolUse`, `PostToolUse`, `UserPromptSubmit`, `Stop`, `PreCompact`, `SessionStart`. Template có 22 shell hooks chính:

- `skill-router.sh` — tự route skill/context/execution mode.
- `vision-router.sh` — route hình ảnh tới vision lane khi cần.
- `handoff-resume.sh` — resume cursor.
- `task-watchdog.sh` — theo dõi task progress.
- `auto-prune-bash.sh` — dọn state bash permission.
- `completion-gate.sh` — không cho claim done thiếu evidence.
- `context-hardcap-gate.sh` — hard cap protection.
- `handoff-model-guard.sh` — kiểm tra model/tier lane.
- `verification-guard.sh` — yêu cầu verification phù hợp contract.
- `pre-edit-backup.sh` / `post-edit-verify.sh` — safe patch trước/sau edit.
- `stale-spec-guard.sh` — chặn edit dựa trên spec/index stale.
- `auto-allow-bash.sh` — policy cho bash an toàn.
- `reset-compact-pressure.sh` — reset pressure sau lifecycle.
- `sensitive-data-guard.sh` — scan secret trước khi egress vào model.
- `record-execution.sh` — execution receipt/ledger.
- `context-window-guard.sh` — cảnh báo trước context API overflow, advisory-only.
- `project-important.sh` — inject owner instruction theo context epoch.
- `compress-output.sh` — nén tool output và giữ recovery state.
- `block-dangerous.sh` — chặn destructive shell command.
- `protect-files.sh` — bảo vệ owner/config/security files.
- `reinject-context.sh` — reinject memory/compact context.

### Safety behavior

- Secret gate fail-closed khi thấy high-confidence API key, JWT, private-key block, secret file hoặc command dump secret; chỉ trả label/redacted preview, không echo secret value.
- `PROJECT_IMPORTANT.md` giới hạn 6.000 Unicode code points, strict UTF-8/control validation, deterministic envelope và scan secret trước injection.
- `block-dangerous.sh` deny các pattern như `rm -rf`, force push, hard reset, disk formatting, fork bomb; omp config là defense-in-depth còn script là authority.
- Safe Patch backup/delta verification bảo vệ edit lớn/shared-risk.
- Hook input có bounded staging, process-tree deadline, telemetry và rotation để tránh freeze hoặc unbounded growth.
- Context guard advisory; completion/verification/handoff gates có contract riêng.

## 11. Runtime config và model orchestration

Nguồn defaults là `templates/ukit/storage/config.json`, được render version hiện tại. Các nhóm chính:

- `autonomy`: balanced mặc định, ảnh hưởng verification/delegation.
- `security`: sensitive-data gate bật mặc định, allowlist do human quản lý.
- `compact`: token threshold, hard cap, context-rot detection, ask-before-drop, Codex/agent context budget.
- `tokenPipeline`: input compression, output compression, prompt cache.
- `router`: default model, advisor model, giới hạn advisor calls.
- `orchestration`: contracts, model tiers, escalation.
- `memory`: auto capture, progressive retrieval, injection budget, archive/session bounds, redaction.
- `validation`: auto retry, confidence threshold.
- `safePatch`: backup, delta line/hunk/cell limits, strict shared risk.
- `handoff`: cross-tool, parallel agent limit, plan/executor/reviewer requirements, cursor/commit/push policy.
- `subagents`: lite maintainer, smart diff reviewer, vision agent, sidecar use cases và hand-back rules.

Ba cost/reasoning tiers:

- `unic-lite`: đọc tài liệu, git/query, summaries, chore nhỏ.
- `unic-code`: mặc định cho search/edit/implementation/normal verification.
- `unic-smart`: deep reasoning, audit, root-cause, review/release.

`unic-vision` là capability lane độc lập, không phải tier thứ tư; chỉ dùng khi capability đọc ảnh được xác nhận.

Execution contracts:

| Contract | Mục tiêu |
|---|---|
| `tiny-fix` | 1 bước, không delegation, verification tối thiểu |
| `local-fix` | sửa local với targeted verification |
| `local-build` | write + verification, sidecar review không block |
| `find-cause` | root-cause trước rồi targeted verification |
| `shared-edit` | impact/shared risk, verify rồi widen nếu cần |
| `map-impact` | cần impact evidence trước claim/edit |
| `review-release` | evidence-first, report findings thay vì implementation |

`src/core/executionContracts.js` là source-of-truth cho bảng contract; shipped `route-task.mjs` giữ literal mirror và consistency tests khóa drift.

## 12. Code index và advisor context

Index artifacts ở `.cache/index/` gồm:

`meta.json`, `files.json`, `symbols.json`, `imports.json`, `calls.json`, `tests-map.json`, `hotspots.json`, `archetypes.json`, `relations.json`, `analogs.json`.

Schema hiện tại là 8. Index builder có:

- Git discovery hoặc filesystem fallback.
- symlink containment và loại trừ `node_modules`, `.git`, `.cache`, build/dist/vendor…
- discovery deadline 30 giây, bounded I/O/concurrency.
- incremental changed-file refresh, deletion handling và atomic artifact publish.
- freshness/stale detection và refresh reuse snapshot.
- query ranking từ path/descriptor/symbol/import/importer/test/hotspot/archetype.
- related tests, outline và analog context.

Các helper/package command:

- `scripts/index/build-index.mjs`
- `scripts/index/refresh-index.mjs`
- `scripts/index/query-index.mjs`
- `scripts/bug/triage.mjs`
- installed `.claude/ukit/index/query-index.mjs`, `route-task.mjs`, `resolve-context.mjs`, `verify-context.mjs`, `triage.mjs`, `impact-context.mjs`, `safe-patch.mjs`…

### Code Intelligence Plane đang phát triển

Working tree hiện có ba foundation modules mới:

- `src/core/codeintel/providers.js`: provider registry, `IndexFileSyntaxProvider`, `NullSemanticProvider`, `createEdge`.
- `src/core/codeintel/freshness.js`: Git/config/overlay identity, freshness levels L0–L4 và repair level.
- `src/core/codeintel/packet.js`: context packet v1, evidence levels/sources, validation, deterministic text output.

Đây là contract/foundation, chưa phải semantic engine đầy đủ. Semantic provider mặc định vẫn null; LSP/graph/provider thật là hướng tiếp theo.

## 13. Memory và context continuity

### Memory hiện hành

`src/core/memory/store.js`, `retrieval.js`, `hygiene.js` và `src/cli/commands/memory.js` đã có:

- list/search/recall/forget/export.
- project/session scoping.
- pattern candidate propose/approve/reject.
- conflict/supersede hygiene và session consolidation.
- progressive retrieval theo context pressure.
- prompt cache, compact history và memory injection.
- secret redaction và giới hạn injection.

### Memory v2 đang triển khai

`src/core/memory/records.js` trong working tree định nghĩa record types:

- `project_rule`
- `derived_fact`
- `episode`
- `procedure`

Có scopes repo/branch/task/session/user, statuses active/stale/contradicted/archived và validators như `createRecord`, `normalizeRecord`, `isRecordUsable`.

Tuy nhiên theo source/hand-off hiện tại, schema v2 chưa nối end-to-end vào store/CLI. Chưa nên mô tả Memory v2 như một feature đã hoàn tất; nên gọi là **đang thực hiện trong C26**.

## 14. Tests, consistency và release

Test tree có các lane chính:

- `tests/core/`
- `tests/cli/`
- `tests/manifest/`
- `tests/render/`
- `tests/context/`
- `tests/stack/`
- `tests/index/`
- `tests/hooks/`
- `tests/liveness/`
- `tests/integration/`
- `tests/consistency/`
- `tests/benchmarks/`
- `tests/scripts/`
- `tests/handoff/`

Strengths của test strategy:

- behavior/integration thật với temp project và subprocess.
- packed npm artifact smoke.
- template↔installed parity.
- manifest dependency/selection.
- hook timeout, process tree, race, lock và liveness.
- index incremental/full equivalence, symlink containment, timeout.
- owner-file byte/BOM/CRLF/symlink preservation.
- docs renderer/rule marker/semantic mutation tests.
- release truthfulness và timeout guards.

Chưa nên khẳng định quantitative line/branch coverage: không thấy Istanbul/V8 threshold trong survey. Một số validation/docs surfaces vẫn có `manual`/`none` theo registry.

Release contract của project owner mạnh hơn script verifier thông thường:

1. Git commit/push và tag.
2. GitHub Release từ tag.
3. `npm publish --dry-run`, sau đó `npm publish`.
4. Kiểm tra `npm view @ngockhoale/ukit version`.
5. Chạy `node scripts/release/verify-release.mjs --post-publish`.
6. Package version, Git tag/release và npm registry phải parity.

Tài liệu release nói 2.6.7 đã publish/parity, nhưng trong phân tích này chưa gọi npm/network hay chạy release verifier; đây là **documented claim**, không phải verification mới.

## 15. Trạng thái hiện tại tại ngày phân tích

### Đã có và đang ở baseline 2.6.7

- Manifest-driven installer/update/diff/doctor/uninstall.
- Claude Code, Codex, OpenCode, omp adapters.
- Canonical instruction renderer và rule catalog.
- 37 skill directories, 6 agents, 6 handoff commands, 22 functional hooks.
- Hidden `.ukit` runtime: compact, cache, memory, output, token, handoff, safe patch.
- Index build/query/triage/context/verify/route.
- Owner-file preservation và sensitive-data gate.
- Extensive liveness, parity, artifact và consistency test system.

### Đang làm, chưa nên gọi là hoàn tất

`docs/AI_HANDOFF/RUN.md` hiện ghi:

- Cycle C26.
- Phase `I3`.
- Cursor: plan committed tại `f45eab2`.
- Next: wave 0 (TASK-001/TASK-003), sau đó wave 1 và wave 2.

`docs/AI_HANDOFF/INDEX.md` liệt kê TASK-001..011 là ready theo ba dependency waves. Mục tiêu chính là Memory v2 và Code Intelligence Plane P0–P3.

Tại thời điểm chụp Git snapshot **trước khi tạo báo cáo này**, working tree có 5 file modified và 7 nhóm/file untracked. Hai file tài liệu được tạo/cập nhật trong chính phiên phân tích (`docs/PROJECT_DESCRIPTION.md`, `docs/WORKLOG.md`) được ghi riêng ở worklog và không thuộc snapshot ban đầu.

- Modified ban đầu: `docs/AI_HANDOFF/RUN.md`, TASK-001, TASK-003, TASK-004, TASK-005.
- Untracked ban đầu: `docs/PROJECT_DESCRIPTION.md`, `src/core/codeintel/`, `src/core/memory/records.js`, `tests/core/codeintel.test.js`, `tests/core/contextPacket.test.js`, `tests/core/freshness.test.js`, `tests/core/memoryV2.test.js`.

Điều này mâu thuẫn với một số câu trong `docs/STATUS.md` nói C25 đã đóng và repo clean/idle. Đối với advisor, trạng thái đáng tin cậy hơn là **C26 đang active và working tree chưa clean**; khi refresh báo cáo phải chạy lại `git status --short` thay vì dùng nguyên số liệu snapshot cũ.

## 16. Các khoảng trống/drift cần advisor biết

1. `QUICK_START.md` đang dùng package name `@ukit/cli`, trong khi package thật là `@ngockhoale/ukit`; đây là drift user-facing ưu tiên cao.
2. Root `docs/TASKS.md` và `docs/UKIT_INTERNALS.md` không hiện diện, trong khi một số contract tham chiếu chúng; bản shipped source thực tế của internal guide là `templates/docs/UKIT_INTERNALS.md`.
3. `docs/PROJECT.md` còn placeholder ở Data Flow, Business Rules và Dangerous Areas; không nên để AI suy đoán từ phần trống.
4. `docs/STATUS.md` đã ghi C25 ship nhưng vẫn còn wording cũ và không phản ánh C26 working tree.
5. `src/core/codeintel/` mới có packet/freshness/providers; chưa có semantic provider/LSP, retriever, compiler, manifest/router v2 hoặc `ukit code` command.
6. Memory v2 record contract mới có foundation; store/migration/CLI end-to-end chưa hoàn tất.
7. Provider detection hiện hard-code Unic supported; không nên tuyên bố đã có provider health discovery đầy đủ.
8. Runtime có nhiều source/template twin; thay đổi một phía mà không parity test dễ tạo drift.
9. Manifest 144 entries và 22+ hook lifecycle tạo maintenance surface lớn; manifest-wide source/target executable coverage vẫn là vùng cần tiếp tục củng cố.
10. Index/query là heuristic/index-backed, không phải semantic code graph hoàn chỉnh; kết quả phải được advisor coi là evidence gợi ý, không phải sự thật tuyệt đối.
11. Release verifier kiểm tra mạnh artifact/local/npm view nhưng không tự thực hiện toàn bộ Git tag/GitHub Release governance; owner policy vẫn phải được tuân thủ.

## 17. Hướng cải tiến được đề xuất

Đây là backlog tư vấn, chưa tự động áp dụng:

### Ưu tiên P0

- Hoàn tất C26 theo đúng dependency waves: memory v2 store/migration, context packet, freshness, provider contracts, router/retriever/compiler và CLI.
- Giữ backward compatibility hoặc migration rõ ràng giữa legacy memory JSON và v2 records.
- Thêm `ukit code`/code-intelligence surface chỉ sau khi packet, freshness, budget và evidence contracts ổn định.
- Khi hoàn tất, cập nhật đồng thời source, templates, manifest, CLI help, docs, tests và CHANGELOG.

### Ưu tiên P1

- Sửa `QUICK_START.md` và đồng bộ terminology `MEMORY`/`STATUS`/`WORKLOG`.
- Đồng bộ `STATUS.md` với `RUN.md`/`INDEX.md`; không để tài liệu nói repo idle khi handoff run còn active.
- Thêm universal manifest coverage test: mọi `sourceTemplate` phải tồn tại, mọi target quan trọng phải có artifact smoke.
- Tích hợp post-edit index/memory invalidation để code index phản ánh thay đổi nhanh hơn.
- Xây semantic provider/LSP adapter sau khi provider interface đã ổn định.

### Ưu tiên P2/P3

- RRF/hybrid rerank giữa lexical, symbol, relation, memory và analog lanes.
- Impact/call graph sâu hơn 2-hop, summaries và co-change mining từ Git.
- Optional embeddings/vector lane chỉ khi có budget/benchmark contract.
- Benchmark scorecard cho advisor quality, token savings, latency, false-positive route và code-fix success.
- Giảm duplication giữa source runtime và shipped runtime bằng generator hoặc parity gate mạnh hơn, nhưng không phá one-command UX.

## 18. Protocol theo dõi Git để cập nhật tài liệu này

Mỗi lần cần refresh description, dùng mốc Git được lưu ở đầu file thay vì đọc lại mù toàn bộ repository:

1. Đọc `Analysis date`, `Git baseline`, `Version` ở đầu file.
2. Kiểm tra commit hiện tại và working tree:
   - `git rev-parse HEAD`
   - `git status --short`
3. So sánh commit:
   - `git diff <Git baseline>..HEAD --stat`
   - `git diff <Git baseline>..HEAD -- src templates manifests scripts tests package.json`
4. So sánh cả thay đổi chưa commit:
   - `git diff --stat`
   - kiểm tra các path `??` riêng vì `git diff` không hiện untracked.
5. Chỉ đọc lại các module bị thay đổi và các mirror/template/test liên quan; sau đó cập nhật report.
6. Thêm một dòng vào bảng Revision History, ghi ngày, commit, version, thay đổi chính và test/release evidence.
7. Không coi `docs/STATUS.md` là source truth nếu nó mâu thuẫn với source hoặc Git; source + current Git state thắng.

### Revision History

| Ngày | Git/version | Nội dung |
|---|---|---|
| 2026-09-19 | `f45eab2` / `2.6.7` | Phân tích toàn repository; ghi nhận baseline 2.6.7, C26 active, codeintel/memory-v2 foundation trong working tree, adapter/skill/hook/runtime/index architecture và các drift cần xử lý. |

## 19. File evidence quan trọng

- `package.json` — package/version/bin/scripts/dependency.
- `bin/ukit` — executable entrypoint và deadline.
- `src/cli/index.js` — command dispatcher.
- `src/cli/commands/install.js` — install orchestration từ CLI.
- `src/core/runInstallPipeline.js` — install lifecycle.
- `src/core/buildPlan.js`, `diffPlan.js`, `applyPlan.js`, `fileOps.js` — plan/apply/safety.
- `src/manifest/loadManifest.js`, `validateManifest.js`, `selectItems.js` — manifest contract.
- `manifests/platform.full.yaml` — toàn bộ installable assets.
- `src/index/buildIndex.js`, `queryIndex.js`, `taskRouting.js`, `verificationPlan.js` — index/advisor context.
- `src/core/projectImportant.js`, `sensitiveValueScanner.js` — owner context và secret gate.
- `src/core/memory/store.js`, `retrieval.js`, `hygiene.js`, `records.js` — memory hiện tại và v2 foundation.
- `templates/.claude/settings.json`, `templates/.claude/hooks/` — Claude lifecycle.
- `templates/.omp/config.yml`, `templates/.omp/hooks/pre/ukit-bridge.js` — omp adapter.
- `templates/.codex/settings.json`, `templates/adapter-presets/opencode/opencode.template.json` — Codex/OpenCode adapters.
- `templates/instructions/`, `src/render/instructionRenderer.js`, `manifests/instructionRules.yaml` — canonical instruction system.
- `.ukit/storage/config.json`, `templates/ukit/storage/config.json` — runtime policy/defaults.
- `docs/AI_HANDOFF/RUN.md`, `INDEX.md`, `ACTIVE.md`, `PLAN.md`, `SPEC.md` — current engineering state and C26 roadmap.
- `CHANGELOG.md`, `docs/RELEASE_CHECKLIST.md`, `PROJECT_IMPORTANT.md` — release evidence and mandatory publish policy.
