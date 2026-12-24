import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import YAML from 'yaml';

const ROOT = path.resolve(import.meta.dirname, '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const LF_RULE = /^\*\.sh\s+text\s+eol=lf\s*$/m;

describe('shell LF attributes', () => {
  it('root and shipped .gitattributes pin *.sh to LF', () => {
    expect(read('.gitattributes')).toMatch(LF_RULE);
    expect(read('template_project/.claude/.gitattributes')).toMatch(LF_RULE);
  });

  it('manifest ships .claude/.gitattributes without overwriting user files', () => {
    const manifest = YAML.parse(read('manifests/platform.full.yaml'));
    const items = (manifest.items || []).filter((i) => i.id === 'claude-gitattributes');
    expect(items).toHaveLength(1);
    const [item] = items;
    expect(item.sourceTemplate).toBe('.claude/.gitattributes');
    expect(item.targetPath).toBe('.claude/.gitattributes');
    expect(item.mergeStrategy).toBe('skip');
    expect(item.packs).toContain('core');
    expect(fs.existsSync(path.join(ROOT, 'template_project/.claude/.gitattributes'))).toBe(true);
  });

  it('every tracked .sh is stored and checked out LF', () => {
    const r = spawnSync('git', ['ls-files', '--eol', '--', '*.sh'], { cwd: ROOT, encoding: 'utf8' });
    const lines = r.stdout.split('\n').filter(Boolean);
    expect(lines.length).toBeGreaterThanOrEqual(1);
    for (const line of lines) {
      expect(line.startsWith('i/lf')).toBe(true);
      expect(line).toContain('w/lf');
    }
  });

  it('git resolves eol=lf for hook and nested runtime scripts', () => {
    const r = spawnSync(
      'git',
      ['check-attr', 'eol', '--',
        'template_project/.claude/hooks/protect-files.sh',
        'template_project/.claude/ukit/runtime/hook-input.sh'],
      { cwd: ROOT, encoding: 'utf8' },
    );
    const lines = r.stdout.split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.endsWith('eol: lf')).toBe(true);
  });

  it('changelog and docs describe the fix', () => {
    const changelog = read('docs/archive/CHANGELOG-3.4.0-3.4.50.md');
    const firstHeading = changelog.match(/^## (Unreleased \(3\.4\.22\)|3\.4\.22 - \d{4}-\d{2}-\d{2})$/m)?.[0];
    expect(firstHeading).toBeTruthy();
    const rest = changelog.slice(changelog.indexOf(firstHeading) + firstHeading.length);
    const section = rest.slice(0, rest.search(/^## /m) === -1 ? undefined : rest.search(/^## /m));
    for (const needle of ['spawn-unavailable', 'UKIT_BASH_BIN', 'Git for Windows']) {
      expect(section).toContain(needle);
    }
    // The newest entry is the current release (3.4.22 itself is long past).
    expect(read('CHANGELOG.md').match(/^## \d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)? - .*$/m)[0].startsWith(`## ${JSON.parse(read('package.json')).version} - `)).toBe(true);

    const internals = read('docs/UKIT_INTERNALS.md');
    expect(internals).toBe(read('template_project/docs/UKIT_INTERNALS.md'));
    expect(internals).toContain('`spawn-unavailable`');

    const install = read('docs/INSTALL.md');
    expect(install).toContain('### Windows: every Edit/Write/Bash is denied by a UKit hook');
    expect(install).toContain('UKIT_BASH_BIN');
  });
});
