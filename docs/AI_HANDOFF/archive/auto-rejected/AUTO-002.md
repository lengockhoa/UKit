# AUTO-002 — self-improve: timeout-hang fix for "python3 -"

- Status: `cancelled_superseded` — rejected 2026-11-13: false `timeout-hang` classification (substring match in command text; ledger shows no timeout). Kept only so the signature stays claimed.
- Size: `S`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/plans/SELF_IMPROVE_CODE_LANE.md`
- Spec references: `docs/AI_HANDOFF/SPEC.md` §self-improve
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Recurring verification failure pattern `"python3 -"` — signature: `python3 -` —
seen 11× across 3 sessions. Apply the whitelisted
**timeout-hang** fix: Increase the timeout, add an explicit deadline, and retry once before giving up.

## Target Files

- `(determine from evidence block)` — apply the timeout-hang fix

## Evidence (frozen — do not re-derive)

```json
{
  "signature": "python3 -",
  "count": 11,
  "sessions": 3,
  "commands": [
    "python3 - <<'E'\nimport re\np='CHANGELOG.md';s=open(p,encoding='utf8').read()\na=s.index('## 3.4.49');b=s.index('## 3.4.48')\nnew='''## 3.4.49 - 2026-10-19\n\n**Conditional consumer verification intent closure.**\n- Fix a live Completion Gate false write obligation: a verification request (\"Mục tiêu: xác nhận …\") whose source repair/release steps apply only if a defect is found, plus a disposable test-project setup, was classified CODE_IMPLEMENTATION and demanded write-evidence even after a real `npm test` exit 0. The classifier now recognizes a declared verification goal with a narrowly structured conditional repair branch and `xác nhận` as a verify lead; unconditional trailing orders, quoted goals and non-repair conditionals still block.\n- Safety preserved: when the conditional repair branch is actually taken (an owned in-project substantive source write), the evaluator re-activates the release-publication demand; explicit publish prohibitions dominate. Classifier copies (src, resolver, hook) are pinned by a mirror parity test.\n- Reproduced through the npm 3.4.48 consumer router/record/Stop lifecycle with real native exits; no receipt fabrication, task reassignment or ledger reset. Direct `node --test` recognition is unchanged. Verified on macOS/Node 22 only; OMP live attribution UNVERIFIED; no paid OMP smoke or CI dispatch.\n\n'''\nopen(p,'w',encoding='utf8').write(s[:a]+new+s[b:])\np='docs/WORKLOG.md';s=open(p,encoding='utf8').read()\ne='''- 2026-10-19 — 3.4.49: npm 3.4.48 consumer reproduced false write-evidence block on a conditional-repair verification request (real `npm test` exit 0). RED→GREEN: classifier narrowing (+`xac nhan` verify lead) in 3 mirrored copies, evaluator re-activates release proof after an owned in-project source write (repair-branch replay BLOCKs on release-publication). 3 new test files, focused 166/166. WORKLOG rotated C59–C62 to archive. Limits: macOS/Node 22, OMP attribution UNVERIFIED, no paid smoke/CI.\n'''\ns=s.replace('# Worklog\\n','# Worklog\\n'+e,1);open(p,'w',encoding='utf8').write(s)\np='docs/STATUS.md';s=open(p,encoding='utf8').read()\ns=re.sub(r'- v3\\.4\\.48 consumer Git/ownership/Stop matrix PASS, but.*\\n','- v3.4.49 conditional-verification false-block fix prepared; ship chain (commit/tag/release/npm/consumer) in progress. OMP live attribution UNVERIFIED; no paid run authorized.\\n',s)\nopen(p,'w',encoding='utf8').write(s)\nE\nwc -l docs/WORKLOG.md\nyarn -s vitest run tests/consistency/liveStateDocs.test.js tests/consistency/conditionalRepairMirrorParity.test.js 2>&1 | tail -8; yarn -s docs:render:check 2>&1 | tail -3; node scripts/install/sync-installed-mirror.mjs --check 2>&1 | tail -2",
    "python3 - <<'E'\np='docs/STATUS.md';L=open(p,encoding='utf8').read().split('\\n')\nL[3]='- Updated by: v3.4.49 RELEASED_AND_CONSUMER_VERIFIED — release 7fea444a, npm registry parity 3.4.49 + fresh registry consumer (12/12 matrix, exact request ACCEPT, repair branch BLOCK release-publication); macOS/Node 22 only; OMP live attribution UNVERIFIED'\nL[26]='## Current release — v3.4.49'\nL[27]='- Release commit `7fea444a` pushed to `main`; annotated tag `v3.4.49`; GitHub Release published; npm publish ran once and registry serves 3.4.49 (verify-release --post-publish PASS). Fresh npm consumer: CLI 3.4.49 + install + assets/runtime imports PASS.'\nopen(p,'w',encoding='utf8').write('\\n'.join(L))\nE\nsed -n 29p docs/STATUS.md | cut -c1-200\nyarn -s vitest run tests/consistency/liveStateDocs.test.js tests/consistency/docContracts.test.js 2>&1 | tail -6",
    "python3 - <<'EOF'\np='tests/hooks/createDelegationGuard.test.js'\ns=open(p,encoding='utf-8').read()\ns=s.replace(\"\"\"  it('child whose parent link is missing does not invent a restriction', () => {\n    expect(write(ompChild(path.join(tmp, 'gone.jsonl'), 'c3.jsonl'), 'src/a.js')).toBe(0);\n  });\"\"\",\"\"\"  it('child whose parent link is missing does not invent a restriction', () => {\n    expect(write(ompChild(path.join(tmp, 'gone.jsonl'), 'c3.jsonl'), 'src/a.js')).toBe(0);\n  });\n  it('child whose parent transcript is gone but whose PARENT has a create marker stays bound', () => {\n    const dir = path.join(tmp, '.ukit/storage/cache/handoff-phase');\n    fs.mkdirSync(dir, { recursive: true });\n    fs.writeFileSync(path.join(dir, 'parent-sess.json'), JSON.stringify({ phase: 'create', ts: Date.now() }));\n    const child = ompChild(path.join(tmp, 'parent-sess.jsonl'), 'c4.jsonl');\n    expect(write(child, 'src/a.js')).toBe(2);\n    expect(write(child, 'docs/a.md')).toBe(0);\n  });\n  it('a create marker of an unrelated concurrent session is not inherited', () => {\n    const dir = path.join(tmp, '.ukit/storage/cache/handoff-phase');\n    fs.mkdirSync(dir, { recursive: true });\n    fs.writeFileSync(path.join(dir, 'other-sess.json'), JSON.stringify({ phase: 'create', ts: Date.now() }));\n    expect(write(ompChild(path.join(tmp, 'parent-x.jsonl'), 'c5.jsonl'), 'src/a.js')).toBe(0);\n  });\"\"\",1)\nopen(p,'w',encoding='utf-8').write(s)\nEOF\nnpx vitest run tests/hooks/createDelegationGuard.test.js tests/index 2>&1 | tail -15"
  ],
  "files": []
}
```

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | pattern signature "python3 -" repro | failing path exercised | fixture from Evidence block |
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

### 2026-10-19T04:14:07.576Z · planner · ukit self-improve
Auto-generated by `ukit self-improve` at 2026-10-19T04:14:07.576Z from mined failure-patterns artifact.

<!-- auto-proposal: do-not-approve-without-human-review -->
