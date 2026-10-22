# Existing gate obligation — task-15292b929f8dff89d1385720cce3295e

## Preserved evidence and limits

Surviving evidence copied without live ledger mutation to `controlRoot/gate-task-15292-evidence/` (manifest hashes + timestamp). Original live route/contract/receipts were already rotated; no reconstruction is represented as original state.

- Continuation marker identifies this task, CONFIGURATION, reasonHash `014eca9b8fae5be8e2009ed9e49bf87172d5165a7e87856aedde235090d13709`, timestamp1792664809458. Marker TTL naturally expired; expiry is not completion proof and was not forced.
- Route audit retains ten CONFIGURATION classified entries, first without explicit-local-target, later with it. Audit omits full scope/goal. No seal for this task. Exact old operationGoal/scope bytes and original reason text remain unavailable. External scope is inferred, not preserved original bytes.
- Original human prompt located in transcript `0a501352-1b1a-464e-ad81-9a8e1f6097e8.jsonl`, user timestamp `2026-10-22T10:05:55.755Z`, 340ms before first route. Unique user prompt in the bounded time window. Internal fingerprint not independently reproduced; correlation is timestamp/uniqueness, not a claimed hash match.
- Credential-free exact text is preserved as `tests/fixtures/p1/pilot-model-config-preflight-prompt.txt`.

## Actual root cause, not the preliminary scope hypothesis

Exact prompt replay before repair returns CONFIGURATION/external with no operationGoal and operation-verification. Instrumenting the pure classifier identifies exactly ONE matching config clause: `doi chieu cau hinh dang hoat dong` (“Đối chiếu cấu hình đang hoạt động”). Accent normalization conflates **đối** (compare in “đối chiếu”) with **đổi** (change). The mutation regex matched `doi` inside the comparison phrase.

Thus the helper's initial suggestion to infer repository scope from a global-default prohibition was NOT adopted. A prohibition does not prove a repository target. Nor was a generic configuration goal/receipt adapter introduced: a goal-only patch would not supply native configuration proof.

The narrow repair excludes `doi` immediately followed by `chieu` from config mutation verbs in source, installed resolver and embedded hook classifier. No repository/external detection, evidence policy, cap, ledger or receipt acceptance rule changed. Genuine “Đổi cấu hình”, comparison followed by an actual change, and global config commands retain CONFIGURATION/external.

Exact prompt now returns CODE_IMPLEMENTATION, preserving actual supervisor implementation/write obligations rather than creating an unrelated external configuration operation. Requested state was pilot mapping/spec/invocation correction, not global defaults. Existing alias probes and the finished pair verify actual requested mapping; there is no new probe to placate the gate.

## Verification and closure boundary

- RED: 12 failures /84 pass across all three classifier copies before repair, including exact original prompt.
- GREEN: 130/130 classifier/parity tests; 57/57 reconciliation/continuation/isolation tests.
- Existing Stop-boundary reconciliation replay with the exact prompt replaces stale CONFIGURATION/external with code/write evidence while retaining taskInstanceId and opSeq. Genuine operational negative controls remain enforced.
- No original live task seal is claimed: its contract already rotated. No ledger reset, cap reset, manufactured receipt or synthetic production mutation was performed. Test-only stale state lives in disposable fixtures.
- Runtime repair shipped v3.4.65: commit5a0a1d6d, pushed tag, GitHub Release, npm parity and official post-publish PASS. Fresh registry consumer verified CLI/install all three adapters, five classifier copies and Stop reconciliation; integrity matches dry-run. Full verifier native0 (9719 core pass/3skip), independent review APPROVED. macOS/Node22 replay, not live host gate-seal proof. Experiment execution is terminal and must never be restarted.
