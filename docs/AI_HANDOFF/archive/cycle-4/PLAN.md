# PLAN — Cycle 4: UNIC 4-model orchestration + enforced `unic-vision` image lane

- Cycle: 4   Date: 2026-08-02   Base: `main`
- Planner: handoff-planner (Phase 1)

---

## §1 Intent

Three linked problems, one cycle.

### Problem 1 — images land on models that cannot see them, and nothing stops it

On the user's gateway, **`unic-code` and `unic-smart` frequently cannot read images at all**. The
user works in the Claude Code VSCode extension and **pastes screenshots constantly**. `unic-vision`
— UNIC Company's best vision model — appears **nowhere** in this repo.

The user's requirement is explicit and strict: *"tất cả các image phải được analyze qua unic-vision…
Ép buộc này rất gắt… nếu không gắt thì sẽ ra kết quả sai luôn"*. Every image must go through
`unic-vision`; enforcement must be **hard**, because a blind model does not error — it *hallucinates
the image contents and produces confidently wrong work*. An advisory hint is skippable, and a
skipped hint is indistinguishable from the failure we are preventing. **Enforcement must be
mechanical, not instructional.**

Two verified facts drive the design:

1. **Pasted images are never written to disk.** No `.png`/`.jpg`/`.webp` exists under `~/.claude/`.
   The only durable copy is base64 in the transcript
   `~/.claude/projects/<slugified-cwd>/<session-uuid>.jsonl`:
   ```json
   {"message":{"role":"user","content":[{"type":"image","source":{"type":"base64","media_type":"image/png","data":"<base64>"}}]},"uuid":"..."}
   ```
2. **A subagent receives only a TEXT prompt** — it never inherits image blocks. "Delegate to a
   vision subagent" **silently fails** for pastes unless something first materialises the image to
   disk. Extraction is load-bearing, not an optimisation.

### Problem 2 — the Cycle-3 orchestration layer never shipped (live regression)

```
$ node tests/handoff/cycle3/config-tiers.test.mjs
AssertionError: contract "tiny-fix" must have modelTier in {lite,code,smart}, got: undefined
exit=1
```

`orchestration.contracts[*].modelTier`, `orchestration.modelTiers` and `orchestration.escalation`
are **absent from BOTH** `.ukit/storage/config.json` and `templates/ukit/storage/config.json`
(live keys: only `enabled`, `orchestratorModel`, `advisorEnabled`, `contracts`).
`src/core/runtimeConfig.js` has no tier/escalation defaults. Only the **hardcoded** `modelTier:`
literals in `route-task.mjs:1661-1716` and the CLAUDE.md prose landed — so the *tunable* half of
3-tier routing does not exist. Cycle-3 marked those tasks `done` and `APPROVED` anyway; §3.6 records
the process failure.

### Problem 3 — escalation is doc-only, but its input signal already exists

`grep -rn "escalat\|debugLoop\|attemptCount\|failureCount" .claude/ukit/index/*.mjs src/` → **zero
hits**. Yet `route-task.mjs:1903-1932` already computes `repeatCount`, `rescueMode`, `stuckRisk`,
`wideningBlocked` from **hardcoded literals**, and `.ukit/storage/cache/route-audit.json` already
persists `repeatCount` + `targetFile` + `promptFingerprint`:

```json
{"ts":1785656920891,"targetFile":null,"executionMode":"find-cause","repeatCount":1,"rescueMode":null}
```

So requirement #4 needs a **consumer**, not new heuristics (§3.5).

### Success

Paste a screenshot, type normally: the image is marked pending, `unic-vision` analyses it, and only
then can code be written. `config-tiers.test.mjs` passes. All four UNIC models registered coherently.
Any tool pointing at `unicjsc.com` activates UNIC routing. Repeated failure bumps a tier — once, capped.

---

## §2 Scope

| # | Item | Task |
|---|------|------|
| 1 | Cycle-3 config repair: `modelTier` ×7, `modelTiers` (4 models), `escalation` | TASK-001 |
| 2 | `extract-image.mjs` — `--detect`, `--mark-pending`, `--json` | TASK-002 |
| 3 | `unic-gateway.mjs` — detect `unicjsc.com` across env/Claude/Codex/Kilo | TASK-003 |
| 4 | `ukit-vision-analyst` — pinned `unic-vision`, writes `analyzed-*.json`, refuses non-vision models | TASK-004 |
| 5 | `handoff-model-guard.sh` — harden `tierOf()` | TASK-005 |
| 6 | `vision-router.sh` — UserPromptSubmit: detect + **write pending markers** | TASK-006 |
| 7 | `route-task.mjs` — emit `visionLane` + gateway-aware model pick | TASK-007 |
| 8 | **`vision-gate.sh` — PreToolUse `Edit\|Write` HARD BLOCK (exit 2)** | TASK-008 |
| 9 | `route-task.mjs` — escalation consumer (`repeatCount` → tier bump) | TASK-009 |
| 10 | Manifest + `settings.json` + CLAUDE.md (shipping & docs) | TASK-010 |

### Out of scope

- **No MCP server** (user chose subagents; it would still need the same extraction step).
- **No image downloader.** URL case is hint+marker only: model `WebFetch`s and saves into
  `.ukit/storage/cache/vision/`. No network code, no SSRF surface.
- **No `ukit doctor` integration** — the Codex catalog gap surfaces as an `advisory` on the
  detector's own output instead of adding a `src/cli/` file owner.
- **No `skill-router.sh` edits** (2607 lines, 5 events). It mirrors the `repeatCount` block at
  1828-1860 but never emits `modelTier`, so nothing breaks; drift risk noted in §3.6.
- **No 4th `modelTier` value** — vision is a lane, not a rung (§3.3).
- **No new escalation heuristics** beyond consuming existing `repeatCount`.
- **No `.gitignore` change** — `git check-ignore -v` → `.gitignore:53:.ukit/`, already ignored.
- **No reading of Kilo secrets** — presence/substring only (§3.4).

### Wave / file-ownership

| File | Sole owner |
|------|-----------|
| `route-task.mjs` ×2 | TASK-007, **then** TASK-009 (chained — same file) |
| `manifests/platform.full.yaml`, `settings.json` ×2, `CLAUDE.md` ×2 | TASK-010 |
| config JSON ×2 + `runtimeConfig.js` | TASK-001 |

**Mirror parity — one exception.** All `.claude/` ↔ `templates/.claude/` pairs verified
byte-identical today and must stay so. But `templates/ukit/storage/config.json` has
`"version": "{{ukit.version}}"` vs live `"1.6.4"` — that pair is **not** byte-identical by design.
TASK-001 asserts **subtree deep-equality** (`orchestration.modelTiers`, `orchestration.escalation`,
`subagents`), never `diff`.

---

## §3 Approach

### 3.1 Enforcement architecture (the core of this cycle)

Advisory → mechanical. A session-scoped ledger under
`.ukit/storage/cache/vision/<sessionId>/`, keyed by content sha256:

```
UserPromptSubmit ──► vision-router.sh
      │  extract-image.mjs --detect --mark-pending      (scan + hash, NO decode)
      │  writes pending-<sha256>.json  per image        (+ prints the routing hint)
      ▼
main model tries to Edit/Write
      │
PreToolUse(Edit|Write) ──► vision-gate.sh
      │  for each pending-<sha>.json in this session:
      │     is there analyzed-<sha>.json ?          ── no ──► block(exit 2)
      │     is analyzed.model vision-capable ?      ── no ──► block(exit 2)
      ▼ all satisfied
   Edit/Write proceeds
      ▲
      │  analyzed-<sha>.json written by:
      └── Agent(ukit-vision-analyst)  model: unic-vision
             extract-image.mjs --json → Read(<abs path>) → real pixels
             writes { sha, model: "unic-vision", description, textContent }
```

**Why the key is a content sha256, computed in one place.** `pending-<sha>` and `analyzed-<sha>`
must agree exactly or the gate deadlocks. So hashing lives **only** in `extract-image.mjs`
(`sha256(base64 payload)` — already its content-addressed filename scheme). The hook does not
re-implement hashing; it shells out to `--mark-pending`. This is the single most important
integration constraint in the cycle.

**Why `--mark-pending` does not decode.** `UserPromptSubmit` runs on *every* prompt under an 8s
budget. Hashing the base64 *string* needs no decode and no image write. Decoding happens later, once
the vision lane is actually engaged.

### 3.2 Strict on write, free on read (deliberate balance)

The gate is on **`Edit|Write` only**. `Read`/`Grep`/`Glob` stay untouched — investigation must
remain free, and taxing them would also violate the "cheap read path" rule. The user can keep
exploring while an image is unanalysed; they simply cannot **act** on it. That is exactly the
failure being prevented: code written on a hallucinated screenshot.

Trade-offs accepted:
- A `Bash` command could technically mutate files and bypass the gate. Extending to `Bash` would
  mean pattern-matching arbitrary shell — high false-positive risk on a hard-blocking gate. **Not
  done this cycle**, recorded here as a known edge.
- Non-image prompts must pay **zero** cost: no markers written, no gate work, `Edit` untouched.
  This is a regression test (TASK-008 #7), not a hope.

**Session scoping.** Markers live in `.ukit/storage/cache/vision/<sessionId>/`, `sessionId` from
`payload.session_id`, falling back to the transcript filename UUID, then `default`. The gate reads
**only the current session's dir**, so yesterday's unanalysed image can never wedge today's work.
Directories older than 24h are pruned. Explicit test: TASK-008 #8.

**Fail-safe direction differs per hook, intentionally:**

| Hook | On internal error | Why |
|------|-------------------|-----|
| `vision-router.sh` (UserPromptSubmit) | **exit 0**, fail *open* | Must never wedge a prompt; worst case is a missing marker |
| `vision-gate.sh` (PreToolUse) | **exit 0 only if no pending markers exist**; if markers exist and state is unreadable, **block** | A gate that fails open under error is not a gate |

### 3.3 Vision is a lane, not a rung (user-confirmed)

`modelTier` is a **cost** axis; vision is a **capability** axis — "read this screenshot then fix the
CSS" is both a `code` task and a vision task. A 4th `modelTier` value breaks three things:
(i) `config-tiers.test.mjs` asserts `tierOrder` deep-equals `["lite","code","smart"]`;
(ii) `tierOf()` in `handoff-model-guard.sh:33-37` matches only opus|unic-smart / sonnet|unic-code /
haiku|unic-lite → `unknown` → **hard-blocks with exit 2**;
(iii) the non-image half of the task loses its cost tier.

So `route-task.mjs` prints `modelTier: code` **and** `visionLane: required` independently.
`modelTiers.vision` is `capabilityTier: true` and excluded from `tierOrder`.

Agent frontmatter carries `model: unic-vision` **verbatim** (house style is
`model: haiku  # unic-lite`, but here the UNIC name *is* the real gateway model) with a comment
saying so, or someone will "fix" it back to `sonnet`.

### 3.4 Gateway detection

Returns `{ unicMode, source, sources[], visionModel, aliasAvailable, advisory }`. Probe order —
first hit sets `source`, all hits recorded:

| # | Probe | Verified today |
|---|-------|----------------|
| 1 | `ANTHROPIC_BASE_URL` | unset |
| 2 | `OPENAI_BASE_URL` | unset |
| 3 | project `.claude/settings.json` `env` | key absent |
| 4 | `~/.claude/settings.json` `env` | 9 keys, **no** BASE_URL |
| 5 | project `.codex/config.toml` | exists, no `base_url` |
| 6 | `~/.codex/config.toml` | **HIT** — `base_url = "https://openai.unicjsc.com/v1"` |
| 7 | `~/.kilocode/secrets.json` | **HIT** — presence only |

Today's state is the interesting case: **Claude Code has no UNIC base URL, yet Codex and Kilo do** —
and per the user's rule `unicMode` must still be `true`. "Configured nowhere" must be a clean
`false`, not an error.

**Security — Kilo.** `~/.kilocode/secrets.json` is a secrets file. Substring-presence test only;
never read, log, echo, return, or copy contents. Only the literal token `"kilo"` may surface.
Explicit test (TASK-003 #11).

**TOML trade-off.** Node 20.18.1; deps are `{"yaml":"^2.8.2"}` only. Adding a TOML parser for one
`base_url` line fails Simplicity First — we use a narrow anchored regex, since we only ask *"does
`unicjsc.com` appear in a `base_url` assignment"*. Exotic quoting degrades to `unicMode: false`
(fails safe).

**Codex catalog gap.** `/Users/lenk/.codex/model-catalog.json` lists only `unic-router-codex-*`,
`unic-gpt-smart`, `unic-glm-5.1` — **no `unic-vision`/`unic-lite`/`unic-code`/`unic-smart`**. So the
detector must **never hard-fail** on a missing alias: `aliasAvailable: false` + advisory, carry on.
With `unicMode: false`, the vision lane and the gate accept `modelTiers.vision.fallbackModel`
(a vision-capable Claude model) instead of pinning a model that does not exist.

### 3.5 Requirement #4 — "balance debug time vs quality", scoped measurably

Pinned to the narrowest change that makes the *existing* design real. No new heuristics, no new
state store, no telemetry. TASK-009 does two things:

1. Replace hardcoded `2`/`3` with `orchestration.escalation.debugLoopThreshold` (default `2`),
   tolerating absent config by falling back to today's literals → **zero behaviour change when
   unconfigured**.
2. When `repeatCount >= debugLoopThreshold`, emit **alongside** (never replacing) `modelTier`:
   ```
   escalatedTier: code
   escalationReason: repeat-count=2 threshold=2
   ```
   walking `tierOrder` one step, **capped at `smart`**.

"Balanced" becomes four assertions rather than an aspiration:

| Observation | Guarantee |
|---|---|
| `repeatCount 1` → no `escalatedTier` | no premature cost; cheap tier gets a fair first attempt |
| `repeatCount 2` → exactly one rung | reacts on the 2nd failure, not the 5th |
| `repeatCount 5` → still `smart` | no runaway escalation |
| `tiny-fix` @ 2 → `lite`→`code` | steps the ladder, never jumps to `smart` |

### 3.6 Cycle-3 process failure + residual risks

Cycle-3 TASK-001 listed `config-tiers.test.mjs` as its verification, was marked `done` and
`APPROVED`, yet that command fails today and the keys were never written — likely a worktree that
was never merged, while the `route-task.mjs` edit was. Mitigations: TASK-001 lists the failing
command as a **required** verification; every mirrored pair carries a byte-parity test so
"landed in one copy only" is caught by a test; §5 runs the cycle-3 suite as a cycle-wide gate.

Accepted residual risks, recorded deliberately:
- `skill-router.sh:1828-1860` duplicates `repeatCount` logic that TASK-009 makes configurable in
  `route-task.mjs`. No functional break (it never emits `modelTier`), but the threshold literal will
  drift. Editing a 2607-line 5-event file is not worth it this cycle.
- `Bash`-mediated writes bypass the vision gate (§3.2).

### 3.7 Alternatives rejected

| Alternative | Why rejected |
|---|---|
| Advisory hint only (first-pass design) | **Skippable.** A skipped hint = confidently wrong output — the exact failure the user described. Superseded by the exit-2 gate. |
| Gate on `Read\|Grep\|Glob` too | Taxes investigation, blocks the cheap path, huge friction for no safety gain — you cannot corrupt a repo by reading it. |
| Gate on `Bash` as well | Requires pattern-matching arbitrary shell on a hard-blocking gate; false positives would wedge normal work. |
| MCP server | User chose subagents; still needs identical extraction. |
| Global `"model": "unic-vision"` | Routes all non-image work to a vision model. |
| Hash in the hook instead of the extractor | Two implementations of the key → gate deadlock the first time they disagree. |
| Decode images inside the hook | 8s budget, every prompt, megabytes for prompts that never needed it. |
| Add a TOML parser | One `base_url` line does not justify a dependency. |
| Patch `skill-router.sh` | 2607 lines, 5 events, huge blast radius. |
| New escalation heuristics | Speculative; `repeatCount` already exists and is persisted. |

### 3.8 Wave graph

```
Wave 1 (5 parallel, disjoint)
  001 config repair    002 extract-image    003 unic-gateway
  004 vision-analyst   005 tierOf hardening

Wave 2 (2 parallel)
  006 vision-router.sh   deps 002,003        007 route visionLane   deps 001,003

Wave 3 (2 parallel)
  008 vision-gate.sh     deps 002,003,004,006    009 route escalation   deps 001,007

Wave 4
  010 manifest + settings + CLAUDE.md   deps 002,003,004,006,008,009
```

### 3.7 Executor traps found during Wave 1 (added by orchestrator, 2026-08-02)

Two infrastructure gaps the plan did not anticipate. Both were hit for real during Wave 1.

**Trap 1 — `.claude/` is gitignored, so new files there vanish on copy-back.**
`.gitignore:51` ignores `.claude/`, and `templates/.gitignore:50` ignores `templates/.claude/`. The five
pre-existing agents under `templates/.claude/agents/` are tracked only because they were force-added
historically. Any **new** file in either tree is ignored, so the standard handoff copy-back — which uses
`git diff --name-only` plus `git ls-files --others --exclude-standard` — silently drops it. TASK-004's
`ukit-vision-analyst.md` was written correctly in its worktree and would have been lost; it was recovered
by copying the path explicitly.

Affects every task that creates a file under `.claude/` or `templates/.claude/`: **002** (`extract-image.mjs`),
**003** (`unic-gateway.mjs`), **006** (`vision-router.sh`), **008** (`vision-gate.sh`), **010** (hook wiring).

Executors: create the files normally, but list every new `.claude/**` path explicitly in your report so the
orchestrator copies it by name. Committing them requires `git add -f`.

**Trap 2 — `.worktrees/` was not excluded from vitest.** Leftover handoff worktrees were collected by
`yarn test`, producing 4 failures that looked like a regression but came entirely from two aborted
worktrees; the main tree passed 6/6. Fixed by adding `'**/.worktrees/**'` to `vitest.config.js`. Clean
baseline is **49 files / 736 tests**. If you see ~294 files / ~4416 tests, you are collecting worktrees.

---

## §4 Test Plan

Cycle-4 tests live in `tests/handoff/cycle4/`, run as `node <file>` — `vitest.config.js` excludes
`**/tests/handoff/**`, so a vitest spec here is collected by nothing and looks green while running
zero assertions.

### Happy path

| Type | Test Name | Expected |
|---|---|---|
| unit | `config: 7 contracts carry valid modelTier` | all ∈ {lite,code,smart}; the exact cycle-3 pairs |
| unit | `config: modelTiers holds all 4 UNIC models` | lite/code/smart/vision → unic-lite/code/smart/vision |
| unit | `config: escalation present` | `debugLoopThreshold 2`; `tierOrder ["lite","code","smart"]` |
| unit | `extract: fixture → one decodable file` | `<sha256>.png`; bytes equal the fixture payload |
| unit | `extract: --detect counts without writing` | `imageCount: 1`; out dir empty; exit 0 |
| unit | `extract: --mark-pending writes one marker per image` | `pending-<sha>.json` per image; **no** decoded image written |
| unit | `gateway: codex base_url ⇒ unicMode` | `true`, `sources` ⊇ `codex`, `visionModel unic-vision` |
| unit | `gateway: ANTHROPIC_BASE_URL ⇒ unicMode` | `true`, `source env` |
| unit | `agent: pinned to unic-vision` | `model: unic-vision`; tools ⊇ Read/Glob/Bash, ∌ Edit/Write |
| unit | `agent: documents analyzed-*.json contract` | body specifies `sha`, `model`, `description` fields |
| **integration** | **`gate: image analyzed ⇒ Edit proceeds`** | pending + matching analyzed(model=unic-vision) → **exit 0** |
| integration | `hook: pasted image ⇒ hint + pending marker` | `UKIT VISION ROUTE` on stdout; marker on disk; exit 0 |
| integration | `route: EN + VI image prompts set visionLane` | `visionLane: required` + `visionModel: unic-vision` |
| integration | `route: escalation fires at threshold` | `repeatCount 2` → `escalatedTier: code` + reason |
| unit | `manifest: new items resolve to real template files` | every `sourceTemplate` exists |
| unit | `docs: CLAUDE.md lists all 4 models` | all four strings in both copies |

### Edge cases

| Type | Test Name | Expected |
|---|---|---|
| **edge (critical)** | **`gate: pending with NO analysis ⇒ BLOCK`** | **exit 2**; stderr names the offending image sha |
| **edge (critical)** | **`gate: analyzed by unic-code ⇒ still BLOCK`** | **exit 2** — a wrong-model analysis is treated as absent, not valid |
| **edge (critical)** | `gate: multiple images, one unanalysed ⇒ BLOCK` | exit 2 until **all** are analysed |
| edge | `gate: no image ⇒ zero overhead` | no markers written; exit 0; `Edit` untouched |
| edge | `gate: stale marker from another session ⇒ no block` | prior-session dir ignored; exit 0 |
| edge | `gate: unreadable marker state with pendings ⇒ BLOCK` | fails **closed** (§3.2) |
| edge | `gate: does not fire on Read/Grep/Glob` | exit 0 regardless of pending markers |
| edge | `agent: refuses when not on a vision model` | reports and exits rather than guessing at the image |
| edge | `config: vision NOT in tierOrder` | deep-equals `["lite","code","smart"]` |
| edge | `config: no contract has modelTier "vision"` | all 7 ∈ {lite,code,smart} |
| edge | `config: template/live subtrees equal despite version placeholder` | subtree deep-equality; `version` excluded |
| edge | `extract: zero images is not an error` | `imageCount 0`, exit **0** |
| edge | `extract: malformed JSONL line skipped` | no throw; later valid image still found |
| edge | `extract: image/tiff skipped` | no file; raw media_type never used in a filename |
| edge | `extract: duplicate base64 ⇒ one file` | content-addressed dedupe |
| edge | `extract: >10 MB payload skipped` | stderr warning; exit 0 |
| edge | `gateway: nothing configured ⇒ clean false` | no throw; advisory explains |
| edge | `gateway: Kilo secrets never read` | no secret material in output; only token `"kilo"` |
| edge | `gateway: unic-vision absent from Codex catalog` | `aliasAvailable false` + advisory; **no hard fail** |
| edge | `hook: no image ⇒ completely silent` | stdout byte-empty; exit 0; no markers |
| edge | `hook: malformed / empty stdin` | exit 0; no stack trace on stdout |
| edge | `hook: extractor missing ⇒ degrade silently` | exit 0 (fails open) |
| edge | `route: "imagine a better API name" must NOT trigger` | no `visionLane` (`\bimage\b`, not `/image/`) |
| edge | `route: VI diacritics respected` | `anh_nguyen.js` does not trigger (`anh` ≠ `ảnh`) |
| edge | `route: escalation caps at smart` | `repeatCount 5` → `smart`, never beyond |
| edge | `route: repeatCount 1 ⇒ no escalation` | no `escalatedTier` line |
| edge | `guard: unknown model still blocks` | `tierOf('gpt-4')` → `unknown`; handoff roles still exit 2 |
| edge | `guard: unic-vision never satisfies a handoff role` | rejected, not silently accepted |
| edge | `manifest: no duplicate ids` | id set size === id array length |

### Regression

| Type | Test Name | Expected |
|---|---|---|
| regression | **`cycle-3 config test now PASSES`** | `config-tiers.test.mjs` exits 0 — **fails today** |
| regression | `cycle-3 route + CLAUDE.md tests still pass` | both exit 0 (pass today) |
| regression | `modelTier never replaced by vision or escalation` | still emitted on every routed prompt |
| regression | `mirror parity on all .claude/ pairs` | byte-identical ×8 (see §5) |
| regression | `skill-router.sh unmodified` | `git diff --stat` clean |
| regression | `5 pre-existing agents unmodified` | `model:` lines unchanged |
| regression | `full suite green` | `yarn test` incl. runtimeConfig / installPipeline / doctorCommand / manifest |

---

## §5 Verification

```bash
# --- cycle 4 ---
node tests/handoff/cycle4/config-orchestration.test.mjs
node tests/handoff/cycle4/extract-image.test.mjs
node tests/handoff/cycle4/unic-gateway.test.mjs
node tests/handoff/cycle4/vision-agent.test.mjs
node tests/handoff/cycle4/model-guard-tier.test.mjs
node tests/handoff/cycle4/vision-hook.test.mjs
node tests/handoff/cycle4/route-vision.test.mjs
node tests/handoff/cycle4/vision-gate.test.mjs
node tests/handoff/cycle4/route-escalation.test.mjs
node tests/handoff/cycle4/install-wiring.test.mjs

# --- cycle 3 regression: the first MUST flip FAIL -> PASS ---
node tests/handoff/cycle3/config-tiers.test.mjs
node tests/handoff/cycle3/route-tier.test.mjs
node tests/handoff/cycle3/claudemd-tiers.test.mjs

yarn test

# --- manual smoke ---
node .claude/ukit/index/unic-gateway.mjs --json
node .claude/ukit/index/extract-image.mjs --detect
node .claude/ukit/index/route-task.mjs "analyze this screenshot docs/shot.png and fix the layout"
node .claude/ukit/index/route-task.mjs "phân tích giúp tôi hình ảnh này"
node .claude/ukit/index/route-task.mjs "imagine a better API name for the resolver"
node .claude/ukit/index/route-task.mjs "fix one-line label typo in src/app.js" --type trivial
echo '{"prompt":"fix the typo in README"}' | .claude/hooks/vision-router.sh; echo "exit=$?"
echo 'not json'                            | .claude/hooks/vision-router.sh; echo "exit=$?"

# --- the gate must BLOCK (expect exit=2) with an unanalysed pending marker ---
echo '{"tool_name":"Edit","tool_input":{"file_path":"README.md"},"session_id":"smoke"}' \
  | .claude/hooks/vision-gate.sh; echo "exit=$? (expect 2 when a pending marker exists)"

# --- mirror parity (all must print nothing) ---
for f in ukit/index/extract-image.mjs ukit/index/unic-gateway.mjs ukit/index/route-task.mjs \
         agents/ukit-vision-analyst.md hooks/vision-router.sh hooks/vision-gate.sh \
         hooks/handoff-model-guard.sh settings.json; do
  diff ".claude/$f" "templates/.claude/$f" || echo "DRIFT: $f"
done

# --- config pair: subtree equality, NOT diff (version placeholder differs by design) ---
node -e "const a=require('./.ukit/storage/config.json'),b=require('./templates/ukit/storage/config.json');const s=JSON.stringify;for(const k of ['modelTiers','escalation']){if(s(a.orchestration[k])!==s(b.orchestration[k])){console.error('OUT OF SYNC:',k);process.exit(1)}}if(s(a.subagents)!==s(b.subagents)){console.error('subagents OUT OF SYNC');process.exit(1)}console.log('config subtree sync OK')"

# --- secrets must never surface ---
node .claude/ukit/index/unic-gateway.mjs --json | grep -qiE "sk-|api[_-]key|token" && echo "LEAK" || echo "no secret material OK"

git check-ignore -v .ukit/storage/cache/vision/probe.png
git status --porcelain
```

---

## §6 Acceptance

### Enforcement is non-bypassable (headline)
- [ ] With a pending image and **no** analysis, `Edit`/`Write` is **blocked with exit 2**, and the message names the image and instructs running the vision analyst.
- [ ] With an analysis whose self-reported model is **not** vision-capable (e.g. `unic-code`), `Edit`/`Write` is **still blocked** — a wrong-model analysis counts as absent.
- [ ] With multiple images, **no** write unblocks until **all** are analysed.
- [ ] The gate **fails closed**: unreadable marker state while pendings exist → block.
- [ ] `ukit-vision-analyst` refuses and exits when not on a vision-capable model rather than guessing.
- [ ] The gate does **not** fire on `Read`/`Grep`/`Glob`, and non-image prompts write no markers and pay zero cost.
- [ ] Stale markers from a previous session never block the current session.

### Cycle-3 repair
- [ ] `node tests/handoff/cycle3/config-tiers.test.mjs` **exits 0** (fails today).
- [ ] All 7 contracts carry `modelTier`; `modelTiers` + `escalation` exist in both configs and in `src/core/runtimeConfig.js`.
- [ ] `tierOrder` is exactly `["lite","code","smart"]`; `debugLoopThreshold` is `2`.

### Four-model registration
- [ ] `modelTiers` registers `unic-lite`/`unic-code`/`unic-smart` (cost ladder) + `unic-vision` (`capabilityTier: true`, excluded from `tierOrder`).
- [ ] Both `CLAUDE.md` copies document all four and mark vision as a capability tier.
- [ ] No contract has `modelTier: "vision"`.

### Vision pipeline
- [ ] `extract-image.mjs` writes decodable content-addressed files, enforces allowlist / 10 MB cap / `--limit 3` / prune-to-20, and exits 0 for "no images", missing session, malformed lines.
- [ ] `--mark-pending` writes one marker per image **without decoding**, using the **same** sha key as the extractor's filenames.
- [ ] `ukit-vision-analyst` is `model: unic-vision`, tools `["Read","Glob","Bash"]`, and writes `analyzed-<sha>.json` including its self-reported model.
- [ ] `vision-router.sh` exits **0 in every scenario** and prints nothing when no image is present.
- [ ] `route-task.mjs` emits `visionLane` for EN/VI image prompts, not for `imagine`/`imagery`/`anh`.

### Gateway detection
- [ ] `unicMode: true` from `~/.codex/config.toml` alone (today's real state).
- [ ] "Configured nowhere" is a clean `false`, not an error.
- [ ] Kilo secret contents are never read, logged, or returned — only the token `"kilo"`.
- [ ] Missing `unic-vision` in the Codex catalog ⇒ `aliasAvailable: false` + advisory, never a hard failure.
- [ ] With `unicMode: false`, vision lane and gate accept `modelTiers.vision.fallbackModel`.

### Orchestration balance (requirement #4, measurable)
- [ ] `repeatCount 1` → **no** `escalatedTier`.
- [ ] `repeatCount 2` → exactly **one** rung + `escalationReason`.
- [ ] `repeatCount 5` → capped at `smart`.
- [ ] `tiny-fix` @ 2 → `lite`→`code`, never a jump to `smart`.
- [ ] Thresholds read from config; absent config reproduces today's literals exactly.
- [ ] `modelTier` still emitted alongside — escalation never replaces it.

### Hygiene
- [ ] `tierOf()` handles vision/unknown strings without approving a handoff role.
- [ ] All eight `.claude/` mirrored pairs byte-identical; config pair passes **subtree** equality.
- [ ] `skill-router.sh` and the 5 pre-existing agents unmodified.
- [ ] All ten cycle-4 scripts print `… OK`; `yarn test` green; no image artefacts in `git status`.
- [ ] No MCP server, no network code, no new dependency.

---

## Planner Report
PLANNER_MODEL: claude-opus-5
