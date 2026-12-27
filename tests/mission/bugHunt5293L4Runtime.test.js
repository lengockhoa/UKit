// Bug hunt 5.2.93, lane 4: mission store, redaction, evidence binding, worktree allocation.
import { afterEach, describe, expect, test } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { candidateOf, evidenceStale } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { redactText } from '../../template_project/.claude/ukit/runtime/mission/redact.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { allocationPolicy } from '../../template_project/.claude/ukit/runtime/worktree-allocation.mjs';
import { cleanRoots, mkRoot } from './_wp3-helpers.js';

afterEach(cleanRoots);

const storeUrl = pathToFileURL(fileURLToPath(new URL('../../template_project/.claude/ukit/runtime/mission/store.mjs', import.meta.url))).href;

describe('mission runtime', () => {
  test('concurrent first prompts of several sessions share one mission and keep every binding', async () => {
    const root = mkRoot();
    const script = path.join(mkRoot(), 'child.mjs');
    fs.writeFileSync(script, `const s = await import(${JSON.stringify(storeUrl)});
const [root, key, at] = process.argv.slice(2);
while (Date.now() < Number(at));
process.stdout.write(s.ensureMission({ projectRoot: root, sessionKey: key }).missionId);
`);
    const at = Date.now() + 500;
    const got = await Promise.all(Array.from({ length: 6 }, (_, i) => new Promise((resolve) => {
      let out = '';
      const child = spawn(process.execPath, [script, root, `s${i}`, String(at)], { timeout: 20000 });
      child.stdout.on('data', (d) => { out += d; });
      child.on('close', () => resolve(out));
    })));
    expect(new Set(got).size).toBe(1);
    const { sessions } = readActive(root);
    got.forEach((mid, i) => expect(sessions[`s${i}`]?.missionId).toBe(mid));
  }, 30000);

  test('redacting redacted text changes nothing', () => {
    for (const raw of ['API_KEY=abcdef1234567890 node k.js', 'password: "hunter2hunter2"']) {
      const once = redactText(raw).text;
      expect(redactText(once)).toMatchObject({ text: once, redactions: [] });
    }
  });

  test('a diff over 1 MB still binds evidence to the working tree', () => {
    const root = mkRoot();
    const git = (...args) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=t', ...args], { cwd: root, stdio: 'ignore' });
    git('init');
    fs.writeFileSync(path.join(root, 'a.txt'), 'x\n');
    git('add', '.');
    git('commit', '-m', 'init');
    fs.writeFileSync(path.join(root, 'a.txt'), 'line one\n'.repeat(200000));
    const candidate = candidateOf(root);
    expect(candidate.dirtySha).toBeTruthy();
    fs.writeFileSync(path.join(root, 'a.txt'), 'other\n'.repeat(300000));
    expect(evidenceStale(root, { candidate })).toEqual({ reason: 'candidate-changed', files: [] });
  });

  test('worktree allocation reads Cycle 1 and cycle-01 as the same cycle', () => {
    const cursor = 'Worktree-Policy: existing-only\nCycle: 1\nTaskScope: cycle-01/TASK-003 = plan:p\nWorktree-Allow: TASK-003 handoff/task-003 .worktrees/task-003 owner-1\n';
    expect(allocationPolicy(cursor, 'TASK-003').cycle).toBe('1');
    expect(allocationPolicy(cursor.replace('Cycle: 1', 'Cycle: 01').replace('cycle-01/', 'cycle-1/'), 'TASK-003').cycle).toBe('01');
    expect(() => allocationPolicy(cursor.replace('cycle-01/', 'cycle-11/'), 'TASK-003')).toThrow('frozen scope');
  });
});
