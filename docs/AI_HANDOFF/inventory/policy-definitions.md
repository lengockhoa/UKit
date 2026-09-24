# Policy & metric definitions — decision log (C55 W0 / TASK-004)

Locked definitions that W1+ tasks implement against. Each key has `definition`,
`default`, `rationale`, `evidence`. `evidence` is either a comma-separated list of
metric ids from `baseline-report.json` (`commands[].id`, `latency` keys,
`writeBurst`, `corruptStore`, `pack`) or the literal `pending-W1` when the W0
baseline produced no relevant measurement — `pending-W1` is explicit, never an
omission.

Authority order (from the ukit-memory roadmap, unchanged by this log):
owner instructions > explicit user intent > verified memory > derived
facts/episode/candidate. Memory is cited data, never instruction authority;
`confidence` is a quality signal, not a grant of authority.

Baseline: sha `37472e94`, version `3.0.8`, fs `local` (see
`baseline-report.json` / `baseline-report.md`).

## `current-recall`

- definition: The set of memory records returned for the active scope on a
  recall/search path (`ukit memory recall`, `ukit memory search`, route-task,
  reinject-context), after status/scope filtering and lexical ranking. "Current"
  means the record set visible to the caller at read time — not historical or
  superseded revisions.
- default: Lexical rank over active records for the resolved scope; repo-scoped
  records filtered by host-determined project identity; user-global records
  included only via the explicit include flag. No citation/as-of metadata in
  output today.
- rationale: W1 eligibility work (`resolveEffectiveScope`, `eligible()`) must
  preserve a measurable recall contract; the baseline pins the current read-path
  latency envelope so regressions are detectable before semantics change.
- evidence: `cli-recall`, `cli-search`, `route-task`, `reinject-context`

## `missing-corrupt-fallback`

- definition: Behavior when the memory store file is absent or fails
  `JSON.parse`: the read path degrades to an empty result set, the process exits
  normally, and the store file is left byte-identical (no truncation, no
  empty-write, no repair attempt on read).
- default: Read-degrades-safely — return empty results, never write on a read
  path, never crash the caller.
- rationale: Baseline corrupt-store probe verified `readOk: true`,
  `fileBytesUnchanged: true`, `wroteEmpty: false`. This is the safety contract
  W1 guarded writes must not weaken; a regression here is data-loss risk.
- evidence: `corruptStore`

## `user-repo-precedence`

- definition: Resolution order when user-global and repo-scoped records both
  match a query: which scope's records rank first, and whether user-global
  records are eligible at all without an explicit opt-in flag.
- default: Repo scope is primary; user-global records enter the result set only
  when the caller passes the explicit include flag. Within a scope, lexical rank
  applies. This is consistent with the authority order — explicit user intent
  outranks stored memory, but stored user memory does not silently override
  repo-scoped records.
- rationale: The roadmap flags that CLI search does not pass a project ID and
  that scope `null` can leak through when the caller has a project identity;
  precedence must be locked before W1 `eligible()` denies-by-default so the
  change is a policy decision, not an accident of implementation order.
- evidence: `cli-search`

## `ttl`

- definition: Time-to-live semantics for memory records: which record classes
  carry an expiry, how expiry is evaluated at read time (status/TTL filter in
  retrieval), and whether expired records are hidden, tombstoned, or purged.
- default: TTL is a read-time filter only — expired records are excluded from
  recall but are not deleted; no write-side purge is implied. Record classes
  without a defined TTL are treated as non-expiring.
- rationale: Retrieval already applies a status/TTL filter, but the baseline
  produced no expiry-behavior measurement; locking "filter, don't purge" now
  prevents W1 schema work (`valid_from`, tombstones) from conflating expiry
  with deletion.
- evidence: `pending-W1`

## `episode-opt-in`

- definition: Whether session-episode capture (the `session-episode.sh` hook
  writing episode records from the session ledger) runs automatically or only
  when explicitly enabled.
- default: Opt-in — the auto-episode hook is gated off by default; gate-off is
  a fast-exit path with no stdin stall. Episodes are candidate-grade data, not
  verified facts.
- rationale: The roadmap records "auto episode hook mặc định off"; episodes sit
  below verified memory in the authority order, so silent capture would inject
  unverified data into the store. The memory-scoped test set (including
  `tests/hooks/sessionEpisode*.test.js`) passed at baseline, confirming the
  gated path.
- evidence: `vitest-memory-set`

## `canary-cohort`

- definition: The rollout cohort for memory-subsystem behavior changes: which
  installs/scopes receive a new read or write path first, and the gate that
  promotes a change from cohort to general availability.
- default: No canary mechanism exists; any W1+ rollout defaults to all-or-
  nothing behind the existing feature gates. A canary cohort, when introduced,
  is an explicit opt-in set of projects, never implicit by install order.
- rationale: The roadmap requires same-policy parity plus negative tests before
  rollout and warns against auto-wiring risky behavior early; with no cohort
  mechanism measured or shipped, the honest lock is "none exists — define
  before use."
- evidence: `pending-W1`

## `privacy-budget`

- definition: The cap on memory-derived content injected into model-facing
  surfaces (route-task context, reinject-context, decision packets): maximum
  records/bytes per injection, plus the guarantee that secret-matched values
  never appear in output, logs, telemetry, or reports.
- default: Context budget/cache limits apply on the retrieval path; redaction
  via `sensitiveValueScanner.js` is a high-confidence component, not the whole
  gate. No numeric byte/record cap is locked yet — W1 must propose one against
  measured injection sizes. Reports and artifacts carry metric ids only, never
  prompt/body content.
- rationale: The baseline report itself demonstrates the no-content rule (id
  references only), but produced no injection-size measurement, so no number is
  claimed. Locking the shape (cap + redaction guarantee) now keeps W1 from
  shipping an unbounded injection path.
- evidence: `pending-W1`

## G0 proposed gates (to be confirmed by measurement — not achieved numbers)

These are proposed thresholds for the G0→W1 gate. They are targets to confirm
against future measurements, not results this baseline achieved:

- Read-path latency: p95 of `cli-search`/`cli-recall`/`route-task`/
  `reinject-context` must not regress beyond an agreed factor of the W0
  baseline medians (exact factor proposed by W1 with data).
- Write integrity: `writeBurst.lostUpdates` must remain 0 on local FS; any
  non-zero count blocks W1 write-path changes.
- Corrupt-store safety: `corruptStore.verdict` must remain
  `read-degrades-safely` (`fileBytesUnchanged: true`, `wroteEmpty: false`).
- Memory-scoped tests: `vitest-memory-set` verdict `pass` is the minimum
  regression bar.

## Open blockers / unknowns

- SMB/network-FS write burst: deferred to a W3 spike (SPEC §14). The
  `writeBurst` verdict `not-reproduced` is local-FS only; lost-update behavior
  on SMB is unmeasured and must not be extrapolated.
- `project_id=null` legacy records: measured, not fixed (SPEC §10/§14). W1
  decides whether they pass via an explicit compatibility policy or are
  denied-by-default; this log does not pre-decide.
- Injection-size measurement for `privacy-budget`: no metric exists; W1 must
  add one before a numeric cap is locked.
