# /ukit:uiux — UI/UX design, build, audit, verify in a real browser

**Role: ORCHESTRATOR**
**Tool: Bash (`node`)**
**Model: code model** (sonnet · unic-code)

---

Arguments are natural language (EN or VI). You run the helper yourself; never ask the user to type commands. Skill: `.claude/skills/uiux/SKILL.md` with lazy `references/`. On omp and Codex the same flow runs from natural language through the `uiux` skill; Codex has no hooks, so run `route` yourself first.

```
node .claude/ukit/uiux/uiux.mjs route "<goal>" [--files a,b]
node .claude/ukit/uiux/uiux.mjs <context [--refresh]|detect|capabilities|memory|verify|review|critique> ...
```

Exit codes: 0 ok, 2 partial/limited (never report as pass), 3 owner STOP, 4 usage or refused target.

## Modes (inferred from the words)

| Intent (EN / VI) | Mode |
|---|---|
| default, "improve", "make it better", "đẹp hơn", "cải thiện giao diện" | **improve** (execution) |
| `audit`, review, analysis, proposal, "chỉ đánh giá", "đề xuất", "nhận xét" | **read-only**: no source edits; running the app and verification are allowed |
| `polish`, "tinh chỉnh", "chau chuốt" | **polish**: refine details, keep the current look |
| `system`, "design system", "hệ thống thiết kế", tokens | **system**: memory + token/component inventory + consolidation plan; migrations are deliberate |
| `redesign`, "làm lại giao diện" | **redesign** (deep): consequential change, see Confirmation |
| mobile, responsive, "trên điện thoại" | responsive focus, mobile viewports first |
| a11y, accessibility, "khả năng tiếp cận" | accessibility focus (`accessibility.md`) |

Empty args: inspect the app, choose the highest-value surface by user impact and effort, state why, and improve it.

## Flow (improve)

1. `route "<goal>"` (add `--files` when known): note depth, surface, approach, `Load:` modules, memory path.
2. Load the listed references lazily. `memory show --scope <file|route>`; if none, infer from source tokens and a render.
3. Inspect the current UI: read the relevant components and styles, run the app if authorised (project script), `capabilities`, `verify --label before` for existing UI.
4. Direction: one sentence of intent, a prioritized problem list (objective before subjective), a short plan; apply the "would any similar prompt produce this?" check.
5. Implement within scope: reuse components and tokens, no new UI library, consolidate duplicates in scope, remove orphaned code, never hide features.
6. Walk states and workflows (loading, empty, error, permission, success, long content).
7. `verify --label after --baseline <beforeRun>` with viewports, theme, `--keyboard`, steps as depth requires (`references/verification.md`).
8. Look at the screenshots only if you can see images (Read the PNGs) or delegate to `ukit-vision-analyst`; then `review record`. Otherwise report visual inspection not performed.
9. `critique --depth <d> --runs <ids>`; refine while objective findings shrink (light 1, standard 2, deep 3 cycles).
10. Standard/deep: `memory decide` for verified decisions. Finish with the report.

Read-only mode stops after step 4 with findings in the `critique-polish.md` format (verification still allowed, no edits). Polish keeps the identity and touches only details. System mode adds `memory init|show`, a token/component inventory, a consolidation plan, and migration steps (callers first, delete legacy last).

## Confirmation

Ask only for: a consequential direction change (replacing the existing look in `redesign`: one plain yes/no before editing), scope expansion beyond what was asked, destructive operations, or authorisation (non-local hosts, production data, external services). Plain yes/no, never a typed phrase; the owner's STOP wins. Everything else: decide, state the assumption in one line, proceed.

## Rules

1. Never stop after recommendations unless read-only was asked: continue to edit and verify the same turn.
2. Precedence: owner/safety, product workflows, accessibility and correctness, existing design system, task direction, upstream guidance, generic defaults. Never average styles.
3. Be honest: separate code verification from visual verification; never fabricate evidence; exit 2 is partial.
4. Dev/test instance only; no production data or destructive submits; no screenshots to external services without authorisation.
5. The main agent owns decisions; advisors advise and gate nothing.

## Report (end of every run)

- What changed (files, behaviour) or what was found (read-only).
- Evidence: run ids and paths under `.ukit/storage/uiux/evidence/`, viewports/themes/states covered.
- Objective findings: fixed vs remaining, with severity.
- Visual inspection status: performed (by whom) or not performed, and why.
- Tests and checks run; limitations and unverified checks.

Reference detail: `.claude/skills/uiux/SKILL.md` and `references/`.
