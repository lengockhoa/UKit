---
name: postgres
description: PostgreSQL conventions and patterns for UKit SQL work. Use when writing or reviewing PostgreSQL queries, views, functions, procedures, migrations, or indexes.
enabledByDefault: false
---

# PostgreSQL Skill Pack

Enabled: false

AI suggests SQL only. User runs via psql. Read reference files for full examples:
- `reference/fn_rpt_examples.sql` - Report function patterns
- `reference/fn_get_examples.sql` - Get functions with permissions
- `reference/utility_functions.sql` - Utility functions & table templates

## Data Types (ONLY 3)

| Type | Use for |
|------|---------|
| `VARCHAR` | Text, dates, timestamps, JSON, UUIDs |
| `NUMERIC` | Numbers (`NUMERIC(16,2)` for money) |
| `BOOLEAN` | True/false |

**NEVER use:** DATE, TIMESTAMP, INTEGER, BIGINT, JSON, JSONB, UUID, TEXT

## Naming

| Object | Pattern | Example |
|--------|---------|---------|
| Table | `snake_case` | `users` |
| PK | `id_<table>` | `id_users` |
| View | `v_<name>` | `v_billing` |
| Function | `fn_<name>` | `fn_get_users` |
| Report fn | `fn_rpt_<name>` | `fn_rpt_billing` |
| Index | `idx_{table}_{cols}` | `idx_orders_user_id` |

## Mandatory Workflow

1. **Query structure first** (`\d schema.table` or `information_schema`)
2. **Check if view exists** (`\dv schema.*`)
3. View exists → `CREATE FUNCTION RETURNS SETOF view_name`
4. View missing → Create view first, then function

**NEVER:** Use `RETURNS TABLE`, create views inside functions, skip `DROP FUNCTION IF EXISTS`

## Function Pattern (Preferred)

```sql
DROP FUNCTION IF EXISTS schema.fn_rpt_name;
CREATE OR REPLACE FUNCTION schema.fn_rpt_name()
    RETURNS SETOF schema.v_report_name
AS $$
BEGIN
    RETURN QUERY SELECT * FROM schema.v_report_name ORDER BY created_on DESC;
END;
$$ LANGUAGE plpgsql;

SELECT * FROM schema.fn_rpt_name();
```

## Key Rules

- `DROP` before `CREATE`. Explicit casts (`::VARCHAR`, `::NUMERIC(16,2)`)
- Declare + initialize variables. NULL checks for flags.
- `ORDER BY` in RETURN QUERY. Alias all tables. Test query after function.
- `CASE WHEN`: `(CASE WHEN cond THEN TRUE ELSE FALSE END) AS col`
- JSONB: `jsonb_array_elements_text(col::jsonb)`, `(t.detail::jsonb -> 0 ->>'key')::VARCHAR`
- Indexes for WHERE/JOIN/ORDER columns. `EXPLAIN ANALYZE` on large tables.
- Parameterized queries only. No `SELECT *` in app code.
