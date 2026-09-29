# W2 Durability Contract — DF-04/05 recorder + segments

> C72 G2-FR05/FR06. This is an evidence-linked contract, not a guarantee
> statement: every durability claim names the `faults.test.js` case that
> proves it, every capability cell is cited verbatim from
> `w0-df-capabilities.yaml`, and every `unknown` stays `unknown`.
> Machine-enforced by `tests/consistency/w2Durability.test.js`.

Evidence source: `tests/core/observability/faults.test.js` — real fault
injection (SIGKILL'd `node` children, chmod-0 roots, real slow writers)
in `os.tmpdir()`, never `.ukit/storage`. Capability cells cited via
`cell: <capability>.<engine> = <state>`; fault evidence cited via
`fault: <exact it() title>`.

## 1. Lost-tail bound

Writes are buffered, not fsynced per event. There is **no per-event
fsync** on the record path, so a crash between the last durable flush and
the next append can lose the unflushed tail. The lost tail is **bounded**
by the flush interval / queue-drain point — never zero, never unbounded.
Recovery reads the complete prefix, counts the torn tail as
`partial_tail_bytes`, drops it, and marks the file clean — torn bytes are
never parsed and never falsified into a record.

fault: case 1: SIGKILL mid-write — complete prefix readable, torn tail marked, recovery drops it

What this contract does NOT claim: crash-immunity, guaranteed delivery of
the final buffered records, or any bound tighter than "at most the
records emitted since the last completed flush".

## 2. Cap / eviction / retention semantics

Retention enforces age + size + a hard-total cap with importance
ordering; `readSegments` serves only retained facts and reports expired
coverage. When the emit rate outruns the writer, the bounded queue is the
only backpressure mechanism: oldest records drop with a counted
`dropped_oldest`, queue depth never exceeds its bound, and `flush`
returns `partial` inside its deadline — never an unbounded wait, never
unbounded memory.

fault: case 4: writer slower than emit rate — drops bounded at queue bound, flush partial in deadline

An unwritable root produces a typed degraded result (`ok:false` + reason)
inside the deadline — no hang, no silent retry loop; `health()` counters
(`write_failures`, `queue_depth`) make the degradation observable.

fault: case 3: unwritable root (chmod 0) — typed degradation, no hang, no unbounded queue

## 3. Quarantine semantics

Sealed-segment integrity is checksum-verified. A sealed segment that
fails verification — or a segment left by a crash between rotate and
seal-complete (no meta sidecar, no state bump) — is **quarantined**: the
bytes are preserved under `quarantine/` for audit, never deleted, never
repaired, and never served as facts. `coverage.quarantined_segments` and
the `checksum_mismatch_quarantined` degraded reason expose it. The write
path keeps working; new appends land in a fresh active segment.

fault: case 2: sealed segment corrupted + SIGKILL — quarantined, never repaired, facts still readable
fault: case 5: crash between rotate and seal-complete — no false sealed claim, prefix preserved

## 4. Gap visibility contract

`health()` exposes emitted/persisted/dropped/degraded counters; after a
fault, gaps are observable — drop counters, `partial_tail_bytes`,
quarantine list, `degraded` reasons — never silently elided and never
claimed as zero without fault evidence. Consumers MUST read `coverage`
before trusting a record stream: `ok:false` + reasons is the honest
answer, not an exception and not a silent short read.

## 5. Capability cells (verbatim from `w0-df-capabilities.yaml`)

These cells scope where this contract's guarantees are evidenced. Only
`omp` carries `tested` cells (live-probed on this host); claude-code is
capped at `observed`; codex has no hook surface.

cell: filesystem-guarantees.omp = tested
cell: filesystem-guarantees.claude-code = observed
cell: filesystem-guarantees.codex = observed
cell: hook-surface.omp = observed
cell: hook-surface.claude-code = observed
cell: hook-surface.codex = unsupported
cell: tool-span-events.codex = unsupported
cell: completion-event.codex = unsupported

The `tested` filesystem cell applies to local APFS on this host only
(probe `probe-omp-fs`); it does not extend to network filesystems.

## 6. Explicit unknowns (carried, not resolved)

- network-FS (SMB/NFS) durability: `unknown` — only macOS local FS is
  exercised by fault tests; this contract makes no claim about remote
  filesystems and the yaml cell must not be upgraded by this cycle.
- installed-hook deadline margin (`hook-telemetry.sh` shell overhead):
  `unknown` — the observer seam is exercised in-process only; real
  shell-hook deadline evidence is deferred to a future enablement cycle.
- model-token-usage-events: `unknown` on all engines (cell cited in
  yaml, unchanged) — provider usage capture is out of scope for this
  durability contract.
- prompt-cache-signal: `unknown` on all engines — same; no host
  prompt-cache telemetry surface is evidenced.

## 7. Rollback

`observability.stage: 'off'` (the default) disables the recorder; zero
source callers are migrated in W2, so off ⇒ byte-identical behavior.
