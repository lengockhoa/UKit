# G3 Gateway Measurement — unic-decision

- Measured at: 2026-09-25T05:08:22.607Z
- Git SHA: 9f0e114cd24c3463e9e8c0355869ec44e71611a9
- Availability: **unavailable**
- Checkpoint: unic-decision/laya
- Endpoint source: claude-settings
- Samples: 0 ok / 20 attempted (**partial**)
- p50 latency: n/a ms
- p95 latency: n/a ms
- min/max: n/a / n/a ms
- Cost (provider-reported): unknown
- Error class: endpoint-rejected

## Interpretation

Endpoint resolved and answered HTTP, but every decision-batch probe was rejected (400/404/422 → `endpoint-rejected`) — the gateway is reachable yet does not accept the C13 tools-encoded batch on this checkpoint. No latency could be sampled; fallback path absorbs this.

## Explicit unknowns

- `cost`: the provider response carried no `usage` block → recorded `unknown` (estimates forbidden).
