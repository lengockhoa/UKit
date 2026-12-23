# UVE invariants

What has to stay true in every later release, whatever is rebuilt inside UVE. Each line names the test that fails when it stops being
true (`file: start of the title`, below `tests/trace/b48/`). A release may replace such a test only by one that guards the same statement.

| Invariant | Guarded by |
|---|---|
| Every known test is accounted for: it ran, or the plan names what stands in for running it. | `l1-gate-plan: UVE:223 UVE:236 UVE:239` |
| A release verification runs every test, whatever could be reused. | `l1-gate-plan: UVE:232` |
| What cannot be resolved widens the plan. Missing knowledge is never read as independence. | `l1-graph-links: UVE:133 UVE:139`, `l1-graph-links: UVE:584 UVE:585` |
| A pass is reused only when every recorded input is identical: sources, configuration, environment, toolchain, platform and policy. | `l1-evidence-key: UVE:245 the exact`, `l1-evidence-key: UVE:247`, `l1-evidence-key: UVE:252`, `l1-evidence: UVE:248` |
| A stored pass that was edited, forged, damaged or made for something else costs one more run, never a wrong result. | `l1-evidence: UVE:253`, `l1-evidence: UVE:258`, `l1-evidence: UVE:260` |
| A result belongs to exactly one candidate, frozen before the first test. A changed tree is never presented as the commit below it. | `l1-candidate: UVE:322`, `l1-candidate: UVE:084`, `l1-protocol: UVE:611` |
| A model can add tests. It can neither remove one nor lower what the plan requires, and without a model the plan stays the same. | `l1-semantic: UVE:711`, `l1-semantic: UVE:727` |
| Order, worker count and batch size decide how tests run, never which ones are required. | `l1-semantic: UVE:712`, `l1-semantic: UVE:715` |
| Output of a test cannot pose as its result. | `l1-protocol: UVE:604`, `l1-protocol: UVE:605` |
| An error of the environment is reported as such, neither as a failing test nor as a pass. | `l1-preflight: UVE:298 UVE:299` |
| Processes are reused only where leaked state would be noticed; the default is a separate process. | `l1-reuse: UVE:626`, `l1-reuse: UVE:633` |
| UVE runs from files alone: no server, no container, and no process outlives its run. | `l1-schedule: UVE:683` |
| No secret reaches stored state, and a request to a model names project files without their contents. | `l1-evidence: UVE:251`, `l1-semantic: UVE:722` |
| Stored state carries its versions. An unknown version is refused, a known one is upgraded without inventing results. | `l1-durability: UVE:653`, `l1-durability: UVE:657`, `l1-evidence-key: UVE:258` |
