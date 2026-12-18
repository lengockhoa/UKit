// @test-size medium
// Batch 19 C7: `mission verify <id> test <ref>` needs proof of a run (ledger receipt or --run), never a bare string.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runMission } from '../../src/cli/commands/mission.js';

let root; let snap;
const cli = async (...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: root, argv: ['--session', 'cx', ...argv], log: (l) => lines.push(l) });
  const exit = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), exit };
};
const ledger = (receipts) => {
  const dir = path.join(root, '.ukit/storage/cache/exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 's1.json'), JSON.stringify({ receipts }));
};

beforeAll(() => {
  snap = fs.mkdtempSync(path.join(os.tmpdir(), 'w20-verify-snap-'));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(snap, '.claude'), { recursive: true });
});
afterAll(() => fs.rmSync(snap, { recursive: true, force: true }));
beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w20-verify-')));
  fs.cpSync(path.join(snap, '.claude'), path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), '{"name":"demo"}\n');
  await cli('capture', 'Add a CSV export to src/report.js');
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); process.exitCode = 0; });

describe('mission verify test evidence (C7)', () => {
  it('refuses a bare command string and names --run', async () => {
    const r = await cli('verify', 'AC-1', 'test', 'node --test');
    expect(r.exit).toBe(1);
    expect(r.out).toContain('--run');
    expect(r.out).not.toContain('verified AC-1');
  });

  it('accepts a command that has a passing ledger receipt', async () => {
    ledger([{ kind: 'verification', command: 'node  --test', success: true, exitCode: 0, ts: Date.now() }]);
    const r = await cli('verify', 'AC-1', 'test', 'node --test');
    expect(r.exit).toBe(0);
    expect(r.out).toContain('verified AC-1');
  });

  it('refuses when the ledger receipt failed', async () => {
    ledger([{ kind: 'verification', command: 'node --test', success: false, exitCode: 1, ts: Date.now() }]);
    expect((await cli('verify', 'AC-1', 'test', 'node --test')).exit).toBe(1);
  });

  it('refuses a passing receipt that is old, undated or recorded before the current HEAD commit', async () => {
    ledger([{ kind: 'verification', command: 'node --test', success: true, exitCode: 0, ts: Date.now() - 3 * 3_600_000 }]);
    expect((await cli('verify', 'AC-1', 'test', 'node --test')).exit).toBe(1);
    ledger([{ kind: 'verification', command: 'node --test', success: true, exitCode: 0 }]);
    expect((await cli('verify', 'AC-1', 'test', 'node --test')).exit).toBe(1);
    const git = (...a) => spawnSync('git', a, { cwd: root, timeout: 10_000, env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });
    git('init', '-q'); git('add', 'package.json'); git('commit', '-qm', 'c');
    ledger([{ kind: 'verification', command: 'node --test', success: true, exitCode: 0, ts: Date.now() - 600_000 }]);
    const r = await cli('verify', 'AC-1', 'test', 'node --test');
    expect(r.exit).toBe(1);
    expect(r.out).not.toContain('verified AC-1');
  });

  it('--run executes the command and records it on exit 0', async () => {
    const r = await cli('verify', 'AC-1', 'test', 'node -e "process.exit(0)"', '--run');
    expect(r.exit).toBe(0);
    expect(r.out).toContain('verified AC-1 by test');
  });

  it('--run records nothing when the command fails', async () => {
    const r = await cli('verify', 'AC-1', 'test', 'node -e "process.exit(3)"', '--run');
    expect(r.exit).toBe(1);
    expect(r.out).toContain('exited 3');
    expect(r.out).not.toContain('verified AC-1');
  });

  it('--run is limited to kind test; other kinds keep working', async () => {
    expect((await cli('verify', 'AC-1', 'review', 'x', '--run')).exit).toBe(1);
    const ok = await cli('verify', 'AC-1', 'review', 'transcript:l1');
    expect(ok.exit).toBe(0);
  });
});
