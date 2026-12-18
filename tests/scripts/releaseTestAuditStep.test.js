// TRC: release verify runs the test-design audit scoped to the release cycle, and
// `--since` makes a clean tree still enforce the cycle's new test files.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';
import { parseArgs, gitTestFileStatus, resolveSinceRef } from '../../template_project/.claude/ukit/index/test-batches.mjs';
const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-trc-'));
  git(tmp, 'init', '-q');
  fs.writeFileSync(path.join(tmp, 'old.test.js'), 'x');
  git(tmp, 'add', '-A'); git(tmp, '-c', 'user.email=a@b', '-c', 'user.name=n', 'commit', '-qm', 'a');
  git(tmp, 'tag', 'v1');
  fs.writeFileSync(path.join(tmp, 'new.test.js'), 'y');
  git(tmp, 'add', '-A'); git(tmp, '-c', 'user.email=a@b', '-c', 'user.name=n', 'commit', '-qm', 'b');
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

describe('release test-design audit step', () => {
  it('is a release phase scoped to files changed since the last tag, before the heavy suites', () => {
    const i = releaseSteps.findIndex((s) => s.label.startsWith('Test design audit'));
    expect(i).toBeGreaterThanOrEqual(0);
    expect(releaseSteps[i]).toMatchObject({ command: 'yarn', args: ['test:audit-cycle'] });
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT_DIR, 'package.json'), 'utf8'));
    expect(pkg.scripts['test:audit-cycle']).toMatch(/test-batches\.mjs audit --changed --since last-tag$/);
    expect(i).toBeLessThan(releaseSteps.findIndex((s) => s.label.startsWith('Core test suite')));
  });
  it('parses --since', () => {
    expect(parseArgs(['audit', '--changed', '--since', 'last-tag']).since).toBe('last-tag');
  });
  it('clean tree: HEAD scope sees nothing, last-tag scope sees the cycle\'s new test', () => {
    expect(gitTestFileStatus(tmp).newFiles.has('new.test.js')).toBe(false);
    expect(resolveSinceRef(tmp, 'last-tag')).toBe('v1');
    const s = gitTestFileStatus(tmp, { since: 'last-tag' });
    expect(s.newFiles.has('new.test.js')).toBe(true);
    expect(s.newFiles.has('old.test.js')).toBe(false);
  });
  it('unresolvable base is reported, never silently treated as clean', () => {
    expect(gitTestFileStatus(tmp, { since: 'no-such-ref' }).newFiles.size).toBe(0);
    const untagged = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-trc-nt-'));
    try { git(untagged, 'init', '-q'); expect(gitTestFileStatus(untagged, { since: 'last-tag' }).baseError).toMatch(/cannot resolve/); }
    finally { fs.rmSync(untagged, { recursive: true, force: true }); }
  });
});
