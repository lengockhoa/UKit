// `ukit diff` previews an install: the obsolete files that install would delete belong in the preview.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runDiff } from '../../src/cli/commands/diff.js';

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

let projectRoot;
let homeDir;
let logs;

beforeEach(() => {
  projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24diff-proj-'));
  homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24diff-home-'));
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => logs.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(projectRoot, { recursive: true, force: true });
  fs.rmSync(homeDir, { recursive: true, force: true });
});

// An earlier release's ledger: one file this package no longer ships.
function seedObsolete(rel, { edited = false } = {}) {
  const abs = path.join(projectRoot, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, edited ? 'owner text\n' : 'ukit text\n');
  const meta = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
  fs.mkdirSync(path.dirname(meta), { recursive: true });
  const h = createHash('sha256').update('ukit text\n').digest('hex');
  fs.writeFileSync(meta, JSON.stringify({ tool: 'ukit', version: '0.0.1', files: [{ p: rel, t: 'config', h }] }));
  return abs;
}

const diff = (argv = []) => runDiff({ packageRoot, projectRoot, packageVersion: '0.0.2', argv, homeDir });

describe('ukit diff: obsolete files', () => {
  it('names a file install would delete, and leaves it in place', async () => {
    const abs = seedObsolete('.claude/skills/bh24-retired/SKILL.md');
    await diff();
    expect(logs).toContain('- [remove] obsolete -> .claude/skills/bh24-retired/SKILL.md');
    expect(logs.join('\n')).toContain('remove=1');
    expect(fs.existsSync(abs)).toBe(true);
  });

  it('does not announce a file the owner edited', async () => {
    seedObsolete('.claude/skills/bh24-retired/SKILL.md', { edited: true });
    await diff();
    expect(logs.join('\n')).not.toMatch(/\[remove\]|remove=/);
  });

  it('does not announce files of a deselected adapter, which install asks about', async () => {
    seedObsolete('.omp/agents/bug-debugger.md');
    await diff(['--tools=claude']);
    expect(logs.join('\n')).not.toMatch(/\[remove\]|remove=/);
  });
});

describe('ukit diff: user layer counts', () => {
  it('counts the listed ~/.ukit rows, so a user-layer create is not hidden behind create=0', async () => {
    await diff();
    const userCreates = logs.filter((l) => /^- \[create\] user-/.test(l)).length;
    expect(userCreates).toBeGreaterThan(0);
    const line = logs.find((l) => l.startsWith('[UKit] User layer'));
    expect(line).toContain(path.join(homeDir, '.ukit'));
    expect(line).toContain(`create=${userCreates},`);
  });
});
