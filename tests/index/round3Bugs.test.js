import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

import { topicSlug, topicRel, writeTopicPage, findTopicFor } from '../../src/core/memory/topicPages.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const IDX = path.resolve(here, '../../template_project/.claude/ukit/index');
let tmp;

function run(script, args, cwd = tmp) {
  return spawnSync(process.execPath, [path.join(IDX, script), ...args], { cwd, encoding: 'utf8', timeout: 60000 });
}

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-')));
  fs.mkdirSync(path.join(tmp, 'src'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'src', 'a.js'), 'export function a() { return 1; }\n');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe('round 3: flag value must not swallow the next --flag', () => {
  it('refresh-index: `--changed --root X` does not treat --root as a changed file', () => {
    const r = run('refresh-index.mjs', ['--changed', '--root', tmp], os.tmpdir());
    expect(r.stdout).not.toContain('changed-files-hint: --root');
  });

  it('build-index: `--root --x` falls back to cwd instead of resolving "--x"', () => {
    const r = run('build-index.mjs', ['--root', '--x']);
    expect(r.stdout).toContain(`root: ${tmp}\n`);
    expect(fs.existsSync(path.join(tmp, '--x'))).toBe(false);
  });

  it('triage: `--root --x sig` does not use "--x" as the root', () => {
    run('triage.mjs', ['--root', '--x', 'boom']);
    expect(fs.existsSync(path.join(tmp, '--x'))).toBe(false);
  });

  it('impact-context: `--changed --root X` reports usage (no changed files)', () => {
    const r = run('impact-context.mjs', ['--changed', '--root', tmp], os.tmpdir());
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('Usage');
  });
});

describe('round 3: topic slug collisions', () => {
  it('src/a-b and src/a/b map to different topic pages', () => {
    expect(topicSlug('src/a-b')).not.toBe(topicSlug('src/a/b'));
  });
  it('existing slug for plain dirs is unchanged', () => {
    expect(topicSlug('src/billing')).toBe('src-billing');
    expect(topicSlug('src')).toBe('src');
  });
});

describe('round 3: topic pages built under the old slug are migrated, not orphaned', () => {
  it('a legacy src-a-b.md page for src/a-b is found, rebuilt under the new name, and keeps agent notes', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-topic-'));
    try {
      fs.mkdirSync(path.join(root, 'src/a-b'), { recursive: true });
      fs.writeFileSync(path.join(root, 'src/a-b/x.js'), 'export const x = 1;\n');
      fs.mkdirSync(path.join(root, 'docs/memory/topics'), { recursive: true });
      const legacy = path.join(root, 'docs/memory/topics/src-a-b.md');
      fs.writeFileSync(legacy, '# Topic: src/a-b\n<!-- ukit-topic dir=src/a-b fingerprint=none files=1 -->\n\n<!-- ukit-topic:agent-start -->\nKeep me.\n<!-- ukit-topic:agent-end -->\n');
      expect((await findTopicFor(root, 'src/a-b/x.js', { checkStale: false }))?.dir).toBe('src/a-b');
      await writeTopicPage(root, 'src/a-b');
      expect(fs.existsSync(legacy)).toBe(false);
      expect(fs.readFileSync(path.join(root, topicRel('src/a-b')), 'utf8')).toContain('Keep me.');
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});
