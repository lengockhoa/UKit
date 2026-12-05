# Project Intelligence document template

Section ids are stable across versions (semantic anchors for update/compare). Titles may be adapted; ids never change meaning. Section names follow the arc42 structure (arc42 is CC BY-SA; only its section names are referenced). Views follow C4 levels (context, container, component, dynamic, deployment).

## Frontmatter (the helper rewrites it at snapshot time)

The draft needs only:

```yaml
---
doc_type: project-intelligence
schema_version: 1.0
project_id: <stable id, e.g. package name slug — reuse the previous snapshot's>
mode: generate
scope: ["."]
source_fingerprint: <from collect>
evidence_collected_at: <collect collectedAt>
previous_snapshot: <id or null>
status: complete | partial
---
```

`snapshot` adds snapshot_id, generated_at (with offset), commit, branch, dirty, vcs, analyzed_root, excluded counts, generator, methodology_version, missing_sections, redactions, content_sha256.

## Body

~~~markdown
# <Project> — Technical Intelligence

## PI-01 Introduction, purpose and goals
Executive technical summary (5-10 lines, never a substitute for the detail below); product capabilities; business domain and key workflows; stakeholders/audiences; top quality goals.

## PI-02 Requirements and constraints
Runtime/engine versions, platforms/architectures, licences, organisational and convention constraints, compatibility promises. Technology stack table (language, framework, key libraries with versions from manifests).

## PI-03 System context and scope
C4 level-1 Mermaid `flowchart`: the system, users, external systems/integrations. Repository inventory summary (from facts: files, languages, top directories, monorepo packages).

## PI-04 Solution strategy
Key technology and structural choices and why (only cite rationale that exists in ADRs/docs/commits; otherwise mark `inference`).

## PI-05 Building blocks (component registry)
Container view (deployables) then one subsection per significant component:

### PI-05.<component_id> <Name>
- component_id: <stable id; keep the previous snapshot's id after moves/renames; add `renamed_from:` when known>
- Responsibility · Source: `path/` · Key symbols with refs
- Interfaces (public/internal, inputs/outputs) · Dependencies · Callers/consumers
- Lifecycle, state ownership, configuration · Security implications · Failure behaviour
- Verification: tests (paths) + evidence status · Limitations / technical debt · Related ADRs

Dependency relationships between components (Mermaid `flowchart` from imports, cited).

## PI-06 Runtime view
3-6 key scenarios as Mermaid `sequenceDiagram`, each step cited. Mark static-only flows `source-confirmed`, observed ones `observed-runtime`.

## PI-07 Deployment, build, packaging and release
Build scripts, CI workflows, artefacts, deployment targets, release process, cross-platform support (verified vs claimed targets).

## PI-08 Crosscutting concepts
Configuration and environments; data architecture and schemas; API/interface contracts; state, session, cache, persistence; security and authorisation; error handling and recovery; observability; performance and resource usage; frontend/UX architecture where present. Each as a subsection only when applicable.

## PI-09 Architecture decisions
Index of existing ADRs/decision records (`ADR-NNN` → path). Undocumented decisions visible in code are listed as `inference`, never given invented history.

## PI-10 Quality, testing and evaluation
Test inventory (from facts), test types, gates, coverage claims with evidence status; benchmarks.

## PI-11 Risks, technical debt and current state
Known risks, debt clusters (TODO/FIXME clusters, duplicated implementations, dead code as `suspected-dead`), current development state, roadmap / incomplete work (`documented-only` unless implemented).

## PI-12 Glossary
Project terms.

## PI-A1 Evidence index
Table: claim id (`PI-05.router.lifecycle`) → status → references → tests. Reused-in-update content marked `reused from <snapshot_id>`.

## PI-A2 Open questions and limitations
Every `unknown`, `hypothesis`, unanalysed area, excluded scope, tooling limits.

## PI-A3 Machine facts and AI navigation
"Start here" list for an AI reader (entry points, top files per question). Then the machine block used by docs-only comparison:

```pi-facts
{ "schemaVersion": "1.0", "collectedAt": "...", "sourceFingerprint": "...",
  "inventory": {...}, "dependencies": [...], "tests": {"files": N},
  "components": [ {"id": "router", "name": "Skill router", "path": "src/router", "keyFiles": ["src/router/index.js"], "renamedFrom": null, "aliases": []} ] }
```
Copy inventory/dependencies/tests from collect output verbatim; components are the curated registry of PI-05 (ids identical).
~~~

## Adapting to project type

- Web app: emphasise PI-05 frontend/backend split, PI-08 auth, data, API; PI-06 request flows.
- Library / native: public API and ABI, memory ownership, concurrency, platform matrix, performance in PI-08; versioning in PI-07.
- CLI / tooling: command surface, config resolution, filesystem side effects.
- AI agent framework: model routing, context engineering, tools/skills, orchestration, decisions, permissions, verification as PI-05/PI-08 subsections.
- Data pipeline: data flow, schemas, scheduling, idempotency, backfills.
Never force sections from one type onto another; never omit significant architecture because the template did not foresee it.
