# SQLite viability spike report

- sha: `e8fd5d610b7a87564944bfa07f50b2d83c5fe4c1` · package: `3.0.8`
- node: `v22.22.1` · os: `darwin` · arch: `arm64`
- date: 2026-09-25T02:16:23.365Z · wal-dir: `/var/folders/ts/19rcd7fx4fs3cfl66t1vbpq00000gn/T/ukit-sqlite-spike-LTPBa9`

| cell | verdict | detail |
|------|---------|--------|
| node-sqlite-availability | tested | node v22.22.1: DatabaseSync present; unflagged on this Node; experimental-warning emitted on stderr (still experimental) |
| open-create | tested | open+create+insert ok; rows=1; fileBytes=8192 |
| wal-mode | tested | journal_mode=wal verified; walFileObserved=true |
| busy-timeout | tested | busy_timeout=5000 waited 1571ms for second writer; rows=1 |
| concurrent-writers | tested | 2 processes x 25 inserts; persisted=50/50; lost=0 |
| backup | unsupported | DatabaseSync.backup() not present on this Node |
| migration-roundtrip | tested | create→alter→read roundtrip ok; added column readable |
| footprint | tested | 500 rows: sqlite=61440B json=47311B ratio=1.30 |
| license | tested | SQLite is public domain; node:sqlite ships with Node — no new runtime dependency, no license obligation |

Summary: 8 tested · 1 unsupported · 0 failed (9 cells)
