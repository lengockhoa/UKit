import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { redact } from '../../scripts/audit/field-telemetry.mjs';
import { countOccurrences, resolveProjectFile } from '../../template_project/.claude/ukit/runtime/safe-patch-core.mjs';
import { recordAuditEntry } from '../../src/skill/auditSkill.js';
import { activeFreeze } from '../../scripts/release/freeze.mjs';
import { renderMarkdown } from '../../scripts/audit/subagent-cost/render.mjs';

const tmps = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r6-')); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

describe('round 6 bugs', () => {
  it('redact masks keyword-first names (password=, TOKEN=, export SECRET=)', () => {
    expect(redact('password=hunter2')).not.toContain('hunter2');
    expect(redact('TOKEN=abc123xyz')).not.toContain('abc123xyz');
    expect(redact('export SECRET=foo')).not.toContain('foo');
    expect(redact('auth: tok123')).not.toContain('tok123');
  });

  it('countOccurrences counts overlapping matches', () => {
    expect(countOccurrences('aaa', 'aa').count).toBe(2);
  });

  it('resolveProjectFile accepts in-project names starting with two dots', () => {
    const root = mk();
    expect(() => resolveProjectFile(root, '..foo/bar.js')).not.toThrow();
    expect(() => resolveProjectFile(root, '../x.js')).toThrow();
  });

  it('impact-context accepts --changed=<file> equals form', () => {
    const root = mk();
    const r = spawnSync('node', [path.resolve('template_project/.claude/ukit/index/impact-context.mjs'), '--changed=src/a.js', '--root', root], { encoding: 'utf8' });
    expect(r.stderr).not.toContain('Usage:');
  });

  it('recordAuditEntry rejects a phase outside RED|GREEN|REFACTOR', async () => {
    const root = mk();
    await expect(recordAuditEntry({ rootDir: root, skillName: 'x', entry: { phase: 'BANANA' } })).rejects.toThrow(/RED\|GREEN\|REFACTOR/);
  });

  it('activeFreeze ignores a marker with an unparseable startedAt', () => {
    const root = mk();
    fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/release-freeze.json'), JSON.stringify({ pid: process.pid, startedAt: 'garbage' }));
    expect(activeFreeze(root)).toBeNull();
  });

  it('renderMarkdown does not throw on a token-flow call without ts', () => {
    const report = { metrics: { tokenFlow: [{ turnId: 't1', calls: [{ ts: undefined, depth: 0 }] }] } };
    expect(() => renderMarkdown(report)).not.toThrow();
  });
});
