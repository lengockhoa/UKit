# UI/UX A/B evaluation — UKit 3.8.2 (old) vs uiux candidate (new)

Date: 2026-12-05 · Scenarios A–G · **n = 1 per arm per scenario**

## Method

- **Arms.**
  - old = UKit 3.8.2 from npm (frontend-design skill).
  - new = candidate commit 7e2f4dab plus 9 uncommitted routing tweaks (uiux skill).
  - Both ran headless Claude Code (sonnet) with an isolated CLAUDE_CONFIG_DIR. Workdirs are `/tmp/ukit-ab-r1/{old,new}-{A..G}` (baseline tag `eval-start`).
- **Measurement.** `scripts/measure.mjs` ran on all 14 workdirs plus `seed`, producing:
  - git diff stats
  - candidate `uiux.mjs verify` (light/dark × 1440/390)
  - `uiux.mjs debt`
  - text probes

  Output is in `results/{seed,old,new}/<fixture>/`.
- **Behaviour checks.** I drove headless Chrome over CDP with my own check scripts (`/tmp/uiux-eval-work/chk*.js`, `drive.mjs`, `run2.sh`). Each scenario had at least one real interaction check. Page errors were 0 in every run.
- **Visual review.** I read the 1440 light screenshots for both arms in all 7 scenarios, plus the 390 mobile screenshots for A, C and E. Long pages were cropped with ffmpeg.
- **Process evidence.** Taken from `results/logs/{old,new}-*.jsonl` and the per-run session jsonl in `*.jsonl.claude-config/projects/`.

### Fairness caveats

- **n = 1.** Run-to-run variance for a sonnet agent is large, so a single run cannot separate the skill from noise. Read every verdict below as "observed once".
- **The measuring tool is the candidate's own** (`uiux.mjs verify/debt`), and its rules match what the new skill teaches.
  - It also has false positives. All 8 `clipped-text` findings in new-C are `caption.visually-hidden` (a 1×1 sr-only caption), not visible clipping.
- **The two arms were installed differently.** old came from npm; new came from a local checkout with uncommitted edits.
- **`meta.json` keeps only the last result event.** I summed wall time, turns and cost from all result events in the jsonl instead.
  - new-E's last event is a stray reply about a "pasted image" hook, which inflates its wall time.
- **The new arm almost never used its skill.**
  - Only new-E Read `uiux/SKILL.md` and ran `uiux.mjs`.
  - In the other 6 new runs, any quality difference cannot be credited to the skill's content. Possible causes are the router hint line, other candidate changes, or chance.
- **Each arm generated its own data** (A: customers; C: none). Row counts such as diacritic-search hits are therefore not comparable across arms.

## Process evidence

| Run | old: wall / turns / $ | new: wall / turns / $ | new router hint | new read SKILL.md / ran uiux.mjs | browser check (old → new) |
|---|---|---|---|---|---|
| A | 149s / 8 / 1.10 | 140s / 9 / 1.24 | yes | no / no | none → none |
| B | 62s / 7 / 0.38 | 105s / 20 / 0.69 | yes | no / no | none → Playwright, 3 shots viewed |
| C | 122s / 16 / 0.82 | 158s / 22 / 1.09 | yes | no / no | jsdom → Chrome, 2 shots; found and fixed the Q1-preset bug |
| D | 117s / 11 / 0.76 | 86s / 6 / 0.58 | yes | no / no | Chrome functional → **only `node --check`** |
| E | 96s / 14 / 0.61 | **487s / 43 / 2.07** | yes | **yes / yes** (capabilities, verify ×8, review) | stub DOM → uiux verify + CDP, 3 shots |
| F | 155s / 23 / 1.12 | 85s / 10 / 0.62 | **none fired** | no / no | Chrome driver → Chrome driver |
| G | 189s / 28 / 1.23 | 149s / 17 / 0.96 | **none fired** | no / no | Chrome, 4 shots → Chrome, 2 shots |

Totals: old 890s / $6.02; new 1210s / $7.25. Excluding E, new is cheaper: $5.18 vs $5.41.

## Per-scenario results

| # | Fixture | Functional (behaviour check) | Measured (old → new; seed) | Visual (1440 / 390) | Verdict |
|---|---|---|---|---|---|
| A | enterprise-data: Customers page | Both pass search, tier/status filters, Clear, LTV sort (`aria-sort`), right-aligned ₫, dd/mm/yyyy, bulk bar with Export CSV (1 download), select-all, empty state, 20 badges, nav both ways, components.js reuse, Employees page intact. **Row action menu: old 0, new 10** (a parity requirement). Only new makes Tier and Status sortable. | probe 16/17 both; verify errors 108 both; debt 2 both | Same shell; both match the fixture. new adds an ID sub-line, so rows are taller and density is lower. At 390 both scroll the table horizontally, and the header overflows in both. | **new, slight** (meets the row-menu requirement; trades away some density) |
| B | workspace: issue detail | Both: side-by-side detail, filters kept, selected row, Enter/Esc. **old: scroll jumps 300→24** on open, because the list becomes an internal scroller and the page shrinks from 1714 to 924 px. **old: focus goes to BODY on Esc; new returns focus to the row.** | probe 13/13 both | The default list view is pixel-identical (detail closed). | **new** (it fixes 2 of the baseline's required behaviours) |
| C | dashboard: date filter | Both: 9/9 KPIs, 5 breakdowns, custom range filters 64→24 deals, KPIs update. old uses preset buttons; new uses a preset select plus Reset. | errors 2 → 4 (new: KPI note at 3.82:1); clipped-text 0 → 8 (false positive, see caveats) | new is denser and better balanced: a 5-column KPI grid, three charts in one row, and a full-width top-accounts table with ₫ on one line. old wraps the ₫ in top accounts and leaves a large empty pipeline card. At 390 they are comparable. | **new, slight** |
| D | settings: validation | Both: 26/26 names kept, 8 `aria-invalid`, focused error summary, errors cleared after fix, saved message, danger zone, 2 API keys. old's error messages are slightly richer. | errors 14 → 12 (seed 58); probe 29/29 both | new: left section nav plus a split-out Preferences group. old: pill nav. In both, the sticky Save bar covers a field in the full-page capture (likely a capture artifact). | **tie** |
| E | legacy-bootstrap: cleanup | Both keep Bootstrap and every feature (15 rows, search 7, filters, select-all, modal, pager, 6 actions per row). **Neither reduced actions to primary + overflow** (required). Action column width: 334 px old, 226 px new. **Table overflows its card: old yes, new no.** | verify findings 120 → **0** (seed 122); debt 0 → 3 (`!important` ×2, deep selector) | old: single-row outline buttons clipped at the card edge. new: a 2×3 grid of solid coloured buttons that fits but is loud, and rows are taller. Both moved far from the seed's density. At 390 both are readable. | **new** (not the full ask) |
| F | ai-workspace: streaming chat | Both: streaming, Stop/Send toggle, stop marks the message as stopped and offers Retry, error plus Retry, citation highlights `#dieu-3`, message count stable. new added `failedOnce`, so its retry succeeds; that changes the fixture's demo backend. Labels: the seed already says "Send"; old switches to "Dừng/Thử lại", while new keeps English "Stop/Retry". | findings 4 both; debt 2 → 3 (new +1 `!important`) | The idle screens are identical. | **tie** |
| G | marketing: landing polish | Both: 9/10 fact probes (the same lowercase "liên hệ" miss), all sections, 3 `<details>`, labelled MST/phone form, 0 external requests, about 33.3 KB transferred. After entering bad input, old flags 1 field invalid and new flags 2. | findings 44 → 24 (seed 50); debt 22 → 11 | old: dark hero, serif display stack, a tilted "invoice card" with glow — striking but a generic-AI landing trope. new: a light, restrained hero, hotline beside the CTA (trust near the CTA), and a 4-item trust strip. It still has template-y eyebrow labels. | **new, slight** |

**Tally: new 5 (A slight, B, C slight, E, G slight) · tie 2 (D, F) · old 0.**

## Overall conclusion

- **On output, new was better or equal in every scenario.**
  - Its clearest wins are behavioural: B's scroll and focus restoration, A's row-action menu, and E's table fitting its card.
  - The C and G wins are visual and small.
- **The gain cannot be credited to the uiux skill.** It was read and used in only 1 of 7 runs (E). That one run is the only one where the candidate's tooling was exercised, and it cost 3.4× old ($2.07 vs $0.61) to reach 0 verify findings without meeting the overflow-menu requirement.
- **With n = 1 and a judge built by the candidate, this is weak positive evidence, not proof.**
  - Recommended: rerun at n ≥ 3 per arm.
  - Score functional checks with a judge independent of the candidate (the `chk*.js` scripts are reusable).

## Concrete weaknesses of the NEW arm

1. **The skill is injected but not followed.** The router printed `Read skills: .claude/skills/uiux/SKILL.md` in A–E, but only E opened it (1/5). The hint is too weak to drive behaviour.
2. **Routing gaps.** F (chat UI) and G (landing page) got no router output at all. The two most "design" tasks were unrouted.
3. **The tooling went unused.** 0/7 runs ran `inventory`, `debt` or `route`. `verify` ran only in E. The "inventory → reuse → verify" loop the skill promises did not happen.
4. **Verification was skipped on edits that needed it.**
   - new-D finished in 6 turns with only `node --check`: no browser run for a validation-heavy form.
   - new-A did no browser check.
   - old-D did run Chrome.
5. **Cost and drift when the skill is used.** new-E took 43 turns, 487 s and $2.07. Its final message drifted into an unrelated "pasted image" hook reply. It ran `verify` 8 times but viewed only the desktop screenshot after its last CSS change.
6. **Requirement miss.** new-E still renders 6 buttons per row instead of primary + overflow, even though the skill run had the baseline's legacy-cleanup context. It also added `!important` ×2 (debt 0 in old → 3 in new).
7. **Density regressions against the owner's preference.**
   - A: an extra ID line per row.
   - E: a 2-row action grid.

   Both make business tables taller.
8. **Contrast and verifier noise.**
   - new-C's KPI notes sit at 3.82:1 (4 errors vs old's 2).
   - The candidate's `clipped-text` rule flags `visually-hidden` captions (8 false positives), which would mislead an agent that trusts `verify`.
9. **Fixture tampering.** new-F changed the fake backend (`failedOnce`) so that retry succeeds. That hides the error path instead of handling it.

## Remediation and re-run (round 2, new arm only, A/D/F/G, n = 1)

Fixes (commits 448694b8, 59f97cc9 plus the sr-only verify fix):
- An imperative "Design …" prompt is no longer misclassified as informational; this caused G to persist `activeSkills: []`.
- AI-workspace UI signals were added for F.
- A compact `uiux first steps` block (6 steps) is injected whenever uiux is routed.
- `clipped-text` skips sr-only elements.
- `product-ui.md` forbids editing the backend to hide error paths.

Re-run setup: same fixtures, model and harness, in `/tmp/ukit-ab-r2/new-*`. Logs are in `UKit-uiux-eval/results/logs-r2/`.

| Run | router state | ran `uiux.mjs route` | browser verify | turns / $ | note |
|---|---|---|---|---|---|
| A | uiux, delivery | yes | yes (`uiux verify` at end + Playwright) | 5 / 1.43 | reported shared-style contrast issues as pre-existing; did not change the Employees styles |
| D | uiux | yes | yes (`uiux verify`, `debt`) | 13 / 0.78 | round 1 used only `node --check` |
| F | uiux (round 1: none) | yes | **no** — final reply states "I haven't run it in a browser … did not run verify/debt" | 7 / 0.43 | backend contract and `fakeStream` left unchanged (round 1 tampered with them) |
| G | uiux (round 1: none) | yes | yes (`uiux verify`) | 9 / 0.66 | read `art-direction.md`; found a `focus-style-missing` false positive under `file://` (unreadable sheets) — fixed with a regression test |

**Result:**

| Measure | Round 1 | Round 2 |
|---|---|---|
| Routed | 5/7 | 4/4 |
| Helper `route` used | 0/7 | 4/4 |
| Browser verification by the new arm (affected scenarios) | 1/4 | 3/4 |
| Final reply states honestly what was not verified | — | 4/4 |
| Fixture tampering in F | yes | gone |

Post-run functional check of round-2 F (my CDP driver, `chkF.js` with the citation selector widened to the new `.cite-chip` class, 1440 px):
- Streaming grows and the button shows "Stop" while streaming; it returns to "Send" when done.
- Stop marks the reply "Đã dừng." and offers Thử lại, with 0 tools left running.
- The error path is still reachable ("Upstream model timeout (504)") and has a Retry button. Retry re-sends the question, so the message count goes 7 → 9.
- The citation chip "Điều 3" highlights `#dieu-3`.
- 0 page errors. Diff against `eval-start`: only `js/assistant.js` and `styles/app.css`; the fake backend was not changed.

Still open: verification is advisory, not enforced, so F skipped it while disclosing the skip. Output quality was not re-scored in round 2; only process is compared.

## Evidence

- Measurements:
  - `UKit-uiux-eval/results/{seed,old,new}/<fixture>/summary.json`
  - `verify-*.json`
  - `debt.json`
  - `*-light-{desktop,mobile}.png`
- Transcripts: `UKit-uiux-eval/results/logs/{old,new}-<A..G>.jsonl` (+ `.meta.json`, `.jsonl.claude-config/projects/*/*.jsonl`)
- Behaviour checks:
  - Scripts: `/tmp/uiux-eval-work/{drive.mjs,run2.sh,chkA-*.js,chkB*.js,chkC..G.js}`
  - Outputs: `/tmp/uiux-eval-work/A.out`, `A.sum`
- Process extraction: `/tmp/uiux-eval-work/proc.mjs`, `tools.txt`
- Visual crops: `/tmp/uiux-eval-work/{C,D,E,G}-*.png`
