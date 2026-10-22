// Regression: a contract this router classified itself (contractOrigin 'classified') is a cache of
// the task's own prompt. After a classifier fix, an in-flight task kept enforcing the stale
// contract (false "missing operation-verification" block). Continuations now re-derive it from
// lastExplicitUserPromptText; genuine contracts and system-carried contracts are untouched.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const READ_ONLY = 'Audit src/auth/login.js and write the findings report into docs/analysis/AUDIT.md. Do not restart any service.';
const MIXED = 'Fix the bug in src/auth/login.js, add regression tests, then restart the service and verify it is healthy';
let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const statePath = () => path.join(root, '.claude/ukit/skill-router-state.json');
const shared = () => JSON.parse(fs.readFileSync(statePath(), 'utf8'));
const tamper = (fn) => { const s = shared(); fn(s); fs.writeFileSync(statePath(), JSON.stringify(s)); };
const toolEvent = (session) => route({ session_id: session, tool_name: 'Read', tool_input: { file_path: 'src/auth/login.js' } });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stale-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('stale classified contract is re-derived on continuation', () => {
  it('a stale MIXED contract on a prompt that does not order operations is corrected', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    const first = shared();
    const goodKind = first.routeSummary?.executionContract?.taskKind;
    expect(goodKind).not.toBe('MIXED');
    tamper((s) => { s.routeSummary.executionContract.taskKind = 'MIXED'; s.routeSummary.executionContract.completionEvidence = ['write-evidence', 'operation-verification']; });
    toolEvent('S1');
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routeSummary.executionContract.taskKind).toBe(goodKind);
    expect(after.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });

  it('negative control: a genuine MIXED contract is retained across continuation', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const first = shared();
    const kind = first.routeSummary.executionContract.taskKind;
    const evidence = first.routeSummary.executionContract.completionEvidence;
    toolEvent('S1');
    const after = shared();
    expect(after.taskInstanceId).toBe(first.taskInstanceId);
    expect(after.routeSummary.executionContract.taskKind).toBe(kind);
    expect(after.routeSummary.executionContract.completionEvidence).toEqual(evidence);
  });

  it('system-carried contracts are never re-derived', () => {
    route({ session_id: 'S1', prompt: READ_ONLY });
    tamper((s) => { s.contractOrigin = 'carried-system'; s.routeSummary.executionContract.taskKind = 'MIXED'; s.routeSummary.executionContract.completionEvidence = ['write-evidence', 'operation-verification']; });
    toolEvent('S1');
    const after = shared();
    expect(after.routeSummary.executionContract.taskKind).toBe('MIXED');
    expect(after.routeSummary.executionContract.completionEvidence).toContain('operation-verification');
  });

  it('a new task prompt is classified on its own, not from the previous contract', () => {
    route({ session_id: 'S1', prompt: MIXED });
    const first = shared();
    route({ session_id: 'S1', prompt: READ_ONLY });
    const next = shared();
    expect(next.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(next.routeSummary.executionContract.completionEvidence).not.toContain('operation-verification');
  });
});
