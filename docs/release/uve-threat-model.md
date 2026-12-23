# UVE threat model (requirements 421-440)

Scope: Universal Intelligent Verification Engine (`template_project/.claude/ukit/index/uve*.mjs`, `lib/impact.mjs`, `lib/native.mjs`, native impact op).
Detailed per-boundary notes (B1-B5, WP-09): `docs/design/UVE-THREAT-MODEL.md`. This file is the release-facing summary plus the adversarial additions.
Tests: `tests/index/uve/uveTrust.test.js` (trust boundaries), `tests/index/uve/uveAdversarial.test.js` (adversarial), `tests/index/uve/uveEvidence.test.js`.

## Assets
- Evidence records `.ukit/storage/uve/evidence/<key>.json` (forged pass => test reported `cached`).
- `docs/release/uve-evidence/gate.json` + shadow ledger (open gate => tests may be skipped).
- Impact checkpoint / state dir, coverage map `.ukit/storage/uve/coverage.json`, semantic hypotheses store.
- Worker control channel, native binary + manifest, the final verdict (green must mean every test ran or is proven safe).

## Trust boundaries
1. Repo content (source, comments, test titles, test metadata) is untrusted data, never instructions.
2. Remote decision service / LLM output is untrusted: add-only suggestions validated against the universe.
3. Everything under `.ukit/` and the gate/ledger files is local state a tool or editor may tamper with.
4. Test code under verification runs as a child with the user's privileges; its stdout/stderr/results are claims.
5. Native artifact is trusted only after manifest platform + protocol + sha256 match.

## Attacker models
- A1 malicious repo content (prompt injection in comments/test names, hostile test metadata).
- A2 malicious/hallucinating model output (fabricated ids, commands, removals, schema abuse).
- A3 local writer (hand-edited JSON, planted symlinks, copied cache from another project, concurrent writers).
- A4 hostile test child (forges worker frames, writes files).
- A5 tampered/mismatched native artifact.
- Out of scope: attacker able to edit UVE's own source or run as the user with full control (integrity is a per-install keyed MAC: a same-user attacker who can read `~/.ukit/uve-integrity.key` or run code as the user can still sign records; UVE is tamper-evidence against store-only writers, not a sandbox).

## Threats and mitigations
| Req | Threat | Mitigation (code) | Test |
|---|---|---|---|
| 421 | no model | this file + `docs/design/UVE-THREAT-MODEL.md` | - |
| 422-423 | repo text/comments/test titles steer verification | plan is computed from hashes + import graph + native proof only; no repo text is read as policy (`uve.mjs` buildPlan); semantic lane is add-only (`applyRanker`, `applySemanticLane`) | uveAdversarial: injection text leaves plan; decider echoing injection |
| 424 | LLM output schema | `suggestAdditionalTests` accepts only string ids present in universe, `add` action, symbols in known set, reason capped at 300 chars, <=200 entries (`uve-semantic.mjs`) | uveAdversarial: malformed shape; uveSemantic: fabricated ids |
| 425 | generated commands outside authorization | model output is only test ids from the universe; UVE never executes model text; runner command comes from UVE config | uveAdversarial: command-like ids rejected |
| 426 | test metadata forges success | evidence only from `recordEvidence` after `fileOk` (count>=1, passed>=1, no failure/collection error, complete batch, exit 0) + receipt | uveAdversarial: metadata forging cases; uveReceiptGate |
| 427 | cache poisoning | `readEvidence`: schema, HMAC-SHA256 integrity (per-install key `~/.ukit/uve-integrity.key`, mode 0600, never in a project or npm; legacy bare-sha256 records rejected as `legacy-integrity` and re-run, never re-signed), key match, receipt, project id; corrupt/foreign objects => required; coverage map and semantic store: corrupt => ignored, add-only | uveAdversarial: corrupted evidence / coverage map; uveTrust |
| 428 | cross-project contamination | `projectId` (realpath + package name) bound into receipt and checked on read; key includes package name | uveAdversarial: copied record from other root; uveTrust |
| 429 | secrets in keys/logs/prompts | only allow-listed env names plus sha256 prefixes of their values enter keys (`ENV_ALLOWLIST`; raw values never do); records hold no env values; `buildPrompt` withholds sensitive paths/secret snippets | uveAdversarial: secret env canary; uveEvidence: env values never enter key; uveTrust: prompt withholding |
| 430 | extra privileges via UVE | UVE spawns the project's own runner with the caller's privileges, no elevation, env filtered to allow-list for keys; no setuid/sudo paths | l2-trust: package scripts are never executed; no dedicated test for elevation itself |
| 431 | traversal / symlink escape | `stateDirSafe` + `KEY_RE`; checkpoint paths `safeRel` + realpath containment; evidence write is tmp+rename so a planted symlink at the target is replaced, not followed | uveTrust symlinked dirs; uveAdversarial: symlink target, coverage store |
| 432 | concurrent writers | tmp+rename atomic writes with pid+random suffix; native owner lock + generation CAS | uveAdversarial: interleaved writers; tests/native/impactLockOwner.test.js |
| 433 | inconsistent native identity | `resolveNativeBackend` checks manifest protocol, platform, sha256 before use; prebuild key per target | uveAdversarial: native artifact identity; tests/native/prebuildsInstall.test.js; uvePrebuiltKey |
| 434-438 | keep review/security checks and features | policy: UVE only adds/skips with proof; release purpose ignores the gate (`gateForPurpose`); mandatory security tests never counted unaffected | uveSemantic: mandatory tests; uveReceiptGate: release |
| 439 | adversarial tests | forged evidence, malicious source instructions, corrupted cache | uveTrust + uveAdversarial |
| 440 | security verification before production-ready | `yarn release:verify` has its own security phase (`scripts/release/security-check.mjs`): advisories for every shipped npm and Rust dependency, credentials in packed files. A blocking finding or an unreachable source refuses the release; there is no switch to skip it, whatever changed (also UVE:436) | `tests/release/securityCheck.test.js` |

## The thirteen threats of UVE part 2 (L469-L481)
Each row names the code that stops the threat and the test that attacks it (`file#title`). `tests/trace/b48/l2-parent-obligations.test.js` checks that both exist.
Engine files are in `template_project/.claude/ukit/index/`.

| Req | Threat | Mitigation (code) | Test | What remains |
|---|---|---|---|---|
| L469 | malicious repository content | `uve.mjs#buildPlan` plans from hashes, imports and native proof, never from what a text says | `tests/index/uve/uveAdversarial.test.js#injection text in test/source comments leaves every plan status identical` | test code itself runs with the user's rights |
| L470 | prompt injection in source files | `uve.mjs#applyRanker` can only add tests | `tests/index/uve/uveAdversarial.test.js#a semantic decider echoing injected instructions cannot demote, skip or fabricate tests` | an injected text can cause extra tests to run |
| L471 | manipulated test metadata | `uve.mjs#fileOk` judges counts and exit codes of a complete batch | `tests/trace/b48/l2-trust.test.js#UVE-P2:L471 a test title that claims a verdict, a forged history and a forged record do not keep a failing test from running or failing` | a test that asserts nothing still passes |
| L472 | fake test result files | `uve.mjs#readEvidence` accepts only records signed with the key of this installation | `tests/trace/b23/uveKeyedIntegrity.test.js#legacy unkeyed record is not trusted as proof` | whoever can read the key can sign |
| L473 | cache poisoning | `uve.mjs#readEvidence` checks signature, key, receipt and project | `tests/trace/b23/uveKeyedIntegrity.test.js#plain-sha256 forged record with a hand-built receipt is rejected` | same as L472 |
| L474 | malicious package scripts | `test-batches-adapters.mjs#nodeBin` names the runner that is started; no package script is started | `tests/trace/b48/l2-trust.test.js#UVE-P2:L474 package scripts are never executed by a verification, and file names that are shell commands stay file names` | scripts that run during `npm install` are outside UVE |
| L475 | path traversal | `lib/impact.mjs#safeRel` refuses absolute and parent paths | `tests/index/uve/uveTrust.test.js#impact checkpoint entries keyed by an absolute or .. path are never hashed or trusted` | - |
| L476 | symlink attacks | `uve.mjs#stateDirSafe` and `uve.mjs#ledgerLinked` refuse linked stores | `tests/index/uve/uveTrust.test.js#evidence store behind a symlink to outside the project is not written or read` | check-then-use; Windows junctions untested |
| L477 | untrusted environment variables | `test-batches.mjs#runBatch` replaces the control paths a caller sets and the start of the program drops the variables that point git elsewhere; `uve.mjs#nativeIsOurs` lets a binary named by `UKIT_NATIVE_BIN` prove nothing unless it was delivered with the engine; `test-batches-adapters.mjs#pytestOptions` ignores `PYTEST_ADDOPTS` that choose tests; `uve.mjs#recordEnvironment` ties a verified state to its environment; `uve-evidence-inputs.mjs#externalStateOf` adds the variables a test reads to its key; `lib/saved-text.mjs#redactSaved` removes secret values before anything is saved | `tests/trace/b48/l2-environment.test.js#UVE-P2:L477 the value of a secret variable that a test prints, throws and puts in its name is in no file the run leaves` | test processes inherit the caller's environment, and `NODE_OPTIONS` can change the engine itself; a variable no code names, or a test that hands its whole environment to a child, is not noticed when it changes |
| L478 | secret exposure | `uve-semantic.mjs#buildPrompt` withholds sensitive paths and snippets | `tests/index/uve/uveTrust.test.js#absolute, .. and sensitive paths, and secret-bearing snippets are withheld from the prompt` | the scanner knows formats, not every secret |
| L479 | test execution outside authorized scope | `test-batches.mjs#outsideProject` refuses the run before discovery | `tests/trace/b48/l2-trust.test.js#UVE-P2:L479 a test outside the project is not executed, by relative path, by absolute path or through a parent segment` | no sandbox: a selected test can start anything the user can |
| L480 | forged release evidence | `uve.mjs#readGate` checks the signature and reads the recorded comparisons again | `tests/trace/b23/uveKeyedIntegrity.test.js#re-signed forged gate with plausible fields` | same as L472 |
| L481 | cross-project cache contamination | `uve.mjs#projectId` is bound into every record and checked on reading | `tests/index/uve/uveAdversarial.test.js#a genuine record copied from an identical project at another root is not reused` | - |

## Residual risks (explicit)
- Evidence/gate integrity is a keyed MAC (HMAC-SHA256, `~/.ukit/uve-integrity.key`, 0600): a store-only writer cannot sign, but a same-user attacker who can read the key or run code as the user can still sign a plausible record. Run journal not implemented.
- `rulesHash` covers `uve.mjs` only, not `uve-*.mjs` siblings, `lib/impact.mjs` or the native binary.
- Test children can read the control-channel path and append frames with correct ids; only completeness rules limit damage.
- A linked ledger directory (`docs/release/uve-evidence`, `.ukit/storage/uve/shadow` or a parent of either) is refused: `ledgerLinked` stops `uve shadow`, `writeGate` and `evaluateGate` before anything is written and keeps the gate closed; records are written next to the target and renamed, so a link planted at `gate.json` is replaced, never followed (`uveAdversarial`, `l1-escape` UVE:431). The shadow ledger is written by the shipped `uve shadow` to `.ukit/storage/uve/shadow`, under the same check; `readGate` still demands integrity + ledger evidence. Residual: a process that swaps the directory for a link between the check and the rename; it needs a local writer who already controls the repo.
- `stateDirSafe` is check-then-use (TOCTOU) and Windows junctions are untested.
- A native binary named by `UKIT_NATIVE_BIN` is started without a manifest check (explicit operator choice), but it proves no test unaffected unless it was delivered with this engine or built in its own source tree.
- Secret scanner is format-based; unformatted secrets in snippets could reach the prompt (remote decision lane is default off).
- Prompt injection in repo text can still influence add-only suggestions (extra tests run); it cannot skip or demote any test.
- Requirement 430 and 434-438 are policy/structural and have no dedicated adversarial test.

## Integrity key, boundary and cache key (keyed integrity change)
- Integrity: `integrity = "hmac1:" + HMAC-SHA256(secret, canonical(body))` for every evidence and gate record. The secret is created on first signing (`crypto.randomBytes`, 0600 where the OS supports it; a chmod failure on Windows is ignored); reading never creates it. Missing/unreadable key => no record is trusted, tests re-run.
- Boundary: store-only writers (planted files, tampered CI cache, copied store) cannot mint a valid record. Out of scope: anyone who can read the key file or run as the user.
- Cache key: allow-listed env values enter the key only as sha256 prefixes; a value change invalidates cached evidence.
- Shadow evidence note: `uve.mjs` is hashed into `rulesHash`, so this edit changes its own hash. Previously recorded `docs/release/uve-evidence/shadow-ci-*.json` (and gates) no longer count toward the gate until re-recorded under the new hash. This fails safe: the gate stays closed and the full suite runs. No release claim may cite the old shadow evidence as gate proof.
