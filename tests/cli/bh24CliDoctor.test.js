// A hook the install record lists but that is gone is skipped at run time; doctor must not call that healthy.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runDoctor } from '../../src/cli/commands/doctor.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK = '.claude/hooks/block-dangerous.mjs';

let projectRoot;
let homeDir;
let logs;
let prevExit;

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24doc-proj-'));
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24doc-home-'));
  fs.mkdirSync(path.join(projectRoot, '.claude', 'ukit', '.ukit'), { recursive: true });
  fs.writeFileSync(
    path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
    JSON.stringify({ tool: 'ukit', version: '0.0.1', files: [{ p: HOOK }] }),
  );
  logs = [];
  prevExit = process.exitCode;
  vi.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = prevExit;
  fs.rmSync(projectRoot, { recursive: true, force: true });
  fs.rmSync(homeDir, { recursive: true, force: true });
});

const doctor = () => runDoctor({ packageRoot, projectRoot, argv: [], homeDir });

describe('ukit doctor: installed scripts', () => {
  it('fails and names a hook that is gone', async () => {
    await doctor();
    expect(logs.join('\n')).toContain(`Installed hook and runtime files are present (missing 1: ${HOOK})`);
    expect(process.exitCode).toBe(1);
  });

  it('says nothing about scripts that are all there', async () => {
    fs.mkdirSync(path.join(projectRoot, '.claude', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, HOOK), '// hook\n');
    await doctor();
    expect(logs.join('\n')).not.toContain('Installed hook and runtime files');
  });
});
