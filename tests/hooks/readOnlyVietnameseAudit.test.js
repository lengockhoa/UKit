import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { applyTaskSemantics } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';

// Regression (task-75ec70bc…): a read-only Vietnamese audit was routed MIXED, so the Stop gate demanded
// write-evidence + operation-verification for a report-only turn. Causes: bare "trien khai" ("implement",
// "Tier 3 truc tiep trien khai thay Tier 2") counted as a runtime deploy order; "chinh sach" (policy) and
// "nhung diem phai sua" (a report heading) counted as code-change verbs.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'skill-router.sh');
const CATALOG = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'route-catalog.mjs');
const AUDIT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'tier-orchestration-audit-prompt.txt'), 'utf8');

const classifiers = { src: classifySrc, installed: classifyInstalled };

describe.each(Object.entries(classifiers))('task semantics (%s)', (_name, classify) => {
  it('read-only Vietnamese audit is READ_ONLY and needs no write-evidence', () => {
    const semantic = classify({ promptText: AUDIT });
    expect(semantic.taskKind).toBe('READ_ONLY');
    const applied = applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, semantic);
    expect(applied.completionEvidence).not.toContain('write-evidence');
    expect(applied.completionEvidence).not.toContain('operation-verification');
  });

  it('bare "trien khai" in an audit sentence is not a deploy order', () => {
    expect(classify({ promptText: 'Kiểm tra xem Tier 3 trực tiếp triển khai thay Tier 2 có đúng không. Không sửa code.' }).taskKind).toBe('READ_ONLY');
  });

  it('implementation request still requires write + verification evidence', () => {
    const semantic = classify({ promptText: 'Sửa src/core/diffPlan.js để giữ model của người dùng, triển khai thay đổi và chạy test.' });
    expect(semantic.taskKind).toBe('CODE_IMPLEMENTATION');
    const applied = applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, semantic);
    expect(applied.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });

  it('"chinh sach" in an implementation request does not hide the real verb', () => {
    expect(classify({ promptText: 'Cập nhật chính sách retry trong src/core/retry.js' }).taskKind).toBe('CODE_IMPLEMENTATION');
  });

  it('code change plus a real service restart stays MIXED', () => {
    const semantic = classify({ promptText: 'Fix the scheduler in src/scheduler.js, then restart the api service and verify it responds.' });
    expect(semantic.taskKind).toBe('MIXED');
    const applied = applyTaskSemantics({ completionEvidence: ['verification-evidence'] }, semantic);
    expect(applied.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'operation-verification']));
  });

  it('"trien khai len production" is still a runtime operation', () => {
    const semantic = classify({ promptText: 'Triển khai lên production service api ngay bây giờ' });
    expect(semantic.taskKind).toBe('OPERATIONAL');
    expect(semantic.operationGoal?.domain).toBe('service-runtime');
  });
});

describe('skill-router.sh parity on the audit prompt', () => {
  let tmp;
  beforeEach(() => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-viaudit-'));
    fs.mkdirSync(path.join(tmp, '.claude', 'skills'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.claude', 'ukit', 'index'), { recursive: true });
    fs.copyFileSync(CATALOG, path.join(tmp, '.claude', 'ukit', 'index', 'route-catalog.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'lane-signals.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(tmp, '.claude', 'ukit', 'index', 'publication-intent.mjs'));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  it('hook classifies the audit prompt READ_ONLY', () => {
    execFileSync(HOOK, [], {
      cwd: tmp,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmp },
      input: JSON.stringify({ session_id: 'sess-viaudit', prompt: AUDIT }),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const state = JSON.parse(fs.readFileSync(path.join(tmp, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    const contract = state.routeSummary.executionContract;
    expect(contract.taskKind).toBe('READ_ONLY');
    expect(contract.completionEvidence).not.toContain('write-evidence');
    expect(contract.completionEvidence).not.toContain('operation-verification');
    const r = evaluateCompletion({ state, ledger: {} });
    expect(r.missingEvidence ?? []).not.toContain('write-evidence');
  });
});
