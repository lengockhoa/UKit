# UKit 1.4.2 Release Notes

Date: 2026-05-10
Audience: public / GitHub release readers
Status: published
Release name: **Finish The Task**

## Headline

**UKit 1.4.2 is the release that pushes routed AI work to actually finish the active task:** tiny implementation requests are less likely to stop after an internal helper/read-only step, and repeated unfinished turns now escalate into a rescue lane instead of quietly looping partial progress.

The teammate workflow still stays the same:

```bash
ukit install
```

---

## Why this release exists

The user complaint behind this patch was specific and valid:

> one small change should not need 3-4 follow-up prompts just because the AI read a little, stopped, and waited

Before 1.4.2, UKit already had useful routing, verification, and continuity pieces, but there was still a product gap:

- helper/context lanes could leak into the visible route prose
- a concrete implement/apply/fix request could still stop after a read-only step
- repeated returns to the same unfinished milestone did not escalate strongly enough
- the orchestration center still relied too much on coarse route labels instead of an explicit completion contract

This release closes that gap without teaching users any extra commands, modes, or agent jargon.

---

## What is new in 1.4.2

### 1) A safer internal execution ladder

UKit now uses an internal quality-first execution-contract ladder:

1. `tiny-fix`
2. `local-fix`
3. `local-build`
4. `find-cause`
5. `shared-edit`
6. `map-impact`
7. `review-release`

This ladder is **internal orchestration**, not a new user-facing workflow.

It exists so UKit can answer more precisely:

- how far the AI must continue before stopping
- how many read-only passes are acceptable
- how strict verification should be
- what evidence is required before saying “done”, “applied”, or “fixed”

When uncertain, UKit is now allowed to bias upward toward the safer rung instead of making a brittle cheap guess.

### 2) “Read a little and stop” is no longer an acceptable finish for implementation work

Installed Claude/Codex guidance and routed state now reinforce a stricter execution contract:

- `pull-indexed-context` is an internal continuation step, not a stopping point
- explicit implement/apply/fix requests should continue through bounded read → edit → verify when safe
- completion wording must not be used after Read/Grep/analysis alone

This is the release change most directly aimed at the “I had to prompt 4 times for one tiny fix” pain.

### 3) Repeated unfinished returns now escalate into a rescue lane

UKit no longer only remembers that continuation is required.

It now tracks structured continuation rescue state including:

- `repeatCount`
- `stuckRisk`
- `rescueMode`

So if the same unfinished milestone comes back again, UKit can explicitly shift into:

- finish the current milestone first
- avoid widening reads prematurely
- stop repeating the same partial status

### 4) Internal helper routing stays internal

1.4.2 also keeps internal helper/context hints out of the ordinary route prose.

That means users should no longer see helper-oriented internal nudges such as:

- `pull-indexed-context`
- `resolve-context`
- `mode=LITE/FULL`

in the main outward-facing route summary for normal work.

The structured state still exists for orchestration, but the user/model-facing route output is less likely to encourage micro-step stop-and-wait behavior.

---

## What does not change

UKit 1.4.2 does **not** change:

- the CLI binary name (`ukit`)
- the teammate-facing workflow (`ukit install`)
- the owned npm package scope (`@ngockhoale/ukit`)
- the principle that orchestration complexity should stay inside UKit

This is an orchestration-quality release, not a workflow-expansion release.

---

## Bottom line

**UKit 1.4.2 is a completion-discipline patch:** keep helper orchestration internal, make implementation lanes continue farther before stopping, and rescue repeated unfinished turns before they turn into “please prompt me again” loops.

---

## Verification snapshot

Fresh verification evidence for this shipped release included:

- `yarn test` — passed: **43 files / 696 tests**
- `yarn release:verify` — passed
  - artifact smoke: **1 test file / 6 tests passed**
  - core suite: **42 test files / 690 tests passed**
- local `npm pack --dry-run --json` — passed
  - package id: **`@ngockhoale/ukit@1.4.2`**
  - packed size: **1,600,218 bytes**
  - unpacked size: **5,032,944 bytes**
  - packed file count: **363**
  - tarball filename: **`ngockhoale-ukit-1.4.2.tgz`**

Post-publish validation also passed:

- pushed to GitHub `main`
- tag `v1.4.2` created and pushed
- `npm publish` succeeded for **`@ngockhoale/ukit@1.4.2`**
- npm dist-tag `latest` now points to **`1.4.2`**
- fresh temp-project registry smoke passed:
  - install package from npm
  - run `ukit install --tools=codex`
  - run installed route helper successfully
