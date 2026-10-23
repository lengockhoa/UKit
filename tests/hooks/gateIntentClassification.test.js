import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics as classifyInstalled, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';

// P0 — a read-only forensic investigation was routed MIXED/git-integrity (write + operation-verification demanded),
// so the Stop gate refused a report-only turn. Root cause: Vietnamese negators stayed clause-local, so the bullet
// "Không npm publish, git push, release, version bump." negated only "npm publish"; "git push" became an order.
// "chính xác" (= exact) was also read as the edit verb "chỉnh", and noun uses ("phương án sửa") as orders.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INVESTIGATION = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p0', 'omp-stall-investigation-prompt.txt'), 'utf8');
const both = (promptText) => [classifySrc({ promptText }), classifyInstalled({ promptText })];

describe('P0 read-only investigation is not an order', () => {
  it('R1/R2: the real OMP stall investigation prompt is READ_ONLY with no write/operation obligation', () => {
    for (const c of both(INVESTIGATION)) {
      expect(c.taskKind).toBe('READ_ONLY');
      expect(c.operationGoal).toBeUndefined();
      expect(applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, c).completionEvidence)
        .not.toEqual(expect.arrayContaining(['write-evidence']));
    }
  });
  it.each([
    ['Vietnamese negated enumeration', 'Điều tra log và báo cáo.\n* Không npm publish, git push, release, version bump.'],
    ['debug + report + no-edit', 'Debug OMP, đọc log, tìm root cause và báo cáo. Không sửa code dự án.'],
    ['"chính xác" is not an edit verb', 'Hãy đọc log và nói chính xác nguyên nhân.'],
    ['noun "phương án sửa"', 'Điều tra nguyên nhân và nêu phương án sửa tối thiểu. Không sửa gì.'],
  ])('R2: %s', (_n, p) => { for (const c of both(p)) expect(c.taskKind).toBe('READ_ONLY'); });
  it('R3: verbs quoted from a log ("fix the implementation and release") do not escalate', () => {
    for (const c of both('Investigate why the log says "fix the implementation and release 3.4.45". Report only. Do not change anything.')) {
      expect(c.taskKind).toBe('READ_ONLY');
    }
  });
  it('an explicitly requested report artifact has an artifact obligation, not source-code verification', () => {
    for (const c of both('Investigate logs and write a report to docs/report.md')) {
      expect(c.taskKind).toBe('DOCUMENTATION_OUTPUT');
      expect(applyTaskSemantics({}, c).completionEvidence).toEqual(['report-artifact']);
    }
  });
  it('a report artifact never downgrades an accompanying code-change order', () => {
    for (const c of both('Fix the bug and write a report to docs/report.md')) expect(c.taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('R10: src and installed classifiers agree on every case', () => {
    for (const p of [INVESTIGATION, 'Fix the bug in src/a.js', 'Không npm publish, git push. Điều tra log.']) {
      expect(classifySrc({ promptText: p }).taskKind).toBe(classifyInstalled({ promptText: p }).taskKind);
    }
  });
});

describe('P0 real implementation orders stay gated', () => {
  it.each([
    'Fix the login bug in src/auth.js and add a test',
    'check and fix bug in the scheduler',
    'Implement the retry logic in src/queue.js',
    'Sửa lỗi đăng nhập trong src/auth.js',
    'Không sửa BAGuide. Hãy sửa src/gate.js',
    'Không đọc log nữa, sửa src/gate.js',
  ])('N1/N3: %s', (p) => { for (const c of both(p)) expect(c.taskKind).toBe('CODE_IMPLEMENTATION'); });
  it('N1: a negated publish does not downgrade a real fix, but a real publish still adds the operation', () => {
    for (const c of both('Sửa src/a.js. Không git push.')) expect(c.taskKind).toBe('CODE_IMPLEMENTATION');
    for (const c of both('Fix src/a.js then git push origin main')) expect(c.taskKind).toBe('MIXED');
  });
});

describe('wait/hold-only requests order no change', () => {
  it.each([
    ['Vietnamese wait + freeze', 'Tiếp tục chờ đúng job b16fp5buj, không chạy trùng. Đọc output tới footer, phân biệt exit wrapper và exit runner. Giữ candidate đóng băng, không sửa thêm trong lúc verify.'],
    ['English wait', 'Keep waiting on the single yarn test job. Read the output to the footer and report the exit status.'],
    ['monitor', 'Monitor the release verifier until it finishes, then report its exit code.'],
  ])('%s is verification-only, not a write order', (_n, p) => {
    for (const c of both(p)) {
      expect(c.taskKind).toBe('READ_ONLY');
      expect(applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, c).completionEvidence)
        .toEqual(['verification-evidence']);
    }
  });
  it.each([
    'Wait for the build, then fix the failing test.',
    'Chờ verifier xong rồi sửa lỗi trong src/app.js.',
    'Keep waiting and then update the changelog.',
  ])('a wait that carries a real order stays an implementation: %s', (p) => {
    for (const c of both(p)) expect(c.taskKind).not.toBe('READ_ONLY');
  });
});
