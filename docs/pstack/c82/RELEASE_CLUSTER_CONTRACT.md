# RELEASE_CLUSTER_CONTRACT — contract id `RCC-01`

> Written contract the five deferred release playbooks cite instead of
> re-deriving their forge-access and authorization story. Source: C82 CENSUS
> deferral-cluster note (one design unblocks five playbooks) + per-row
> Cursor-dependency fallbacks; SPEC §10 FR-007; ARCH §Safety Boundary; BL-008
> Codex advisory contract (shipped C84).
>
> Status: `contract` — cited by CENSUS rows PB-U13/14/17/18/23; consumed by
> the future task files that implement each playbook. Docs contract only —
> RCC-01 ships no code and claims no live enforcement.

## Scope

The release deferral cluster — every playbook this contract covers:

| Playbook | One-line purpose | CENSUS decision |
|---|---|---|
| PB-U13 — Babysit | drive an open PR toward merge-ready: CI status, review comments, conflicts | `defer` |
| PB-U14 — Shipping | independently verify a green stack and land verified contiguous changes in order | `defer` |
| PB-U17 — Autopilot Full | split work into independent PRs, verify each merge-ready, land each independently | `defer` |
| PB-U18 — Autopilot Stack | build + verify each layer of a linear stacked-PR series; operator lands | `defer` |
| PB-U23 — Opening a PR | package finished local work into a review-ready PR (ordered commits, conventional title, briefing body) | `defer` |

Every step the cluster needs reduces to eight step classes:

1. **branch/commit** — create branches, stage, commit (`git`).
2. **push** — push a feature branch (`git push`; never to default without §4 authorization).
3. **PR create** — open/update the PR (`gh pr create` or forge REST).
4. **status checks** — read CI + check runs + review threads (`gh pr checks`, `gh pr view`, `gh api`).
5. **conflict/comment resolution loop** — fix, push, re-check (composes 1–4).
6. **release create** — cut a release (`gh release create`, tag).
7. **publish** — push an artifact to a registry (`npm publish` family).
8. **merge/land** — `gh pr merge`, `git merge` into default + push.

Future task files cite `RCC-01 §<section>` (e.g. `RCC-01 §Land-authorization
boundary`) rather than restating this material.

## Per-engine capability matrix

Capability question per row: can the engine *perform* the step class at all,
and is the land-authorization gate *enforced* or merely advisory?

| Step class | Claude Code | omp | Codex |
|---|---|---|---|
| branch/commit | `git` over Bash — full | `git` over Bash — full | `git` over shell — full |
| push (feature branch) | `git push` over Bash — full | `git push` over Bash — full | `git push` over shell — full |
| PR create | `gh pr create` / forge REST over Bash — full | same — full | same — full |
| status checks | `gh pr checks` / `gh pr view` / `gh api` over Bash — full | same — full | same — full |
| conflict/comment resolution loop | composes the rows above — full | same — full | same — full |
| release create | `gh release create` + `git tag` over Bash — full, irreversible-write gated | same — full, gated | same — full, gate advisory |
| publish | registry CLI over Bash — full, irreversible-write gated | same — full, gated | same — full, gate advisory |
| merge/land | `gh pr merge` / `git merge` over Bash — full, irreversible-write gated | same — full, gated | same — full, gate advisory |
| authorization enforcement | deterministic — hook surface + deny rules can block the write before it fires | deterministic — rules/gates enforce where the host supports them | **advisory** — no hook surface; the gate is instruction-mediated (BL-008), the model is asked, not stopped |

Honest read: all three engines *reach* every step class through `gh`/git over a
shell — the upstream connector buys convenience, not capability. The engines
differ only on the last row: how the §4 authorization gate is enforced.

## Provider-API vs `gh`/git fallback

The upstream corpus assumes a forge/CI provider connector. Per playbook, which
steps the connector owns upstream and what the CLI fallback looks like:

| Playbook | Provider-API-dependent steps (upstream) | `gh`/git-over-Bash fallback | Lost on fallback |
|---|---|---|---|
| PB-U13 babysit | connector polling of check runs + review-thread state | `gh pr checks`, `gh pr view`, review threads via `gh api repos/{owner}/{repo}/pulls/{n}/comments` | connector convenience only — polling cadence becomes manual |
| PB-U14 shipping | connector-driven merge/land automation | per-unit verify receipts stay manual; `gh pr merge` / `git merge` + `git push` for the land step | none structural — independent verification was never the connector's job |
| PB-U17 autopilot-full | connector + parallel background agents (one PR-owner each) | sequential worktree waves (proven pattern: the handoff pipeline's own executor worktrees) + `gh` per PR | parallelism — a cost optimization, not a correctness requirement |
| PB-U18 autopilot-stack | connector stack metadata / restack | `git` branch chaining + `gh pr create --base <parent>`; per-layer verify stays manual | stack visualization — ordering is explicit git |
| PB-U23 open-PR | forge integration | `gh pr create` (or forge REST over `gh api`/`curl` via Bash) | none — the fallback is trivial; why CENSUS flags PB-U23 the group's lead entry |

Rule for future implementers: a playbook step may use provider API when the
host exposes it, but every step MUST have a `gh`/git-over-Bash equivalent
recorded here before the playbook lands — no step may be connector-only.

## Land-authorization boundary

Irreversible writes REQUIRE explicit user authorization in the current turn —
enforced deterministically where the host has a gate surface, never
model-assumed, never inferred from task framing, never carried forward from an
earlier turn unless the user re-states it.

The irreversible-write set for this cluster:

- **merge/land to the default branch** (`gh pr merge`, `git merge` + push to default)
- **push to the default branch** (any direct push bypassing PR review)
- **release cut** (`gh release create`, annotated tag pushed)
- **publish** (`npm publish` and registry-family equivalents)

Rules:

1. The agent MAY perform every *reversible* step autonomously — branch, commit,
   feature-branch push, PR create, status checks, fix loops, draft releases.
2. The agent MUST stop at each irreversible write and ask. `Ask the human` is
   part of the playbook contract (ARCH §Safety Boundary), not a courtesy.
3. Authorization is per-action: "land the stack" authorizes the described
   sequence once; a new merge later in the same session is a new authorization.
4. A model — including `unic-decision` — never authorizes. It may rank or
   select within the code-allowed set (ARCH §Safety Boundary); the
   irreversible-write gate stays deterministic + human.
5. BLOCKED names the boundary honestly: if authorization is required and not
   given, the run reports BLOCKED at that step — it does not soft-fail around
   it.

## Hook-free enforcement

Per the BL-008 Codex advisory contract (shipped C84):

- **Claude Code** — hook surface exists; the §4 gate can be enforced
  deterministically (deny rules, PreToolUse-class gates).
- **omp** — rule/gate surfaces enforce where the host supports them; the same
  deterministic posture applies.
- **Codex** — no hook surface. Enforcement is `advisory`: instruction-mediated
  gates the model is asked to honor, not a mechanism that can stop the write.
  The playbook still works on Codex because every step is CLI-mediated, but
  the §4 boundary there is a contract with the model, not with the runtime.

Honesty rule (SPEC FR-012, BL-008): no claim of enforced/live behavior may rest
on an advisory-only path. Docs and status matrices describing this cluster on
Codex say `advisory` / `instruction-mediated` — the word "enforced" is reserved
for hosts with a real gate. `INCONCLUSIVE`/`BLOCKED`, not implied success, is
the honest cell when a receipt class cannot fire on an engine.

---

*RCC-01 · BL-032 · C87 · Docs contract for the CENSUS release deferral cluster.*
