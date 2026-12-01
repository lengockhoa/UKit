import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { buildStatusReport } from '../../src/core/status.js';
import { runIntel } from '../../src/cli/commands/intel.js';
import { checkMilestoneProgress } from '../../src/core/taskProgressGuard.js';
import { profileSkills } from '../../src/core/skillProfile.js';
import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';

let tmpDir;
beforeEach(async () => { tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r5-')); });
afterEach(async () => { vi.restoreAllMocks(); await fs.rm(tmpDir, { recursive: true, force: true }); });

async function seedStatus(history) {
  const cache = path.join(tmpDir, '.ukit', 'storage', 'cache');
  await fs.mkdir(cache, { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'package.json'), '{"name":"demo"}');
  await fs.writeFile(path.join(cache, 'compact-history.json'), JSON.stringify(history));
}

describe('status compact history robustness', () => {
  it('null entry in compact-history does not crash status', async () => {
    await seedStatus({ entries: [null, { timestamp: 1000, source: 'a', tokensBefore: 100, savedTokens: 50 }] });
    const r = await buildStatusReport(tmpDir);
    expect(r.tokenSavings).toBe('50% avg');
  });

  it('invalid timestamp does not crash status', async () => {
    await seedStatus([{ timestamp: 'garbage', source: 'a', tokensBefore: 100, savedTokens: 50 }]);
    const r = await buildStatusReport(tmpDir);
    expect(r.lastCompact).toBe('unknown');
  });

  it('string/non-numeric token fields do not corrupt the savings percentage', async () => {
    await seedStatus([
      { timestamp: 1000, source: 'a', tokensBefore: '100', savedTokens: 'x' },
      { timestamp: 2000, source: 'a', tokensBefore: 100, savedTokens: 50 },
    ]);
    const r = await buildStatusReport(tmpDir);
    expect(r.tokenSavings).toBe('50% avg');
  });
});

describe('intel command', () => {
  it('enable/disable never overwrites a corrupt config.json', async () => {
    const file = path.join(tmpDir, '.ukit', 'storage', 'config.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, '{ "router": { "defaultModel": "x" ,, }');
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const prev = process.exitCode;
    await runIntel({ projectRoot: tmpDir, argv: ['disable'], homeDir: tmpDir });
    const after = await fs.readFile(file, 'utf8');
    expect(process.exitCode).not.toBe(0);
    process.exitCode = prev;
    expect(after).toContain('defaultModel');
  });

  it('valued flag does not swallow a following flag', async () => {
    const writes = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((s) => { writes.push(String(s)); return true; });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    await runIntel({ projectRoot: tmpDir, argv: ['runs', '--task', '--json'], homeDir: tmpDir });
    // --json must still be honoured: output is JSON, not the "(no runs)" text
    expect(writes.join('')).toContain('[]');
  });
});

describe('taskProgressGuard interval', () => {
  const md = [
    '## Target Files', '- src/a.js', '', '## Executor Report', '', '## Progress',
    '- 2026-09-12T08:00+07:00 · milestone: red · last-green: none · files: src/a.js · drift: none',
  ].join('\n');
  const now = Date.parse('2026-09-12T10:30:00+07:00');
  it('NaN interval falls back to default 5 so stale entries still fire', () => {
    const r = checkMilestoneProgress({ markdown: md, now, milestoneIntervalMin: Number.NaN });
    expect(r.violations.some((v) => v.type === 'stale-milestone')).toBe(true);
  });
  it('zero/negative interval falls back to default instead of flagging fresh entries', () => {
    const fresh = md.replace('08:00', '10:29');
    const r = checkMilestoneProgress({ markdown: fresh, now, milestoneIntervalMin: 0 });
    expect(r.violations.some((v) => v.type === 'stale-milestone')).toBe(false);
  });
});

describe('skillProfile frontmatter', () => {
  async function skill(name, content) {
    await fs.mkdir(path.join(tmpDir, name), { recursive: true });
    await fs.writeFile(path.join(tmpDir, name, 'SKILL.md'), content);
  }
  it('CRLF frontmatter is stripped fully', async () => {
    await skill('crlf', '---\r\nname: crlf\r\ndescription: x\r\n---\r\n\r\none two three\r\n');
    const [r] = await profileSkills(tmpDir);
    expect(r.wordCount).toBe(3);
  });
  it('a body line starting with --- text does not end frontmatter early', async () => {
    await skill('dash', '---\nname: d\ndescription: x\n---extra: y\nmore: z\n---\n\none two\n');
    const [r] = await profileSkills(tmpDir);
    expect(r.wordCount).toBe(2);
  });
});

describe('unattendedDoctor details', () => {
  it('zero prompt policies check keeps the not-applicable detail when omp config is absent', async () => {
    const report = await inspectUnattendedMode({ projectRoot: tmpDir, ompPath: path.join(tmpDir, 'no-omp') });
    const c = report.checks.find((x) => x.label === 'zero `prompt` policies');
    expect(c.applicable).toBe(false);
    expect(c.detail).toBe('.omp/config.yml absent');
  });
});
