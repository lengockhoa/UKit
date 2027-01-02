---
name: principle-guard-the-context-window
description: Push bulk work to subagents; keep summaries in the main thread. Apply when facing large reads, noisy logs, or multi-file exploration.
disable-model-invocation: true
---

# Guard the Context Window

**Why:** The main thread's context is the budget every decision draws from. Bulk reads and noisy output spent there are unavailable for reasoning — delegate the bulk, keep the summary.

- Send bulk exploration, wide searches, and noisy logs to subagents; receive only conclusions.
- Read sections, not whole files; search before opening.
- Keep the main thread for decisions, not data hauling.
- A subagent's job is to return compressed context, not a transcript.

**Test:** The main thread holds conclusions and file:line references, not raw dumps.

## Code Mode (only when the tool exists)

If the `ukit-codemode` MCP tool `run` is available (it is off unless the owner ran `ukit codemode enable`):
- Use it for 3 or more read-only lookups whose raw output you do not need: one async JS body that calls
  `await tools.read({path})`, `tools.list/glob/grep/stat`, `await Promise.all(tools.parallel([{tool,args}]))` and returns a small JSON value.
- Not for writes, single lookups, or output you must read yourself. On `fallback`, `denied` or `error`, continue with the ordinary Read/Grep/Glob tools; a denial is final.
