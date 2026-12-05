# Research: project-intelligence skill (2026-12-05)

Method: WebFetch summaries (a small model summarizes each page, so details are second-hand). Anything not seen is marked UNVERIFIED.
Observed means stated on the fetched page or file. Claimed means marketing.

## 1. Source notes

### arc42 - https://arc42.org/overview (docs.arc42.org NOT fetched: UNVERIFIED)
- Observed: 12 sections: Introduction & Goals; Constraints; Context & Scope; Solution Strategy; Building Block View; Runtime View; Deployment View; Crosscutting Concepts; Architectural Decisions; Quality Requirements; Risks & Technical Debt; Glossary.
- License: CC BY-SA 4.0 (template text). Maintenance: no release date on the page; footer shows copyright 2003-2026.
- Adopt: the 12 numbered sections as the stable spine. Skip empty sections but keep their ids.
- Do not adopt: verbatim arc42 template prose. It is ShareAlike, so write our own guidance and only reference the section names.

### C4 - https://c4model.com
- Observed: 4 levels (system context, containers, components, code). Supporting views: landscape, dynamic (runtime), deployment. Notation and tooling are not prescribed.
- License: CC BY 4.0. Maintenance: UNVERIFIED (only a 2019 talk is linked).
- Adopt: emit levels 1-3 plus deployment as Mermaid. Mermaid has a native `C4Context` / `C4Container` / `C4Component` syntax (from memory, UNVERIFIED here) but plain `flowchart` is more portable.
- Do not adopt: level 4 (code). It is too large to keep accurate and the symbol index already covers it.

### Backstage TechDocs - https://backstage.io/docs/features/techdocs/
- Observed: docs-like-code (Markdown beside source, MkDocs-based), a container or CLI (`@techdocs/cli`) generates the site, then it is published to storage. The page gives no detail on metadata or internals.
- Claimed: ease of setup, flexibility. License and maintenance: UNVERIFIED (Backstage is Apache-2.0 from memory).
- Adopt: docs live in the repo, are generated, and are versioned with the code. A per-component `catalog-info.yaml` style ownership/identity record is also worth copying (not fetched, UNVERIFIED).
- Do not adopt: the MkDocs/site-hosting pipeline. We only need Markdown files.

### Aider repo map - https://aider.chat/docs/repomap.html
- Observed: lists files and key definition lines. Files are graph nodes and dependencies are edges, ranked by a graph algorithm (referenced identifiers and chat relevance weigh in). Output is fitted to a token budget (`--map-tokens`, default 1000, may exceed). The page does not mention tree-sitter (I believe the code uses it - UNVERIFIED).
- License: Apache-2.0 (UNVERIFIED, from memory). Maintenance: UNVERIFIED.
- Adopt: a cheap import-graph with in-degree ranking, then trim to a token budget. This gives the LLM a bounded "key components" input.
- Do not adopt: tree-sitter or other native dependencies. Use regex/heuristic extraction in Node, and label such results `inferred`.

### DeepWiki-Open - https://github.com/AsyncFuncAI/deepwiki-open
- Observed: wiki generation from GitHub/GitLab/Bitbucket repos with diagrams and guided tours. About 18.5k stars. License: MIT. Last commit seen: 2026-11-26 (via API, though the message "fix: read GBK source files in codemap like the indexer does (#637)" could belong to another repo; treat as UNVERIFIED).
- RAG, embeddings and Mermaid use are NOT shown on the page: UNVERIFIED.
- Adopt: the idea of a structured wiki page tree plus Mermaid diagrams.
- Do not adopt: hosted embeddings/RAG. They give non-deterministic output and require a server. The UKit principle is deterministic collection.

### Microsoft hve-core - https://github.com/microsoft/hve-core
- Observed: `.github/agents/hve-core/documentation.agent.md` is a coordinator with modes audit, drift, author, validate. It disables model invocation and declares an `untrusted-content-boundary` skill. Drift is read-only: it compares changed paths against the target docs. It keeps a dated session file and uses `rpi-research` for evidence-critical work. It stops and reports when research is blocked rather than improvising. Formal assessments are routed to specialist planners.
- Also: `docs/architecture/ai-artifacts.md`, `docs/contributing/ai-artifacts-common.md` (validation and quality gates), markdownlint and cspell configs, and `THIRD-PARTY-NOTICES`.
- NOT found: a dedicated doc-drift workflow or prompt file (the repo tree fetch was truncated, so that is UNVERIFIED). No skill content was read.
- License: MIT, with some OWASP-derived skills under CC BY-SA 4.0. Maintenance: latest release `hve-core-v3.2.2` on 2026-03-23 (about 8 months old), 1,200 commits. The project warns that practices may change substantially.
- Adopt: the four modes (audit, drift, author, validate). Drift is read-only and scoped by changed paths. Keep an untrusted-content boundary when quoting repo text. Stop on blocked evidence instead of guessing.
- Do not adopt: the heavy RPI multi-agent orchestration. Do not copy CC BY-SA skill content.

### Repomix - https://github.com/yamadashy/repomix
- Observed: secretlint scan is on by default and flagged files are excluded from the output (`--no-security-check` disables it). Output formats: XML (default), Markdown, JSON, plain. Per-file and total token counts use `gpt-tokenizer`, default `o200k_base`, also `cl100k_base`. Heuristic detection, so the user must review before sharing.
- Worker code (`src/core/security/workers/securityCheckWorker.ts`): uses `@secretlint/secretlint-rule-preset-recommend` through `@secretlint/core`, no custom options. It runs on file contents plus git diff and git log. The result per item is path, type (`file`, `gitDiff`, `gitLog`) and messages. Items are batched 50 per worker task.
- License: MIT. Latest release: v1.19.0, 2026-11-08 (from the GitHub API). Active.
- Adopt: the same scan scope (files plus git diff and log), exclude-on-hit, and a report listing path and rule but never the secret value.
- Do not adopt: a secretlint dependency in a zero-dependency installed script. Port a small regex set instead (see 6). Treat the scan as heuristic, never a guarantee.

### gitingest - https://github.com/cyclotruc/gitingest
- Observed: converts a repo or directory into a digest with a summary (size, token count), a directory tree and content. Tokens via `tiktoken`. License: MIT. Latest release v0.3.1, 2025-07-31 (about 16 months old, a weak maintenance signal).
- Adopt: the digest shape (summary, tree, content).
- Do not adopt: a full content dump. We emit evidence-linked docs, not raw code.

### Docusaurus versioning - https://docusaurus.io/docs/versioning
- Observed: a command copies `docs/` into `versioned_docs/` with a versioned sidebar and adds the name to `versions.json` (newest first). Snapshots are NOT immutable: maintainers can edit them. It advises not versioning every patch and keeping few active versions.
- License: MIT (UNVERIFIED, from memory). Maintenance: UNVERIFIED.
- Adopt: a `versions.json`-style index, newest first, and a snapshot as a plain directory copy.
- Do not adopt: mutability. We need immutability, so add per-file content hashes plus a manifest hash and verify them on read.

### Agent Skills spec - https://agentskills.io/specification
- Observed in full. Details in 7. Specification license: UNVERIFIED.

### ADR - https://adr.github.io
- Observed: an ADR records one consequential decision with rationale and consequences. Links to the Nygard template and a comparison of 7 templates. Tooling list not seen. License: "some rights reserved" (unspecified). MADR is NOT described on the page.
- Adopt: arc42 section 9 as an index of ADR-like entries (id, status, context, decision, consequences). Prefer decisions already recorded in the repo's `docs/adr/` or `docs/decisions` folder, found by globbing.
- Do not adopt: inventing decisions. If rationale is not in the code, commits or docs, mark it `unknown` rather than guessing.

## 2. Synthesis

### 2.1 Canonical section ids (stable; never renumber, never reuse)
Ids are `PI-NN` (arc42 number). Titles may change but ids may not. Every section is always present; an empty one says `Status: not-applicable` plus a reason.

| id | arc42 section | Content and Mermaid view |
|---|---|---|
| PI-01 | Introduction & Goals | purpose, stakeholders, top quality goals |
| PI-02 | Constraints | tech, org, conventions (engines, node versions, licenses) |
| PI-03 | Context & Scope | C4 L1 `flowchart` of system and external actors |
| PI-04 | Solution Strategy | key technology and structure choices |
| PI-05 | Building Block View | C4 L2 containers and L3 components, one subsection per component with a stable `component_id` |
| PI-06 | Runtime View | key flows as `sequenceDiagram` (C4 dynamic) |
| PI-07 | Deployment View | C4 deployment: CI, packaging, install targets |
| PI-08 | Crosscutting Concepts | config, logging, security, error handling |
| PI-09 | Architectural Decisions | ADR index, each entry `ADR-NNN` |
| PI-10 | Quality Requirements | scenarios, tests, gates |
| PI-11 | Risks & Technical Debt | known risks, TODO clusters, stale areas |
| PI-12 | Glossary | terms |
| PI-A1 | Appendix: Evidence Index | every claim id mapped to its evidence |
| PI-A2 | Appendix: Open Questions | all `unknown` items |

Claim ids are `<section>.<slug>`, for example `PI-05.hooks-runtime`. They are stable once minted; removed claims leave a tombstone.

### 2.2 Evidence status taxonomy
Every claim carries exactly one status plus evidence references.
- `verified`: the script observed it directly (file exists, symbol found, config value read). Cites `path:line` plus a hash.
- `inferred`: derived from heuristics or naming (import graph, regex extraction). Cites the inputs.
- `documented`: stated in repo docs only and not checked against code. Cites the doc path.
- `assumed`: LLM judgment with weak or no evidence. Must be listed in PI-A2.
- `unknown`: evidence was sought and not found. Never filled with a guess.
- `stale`: was verified, but drift validation now fails it.
- `not-applicable`: the section or claim does not apply, with a reason.
Rule: an LLM may only set `verified` using a script-produced evidence id. Anything else is capped at `inferred`.

### 2.3 Snapshot metadata (immutable directory `snapshots/<version>/` plus `versions.json`)
- `snapshot_id` (monotonic or `YYYYMMDD-<shortsha>`), `schema_version`, `generator` (name, version), `created_at` (UTC ISO 8601).
- Source provenance: `repo_root_name` (not an absolute path in exports), `vcs.commit`, `vcs.branch`, `vcs.dirty` (bool), `vcs.dirty_files_hash`, `vcs.remote_sanitized`.
- Inputs: `collector_version`, `include_globs`, `exclude_globs`, `file_count`, `total_bytes`, `token_count` (with tokenizer name), `languages`.
- Integrity: per-file `sha256` of the document, `manifest_sha256`, `evidence_fingerprint` (hash of the sorted evidence list), `parent_snapshot_id`.
- Model provenance: `synthesized_by` (engine, model id), `prompt_hash`, `skill_version`. Provenance only, no secrets.
- Quality: counts per evidence status, `drift_check` result at creation, `redaction` summary (count of secrets removed, rules matched, no values).
- Rule: snapshots are write-once. Verify the manifest on read and refuse to overwrite. Docusaurus snapshots are mutable, so this is our own addition.

### 2.4 Drift detection (deterministic, script-run, read-only)
1. Reference validity: every `path` cited in evidence still exists (`fs.stat`), line ranges are in bounds, and relative Markdown links and anchors resolve.
2. Symbol existence: a regex or ctags-like check that the cited function, class, export or CLI flag still appears in the cited file (word-boundary match). Fall back to a repo-wide search to catch moves, and report `moved`.
3. Fingerprints: per-evidence `sha256` of the cited file (or normalized range with whitespace collapsed). Changed hash gives `changed`. If the symbol is intact, the claim is `stale-soft`, otherwise `stale-hard`.
4. Component fingerprint: hash of the sorted (path, file hash) list of the component's files, to detect any change in the area cheaply.
5. Scope: use `git diff --name-only <snapshot commit>..HEAD` to restrict checks (hve-core drift mode is also scoped by changed paths). Also flag new top-level dirs, manifests or entry points that no section covers (`uncovered`).
6. Output is a machine-readable JSON report (counts per result, ids of affected claims). The LLM then repairs only the affected claims.

### 2.5 Comparison across snapshots (evolution report)
- Component identity is a stable `component_id` (slug), separate from its path. Match in this order: (1) same `component_id`; (2) same path set; (3) git rename detection (`git diff -M --name-status` between the two commits, mapped onto file sets); (4) file-set Jaccard similarity of at least 0.6 on content hashes, plus symbol-name overlap as a tiebreak; (5) otherwise add or remove.
- Record every decision as `matched_by: id|path|git-rename|similarity|none` with a score, and emit `renamed_from`, so the LLM only narrates results and ambiguous matches (score 0.4-0.6) go to it flagged as `inferred`.
- Diff by claim id per section: added, removed, changed (evidence hash differs), status transitions (verified to stale), and metadata deltas (file count, tokens, dependencies).
- The LLM writes only the semantic narrative (why it matters, risks) and must cite the diff items.

### 2.6 Secret scanning and license constraints
- Repomix uses secretlint `preset-recommend`, which (from memory, UNVERIFIED) covers AWS, GCP, GitHub tokens, Slack, npm tokens, private keys, basic auth in URLs and similar. Hits are excluded, not masked.
- Port a small regex set (all MIT-compatible when written ourselves): `-----BEGIN [A-Z ]*PRIVATE KEY-----`, `AKIA[0-9A-Z]{16}`, `gh[pousr]_[A-Za-z0-9]{36,}`, `xox[baprs]-[A-Za-z0-9-]{10,}`, `npm_[A-Za-z0-9]{36}`, `AIza[0-9A-Za-z_-]{35}`, `sk-[A-Za-z0-9]{20,}`, JWT `eyJ...\.eyJ...\....`, `://user:pass@` URLs, plus `(secret|token|password|api[_-]?key)\s*[:=]\s*['"][^'"]{8,}`. Add a high-entropy string check as a heuristic.
- Never scan only the output. Scan inputs (files, git diff, git log), the generated docs, and the export. Always skip `.env*`, key files and `*.pem` by path.
- Replace with `[REDACTED:<rule>]` in exports, record rule and count only, never the value. If a scan fails or errors, the export fails closed.
- Also sanitize absolute paths, usernames, hostnames, internal URLs and emails in exports.
- Licenses: repomix, gitingest, DeepWiki-Open, secretlint, hve-core (mostly) are MIT, so copying patterns is fine and ideas are free. If we copy code, keep the copyright notice. Do not copy hve-core's CC BY-SA 4.0 OWASP-derived skills or arc42 template text (ShareAlike would infect our output); C4 text is CC BY (attribution). Vendoring secretlint as an npm dependency is permitted but breaks the lightweight constraint.

### 2.7 Agent Skills spec constraints (https://agentskills.io/specification, fully observed)
- Layout: `skill-name/SKILL.md` (required) plus optional `scripts/`, `references/`, `assets/`. Reference files stay one level deep from SKILL.md, use relative paths, and are focused so they load on demand.
- `name`: required, 1-64 chars, lowercase letters/digits/hyphens, no leading, trailing or consecutive hyphens, must equal the parent directory name. So `project-intelligence` (20 chars) is valid.
- `description`: required, 1-1024 chars, covers what it does and when to use it, with trigger keywords.
- Optional: `license`, `compatibility` (1-500 chars), `metadata` (string to string map; use unique keys), `allowed-tools` (space-separated, experimental, e.g. `Bash(git:*) Read`).
- Body has no format restrictions. Keep SKILL.md under 500 lines and under about 5000 tokens. Metadata is about 100 tokens at startup.
- Validate with `skills-ref validate ./my-skill` (https://github.com/agentskills/agentskills/tree/main/skills-ref). Not run here.
- Design implication: SKILL.md holds the workflow and rules, `references/section-guide.md` and `references/evidence-taxonomy.md` hold detail, `scripts/collect.mjs` (and later `drift.mjs`, `compare.mjs`, `export.mjs`) hold the deterministic work. Whether UKit's own skill-quality rules add stricter limits: check `.claude/skills/skill-quality/SKILL.md` (not read).

## 3. Open items (UNVERIFIED / not fetched)
- docs.arc42.org, Backstage internals and license, aider code and license, Docusaurus license, MADR template, skills-ref license.
- Whether DeepWiki-Open uses RAG/embeddings (assumed yes from general knowledge).
- Whether hve-core has a documentation skill with drift prompts (the agent references one; its contents were not read).
- Exact rule list of secretlint preset-recommend.
- Mermaid native C4 syntax stability.
