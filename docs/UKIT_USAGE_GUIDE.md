# UKit Usage Guide: Working with Claude Code

Complete guide with real-world examples for common development tasks.

## Table of Contents

1. [Quick Start](#quick-start)
2. [Creating New Features](#creating-new-features)
3. [Adding Small Functions](#adding-small-functions)
4. [Working with SQL](#working-with-sql)
5. [Creating Master/CRUD Pages](#creating-mastercrud-pages)
6. [Code Review and Debugging](#code-review-and-debugging)
7. [Documentation](#documentation)
8. [Best Practices](#best-practices)

---

## Quick Start

> Primary workflow: teammates should only need to remember **`ukit install`**.
> Open Claude/Codex and ask naturally. Skills, indexed context, and any helpful internal subagents should route automatically.
> If you still see older `/ukit` or MCP examples later in this document, treat them as legacy/historical examples — they are **not** the required day-to-day workflow.

### First Time Setup

```bash
ukit install
```

Then:
1. Open Claude Code or Codex in the repo
2. Describe the task in natural language
3. Let UKit route the right skill + source-code index + verification lane

### Basic Workflow

```
User Request → Intent Router → Complexity Check → Index/Skill Route → Direct work or selective internal subagent → Complete Task
```

**Complexity Levels**:
- **Trivial** (1 line, typo) → Handle directly
- **Simple** (1-2 localized files) → Direct or 1 focused specialist
- **Standard** (clear but broader/noisy lane) → Selective internal subagent if it genuinely reduces context or unlocks parallel progress
- **Complex** (unknowns, multi-domain, batch execution) → Plan → indexed context → deliberate delegation only where separable

---

## Creating New Features

### Example 1: Add Email Notification Feature

**❌ BAD REQUEST** (too vague):
```
"Add email notifications"
```

**✅ GOOD REQUEST** (specific):
```
Create an email notification system:
- Send welcome email when user registers
- Send password reset email
- Use SendGrid API
- Store email templates in database
- Log all sent emails

Tech stack: Express.js backend, PostgreSQL
```

**What happens**:
1. The natural-language router classifies the request and resolves indexed context
2. AI stays direct for small scopes or may delegate internally to `feature-implementer` when the lane is clear and self-contained
3. Implements each component with the project’s patterns
4. Tests and verifies the scoped change

**Expected files**:
```
src/services/email/
├── emailService.ts       # SendGrid integration
├── templates.ts          # Email template management
└── logger.ts             # Email logging

migrations/
└── 001_create_email_logs.sql

tests/
└── email.test.ts
```

---

### Example 2: Add Product Search Feature

**REQUEST**:
```
Add product search with filters:
- Search by name, SKU, category
- Filters: price range, in stock only
- Return paginated results (20 per page)
- Cache results for 5 minutes

API: GET /api/products/search?q=&category=&minPrice=&maxPrice=&inStock=&page=
```

**Step-by-step conversation**:

**You**: Create product search API endpoint
```
@docs/PROJECT.md

Add product search with:
- Full-text search on name and SKU
- Filters: category, price range, stock status
- Pagination (20 items/page)
- Cache for 5 minutes

Endpoint: GET /api/products/search
```

**Claude**:
1. Reads existing product model
2. If MCP available: `draft_sql()` for search query
3. Creates endpoint with validation
4. Adds caching layer
5. Writes tests
6. Verifies with sample requests

**Result**:
```typescript
// src/routes/products.ts
router.get('/search', async (req, res) => {
  const { q, category, minPrice, maxPrice, inStock, page } = req.query;
  // ... validation + caching + query
});

// database/functions/fn_search_products.sql
CREATE OR REPLACE FUNCTION fn_search_products(...)
RETURNS SETOF v_product_search AS $$
-- ... with proper conventions
```

---

## Adding Small Functions

### Example 3: Add Input Validation Function

**❌ BAD REQUEST**:
```
"Add validation"
```

**✅ GOOD REQUEST**:
```
@src/utils/validation.ts

Add function to validate Vietnamese phone numbers:
- Format: 0[3|5|7|8|9]xxxxxxxx (10 digits)
- Return true/false
- Named: isValidPhoneVN
```

**What happens**:
1. Natural-language routing sees it's trivial (≤10 lines)
2. Handles directly without subagents
3. Adds function to existing file
4. No extra orchestration needed for a simple utility

**Result**:
```typescript
// src/utils/validation.ts
export const isValidPhoneVN = (phone: string): boolean => {
  const pattern = /^0[3|5|7|8|9]\d{8}$/;
  return pattern.test(phone);
};
```

---

### Example 4: Add Helper Function to Format Currency

**REQUEST**:
```
@src/utils/format.ts

Add formatVND() function:
- Takes number, returns formatted Vietnamese currency
- Example: 1000000 → "1.000.000 ₫"
- Handle null/undefined → return "0 ₫"
```

**Direct implementation** (trivial → no agent needed):
```typescript
export const formatVND = (amount?: number | null): string => {
  if (amount == null) return '0 ₫';
  return amount.toLocaleString('vi-VN') + ' ₫';
};
```

---

## Working with SQL

### Example 5: Create User Report Query

**REQUEST**:
```
Create SQL function to get monthly user registration report:
- Input: year, month
- Output: user count by day
- Include: date, new_users, total_active_users
- Order by date ascending

Tables:
- users (id_users, created_date, is_active)
```

**What happens**:
1. `/ukit` routes to `postgres-specialist`
2. If MCP: `draft_sql()` with auto-injected conventions
3. Server validates: checks for INTEGER, DATE types → warns
4. Agent reviews SQL
5. Tests with EXPLAIN ANALYZE
6. Applies to database

**Result**:
```sql
-- Create view first (convention)
CREATE OR REPLACE VIEW v_user_registration_report AS
SELECT
  registration_date::VARCHAR,
  new_users::NUMERIC AS new_users,
  total_active::NUMERIC AS total_active_users
FROM ...;

-- Create function (convention: RETURNS SETOF view)
DROP FUNCTION IF EXISTS fn_rpt_user_registration(VARCHAR, VARCHAR);

CREATE OR REPLACE FUNCTION fn_rpt_user_registration(
  p_year VARCHAR,
  p_month VARCHAR
)
RETURNS SETOF v_user_registration_report AS $$
DECLARE
  v_year VARCHAR;
  v_month VARCHAR;
BEGIN
  -- Initialize (convention)
  v_year := COALESCE(p_year, TO_CHAR(CURRENT_DATE, 'YYYY'));
  v_month := COALESCE(p_month, TO_CHAR(CURRENT_DATE, 'MM'));

  -- Return query with ORDER BY (convention)
  RETURN QUERY
  SELECT *
  FROM v_user_registration_report vrr
  WHERE vrr.year = v_year AND vrr.month = v_month
  ORDER BY vrr.registration_date;
END;
$$ LANGUAGE plpgsql;
```

---

### Example 6: Add Index for Slow Query

**REQUEST**:
```
@database/schema.sql

Orders table query is slow:
SELECT * FROM orders WHERE user_id = 123 AND status = 'pending' ORDER BY created_date DESC

Add appropriate index.
```

**What happens**:
1. Simple task → direct handling
2. Creates compound index following conventions

**Result**:
```sql
CREATE INDEX idx_orders_user_id_status_date
ON orders(user_id, status, created_date DESC);
```

---

## Creating Master/CRUD Pages

### Example 7: Create Product Master Page (Full Stack)

**REQUEST**:
```
Create product master management:

**Backend API**:
- GET /api/products - list with pagination
- GET /api/products/:id - get by ID
- POST /api/products - create
- PUT /api/products/:id - update
- DELETE /api/products/:id - delete

**Database**:
- Table: products (id_products, name, sku, price, stock_quantity, is_active, created_date)
- View + function for listing

**Frontend** (Vue.js):
- List page with AG Grid
- Add/Edit form with validation
- Delete confirmation

Follow existing patterns in project.
```

**Step-by-step**:

**You**:
```
/ukit Create product master management following the spec above.

Read existing patterns first:
@.claude/skills/postgres/reference/fn_get_examples.sql
@.claude/skills/frontend-vue/reference/masterdata-example/
```

**Claude** (with MCP):
1. **Planning**: `plan()` → creates 5 tasks
2. **Task 1 - Database**:
   - `draft_sql()` for table creation
   - `draft_sql()` for view + function
   - Validates output
   - Applies migration
3. **Task 2 - Backend API**:
   - `batch_code()` for 5 endpoints at once (1 API call!)
   - Adds validation middleware
   - Tests endpoints
4. **Task 3 - Frontend List**:
   - `gpt_code()` for list component (follows existing pattern)
   - Uses ControlDropdownlist, GridAG components
   - Implements pagination
5. **Task 4 - Frontend Form**:
   - `gpt_code()` for form component
   - Uses ControlInput, ControlDropdownlist
   - Validation rules
6. **Task 5 - Integration**:
   - Adds routes
   - Updates menu
   - Runs tests
7. **Review**: `review_code()` on critical parts

**Result Structure**:
```
database/
├── migrations/
│   └── 002_create_products.sql
└── functions/
    └── fn_get_products.sql

backend/
├── routes/
│   └── products.ts
├── controllers/
│   └── productController.ts
└── validators/
    └── productValidator.ts

frontend/
└── pages/
    └── products/
        ├── index.vue          # List page
        └── [id].vue           # Add/Edit page

tests/
├── backend/
│   └── products.test.ts
└── frontend/
    └── products.spec.ts
```

---

### Example 8: Add Quick Search to Existing Master Page

**REQUEST**:
```
@frontend/pages/users/index.vue

Add quick search box above the grid:
- Search by username or email
- Debounce 300ms
- Clear button
```

**What happens**:
1. Simple enhancement → direct handling
2. Reads existing file
3. Adds search component following project patterns

**Result**:
```vue
<template>
  <div>
    <!-- New search box -->
    <ControlInput
      v-model="searchQuery"
      placeholder="Search by username or email..."
      @input="debouncedSearch"
    >
      <template #suffix>
        <button @click="clearSearch">Clear</button>
      </template>
    </ControlInput>

    <!-- Existing grid -->
    <GridAG :data="filteredUsers" ... />
  </div>
</template>

<script>
import { debounce } from 'lodash';

export default {
  data() {
    return {
      searchQuery: '',
      users: [],
    };
  },
  computed: {
    filteredUsers() {
      if (!this.searchQuery) return this.users;
      const query = this.searchQuery.toLowerCase();
      return this.users.filter(u =>
        u.username.toLowerCase().includes(query) ||
        u.email.toLowerCase().includes(query)
      );
    },
  },
  created() {
    this.debouncedSearch = debounce(this.search, 300);
  },
  methods: {
    clearSearch() {
      this.searchQuery = '';
    },
  },
};
</script>
```

---

## Code Review and Debugging

### Example 9: Review Code Before Merge

**REQUEST**:
```
/ukit:review

Review the authentication module for security issues:
@src/auth/middleware.ts
@src/auth/jwt.ts
@src/auth/password.ts
```

**What happens**:
1. Routes to `quality-reviewer`
2. If MCP: `review_code()` first-pass on each file
3. Claude deep-review on CRITICAL findings only
4. Provides verdict with specific fixes

**Output**:
```
### CRITICAL
- jwt.ts:45: JWT secret is hardcoded
  Fix: Move to environment variable: process.env.JWT_SECRET

- password.ts:12: Using bcrypt rounds = 5 (too weak)
  Fix: Increase to 10+ rounds for production security

### WARNING
- middleware.ts:28: No rate limiting on auth endpoints
  Suggestion: Add express-rate-limit on /login, /register

### PASS
- password.ts: Hash comparison logic is correct
- jwt.ts: Token expiry handling is appropriate
```

---

### Example 10: Debug Slow Performance

**REQUEST**:
```
/ukit:fix

The user dashboard is loading very slowly (5-10 seconds).

Steps to reproduce:
1. Login as user
2. Go to /dashboard
3. Page takes 5-10 seconds to load

@frontend/pages/dashboard.vue
@backend/routes/dashboard.ts
```

**What happens**:
1. Routes to `bug-debugger`
2. Reproduces issue (if possible)
3. Traces execution
4. If MCP: `gpt_reason(mode="debug")` for analysis
5. Identifies: N+1 query problem
6. Fixes with batch loading
7. Verifies performance improved

**Analysis** (from MCP):
```
## Analysis
Dashboard makes 1 API call to get user data, then 50+ individual
API calls to get each item's details (N+1 problem).

## Root Cause
Line 45: Fetching item details in loop
```js
for (const item of items) {
  const details = await api.get(`/items/${item.id}`);
  // ...
}
```

## Recommendation
1. Create batch endpoint: GET /items/batch?ids=1,2,3...
2. Single query with JOIN in database
3. Cache result for 5 minutes

## Fix
[Provides optimized code]
```

---

## Documentation

### Example 11: Generate API Documentation

**REQUEST**:
```
Create API documentation for the user module:

Endpoints:
- POST /api/users/register (email, password, username)
- POST /api/users/login (email, password)
- GET /api/users/:id (requires auth)
- PUT /api/users/:id (requires auth, requires ownership)
- DELETE /api/users/:id (requires admin)

Include request/response examples, error codes.
```

**What happens**:
1. Routes to `documenter`
2. If MCP: `write_doc(doc_type="api_doc")`
3. Reviews output
4. Saves to docs/API.md

**Output**:
```markdown
# User API Documentation

## POST /api/users/register
Register a new user account.

**Request**:
```json
{
  "email": "user@example.com",
  "password": "SecurePass123!",
  "username": "johndoe"
}
```

**Response** (201 Created):
```json
{
  "success": true,
  "user": {
    "id": "123",
    "email": "user@example.com",
    "username": "johndoe"
  },
  "token": "eyJhbGc..."
}
```

**Errors**:
- 400: Invalid email format
- 422: Email already exists
- 422: Password too weak (min 8 chars, 1 uppercase, 1 number)

...
```

---

## Best Practices

### How to Ask for Best Results

**1. Be Specific**
```
❌ "Add validation"
✅ "Add email validation function that checks format and verifies domain exists via DNS lookup"
```

**2. Provide Context**
```
✅ Use @ to reference files
✅ Mention tech stack
✅ Link to similar existing code
```

**3. Include Requirements**
```
✅ Expected inputs/outputs
✅ Error handling needs
✅ Performance requirements
✅ Edge cases to handle
```

**4. Reference Existing Patterns**
```
@.claude/skills/frontend-vue/reference/form-example.vue
Follow the pattern from this example for the new form.
```

### Working with MCP Effectively

**DO**:
- ✅ Let Claude decide when to use MCP (based on SKILL.md rules)
- ✅ Review MCP output before applying
- ✅ Test generated code > 50 lines
- ✅ Check SQL validation warnings

**DON'T**:
- ❌ Manually call MCP tools (let Claude orchestrate)
- ❌ Send full files to MCP (send interfaces only)
- ❌ Expect MCP for multi-file changes
- ❌ Send images to plan() or write_doc()

### Optimal Task Size

**Trivial** (Direct):
```
"Fix typo in README line 45"
"Change button color to blue"
"Add console.log to debug function"
```

**Simple** (Direct or Agent):
```
"Add phone validation function"
"Create GET /users/:id endpoint"
"Add index on users.email column"
```

**Standard** (Agent + Plan):
```
"Create user authentication system"
"Add product search with filters"
"Implement email notifications"
```

**Complex** (Plan → Execute in Batches):
```
"Build e-commerce checkout flow"
"Migrate from MySQL to PostgreSQL"
"Implement real-time collaboration features"
```

### File Organization

**Single Responsibility**:
```
✅ src/services/email/sendgrid.ts      # SendGrid integration only
✅ src/services/email/templates.ts     # Template management only
✅ src/services/email/logger.ts        # Email logging only

❌ src/services/email.ts               # Everything mixed
```

**Follow Existing Structure**:
```
Before creating new directories, check:
- How are similar features organized?
- Where do existing services live?
- What's the naming convention?
```

---

## Common Scenarios Quick Reference

| Task | Complexity | Command | MCP Tools Used |
|------|------------|---------|----------------|
| Fix typo | Trivial | Direct edit | None |
| Add utility function | Simple | `/ukit` | None or `batch_code()` |
| Create CRUD endpoint | Simple | `/ukit` | `batch_code()` |
| Complex SQL query | Simple | `/ukit` | `draft_sql()` |
| New feature (1-2 files) | Standard | `/ukit` | `gpt_code()`, `draft_sql()` |
| New master page (full-stack) | Standard | `/ukit` | `plan()`, `batch_code()`, `gpt_code()` |
| Debug performance issue | Standard | `/ukit:fix` | `gpt_reason()` |
| Review code before merge | Standard | `/ukit:review` | `review_code()` |
| Multi-module feature | Complex | `/ukit` | `plan()`, `validate_plan()`, multiple tools |

---

## Troubleshooting

**Claude not using MCP**:
- Task might be too small (< threshold)
- Task requires multi-file changes
- Task needs Bash/testing
- This is normal - Claude decides when MCP helps

**MCP validation warnings**:
- Review carefully before applying
- Common: SQL type mismatches
- Usually safe to fix and retry

**Code style mismatch**:
- Provide example_code parameter
- Use Phase 3 (new files only) initially
- Report persistent issues for prompt tuning

**Slow response**:
- Normal for complex tasks with planning
- MCP actually speeds up overall (fewer retries)
- Check `mcp_health()` if consistently slow

---

## Next Steps

1. **Start Small**: Try trivial/simple tasks first
2. **Learn Patterns**: Read skills in `.claude/skills/`
3. **Iterate**: Refine requests based on results
4. **Document**: Add your own examples to team docs
5. **Optimize**: Monitor what works, tune prompts if needed

For more details, see:
- `.claude/skills/mcp-delegation/SKILL.md` - MCP tool reference
- `docs/PROJECT.md` - Project context
- `docs/MEMORY.md` - Current state and decisions
