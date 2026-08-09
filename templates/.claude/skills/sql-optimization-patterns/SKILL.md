---
name: sql-optimization-patterns
description: Master SQL query optimization, indexing strategies, and EXPLAIN analysis to dramatically improve database performance and eliminate slow queries. Use when debugging slow queries, designing database schemas, or optimizing application performance.
---

# SQL Optimization Patterns

Transform slow database queries into lightning-fast operations through systematic optimization, proper indexing, and query plan analysis.

## When to Use This Skill

- Debugging slow-running queries
- Designing performant database schemas
- Optimizing application response times
- Reducing database load and costs
- Improving scalability for growing datasets
- Analyzing EXPLAIN query plans
- Implementing efficient indexes
- Resolving N+1 query problems

## Core Concepts

Full syntax examples for all three live in [`references/core-concepts.md`](references/core-concepts.md):

1. **Query Execution Plans (EXPLAIN)** — read Seq Scan/Index Scan/Index Only Scan, join method, cost, and actual-time metrics before optimizing anything.
2. **Index Strategies** — pick the right index type (B-Tree, Hash, GIN, GiST, BRIN) and form (composite, partial, expression, covering) for the query shape.
3. **Basic Query Rewrites** — avoid `SELECT *`, avoid functions on indexed columns in `WHERE` (or add a functional index), filter before JOINing.

## Optimization Patterns

Five recurring patterns, each with full before/after SQL in [`references/query-patterns.md`](references/query-patterns.md):

1. **Eliminate N+1 Queries** — replace a per-row query loop with a single JOIN or batch `IN (...)` load.
2. **Optimize Pagination** — replace `OFFSET` on large tables with cursor-based pagination (`WHERE created_at < :cursor ... LIMIT n`), backed by a matching index.
3. **Aggregate Efficiently** — filter before `COUNT`/`GROUP BY`, use estimates (`pg_class.reltuples`) for approximate counts, and back frequent aggregations with a covering index.
4. **Subquery Optimization** — replace correlated subqueries with JOIN + aggregation or window functions; use CTEs for clarity.
5. **Batch Operations** — batch `INSERT`/`UPDATE` (or `COPY`/temp-table joins for large batches) instead of looping single-row statements.

## Advanced Techniques

Materialized views, table partitioning, and query hints (MySQL `USE INDEX`, PostgreSQL parallel workers/join hints) are covered with full examples in [`references/advanced-techniques.md`](references/advanced-techniques.md#materialized-views).

## Best Practices

1. **Index Selectively**: Too many indexes slow down writes
2. **Monitor Query Performance**: Use slow query logs
3. **Keep Statistics Updated**: Run ANALYZE regularly
4. **Use Appropriate Data Types**: Smaller types = better performance
5. **Normalize Thoughtfully**: Balance normalization vs performance
6. **Cache Frequently Accessed Data**: Use application-level caching
7. **Connection Pooling**: Reuse database connections
8. **Regular Maintenance**: VACUUM, ANALYZE, rebuild indexes — commands in [`references/advanced-techniques.md`](references/advanced-techniques.md#maintenance)

## Common Pitfalls

- **Over-Indexing**: Each index slows down INSERT/UPDATE/DELETE
- **Unused Indexes**: Waste space and slow writes
- **Missing Indexes**: Slow queries, full table scans
- **Implicit Type Conversion**: Prevents index usage
- **OR Conditions**: Can't use indexes efficiently
- **LIKE with Leading Wildcard**: `LIKE '%abc'` can't use index
- **Function in WHERE**: Prevents index usage unless functional index exists

## Monitoring Queries

Ready-to-run PostgreSQL queries for slow queries, missing indexes, and unused indexes: [`references/advanced-techniques.md`](references/advanced-techniques.md#monitoring-queries).
