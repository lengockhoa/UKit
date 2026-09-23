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
