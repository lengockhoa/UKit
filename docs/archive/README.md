# docs/archive/

Frozen, no-longer-live documentation. Nothing here is read by the runtime,
agents, or the index-first loop — it is kept for git-searchable history.

- `releases/` — per-version release notes + signoff reports for v1.x–v2.0.x.
  Current release process lives in `docs/RELEASE_CHECKLIST.md`; release history
  lives in `CHANGELOG.md`.
- `roadmaps/` — superseded proposals/roadmaps (`UNIC-CACHING-ROADMAP` was
  distilled into `docs/PROMPT_CACHING.md`; the C17 residue queue lives in
  `docs/AI_HANDOFF/archive/PROPOSAL-C17-context-runtime.md`; the bugfix PRD is
  fully implemented).
- Historical `docs/plans/` and `docs/research/` files stay in place — they are
  date-stamped records, not clutter. Cycle artifacts live in
  `docs/AI_HANDOFF/archive/`.

Not archived (still referenced by live code): `docs/BUG_INDEX.md` —
`index-core.mjs` reads it at the root path during triage.
