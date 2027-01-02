# Code Mode: task patterns and unsuitable tasks (requirements 037, 038, 039)

Qualitative classification from the source and the design, **not** measured usage data. No session-trace corpus has been mined for
this capability, so no frequency or token figure is claimed. Measured numbers (tool-call counts, bytes moved, tokens) belong to the
benchmark work and the billable live runs (blocked, `PROGRESS.md`); until then every row below is tagged `design` (reasoned from behaviour of the tools).

## 037 Repetitive model-tool interaction patterns

| Pattern | Why it repeats | Code Mode fit | Evidence |
|---|---|---|---|
| Many `Read` of small files to extract one field or count | one round trip per file, each raw result enters context | good | tool set `template_project/.claude/ukit/codemode/tools.mjs:358` |
| `Glob` then `Read` each match | list, then N reads | good | `tools.parallel` up to 16 calls, `template_project/.claude/ukit/codemode/server.mjs:25` |
| `Grep` across directories then filter or group | large raw match list, small answer | good | tool `grep`, `tools.mjs:220` (regex guard) |
| Stat/list walks to find the newest or largest file | many tiny calls | good | tools `list`, `stat` |

Routing heuristic shipped today: use it for 3 or more read-only lookups whose raw output is not needed (`template_project/.claude/ukit/codemode/server.mjs:26`, tool description). This is a hint to the model, not enforced selection.

## 038 Expensive intermediate data transfers

Raw file bodies, full grep match lists and directory listings are what Code Mode keeps out of the model context. Bounded by
`intermediateBytes` 8 MiB per run, one tool result 1 MiB, final result 32 KiB (`README.md` Limits). Size of the saving per task is
**unmeasured** here; the claim is structural (only the reduced JSON value returns).

## 039 Tasks unsuitable for programmatic execution

| Task | Reason |
|---|---|
| Any write, edit, delete, shell command or network call | tools are read-only; `writeFile` exists only with `codeMode.writes` true (default off) |
| One or two lookups | program overhead and schema tokens exceed the saving |
| Reading a file you must reason about in full | the raw content has to reach the model anyway |
| Secrets, protected files, paths outside the project | denied by broker (`template_project/.claude/ukit/codemode/broker.mjs:32`, `:98`) and guards |
| Interactive or stateful tasks, long-running work over the 60 s deadline | sandbox is single-shot with a deadline |
| Tasks needing another host tool (tests, git, build) | no such nested tools exist (requirement NA items) |
