# Project Important Instructions

> Canonical project-owner instructions for UKit. Read fully before doing project work.
> Order of this file: **what the product is → what matters most → mandatory rules**.

---

## 1. Primary Product Purpose

UKit is not a feature showcase.

UKit is a **local AI copilot layer** that installs once into a repo, prepares the workspace for supported coding agents, and then gets out of the user’s way.

After install:

- end users should work in natural language
- the system should automatically provide the right context, skills, guidance, and guardrails
- the user should not need to understand UKit internals

---

## 2. Non-Negotiable Priorities

### 2.1 Output quality is the highest priority

- Every optimization must preserve or improve output quality.
- If an optimization risks dropping important context, causing wrong recall, or reducing answer quality, it is not acceptable.
- When trade-offs are real:

```text
quality > speed
quality > token savings
```

### 2.2 Speed matters, but never through recklessness

- UKit should deliver useful results as fast as possible.
- But “fast” must not mean:
  - skipping needed verification
  - routing with weak context
  - over-compacting
  - auto-wiring risky behavior into production too early

### 2.3 Token efficiency matters, but waste is the real enemy

- Do not waste tokens on repetition, duplicate context, noisy output, or unnecessary model work.
- Spend tokens when they materially protect quality or safety.
- “Cheap but wrong” is worse than “slightly more expensive but correct.”

### 2.4 `unic-decision` is an LLM-based decision service (Luna via the UNIC gateway)

- Owner direction (2026-12-05): `unic-decision` is an **LLM-based decision service** reached through the UNIC gateway (`UKIT_DECISION_BASE_URL`, default `https://openai.unicjsc.com`). On 2026-12-05 the alias answered with observed model `gpt-6-luna`. Re-verify the alias and the observed model before claiming which model ran; record UNKNOWN when it is not observable.
- Older descriptions of a local Lava/Laya/JEV model are **historical context only** — not a migration target and not a description of the current service. `laya` in checkpoint IDs is just an identifier.
- Use it for bounded semantic decisions (classify, select, rank, score) behind the typed provider-neutral contract in `src/decision/`: deterministic rules first, constrained candidates, validated structured output, deadline/cancellation, deterministic fallback. It never overrides STOP, permissions, ownership evidence, safety checks or release gates. Its latency and cost are real LLM costs — invoke it only when the expected benefit justifies them, and never invent confidence or benchmark numbers.
- Decision/embedding work (decision plane, semantic index lane, gateway config) follows the permanent principles in `docs/pstack/UNIC_DECISION_SPEC.md` §23: remote inference only, deterministic guards, per-repo embed opt-in, contract-versioned vectors, measured retrieval.

---

## 3. Multi-Engine Compatibility (mandatory)

- When debugging, developing a new feature, or fixing a bug: always check that the change is compatible with all 3 engines — **Claude Code**, **Codex**, and **omp (Oh My Pi)**.
- Every change (skill, agent, hook, runtime, script, config) must work on all 3 engines — it must not break any of them.
- If an incompatibility is found: find a suitable approach (adapter, fallback, or shared abstraction) instead of ignoring that engine.

---

## 4. Shipping Rules (mandatory)

### 4.1 Definition of "done"

- **A feature/patch is "done" only after the full chain: git push → GitHub Release → npm publish.** Stopping at any step before npm = not done.
- A release counts as complete only once it is on npmjs. Git-only or GitHub-only is not a release.
- Three versions must always be identical: `package.json`, Git tag/GitHub Release, and npm registry `@ngockhoale/ukit`.

### 4.2 Required order: Git → GitHub Release → npmjs

1. Update version/changelog, commit, and **push Git** (`git push origin <branch>` + `git push --tags`); create a tag matching the version.
2. Create/publish the **GitHub Release** from that tag (`gh release create v<x.y.z>` or the existing release process).
3. Publish to npm in the same cycle **only through GitHub Actions using npm Trusted Publishing (OIDC)**. After both quality gates in §4.4 pass on the exact candidate, run the release publish guard with their receipts and compute the package SHA-256 with `.github/ci/npm-publish.mjs sum`. Dispatch `.github/workflows/registry-consumer.yml` with `mode=publish`, the exact release tag (`package`), and that hash (`sum`). Run it with `dry=true` first; after it passes, dispatch the same candidate with `dry=false`.
4. Do not publish from the owner's machine or use npm keys, access tokens, or OTPs for releases. If Trusted Publishing fails, diagnose the GitHub Actions job and its OIDC configuration; do not fall back to local `npm publish`.

### 4.3 Post-publish verification

- After publishing, all 3 sources must be checked: `npm view @ngockhoale/ukit version`, `gh release list` (latest release = version), `git tag` — all must equal the `package.json` version; confirm with `node scripts/release/verify-release.mjs --post-publish`.
- If publish has not happened or parity is not confirmed, it is **not done** — do not report the release as complete and do not ask again for publish permission.
- When ending a feature/patch without running the ship chain: state clearly "not shipped — still missing push/release/npm"; never treat it as done implicitly.

### 4.4 Finished work ships without asking

- When the work is finished, bump the version and run the whole ship chain in the same cycle. Do not wait for, or ask for, a publish confirmation: to the owner a release is only a new version number that lets users tell builds apart and check the change.
- There is no owner-approval step for publishing, and none may be added again.
- The two quality gates are mandatory and must be kept: release verification (`yarn release:verify`) PASS and an independent review with final verdict APPROVED, both on the exact candidate. If a gate fails or the Trusted Publishing workflow cannot authenticate, report the exact blocker without requesting an npm key, token, or OTP.

### 4.5 Tests run on GitHub Actions only (owner rule 2026-12-26)

- Every test of this toolkit runs on GitHub Actions, never on the owner's Mac: a test run there makes the Mac hang. No vitest, no `yarn test*`, no `yarn release:verify` without `--suite` on the Mac, not even for one file.
- No need to ask: commit, then `node .github/ci/full-suite/suite.mjs run --out <dir>` in the background (about 10-15 minutes on 20 machines), and verify a release with `yarn release:verify --suite <dir>`. A new version also gets `/ukit:ci-check` (Windows, macOS, Linux).
- Light checks without a test run are fine on the Mac (`node --check`, `yarn test:audit-cycle`, `yarn docs:render:check`).
