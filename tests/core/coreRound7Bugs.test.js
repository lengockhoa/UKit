// Round 7 regressions: memory / learning lifecycle bugs. All fixtures live in tmp dirs.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readGitCommits } from '../../src/learning/reeditMiner.js';
import { runHygiene } from '../../src/core/memory/hygiene.js';
import { buildEpisode } from '../../src/core/memory/episodes.js';
import { resolveRecordFreshness } from '../../src/core/memory/memoryFreshness.js';
import { hasSourceEvidence } from '../../src/core/memory/writeGate.js';
import { guardWritePayload, redactWritePayload } from '../../src/core/memory/writeGuard.js';

const SECRET = 'sk-abcdefghijklmnopqrstuvwxyz0123456789ABCD';
let tmp;
let outside;

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r7-')));
  outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r7-out-')));
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.rmSync(outside, { recursive: true, force: true });
});

describe('reeditMiner readGitCommits', () => {
  it('returns non-ASCII file names unquoted so they match the working tree', async () => {
    const git = (...args) => execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=n', ...args], { cwd: tmp, stdio: 'pipe' });
    git('init', '-q');
    fs.writeFileSync(path.join(tmp, 'é.js'), 'a');
    git('add', '.');
    git('commit', '-qm', 'fix: accent');
    const commits = await readGitCommits(tmp);
    expect(commits).toHaveLength(1);
    expect(commits[0].files).toEqual(['é.js']);
  });
});

describe('hygiene redaction', () => {
  it('does not redact "sk-" inside ordinary words like task-runner', () => {
    const { projectMemory } = runHygiene({
      conventions: ['use task-runner and risk-based review'],
      decisions: [{ id: 'task-1', what: 'x', when: 1 }],
    });
    expect(projectMemory.conventions).toEqual(['use task-runner and risk-based review']);
    expect(projectMemory.decisions[0].id).toBe('task-1');
  });

  it('still redacts a real sk- key', () => {
    const { projectMemory } = runHygiene({ conventions: [`key ${SECRET}`] });
    expect(projectMemory.conventions[0]).not.toContain(SECRET);
    expect(projectMemory.conventions[0]).toContain('[REDACTED]');
  });
});

describe('buildEpisode relative path containment', () => {
  it('keeps a project file whose name starts with two dots', () => {
    const ledger = { writeSucceeded: true, receipts: [{ kind: 'write', success: true, file: '..notes.txt' }] };
    const built = buildEpisode(ledger, { projectRoot: tmp });
    expect(built?.files).toEqual(['..notes.txt']);
  });

  it('still drops a file outside the project', () => {
    const ledger = { writeSucceeded: true, receipts: [{ kind: 'write', success: true, file: path.join(outside, 'x.txt') }] };
    expect(buildEpisode(ledger, { projectRoot: tmp })).toBeNull();
  });
});

describe('symlinked intermediate directory escape', () => {
  beforeEach(() => {
    fs.writeFileSync(path.join(outside, 's.txt'), 'secret');
    fs.symlinkSync(outside, path.join(tmp, 'link'));
    fs.writeFileSync(path.join(tmp, 'real.txt'), 'ok');
  });

  it('memory freshness treats file evidence through a linked dir as unverifiable', async () => {
    const res = await resolveRecordFreshness(
      { evidence: [{ kind: 'file', locator: 'link/s.txt', fingerprint: null }] },
      { projectRoot: tmp },
    );
    expect(res).toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
  });

  it('memory freshness still accepts a regular in-project file', async () => {
    const res = await resolveRecordFreshness(
      { evidence: [{ kind: 'file', locator: 'real.txt', fingerprint: 'fs:0:0' }] },
      { projectRoot: tmp },
    );
    expect(res.detail).not.toBe('locator-unverifiable');
  });

  it('write gate does not accept an outside file reached via a linked dir as evidence', async () => {
    const res = await hasSourceEvidence(
      { type: 'derived_fact', evidence: [{ kind: 'file', locator: 'link/s.txt' }] },
      { projectRoot: tmp },
    );
    expect(res.ok).toBe(false);
  });

  it('write gate still accepts an in-project file', async () => {
    const res = await hasSourceEvidence(
      { type: 'derived_fact', evidence: [{ kind: 'file', locator: 'real.txt' }] },
      { projectRoot: tmp },
    );
    expect(res.ok).toBe(true);
  });
});

describe('writeGuard provenance', () => {
  it('rejects a payload whose provenance carries a secret', () => {
    const res = guardWritePayload({ text: 'ok', provenance: `import ${SECRET}` });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('secret-detected');
  });

  it('redacts a secret in provenance', () => {
    const { payload, redacted } = redactWritePayload({ text: 'ok', provenance: `import ${SECRET}` });
    expect(redacted).toBe(true);
    expect(payload.provenance).not.toContain(SECRET);
  });
});
