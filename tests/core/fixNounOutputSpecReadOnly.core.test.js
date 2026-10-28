import { describe, it, expect } from 'vitest';
import { classifyTaskSemantics, applyTaskSemantics } from '../../src/core/executionContracts.js';

// FS-07 (src twin of the FS-01 fix in route-resolver.mjs): an audit/inventory/report prompt whose
// OUTPUT SPEC names fix deliverables ("Output: fix direction", "each: title, fix direction") was
// classified CODE_IMPLEMENTATION by src/core/executionContracts.js, so the src route surface
// (src/index/taskRouting.js consumers) owed write evidence for a read-only turn. This file pins the
// SAME matrix as tests/index/fixNounOutputSpecReadOnly.test.js — but against the src classifier —
// so both classifiers stay in agreement (see also tests/hooks/gateIntentClassification.test.js R10).
// Kept as real orders: "Do not edit. Fix src/auth.js", "audit, then fix X",
// "fix the bug in parser.ts", and a determiner object inside an output spec.

const READ_ONLY_MATRIX = [
  ['bug probe: read-only + adjective + audit noun', 'READ-ONLY DEFECT AUDIT. Do NOT edit anything. Output: fix direction.'],
  ['bug probe: each: deliverable list', 'audit the handoff. Do not edit. each: title, fix direction.'],
  ['bug probe: minimal read-only audit', 'READ-ONLY audit. Output: fix direction.'],
  ['inventory with fix list', 'READ-ONLY inventory. No edits. Output: fixes, fix list.'],
  ['acceptance-only deliverable', 'READ-ONLY defect audit. Do not edit anything. each: title, acceptance to close.'],
  ['vietnamese inventory-only', 'Chỉ kiểm kê. Không sửa. Output: fix direction.'],
  ['vietnamese audit-only fields', 'Audit-only task. Không sửa file. Report fields: fix direction.'],
  ['existing matrix case stays read-only', 'Audit the source and propose a fix direction, but do not implement it.'],
  ['keep: fix lists deliverable', 'Audit repo. Output: fix lists'],
  ['review then run tests is verification, not mutation', 'Review the auth module and run the tests'],
  ['investigate then run tests to confirm', 'Investigate the crash, run the tests to confirm'],
  ['push back is not a push order', 'Review PR and push back on the design'],
  ['release notes is a noun phrase', 'Audit the repo; release notes summary'],
];
const CODE_MATRIX = [
  ['audit then concrete fix order', 'Audit the module, then fix the bugs you find in parser.ts'],
  ['bare imperative fix', 'fix the bug in src/auth.js'],
  ['no-edit declaration + explicit fix order', 'Do not edit the docs. Fix src/auth.js.'],
  ['vietnamese imperative fix', 'Sửa lỗi đăng nhập trong src/auth.js'],
  ['implement order', 'Implement the retry logic in src/queue.js'],
  ['mixed audit-then-fix', 'audit first, then fix whatever you find'],
  ['determiner object inside output spec stays an order', 'Output: fix the bug in parser.ts'],
  ['report fix with path object', 'Report: fix src/a.js'],
  ['report fix path then and-verb continuation', 'Report: fix src/a.js and run tests'],
  ['report fix bare object', 'Report: fix parser'],
  ['report fix lint errors', 'Report: fix lint errors'],
  ['report back fix path', 'Report back: fix src/a.js'],
  ['format fix everything then report', 'Format: fix everything then report'],
  ['report fix problems found', 'Report: fix problems found'],
  ['report fix issues in src', 'Report: fix issues in src'],
  ['report fix it', 'Report: fix it'],
  ['output fix path', 'Output: fix src/a.js'],
  ['no-edit declaration then fix order', 'Do not edit tests. Fix the parser'],
  ['list changes then fix them', 'List the changes then fix them'],
  // FS-01 round-2 (B1): a deliverable noun followed by a later order verb keeps the order.
  ['B1 fix list then publish', 'Audit repo. Output: fix list, publish'],
  ['B1 fix list then release', 'Audit repo. Output: fix list, release'],
  ['B1 fix list then bare fix', 'Audit repo. Output: fix list, fix'],
  ['B1 findings then bare fix', 'Audit repo. Output: findings, fix'],
  // FS-01 round-2 (B2): a file extension dot is not a clause boundary or noun terminator.
  ['B2 fix items.ts', 'Audit repo. Output: fix items.ts'],
  ['B2 fix plan.json', 'Audit repo. Output: fix plan.json'],
  ['B2 fix list.md', 'Audit repo. Output: fix list.md'],
  ['B2 report fix findings.md', 'Report: fix findings.md'],
  // FS-01 round-2 (B3/B4): a bare report fix is an order, consistent with Output: fix.
  ['B3 report bare fix', 'Report: fix'],
  ['B4 report fix then publish next line', 'Report: fix\nrun yarn publish'],
  // FS-01 round-2b (B5): an order clause AFTER the output span (newline/semicolon separated) still
  // orders the change; the residual guard must inspect the whole request, not only the span.
  ['B5 fix lists newline then publish', 'Audit repo. Output: fix lists\npublish'],
  ['B5 fix lists newline then release', 'Audit repo. Output: fix lists\nrelease'],
  ['B5 fix lists newline then apply', 'Audit repo. Output: fix lists\napply the patch'],
  ['B5 fix lists newline then run implementation', 'Audit repo. Output: fix lists\nrun the implementation'],
  ['B5 fix lists semicolon then publish', 'Audit repo. Output: fix lists; publish'],
];
// Commit/push after a fix-noun output span: MIXED (write obligations kept) plus the native git goal.
const MIXED_MATRIX = [
  ['report fix object then then-commit', 'Report: fix bugs then commit'],
  ['report fix object then comma commit', 'Report: fix auth bug, commit'],
  ['B1 fix list then commit and push', 'Audit repo. Output: fix list, commit and push'],
  ['B1 fix list then then-commit', 'Audit repo. Output: fix list, then commit'],
  ['B1 fix notes and commit', 'Audit repo. Output: fix notes, and commit'],
  ['B1 fix plan then push', 'Audit repo. Output: fix plan, push'],
  ['B1 bare fix then commit', 'Audit repo. Output: fix, commit'],
  ['B4 report fix then commit on next line', 'Report: fix\nthen commit'],
  ['B4 report fix then commit next line', 'Report: fix\ncommit the changes'],
  ['B5 fix lists newline then commit', 'Audit repo. Output: fix lists\ncommit the changes'],
  ['B5 fix lists semicolon then commit', 'Audit repo. Output: fix lists; commit'],
  ['B5 fix lists newline then push', 'Audit repo. Output: fix lists\npush'],
  ['B5 fix lists semicolon then push', 'Audit repo. Output: fix lists; push'],
];

describe('FS-07 src classifier: fix-noun deliverable specs do not make an audit a mutation', () => {
  it.each(READ_ONLY_MATRIX)('READ_ONLY: %s', (_name, prompt) => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    expect(semantic.taskKind, prompt).toBe('READ_ONLY');
    const contract = applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, semantic);
    expect(contract.completionEvidence).not.toContain('write-evidence');
    expect(contract.completionEvidence).not.toContain('operation-verification');
  });

  it.each(CODE_MATRIX)('CODE_IMPLEMENTATION: %s', (_name, prompt) => {
    expect(classifyTaskSemantics({ promptText: prompt }).taskKind, prompt).toBe('CODE_IMPLEMENTATION');
  });

  it.each(MIXED_MATRIX)('MIXED (write kept + git goal): %s', (_name, prompt) => {
    const semantic = classifyTaskSemantics({ promptText: prompt });
    expect(semantic.taskKind, prompt).toBe('MIXED');
    expect(semantic.operationGoal?.domain, prompt).toBe('git-integrity');
    expect(applyTaskSemantics({ completionEvidence: [] }, semantic).completionEvidence, prompt)
      .toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
  });
});
