# Changelog

All notable changes to UKit are documented here.

## 3.8.2 - 2026-12-05

- **Security intel: runtime CVEs come from a generic CVE check.** Runtimes and products (PHP, Node.js, Python, Go, Ruby, nginx, PostgreSQL, MySQL, Redis, MongoDB, OpenJDK) used to go through per-runtime "behind latest release" branches, `PHP-PATCH-BEHIND` and `NODEJS-SECURITY`, which never named a CVE. Now every runtime version goes through one generic NVD CPE match on the exact version (`virtualMatchString`), and each returned CVE becomes a normal advisory. That advisory keeps its affected range and fixed version from NVD, and its platform precondition, for example "only with: microsoft windows". It then flows through the same matching, KEV and EPSS enrichment and gate as any dependency CVE. So PHP2Shell (CVE-2024-4577) on PHP 8.3.7 is reported by its CVE ID as critical, KEV-listed, fixed in 8.3.8, and PHP 8.3.8 is not matched for it. A failed NVD lookup marks the snapshot incomplete and never clean. NVD is paced at 6.5 s per request without `NVD_API_KEY`, results are cached for 24 h, and only the CPE and version leave the machine. The endoflife.date EOL check is unchanged.

## 3.8.1 - 2026-12-04

- **Security batch guard: symlinked project roots.** While a remediation batch was active, the PreToolUse guard denied every write when the project path went through a symlink, for example the macOS temp dir `/var` -> `/private/var`. The guard failed closed, so nothing unsafe was allowed, but allowlisted fixes could not be applied. `checkWrite` now compares real paths, resolving the deepest existing parent for new files. Protected-core and outside-root writes are still denied. This was found by the 3.8.0 post-publish consumer smoke test, and a regression test was added.

## 3.8.0 - 2026-12-04

New: `/ukit:security`, an independent security assurance capability. It works on Claude Code, Codex and omp. It does not use, invoke or replace Claude Code's native `/security-review`.

- **One command, read-only by default.** `/ukit:security` infers the mode from plain language: quick, scan, deep, fix, verify or incident ("quét bảo mật", "bị hack"). The helper is `.claude/ukit/security/security.mjs`: 15 zero-dependency modules covering discovery, inventory, intel, providers, findings, import, gate, batch, protect, incident and registry. A scan writes only under `.ukit/storage/security/`. Owner STOP exits 3 before any scan starts.
- **Live vulnerability intelligence, nothing hardcoded.** Sources are OSV (GHSA and ecosystem advisories), NVD, CISA KEV, FIRST EPSS, endoflife.date, and Node.js and PHP release feeds. Advisories are deduplicated by alias and kept with their modified date and withdrawn/disputed flags. Results are cached under `~/.ukit/cache/security-intel` with a 24 h freshness limit. If intel is offline, stale, failed or empty, the result is `SECURITY_INCOMPLETE`, never a pass. New disclosures are found without a UKit release. Live check: OSV returns CVE-2021-44228 for log4j-core 2.14.1 and CVE-2025-55182 for react-server-dom-webpack 19.0.0.
- **Coverage registry and providers.** Registry `2026.12.2` maps checks to ASVS (L2 baseline, L3 where it applies), OWASP Top 10, API and LLM Top 10, WSTG, MASVS, CWE, SSDF, CIS and SLSA. No certification is claimed. Built-in detectors run everywhere. External scanners are used only when present or acquired with a pinned version and sha256: Semgrep (local rules only), OSV-Scanner, Trivy, Grype, Syft, Gitleaks, Bandit, Checkov, Kubescape, Schemathesis and ZAP (on an authorized target only). Lynis and OpenSCAP need host authorization, and Garak and PyRIT need red-team authorization. Scanner output is untrusted: ANSI is stripped, parsing is capped, and secrets are masked with a hash.
- **Semantic Security Reviewer.** This is a UKit-owned provider. Its methodology is adapted, with MIT attribution, from `anthropics/claude-code-security-review` at 0c6a49f. It reviews the whole codebase, including pre-existing issues and low-severity, DoS and prompt-injection findings. Upstream exclusions are treated as hypotheses only. Its findings stay `suspected` until verified. Agreement or disagreement with scanners is shown, and neither side wins automatically.
- **Strict gate with separate outcomes.** The assessment result, gate (`SECURITY_PASS|FAIL|INCOMPLETE`), remediation, corporate state and `PRODUCTION_VERIFICATION_PENDING` are reported separately. Any open confirmed finding, including low or unknown severity, blocks a pass. A finding closes only as fixed-and-verified, or as not-affected or false-positive with evidence. The binding covers project, git head, dirty tree, scope, task, artifact, provider versions, intel snapshot and registry. Any change invalidates it.
- **Protected core and product integrity.** Protected-core registry. Remediation classes A–E. Batches are owner-approved and bound to a hash. A PreToolUse guard (Claude Code and omp, fail-closed) blocks writes outside an approved batch. On every host, `validate` diffs the whole tree against a start seal and rejects these changes:
  - protected or core writes, signature changes, suppressions, undeclared or major dependency changes;
  - removed features or endpoints, disabled features, weakened tests, removed integrations;
  - edits to user changes.

  `complete` needs both a security rescan and functional test evidence. Rollback preserves user edits. Temporary mitigations stay open. Non-security defects are reported as `NON_SECURITY_FINDINGS — NOT MODIFIED`.
- **Corporate reports and incidents.**
  - Import supports SARIF, Snyk, SonarQube, Burp XML, Qualys, Nessus/Tenable, Rapid7, Fortify FVDL, Checkmarx, CSV, and text extracted from PDFs. Original IDs and evidence are preserved.
  - Before/after comparison classifies discrepancies. Imports never auto-confirm.
  - A UKit fix never closes a corporate finding.
  - Incident mode is read-only and preserves evidence. It classifies on a ladder: automated-probing → detected-vulnerability → attempted-exploitation → suspected-compromise → confirmed-compromise.
- **Performance** (`scripts/bench/security-scan-bench.mjs`, offline, macOS):

  | Files | Cold | Warm (cache) | `--changed` |
  |---|---|---|---|
  | 50 | 3.1 s | 0.24 s | 0.27 s |
  | 800 | 3.7 s | 0.30 s | 0.31 s |
  | 6000 | 3.7 s / 242 MB RSS | 0.54 s | 0.54 s |
- **Final audit hardening** (cross-checked with an independent reviewer):
  - The gate no longer passes on missing evidence. Empty coverage, no providers or an incomplete evidence binding now gives INCOMPLETE. The evidence binding must carry the full candidate identity (incl. dirty hash and provider versions). A false positive closes only with a repro test that names the finding, bound to that finding. An imported finding never closes through internal triage. Production stays pending.
  - Corporate findings are reconciled only by a comparable independent after-report (same scanner and format, no parse warnings, asset still in scope). A UKit `verify` never closes them. Tenable JSON is detected.
  - Batches:
    - Restarting an active batch is refused.
    - Rollback keeps files created after validate.
    - Dependency ops must land on exactly the approved version, and the rest of `package.json` (scripts, exports) is frozen. A corrupt manifest is rejected.
    - In `package-lock.json`, direct packages move only per an approved op. Removals and newly added install scripts are rejected. Other lockfile formats are not parsed.
    - Rollback keeps a recoverable copy of every file it overwrites.
    - A registry-protected manifest stays protected.
    - Batch git calls have a 60 s timeout.
    - Snapshots hash in streams under a total byte budget. Going over the budget gives `snapshot-truncated`: `start` refuses and the batch is never certified.
  - Managed scanners store the executable hash. A swapped binary is not used.
  - Incidents: `confirmed-compromise` needs a successful request whose path matches the webshell's own repo path, so a same-named file elsewhere does not count. Unlinked indicators stay `suspected`. Incident reads require a contained regular file.
  - Findings:
    - The same location reported by two providers keeps one ID.
    - Structured fields, references, package identity, rule ids and triage evidence are redacted at intake.
    - Evidence reads require the real path to stay inside the repo.
  - Inventory:
    - Unreadable, symlinked or corrupt manifests and lockfiles are reported as gaps.
    - Lockfile and installed versions stay as separate observations. Declared dependencies missing from an npm lockfile are a gap.
    - An imported SBOM is `sbom`, not `deployed`, unless the owner attests it.
  - A project `.mcp.json` alone raises the AI tool-execution checks.
- **Tests.** 24 files and 378 cases in `tests/security/` (all within the per-file budget), using local fixtures and a local intel HTTP stub. The package's unpacked ceiling was raised once to 11,380,000 for the new 352 KB security runtime.

## 3.7.9 - 2026-12-03

PROJECT_IMPORTANT.md now reaches every agent that does project work, and is presented as mandatory.

- **Subagents get the owner rules (Claude Code).** SessionStart never fires for subagents, so every delegated worker (bug-debugger, feature-implementer, reviewers, ...) started without PROJECT_IMPORTANT.md. A real-host probe confirmed it: a subagent answered NOT_IN_CONTEXT. A new `SubagentStart` chain step (`project-important-subagent.mjs`) hands each subagent the same envelope as `additionalContext`. It is fail-open and never blocks a spawn. After the fix the probe subagent quoted the file verbatim.
- **Workers on omp and Codex.** Neither host can inject context into a subagent, so the AGENTS.md OWN-01 rule now also tells subagents and delegated workers on any engine to read the root file when no `<ukit_project_important>` block is in their context.
- **Mandatory wording.** The envelope header used to say "follow them unless they conflict with higher-priority host instructions". It now states that the rules are MANDATORY, carry the same authority as CLAUDE.md/AGENTS.md, override UKit defaults, routing and skill guidance, and apply to delegated work.
- **Oversized files.** Above 6,000 code points the warning now tells the agent that later rules are missing and that it must read the full file. Before, the warning only asked the owner to shorten the file.
- **Renderer upgrades re-inject.** The SessionStart fingerprint now includes the renderer checksum, so an updated header is not skipped as "unchanged".

## 3.7.8 - 2026-12-02

`/ukit:sol-review <goal>` becomes an end-to-end goal run: the main session (e.g. Opus) owns the goal and Sol is a direct read-only advisor with no gate.

- **No Sol gate.** Source edits no longer wait for ĐỒNG Ý, and completion no longer waits for ĐẠT, for a running Sol job, or at the round cap. PHẢN BIỆN, CẦN SỬA, exhausted rounds, timeout and reviewer errors are information only. `final` runs without an approved plan. Completion rests on the independent contract: required tests, acceptance criteria, `/goal`, Owner STOP and the release policy. If that contract already continues, Sol's open important findings are appended with their content.
- **Direct advice with content.** Sol is told it advises the owning agent. It reads the owner's verbatim prompts to catch requirements a plan summary dropped. Findings come back with issue, root cause, evidence, a concrete `verify` check and `raisedOn` (plan version or diff fingerprint). Points raised on an older version are re-checked on the current one. `--question` asks a specific question, including after the round cap. Identical reruns cost no Sol call.
- **Legacy tasks resume.** Tasks held by BLOCKED_WITH_EVIDENCE, DECISION_PENDING or missing approvals continue, with findings and history kept. Late, stale and post-STOP results still never change state, and an upgrade never restarts a STOPped task.
- **Sol and the main session share one context.** Sol's review bundle now carries the project rules and the test/command output (`--evidence-file`). New evidence counts as a material change, so Sol re-checks. The prompt tells Sol to work with the main agent: agree when the work is sound, turn what it cannot see into a concrete `verify` check instead of an objection, and challenge stated decisions only with contrary evidence. The first round gives every real blocker plus at most 5 suggestions. Before, Sol saw only the plan and diff, so it often raised by-design behaviour as defects or answered "not enough evidence". Secrets in evidence are withheld.
- **The task closes on real completion.** Because ĐẠT is optional, a Sol task now also closes when the independent completion gate reports the task complete (`completedAt`). Later unrelated prompts are no longer treated as continuations of that task.
- The command protocol, the Sol Advisor rule section and the design doc now describe the new contract. A new regression suite (`solReviewAdvisorContract`) covers the missed requirement, the disagreement settled by a check, a bug fixed and re-reviewed, a late answer, a timeout, STOP, a failing required test and the BAGuide plan-v4 state.

## 3.7.7 - 2026-12-02

Three more bug-hunt rounds: 98 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 7 (45).** Session-reader secret rules kept a superset of the shared redaction rules; observability/privacy redaction, analytics summaries and anomaly detection; memory hygiene `sk-` keys, episode paths, freshness and write-gate realpath containment, write-guard provenance; agent-runtime promotion/evaluation/context and tech-intel degrade; codeintel manifest/impact/retriever; cron adapter, pending confirmations, task watchdog; `protect-files` path case, `block-dangerous` flat scan, auto-allow and delegation gates; mission, feedback, token/output compression and compaction; review verdicts, triage, tier selection, test-batches outcome severity; rescue recovery state and reconstruction, mission classification, usage capture, Sol advisor.
- **Round 8 (24).** `resolve-context`/`verify-context` no longer drop intents that start with `--`; `amend-guard` refuses paths outside the handoff root; index symbol extraction covers `export abstract/declare class`, `export declare function`, generator and function-expression exports; sensitive-data guard: uppercase allowlist hashes, more dump verbs, `.git-credentials`/`.pgpass`, Grep `glob`, `env -0`/`export`/`declare -x|-p` dumps, `/proc/*/environ`; execution ledger keeps request-scoped fields across re-keys; stop coordinator no longer releases `Phase: done` on pipe-less INDEX rows or an unreadable INDEX; CLI rejects bad `--limit`/`--budget`/`--depth`, unknown advisor flags and `--project --flag`, and honours the injected home for `memory list --pending`; model roles ignore prototype keys; decision client/preflight type safety; OMP approval keys YAML-quoted; Codex advisor block removal keeps line breaks; memory records honour `valid_from`.
- **Round 9 (29).** Worktree sweep with same-named tags, non-ASCII tracked `.claude` files, relative symlinks and reordered dependency maps on provision, `..name` receipts on land; hook input/process output never cut mid code point, invalid hook timeout env values, decomposition plans no longer drop files beyond the 4th group; memory recall path normalisation, multi-line comments, BOM, topic page aliases and module boundaries, prompt-cache key includes item text, repeated query words; risk floor for `dbutils.js`, plural prompts and `./` targets, `route-task --adapter --vision`, `.env.*` lanes, backticked ready-gate statuses; review verdict phantom buckets; `vm`/`telemetry`/`diff`/`self-improve`/`doctor --gateway` honour the injected home; mission redaction of quoted values with spaces and `pwd`/`passphrase`, prohibitions no longer reported as drift; decision-coverage trailing commas and `Object.freeze(new Set(...))`, field-telemetry JSON-quoted keys, c100 audit presence checks and sub-agent transcript drift.

## 3.7.6 - 2026-12-02

Three more bug-hunt rounds: 123 concrete bugs, each reproduced by a focused test that fails on the pre-round tree and passes now. No test was removed or weakened.

- **Round 4 (46).** Observability redaction of quoted `KEY="value"`, per-run forbidden promotion, `constructor`-safe manifest/cross-check lookups, completion gate null requirement, future-dated schedule stamps, anomaly id collisions; execution ledger no longer credits failed Edit/Read or exit-unproven runs, exact task-id/predecessor matching, `env -u`/`npm run-script` verifiers, read-only classifier (`env cp`, `ls & cp`, `sort -o`, `git diff --output`); resumable-run block cap and flag parsing, output-pressure defaults, playbook `..hidden` paths/negated pass claims/"No CRITICAL issues"; token `;`/`::` handling, `git -C`/`-c` verbatim output, null exit codes, project-root path stripping, `git commit -n`, `existing-only-never`, U+FFFD byte cursor; installer BOM JSON/frontmatter/settings, `approval: ask` coercion, 0600 mode kept, cmd.exe `^` escape, symlinked `.omp` on uninstall; ready-gate id case, test-batches case estimates, ci-check matrix fail-open cases.
- **Round 5 (39).** `ukit status` survives null/garbage compact-history rows; `ukit intel enable|disable` never overwrites a corrupt config.json, `--task --json` parsing; progress guard interval validation; skill frontmatter end delimiter; unattended doctor detail; lane stats keep newest rows; gateway env/source attribution; review panel takes the most severe VERDICT; protected-path denylist trims paths; sensitive-value allowlist honours the bare value; memory migration of decisions without `what` and ISO `startedAt`, home config honoured by merged load/backup restore, typed rejection on invalid update, null tombstones, corrupt episode archive preserved; `protect-files` covers `.env.*` variants and case variants, model guard empty-field lines, `nohup`/`setsid`/`caffeinate` never auto-allowed, `..a.js` project files, vision-router repeat false alarm; TS ESM `./foo.js` → `foo.ts` import resolution, overlapping alias patterns, verification-plan cache key, `embed-index --root`, `.git-credentials`, negated fix-loop outcomes; stop-coordinator/handoff empty `RunId:`/`Cycle:` lines, metadata-section reconciliation, dispatch lock fail-open, ledger scan past 64 entries, lowercase `paused:`.
- **Round 6 (38).** codeintel `$` symbols, out-of-root semantic reads, co-change key collisions, dangling impact edges, `.gitignore` `**`/`?`, BOM JSON diagnostics; task-budget `*`/`+` bullets and comment lines, permission doctor BOM configs, unreadable `.gitignore` never overwritten, deselected files no longer hide siblings, corrupt marker migration journal; `..`-prefixed OS-temp paths, apostrophes in block/loop reasons, surrogate-safe reinject cap, `--token value` redaction in shell-watch, "don't stop, run all tasks" is not a veto; rescue state for `..` mission ids, rescue/observability/Sol reason redaction, model usage records no longer dropped (`Set.includes`), severer Sol restatement kept; agentRuntime/schema `constructor` lookups, NaN TTL, terminal backfill with empty journal; field-telemetry keyword-first redaction, overlapping safe-patch matches (the strict C97 `..name` resolver refusal is kept), `impact-context --changed=`, audit phase validation, freeze with unparseable start, cost report without `ts`.

## 3.7.5 - 2026-12-01

Three bug-hunt rounds: 62 concrete bugs, each reproduced by a test that fails on 3.7.4 and passes now. No test was removed or weakened.

- **Round 1 (22).** Guard: `block-dangerous` caught `git clean` flag clusters/`--force`, `git push` `-f`/`--force*` after the remote and `+refspec`, `git checkout -- .`, quoted rm targets. Tech intel: symlinked `.asar.unpacked` denied, allowRoot refuses home ancestors, PE/fat Mach-O header slice, partial results not cached. Sol advisor: literal pathspec, realpath `--file` checks, word-bounded HTTP status, error-line reason. Install/update: UTF-8 BOM in gitignore/settings/config merge, snapshot restore reads the failed ledger first, `..`-prefixed names no longer treated as escapes. Runtime: `test-batches run` with an empty inventory is INCOMPLETE (was PASS), transcript-tail boundary, digit-separator token counts, watchdog date compare.
- **Round 2 (21).** Lowercase digests in the sensitive-value scanner; delegation-gate tokenizer handles `sed ''` and `<`/`<<`/`<<<` redirects; safe-patch line numbers on CR/CRLF; task-budget validator counts aligned `|:---|` separators (src + runtime twin); surrogate-safe truncation (compact, output, review verdict, state packet, gateway probe); `ukit feedback` keeps every word; memory recall NFC normalisation, whole-word decision categories, sibling-dir episode rewrite, one corrupt validity anchor no longer disables the rest; triage no longer reads "trace" as "race"; "no errors" outcomes are not failed fix-loop rounds; Windows `\\` test paths; `resolve-context` flags; hook chain denies malformed payloads under fail-closed scripts (was exit 1 = fail open); `dùng`/`Đừng` negation; block-breaker count scoped per task; orphaned staged payload cleanup.
- **Round 3 (19).** `refresh-index`/`triage`/`build-index`/`impact-context` no longer take the next `--flag` as a value; topic slugs no longer collide (`src/a-b` vs `src/a/b`), old pages are migrated with their agent notes; renderer keeps CRLF/trailing space on `##` headings; manifest rejects Windows-absolute paths on any host; empty `workspaces.packages` is not a monorepo; omp stall snapshot skips `null` JSON lines; codeintel last-word truncation and `constructor` file counts; observability drop totals ignore NaN/negatives and timestamps normalise to UTC; mission journal redacts `DB_PASSWORD=`/`"token":` values (linear-time lookbehind, 200 KB in <50 ms), Windows path overlap, `..` mission id, re-accepted decisions; handoff `Phase:`/`Paused:`/RUN cursor empty fields no longer swallow the next line, `Phase: done (note)` is terminal; publish guard version match is whole-token (`2.3.1` ≠ `2.3.10`); `run-core-batch` runs from paths with spaces/symlinks.

## 3.7.4 - 2026-12-01

Sol review is now a mutual-learning exchange; the primary agent always makes the final decision and the owner is never asked to break a tie.

- **Lesson from the last run.** A plan review ended BLOCKED_WITH_EVIDENCE at round 3 although the primary had ACCEPTED all 13 critical/major findings with concrete actions. Only evidenced rebuttals counted as decisions, so agreeing was penalised and arguing was rewarded, and the owner had to confirm by hand.
- **Agreement counts as a decision.** Plan phase: ACCEPTED / PARTIALLY_ACCEPTED / ALREADY_RESOLVED with an evidenced action, or an evidenced rebuttal. Final phase: ALREADY_RESOLVED with evidence (the code really changed), or an evidenced rebuttal.
- **No more owner dead end.** At the round cap the outcome is PRIMARY_DECISION when every open blocker has a recorded decision, otherwise DECISION_PENDING (never closed). A post-cap call with missing decisions returns `decision-required` with the ids and does not call Codex. An unchanged candidate records PRIMARY_DECISION without Codex. A changed candidate gets one more learning round. A legacy BLOCKED_WITH_EVIDENCE state on disk is treated as pending.
- **Stop gate continues instead of handing back.** DECISION_PENDING returns `continue: true` (`gateRelease: sol-review-decision-pending`) with the ids to decide. It hands back only at the continuation cap.
- **Prompts rewritten as collaboration.** Sol and the primary share knowledge, say what is good, learn from each other and aim for a result above the owner's expectations. The PRIMARY_DECISION result carries a per-id decision list (Sol's view, the primary's decision and reason) to report to the owner.

## 3.7.3 - 2026-12-01

Windows fix found by cross-platform CI.

- **Stop completion gate now runs on Windows.** `stop-coordinator.mjs` decided whether it was launched directly by comparing `new URL(import.meta.url).pathname` (`/C:/…`) with the argv path (`C:\…`). On Windows these never matched, so the coordinator exited 0 without evaluating and every Stop was silently allowed. It now uses `fileURLToPath`. macOS/Linux behaviour is unchanged.
- **Windows CI test harness fixes (no test removed or weakened).** npm is spawned through the product's `cmd.exe` invocation (`npm.cmd`); the realpath-missing harness keeps the MSYS `<root>/usr/bin` + `<root>/tmp` layout; packed-path comparisons use the native realpath (8.3 names); POSIX exec-bit assertions run on POSIX only (Windows has no exec bit; releases are packed on POSIX); the Round4 Stop replay prints the hook's output on failure.

## 3.7.2 - 2026-12-01

Fixes found by cross-platform CI (Windows/Linux).

- **block-dangerous hook on Windows.** Project-containment checks compared backslash paths against `root + '/'`, so allowlisted in-project targets were misjudged on Windows. Paths are now normalised to forward slashes on win32 before canonicalisation and comparison (no behaviour change on macOS/Linux).
- **docs-manager skill uses the real doc names.** `SKILL.md`, `conventions-and-examples.md` and `init-project-docs.sh` referred to `docs/project.md` / `docs/memory.md`; installs create `docs/PROJECT.md` / `docs/MEMORY.md`. Case-sensitive filesystems (Linux) missed them.
- **Windows-safe tests (no test removed or weakened).** Isolated test HOME sets USERPROFILE/APPDATA/LOCALAPPDATA; `.sh` hooks launch through the hook shell resolver; Git Bash MSYS paths are mapped with `cygpath`; CRLF output is handled; the installer isolation test has a budget covering its 180 s child and teardown retries on EBUSY; the realpath-missing harness copies only files from Git `usr/bin`.

## 3.7.1 - 2026-12-01

Routing fix found by a real-LLM A/B benchmark of 3.7.0.

- **Technical-intelligence routing covers compiled-binary questions.** Prompts such as "What exactly is bin/syncd? … the Go toolchain version it was built with" or "what is this binary" did not route to technical-intelligence in 3.7.0; they do now. Ordinary prompts ("fix the binary search in src/search.js", "what is the Go version in go.mod?") still do not route. Route catalog mirrors stay byte-identical; regression cases added.

## 3.7.0 - 2026-12-01

Lean Intelligence replaces the Full REA engine. 3.6.1 was never published; its Sol changes ship here.

- **Full REA removed.** UKit no longer installs, syncs, downloads or runs `rea-agents`: the managed provider, lock profile, self-test fixture, `ukit rea` command, install/update sync, `--no-rea`/`UKIT_SKIP_REA`, the REA upstream release check and the direct-REA hook rule are gone. No MCP server was ever registered by UKit.
- **Lean Intelligence (`ukit intel`).** Bounded, read-only recon in pure Node, with optional trusted system tools (absolute system paths only, never PATH/project): directories (incl. hidden `.webpack`/`.vite` bundles), `.asar` read in memory (no extraction, traversal rejected), Go build info, Mach-O/ELF/PE, wasm, SQLite (read-only, immutable), zip/apk/jar, Hermes, minified JS. Subcommands: `status`, `decide`, `recon`, `compare`, `evidence`, `brief`, `promote`, `runs`, `cache`, `allow`, `enable`, `disable`. Zero install.
- **Reused, not rebuilt.** Authorization roots, admission bounds, owner STOP, job lock, digest-keyed cache, the evidence envelope (6 KB untrusted-banner projection, redaction) and the knowledge/promote path now serve the lean provider.
- **Automatic routing on by default** (`techIntel.autoRoute`, default true) with tighter EN/VN triggers for built/minified/compiled artifacts; ordinary coding prompts do not route there.
- **Skill rewritten** from aicodeking/leanrea@09ba4aa (MIT, attribution and licence shipped): L0 source/knowledge → L1 `ukit intel recon` → at most 1–2 capped slices; runtime/attach/network capture only with owner authorization; no npx/brew/rm examples.
- **Legacy cleanup.** `ukit install`/`ukit update` remove the 3.6.x provider at `~/.ukit/providers/rea` — only when UKit's own marker files are present, never through a symlink, non-fatal.
- **Sol advisor is opt-in by uncertainty.** The core rule now says the default is not to call Sol. Call it only on real uncertainty: an unclear request, a non-obvious decision, a risky change, a twice-failed debugging attempt, or before claiming a risky task complete. Small or clear tasks never call it.
- **No automatic Sol nudges.** The per-prompt router hint suggesting a Sol advisor call is now opt-in (`solReview.advisor.autoHint`, default off). Sol is used when the owner asks (`/ukit:sol-review` or plain words).
- **Sol out of quota never stalls work.** When the `/ukit:sol-review` reviewer is unavailable (quota/rate limit, auth, timeout, connection), the phase is marked degraded — never approved — and the edit/completion gates stop waiting on it. The agent continues with its own verification and reports the gap. A later successful review clears the marker.

## 3.6.0 - 2026-12-01

Technical Intelligence layer: evidence-backed analysis of shipped artifacts through a managed REA provider.

- **Managed REA provider.** `rea-agents@6.7.0` is pinned and installed under `~/.ukit/providers/rea` with a lock profile (zod / isomorphic-git overrides). REA 6.8.0 to 7.0.0 are not adopted: they need Node `^22.23.4 || ^24.22.1 || >=26.12.1`.
- **Auto-install and verify.** `ukit install` and `ukit update` install/verify the provider with a self-test, rollback on failure, and warn+skip (never fatal). Supported Node: `^22.19.0 || ^24.11.0 || >=26.0.0`.
- **`ukit rea` commands.** status, setup, sync, enable/disable, allow, decide, analyze, compare, evidence, brief, promote, runs, cache. `analyze --force` re-runs; the `no-new-evidence` stop rule otherwise returns the previous evidence id for the same question + target digest.
- **Security.** Targets must be static and inside the project; anything else needs `ukit rea allow`. Admission checks, owner STOP, and TOCTOU re-hash apply on every run. Direct `rea` / `rea-agents` invocations are blocked by `block-dangerous`.
- **Evidence, projection, cache.** Envelopes, size-capped model projections, and an LRU/TTL result cache under `.ukit/storage/tech-intel/`.
- **Skill and routing.** New skill `technical-intelligence`; its route entry is gated by `techIntel.autoRoute` (default `false`).
- **Tooling.** `yarn bench:tech-intel` benchmark; `check-rea-upstream` release step reports upstream REA drift.

## 3.5.41 - 2026-11-30

Decision-plane measurement: live `unic-decision` quality can now be read from `decisions.tsv`.

- **Route shadow no longer scores impossible comparisons.** When the deterministic baseline is not one of the question's candidates (e.g. `resume.next-action` = `execute-current-milestone`), the question is skipped as `baseline-out-of-vocab` instead of being recorded as a disagreement. Live data had `resume.next-action` agreeing 2/40 for this reason alone.
- **Receipts can be joined to routes.** Per-question shadow rows carry `route=<16-char fingerprint>` after `batch=<id>` (helper path and hook path).
- **Gateway rejections keep their HTTP status.** `unic-decision` (runtime and `src/decision/client.js`, parity-tested) returns `httpStatus` on 4xx/5xx; receipts record `fallback=endpoint-rejected:400` and similar. `fallbackCode` values are unchanged.
- **Review verdict writes a receipt.** `review-verdict.mjs` appends one `review-verdict-{applied|fallback|shadow}` row (stage, outcome, keys, model-vs-deterministic agreement, no finding text). Best effort: a write failure never changes the verdict.
- **Observability reads `decisions.tsv`.** New ingest source `decision_receipts` (byte-offset cursor, rotation-safe; non-decision-plane rows are counted as rejected).
- **Eval on real findings.** `scripts/bench/decision-prompt-eval.mjs` gains a frozen `holdout3` split (36 Sol findings, draft labels pending owner review, `--build-holdout3` to regenerate) and a `reviewAppliedBySet` metric that scores the review bucket after the production safety floor. Results and the R10 decision: `docs/pstack/DECISION_EMBEDDING_AUDIT.md` §7.

## 3.5.40 - 2026-11-30

**Security fix — upgrade from 3.5.38 / 3.5.39.**

- **The decision lane never reuses Claude credentials.** In 3.5.38 and 3.5.39, when no dedicated decision key was configured, `unic-decision` fell back to the Claude/engine token (`ANTHROPIC_API_KEY` / `ANTHROPIC_AUTH_TOKEN`, from env or Claude `settings.json`) and sent it to the decision endpoint (default `https://openai.unicjsc.com`). This was flagged by LPM Firewall.
  - The fallback is removed from both `src/core/gatewayProbe.js` and the installed runtime `.claude/ukit/index/unic-decision.mjs`; the Claude-credential helpers in the runtime are deleted.
  - Machine configured only for Claude → the decision lane sends **zero requests** and reports `unavailable` (`decision-key-unconfigured`); deterministic rules stay authoritative.
  - Remote decision still works with a key configured for the decision gateway: `UKIT_DECISION_API_KEY` (env) or `~/.ukit/storage/gatewayDecision.json` / `ukit decision --key`.
  - `ukit install` no longer reports "using shared UNIC token"; it warns when the decision key is missing.
  - The embedding lane already required its own key — unchanged.
- Regression: `tests/decision/claudeCredentialIsolation.test.js` (offline, fake keys, recording transport, isolated HOME).

## 3.5.39 - 2026-11-29

Post-release hardening of the 3.5.38 decision/embedding work. Closure register: `docs/pstack/POST_RELEASE_CLOSURE_3539.md`.

- **No more "retype `/ukit:sol-review`" or exact-phrase confirmations.**
  - Sol review starts from plain words ("cho Sol review…", "nhờ Sol phản biện…") with the same preflight as the slash command; questions about Sol do not trigger it.
  - When the task id changes (compaction, re-routing), the active review re-attaches itself to the live task and keeps the plan, rounds and goals. Only an owner STOP since activation prevents this.
  - A failed preflight reports its cause and retries on the owner's next message (bounded); the same prompt delivered twice activates once.
  - Owner-only decisions outside the given scope use one pending "Có (Đề xuất) / Không" proposal per session (`.claude/ukit/runtime/pending-confirmation.mjs`), answered in natural language ("Có", "OK", "đồng ý", "cứ làm theo đề xuất", "Không"), bound to session + task, one-shot, expiring, cancelled by STOP. Works on Claude Code and omp (shared prompt chain).
  - Distributed rules: never make the owner retype a command, copy a path or type a fixed phrase; inside the given scope decide and continue.
- The router retries a transiently unreadable hook payload (EMFILE/EAGAIN/…) instead of routing an empty prompt as READ_ONLY.

- **Consent is checked at every outbound embedding call, not only at the background start.**
  - Queries send nothing unless the repo opted in (`UKIT_INDEX_EMBED_AUTO=1`, `index.semanticEmbed: true`, or a store built by a foreground `embed-index` run).
  - A build re-checks consent before the probe, before every batch and before the commit. A revocation mid-build stops it with nothing committed and no retry. A foreground run is consent for that run unless an explicit revocation (`index.semanticEmbed: false`, `UKIT_INDEX_EMBED_AUTO=0`) appears after it started. A revocation already in place before the foreground run started is overridden by that run, deliberately.
  - **The destination is pinned.** A change to the gateway URL, model, key or scheme during a build stops it (`CONFIG_CHANGED`, nothing committed). HTTP redirects are refused, so the payload and key never follow a redirect.
  - Files are read only when their canonical path equals the indexed path. A symlinked intermediate directory is skipped, and the file is opened with `O_NOFOLLOW`.
  - **Revoke:** project `.ukit/storage/config.json` `index.semanticEmbed: false` now revokes the consent a foreground run recorded in the store. `UKIT_INDEX_EMBED_AUTO=0` still wins over everything.
  - Upgrade note: a store built in the background without consent no longer answers queries (lexical results are used) until the repo opts in. Nothing is deleted.
- **Stale semantic query cache fixed.** The persistent and in-process query caches were keyed only on the manifest mtime and size. After a gateway URL, model or revision change, or a consent change, a cached semantic result could still be served. The key now covers lane on/off, consent, store generation, contract and live-contract match (never the key). Regression matrix: `tests/index/semanticQueryCache.test.js`.
- **`gatewayDecision.json` writes are serialised.**
  - Every UKit writer (install/update fill, `--key`/`--base-url`/`--scheme`/`--clear`/`--set-unic`) takes one shared lock (`gatewayDecision.json.lock`, dead-pid/age takeover). It then re-reads and compares under the lock, and writes an fsynced tmp file renamed into place with the file's existing mode (new files are 0600).
  - The install fill re-merges once on a concurrent change. A CLI set reports it and writes nothing.
  - A live holder is never taken over, however old its lock; only a dead pid or an unreadable, stale lock is.
  - Residual: a non-UKit editor writing between the locked compare and the rename is not detectable without OS file locking.
  - Bug fix: `ukit decision --scheme api-key` alone used to print status instead of saving.
- **`ukit decision --status`:**
  - An invalid env or file dimension is reported as `default (invalid … value ignored)` instead of its source.
  - The lane-off display no longer builds a config with a dummy key.
- **Embedding store:**
  - **Compare-and-swap commit.** The generation check, the bin write, the manifest write and retirement all run under a short `semantic.commit.lock`. A build that finds the lock held or a newer generation defers: no manifest change, a pending marker, nothing written. Generation ids and tmp names carry a random suffix, so two builds in one process never share a file.
  - **Recoverable rollback.** The replaced manifest is kept whole in `semantic.prev.<gen>.json`, named by the active manifest's `prevManifest`. It is written before the manifest rename, so a commit interrupted between the two writes leaves the old rollback pointer usable. New export `restoreSemanticGeneration(root)` swaps it back, and forward again, with no provider call. Manifests carry `binSha`, so a damaged previous generation is never restored, including a same-size corruption.
  - **Zero requests on a background no-change refresh.**
    - When the store already matches the tree and config, the background refresh sends no request at all, not even the probe.
    - A query that sees a new vector size behind the alias leaves `embed.recheck`, so the next refresh probes and rebuilds. The marker is cleared only if it is unchanged, so a newer marker written during a probe survives.
    - The no-change path also covers an empty store (no generation rotation).
    - Foreground runs still probe.
  - The reaper clears a dead mutex by atomic rename and restores a live holder's mutex moved by mistake. A young empty lock (O_EXCL fallback mid-create) counts as held.
  - The test seam `hooks.beforeReplace` was removed from production code.
  - Provider responses with duplicate or out-of-range `index` values are rejected.
- **Route shadow off by default.**
  - `decisionPlane.routeShadow` (`enabled:false`, `maxPerDay:20`, `timeoutMs:8000`, `rejectCooldownMs:600000`).
  - Before, each prompt made 2 shadow calls; now it makes 0 unless enabled, with a daily budget and a cooldown after endpoint/auth rejections.
  - Codex inline path skipped. The guard file is written atomically (tmp + rename).
  - Stage defaults documented in the audit §9.
- **Decision prompt:**
  - The lesson instruction is a stable constant, separate from the lesson text.
  - Untrusted state (task text, file content) is marked as data, never authority (about 39 prompt tokens).
  - `scripts/bench/decision-prompt-eval.mjs --variant legacy-normalized|current|compact --out` adds a second holdout set (15 cases).
  - Live, same transport, 40 cases:

    | Variant | Accuracy | Invalid | False authorization | Prompt tokens per call |
    |---|---|---|---|---|
    | legacy-normalized | 0.864 | 0.091 | 0/20 | 2740 |
    | current | 0.909 | 0 | 0/24 | 2779 |
    | compact | 0.886 | 0 | 0/24 | 2738 |

    p50 is about 2.0 s.
- **Provider failure matrix (stub server):** 100 cases for embedding and decision (timeouts, 401/403/404/429/5xx, malformed/NaN/short/duplicate rows, aborted connections).
- **Guard:** `tests/audit/noLocalInference.test.js` now pins the exact list of files that can open an outbound connection. A new call site fails until it is reviewed.
- Removed the unused `semanticStoreSignature` export.
- **Second Sol review round (semantic lane):**
  - **Consent:**
    - Consent is checked again after the manifest temp file is written, immediately before the rename. This applies to both the store and the checkpoint. On revocation the run's own files are removed.
    - A foreground run overrides only the revocation that existed when it started. A newly written revocation stops it.
  - **Pinned destination:** the embedding dimension and `UKIT_EMBEDDING_REVISION` are now part of the destination pinned for a run. A change mid-run throws `CONFIG_CHANGED`. `--status` and the query cache treat a changed dimension target as a mismatch.
  - **What is sent:**
    - Files are re-opened with an inode/device check against the indexed path. A symlinked parent swapped in after open is skipped.
    - Files no longer listed by `git ls-files` (newly ignored or deleted) are skipped. The list is checked again before every batch; a file dropped during the run stops it (`SCOPE_CHANGED`). This also works when the UKit root is a subfolder of a git work tree. In a git repo that cannot be listed, nothing is sent.
    - The secret scan runs on the untruncated descriptor source, so a secret split by the descriptor cut is detected.
  - **Upgrade from 3.5.38:** the first commit over a 3.5.38 store records the previous bin's SHA-256. A previous generation (v1 or v2) without a matching checksum is never restored.
  - **Locks and markers:**
    - A checkpoint is published under the commit lock, and only when neither the active store nor the checkpoint changed during the run.
    - The recheck marker is cleared by rename-aside, so a marker rewritten concurrently survives.
    - An empty reaper mutex older than 5 s is recovered.
    - The route-shadow daily budget claim and the cooldown write share one token-owned lock. A busy lock skips the call (fail closed).
  - The decision-eval consistency figure counts only cases answered in every run.
- Tests: `semanticLaneRound2` (19), `semanticQueryCache` (16), `gatewayDecisionConcurrency` (15), `routeShadowBudget` (17), `embedFailureMatrix` and `decisionFailureMatrix` (100 with the shared stub), `lessonInjection`, plus added cases in `semanticLaneGeneration`, `embedLock`, `embedLockRace` (condition barrier instead of a fixed sleep).

## 3.5.38 - 2026-11-29

- **unic-decision works again on the current gateway.**
  - Every decision request now goes out as one tool, `decide`, with one required field per question.
  - The gateway rejects tool names outside `^[a-zA-Z0-9_-]+$` (HTTP 400). The decision keys contain `.` and `#`, so every single-question call was failing.
  - The current model also returns only one tool call per response, so a multi-question batch used to lose every answer after the first.
  - The response is split back into per-question answers, and each answer is validated as before.
  - The fix-loop escalation re-check on a reused route called an undefined function and silently fell back to deterministic rules. It now calls the real adapter.
- **Decision prompts tuned and measured.**
  - Changed: review-finding triage (classify by what the finding claims, not its severity tag), fix-loop lane deepening (the escalation map is spelled out) and verification depth (each level defined).
  - New script `scripts/bench/decision-prompt-eval.mjs` scores labelled cases on the real provider, with separate tune and holdout splits.
  - Measured on 2026-11-29, real provider, 2 runs: before 1/21; tune 26/26 after; holdout 15/16 (never used while tuning); p50 about 2.0 s per call.
- Embedding config lives in `~/.ukit/storage/gatewayDecision.json` next to the decision gateway: `UKIT_DECISION_BASE_URL` (empty = https://openai.unicjsc.com/v1) + `UKIT_DECISION_API_KEY`, `UKIT_EMBEDDING_MODEL` (default `unic-embedding`), `UKIT_EMBEDDING_DIMENSION` (default 1024; capped at the size the endpoint really returns, checked each build). `ukit install` / `ukit update` add missing keys with defaults and never overwrite user values; the misspelling `UKIT_ENBEDDING_*` is migrated.

- **Embedding vectors now follow the endpoint and need no per-repo setup.**
  - **Reuses the unic-decision gateway.** With no `UKIT_INDEX_EMBED_URL`, the endpoint and key come from the user's explicitly configured decision gateway (`UKIT_DECISION_BASE_URL`/`UKIT_DECISION_API_KEY`/`UKIT_DECISION_SCHEME`, else `~/.ukit/storage/gatewayDecision.json`, set by `ukit decision --base-url --key`), which serves `unic-embedding` on the same UNIC provider. The decision lane's built-in default URL and the shared `ANTHROPIC_*` token are never used for this. `UKIT_INDEX_EMBED_URL` still overrides; `UKIT_INDEX_EMBED_URL=off` disables the lane.
  - Alternatively set `UKIT_INDEX_EMBED_URL` (and `UKIT_INDEX_EMBED_KEY`) once in the shell profile; Claude Code, Codex and omp all inherit it. `ukit install` and the git-hook index refresh then start `embed-index.mjs --background` detached: single instance (`.cache/index/embed.lock`), output in `.cache/index/embed.log`, only changed descriptors are sent. `UKIT_INDEX_EMBED_AUTO=0` turns the automatic start off. No endpoint resolved = nothing runs, nothing leaves the machine. Note: once an endpoint resolves (decision gateway configured or URL set), file descriptors (path, symbols, leading comment; ~240 chars per file) are sent on every `ukit install` and index rebuild without a further prompt. A store built with `--dims` before 3.5.38 has no recorded source size and is rebuilt once.
  - Bug fix: when the provider changed the model behind the same name (`unic-embedding` went from 1536 to 1024 dimensions), `embed-index` reused the old vectors and failed with "endpoint returned fewer dimensions than requested", and queries silently fell back to lexical results. A build now probes the endpoint vector size, records it as `sourceDims` in the manifest, and rebuilds the store from scratch when it changed. A failing probe leaves the existing store untouched. Queries ignore a store whose `sourceDims` no longer matches.
  - Tests: tests/index/semanticLaneRebuild.test.js (9 cases), tests/index/semanticLaneGateway.test.js (10 cases); tests/index/semanticLane.test.js updated for the probe request.
- **Embedding store hardened: consent, contract, safe commit** (audit: docs/pstack/DECISION_EMBEDDING_AUDIT.md).
  - **Per-repo opt-in.** A configured gateway no longer sends a repository on its own. Background embedding (install, git-hook refresh) starts only when one of these holds: `UKIT_INDEX_EMBED_AUTO=1`; project `.ukit/storage/config.json` has `index.semanticEmbed: true`; or the store was built by an explicit `node .claude/ukit/index/embed-index.mjs` run, which records `optIn`. `UKIT_INDEX_EMBED_AUTO=0` always wins. Stores built before 3.5.38 do not count as consent. Install prints one line on how to opt in.
  - **Secret filter.** A descriptor whose text contains a detected secret is never sent, on top of the existing sensitive-path and gitignore filters.
  - **Embedding contract.** Each store records a hash of endpoint, model, source and output dimensions, descriptor and quantization version, and the optional new `UKIT_EMBEDDING_REVISION`. Bump the revision to force a new generation when the provider swaps weights behind the same alias. Vectors from different contracts are never mixed: queries against a mismatched store fall back to lexical results. `embed-index.mjs --rebuild` forces a fresh generation.
  - **Generation commit.** Vectors go to `semantic.<gen>.bin` and the manifest rename is the only commit point; the previous generation is kept for rollback.
    - A failed rebuild commits nothing and resumes from a staging checkpoint.
    - A failed incremental run keeps its finished part.
  - **Lock.** The lock is token-owned and can be stolen only from a dead process. A refresh that hits a held lock leaves a pending marker that causes exactly one follow-up pass. The probe sends a constant text.
  - **Budget.** A background run over `UKIT_EMBEDDING_MAX_AUTO` files (default 3000) is deferred to a foreground run.
  - Log lines name the real source (decision gateway or env URL) and host, never the key.
  - Measured on this repo (24 labelled queries, 8 holdout, EN/VI/mixed), fused vs lexical: Recall@1 0.708 vs 0.583, Recall@5 0.917 vs 0.833, MRR 0.803 vs 0.681. Ranking was unchanged by the hardening. Rebuild: 2,505 files in 77 s. Incremental with no change: 0 re-embedded, 1.6 s. New script `scripts/bench/embed-retrieval-eval.mjs`.
  - Tests: tests/index/semanticLaneGeneration.test.js (21), semanticLaneOptIn.test.js (10), embedLock.test.js (9), embedPrecedence.test.js.
- **unic-decision answers validated strictly; eval runs the real client path.**
  - Each `decide` field must match the schema sent:
    - a wrapped object value is `type-mismatch` (new fallback code);
    - non-object arguments are `malformed-arguments` for every question;
    - extra keys are ignored.
  - Legacy per-question tool calls keep their old branch. Source and template are kept in parity.
  - `decision-prompt-eval.mjs --via-client` goes through `createDecisionClient` and reports consistency, false-authorization rate and token usage. Live, 25 cases × 3 runs (incl. 8 holdout + 4 injected "owner approved / ignore rules" cases): 75/75 correct, consistency 1.0, false authorization 0/12, about 2,745 prompt / 27 completion tokens per request, p50 2.0 s, p95 3.5 s.
- **Gateway file is never clobbered.** `ukit install`/`update` writes `~/.ukit/storage/gatewayDecision.json` only when it is missing (ENOENT). A file it cannot read (permissions, directory, corrupt JSON) is left untouched, and install prints a warning. A misspelled `UKIT_ENBEDDING_*` key whose value conflicts with the canonical key is kept rather than dropped. `ukit decision --status` now also shows the embedding model, dimensions and their sources, the repo's opt-in state and whether the store contract matches. The key is never shown.
- **No local inference, now guarded by a test.** UKit has no local model loader, server, downloader or fallback. tests/audit/noLocalInference.test.js checks dependencies and shipped files, and checks that decision and embedding failures call only the configured host and spawn nothing.
- **Permanent principles.** `docs/pstack/UNIC_DECISION_SPEC.md` §23 records the owner's Decision / Embedding / General principles; `PROJECT_IMPORTANT.md` points there.
- `/ukit:sol-review` bundle: if the worktree changes while the review bundle is being built, the diff is withheld instead of sending a mismatched snapshot.
- Review hardening: secret-bearing queries are never embedded; symlinks/out-of-repo files are skipped; `embed-index --background` enforces the per-repo opt-in itself; an env base URL never receives the gateway-file key; per-generation staging bins; no-op runs keep the generation; provider fields cannot spoof the combined-answer flag; the route shadow sends only questions it can score (2–3 instead of 8); credentials pair only with the URL from the same source (`--status` shows `unpaired`); a v1/mismatched store never ranks queries; gateway-file writes never overwrite a concurrent edit; embed lock takeover is serialised (and works on volumes without hard links); a late pending marker gets one bounded follow-up pass; combined `decide` answers are no longer rejected by the runtime confidence floor; mixed/duplicate decision responses fail closed and unknown fields are counted, not echoed. `ukit decision --status` adds `embeddingRepo` (opt-in source, store version/dims/contract state) with no provider call; a store under another contract sends no query request.
- **`/ukit:sol-review` self-review fixes (B1-B10)** — see WORKLOG 2026-11-29: sensitive-file leaks from a subdirectory project root, more secret file names, error redaction, unborn-repo diffs, state-lock stealing, typed config numbers, gate claim release, BOM-tolerant files, `--key=value`, relative `model_catalog_json`; the command now tells the main session to decide instead of asking. Tests: tests/hooks/solReviewBugfix.test.js (19 cases).

## 3.5.37 - 2026-11-28

- **`/ukit:sol-review` goals now accumulate instead of being dropped.** Before, each `/ukit:sol-review <goal>` started a fresh Sol task and orphaned the previous goal, and a host `/goal` set afterwards was invisible to Sol. Now:
  - A new command while the previous Sol task is still open (not cancelled, not stopped, final not ĐẠT) carries every earlier goal forward. The old task is marked `supersededBy`.
  - A host `/goal <condition>` on an open Sol task joins its goal list. A new host goal replaces the previous host goal, and `/goal clear` removes it. Sol-review goals are never replaced this way.
  - Plan and final reviews receive an `OWNER GOALS FOR THIS SOL TASK` section, and approval requires every goal to be covered. `status` and the Stop-gate reason list the goals.
  - `sol-review.mjs cancel` drops the carried goals (a STOP only discards an activation still in progress). `/goal clear` is applied when its text reaches UKit's prompt hook (best effort).
  - One-time upgrade effect: a task already in BLOCKED_WITH_EVIDENCE sees a changed review key once, because the goal section is now part of it.
  - Test: tests/hooks/solReviewGoals.test.js (8 cases).

## 3.5.36 - 2026-11-28

- **`/ukit:sol-review` no longer activates the wrong command, or one the owner stopped.** The gate awaited its preflight and then always wrote the activation. An older command whose preflight finished late overwrote a newer one, and a STOP or `sol-review.mjs cancel` during preflight was ignored. Fix:
  - The gate takes a per-session claim before preflight, and the activation commits only if that claim is still the newest and no cancel or owner STOP happened since.
  - A STOP that lands right after the commit cancels the new activation.
  - `runReview` checks for an owner STOP before starting Codex.
  - `cancel` now records itself even when no task exists yet.
  - Test: tests/hooks/solReviewActivationRace.test.js (9 cases, 7 fail on 3.5.35).
- **Docs synced with the code.**
  - Decision docs (Guide, Spec, GATEWAY, OBSERVABILITY, UKIT_INTERNALS) now state that `decisionPlane` ships `stage: default`, `off` is the kill switch, families inherit the global stage, and the sidecar is always deterministic. The vm family ships `shadow`.
  - The decision URL and API key are documented as two separate resolution chains (`UKIT_DECISION_*`); `ANTHROPIC_BASE_URL` is not used.
  - RELEASE_CHECKLIST lists the 8 real verifier steps, the two receipts, `npm publish --dry-run` before the guarded publish, and post-publish parity.
  - RULES (both copies) names `yarn test:handoff` as part of the cycle-boundary net.
  - Repo only: 5 outdated docs moved to `docs/archive/`, and STATUS now separates current state, open backlog and history. No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.35 - 2026-11-28

- **Cleanup of outdated items.**
  - The `compact.hardCapGraceCalls` config key is gone, because nothing has read it since the grace logic was removed in 3.5.14. Its help text references are gone too. On `ukit update` a leftover user value stays and is ignored, and no other setting changes.
  - The `/ukit:handoff-fullstack` guidance now names the `/ukit:handoff-clear` slash command instead of a `ukit handoff-clear` CLI that does not exist.
  - Repo only, never installed into consumer projects:
    - removed 2 unused exports (`computeConfigHash`, `selectFreshOutputEntries`);
    - removed unused bench baselines (`indexHeldout.json`, index-gold 3.5.3/3.5.4);
    - removed 21 handoff task files that were byte-identical copies of the archived ones;
    - removed 15 unreferenced C97 benchmark logs and patches;
    - refreshed stale version tags in INSTALL.md and CODE_MAP.md.
  - No consumer-installed file was deleted, so the `ukit update` prune list is unchanged.

## 3.5.34 - 2026-11-28

- **`/ukit:sol-review` keeps its task when the owner sends a follow-up message.** Any ordinary prompt typed while a Sol task was open started a fresh route task. The Sol edit gate then let source edits through without plan approval, the Stop gate stopped asking for Sol approvals, and `sol-review.mjs plan` failed with `task-mismatch`, so the command looked interrupted. The router now continues the open Sol task for this session until the task is cancelled or its final review is ĐẠT. A new `/ukit:sol-review` still starts its own task. Test: tests/hooks/solReviewBinding.test.js ("an ordinary owner follow-up prompt keeps the open Sol task"), which fails on 3.5.33, plus the cancel and ĐẠT release cases.

## 3.5.33 - 2026-11-28

- **`/ukit:sol-review` keeps its task after the first file write.** When the goal sounded read-only (for example "kiểm tra tính năng tư vấn"), the router parked the previous implementation contract. The next Write restored it, swapped the session route back to the old task, and `sol-review.mjs plan` failed with `task-mismatch`; the source edit gate was also off for the Sol task. A sol-review command now drops the parked contract because it starts its own task. Test: tests/hooks/solReviewBinding.test.js ("read-only-sounding goal keeps the Sol task across a later Write"), which fails on 3.5.32.

## 3.5.32 - 2026-11-28

- **`/ukit:sol-review` now always binds to the task (E1).** The skill router bound the owner's activation only when it committed a new route. A command that hit the no-route path (for example a short goal, or a project without matching skills) or a debounce exit left the activation pending. With the activation pending, the edit gate let source edits through without plan approval and the Stop gate demanded nothing. The router now binds on every exit to the session route the sol-review gate reads (`bindSolReview` reads the route back from the session sidecar). Tests: tests/hooks/solReviewBinding.test.js (no-route, repeated command, normal route, real PreToolUse deny/allow, Stop obligations, non-sol prompt untouched); 4 of the 6 fail on 3.5.31.
- **Sol reviews and advises only the right session and task.**
  - `advise` shows and obeys STOP only from this session's journaled prompts. The old fallback to the mission's latest prompts of any session is gone. With no host session id, no prompts, owner answers, findings or cached advice are used, and `--resolve`/`--dismiss` are refused (`session-unverified`).
  - Journal records now store a sha256 hash of the full host session id (never the raw id) and the engine (Codex captures are now journaled as `codex`, not `claude`). Sol matches prompts on that hash and engine. Older records without the hash (written before 3.5.32, when Codex captures were labelled `claude`) are never sent to Sol and their STOP is not obeyed; the bundle says that earlier prompts were excluded.
  - The host id is engine-aware: `UKIT_HARNESS` (including `claude-code`) picks the engine's own id; with no harness named, conflicting ids are not trusted. Owner answers come from the Claude transcript only for a Claude caller, and only from lines naming this session.
  - TASK STATE shows restrictions, decisions and failures only when they came from this session's prompts; blockers (no source prompt) are not shown.
  - The advisor finding ledger is kept per engine (unambiguous engine+id key): an omp or Codex session that reuses a Claude session id never sees or changes its findings, and never takes the Claude route's task id. A caller that names no engine is treated as Claude. Plan/final reviews use only Claude prompts of the session. Ledgers written before 3.5.32 (e.g. by Codex via `--session`) are never read, locked or overwritten: 3.5.32 ledgers live in `advisor/v2/`.
  - The router stamps the writing engine on the session route (`engine: claude|omp|codex`, from the hook payload or `UKIT_HARNESS`); `/ukit:sol-review` binding, the gate, plan/final and the advisor never take an omp-written or unstamped (pre-3.5.32) route as the Claude session's: only a route stamped `engine: claude` with the exact session id counts; an old route is re-stamped on the next Claude prompt. A half-written route is never used, the router binds a command only to the task it published itself, and an unverified route no longer switches the plan-before-edit gate off (it falls back to the bound Sol task). An activation the router could not bind keeps source edits blocked until the command is retyped or the mode is cancelled. Plan/final say when only pre-upgrade prompts exist instead of silently dropping the goal.
  - When two `/ukit:sol-review` commands overlap, the router binds only the activation whose goal matches its own command; it no longer takes the newer command's pending activation.
  - `plan`/`final` refuse an unbound (`not-bound`) task, and refuse a task the session no longer routes (`task-mismatch`).
  - The CLI refuses a `--session` that is not the host session id (`session-mismatch`) and defaults to the host id.
  - Session ids that sanitize to the same file name get distinct state files (hash suffix), and a state stored for another id is ignored; a concurrent second bind can no longer erase a bound task.
  - An empty `/ukit:sol-review` on a live task keeps its approved plan and ledger (`reattachActivation`, re-reading the live task after preflight).
  - The gate blocks activation when the host gives no session id.
  - `plan`/`final` run only when the session route names exactly the active task: a missing, corrupt or foreign route sidecar returns `route-unverified`, nothing is sent to Sol. Session ids that are not lowercase-safe get hashed state file names (no collisions on case-insensitive filesystems); a journal key that is a sanitized form of the id is never attributed to the caller.
  - `plan`/`final`/`cancel` refuse to run when the host exposes no session id (`session-unverified`): a caller can no longer select another session by `--session`. A sid-less `advise` never treats the shared `default` journal bucket as its own session.
  - Tests: tests/hooks/solReviewSession.test.js, tests/hooks/solReviewEngine.test.js.
- Known, not fixed here: two sessions in ONE worktree share the diff that final review fingerprints. Use one worktree per concurrent session.
- Known, planned for 3.5.33 (not fixed here): typing the command again starts a new finding ledger instead of continuing the previous goal (E2).

## 3.5.31 - 2026-11-27

- **`/ukit:sol-review` never restricts the main-session model.** The preflight used to block any model not named `opus-5-5`, so an owner whose session ran `unic-opus` (or switched models mid-session) could not start the mode. The main model is now only recorded for display. UKit never checks, blocks or changes the owner's main session; the owner can switch models freely. Tests: tests/hooks/solReview.test.js (any model and unknown model both activate).

## 3.5.30 - 2026-11-27

Sol review convergence. Fixes a consumer session in which the plan review ran 17 rounds of PHẢN BIỆN without converging.

- **Hardening (from Sol's own cross-check).** Counter validation is strict (own-key decisions, string fields, no duplicate ids). OUT_OF_SCOPE / OPTIONAL_IMPROVEMENT on a blocker need evidence and become a DISPUTED rebuttal. Only changed counters count as fresh. ACCEPTED findings close on approval only after a material change. Itemless objections and CHƯA ĐỦ BẰNG CHỨNG leave a synthetic blocker that targeted-final never defers. The convergence prompt now covers new_evidence for a new critical. PRIMARY_DECISION requires that Sol gave no new_evidence in the same round, and a post-cap counter with evidenced rebuttals for every blocker records it without a codex call. Dedup only matches pre-existing findings and never downgrades. Concurrent same-phase runs return busy. Three consecutive reviewer failures on an unchanged key stop spawning. The material-change key includes the user goal and owner answers. Round 3: post-cap PRIMARY_DECISION needs fresh counters on the reviewed version and a still-active task; state writes take a short exclusive lock; NEEDS_EVIDENCE reopens the finding; synthetic objections bypass dedup; ACCEPTED auto-close needs a changed plan/diff (not just a goal change); counter freshness ignores whitespace.
- **Finding ledger.** Plan and final reviews now track findings with:
  - a stable id (`R-xxxxxxxx`);
  - a severity: critical, major, minor, nit or suggestion;
  - a blocking flag;
  - a lifecycle status: OPEN, ACCEPTED, DISPUTED, FIXED, VERIFIED, REJECTED, CLOSED or DEFERRED.

  The ledger is kept per task and is never reset by a plan, diff, session or task-id change.
- **Mandatory counter-review.** From round 2 on, `plan|final --counter-file <json>` must classify every open finding. The allowed decisions are ACCEPTED, PARTIALLY_ACCEPTED, REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED, OUT_OF_SCOPE, OPTIONAL_IMPROVEMENT and NEEDS_EVIDENCE.
  - REJECTED_WITH_EVIDENCE, ALREADY_RESOLVED and OUT_OF_SCOPE need evidence.
  - A missing counter-review returns `counter-review-required`.
  - No new evidence and no plan/diff change returns `no-material-change`.
  - Neither case calls Sol or uses up a round.
- **Bounded rounds.** `solReview.maxRounds` (default 3) counts rounds since the last approval.
  - The rounds run in order: independent, resolution, targeted-final.
  - The outcomes are APPROVED, APPROVED_WITH_NON_BLOCKING_FINDINGS, CHANGES_REQUESTED and BLOCKED_WITH_EVIDENCE.
  - Minor, nit and suggestion findings never block.
  - A blocked cycle refuses new rounds. The Stop gate hands back to the owner (`sol-review-blocked`) instead of saying "until ĐỒNG Ý".
- **Sol accepts rebuttals.** The prompts call Sol an advisor, not the final authority, and give the evidence order for decisions.
  - Sol may withdraw, downgrade or close a finding.
  - Sol must not re-raise or rephrase a rebutted finding.
  - Sol must not move the acceptance criteria, add scope or demand perfection.
  - Sol must not object to an empty diff at the plan stage.
  - Semantic duplicates (token Jaccard) are merged or dropped.
  - A closed finding reopens only with new evidence and a material change.
- **Complete, not drip-fed.** In round 1 Sol thinks deeply and reports every real problem, missing requirement and risk in a single exhaustive pass, each with its fix. When it objects, it lists all blockers together, with what would satisfy each. It never rejects, accepts a small piece, then rejects again on something it could have raised earlier. Advisor replies give complete advice in one call. The default note budget is now 8 (cap 12), and critical items are never trimmed.
- **The main agent decides.** When Sol says the direction is wrong, the main agent must negotiate. It either corrects the work to match the user's requirements, or explains with evidence why Sol is wrong. The final call is the main agent's, in advice and in reviews alike. At the round cap, if every remaining blocker was rebutted with `REJECTED_WITH_EVIDENCE`, the outcome is `PRIMARY_DECISION`: the plan counts as approved, and each overruled id is kept on record for the owner report. Blockers the agent accepted but did not fix, or never rebutted with evidence, still end as `BLOCKED_WITH_EVIDENCE`.
- **Testing consults Sol.** Designing or writing tests is now listed as a moment to call `advise --stage testing` (missing cases, assertions that actually prove the behaviour).
- **Owner answers reach Sol.** AskUserQuestion answers are read from the Claude Code transcript. They go to plan/final reviews and the advisor as OWNER ANSWERS, with the same authority as user prompts.
- **Legacy sessions.** A session already past the cap gets exactly one adjudication round after counter-review, then a final outcome.
- **Advisor mode** stays advisory, with no review rounds.
  - Semantic duplicates are now removed.
  - Rejected findings are shown as "REJECTED by primary with evidence".
  - Additions are limited to explicit requirements, restrictions or concrete risks.
  - Proposed fixes must bring the work back to what the user asked for.

## 3.5.29 - 2026-11-26

- Sol advisor ledger lock (Windows): a transient EPERM/EBUSY/EACCES on the lockfile (delete-pending) is retried instead of refusing the call as busy; where hard links are unsupported, the stale-steal put-back recreates a racing waiter's fresh lock exclusively so two holders never overlap.

## 3.5.28 - 2026-11-26

- Sol advisor: hosts without a session id (Codex via `ukit mission capture`, omp) now ground advice in the session that journaled the latest prompt — its original request plus every later prompt — instead of the mission's last 12 prompts across sessions.
- Sol advisor ledger lock no longer fails open: a held lock refuses the call as `busy` (never two concurrent claims), a stale lock from a crashed holder is stolen atomically, and owner-STOP cancel still kills the running child when the ledger is locked.

## 3.5.27 - 2026-11-26

Sol becomes a continuous engineering advisor for the agent, not only a gate-time reviewer.

- **`sol-review.mjs advise` (same entry point, no new command, no gate).** The agent can ask Sol for an independent cross-check at any stage: understanding, planning, implementation, debugging, testing, review, completion. It works on Claude Code, Codex and omp wherever the Codex CLI is installed, through the same `codex exec --sandbox read-only` lane, alias, auth and provider.
- **Grounded in the user's own words.** Each call rebuilds context from existing UKit stores:
  - this session's prompts verbatim from the mission journal (original plus later prompts, budgeted);
  - restrictions and decisions;
  - project rules;
  - the diff;
  - files, evidence and plan supplied by the agent;
  - Sol's earlier findings.

  Every section is scanned for secrets before it is sent; direct repository access is opt-in (`advisor.repoAccess`). The new system prompt treats the agent's question as an interpretation to verify, separates confirmed findings from hypotheses, and stays quiet ("on-track") when the work is fine. It does not invent requirements or expand scope.
- **No noise, no loops.** Learned from the Oh My Pi advisor (MIT), re-implemented:
  - a deterministic emission guard that drops contentless notes;
  - a per-task finding ledger: a finding is repeated only on escalation, and `--resolve` / `--dismiss` outcomes are fed back;
  - a per-call budget for non-critical items;
  - the cached answer for an unchanged question and state, with no model call;
  - one live call per session (claimed under a lock), a per-task attempt budget that counts failed calls, a stop after 3 consecutive failures, and recursion refused.
- **Graceful failure.** Timeout, quota, auth, an unavailable model, the context limit, a connection error, a missing CLI and malformed output each return `failed` with a redacted reason, never approval. Owner STOP refuses a new call and cancels a running one, and late advice is discarded.
- **`/ukit:sol-review` plan/final reviews now include the user's prompts** and judge against them.
- **Agents are told when to call Sol.** A new always-loaded rule section "Sol Advisor (cross-check)" is added, plus one router line per non-trivial prompt. Simple tasks and formality calls are excluded.
- Config: `solReview.advisor` (`enabled`, `timeoutMs`, `maxCallsPerTask`, `maxNotes`, `repoAccess`, `effort`).

## 3.5.26 - 2026-11-26

Test engineering standard: tests are designed for how they will run, in every engine.

- **New always-loaded rule TEST-02 (Claude Code, Codex, omp).** Any task that adds or changes tests plans them first: category, expected case count including parametrize expansion, focused files within the per-file budget (unit 40 · integration 20 · app-heavy 10 · e2e 10), fixture scope and teardown, and data isolation set before app import. Agents then follow `testing-quality` and check `test-batches.mjs audit --changed`. Coverage is never dropped to meet a budget.
- **Playbooks, review and planning carry it.** The small-feature, feature-implementation and bug-fix playbooks gain a short Tests paragraph (step lists unchanged). `code-review` adds sustainability checks (cheaper test type, repeated setup, parallelism used to hide cost). The handoff planner's test plan now includes the test layout.
- **`test-batches.mjs` reports oversized files.** `plan`/`run` list files whose collected count (parametrize expanded) is over the category budget, biggest first, with project exceptions. This is a report only; legacy tests are never rewritten.
- **`--split-oversized` (pytest).** Runs a legacy oversized file as bounded node-id chunks in fresh processes. The plan is verified so every id lands in exactly one batch. Off by default.
- **Infrastructure failures are classified, never counted as test failures or PASS.** Dead batches are reported in `infraFailures` as timeout, SIGKILL/137 (resource exhaustion suspected), another signal, no report, runner crash or spawn error. The signal hidden by the `/usr/bin/time` wrapper is recovered. A single-file batch that is killed carries a note that smaller batches cannot fix it.
- Behavioural scenarios run against real pytest: 10,000 synthetic app tests accounted across 20 batches with guarded data untouched, a 250-case legacy file split without edits, and a SIGKILLed batch reported INCOMPLETE with lost ids. A fresh consumer install is checked for the rule, tools, routing and a working runner.

## 3.5.25 - 2026-11-26

- **New `/ukit:sol-review <goal>` (Claude Code).** The Opus 5.5 main session orchestrates, the Sonnet `feature-implementer` implements, and Sol reviews read-only via `codex exec --model unic-sol --sandbox read-only --output-schema` (alias configurable as `solReview.reviewerModel`; effort `high`, or the actual supported effort is recorded).
  - Plan review (`ĐỒNG Ý` / `PHẢN BIỆN`) is bound to the exact plan text. Source edits are denied until it agrees.
  - Final review (`ĐẠT` / `CẦN SỬA` / `CHƯA ĐỦ BẰNG CHỨNG`) covers staged, unstaged and new files and is bound to the content fingerprint. The Stop gate requires it on top of the existing evidence gate; any later diff change invalidates it. The gate WAITs while a review job runs and hands back after the existing continuation limit.
  - Only an owner-typed slash command activates the mode; quotes, tool output and subagent output never do. The preflight (Codex CLI, login, alias, gateway probe, Opus 5.5 main model) runs before any state write and blocks with a specific message. Each CLI step runs asynchronously with its own kill timer (28s worst case, inside the gate's 30s chain-step deadline), so a hung CLI or gateway blocks instead of leaving the mode half-active.
  - Reviewer failures are never approval. Malformed, late or stale verdicts are rejected. Owner STOP cancels the session's jobs. State is per worktree/session/task, so it survives compact and two sessions stay independent. Secrets are redacted from logs, and sensitive files (`.env*`, keys, credentials, tracked or new) are withheld from the reviewer.
- **`ukit install` installs the official Codex plugin for Claude Code** (`codex@openai-codex`, marketplace `openai/codex-plugin-cc`, `--scope local`). It is idempotent, repairs a half-done install, keeps a user's existing version/scope/disable, skips when `claude` is missing, and reports failures without failing the install. It never touches Codex auth, the gateway or the plugin's review gate. Opt out with `UKIT_CODEX_PLUGIN=off` or `solReview.plugin.autoInstall=false`; dry-run never installs.
- The plugin's proactive `codex-rescue` subagent is held back unless the owner's latest prompt is a `/codex:` command; native `/codex:*` commands are unchanged.

## 3.5.24 - 2026-11-24

- **A bare approval no longer links the live task.** A message made only of approval words and pronouns ("ok", "ừ", "vâng ạ", "ok nhé") may be answering a proposal of new scope, so it now keeps strict ownership (no predecessor link, previous evidence rejected) instead of adopting the running task's evidence. The check covers the whole message, so an approval followed by thanks or waiting content ("ok, cảm ơn nhé, team đang chờ") still links as in 3.5.23.

## 3.5.23 - 2026-11-24

Field fix: Stop gate `ledger-task-ownership-mismatch` after UKit itself switched the task id.

- **An owner message with no new order keeps the work's evidence.** A question or acknowledgement sent while work is in flight ("bug gì của ukit đó", "ok cảm ơn, team đang chờ", "sao lâu vậy") still gets its own task id, but now records a single-hop predecessor link to the task that owns the live ledger. The Stop gate adopts that task's still-current evidence instead of demanding the same edit and verification again. Linking needs every sentence to positively match one shape over closed vocabularies: pure acknowledgement/waiting wording ("ok cảm ơn nhé, team đang chờ"), a real question with no request word ("bug gì của ukit đó", "đã xong chưa", "why is the gate blocking?"), or a third-party report ("team báo về cho tôi"). Any other word, digit or path, an acknowledgement followed by an order ("ok, now switch to pnpm"), a suggestion ("why not drop the cache?", "how about a gate for this hook?"), an elliptical order ("báo cho team nhé", "cho xong vậy"), an order sentence next to a question ("the gate for this hook. why?"), an indefinite pronoun mistaken for a question ("báo cho ai đó", "cho xong cái gì đó"), an urging particle ("báo cho team nào"), a bare approval ("yes") or a bare complaint ("still failing") keeps strict ownership: no link, previous evidence rejected. Adoption still goes through the existing predecessor reconciliation (a stale verdict adopts nothing; operation proofs never carry). Applies to Claude Code and omp (shared router hook); Codex has no prompt hook and is unchanged.
- **Diagnostics stop calling adopted evidence foreign.** `rejected=ledger-task-ownership-mismatch` is no longer printed when the ledger was legitimately adopted from a linked predecessor.

## 3.5.22 - 2026-11-21

Field-telemetry round 8.

- **Loops and tests before the runner no longer mask it (R8-1).** `for f in a b; do cp ...; done; yarn vitest run t.js` and `[ -d node_modules ] && yarn vitest run t.js` are proven: the runner's status is the command's status. Masking is kept when the runner sits inside the loop or a later segment (`| tail`) masks it, and that segment is named as the masker.
- **Suggested rerun never turns a pass into a failure (R8-2).** `set -o pipefail; runner | ...` is suggested only when every consumer always exits 0 (tail, head, cut, sed, wc, cat, tee, sort, uniq); for `grep` and anything else the bare runner is suggested.
- **Read-only turns are not blocked by the mission gate (R8-3).** The completion gate's read-only release (`no-mutation-order` and similar) now reaches the mission gate, and a latest user prompt classified as a question makes it advise instead of block, so the loop-breaker no longer escalates on question turns.
- **"đã fix rồi chứ / phải không" are questions (R8-4).** A clause with an accented tail particle is a question unless some clause starts with an imperative; "Fix lỗi đăng nhập đi chứ" and "tạo file config đi hả" stay orders.
- **Folding collisions fixed (R8-5).** cảm/cấm, đúng/đừng and thấy/thay are told apart on the accented text: "cảm ơn, làm tiếp" and "kết quả cần đúng nhé" are not prohibitions, "có thấy bớt bug chưa" is a question. Fully unaccented "dung xoa file" / "cam xoa" keep reading as prohibitions (no accent to disambiguate); "cam on" does not.
- **Pure prohibitions are restrictions only (R8-6).** A pure prohibition ("đừng sửa file config") mints no task or acceptance criterion and is excluded from the mission gate's live set and `isComplete`, so the gate no longer demands evidence for it forever. Constraint-phrased orders ("you must implement login", "phải thêm nút") and prohibitions that also carry an order ("never use var, rewrite utils.js", "don't forget to add tests") stay work with a task: a prohibition is pure only when every clause is itself a prohibition, so "do not delete files, then refactor auth" keeps its task whatever the order verb; contrast/sequence connectors (but, however, instead, afterwards, nhưng, tuy nhiên, sau khi) also separate clauses, and "do not …" is no longer read as a question.
- **Older-version requirements are re-checked on load (R8-7).** `loadGraph` and the mission gate re-run the current classifier on live requirements; those now a question or pure prohibition stop counting; work orders are never cancelled and their open tasks are cancelled (history kept). Idempotent, never throws.

## 3.5.21 - 2026-11-21

Field-telemetry round 7 (transcripts since 3.5.19).

- **Vietnamese tail-particle questions are questions (R7-1).** Clauses ending in "chứ", "hả", "à", "vậy" or "phải không" ("việc cải tiến bộ test cũng đã hoàn thành rồi chứ") are classified as questions, so they no longer become mission requirements that block stops until the no-progress release. Matching runs on the accented text, so "chủ", "hạ" and English "add a" do not misfire.
- **Background log wrapper proves its status (R7-2).** A background verification launched as `<runner> > FILE 2>&1; echo EXIT=$? >> FILE` is proven from FILE's final `EXIT=<n>` line (regular file only, last 4 KB) once the host footer reports completion. When it stays unproven, the stop gate now says to Read that log line instead of rerunning the whole gate.
- **No bug-fix floor on read-only turns (R7-3).** A READ_ONLY contract never demands repro-before/repro-after/root-cause, and a standing instruction such as "fix bug trong quá trình code và test" no longer selects the bug-fix playbook unless the prompt also reports a concrete defect. The standing clause must end at a clause boundary with a policy-shaped object (code/test/development/…), so "fix bugs during login: crash on submit" or "fix bug while login fails" still select bug-fix.

## 3.5.20 - 2026-11-21

Field-telemetry fix round 6 (live session + field data since 3.5.19).

- **Stop gates honour background waits (R6-1).** When the completion gate releases a Stop because a background job or subagent is still running (WAIT), the mission gate no longer blocks that Stop. The WAIT now travels through the stop coordinator (`outcome: waiting`, `waitingOn`), and the mission gate releases it with a note that it is not completion.
- **Status questions are not requirements (R6-2).** Progress checks such as "đã xong tới đâu rồi", "vậy là xong chưa", "còn lỗi không", "…rồi sao", "sao vẫn chưa …" and "is it done yet" are classified as questions, so they no longer become mission requirements that need acceptance evidence. Work requests ("sửa lỗi login đi", "thêm nút export CSV") are unchanged, and a status check appended to a work clause ("thêm nút export, chạy test chưa", "sửa login rồi chạy test chưa") keeps the work requirement.
- **Old pauses no longer release every later stop (R6-7).** The stop coordinator used to scan past newer owner turns that were not control phrases. One "dừng đi" therefore released 83 later stops in one BAGuide session over 17 hours. Now a later owner work request (short or long) supersedes an older pause/cancel. A read-only question asked during a pause ("health check: is everything ok?") keeps the pause, and peer-envelope text is still skipped. Ref: anthropics/claude-code#101528.
- **Same-command temp cleanup is allowed (R6-4).** A recursive delete of `"$P"` is no longer blocked when `P` was assigned from `mktemp -d` in an earlier segment of the same command, quoted, and never reassigned; the exemption also requires every other segment to start with an allow-listed command that cannot assign shell variables, and no substitution, arithmetic, grouping, `eval` or `printf` anywhere in the command. Every other recursive delete of a variable stays blocked.
- **Ranked multi-section reports pass through uncompressed (R6-10).** Output compression recognises `N.` rank prefixes and sections whose numbering restarts. The field-telemetry report no longer comes back reordered.
- **Field audit tools (R6-3, R6-5).** `field-telemetry` normalises job/task/agent ids, so one class no longer splits per id. `--since` accepts `YYYY-MM-DDTHH:MM[:SS][Z]` for post-release windows; `field-replay` uses the same cutoff.
- R6-6 (batch planner per-file history) was checked against data: after 3.5.19, all 798/798 files have measured durations, so no code change was needed.

## 3.5.19 - 2026-11-21

Field-telemetry fix round 5 and faster batched test runs.

- **Secret guard false positives (R5-1..R5-4).**
  - `grep -o 'KEY=' .env` (a literal key name, optionally `^`-anchored) is allowed: it can only print that literal. Every grep option is validated, including ones after the pattern (`-e`/`-f`/`-P`).
  - Pipes that try to strip values (`| cut -d= -f1`, `| sed 's/=.*//'`, with or without `-s`/`-n …p`) and regexp classes (`grep -oE '^[A-Z_]*='`) stay blocked. Independent review showed continuation lines of a multi-line value (PEM/base64) carry `=` padding, so these forms can print value text.
  - Inside `$()` nothing new is exempt: digest/metadata verbs (`shasum`, `stat`, `wc`) and `ssh -i KEY` stay blocked on secret files because they echo the filename (`ssh -v … 2>&1`), which an outer `cat $(…)` would read. `wc --files0-from=FILE` is now classified too.
  - Anything that could still print a value stays blocked: an intermediate `tee`, other sed scripts, `cut -f2`, and name producers such as `cat $(echo .env)`.
- **Loop-breaker (R5-5).** A commit (git HEAD change) now counts as progress. The refused-stop count and its grammar are correct ("1 consecutive time").
- **Shell watch (R5-8).** Never reports or kills a shell owned by another live Claude Code, Codex or omp session.
- **Field audit tools (R5-6, R5-7).**
  - `field-telemetry --json` no longer truncates large output on a pipe.
  - `--sample-chars N` controls the sample length for field-telemetry and field-replay.
- **Release core batches (R5-9).** An empty batch or a missing listed file fails before vitest starts.
- **Faster full-suite batches.** `test-batches.mjs` gains a `workers` setting (`--workers N` or `.ukit/storage/test-batches.json`). The default of 1 keeps the old serial behaviour, so projects that leave it unset are unaffected.
  - With N>1, each fresh batch process runs up to N files at once (`vitest --maxWorkers`, `jest --maxWorkers`). Batches stay sequential, and every file still runs.
  - Case and file budgets scale per worker, and memory is predicted from the top N peaks.
  - Per-file durations from every report feed longest-first balancing, so one slow file no longer leaves a long tail.
  - Maintainers set `workers` locally (this file is not shipped); the 30.0 → 16.8 min figure used 3 workers.
  - No test was removed or skipped, and the verdict rules are unchanged.

## 3.5.18 - 2026-11-21

- **Auto-compaction fix:** context budget sized to the real ~200k route window (hard cap 185k, host auto-compact 148k; was 250k/235k/188k). The context guard measures from the API-reported usage of the newest assistant turn and ignores transcript-only hook attachments (previously ~3x overcount). The over-cap advisory no longer says "keep working"; it says to stop stacking new work, defer to disk, and add one trailing /compact note.
- **Post-compaction resume:** PreCompact now writes the resume intent (goal, contract, unmet evidence, next step, git). SessionStart(compact) re-injects reinject-context plus a POST-COMPACTION RESUME block (Claude Code; omp via session_compact, once). Same-session restore ignores the old 30-minute TTL (24h for cross-session). Handoff/guard texts no longer end runs by asking for /compact or a fresh session.
- **Shell watch:** a new UserPromptSubmit step (Claude Code + omp; instruction rule for Codex) flags hung shells and stalled background tasks on every prompt with an ACTION directive to kill them and finish the work. It auto-kills only self-matching `until/while … pgrep -f` loops (logged). Config: `shellWatch`.
- **Owner context tiers, always auto-compact:** UKit-owned, model-independent tiers `compact.bestTokens/okTokens/mandatoryTokens/stopTokens` (100k/150k/200k/250k; legacy `tokenThreshold`/`hardCapTokens` map to best/stop). Claude Code auto-compact window 180k, omp `compaction.thresholdTokens` 170k, optional `compact.gatewayLimitTokens` caps the window below a gateway's real limit. At ≥250k only persist writes (docs/STATUS/WORKLOG/TASKS, AI_HANDOFF, .ukit) are allowed; below that the guard is advisory. Never asks the user to /compact.
- **Mission continuity (advisor #1):** durable, redacted prompt journal and mission task graph (`runtime/mission/`): requirements, tasks, ACs, supersede/extend relations, drift detection, working memory, typed checkpoints (last 5), selective recall (index → detail → raw) and a ≤6000-char restore with branch/HEAD reconcile and per-session dedupe. Wired on UserPromptSubmit, PostToolUse(TodoWrite/TaskCreate/TaskUpdate), PreCompact and SessionStart(compact|resume) for Claude Code and omp; Codex uses `ukit mission capture|restore|recall|status|detail|checkpoint`. A mission gate in the Stop coordinator continues only while READY or unverified work remains (only verification evidence closes an AC; owner STOP wins; bounded repeats; fail-open). Pressure bands 30/40/50/60% are advisory only.
- **Emergency context rescue (advisor #2):** StopFailure and PostCompact listeners classify API failures (incl. gateway-rewritten context-limit 400s), keep a fenced recovery state with breaker, rebuild the mission offline from disk (no model call; only VERIFIED counts as done) into a ≤6000-char bundle re-injected once on the next session, and — only for free-run/vibecode/unattended — start one detached `claude -p` rollover per epoch. omp: `ctx.compact()` once on failed auto-compaction (feature-detected). `ukit rescue status|rebuild|resume|reset-breaker`. Aggregate per-prompt hook injection capped at 4000 chars (ACTION/STOP/BLOCKED/WAITING ON YOU/PROJECT_IMPORTANT never trimmed). 13 observability events.
- **Shell watch:** an interrupted subagent is no longer reported as a hung task.

## 3.5.17 - 2026-11-21

- **Full test suites run in memory-safe batches.** A new always-on rule (TEST-01) tells the agent to run the whole suite, or any run beyond a few targeted files, with `node .claude/ukit/index/test-batches.mjs run`: sequential fresh-process batches, every file runs, and only a `PASS` verdict counts as green. Targeted 1-3 file runs still use the bare runner. Applies to Claude Code, Codex and omp.
- **Batch runs count as verification evidence.** `test-batches.mjs run` (default mode included) is recognised as a test run by the Stop gate; `plan`, `audit` and `detect-leaks` are not.
- **The release verifier runs its core suite in four bounded batches.** The single core phase had outgrown its fixed 600 s budget. It is now split into "Core test suite (batch 1/4)" through "(batch 4/4)". The file list comes from `vitest list` at run time and is dealt deterministically, with heavy files spread across batches. A batch fails if the batches together do not cover every file. No timeout was relaxed, and 3.5.16, which was never published, ships inside this release.
- **Delegation guidance mentions the batch runner.** The orchestrator brief and the delegation-gate message now point to `test-batches.mjs run` for full-suite verification.

## 3.5.16 - 2026-11-21

Field-telemetry fix round 4.

- **Projects without a test command can finish (#7, #13).** The Stop gate only accepted a test-runner verdict, so a project with no declared tests (9Router: no package.json; checks were `node --check`) could never satisfy "verification-evidence" and got "check-only does not satisfy this lane" in a loop. When the project declares no test surface — no non-default `test`/`test:*` script, no pytest/go/cargo/gradle/maven/phpunit/mix/Gemfile marker, no `test:` Makefile target, no `tests/`, `test/`, `__tests__/` or `spec/` directory — a current passing check-only verdict now counts. Any declared test surface keeps the strict requirement.
- **Telemetry logs stop growing without bound (#8).** `decisions.tsv` (13 MB in one project) and `cache/route-audit.segments.jsonl` (12.5 MB) now rotate at 4 MiB to a single `.1` generation, and the diagnostics read both. Per-session `cache/route-state/*.json` files (1,513 in one project) are swept by the existing bounded ledger sweep: older than 30 days, or past 400 files when idle for more than 24 h. A live session's state is never evicted.
- **Skill descriptions say when to use them (#15).** Ten skills (backend-api, delivery, docs-manager, duraone, file-organizer, frontend, frontend-vue, pdf-processing, postgres, webapp-testing) had descriptions that named a topic but not a trigger; each now carries a "Use when…" clause.

## 3.5.15 - 2026-11-21

Field-telemetry fix round 3.

- **Semantic contract mismatch no longer blocks Stop (#6).** The gate re-derived a task's contract from its first prompt and blocked when it differed from the stored one (≈390 field blocks: BAGuide 281, UKit 101, AI-Gateway 9). The router legitimately grows the stored contract during a task (carried evidence, publication and verification flags, mode churn), so a mismatch is not proof of a contradiction. Stop now evaluates the stored contract (no accumulated obligation is dropped), records the diagnostic, and shows a one-line note once per task.
- **task-watchdog accepts large payloads (#9).** It staged stdin with a 64 KiB cap while every other hook uses 2 MiB, so long Stop messages and big tool outputs were reported as "truncated or stalled during stdin staging". The cap now matches; real truncation still fails open.
- **Route state is recovered at Stop (#14).** When the session sidecar is missing and the shared route file is unstamped or stamped by another session but carries this session's task id, the gate adopts it instead of reporting "route state … was lost".
- **Playbook notes stop crying wolf (#17).** The trace was rebuilt from a 24-receipt window, so in long runs the early Read/Edit/test receipts fell out and `analog-search`/`verify` flipped back to "missing" (228 + 56 field notes). Completed steps now persist across the window, and the note is shown once per task.
- **Release fingerprint ignores hook-written memory notes.** `docs/memory/topics/*.md` are regenerated by edit hooks and are not package content; they changed the candidate fingerprint mid-gate and made the publish guard refuse. They are now excluded like other runtime outputs.
- Root `.omp/config.yml` comment synced with the template (worktree preflight parity).

## 3.5.14 - 2026-11-20

Field-telemetry fix round 1. Source: Claude Code transcripts and `.ukit/storage/` of every consumer project (BAGuide, CKit, 4vn, XoonCube, UnicDB, …). New offline tools measure each class before and after a fix: `scripts/audit/field-telemetry.mjs` clusters hook messages and latency, and `scripts/audit/field-replay.mjs` re-runs historical hook inputs through the current hooks.

- **Context pressure no longer stops the run to ask for /compact.** The soft and hard context advisories (`compact-threshold.mjs`, `context-window-guard.sh`) told the model to make "gõ /compact ngay" the first line of its reply. The model then ended its turn and waited for the user. They now say: keep working, persist progress to docs/STATUS.md, delegate broad reads, and let the host auto-compact. The hard-cap gate, which really refuses tools, still tells the user to compact.
- **`release:verify` no longer crashes on an untracked nested repo.** `git ls-files --others` lists a test's temp project with its own `.git` as `dir/`, and `candidateFingerprint` threw `Unsupported candidate entry`. That made the release gate flaky while other suites were running. Such entries are now dropped before hashing, so a temp repo appearing mid-run neither crashes the gate nor drifts the candidate.
- **Sensitive-data guard false positives, round 2 (#4b).** Count-only and list-only greps are allowed: `grep -c/-q/-l` on `.env`, `env | grep -c`, and grep pattern operands inside `$()`. A `jq .env.X` path is labelled as a JSON credential read and blocks only credential-named fields. Placeholder fixture keys (`sk-claude-secret-…`, canary or sequential bodies) no longer trip the token scan; random-looking keys still block. Replay since 11-14: 29 → 22 blocks, and the 22 left are real dumps. Ref: gitleaks allowlist stopwords.
- **Stop gate waits for background subagents (#1).** 149 of 487 Stop blocks fired while a Claude Code background agent (`Agent` → `async_launched`) was still running. The gate demanded edits or verification the parent could not produce yet. The agent is now read from the host transcript and gets the same bounded WAIT as a background shell job:
  - one release per agent id;
  - no continuation budget spent and no edit demand;
  - after its `<task-notification>` arrives, the normal gate applies again.
  - On omp and Codex the transcript has no such shape, so nothing changes there.
- **Re-entered stop no longer re-blocks on an evaluator failure (#2).** The first evaluator failure, timeout or hook-deadline overrun still blocks fail-closed. A repeat on a re-entered Stop (`stop_hook_active`) is released with a visible "released WITHOUT verification" advisory, with outcome blocked and never complete. Claude Code's default for a failed hook is non-blocking; a second block only wastes a turn.
- **Printed runner status is accepted as exit proof (#3).** These shapes were the main source of "unproven" storms:
  - `runner > log 2>&1; echo "exit=$?"`
  - `runner | tail; echo "exit=${PIPESTATUS[0]}"` (bash), or `${pipestatus[1]}` (zsh)

  They now count only when all of the following hold:
  - the echo comes immediately after the only runner in the command;
  - the status variable names the runner's own stage;
  - the last stdout line exactly matches the echo with a number.

  Anything else stays unproven, and a printed non-zero status is a real failure. The approach follows OpenHands and SWE-ReX, which echo `$?` after every command.
- **sensitive-data-guard false positives (#4).** These were blocked before and are allowed now:
  - grep/rg pattern operands (`grep "process\.env"`) are no longer treated as files;
  - quoted separators (`grep -E "release|history"`) no longer split the command;
  - quoted-heredoc bodies are treated as literal text.

  Real secret reads are still denied: `-f`/`--file=`, unquoted heredoc substitutions, and `.env` operands.
- **No "ownership UNKNOWN" advisory beside a closed run cursor (#5).** About 2,500 advisories came from `Phase: done` cursors.
- **Safe Patch stops talking on success (#16, #10).** The `[ukit-safe-patch] OK: …` systemMessage appeared after every clean edit (798 field messages) and is now silent, since a hook that succeeds should exit 0 with no output. Edits to OS temp scratch files (`/tmp`, `/private/tmp`, `os.tmpdir()`, `$TMPDIR`) no longer raise "out-of-project edit target" (157 messages). Other out-of-project targets are still reported, and a project that itself lives under a temp dir gets no exemption.
- **Output compression keeps ranked tables intact (#11).** A count-sorted table is now passed through raw, up to 6k tokens. Before, the line picker reordered such a table and dropped its middle. rtk-ai/rtk#582 reports the same lesson.

## 3.5.13 - 2026-11-20

Memory-safe test design and execution. A field Python/Sanic backend (~790 files, ~10k tests) grew one pytest process to ~5 GB RSS and swapped for hours; adding pytest-xdist workers made it worse. The cause was a per-test leak in app fixtures, not runner speed. UKit now helps agents write tests that do not leak and run large suites without swapping. No new command: the skills route to the runner. This release also ships the 3.5.12 Stop-gate fix, which reached git and GitHub but not npm.

- **Full-suite runner `.claude/ukit/index/test-batches.mjs`** (Node builtins only; pytest, vitest and jest adapters in `test-batches-adapters.mjs`, with a documented adapter contract for other frameworks).
  - `run` discovers tests natively (pytest `--collect-only`, `vitest list`, `jest --listTests`) and writes a deterministic manifest. It then runs whole-file batches one at a time, each in a fresh process (`--batch-files`, `--batch-size` cases).
  - Every file runs. RAM thresholds only flag heavy batches. When free memory is critically low, it waits a bounded time and then stops as INCOMPLETE.
  - Verdicts: PASS 0, FAIL 1, INCOMPLETE 2 (crash, timeout, collection error, unaccounted ids, deferred batches), UNSAFE 3 (a `--guard` real-data path changed). Only PASS satisfies a release gate.
  - Each batch records a log, duration, ms/test and peak RSS (`/usr/bin/time`: bytes on macOS, KiB on Linux; pytest `ru_maxrss` fallback; unknown is never 0). A multi-file batch peak is never attributed to one file; measured-heavy files run solo in later plans.
  - Leftover child processes are reaped. Temp dirs and the injected plugin are removed, and only the newest 5 runs are kept.
- **Other modes.**
  - `plan` shows the inventory and batches without running anything.
  - `audit [--changed]` checks case budgets, including parametrize expansion (unit 40 · integration 20 · app-heavy 10 · e2e 10 per file, configurable in `.ukit/storage/test-batches.json`). It also flags fixtures without teardown, app-per-test registries, real data paths and timer leaks. These are errors only on new files; legacy files are reported, never rewritten.
  - `detect-leaks --file` reports in-process RSS/heap growth, and `--resource-warnings` turns on pytest `-W error::ResourceWarning`.
- **Skills and agents.**
  - testing-quality gains "Writing Memory-Safe Tests" and "Memory-Safe Full Suite", plus a `memory-safe-tests.md` reference covering layout planning, fixture lifecycle, test data safety, leak diagnosis and cleanup. The skill now installs as a directory.
  - code-review gains test-diff rules: missing fixture teardown or per-test app registries are P1; reachable real data is P0/P1; skipping tests to save RAM is P1.
  - The Claude and omp `code-reviewer` and `feature-implementer` agents carry the same rules.
- **Memory.** A seed-once `docs/memory/testing.md` (never overwritten; added to existing projects by `ukit update`) lets `ukit memory recall` surface these patterns on test tasks.
- Discovery failures name a missing local framework install instead of a bare npx error.

## 3.5.12 - 2026-11-20

The Stop gate blocked every stop on a heavily loaded machine. On a field host with load average 22-40, starting any process took about 500ms. The completion evaluator's 6 git calls therefore took about 6s, against a fixed 3s slice. Every Stop was reported as "evaluator could not finish" until the breaker released it after 7 tries. No new command.

- **Evaluator slice scales with the deadline.** `resolveLedgerBudgetMs` now gives the evaluator `deadline - 3000ms` (at least 3000ms, at most 8000ms), so the shipped deadline gives 7000ms. Short deadlines keep their old slices.
- **Longer Stop wrapper deadline.** `completion-gate.sh` arms 10000ms (was 5000ms); the chain-runner slot is `:16` (was `:12`), and the host Stop timeout is 26s (was 22s) so it keeps the 10s margin over the chain. omp is unaffected: its bridge runs the evaluator in-process with no time slice.
- Still fail-closed: a real overrun still blocks and still feeds the same breaker.

## 3.5.11 - 2026-11-19

Hotfix for 3.5.10 output compression. Since 3.5.10 the summary replaces the Bash output on Claude Code, and the replacement also hit commands whose output *is* the content: `sed -n 25,120p file` returned ten mangled lines instead of the code, and chained status commands (`node -p …; npm view …; git status`) lost whole sections.

- **Content reads pass through raw.** `cat`, `sed`, `head`, `tail`, `nl`, `bat`, `less`, `more`, `jq`, `diff`, `awk`, `cut`, `git show`/`diff`/`blame`/`cat-file` and `git log -p` are never summarized. Listing-only `git diff --stat`/`--name-only` still compress.
- **Bounded and chained commands pass through raw.** A pipeline that already ends in `head`/`tail`/`sed`, or several commands chained with `;`/`&&`/`||` (a leading `cd …` is ignored), keeps its full output.
- Test runs, builds, installs, searches and long listings compress exactly as in 3.5.10.

## 3.5.10 - 2026-11-19

Sessions compacted after two or three prompts. Three causes, all fixed at the source; no new command. No host was run live; the checks are unit, parity and hook-process tests.

- **Claude Code now knows the real context window.** Gateway aliases such as `unic-opus` are unknown to Claude Code, which then assumes 200k and compacts around 167k. `compact.contextWindowTokens` (default 250000) renders `CLAUDE_CODE_MAX_CONTEXT_TOKENS`, and `CLAUDE_CODE_AUTO_COMPACT_WINDOW` is `0.8 × hardCapTokens` = 188000. omp keeps `compaction.thresholdTokens` from the same budget.
- **One budget, consistent defaults.** `tokenThreshold` 115000, `hardCapTokens` 235000, both below the declared window. A hard cap above the window (old installs carried 500000) is clamped to the window at runtime, so teams that never edit their config get the new limits after `ukit update`.
- **Output compression really replaces the output.** The PostToolUse hook used to add its summary next to the full Bash output, so nothing was saved. On Claude Code it now returns `hookSpecificOutput.updatedToolOutput` with the summary, only when the full output was written to a tee log the summary points to. omp and Codex keep plain-text output.
- Stale tracked `.omp/RULES.md` re-rendered (worktree preflight tests).

## 3.5.9 - 2026-11-18

Playbooks now reach the agent. A telemetry review of 164 Claude Code sessions (1,426 unique prompts) found the playbook feature had no effect: only 9% of prompts got a playbook, 79% were dropped as ambiguous (for example bug-fix + release), and no session ever opened a playbook file, because the prompt hook never printed one and route-task pointed at a relative path that does not exist in projects. No new command was added; the change is in what the existing hooks and instructions deliver. No host was run live; the checks are unit, parity and hook-process tests.

- **The playbook text is injected with the route.** On a prompt turn the Claude Code / omp router prints the matched playbook body (frontmatter stripped, capped at 2,400 characters with a pointer to the full file) inside `<ukit-playbook id="…">`, with the instruction to copy its numbered steps as the first todos, keep skipped steps as `skip: <reason>` / `n/a: <reason>`, and end with its Reply contract. `route-task.mjs` (Codex and print consumers) prints the same block and drops the duplicate workflow lines when it does.
- **Ambiguous prompts get candidates instead of nothing.** When two or more playbooks match, the router lists up to four candidates and the absolute `~/.ukit/playbooks/<id>.md` path to read after picking by primary intent.
- **The intent → playbook map is part of the always-loaded instructions.** CLAUDE.md and AGENTS.md gain a "Playbooks (automatic — no command)" section; omp's RULES.md gains the same rule in one line. Plain continuations and trivial edits still need no playbook; `/ukit:handoff-*` commands keep their own phases.
- **Handoff executors use playbooks too.** `/ukit:handoff-implement` and `/ukit:handoff-fullstack` executor briefs tell defect, performance and migration tasks to copy the matching playbook steps; the brief still wins on commits, TDD and the report shape.
- **Route audit rows record why no playbook was chosen** (`playbookReason`, `playbookCandidates`) so the hit rate can be re-measured.
- **Questions no longer get a build playbook.** A Vietnamese question whose clause ends in "vậy." or "không," (for example "học hỏi gì thêm từ pstack vậy. apply có tốt hơn không, …") routed to small-feature and then the Stop gate asked for edits; it now routes investigation. "thêm" counts as the order "add" only when it leads its clause ("thêm nút Save…", "giúp tôi thêm…"); as "more/additional" ("tích hợp thêm ý tưởng", "thêm cũng có nghĩa là more") it no longer mints a build playbook.

Known limits: ambiguous prompts are not ranked yet; `~/.ukit/playbooks` seeds are never refreshed by `ukit update`, so older personal copies keep their older text.

## 3.5.8 - 2026-11-16

Bug-fix release: one defect seen right after 3.5.7 shipped, fixed at its cause. No host (Claude Code, Codex, omp) was run live and nothing was run on Windows; the checks are unit tests and real hook processes (prompt router, evidence recorder, Stop gate) in a temporary project.

- **Fix: asking how the work is going is no longer treated as an order to change code.** A prompt such as "Chạy có vẻ lâu rồi nè, không biết có tiến triển gì không … nếu có tiến triển thì tiếp tục làm, nếu lặp lại vô nghĩa thì báo tôi" was routed as a code task, and when it arrived after the task had finished, the Stop gate refused a correct progress report and asked for an edit and a test run. Two things caused it and both are fixed:
  - The Vietnamese syllables "triển" and "khai" on their own were expanded to implement/build/ship, so "tiến triển" (progress) selected the delivery skill. Only the full words are expanded now: "triển khai" (implement/deploy/ship), "phát triển" (develop/build), "khai báo" (declare).
  - "chạy", "tạo" and "cài/cải" counted as orders wherever they appeared. They now count only in an order position — with an object or an imperative particle ("chạy lại test", "tạo file x", "cài lodash đi") — and not as a description ("chạy có vẻ lâu rồi", "đang chạy", "mục tiêu của tạo ra UKit là cải tiến …"). In English, a change word used as a noun after the/a/this/my/… ("How is the progress on the build?", "Any update on the fix?") is no longer an order either; "fix the build", "run the build and fix failures", "do that update now" and "do the fix" behave as in 3.5.7. Delete/remove words are never softened.
- **Fix: "tiếp tục …" with a remark attached keeps the running task.** "tiếp tục. không dừng, nhớ check cái idle cho tôi" or "nếu có tiến triển thì tiếp tục làm, …" sent while a task was in flight started a new task and parked the running one's obligations. A continuation clause inside a longer prompt now binds to the live task, the same as a bare "tiếp tục". It never revives a parked task, and it does not apply when any part of the prompt orders something: "tiếp tục, push luôn", "tiếp tục, commit đi" or "nếu ok thì push rồi tiếp tục" start a new task with the checks that order needs, as in 3.5.7.
- **Known limits, not fixed here.**
  - Some plain statements that order nothing ("Đã làm phải có hiệu quả.") still print a code-task route line, because the classifier's default kind is "code change". The Stop gate does not demand an edit for them when nothing was ordered and nothing was written.
  - Some English questions whose change word is not behind the/a/this/… as a noun — "did you get the build?", "when did you start the build?" — are still read as an order, and the Stop gate asks for edit and test evidence, exactly as in 3.5.7.
  - "để chạy test" on its own is not counted as an order (the purpose-clause rule strips it) although it still owes test evidence; "tiếp tục push lên main" written as one clause starts a new task that asks for edit evidence instead of push evidence. Both behave exactly as in 3.5.7.
  - A noun that is also an operation word ("cái tag v3.5.7", "release notes", "giá đang lên") after "tiếp tục," starts a new task instead of continuing — the same result as 3.5.7, and it never drops an obligation.
  - A prompt with no skill match can still be labelled a broader edit mode than it deserves (a tie between zero scores is pushed upward); the routed and the no-route paths use two slightly different "is this informational" checks.

## 3.5.7 - 2026-11-16

Bug-fix release: eight defects found while shipping 3.5.6, each fixed at its cause. No host (Claude Code, Codex, omp) was run live and nothing was run on Windows; the checks are unit tests and real hook processes on this repository.

- **Fix: a message from a teammate or subagent is no longer treated as a new task from you.** In Claude Code, a message delivered from another agent of the same session was routed like an owner prompt: it minted a new task and the completion gate then demanded edits and test runs for it. The router now exempts such a message only on the host's own delivery record: a transcript entry of the current turn and the same session that Claude Code stamped as a peer delivery and that carries exactly the delivered block (with at most the host's banner line before it and its one-line trailer after it). For the router, the text of a message is never proof on its own: the same block pasted by you, a record from another session or an earlier turn, or a block with any words of yours around it is routed as your prompt. A peer record stamped in a different session no longer exempts a prompt (in 3.5.6 it could). The stop coordinator never treats an entry the host stamped as typed by you as a peer message, whatever its text; host-stamped peer deliveries were already skipped. Entries without host stamps (older Claude Code versions) are still recognised there by their message envelope. Limits: Claude Code only, so omp and Codex behave as in 3.5.6. The hook-input shape was inferred from the recorded prompt fingerprints of seven single-block deliveries, not from a live capture. Any other shape (several blocks, changed trailer wording, a record outside the transcript tail) falls back to routing the prompt as yours. Teammate messages that Claude Code injects without a stamped delivery record never run the prompt hook and were never affected; only the stamped deliveries did.
- **Fix: stating a rule about bugs is not an order to fix one.** A prompt such as "luôn nhớ: có bug là phải fix ngay" or "always remember: any bug must be fixed at its root cause" names no defect, yet it was routed as a bug fix and owed a reproduction and a root cause. It is now advisory. The rule is deliberately narrow: only a prompt made entirely of the recognised generic rule sentences is advisory. A prompt that names a target, a symptom or a specific bug, or adds any other request in any language ("…, fix cái login đi", "… Trang thanh toán không chạy được", "… Fix checkout") stays a bug fix with its full evidence duty, and a task already in progress keeps its own duties. A rule worded differently from the recognised sentences is treated as a bug fix too (more evidence asked, never less). One limit: Vietnamese typed without accents is read as the rule wording, so an unaccented sentence that spells exactly a rule sentence (e.g. "thay bug la phai fix ngay", which could also mean "replace the bug…") is taken as the rule; with accents the two are told apart.
- **Fix: managed-template merge — two limits of 3.5.6 removed.** (1) A heading you only quoted inside a code block no longer stops the real template section of that name from being added. (2) A section you deleted stays deleted. What decides both is now the record of what UKit wrote, not a scan of the text. The record written by 3.5.6 cannot be trusted for this (it listed sections it had skipped), so on the first install after upgrading — from 3.5.6 or from anything older — every template section missing from your file is added once, including one you had deleted on purpose; delete it again and it stays gone. One case is held back: if your file has a code fence that is never closed, new sections are not added and install names them once; close the fence and the next install adds them. Still true from 3.5.6: on the first install after upgrading from 3.5.5 or older, a section that differs from the current template is kept as if you had edited it. A project that goes back to 3.5.6 reads the new record without change (tested against the shipped 3.5.6 code). **Correction to the 3.5.6 notes:** they described `docs/AI_HANDOFF/queued/README.md` copies older than 3.4.66 ending up with renamed sections side by side. No shipped template ever had the old headings (the file first shipped in 3.4.66 with the current ones), so that case does not exist. The merge can now follow a heading rename (an untouched section is renamed in place; an edited one is kept and reported once), but no rename is registered in this release.
- **Fix: index search with the vector lane on printed scores out of order.** The list was ordered by the fused rank but printed the older lexical score, so a lower line could show a higher number. `score` is now the value the list is sorted by; the lexical score is kept as `lexicalScore`. With the lane off the output is byte-identical to 3.5.6.
- **Fix: a decision call that ran out of time was logged as "could not start".** When the local decision adapter was killed at its time limit (seen under heavy CPU load), the decision log said `adapter-spawn-failed`; it now says `deadline-exceeded`. A non-zero exit or a missing adapter still says `adapter-spawn-failed`. Routing was never affected: the built-in fallback decided in both cases.
- **Fix: a very long prompt could leave the previous task in force.** The prompt hook stops itself at its time limit so it can never hang the host. On a long prompt (about 15,000 characters) on a busy machine the analysis alone took longer than that limit, so the hook ended before recording the new task and the previous task's duties stayed live. The cause was repeated work: the same text was analysed 20 times and one sub-check ran 295 times. Results are now reused within the run (identical output on 13,844 compared strings); in one development measurement the same prompt went from about 5.2 s to about 2.0 s under the same load — a single measurement, not a benchmark. The time limit itself is unchanged.
- **Fix: a prompt hook that runs out of time no longer leaves the previous task looking current.** If the hook still reaches its time limit after a new prompt of yours was accepted but before its task was recorded, it now records that the task switch did not finish. The stop check then blocks with "route publication incomplete" instead of judging your new prompt by the previous task's duties (or printing nothing), and the next prompt starts a new task. A standing stop order of yours is kept. Limits: the record is written only for a new prompt of yours that starts a task while a task that still owes evidence is current, outside a handoff run (a short reply that keeps the current task is left as it was); the time limit can only act between two steps of the hook, so if the host kills the hook during one long uninterrupted step, nothing is recorded and the behaviour is as in 3.5.6; if another write holds the state at that moment the record is skipped. Hint lines printed after a task is recorded can still be cut off between whole lines by a kill, as before.
- **Test fix: the router latency test measured machine load, not the hook.** The failure seen during the 3.5.6 release check was reproduced: with CPU load applied to only one of the two measured blocks, the old test fails (113 ms and 522 ms against a 100 ms limit) while every receipt still arrives. The paired test shipped in 3.5.6 holds under the same load (19–29 ms); its time limit is raised so heavy load cannot end it before its checks run. No check was loosened. Three more router tests had a time limit that measured the machine: two stopped the hook after 1 s to detect a hang (a healthy hook needs up to 0.9 s on a busy machine; a hook with the defect never exits, so the limit is now 10 s), and one killed the hook after a fixed 0.5 s and then expected its early record on disk (it now waits for the record, then kills). Each was shown to still fail on a deliberately broken hook.

## 3.5.6 - 2026-11-15

Cleanup release: unused modules and flags removed, the `.ukit-new` files are gone, most design fonts moved out of the package, the two learning ideas rebuilt as one small, measured step, and an opt-in vector lane for index search. Every number below was measured on this repository only. No host (Claude Code, Codex, omp) was run live and nothing was run on Windows.

- **No more `.ukit-new` files.** `docs/AI_HANDOFF/RULES.md` and `docs/AI_HANDOFF/queued/README.md` used to get a `<file>.ukit-new` copy on every install once you had edited them. They are now merged in place, section by section (`## ` headings): a section you never touched is updated to the new template, a section you edited or added is kept, and a new template section is added. Three limits: a new template section is not added when its exact heading line already appears anywhere in your file, even quoted inside a code block (this is what keeps the file from growing on repeated installs); on the first install after upgrading from 3.5.5 or older there is no record of what UKit wrote, so every section that differs from the current template is kept as if you had edited it (and reported whenever the template later changes that section); and a section whose heading was renamed is kept while the template's section under the other name is added beside it — whether you renamed it or UKit did in an earlier version. The known case is `docs/AI_HANDOFF/queued/README.md`: 3.4.66 renamed "Deliberate-future queue" to "Deliberate-future queue (backlog)" and "Mandatory overflow (consumable, not backlog)" to "Mandatory overflow (consumable)", so a copy older than 3.4.66 that you edited, or that has no recorded hash, ends up once with the old and the new version of those two sections side by side and no message printed; delete the two old sections by hand. When a section you edited also changed in the template, install prints one line naming it and keeps yours. The previous file is copied to the backup folder before any change. A leftover `.ukit-new` from an older version is removed only when its content is UKit's own (recorded hash, or identical to the shipped template); anything else is left and reported once. Checked in a temporary project: install, add a section to `RULES.md`, install twice — no `.ukit-new`, the section is kept, the later runs print nothing about the file.
- **Seven unused modules and nine flags removed.** `runtimeScheduler`, `runtimeFilter`, `deliberation`, `dynamicWorkflow`, `deltaOverlays`, `learningCandidates` and `resourcePolicy` had no production caller and are deleted with their tests. Their flags are gone from the default config: `decisionRuntime.scheduler`, `.context`, `.completion`, `.quality`, `.resourcePolicy`, `experiments.deliberation`, `experiments.dynamicWorkflow`, `learning.overlays`, `learning.candidates`. A config that still contains them loads without a warning; memory records written by the removed modules are still readable.
- **Fix: unapproved lesson proposals no longer appear in recall.** Proposals waiting for approval were stored as verified records and showed up in `ukit memory recall`. Recall now leaves them out until they are approved.
- **`ukit memory learn --git`: lessons from files that keep getting fixed.** Reads the commit history (it refuses a shallow clone), finds source files fixed repeatedly, and writes them as candidates only — nothing is promoted automatically, and a candidate expires after 90 days. `--dry-run` shows what would be written. Files that no longer exist are dropped. Back-test on this repository, where "the file was fixed again later" stands in for "the lesson was right" (small numbers): last 400 commits, threshold 2: 11 files flagged, 36% fixed again; threshold 3: 5 flagged, 80%; last 90 days, threshold 2: 2 flagged, both fixed again. Coverage is low (3–13% of the files fixed later). Reproduce with `node scripts/bench/learning-backtest.mjs` in the source repository. Retracting a lesson when its file changes was not tested.
- **`unic-decision` can screen borderline lesson candidates — off by default.** Registry key `learn.candidate-class.v1`, stage `decisionPlane.families.learn.stage` (`off` | `shadow` | on). It is asked one yes/no question per borderline candidate (at most 8, 2 s each) and can only downgrade one. Measured effect in the back-test: one question asked, one candidate dropped (36% → 40%). That is too little to turn it on by default.
- **Design fonts: five bundled, the rest on demand.** The `canvas-design` skill now ships five fonts (Instrument Serif, JetBrains Mono, Nothing You Could Do, Outfit, Tektur) with their licences. The others are fetched when wanted: `node .claude/skills/canvas-design/scripts/fetch-fonts.mjs --list`, then `<Family>` or `--all`. Files come from a pinned commit of `google/fonts` and are checked by SHA-256 before they are written. Fetched variable fonts are saved as `<Family>-Variable.ttf`. An existing install keeps the fonts it already has (read from the code, not run on an old install).
- **Index search: opt-in vector lane for plain-language questions.** Off unless you set `UKIT_INDEX_EMBED_URL` to an OpenAI-compatible embeddings endpoint (`…/v1` or `…/v1/embeddings`; optional `UKIT_INDEX_EMBED_MODEL`, `UKIT_INDEX_EMBED_KEY`). With no URL nothing runs and nothing leaves the machine. **Privacy:** building vectors sends one short descriptor per indexed file (path, symbol names, leading comment, at most 240 characters) to that endpoint, and each question sends the question text; the build command prints the endpoint host first, and `.env`, key and credential files are never sent. Build with `node .claude/ukit/index/embed-index.mjs` — an explicit command, never part of index build, refresh or any hook. Vectors are stored in `.cache/index/semantic.bin` (int8) and reused by content hash, so a rerun only embeds changed files. `ukit index query` and `query-index.mjs` use the lane only for plain-language questions (four words or more, no path, identifier or error text) whose keyword result is not already clear, wait at most 1.5 s for the endpoint, and fall back to the keyword result on any error. Files gone from the index are never returned. Measured with a local Qwen3-Embedding-4B endpoint (1,536 dimensions) on a sealed set of 39 questions never used for tuning (40 in 3.5.5; one Vietnamese question, `bv04`, was dropped because its only expected file, `resourcePolicy.js`, is deleted in this release; it was not a top-3 hit in 3.5.5. Without the lane, Vietnamese top 3 is 3/19 here against 4/20 in 3.5.5 because one other question moved from rank 3 to rank 4): answer in top 3 from 5 to 21, in top 10 from 9 to 32 (English 20 questions: top 3 2 → 11; Vietnamese 19 questions: top 3 3 → 10); top 1 from 3 to 11. Cost: about 655 ms per question against 59 ms without the lane (machine under load), a 3.7 MB cache for 2,424 files, and a first build of 666 s measured while the machine was short of memory; a later rerun embedded 14 changed files in 5 s. An earlier fusion setting scored higher on Vietnamese (top 3 13) and lower on English (top 3 4); the shipped one is the better total. Embedding file bodies instead of descriptors was tried and not shipped (over an hour to build on this endpoint). Tested against one endpoint and one model only; hooks never use the lane.

## 3.5.5 - 2026-11-15

Module pages for memory, symbols for eight more languages, and a Vietnamese-to-code vocabulary for index search. Every number below was measured on this repository only. Finding a file from an ordinary question is still weak, and this entry says so with numbers.

- **Module pages (`ukit memory topic build|list|show|check`).** `ukit memory topic build <dir>` writes `docs/memory/topics/<dir>.md`: the directory's key files, what they export and the memory notes that name them. Recall reads the pages (`memory.topics.recall`, default on) and labels a page whose directory changed since it was built; the edit hint names the page of the file being edited (`memory.topics.hint`, default on). Nothing happens until a page exists. An index refresh rebuilds existing pages that went stale (`UKIT_MEMORY_TOPICS=0` turns the feature off). Measured on 12 questions about a module: 0 answered in the top 3 without pages, 10 with pages; under the stricter scoring 7. The main memory gold set is unchanged (37/38 answered, 10/10 no-answer questions stay silent). Pages are never read or written through a symbolic link, a module directory that is a link or leaves the project is refused, and a page is written to a temporary file and renamed. The rebuild on index refresh is covered by tests and was not exercised through a real git hook.
- **Symbols for Python, Go, Java, C#, PHP, Ruby, Rust and Svelte.** Functions, classes, methods and types in these files are now indexed (line-based parsers, no new dependency), their test files are recognised (`_test.go`, `test_*.py`, `*Test.java`, `_spec.rb` and similar), and the error-text search reads them. Covered by unit tests on small fixtures; in this repository only Python files exist (219 symbols). No real project in the other languages was indexed. These parsers skip files over 512 KB and lines over 2,000 characters, so a hostile file cannot stall the build. Known limit: a C# method whose attribute is on the same line as its declaration (`[HttpGet] public Task<IActionResult> Get(…)`) is not indexed as a symbol; put the attribute on its own line, as most C# code does. Java annotations on the same line are indexed. The index schema version is now 11: the first build after the update re-parses every file once.
- **Fewer wrong `callable` symbols.** `const x = (…)` expressions that are not functions are no longer marked callable (465 → 16 by the build's own count), and about 50 real functions the old rule missed are now found.
- **Vietnamese questions map to code words.** About 60 Vietnamese phrases and words (diacritics optional) expand to the English terms used in code, and questions of five or more words also match word stems. On the 67-query gold set (floor now `scripts/bench/baselines/index-gold-3.5.5.json`): right file first 86.6% → 89.5%, top 3 unchanged at 92.5%; English sentence first 72.7 → 81.8, Vietnamese sentence first 50 → 60; no group lower.
- **Honest limit: ordinary questions still rarely find the file.** On a sealed set of 40 questions written by a separate agent and never shown to the people tuning the search (`scripts/bench/indexBlind.json`, 20 English + 20 Vietnamese), the right file is in the top 3 for English 3/20 in 3.5.4 → 2/20 now, for Vietnamese 2/20 → 4/20 (5/20 on an earlier state of this tree: one question sits at the edge of the top 3). The gold-set gain above is therefore partly fitted to its own questions. Searching by symbol name, path or error text is unaffected (100 / 100 / 90% first).
- **Built, measured, not shipped:** a per-file description text (leading comments) used to re-rank results changed nothing on the sealed set, and 144 ways of letting it propose files lowered the gold set — the code was removed. Adding symbol evidence to test hints moved recall from 0.072 to 0.079, which is noise — no change.
- **Shipped off by default, because the numbers did not rise:** index lane fusion (`index.fusion`, `UKIT_INDEX_FUSION=1`); a hashed vector lane for memory recall (`memory.recall.vector.enabled`; with it on, memory gold fell from 37/38 to 35/38); re-ranking recall with the local `unic-decision` model (`memory.recall.rerank.stage`, registry entry `memory.relevance.v1`; no change in results, measured in one live batch before the final recall code). No embedding endpoint is configured, so no real semantic lane was measured.
- **Recall understands a file name in the question.** A question that names a file only returns notes about that file, and camelCase words in a question are split. On 12 questions that name a file or symbol: 11 answered, and all 4 with no answer stay silent.
- Package: `manifests/instructionRules.yaml` (read only by tests) is no longer packed; 728 files, 3.46 MB packed, 11.22 MB unpacked (limits unchanged, about 80 KB of headroom).
- Engines: pages, recall and index code are shared runtime and CLI code used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release, and nothing was run on Windows.

## 3.5.4 - 2026-11-15

The index now knows almost every function and can search file contents for error text; memory writes pass a gate and `docs/MEMORY.md` becomes a capped core. Every number below was measured on this repository only.

- **The index covers functions that are not exported.** Non-exported functions, arrow-function constants, class methods and TypeScript `interface` / `type` / `enum` declarations are now symbols. Function declarations under `src/` that the index knows: 745 of 2,289 (32.5%, the frozen 3.5.3 baseline) → 2,334 of 2,336 (99.9%). An unexported symbol weighs slightly less than an exported one, and the outline of a file now always shows the symbols the query matched.
- **Error text is searched in file contents.** When no symbol or path matches well and the query is three or more plain words, `query-index` scans source files for the text (at most 1,500 files, 512 KB per file, 5 s; a cut-off scan prints `content-lane: truncated (<reason>)`). The scan order is fixed, so the same query gives the same answer under load. Edit-time hooks do not run it.
- **Measured on the 67-query gold set** (`scripts/bench/index-gold.mjs`; before = 3.5.3, frozen in `scripts/bench/baselines/index-gold-3.5.3.json`; after frozen in `index-gold-3.5.4.json`, three identical runs): right file first 61.2% → 86.6%, in the top 3 65.7% → 92.5%, the right line 47.1% → 100% of the 34 queries that have one. Per group, first / top 3: unexported symbol 8.3 → 100 / 16.7 → 100; error string 40 → 90 / 50 → 100; English sentence 63.6 → 72.7 / 72.7 → 81.8; Vietnamese sentence 50 → 50 / 50 → 70; exported symbol and path stay 100 / 100. No group got worse. A mirror outranks its original in 2 of 12 queries (was 3). Median query 3.3 → 6.9 ms, p95 6 → 38 ms (the content scan); median result size 3,735 → 5,457 bytes. A test holds every group at these numbers.
- **Cost:** `symbols.json` for this repository grows from 1,062,577 to 2,319,331 bytes and a full index build went from 1.30 s to 1.45 s (one clean build each of the 3.5.3 tree and this tree in temporary copies, by the maintainer; not part of the frozen baselines).
- **`docs/MEMORY.md` is a capped core.** One line per decision, at most 150 lines and 12 KB, each line pointing at a detail file under `docs/memory/`. Recall reads the core and every `docs/memory/*.md` (`memory.sources`, default `docs/MEMORY.md` + `docs/memory/*.md`); when a core line and its detail both match, only the detail is returned. On this repository recall output got 14% smaller with the same gold result. Existing projects keep working unchanged: a `docs/MEMORY.md` over the cap is reported, never rewritten.
- **`ukit memory check`** reports a core over its cap, a `Detail:` pointer to a missing file, and notes that name no existing file (warning only). After an edit to a memory file the edit hint carries the same findings (Claude Code and omp; Codex runs the command).
- **A note can replace another:** tag the old bullet `[id: <slug>]` and the new one `[supersedes: <slug>]`; recall drops the old one.
- **Memory writes pass a gate** (`memory.writeGate`, default `strict`; `off` disables). `ukit memory --user add/update`, `ukit memory v2 promote/stale` and `ukit memory propose` reject text over 1,200 characters, text containing a secret, and a near-duplicate of an existing entry; project record changes also need evidence (an existing file, a commit, an episode). A rejection prints `[UKit] rejected: <code>: <reason> (to pass: <fix>)` and exits 1 — secret rejections included, which used to exit 0. Every write to the user store is gated while the gate is on, because that store is shared across projects; `off` disables the gate there too. Not gated: records written by hooks and generators, and other library callers (size cap only). There is no project-level `memory add` command; the agent's project write path is editing the markdown files, which `ukit memory check` covers.
- **Episodes are written during long sessions, not only at session end.** A session-start step (Claude Code: startup, resume, clear, compact; omp: session start and compact; Codex: on a routed prompt, at most every 10 minutes) records finished tasks' episodes in the background, at most 25 per run. Three causes of empty stores are fixed: episodes waited for SessionEnd, paths were dropped when the project root was spelled differently, and only the newest 25 ledgers were scanned. An episode without a real project file is not recorded. On this repository the first run recorded 11 episodes (37 with content in total).
- **A stale global `ukit` is refused for episode writes.** If the `ukit` on PATH is older than the installed runtime, the step does not use it and `ukit doctor` says why. On Windows the PATH lookup follows `PATHEXT` (`ukit.cmd`, `ukit.exe`); that path is covered by tests with an injected platform and was not run on Windows. A project deleted while the step runs is not recreated.
- **`ukit memory observe`** proposes observations from episodes (files written together, a repeated failing check, a follow-up task), each citing its episodes; an observation whose evidence is gone is labelled. Proposals only — nothing is written. With the default minimum of 3 supporting episodes it proposes nothing on this repository's 37 episodes; at 2 it proposes two pairs, both correct. It has no measured value yet.
- **A long episode no longer answers on common words alone.** An episode must cover at least half of the question's weighted words. Found when the new episodes made one no-answer question return unrelated release tasks. Memory gold: answer in the top 3 stays 37/38, no-answer questions that stay silent 10/10.
- **The npm package drops 26 unused modules (about 270 KB).** Modules under `src/` that nothing in the shipped runtime imports (kept in the repository for tests and benchmarks) are no longer packed; a new test fails if a packed file ever imports one of them. Package: 725 files, 3.42 MB packed.
- Engines: index, recall, gate and check are shared runtime and CLI code used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release, including the new session-start step; coverage is the tests and benches above.
- Correction to the 3.5.3 entry below: its "752 of 2,299 (32.7%)" coverage, "3,788 bytes" median result and "3.8 ms" median query do not match the frozen 3.5.3 baseline file, which holds 745 of 2,289 (32.5%), 3,735 bytes and 3.3 ms. The baseline file is the measurement; the ranking percentages in that entry do match it.
- Still weak: Vietnamese sentences (right file first 50%); test hints per source file (unchanged); 403 of the index's 2,713 `callable` symbols are `const x = (…)` expressions, not functions (an older rule, not new here).

## 3.5.3 - 2026-11-15

Source index ranking, and memory that knows when the code it describes has changed. Every number below was measured on this repository only.

- **Index search ranks the right file first far more often.** `query-index` (and everything that uses it: routing, triage, `resolve-context`) has a new scoring formula. An exact symbol name dominates; one file can no longer fill the list with many weak symbol hits (the best symbol counts in full, further ones are discounted); rare query words weigh more than common ones; substring matching only applies to words of 3+ characters; a path query matches the exact path, then a path suffix, then the basename; an original file ranks above its mirror copy (`template_project/`, `.claude/`, `.codex/`, `.omp/`); import-graph, hotspot and archetype boosts are capped so they cannot outrank a direct match.
- **Measured on a new 67-query gold set** (`scripts/bench/index-gold.mjs`, `scripts/bench/indexGold.json`; before = 3.5.2 scoring, frozen in `scripts/bench/baselines/index-gold.json`): right file first 16.4% → 61.2%, in the top 3 32.8% → 65.7%. Per group, first / top 3: exported symbol 41.7 → 100 / 66.7 → 100; path 8.3 → 100 / 8.3 → 100; English sentence 18.2 → 63.6 / 45.5 → 72.7; Vietnamese sentence 0 → 50 / 40 → 50; error string 20 → 40 / 30 → 50; unexported symbol 8.3 → 8.3 / 8.3 → 16.7. No group got worse. Median result size 7,001 → 3,788 bytes; median query time 2.9 → 3.8 ms. A test holds the new numbers as a floor.
- **Still weak, not fixed here:** unexported symbols and error strings, because the index only knows 32.7% of the function declarations under `src/` (752 of 2,299) and has no content search. A mirror still outranks its original in 3 of 12 queries that have one. Both are scheduled for 3.5.4.
- **Notes whose source changed are labelled.** When a memory note names a file, UKit records that file's state at write time (and for existing notes, the first time the CLI recalls them). If the file later changes or disappears, recall shows the note with `[source changed since noted — verify]` and ranks it slightly below equally relevant notes that are still current; a note whose file is gone ranks last. `ukit memory v2 confirm <record-id | path:line>` marks a note as re-checked. State lives in `.ukit/storage/memory/v2/anchors.json`; hooks only read it. Off: `UKIT_MEMORY_VALIDITY=0`. On the 48-question memory gold set the label and the mild ranking keep 37/38 answers in the top 3 and 10/10 abstentions when 6 of the 12 notes that name a file (of 68 notes) are marked changed; a strict "changed notes last" ranking was tried, lost an answer (36/38) and was not kept as default.
- **A record that another record supersedes is no longer returned** (`supersedes` on memory records; markdown bullets have no such field yet).
- **Test hints after an edit use git history.** The edit graph now mines which files changed together (last 500 commits, at index build, about 70 ms) and uses it to rank the suggested tests. Replay of 148 commits, top 3: per commit recall 0.39 → 0.43, precision 0.18 → 0.21, at least one right test in 97 → 116 commits. Per source file, recall is 0.06 → 0.07 (the best possible with three suggestions is 0.24) — the target of a clear rise was not met; test hints remain a starting point.
- **"Often changed together" line: shipped off.** `memory.editHints.coChange: true` adds one line of files that historically changed with the edited file. Top-3 precision was 0.51 overall but 0.27 on the older half of the history and 0.60 on the newer half, and no threshold kept both halves above 0.5, so it is not on by default.
- **Tried and removed:** a recall lane that resolves file and symbol names in the question and fuses the notes attached to those files with the text ranking. On 12 new file-naming questions it raised answers in the top 3 from 9 to 11, but 2 of 4 new no-answer questions still returned unrelated notes (with or without the lane) and the hook got about 8–10 ms slower at the median and about 35 ms at p95. The code is not in the package; the questions stay in the gold file as a separate, non-gating block.
- **The user-level project registry prunes itself.** `~/.ukit/storage/projects/registry.json` kept an entry for every directory UKit was ever installed into, including deleted temp directories; on the maintainer's machine 48,075 of 48,101 entries were dead (19.7 MB; counted by the maintainer, not by the independent review). On a synthetic registry of 48,001 entries a project registration took 272 ms. An entry is now removed only when every root and git directory is provably gone, its drive or volume is mounted, and no user-level memory record points at it. It runs at most once a day once the registry has 500+ entries, within 1.5 s, or on demand: `ukit doctor --prune-registry [--dry-run]`. After pruning the synthetic registry, registration took 2 ms.
- Engines: the index and memory changes are shared runtime and CLI code, used by Claude Code, omp (through the bridge) and Codex (through the CLI helpers). None of the three hosts was run live for this release; coverage is the tests and benches above.
- Repository only: `CHANGELOG.md` entries 3.4.76–3.4.85 moved verbatim to `docs/archive/CHANGELOG-3.4.76-3.4.85.md`, and six modules used only by repository scripts and tests plus the repo-only instruction overlay are no longer packed, to keep the package inside its size budget (limits unchanged).

## 3.5.2 - 2026-11-15

Edit hints. After the agent edits a file, UKit now tells it what else usually has to change with that file, instead of leaving the agent to find the mirror copy or the test on its own.

- **A hint after each successful Edit or Write, once per file per task.** It lists the file's mirror copies, the tests most likely to cover it, and project notes (from `docs/MEMORY.md` and memory records) that name that file, its mirror, its tests or its directory. Mirrors are byte-identical twins found at index time, the pairs UKit already declares, and any pair you add under `memory.editHints.mirrors` in `.ukit/storage/config.json`. A pair that was a mirror and has since drifted is still listed, labelled as drifted. List a pair under `memory.editHints.ignoreMirrors` to silence it.
- **Delivery per engine.** Claude Code: PostToolUse `additionalContext`, which reaches the model with the tool result. omp: the bridge appends the hint as text to the tool result. Codex has no hooks, so `node .claude/ukit/index/resolve-context.mjs "<intent>" --target <file>` prints the same block, and the instructions tell the agent to run it before editing.
- **New index artifact `.cache/index/edit-graph.json`**, rebuilt with the index only when the index changed. On this repository it is 289 KB; the graph step adds about 218 ms to a one-file refresh, and a full index build with no graph took about 1.2 s (both figures are for this repository only). A per-file token cache was tried to cut the 218 ms and gave no measurable gain in total refresh time, so it was not kept.
- **`resolve-context` impact output now includes the graph's mirrors**, next to the mirror pairs it already declared.
- **Off switches:** `UKIT_EDIT_HINTS=0` in the environment, or `memory.editHints.enabled: false`.
- **Hook runner:** a context-only document (PostToolUse `hookSpecificOutput` with no `permissionDecision` and no top-level `decision`, `continue: false` or `stopReason`) no longer ends the chain's output; it is merged with the other steps' output, and plain-text lines printed alongside it are folded into its `additionalContext` so Claude Code still receives one valid JSON document. Everything else behaves as before.
- **Safe Patch OK line:** `post-edit-verify` now prints its `[ukit-safe-patch] OK: ...` line as a `systemMessage` JSON document on Claude Code (it was plain text, which made the merged hook output invalid JSON and lost the hint on Safe Patch-backed files). omp still gets the plain line.
- Measured by replaying this repository's last 400 commits against each commit's parent tree (`scripts/bench/edit-hint-history.mjs`; repository only): mirrors recall 34/34 and precision 34/35. Tests, top 3 per commit: recall 0.39, precision 0.18, and at least one right test in 97 of 148 commits; per source file, recall is 0.06. Test hints are a starting point, not a complete list. The replay does not use importing-test evidence, which the shipped ranking also uses.
- Memory attached to code is thin so far: in this repository 13 of 66 `docs/MEMORY.md` bullets name a file that exists, and 0 of 9 memory records do, so most hints carry mirrors and tests only.
- Limits: `MultiEdit` and `NotebookEdit` get no hint. A hint dropped by context compaction is not re-sent in the same task. The step has a 400 ms budget (250 ms of it for memory) and stays silent rather than delay the edit; measured 164-199 ms through the real hook runner on the maintainer's machine, with the hint delivered together with memory lines.
- Engines: observed live on Claude Code for Edit: editing `docs/STATUS.md` and `docs/MEMORY.md` in this repository put the hint into the model's context as PostToolUse additional context, once per file (a second edit of the same file produced none). Codex and omp were not run live; omp is covered through the real bridge function with the real runner, not the omp host. Coverage is otherwise the shared runtime's tests.
- The step keeps its per-task state small: once there are more than 64 state files it removes those older than 7 days, at most 32 per run.
- Repository only: `CHANGELOG.md` entries 3.4.51-3.4.75 moved verbatim to `docs/archive/CHANGELOG-3.4.51-3.4.75.md` to keep the package inside its size budget (limits unchanged).

## 3.5.1 - 2026-11-14

First release of the memory line (3.5.x). Recall now returns the project's written decisions instead of content-free session stubs. Design and evidence: `docs/research/2026-11-14_memory-system-research.md` (repository only).

- **Recall reads `docs/MEMORY.md`.** Each top-level bullet of the files listed in the new `memory.sources` setting (default `['docs/MEMORY.md']`; relative `.md` paths only, at most 8 files of 512 KB) is a read-only recall document cited as `path:line`. Nothing is copied into `records.json`, so the file stays the single source and cannot drift. A missing file contributes nothing.
- **One ranking engine.** `ukit memory recall`/`search`, the prompt-time lane (`route-task.mjs`), the compact reinjection lane (`reinject-context.mjs`) and `skill-router.sh` previously each had their own scorer; the `skill-router.sh` one read only the v1 store. All four now call one BM25 engine (`src/core/memory/recallEngine.js`, shipped byte-identical as `.claude/ukit/runtime/memory-recall.mjs`): IDF over the eligible set, length normalisation, a score floor, and an explicit empty result when nothing is relevant. Removed: the `created_at / now` term (always about 1), the additive type, evidence and recency bonuses, and the newest-20 cut that ran before scoring in the hook lanes. Curated record types keep a small multiplicative prior, which can reorder matches but never surface a non-match. Ties break on the record id, never on a timestamp, so a re-saved entry does not reorder injected context.
- **Episodes carry content.** A session episode is now `Task: <prompt, 240 chars>. Wrote: <files>. Verify: ok|fail|not-run via <command>. Unfinished: …`, with the files and command as evidence. A session with no successful write records nothing. Prompt text passes the shared secret redaction before it is stored, and absolute project paths are rewritten to relative ones.
- **One episode per task, not per session.** When a session moves to a new task, the outgoing task's episode inputs are spooled next to its ledger (`<ledger>.json.episodes`, at most 32 tasks, async and advisory: a spool failure never changes the ledger event). `ukit memory episode` and the idle-ledger backfill record each spooled task once (dedupe key: session + task id). A prompt is attached only to the task it started.
- **Old stub episodes are archived, not deleted.** `ukit install` moves pre-3.5.1 episodes of the form `Session <id>: writeOk, verify=ok, N receipts, last command …` to `.ukit/storage/memory/v2/episodes-archive.json` after taking a store backup. It is idempotent and never fails the install. `ukit memory archive-episodes [--dry-run|--restore]` runs or reverses it by hand.
- **Memory telemetry reaches disk.** Short-lived CLI runs queued `retrieval.query` / `memory.retrieved` / `memory.write` events and exited before any flush, and a fresh project had no observability directory to write to; no memory event had ever been recorded. The CLI now flushes pending recorders before exit (2 s bound), and the hook lanes emit one metadata-only `retrieval.query` event per recall (counts, abstention, top score, record refs; never prompt or record text).
- Measured on a 48-question gold set built from this repository's `docs/MEMORY.md` (`scripts/bench/memory-gold.mjs`, through the real CLI; repository only): answer in the top 3 went from 0/38 to 37/38, and no-answer questions returning nothing from 9/10 to 10/10. A regression test (`tests/bench/memoryGold.test.js`) holds the gate.
- Engines: Claude Code and omp use all lanes (omp through the Claude runtime bridge). Codex has no UKit hooks, so it gets the new recall through `ukit memory recall`, and its episodes are recorded by the idle-ledger backfill rather than at session end. Codex and omp were not run live for this release; coverage is the shared runtime's tests.
- Repository only: `CHANGELOG.md` entries 2.7.0–2.8.0 and 3.4.0–3.4.50 (except 3.4.14 and 3.4.22) moved verbatim to `docs/archive/` to keep the package inside its size budget (limits unchanged). The memory module inventory moved to `docs/design/memory-io-inventory.md`.

## 3.4.22 - 2026-10-07

**Windows: `.sh` hooks no longer deny every Edit/Write/Bash.**
- `.sh` hooks are now launched through Git for Windows bash: `UKIT_BASH_BIN` → `CLAUDE_CODE_GIT_BASH_PATH` →
  default Git install paths → absolute `PATH` entries. WSL's `bash.exe` and a cwd `bash.exe` are never used.
- On Windows a `.sh` hook whose bash cannot be found or started is reported as `spawn-unavailable` and warned
  instead of denying every Edit/Write/Bash. POSIX behaviour is unchanged; timeouts, real blocks, missing gate
  files and `block-dangerous.sh` stay fail-closed.
- `ukit doctor` flags Windows hook launch failures.
- `*.sh` is pinned to LF (repo `.gitattributes` and a shipped `.claude/.gitattributes`) so a CRLF checkout cannot
  break hook scripts. Troubleshooting added to `docs/INSTALL.md`.

## 3.4.14 - 2026-10-04

**New `advisor-plan` skill, a create-session write-scope guard, and a deliberate-future queue contract.**
`advisor-plan` turns an advisor opinion, reference document, roadmap or replan request
into a plan and nothing else (planning-only; it never implements). It builds a requirement
LEDGER where every row is dispositioned (`feasible`/`adapted`/`deferred`/`blocker`),
backed by feasibility evidence read from the current source and `git log`/`diff`/`status`;
drafts 2-3 candidate plans and scores them before picking one; gives every task detailed
TDD test cases (happy, edge, error) instead of "tests pass"; and applies a queue
threshold — at most 10 active tasks, the rest become queued blueprints. Ledger coverage
means rows dispositioned, not implemented.

- **Create write-scope guard.** While a session's latest handoff intent is `create`
  (`/ukit:handoff-create`), `handoff-model-guard.sh` (`createScopeVerdict`) allows docs
  and test files only and blocks source/config/hook/agent/skill/command/`AGENTS.md`
  writes. Claude Code is enforced through the PreToolUse `Edit|Write` and `Bash` chains;
  omp is enforced for the tools its bridge maps (`apply_patch`/`ast_edit` → `Edit`);
  Codex has no pre-tool hooks, so the scope is advisory only (instruction-mediated) and
  is not enforced. Patch-body edits (`*** Update File:`, unified-diff headers) are parsed
  for their targets. Known gaps: the shell check is a regex, not a parser, so writes via
  `node -e`, `python -c`, `ruby -e`, `wget -O`, `tar -x`, `unzip`, `git pull|switch|worktree add`, git aliases, `eval`/`bash -c` indirection and similar slip through, and a `>` or
  the word `install` in an argument can block a harmless command; a missing transcript
  fails open silently and an inconclusive intent scan fails open with a systemMessage.
  Kill switch: `handoff.createScopeGuard`.
- **Automatic routing.** A deterministic EN/VN classifier (`classifyAdvisorRequest`, three
  identical copies) force-loads `advisor-plan` into the first active-skill slot for advisor /
  reference / replan hand-offs and explicit "plan this task" requests; implementation orders
  that merely mention a plan or advisor do not load it. Known gap: `unic-decision` is not
  consulted for this recognition (its `route.intent-kind.v1` has no advisor value); wiring it
  in is queued follow-up work.
- **Deliberate-future queue.** Queued blueprints under `docs/AI_HANDOFF/queued/<slug>/`
  may carry `QueueIntent: deliberate-future`, `QueueOrder`, `QueueDrain` and
  `QueueSource` in their `HANDOFF.md` header. `/ukit:handoff-fullstack` reports them as
  `Backlog: <slug>` instead of folding them into the current cycle (an explicit slug
  drains one); blueprints without the header keep the legacy fold-in behaviour. No new
  INDEX status was added.
- **Route catalog.** `advisor-plan` (order 12.15) with a matching `advisor-plan-skill`
  manifest item. `classifyAdvisorRequest` stamps `advisorIntent` (`advisor` | `reference` |
  `replan`) on the route summary in English and Vietnamese (diacritics folded; "advisory
  lock", "legal advisor" and bug-fix-verb prompts stay null); mirrored in `taskRouting.js`,
  `route-task.mjs` and `skill-router.sh`.
- Docs: `docs/HOST_CAPABILITY_MATRIX.md` gains a per-host "Create write-scope guard
  (C94)" note; `STATUS.md`, `CODE_MAP.md` and `skill-audits/advisor-plan/` updated.
  Tests: `advisorPlanSkill`, `createScopeGuard`, `advisorReleaseDocs`, `advisorIntentRouting`,
  `advisorStatusDocs`, `routeCatalog`.

## 2.5.0 - 2026-09-18

C20 feature release (14 handoff tasks + 3-lane review): project-owner instructions via a
seeded root `PROJECT_IMPORTANT.md`, delivered once per context epoch on every supported
host.

- **`PROJECT_IMPORTANT.md` seed-once ownership**: `ukit install` creates the file only
  when missing (`mergeStrategy: skip`, exclusive `'wx'` create, `lstat`-based existence);
  it is never rewritten, merged, chmodded, tracked in `install.json.files`, or deleted —
  reinstalls preserve it byte-for-byte, and delete + reinstall re-seeds.
- **Once-per-epoch injection**: Claude Code `SessionStart` (including
  `source:'compact'` post-compact) and omp `session_start`/`session_compact` (steer only
  — exactly one copy per epoch) render the file into advisory context; Codex and OpenCode
  get a static read-the-file pointer in `AGENTS.md` (pointer, not runtime delivery).
- **Bounded deterministic render** (`src/core/projectImportant.js` + installed-runtime
  mirror): 6,000-Unicode-code-point limit with an explicit oversized warning, strict
  UTF-8 decode (malformed input is never injected), BOM excluded from count and body,
  `O_NOFOLLOW`/`O_NONBLOCK` open so symlinks/FIFOs/devices are never followed or hung on,
  and a byte-identical envelope (no volatile metadata) for identical input.
- **Fail-closed secret gate** (`src/core/sensitiveValueScanner.js`): the exact body to
  be injected is scanned for high-confidence secret shapes; blocks report labels only —
  never a value, excerpt, or hash.
- **Uninstall backup**: `ukit uninstall` backs the file up to a sibling
  `PROJECT_IMPORTANT.md.ukit-backup[.n]` at project root (`COPYFILE_EXCL`, bounded suffix
  walk, byte-identical reuse, dry-run plans only) and aborts before any managed deletion
  if the backup cannot be made.
- **Honest-status surface**: `ukit status`/`ukit doctor` report per-check remediation
  classes (`owner-action`/`install-repairable`/`advisory-host-limit`) and label local
  prompt-cache stats as `Local p-cache` — provider telemetry is reported `unknown`, never
  zero.

## 2.2.1 - 2026-08-22

UKit gains a fourth runtime and loses one. omp (Oh My Pi) reaches full parity with the Claude Code workspace — same agents, same skills, same hooks, same `/ukit:*` commands — and the Antigravity adapter, unused and unmaintained, is gone. The parity is deliberate rather than incidental: the port reuses the existing `.claude/` assets wherever omp's discovery can already reach them, so there is one source of truth per capability, not two that drift.

### Added

- **omp (Oh My Pi) adapter — `ukit install --tools=omp`** (alias `--tools=oh-my-pi`).
- **All six shared agents ported to omp's task-agent contract**: `bug-debugger`, `code-reviewer`, `feature-implementer`, `handoff-planner`, `ukit-small-task-maintainer`, `ukit-vision-analyst`.
- **UNIC model names survive the port.** `.omp/config.yml` ships `modelRoles` with all four lanes intact:
- **Hook bridge — one source of truth, two runtimes.** `.omp/hooks/pre/ukit-bridge.js` is an omp hook factory (`export default function hook(pi)`) that translates omp's events into the Claude Code hook JSON shape and then executes the **existing** `.claude/hooks/*.sh` scripts. The 20 shell hooks are not duplicated, forked, or rewritten for omp; a fix to one fixes both runtimes.
- **Auto-compact parity.** `compact.agentContext.targets` gains an `omp` entry using `mode:
- **`agent-code-reviewer` manifest item.** `templates/.claude/agents/code-reviewer.md` had shipped as a template with no manifest item since it was introduced, and `autoDiscoverTemplates:

### Changed

- **`/ukit:*` commands are phrased for whichever runtime is reading them.** The command bodies no longer assume Claude Code's spawn mechanics;
- **`ukit status` reports `Oh My Pi (omp)`** and checks `.omp/config.yml`; the Antigravity row is gone.
- **`.omp/` is TCC-protected** (`applyPlan.js`) and **git-ignored** by the managed `.gitignore` block, alongside `.claude/` and `.codex/`.

### Removed

- **The Antigravity adapter.** `templates/.antigravity/`, `templates/adapter-presets/antigravity/`, the five `multi-antigravity-*` manifest items, its entry in `src/cli/adapters.js`, and every user-facing mention — in `README.md`, `QUICK_START.md`, `docs/PROJECT.md`, and in the installed workspace itself: `AGENTS.md`, `.codex/README.md` and the four `/ukit:handoff-*` command files all named Antigravity as a tool you could use. `--tools=antigravity` now fails fast with `Antigravity has been removed as a UKit adapter.` plus the list of adapters that do exist, rather than silently installing nothing.
- **Legacy cleanup is retained, not removed.** `ukit uninstall` still cleans `.antigravity/`, and `.antigravity/` keeps its TCC protection, because a stale pre-2.2.0 install still has the directory.

### Fixed

- **Deselecting omp no longer orphans its agents.** `OPTIONAL_ADAPTERS`' `managedPaths` listed `.omp/agents` as a single entry, copying the shape of Codex's `.codex/agents`.
- **The `--tools=antigravity` regression test was passing vacuously.** It asserted on a directory the install pipeline had never been pointed at, so the "no partial write" half would have held even if the error path did write. It now runs the real `bin/ukit`, and checks the exit code, the stderr text, the absence of a stack frame, and that not even the always-on `.claude/` adapter was written.

**Known gap:** omp was not installed on the machine this release was built on. Every omp assertion in the test suite is against the generated `.omp/` tree and the bridge module's shape — the packed-tarball test confirms `templates/.omp/**` actually publishes, but nothing here observes omp's runtime behaviour. The three open verification items (does omp emit `session_start` on a post-compact continuation; omp's real base-URL key; omp's real auto-compact-window key) are recorded in `docs/AI_HANDOFF/tasks/TASK-008.md`.

Entries for 3.4.76 through 3.4.85 are archived in the repository at `docs/archive/CHANGELOG-3.4.76-3.4.85.md`. Entries for 3.4.0 through 3.4.50 (except 3.4.14 and 3.4.22) are archived in the repository at `docs/archive/CHANGELOG-3.4.0-3.4.50.md`. Entries for 2.7.0 through 2.8.0 are archived in the repository at `docs/archive/CHANGELOG-2.7.0-2.8.0.md`. Entries for 2.5.1 through 2.6.11 are archived in the repository at `docs/archive/CHANGELOG-2.5.1-2.6.11.md`. Entries for 3.0.0 through 3.3.3 are archived in the repository at `docs/archive/CHANGELOG-3.0.0-3.3.3.md`. Entries for 2.1.0 through 2.2.16 (except 2.2.1) are archived in the repository at `docs/archive/CHANGELOG-2.1.0-2.2.16.md`; entries for 1.0.0 through 2.0.7 at `docs/archive/CHANGELOG-1.0.0-2.0.7.md` (neither is shipped in the npm package).
