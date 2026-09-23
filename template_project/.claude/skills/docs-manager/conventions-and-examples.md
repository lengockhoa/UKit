# Docs Manager — Code Conventions and Worked Examples

## Documentation Structure

Full `docs/` folder layout this skill expects:

```
docs/
├── README.md                    # 🎯 BẮT ĐẦU TẠI ĐÂY - Navigation hub
├── project.md                   # 📋 Project overview
├── memory.md                    # 🧠 Decisions & context log
│
├── architecture/                # 🏗️ System design
│   ├── overview.md             # Architecture tổng quan
│   ├── tech-stack.md           # Technologies sử dụng
│   ├── data-model.md           # Database schema
│   ├── api-design.md           # API specifications
│   └── deployment.md           # Infrastructure
│
├── agents/                      # 🤖 Multi-agent coordination
│   ├── agent-roles.md          # Vai trò từng agent
│   ├── orchestration.md        # Flow điều phối
│   ├── prompts/                # System prompts
│   │   ├── architect.md
│   │   ├── coder.md
│   │   ├── debugger.md
│   │   └── orchestrator.md
│   └── handoff-rules.md        # Quy tắc chuyển giao
│
├── standards/                   # 📏 Coding standards
│   ├── coding-conventions.md   # Code style
│   ├── commit-conventions.md   # Git conventions
│   ├── file-structure.md       # File organization
│   ├── error-handling.md       # Error handling
│   └── security.md             # Security rules
│
├── workflows/                   # 🔄 Development processes
│   ├── development.md          # Feature development flow
│   ├── debugging.md            # Debug process
│   ├── testing.md              # Testing strategy
│   ├── deployment.md           # Deployment process
│   └── code-review.md          # Review checklist
│
├── context/                     # 📚 Business context
│   ├── business-rules.md       # Business logic
│   ├── constraints.md          # Technical constraints
│   ├── dependencies.md         # External dependencies
│   └── known-issues.md         # Known issues & workarounds
│
├── guides/                      # 📖 How-to guides
│   ├── onboarding.md           # AI onboarding
│   ├── quick-start.md          # Quick setup
│   ├── troubleshooting.md      # Common problems
│   └── faq.md                  # FAQs
│
└── models/                      # 🧠 AI model configs
    ├── model-configs.md        # Model configurations
    ├── model-selection.md      # When to use which model
    ├── token-optimization.md   # Token optimization
    └── fallback-strategy.md    # Fallback handling
```

## Agent Coordination

### Agent Roles (From docs/agents/agent-roles.md)

**Architect Agent**

- Design system architecture
- Make technical decisions
- Review architectural changes

**Coder Agent**

- Implement features
- Write tests
- Follow coding standards

**Debugger Agent**

- Analyze bugs
- Find root causes
- Verify fixes

**Orchestrator Agent**

- Break down tasks
- Coordinate agents
- Track progress

### Handoff Rules

**Khi nào handoff?**

- Architect → Coder: Sau khi design xong
- Coder → Debugger: Khi gặp bug
- Debugger → Architect: Bug do design issue
- Any → Orchestrator: Task phức tạp cần break down

**Trước khi handoff:**

1. Update `docs/memory.md` với context
2. Summarize work done
3. List blockers/questions
4. Point to relevant docs

## Code Conventions (From docs/standards/coding-conventions.md)

### Database Rules

```javascript
// ✅ ĐÚNG: UUID primary keys
id: {
  type: DataTypes.UUID,
  defaultValue: DataTypes.UUIDV4,
  primaryKey: true
}

// ❌ SAI: Auto-increment
id: {
  type: DataTypes.INTEGER,
  autoIncrement: true,
  primaryKey: true
}

// ✅ ĐÚNG: No foreign key constraints
user_id: {
  type: DataTypes.UUID,
  allowNull: false
}

// ❌ SAI: With FK constraint
user_id: {
  type: DataTypes.UUID,
  references: { model: 'users', key: 'id' }
}
```

### Oracle Schema Prefix

```sql
-- ✅ ĐÚNG: With schema prefix
SELECT * FROM APPS.MTL_SYSTEM_ITEMS_B

-- ❌ SAI: Without prefix
SELECT * FROM MTL_SYSTEM_ITEMS_B
```

### Naming Conventions

```javascript
// Variables & Functions: camelCase
const userName = "LeNK";
function getUserData() {}

// Classes: PascalCase
class UserService {}

// Constants: UPPER_SNAKE_CASE
const API_BASE_URL = "https://api.example.com";

// Files: kebab-case
user - service.js;

// DB tables/columns: snake_case
(users, user_profiles, created_at);
```

## Examples

### Example 1: Starting New Feature

```bash
# User request: "Add user authentication"

# Step 1: Load context
cat docs/README.md
cat docs/project.md
cat docs/memory.md

# Step 2: Check if similar feature exists
grep -r "authentication" docs/memory.md
cat docs/context/known-issues.md

# Step 3: Load relevant docs
cat docs/architecture/overview.md
cat docs/architecture/data-model.md
cat docs/standards/coding-conventions.md
cat docs/standards/security.md

# Step 4: Check workflows
cat docs/workflows/development.md

# Step 5: Start development following conventions

# Step 6: Document decision
echo "## [2025-01-24] - User Authentication
**Context**: Need secure user auth
**Decision**: Using bcrypt + JWT
**Impact**: New users table, auth middleware
**Next**: Implement signup/login endpoints" >> docs/memory.md
```

### Example 2: Debugging Issue

```bash
# User: "PostgreSQL auto-increment not working"

# Step 1: Check known issues
cat docs/context/known-issues.md

# Step 2: Check conventions
cat docs/standards/coding-conventions.md
# → Found: We use UUID, not auto-increment!

# Step 3: Check memory for similar cases
grep -r "auto-increment\|UUID" docs/memory.md

# Step 4: Provide solution based on conventions
# Step 5: Update docs if needed
```
