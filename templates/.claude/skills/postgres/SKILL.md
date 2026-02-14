# PostgreSQL Skill Pack

Enabled: {{stack.postgres}}

Use for schema design, migrations, query optimization, index strategy, SQL functions, views, and correctness/performance validation. **AI suggests SQL only. User runs manually via psql.**

## Reference Files

For complete examples, see:
- [fn_rpt_examples.sql](reference/fn_rpt_examples.sql) - Report function patterns
- [fn_get_examples.sql](reference/fn_get_examples.sql) - Get functions with permissions
- [utility_functions.sql](reference/utility_functions.sql) - Utility functions & templates

## When to Activate

- Creating or altering tables, columns, indexes, or constraints
- Writing or reviewing SQL queries, views, or functions
- Diagnosing slow queries or missing indexes
- Designing data models or migration strategies
- Reviewing SQL for correctness, safety, or performance

## Data Types (ONLY 3 TYPES)

| Type | Use for |
|------|---------|
| `VARCHAR` | Text, dates, timestamps, JSON, UUIDs |
| `NUMERIC` | All numbers (use `NUMERIC(16,2)` only when decimals required, e.g., money) |
| `BOOLEAN` | True/false only |

**NEVER use:** DATE, TIMESTAMP, INTEGER, BIGINT, JSON, JSONB, UUID, TEXT

## Naming Conventions

| Object | Pattern | Example |
|--------|---------|---------|
| Table | `snake_case` | `users`, `order_items` |
| Primary Key | `id_<table_name>` | `id_users`, `id_collect_point` |
| View | `v_<name>` | `v_billing`, `v_agreement` |
| Function | `fn_<name>` | `fn_get_users`, `fn_rpt_billing` |
| Report Function | `fn_rpt_<name>` | `fn_rpt_output`, `fn_rpt_billing` |
| Get Function | `fn_get_<name>` | `fn_get_collect_point` |
| Global Function | `glb_fn_<name>` | `glb_fn_convert_query_to_json` |
| Index | `idx_{table}_{columns}` | `idx_orders_user_id_created_at` |
| Constraint | `{type}_{table}_{columns}` | `pk_orders_id`, `uq_users_email` |

## Table Structure

```sql
CREATE TABLE schema_name.table_name (
    id_table_name VARCHAR DEFAULT uuid_in(overlay(overlay(md5(random()::text || ':' || random()::text) placing '4' from 13) placing to_hex(floor(random() * (11 - 8 + 1) + 8)::int)::text from 17)::cstring) PRIMARY KEY,
    -- columns here (VARCHAR, NUMERIC, BOOLEAN only)
    created_on VARCHAR DEFAULT TO_CHAR(date_trunc('second', now() AT TIME ZONE 'Asia/Ho_Chi_Minh'), 'YYYY-MM-DD HH24:MI:SS')::character varying
);
```

See [utility_functions.sql](reference/utility_functions.sql) for full table template with audit columns.

## Discovering DB Structure (MANDATORY FIRST STEP)

Before writing any function or view, **query the database to understand table structure**:

```sql
-- Check table structure
\d schema_name.table_name

-- Or use SQL query
SELECT column_name, data_type, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'schema_name' AND table_name = 'table_name'
ORDER BY ordinal_position;

-- List all tables/views/functions in schema
\dt schema_name.*
\dv schema_name.*
\df schema_name.*
```

## Function Return Types (IMPORTANT)

**Only 3 return types allowed:**

| Return Type | When to Use |
|-------------|-------------|
| `RETURNS SETOF view_name` | **Most common** - view must exist first |
| `RETURNS SETOF table_name` | Return from existing table |
| `RETURNS JSONB` | Dynamic/unclear structure |

## Workflow (MANDATORY)

```
Step 0: QUERY table/view structure first (use \d or information_schema)
           |
Step 1: CHECK if view already exists (\dv schema_name.*)
           |
Step 2: If view exists -> CREATE FUNCTION with RETURNS SETOF view_name
         If view missing -> CREATE VIEW first, then CREATE FUNCTION
```

**If view already exists, skip view creation and create the function based on that view.**

**NEVER:**
- Create view inside function
- Use `RETURNS TABLE` - always create view instead

```sql
-- GOOD: View exists separately, function references it
CREATE VIEW schema_name.v_report AS SELECT ...;  -- Step 1 (only if view missing)
CREATE FUNCTION fn_get() RETURNS SETOF schema_name.v_report ...;  -- Step 2

-- BAD: RETURNS TABLE
CREATE FUNCTION fn_get() RETURNS TABLE (col1 VARCHAR) ...;
```

## Function Patterns

### Pattern 1: RETURNS SETOF VIEW (Preferred)

```sql
DROP FUNCTION IF EXISTS schema_name.fn_rpt_name;
CREATE OR REPLACE FUNCTION schema_name.fn_rpt_name()
    RETURNS SETOF schema_name.v_report_name
AS
$$
BEGIN
    RETURN QUERY
        SELECT * FROM schema_name.v_report_name
        ORDER BY created_on DESC;
END;
$$ LANGUAGE plpgsql;

SELECT * FROM schema_name.fn_rpt_name();
```

See [fn_rpt_examples.sql](reference/fn_rpt_examples.sql) for full report function examples.

### Pattern 2: RETURNS SETOF with Parameters and Permissions

```sql
DROP FUNCTION IF EXISTS schema_name.fn_get_name;
CREATE OR REPLACE FUNCTION schema_name.fn_get_name(_username VARCHAR)
    RETURNS SETOF schema_name.v_view_name
AS
$$
DECLARE
    v_role VARCHAR;
    v_is_admin BOOLEAN := FALSE;
    t_can_edit BOOLEAN := FALSE;
BEGIN
    -- Get user role
    SELECT usergroup INTO v_role FROM schema_name.user WHERE username = _username;

    -- Check permissions
    IF v_role LIKE '%Admin%' THEN
        v_is_admin = TRUE;
    END IF;

    -- Get permission from table
    SELECT can_edit INTO t_can_edit
    FROM schema_name.permission
    WHERE usergroup IN (SELECT jsonb_array_elements_text(v_role::jsonb))
      AND menu = 'Menu Name'
      AND can_edit IS TRUE;

    IF t_can_edit IS NULL THEN
        t_can_edit = FALSE;
    END IF;

    RETURN QUERY
    SELECT c.id_table,
           c.column1,
           c.column2,
           (CASE WHEN v_is_admin AND c.status = 'DRAFT' THEN TRUE ELSE FALSE END) AS can_edit,
           t_can_edit AS can_edit_after_approved,
           c.created_on
    FROM schema_name.v_view_name c
    ORDER BY c.created_on DESC;
END;
$$ LANGUAGE plpgsql;
```

See [fn_get_examples.sql](reference/fn_get_examples.sql) for full get function examples with multi-role permissions.

### Pattern 3: UNION ALL (Complex Reports)

See [fn_rpt_examples.sql](reference/fn_rpt_examples.sql) `fn_rpt_output` for a real-world UNION ALL example with 4 cases.

### Pattern 4: RETURNS JSONB (Dynamic Structure)

```sql
DROP FUNCTION IF EXISTS schema_name.fn_get_dynamic_data;
CREATE OR REPLACE FUNCTION schema_name.fn_get_dynamic_data(_param VARCHAR)
    RETURNS JSONB
AS
$$
DECLARE
    result JSONB := '[]';
BEGIN
    SELECT jsonb_agg(row_to_json(t))
    INTO result
    FROM (
        SELECT * FROM schema_name.v_table
        WHERE column = _param
    ) t;

    RETURN COALESCE(result, '[]'::JSONB);
END;
$$ LANGUAGE plpgsql;
```

**Alternative:** `SELECT public.glb_fn_convert_query_to_json('SELECT ...');`
See [utility_functions.sql](reference/utility_functions.sql) for the utility function source.

## Key Rules

### Always Do

1. **DROP before CREATE** - Always drop function before recreating
2. **Explicit casting** - Use `::VARCHAR`, `::NUMERIC(16,2)`, `::BOOLEAN`
3. **DECLARE variables** - Initialize with `:= FALSE` or `:= ''`
4. **NULL checks** - `IF variable IS NULL THEN variable = FALSE; END IF;`
5. **ORDER BY** - Always at the end of RETURN QUERY
6. **Alias all tables** - Use short aliases (`a`, `b`, `t`, `c`)
7. **Test query** - Always include `SELECT * FROM fn_name()` after function definition

### CASE WHEN Pattern

```sql
-- Boolean result
(CASE WHEN condition THEN TRUE ELSE FALSE END) AS column_name

-- String result
(CASE WHEN is_adhoc = TRUE THEN 'Adhoc' ELSE 'On Plan' END)::VARCHAR AS request_type

-- Multiple conditions
(CASE
    WHEN v_is_admin1 AND c.status = 'DRAFT' THEN TRUE
    WHEN v_is_admin2 AND c.status = 'DRAFT1' THEN TRUE
    ELSE FALSE
END) AS can_save
```

### JSONB Array Extraction

```sql
-- Extract array elements from JSONB string
SELECT jsonb_array_elements_text(usergroup::jsonb)

-- Use in WHERE clause
WHERE usergroup IN (SELECT jsonb_array_elements_text(v_role::jsonb))

-- Access JSONB object
(t.detail::jsonb -> 0 ->>'doc_date')::VARCHAR
```

### Empty String Placeholders (UNION ALL)

```sql
SELECT ''::VARCHAR AS column1,
       ''::VARCHAR AS column2,
       data.real_column::VARCHAR
FROM schema_name.table data
```

## Common Patterns

```sql
-- Date comparison (VARCHAR format)
WHERE created_on >= '2024-01-01' AND created_on <= '2024-12-31'

-- LIKE pattern for roles
WHERE usergroup LIKE '%"Admin"%'
WHERE usergroup LIKE '%Collect Point Admin 1%'

-- Pagination
LIMIT 20 OFFSET 0

-- Soft delete
WHERE deleted_at IS NULL

-- Join without FK
FROM schema_name.v_billing b
LEFT JOIN schema_name.v_agreement a ON a.agreement_number = b.agreement_number
```

## Index Templates

```sql
-- Single column index
CREATE INDEX idx_table_column ON schema_name.table_name (column_name);

-- Composite index
CREATE INDEX idx_table_col1_col2 ON schema_name.table_name (column1, column2 DESC);

-- Partial index (soft delete)
CREATE INDEX idx_table_active ON schema_name.table_name (status) WHERE deleted_at IS NULL;
```

## Query Standards

### Writing Queries
- Always qualify column names with table aliases in multi-table queries
- Use explicit `JOIN` syntax, never comma-separated `FROM` tables
- Prefer `EXISTS` over `IN` for subquery checks on large sets
- Use `COALESCE` for nullable fallback, not application-layer null checks
- Avoid `SELECT *` in application code — list columns explicitly in views/functions
- Use parameterized queries — never concatenate user input into SQL strings

### Performance
- Add indexes to support `WHERE`, `JOIN`, and `ORDER BY` columns
- Use composite indexes matching query access patterns (leftmost prefix rule)
- Use `EXPLAIN ANALYZE` to validate query plans before approving
- Watch for sequential scans on tables > 10k rows — usually means missing index
- Avoid functions on indexed columns in `WHERE` clauses (prevents index use)

### Anti-Patterns to Reject
- `SELECT *` in application code (OK in function RETURN QUERY from views)
- Implicit type casts in `WHERE` clauses
- N+1 query patterns (loop of single-row fetches)
- Unbounded queries without `LIMIT`
- `ORDER BY` on unindexed columns in large tables
- Using `RETURNS TABLE` when a view should be created instead
- Creating views inside functions
- Missing `DROP FUNCTION IF EXISTS` before `CREATE OR REPLACE`

## Migration Safety

### Rules
- Migrations must be backwards-compatible with the previous app version
- Never drop columns or tables in the same deploy as the code change
- Add columns as `NULL` or with `DEFAULT` — never add `NOT NULL` without default to existing tables
- Always provide a rollback strategy (reverse migration or documented manual steps)

### Sequence
1. Add new column/table (nullable or with default)
2. Deploy code that writes to both old and new
3. Backfill existing data
4. Deploy code that reads from new
5. Drop old column/table in a later release

## Validation Checklist

Before approving any SQL change, verify:
- [ ] DB structure queried first (`\d` or `information_schema`)
- [ ] View exists or created before function
- [ ] Function uses `RETURNS SETOF view_name` (not `RETURNS TABLE`)
- [ ] `DROP FUNCTION IF EXISTS` before `CREATE OR REPLACE`
- [ ] All casts are explicit (`::VARCHAR`, `::NUMERIC(16,2)`)
- [ ] Only VARCHAR, NUMERIC, BOOLEAN types used
- [ ] Variables declared and initialized in DECLARE block
- [ ] NULL checks present for permission/flag variables
- [ ] `ORDER BY` included in RETURN QUERY
- [ ] Test query included after function definition
- [ ] Indexes exist for `WHERE`/`JOIN`/`ORDER BY` columns
- [ ] `EXPLAIN ANALYZE` shows expected plan on large tables
- [ ] Migration is backwards-compatible
- [ ] Transactions used for multi-statement operations
