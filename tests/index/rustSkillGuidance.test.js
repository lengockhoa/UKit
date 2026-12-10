// V5-06: the managed Rust skill carries focused-first, review/compat and release-deferral guidance.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const text = fs.readFileSync(path.join(root, 'template_project/.claude/skills/rust/SKILL.md'), 'utf8');
const at = (re) => text.search(re);

describe('rust skill guidance', () => {
  it('prefers the narrow crate-scoped command before the broad integrated run', () => {
    expect(at(/Prefer the narrow command first; run the broad `cargo test` only for risky\/shared/)).toBeGreaterThan(0);
    expect(at(/scope to the edited crate with `-p <crate>`/)).toBeGreaterThan(0);
  });
  it('includes a review and compatibility section covering API, semver, MSRV and features', () => {
    const sec = text.split('## Review and compatibility')[1] || '';
    for (const k of ['semver', 'MSRV', 'feature flags', 'non_exhaustive', '--locked']) expect(sec).toContain(k);
  });
  it('defers cargo publish to the release authority path and never synthesizes a receipt', () => {
    const sec = text.split('## Review and compatibility')[1] || '';
    expect(sec).toMatch(/cargo publish[^\n]*never run from this skill[^\n]*release authority path/);
    expect(sec).toContain('never a release receipt');
  });
  it('is the only copy in the installed mirror and matches the template', () => {
    const mirror = path.join(root, '.claude/skills/rust/SKILL.md');
    if (fs.existsSync(mirror)) expect(fs.readFileSync(mirror, 'utf8')).toBe(text);
  });
});
