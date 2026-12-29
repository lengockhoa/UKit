import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runMission } from '../../src/cli/commands/mission.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let proj;
let sub;
let exitCode;

beforeAll(() => {
  exitCode = process.exitCode;
  proj = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-hosts-mission-')));
  sub = path.join(proj, 'packages', 'app');
  fs.mkdirSync(sub, { recursive: true });
  fs.cpSync(path.join(repoRoot, 'template_project', '.claude', 'ukit'), path.join(proj, '.claude', 'ukit'), { recursive: true });
  // Capture must not start the background temp sweeper from a test.
  fs.rmSync(path.join(proj, '.claude', 'ukit', 'runtime', 'tmp-clean.mjs'), { force: true });
  fs.writeFileSync(path.join(sub, 'master.md'), 'Add a footer to page.js\n');
});

afterAll(() => {
  process.exitCode = exitCode;
  fs.rmSync(proj, { recursive: true, force: true });
});

const run = async (projectRoot, ...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot, argv, log: (line) => lines.push(String(line)) });
  return { code: process.exitCode, text: lines.join('\n') };
};

describe('ukit mission from a subfolder', () => {
  it('uses the journal of the installed project, including the owner STOP', async () => {
    expect((await run(sub, 'capture', '--master', 'master.md')).text).toContain('prompt captured');
    expect(fs.existsSync(path.join(sub, '.ukit'))).toBe(false);
    await run(proj, 'capture', 'stop');
    const guarded = await run(sub, 'guard', 'git commit -m x');
    expect(guarded.code).toBe(1);
    expect(guarded.text).toContain('owner STOP');
  });
});
