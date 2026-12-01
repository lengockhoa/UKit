# Evidence-informed plan template

Fill in after `ukit rea analyze` (or after a `use-knowledge` / `use-cache` decision). Keep it short; cite ids, do not paste raw output.

```
Question: <the single question the analysis answers>
Target: <relPath> digest=<first 16 chars> evidence=<ev_id> (rea 6.7.0, profile <8>)
Gate: <analyze|use-cache|use-knowledge> because <reason from ukit rea decide>

Facts (observation, cite evidence)
- <fact> [ev_id]
Inferences (derived; say how)
- <inference> <- <which facts>
Hypotheses (untested)
- H1: <claim>  -> test: <regression test / check that would refute it>
Unknowns still open
- <unknown> -> resolve by <rung of the ladder> or accept risk

Plan
1. <step> [ev_id | H1]   verify: <test name>
2. ...
Rework rule: if H1 is refuted, drop steps tagged H1 and re-plan from facts only.
Stop: <condition at which we decide without more analysis>
```

Rules
- A step resting only on a hypothesis must start with its test.
- Mark `verified` only after a test fails before / passes after, or a second independent source agrees.
- Behavior change found in the artifact -> add a regression test in the repo (not against the artifact).
- Durable result: `ukit rea promote <id> --claim "<text>"` (candidate only).
