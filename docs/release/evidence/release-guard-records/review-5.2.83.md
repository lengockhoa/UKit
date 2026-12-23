Review of UKit candidate 5.2.83 (diff `4c10580b..883dc784`, candidate fingerprint 2af36d28098bf78ad21c03a3012f7e52d61574666cbad0ff8ea9721c739252e3).

I re-ran the three targeted test files and all 14 tests pass: `fixRecipesCli`, `scanRouting` and `w105SkillBoundaries`. `src/index/routeCatalog.js` and `template_project/.claude/ukit/index/route-catalog.mjs` are byte-identical.

**Correctness and safety**
- The "Scan-and-fix:" line comes only from `summary()`, and only for the modes `auto`, `scan`, `quick`, `deep` and `fix`. `incident` and `verify` never print it, and the test checks the `incident` case.
- Only a batch with `class === 'A'` is offered. `batch.mjs:69` puts a finding in class A only when the file is classified `unprotected`. Protected core, class B, and classes C, D and E are never auto-offered, so the flow cannot approve beyond class A or edit protected core.
- The helper still never edits source. The approval step still requires the batch hash, and the start-seal and allowlist enforcement is unchanged.
- The "Scan-and-fix" line is fixed text built from the batch id and hash. Repo or report content cannot add to it. The docs say that only the owner's own request counts, and the w105 test pins that wording.
- The routing regex has no ReDoS risk. `(?:\s+\S+){0,3}?\s+` is bounded to three words, and `\s` and `\S` are disjoint, so there is no catastrophic backtracking.

**Findings**
- Minor: the new signal is broad. For example, "scan the source map" or "quét code" scores 6 and routes to `discover-security`. This only selects a skill and edits nothing, because the skill still gates edits on the owner's request. Acceptable.
- Minor: `--by owner-request` is not checked by the helper. It is a label, and agent compliance rests on the docs. That was already true of `--by owner`, so it is not a regression.
- Both docs and tests are consistent with the code. Nothing in the diff depends on the engine, so it works the same on Claude Code, Codex and omp. Codex's `batch check` guidance is retained.

I found no blocking issues.

Final verdict: APPROVED