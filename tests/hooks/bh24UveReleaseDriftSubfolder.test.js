// A package below the git repository root: release drift must be judged on its own files, named from its folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { _releaseDriftForTest } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let top;
afterEach(() => fs.rmSync(top, { recursive: true, force: true }));

describe('release drift in a subfolder package', () => {
  it('ignores a docs-only commit and sees an uncommitted shipped edit', () => {
    top = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-drift-'));
    const cwd = path.join(top, 'pkg');
    const git = (...a) => execFileSync('git', ['-C', top, ...a], { encoding: 'utf8' }).trim();
    const put = (file, text) => {
      fs.mkdirSync(path.dirname(path.join(top, file)), { recursive: true });
      fs.writeFileSync(path.join(top, file), text);
    };
    const commit = () => { git('add', '-A'); git('commit', '-qm', 'c'); return git('rev-parse', 'HEAD'); };
    const pkg = { name: 'p', version: '1.0.0', files: ['src'] };
    git('init', '-q');
    git('config', 'user.email', 't@example.invalid');
    git('config', 'user.name', 'T');
    put('pkg/package.json', JSON.stringify(pkg));
    put('pkg/src/a.js', '1\n');
    const released = commit();
    put('pkg/docs/n.md', 'x\n');
    const head = commit();
    expect(_releaseDriftForTest.publishedReleaseDrifted(pkg, released, head, cwd)).toBe(false);
    put('pkg/src/a.js', '2\n');
    expect(_releaseDriftForTest.workingTreeShippedChange(pkg, head, cwd)).toBe(true);
  });
});
