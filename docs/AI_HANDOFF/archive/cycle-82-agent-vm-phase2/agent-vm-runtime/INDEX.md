# INDEX — agent-vm-runtime queued blueprint

| Task | Title | Plan item | Size | Priority | Depends on |
|---|---|---|---|---|---|
| V-01 | IR v2 opcodes: PARALLEL / RETRY / TIMEOUT | V1 | L | P1 | recorded-trace evidence (G-V1) |
| V-02 | Host adapters: Claude Code + Codex parity | V2 | L | P2 | owner decision (open §6) |
| V-03 | Stage promotion path decisionRuntime.vm: off→shadow→canary→default | V3 | M | P0 | none |
| V-04 | Language-compiled workflow library (3–5 reference plans) | V4 | M | P0 | none |
| V-05 | Decision nodes via unic-decision inside VM | V5 | M | P1 | V-03 shadow stage useful first |
| V-06 | Operational delivery: support bundle + release/docs wiring | V6 | M | P2 | V-03 |

Suggested first slice: **V-04** (pure compiler+artifact exercise, no runtime
risk) or **V-03** (promotion machinery is flag-gated by design).
