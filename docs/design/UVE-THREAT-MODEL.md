# UVE threat model and trust boundaries (WP-09)

Scope: the Universal Verification Engine (`template_project/.claude/ukit/index/uve*.mjs`, `lib/impact.mjs`, native impact op). Tests: `tests/index/uve/uveTrust.test.js`. Requirement range 421-440 (trust / tamper resistance).

## 1. Assets

| Asset | Why it matters |
|---|---|
| A1 Evidence records (`.ukit/storage/uve/evidence/<key>.json`) | A forged pass lets a test be reported `cached` without running. |
| A2 Selection gate (`docs/release/uve-evidence/gate.json`) | Opens the ability to skip `unaffected`/`cached` tests; wrong open = missed regressions. |
| A3 Impact checkpoint/state dir (`.ukit/storage/uve/impact/cache/`) | Last verified content identities; a poisoned checkpoint hides changes. |
| A4 Worker control channel (`UKIT_UVE_CONTROL` JSONL file) | Carries the verdict of a test run. |
| A5 Semantic prompt inputs (paths, snippets, symbols sent to the decision service) | Leaking secrets/out-of-root files; steering selection. |
| A6 The verdict itself | A green result must mean every discovered test file ran or is proven safe. |

## 2. Actors

- Honest UVE process (writes all of the above).
- Stale/other-version UVE (older rules, other project's store copied in).
- Test code under verification (runs as a child; can write files and stdout, shares the user account).
- Local malicious or buggy tool/editor with write access to the repo (can hand-edit JSON, plant symlinks).
- Remote decision service / LLM (untrusted output).
- Out of scope: an attacker with the user's full account who can edit UVE's own source (rules hash and integrity are tamper-evident, not tamper-proof; see residual risks).

## 3. Boundaries

### B1 Evidence store
- Threat: hand-written or edited pass record; record copied from another project; key used as a path (`..`, absolute); store dir replaced by a symlink to elsewhere (read of a planted valid record or write outside root).
- Mitigation: `readEvidence` demands schema, `integrity` (sha256 over canonical body), key match, `result=pass`, a UVE-written receipt (`runId`, `exitCode 0`, `resultCount>=1`, not partial) and own `projectId` (`uve.mjs` readEvidence/integrityOf/projectId). Keys must match `^[A-Za-z0-9_-]{1,128}$` and the store path must have no symlinked component inside root (`KEY_RE`, `stateDirSafe`, added in WP-09 after the test exposed that neither was checked). `recordEvidence` swallows an unsafe-store failure and records nothing.
- Tests: forged record, no-receipt record, foreign project, field flip, six bad keys, symlinked store.
- Residual: integrity is an unkeyed hash. Anyone able to run the algorithm can re-sign a record that carries a plausible receipt (`runId` is not verified against a run journal). Defence is the receipt shape, key = content hash of the test closure, and project binding, not secrecy. A local attacker with repo write access can still forge a complete record; a keyed MAC or run journal would close it (not done).

### B2 gate.json
- Threat: edit `rulesHash`, `missed` or `seeded`; reuse a gate recorded under older selection rules.
- Mitigation: `readGate` requires `kind`, schema, integrity, `seeded>=1`, `missed===0` and `rulesHash === sha256(uve.mjs)` (`uve.mjs` readGate/rulesHash). Any failure returns `open:false`, i.e. the full set runs (`selectExecution`).
- Tests: rulesHash edited without re-sign, re-signed with other rules, forged `seeded=0`.
- Residual: same unkeyed-integrity limit as B1; a re-signed gate with the current rules hash and a fake seeded count opens the gate. `rulesHash` covers `uve.mjs` only, not `uve-rank.mjs`/`lib/impact.mjs`/native binary. The gate remains closed by default (no file = closed).

### B3 Checkpoint / state dir
- Threat: pointer/segment tampering; checkpoint entries keyed by absolute or `..` paths causing reads outside root; state dir symlinked outside the project so UVE (or the native binary) writes there.
- Mitigation: pointer -> content-addressed segment with sha256 check, schema/parser/policy version checks, any failure = cold start (`lib/impact.mjs` loadCheckpoint, Rust `load_checkpoint`). Paths pass `safeRel` and a realpath containment check before hashing (`lib/impact.mjs` computeImpact; Rust `hash.rs` symlink-escape). Project id restricted to `[A-Za-z0-9._-]+`. `resolveImpact` refuses a symlinked/out-of-root state dir before sending a request (`stateDirSafe`, added in WP-09). Owner lock + generation CAS prevent a losing writer from overwriting (`tests/native/impactCheckpoint.test.js`).
- Tests: poisoned segment with `/etc/hosts`, `../outside.js` and an absolute outside path (reported `unreadable-path`, result stays uncertain); symlinked impact dir refused with zero native calls.
- Residual: a valid segment (digest matches its own pointer) can be swapped together with its pointer - the checkpoint is integrity-checked against itself, not signed; the consequence is limited because the impact op reads current file content and a missing/odd entry only makes tests `required`, never `unaffected`, unless the native authority proves it. The native binary writes its own state; `stateDirSafe` checks at call time (TOCTOU between check and native write is not closed). Windows junction semantics untested (no Windows host).

### B4 Worker control channel (`uve-worker-protocol.mjs`)
- Threat: forged/replayed frames (other request/attempt/candidate), duplicate final, partial scope claimed as ok, ok contradicting failed results, forged cancelled/timeout status, oversize/malformed/unknown-type frames, stdout imitating frames, truncated tail.
- Mitigation: control channel is a private file path passed by env, never stdout; every frame must echo `requestId, attemptId, actionId, snapshotId, candidateId`; protocol v1; size cap 256 KiB; exactly one final; gapless chunks; executed set must equal the requested ids; ok with failing result is infra-failure; any doubt is `infra-failure` and never silently retried (`readFrames`, `assembleResponse`, `validateResponse`).
- Tests: control (accepted), wrong candidate, replayed request, second final, short executed, ok-vs-failed, timeout final, chunk gap, unknown type / protocol 2 / malformed / oversize.
- Residual: test code runs as the same user and can read the control file path from env and append frames carrying the correct ids. Ids are not secret from the child. Mitigated only by the completeness rules (it cannot make a failing run look complete without also claiming every id), not by authentication. A per-request nonce unreadable by the child is not possible with a plain file channel.

### B5 Semantic prompt inputs (`uve-semantic.mjs`)
- Threat: absolute / `..` / sensitive paths or secret-bearing snippets sent to the remote decision service; model output removing tests or inventing ids.
- Mitigation: `buildPrompt` drops absolute, `..`, outside-root and `isSensitive` paths, and snippets where `scanText` finds a secret; snippets capped at 2000 chars. Output is add-only, validated against the universe and symbols; `applyRanker` ignores removals; default off (`uve.semantic.enabled`).
- Tests: withheld paths and secret snippet. Existing add-only coverage: `tests/index/uveSemantic.test.js`, `uve/uveSemanticLane.test.js`.
- Residual: the secret scanner is format-based (misses unformatted secrets); symbols and test ids are sent as-is; a file's own content can contain prompt-injection text (affects only add-only suggestions, cannot skip tests).

## 4. Pending / not covered
- Gate code on another branch changes (WP-02/04) must keep the readGate checks above; this test file is the regression guard.
- Windows execution of any of the above (no host).
- Keyed integrity (MAC) for B1/B2 and a nonce'd control channel for B4 are design options, not implemented.
