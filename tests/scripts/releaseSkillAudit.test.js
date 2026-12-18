import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { auditTemplateSkills } from '../../scripts/release/audit-template-skills.mjs';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

function skills(spec) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-skillaudit-'));
  dirs.push(dir);
  for (const [name, files] of Object.entries(spec)) {
    for (const [f, content] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, name, f)), { recursive: true });
      fs.writeFileSync(path.join(dir, name, f), content);
    }
  }
  return dir;
}
const skill = (name, desc = 'Use when testing.', body = 'body') => ({ 'SKILL.md': `---\nname: ${name}\ndescription: ${desc}\n---\n${body}\n` });

describe('release skill audit', () => {
  it('passes a clean set and ignores _shared', () => {
    const dir = skills({ a: skill('a'), _shared: { 'x.md': 'x' } });
    expect(auditTemplateSkills(dir)).toEqual({ count: 1, errors: [] });
  });
  it('flags missing frontmatter, name mismatch, and empty trigger description', () => {
    const dir = skills({ a: { 'SKILL.md': 'no frontmatter' }, b: skill('zzz'), c: skill('c', '') });
    const { errors } = auditTemplateSkills(dir);
    expect(errors.join('\n')).toMatch(/a\/SKILL.md: missing or malformed frontmatter/);
    expect(errors.join('\n')).toMatch(/does not match directory "b"/);
    expect(errors.join('\n')).toMatch(/c\/SKILL.md: frontmatter description \(trigger\) is empty/);
  });
  it('flags a missing SKILL.md and a broken referenced file, accepts an existing one', () => {
    const dir = skills({
      empty: { 'README.md': 'x' },
      ok: { ...skill('ok', 'd', 'see [r](r.md) and `references/g.md`'), 'r.md': 'r', 'references/g.md': 'g' },
      bad: skill('bad', 'd', 'see [r](gone.md)'),
    });
    const { errors } = auditTemplateSkills(dir);
    expect(errors).toHaveLength(2);
    expect(errors.join('\n')).toMatch(/empty\/SKILL.md: missing SKILL.md/);
    expect(errors.join('\n')).toMatch(/bad\/SKILL.md: referenced file not found: gone.md/);
  });
  it('flags duplicate names (name differing from its directory is also reported)', () => {
    const dir = skills({ a: skill('a'), b: skill('a') });
    expect(auditTemplateSkills(dir).errors.join('\n')).toMatch(/duplicate name "a"/);
  });
  it('the CLI exits 1 on a broken tree and 0 on the shipped template skills', () => {
    const script = path.join(ROOT, 'scripts/release/audit-template-skills.mjs');
    expect(spawnSync('node', [script, skills({ a: skill('a', '') })], { encoding: 'utf8' }).status).toBe(1);
    const real = spawnSync('node', [script], { encoding: 'utf8' });
    expect(real.status, real.stderr).toBe(0);
  });
  it('is a release phase run before the heavy suites', () => {
    const i = releaseSteps.findIndex((s) => s.label.startsWith('Skill audit'));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(releaseSteps[i]).toMatchObject({ command: 'yarn', args: ['skill:audit:template'] });
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts['skill:audit:template']).toBe('node ./scripts/release/audit-template-skills.mjs');
    expect(i).toBeLessThan(releaseSteps.findIndex((s) => s.label.startsWith('Core test suite')));
  });
});
