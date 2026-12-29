import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCodeIndex, clearIndexArtifactCache, extractScriptContent, extractSymbols,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const roots = [];
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const write = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const indexed = (root) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.map((x) => x.filePath);

async function hintedRefresh(useGit, hints) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-hint-')));
  roots.push(root);
  if (useGit) {
    execFileSync('git', ['-C', root, 'init', '-q']);
    write(root, '.gitignore', 'generated/\n.cache/\n*.secret.js\n');
  }
  write(root, 'src/a.js', 'export function a(){}\n');
  clearIndexArtifactCache();
  await buildCodeIndex({ rootDir: root });
  for (const hint of hints) write(root, hint, 'export function zz(){}\n');
  const summary = await buildCodeIndex({ rootDir: root, changedFiles: hints });
  return { root, summary };
}

describe('hinted refresh takes only what discovery would', () => {
  it('leaves out git-ignored new files', async () => {
    const { root, summary } = await hintedRefresh(true, ['generated/client.js', 'src/keys.secret.js', 'generated/x.css', 'src/new.js']);
    expect(summary.mode).toBe('incremental');
    expect(indexed(root)).toEqual(['src/a.js', 'src/new.js']);
  });

  it('takes new files of a project an outer repository ignores', async () => {
    const outer = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-outer-')));
    roots.push(outer);
    execFileSync('git', ['-C', outer, 'init', '-q']);
    write(outer, '.gitignore', 'play/\n');
    const root = path.join(outer, 'play');
    write(root, 'src/a.js', 'export function a(){}\n');
    clearIndexArtifactCache();
    await buildCodeIndex({ rootDir: root });
    write(root, 'src/new.js', 'export function zz(){}\n');
    await buildCodeIndex({ rootDir: root, changedFiles: ['src/new.js'] });
    expect(indexed(root)).toEqual(['src/a.js', 'src/new.js']);
  });

  it('leaves out a new file under a dot-directory without git', async () => {
    const { root } = await hintedRefresh(false, ['.scratch/tmp.js', 'src/new.js']);
    expect(indexed(root)).toEqual(['src/a.js', 'src/new.js']);
  });
});

describe('Vue options-API methods', () => {
  it('indexes async, typed and generator methods', () => {
    const sfc = '<script lang="ts">\nexport default {\n  methods: {\n    plain() { return 1 },\n    async fetchAll(q) { return q },\n    typed(id: string): void { },\n    async save(id: string): Promise<void> {\n      if (id) { this.plain() }\n    },\n    *walk() {},\n  },\n}\n</script>\n';
    const names = extractSymbols('src/A.vue', extractScriptContent('src/A.vue', sfc)).filter((s) => s.type === 'method').map((s) => `${s.name}@${s.line}`);
    expect(names).toEqual(['plain@4', 'fetchAll@5', 'typed@6', 'save@7', 'walk@10']);
  });

  it('skips JSDoc lines and ternary calls, and takes generic methods', () => {
    const sfc = '<script lang="ts">\nexport default {\n  methods: {\n    /**\n     * load(id): resolves {ok}\n     */\n    a(c) {\n      return c ?\n        pick(c) : {};\n    },\n    d<T>(x: T): T { return x },\n  },\n}\n</script>\n';
    const names = extractSymbols('src/B.vue', extractScriptContent('src/B.vue', sfc)).filter((s) => s.type === 'method').map((s) => `${s.name}@${s.line}`);
    expect(names).toEqual(['a@7', 'd@11']);
  });
});
