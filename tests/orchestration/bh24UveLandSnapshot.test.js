// Landing keeps going on source states git refuses to stage, says what it left behind, and ignores the user's colour settings.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { git, makeFixture, commitInSource, land, approve, cleanup, checkpoint } from './w103LandCleanupHarness.js';

const made = [];
const fx = () => {
  const f = makeFixture();
  made.push(f);
  commitInSource(f, { '.gitignore': 'gen\nsparse.log\n' });
  return f;
};
afterEach(() => { for (const f of made.splice(0)) f.cleanup(); });

const put = (f, rel, text = '1\n') => {
  const full = path.join(f.src, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
};
const change = (f) => put(f, 'seed.txt', 'changed\n');

describe('land-worktree snapshot of the source', () => {
  it('lands when a staged ignored path is now a repository without a commit, and names it', () => {
    const f = fx();
    change(f);
    put(f, 'gen');
    git(f.src, 'add', '-f', 'gen');
    fs.rmSync(path.join(f.src, 'gen'));
    fs.mkdirSync(path.join(f.src, 'gen'));
    git(path.join(f.src, 'gen'), 'init', '-q');
    const r = land(f, ['.gitignore', 'seed.txt', 'gen']);
    expect(r.out).toMatchObject({ status: 'landed', changedPaths: ['.gitignore', 'seed.txt'] });
    expect(r.res.stderr).toContain('not-landed: "gen"');
    expect(JSON.parse(fs.readFileSync(r.receiptPath, 'utf8')).leftOut).toEqual(['gen']);
  });

  it('lands a staged path outside a sparse-checkout cone', () => {
    const f = fx();
    change(f);
    git(f.src, 'sparse-checkout', 'set', '--cone', 'kept');
    put(f, 'out/sparse.log');
    git(f.src, 'add', '--sparse', '-f', 'out/sparse.log');
    const r = land(f, ['.gitignore', 'seed.txt', 'out/sparse.log']);
    expect(r.out).toMatchObject({ status: 'landed', changedPaths: ['.gitignore', 'out/sparse.log', 'seed.txt'] });
  });

  it('lands an ignored file added with intent-to-add', () => {
    const f = fx();
    change(f);
    put(f, 'gen/a');
    git(f.src, 'add', '-N', '-f', 'gen/a');
    const r = land(f, ['.gitignore', 'seed.txt', 'gen/a']);
    expect(r.out).toMatchObject({ status: 'landed', changedPaths: ['.gitignore', 'gen/a', 'seed.txt'] });
  });

  it('a receipt that names left-out paths is still accepted by cleanup', () => {
    const f = fx();
    change(f);
    put(f, 'gen/a');
    git(f.src, 'add', '-f', 'gen/a');
    fs.rmSync(path.join(f.src, 'gen/a'));
    const r = land(f, ['.gitignore', 'seed.txt', 'gen/a']);
    expect(JSON.parse(fs.readFileSync(r.receiptPath, 'utf8')).leftOut).toEqual(['gen/a']);
    checkpoint(f);
    const c = cleanup(['--receipt', r.receiptPath, '--approval', approve(f, r.receiptPath)]);
    expect(c.res.stderr).not.toContain('unknown receipt key');
  });

  for (const key of ['color.ui', 'color.diff']) {
    it(`lands when the user set ${key}=always`, () => {
      const f = fx();
      change(f);
      git(f.src, 'config', key, 'always');
      const r = land(f, ['.gitignore', 'seed.txt']);
      expect(r.out).toMatchObject({ status: 'landed' });
      expect(fs.readFileSync(path.join(f.dst, 'seed.txt'), 'utf8')).toBe('changed\n');
    });
  }
});
