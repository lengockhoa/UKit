---
name: docs-manager
description: Standardized documentation workflow for template-based projects. Use when creating, restructuring, or syncing project docs (README, docs/*.md, CHANGELOG) with the code.
---

# Documentation Manager Skill

> Skill này giúp AI agents làm việc với docs chuẩn hóa trong mọi project

## When to Use This Skill

AI agent NÊN dùng skill này khi:

- 🆕 Bắt đầu làm việc với project mới
- 📖 Cần hiểu cấu trúc và quy tắc của project
- 🏗️ Đưa ra quyết định về kiến trúc
- 🐛 Debug vấn đề phức tạp
- 🤝 Handoff giữa các agents
- 📝 Cập nhật documentation

## Documentation Structure

Mọi project sử dụng skill này PHẢI có folder `docs/` theo cấu trúc chuẩn (README, project, memory, architecture/, agents/, standards/, workflows/, context/, guides/, models/). Full tree: [`conventions-and-examples.md`](conventions-and-examples.md#documentation-structure).

## Workflow: How AI Should Use This Skill

### 🎬 Phase 1: Initial Context Loading (LUÔN LÀM ĐẦU TIÊN)

**Khi bắt đầu với project mới hoặc conversation mới:**

```bash
# Bước 1: Đọc README.md - Entry point
cat docs/README.md

# Bước 2: Hiểu project
cat docs/PROJECT.md

# Bước 3: Load context
cat docs/MEMORY.md

# Bước 4: Xác định vai trò
cat docs/agents/agent-roles.md
```

**Output mong đợi sau Phase 1:**

- ✅ Hiểu project làm gì
- ✅ Biết tech stack
- ✅ Nắm được decisions quan trọng
- ✅ Xác định được vai trò của mình

---

### 🛠️ Phase 2: Task-Specific Preparation

**Tùy vào task type, đọc thêm:**

#### Nếu task = "Develop feature mới"

```bash
cat docs/architecture/overview.md
cat docs/architecture/data-model.md
cat docs/standards/coding-conventions.md
cat docs/workflows/development.md
```

#### Nếu task = "Fix bug"

```bash
cat docs/context/known-issues.md
cat docs/guides/troubleshooting.md
cat docs/workflows/debugging.md
cat docs/MEMORY.md  # Tìm cases tương tự
```

#### Nếu task = "Design architecture"

```bash
cat docs/architecture/overview.md
cat docs/context/constraints.md
cat docs/context/business-rules.md
cat docs/standards/coding-conventions.md
```

#### Nếu task = "Review code"

```bash
cat docs/standards/coding-conventions.md
cat docs/workflows/code-review.md
cat docs/architecture/data-model.md
```

---

### ✍️ Phase 3: Execution

**Trong quá trình làm:**

1. **Tuân thủ standards**
   - Luôn follow `docs/standards/coding-conventions.md`
   - Check `docs/architecture/data-model.md` khi làm việc với DB
   - Apply `docs/standards/error-handling.md`

2. **Document decisions**
   - Quyết định quan trọng → ghi vào `docs/MEMORY.md`
   - Phát hiện issue mới → ghi vào `docs/context/known-issues.md`
   - Thay đổi architecture → update `docs/architecture/`

3. **Cross-check context**
   - Trước khi implement → check `docs/context/constraints.md`
   - Không chắc business logic → check `docs/context/business-rules.md`

---

### 🔄 Phase 4: Handoff & Documentation

**Trước khi handoff hoặc kết thúc task:**

1. **Update memory.md**

```markdown
## [2025-01-24] - [Task Title]

**Context**: Làm gì? Tại sao?
**Decision**: Quyết định quan trọng nào?
**Impact**: Ảnh hưởng đến đâu?
**Next Steps**: Cần làm gì tiếp?
```

2. **Update relevant docs**
   - Architecture changed? → Update `docs/architecture/`
   - New convention? → Update `docs/standards/`
   - Found issue? → Update `docs/context/known-issues.md`

3. **Prepare handoff**
   - Summarize work done
   - Document blockers/questions
   - Point to relevant docs sections

---

## Key Principles

**DO**: đọc docs trước khi code (README → project → memory → standards, không skip); follow conventions nghiêm ngặt (code style, DB rules, commit conventions); document mọi decision/issue/architecture change ngay khi phát sinh; cross-reference giữa các file để build mental map; update docs proactively khi có thông tin mới.

**DON'T**: đừng code trước khi đọc conventions; đừng tự ý đổi code style hay bỏ qua architecture constraints; đừng để decision chỉ nằm trong chat mà không ghi vào memory.md; đừng duplicate thông tin — check docs trước khi thêm mới, consolidate thay vì scatter.

---

## Code Conventions

UUID primary keys (not auto-increment), no FK constraints, Oracle schema prefixes, and JS/SQL naming patterns: [`conventions-and-examples.md`](conventions-and-examples.md).

---

## Agent Coordination

Four agent roles (Architect, Coder, Debugger, Orchestrator) and handoff-trigger rules: [`conventions-and-examples.md`](conventions-and-examples.md#agent-coordination).

---

## Examples

Two worked examples (starting a new feature, debugging an issue) walking through which docs to load and when to write to `memory.md`: [`conventions-and-examples.md`](conventions-and-examples.md).

---

## Initialization: Setting Up Docs for New Project

**Nếu project CHƯA có docs/, tạo từ template:**

```bash
# Create structure
mkdir -p docs/{architecture,agents/prompts,standards,workflows,context,guides,models}

# Create essential files
touch docs/{README.md,project.md,memory.md}
touch docs/agents/agent-roles.md
touch docs/standards/coding-conventions.md
touch docs/guides/onboarding.md

# Copy templates from this skill
# (Templates sẽ có trong skill folder)
```

---

## Success Metrics

Skill hoạt động tốt khi:

- ✅ AI onboard project < 5 phút
- ✅ Code consistent theo standards
- ✅ Ít questions lặp lại
- ✅ Decisions được document đầy đủ
- ✅ Handoff giữa agents mượt mà
- ✅ Docs luôn up-to-date

---

## Troubleshooting

### Problem: Docs outdated

**Solution**: Đọc `docs/MEMORY.md` - decision gần nhất là gì?

### Problem: Không biết dùng agent nào

**Solution**: Đọc `docs/agents/agent-roles.md`

### Problem: Không biết convention

**Solution**: Đọc `docs/standards/coding-conventions.md`

### Problem: Business logic không rõ

**Solution**: Đọc `docs/context/business-rules.md`

---

**Last Updated**: 2025-01-24
**Version**: 1.0.0
**Maintained by**: LeNK
