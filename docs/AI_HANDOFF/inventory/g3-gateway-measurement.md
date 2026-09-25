# G3 Gateway Measurement — unic-decision

- Measured at: 2026-09-25T05:04:08.118Z
- Git SHA: d3557cfd515f01ccc7254618e31934d1aba9b3a2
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
