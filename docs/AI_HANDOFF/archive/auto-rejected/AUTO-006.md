# AUTO-006 — self-improve: timeout-hang fix for "node <arg>"

- Status: `cancelled_superseded` — rejected 2026-11-13: false `timeout-hang` classification (substring match in command text; ledger shows no timeout). Kept only so the signature stays claimed.
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/plans/SELF_IMPROVE_CODE_LANE.md`
- Spec references: `docs/AI_HANDOFF/SPEC.md` §self-improve
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Recurring verification failure pattern `"node <arg>"` — signature: `node <arg>` —
seen 3× across 3 sessions. Apply the whitelisted
**timeout-hang** fix: Increase the timeout, add an explicit deadline, and retry once before giving up.

## Target Files

- `(determine from evidence block)` — apply the timeout-hang fix

## Evidence (frozen — do not re-derive)

```json
{
  "signature": "node <arg>",
  "count": 3,
  "sessions": 3,
  "commands": [
    "node /tmp/ukit-route-redgreen.mjs && cd /Volumes/KHOA_EXTENAL/WORKING_PROJECT/WORKING/UKit && yarn vitest run tests/hooks/readOnlyMisroute.test.js tests/hooks/implementationVsReadOnlyMatrix.test.js tests/hooks/semanticEngineParity.test.js tests/hooks/readOnlyContractParity.test.js tests/hooks/skillRouterHook.test.js 2>&1 | tail -5",
    "node scripts/install/sync-installed-mirror.mjs --check > /tmp/ukit-release-3470-WPB65qqJ/round3-mirror.log 2>&1; mirror=$?; node --input-type=module -e 'import fs from \"node:fs\";import crypto from \"node:crypto\";import {execFileSync} from \"node:child_process\";import {candidateFingerprint} from \"./scripts/release/candidate-state.mjs\";const d=\"/tmp/ukit-release-3470-WPB65qqJ/\";const baseline=JSON.parse(fs.readFileSync(d+\"mirror-owner-before.json\"));for(const [p,h]of Object.entries(baseline))if(crypto.createHash(\"sha256\").update(fs.readFileSync(p)).digest(\"hex\")!==h)throw Error(\"Protected drift \"+p);const mirror=fs.readFileSync(d+\"round3-mirror.log\",\"utf8\");const extras=mirror.split(\"\\n\").filter(x=>x.startsWith(\"MIRROR-ONLY \")).map(x=>x.slice(12));const expected=Object.keys(baseline).filter(x=>x.startsWith(\".claude/ukit/runtime/\"));if(!mirror.includes(\"0 drifted, 4 mirror-only\")||extras.length!==4||extras.some(x=>!expected.includes(x)))throw Error(\"Mirror contract failed\");const root=fs.realpathSync(\".\");for(const k of [\"UKIT_RELEASE_VERIFY_ACTIVE\",\"VITEST\",\"UKIT_VERIFY_NO_LOCK\",\"UKIT_VERIFY_STEP_TIMEOUT_MS\",\"NODE_OPTIONS\"])if(process.env[k])throw Error(\"Unexpected env \"+k);const lock=\"/tmp/ukit-release-verify-\"+crypto.createHash(\"sha1\").update(root).digest(\"hex\").slice(0,10)+\".lock\";if(fs.existsSync(lock))throw Error(\"Verifier lock present\");const paths=JSON.parse(fs.readFileSync(d+\"release-paths.json\"));if(!paths.includes(\"tests/index/indexDiscoveryLiveness.test.js\"))paths.push(\"tests/index/indexDiscoveryLiveness.test.js\");fs.writeFileSync(d+\"release-paths.json\",JSON.stringify(paths,null,2)+\"\\n\");fs.writeFileSync(d+\"round3-worktrees-before.txt\",execFileSync(\"git\",[\"worktree\",\"list\",\"--porcelain\"]));const record={roundsCompleted:3,maxRounds:10,additionalAllowance:1,used:1,candidate:candidateFingerprint(root),preflight:\"combined48 twice; concurrent151; P0161; docs59; artifact39; independent33+9; mirror preservation satisfied despite checker exit1; protected6\",startedAt:new Date().toISOString(),status:\"launching-no-retry\"};fs.writeFileSync(d+\"round3-final-authorization.json\",JSON.stringify(record,null,2)+\"\\n\",{flag:\"wx\"});console.log(JSON.stringify(record,null,2));'; ready=$?; if [ \"$ready\" -ne 0 ]; then exit \"$ready\"; fi; started=$(date +%s); PATH=\"/tmp/ukit-release-3470-WPB65qqJ/fixture-bin:$PATH\" yarn release:verify > /tmp/ukit-release-3470-WPB65qqJ/round3-final-full.log 2>&1; result=$?; finished=$(date +%s); printf '\\nNATIVE_VERIFIER_EXIT=%s\\nELAPSED_SECONDS=%s\\n' \"$result\" \"$((finished-started))\" >> /tmp/ukit-release-3470-WPB65qqJ/round3-final-full.log; python3 -I -c 'from pathlib import Path;print(Path(\"/tmp/ukit-release-3470-WPB65qqJ/round3-final-full.log\").read_text()[-15000:])'; exit \"$result\"",
    "node ./bin/ukit install >/dev/null 2>&1; npx vitest run tests/index/playbookRegistry.test.js tests/index/routingOrchestration.test.js 2>&1 | grep -E \"AssertionError|❯ tests|^\\s+[0-9]+\\|.*(prompt|text|Promp)\" | head -20"
  ],
  "files": []
}
```

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | pattern signature "node <arg>" repro | failing path exercised | fixture from Evidence block |
| 2 | regression | fix holds | GREEN after patch | same fixture |

## Test Files

- (executor picks the closest existing test file for the target)

## Verification Commands

```bash
yarn test <targeted test file>
```

## Acceptance Criteria

- [ ] Targeted test green (RED → GREEN evidence in Executor Report).
- [ ] No regression in the related suite.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none)

---

## Discussion

### 2026-10-28T02:18:23.370Z · planner · ukit self-improve
Auto-generated by `ukit self-improve` at 2026-10-28T02:18:23.370Z from mined failure-patterns artifact.

<!-- auto-proposal: do-not-approve-without-human-review -->
