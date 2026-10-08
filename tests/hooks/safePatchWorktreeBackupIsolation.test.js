import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Micro-fix #11 — regression lock for #9: one relative path (src/config.js) present in the
// primary checkout and two linked worktrees (one nested under the primary, one sibling)
// must keep three independent Safe Patch backup identities: no manifest/backup overwrite,
// and post-edit-verify must diff each file against ITS OWN baseline.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INDEX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
const REL = path.join('src', 'config.js');
const body = (tag, n = 900) => Array.from({ length: n }, (_, i) => `${tag} ${i}`).join('\n') + '\n';

let sandbox;
let primary;
let nested;
let sibling;
let outside;
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout;
};
const hook = (script, file) => {
  const r = spawnSync(process.execPath, [path.join(INDEX, script), '--json'], {
    cwd: primary,
    env: { ...process.env, CLAUDE_PROJECT_DIR: primary, UKIT_SAFE_PATCH_ADVISORY: '' },
    input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: file } }),
    encoding: 'utf8',
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const manifestRows = () => {
  const dir = path.join(primary, '.ukit', 'storage', 'backups');
  return fs.readdirSync(dir).flatMap((day) => {
    const m = path.join(dir, day, 'manifest.jsonl');
    return fs.existsSync(m) ? fs.readFileSync(m, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  });
};

beforeAll(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-m11-')));
  primary = path.join(sandbox, 'primary');
  sibling = path.join(sandbox, 'sibling');
  nested = path.join(primary, '.worktrees', 'nested');
  outside = path.join(sandbox, 'outside');
  fs.mkdirSync(path.join(primary, 'src'), { recursive: true });
  git(primary, 'init', '-q', '-b', 'main');
  git(primary, 'config', 'user.email', 't@t');
  git(primary, 'config', 'user.name', 't');
  fs.writeFileSync(path.join(primary, '.gitignore'), '.worktrees/\n.ukit/\n');
  fs.writeFileSync(path.join(primary, REL), body('base'));
  git(primary, 'add', '.');
  git(primary, 'commit', '-q', '-m', 'init');
  git(primary, 'worktree', 'add', '-q', nested, '-b', 'nested');
  git(primary, 'worktree', 'add', '-q', sibling, '-b', 'sibling');
  fs.mkdirSync(path.join(outside, 'src'), { recursive: true });
  fs.writeFileSync(path.join(outside, REL), body('outside'));
  // Distinct pre-edit content per source so each baseline is identifiable.
  fs.writeFileSync(path.join(primary, REL), body('primary'));
  fs.writeFileSync(path.join(nested, REL), body('nested'));
  fs.writeFileSync(path.join(sibling, REL), body('sibling'));
});

afterAll(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('Safe Patch backup isolation across primary + linked worktrees', () => {
  it('keeps three independent backups, manifest identities and baselines', () => {
    const sources = { primary, nested, sibling };
    const before = {};
    for (const [name, dir] of Object.entries(sources)) {
      before[name] = fs.readFileSync(path.join(dir, REL), 'utf8');
      const pre = hook('pre-edit-backup.mjs', path.join(dir, REL));
      expect(pre.code, pre.err).toBe(0);
    }

    const pres = manifestRows().filter((r) => r.event === 'pre-edit');
    expect(pres).toHaveLength(3);
    expect(new Set(pres.map((r) => r.file)).size).toBe(3);
    expect(new Set(pres.map((r) => r.rollbackPath)).size).toBe(3);
    expect(pres.map((r) => r.file)).toContain(REL.replace(/\\/g, '/'));
    // each backup blob still holds its own source's original content
    for (const [name, dir] of Object.entries(sources)) {
      const key = path.relative(primary, path.join(dir, REL)).replace(/\\/g, '/');
      const row = pres.find((r) => r.file === key);
      expect(row, name).toBeTruthy();
      expect(fs.readFileSync(path.join(primary, row.rollbackPath), 'utf8')).toBe(before[name]);
    }

    // edit all three differently, then verify each against its own baseline
    fs.writeFileSync(path.join(primary, REL), before.primary.replace('primary 0\n', 'primary 0 edited\n'));
    fs.writeFileSync(path.join(nested, REL), body('nested-rewritten'));
    fs.writeFileSync(path.join(sibling, REL), before.sibling);
    const results = {};
    for (const [name, dir] of Object.entries(sources)) {
      const post = hook('post-edit-verify.mjs', path.join(dir, REL));
      results[name] = { code: post.code, json: JSON.parse(post.out) };
    }
    expect(results.primary.json.status).toBe('ok');
    expect(results.primary.json.delta.changedLines).toBeLessThan(5);
    expect(results.nested.json.status).toBe('blocked'); // 900 changed lines vs ITS baseline
    expect(results.sibling.json.status).toBe('ok');
    expect(results.sibling.json.delta.changedLines).toBe(0);
    expect(new Set(Object.values(results).map((r) => r.json.rollbackPath)).size).toBe(3);
  });

  it('identical content in all three sources still yields distinct manifest identities', () => {
    for (const dir of [primary, nested, sibling]) fs.writeFileSync(path.join(dir, REL), body('same'));
    const countBefore = manifestRows().filter((r) => r.event === 'pre-edit').length;
    for (const dir of [primary, nested, sibling]) {
      expect(hook('pre-edit-backup.mjs', path.join(dir, REL)).code).toBe(0);
    }
    const added = manifestRows().filter((r) => r.event === 'pre-edit').slice(countBefore);
    expect(added).toHaveLength(3);
    expect(new Set(added.map((r) => r.file)).size).toBe(3);
    // editing the worktree copy must not consume the primary's baseline
    fs.writeFileSync(path.join(sibling, REL), body('same-edit'));
    expect(JSON.parse(hook('post-edit-verify.mjs', path.join(sibling, REL)).out).status).toBe('blocked');
    fs.writeFileSync(path.join(primary, REL), body('same'));
    const p = JSON.parse(hook('post-edit-verify.mjs', path.join(primary, REL)).out);
    expect(p.status).toBe('ok');
    expect(p.delta.changedLines).toBe(0);
  });

  it('still rejects another repo and a symlink escape from a linked worktree', () => {
    fs.symlinkSync(outside, path.join(sibling, 'escape'));
    for (const target of [path.join(outside, REL), path.join(sibling, 'escape', REL)]) {
      const r = hook('pre-edit-backup.mjs', target);
      expect(r.err).toMatch(/escapes project root/);
      expect(r.code).not.toBe(0);
    }
  });
});
