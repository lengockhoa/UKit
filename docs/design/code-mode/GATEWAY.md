# Code Mode: gateway boundaries (requirements 101, 120, 121, 122)

Scope: where UKit touches a model gateway (9Router, the UNIC gateway) and what Code Mode may assume. Status tags as in `COMPATIBILITY.md`
(verified = source/test in this repo; upstream = vendor docs or a web check; unverified = no evidence).

## 101 Where UKit itself uses 9Router

Finding (verified by search of `src/` and `template_project/`): **no UKit code path calls 9Router or names it as an integration.** The only
occurrence of the word in runtime source is a comment citing a project called 9Router as a test-less repository example
(`template_project/.claude/ukit/runtime/execution-ledger.mjs:2286`); the rest are history notes (`docs/WORKLOG.md:167`).
UKit sees a gateway only as a non-empty `ANTHROPIC_BASE_URL` in the host env or settings:

| Touch point | Evidence |
|---|---|
| Resilience env defaults written when any custom gateway is configured | `src/core/gatewayResilienceEnv.js:34` |
| Decision lane endpoint (UNIC gateway, `UKIT_DECISION_BASE_URL`, never `ANTHROPIC_BASE_URL`) | `src/core/gatewayProbe.js:69` |
| UNIC lane detection for model aliases | `template_project/.claude/ukit/index/unic-gateway.mjs` |
| Tier aliases `unic-lite/code/smart` | `src/core/runtimeConfig.js:561`, `template_project/.omp/config.yml:1` |

## 120 Verified 9Router integration boundaries

| Boundary | Statement | Tag |
|---|---|---|
| Code Mode makes no network call | the sandbox has no network; the MCP server talks stdio to the host only | verified (`template_project/.claude/ukit/codemode/server.mjs:1`, `README.md`) |
| Code Mode never reads or forwards the gateway URL or key | the server reads only session and model env names | verified (`server.mjs:18-19`) |
| 9Router passes the upstream `model` field through, adds no provider/account headers | web check 2027-01-02 | upstream (`RESEARCH.md`) |
| Tool-call (MCP) traffic goes host <-> model via the gateway; Code Mode sees none of it | host architecture | upstream |
| Some gateways buffer whole SSE streams | observed on a "stall-class" gateway 2026-09-16 | verified historical (`src/core/gatewayResilienceEnv.js:10`); says nothing about 9Router specifically |
| Code Mode works behind 9Router with a live model | never run | unverified (blocked: needs owner-authorized billable run) |

## 121 Available response model metadata

| Source | What it gives | Evidence | Tag |
|---|---|---|---|
| Host env (`ANTHROPIC_MODEL`, `CLAUDE_MODEL`, `OMP_MODEL`, `CODEX_MODEL`, `OPENAI_MODEL`) | requested model or alias string | `template_project/.claude/ukit/codemode/server.mjs:19` | verified (read), unverified (each host exports it) |
| UKit dispatch record | observed model recorded after a dispatch, `UNKNOWN` otherwise (1 MiB cap) | `template_project/.claude/ukit/runtime/dispatch-record.mjs:37` | verified |
| MCP `initialize` `clientInfo` | host name/version, no model | MCP spec, `template_project/.claude/ukit/codemode/server.mjs` | upstream |
| Context window by model | `resolveContextCapacity({ env, config, modelMetadata })` | `template_project/.claude/ukit/runtime/context-capacity.mjs:108` | verified |

Code Mode records identity as `reported` (host said it) or `alias-only`; it never infers a vendor or model from an alias
(`template_project/.claude/ukit/codemode/registry.mjs:25`). The MCP server does not see model responses, so it cannot read response `model` fields.

## 122 Documented provider metadata

Provider identity is optional in the registry key (`registry.mjs:25`, `provider = null`). Through 9Router no provider or account header is documented
(upstream, `RESEARCH.md`), so provider stays `null`/`unknown` for gateway-routed sessions and the breaker scope `provider` is never inferred.
UNIC alias notes: hidden backend models behind `unic-*` aliases may change; orchestration must not branch on vendor names (`template_project/.omp/config.yml:1`).
