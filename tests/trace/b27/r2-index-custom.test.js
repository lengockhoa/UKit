// @test-size small
// b27 fix lane R2: V5-18:089 - one hinted incremental refresh covering edit, rename, delete and dependency change leaves the user's own
// settings and files untouched, keeps the custom tsconfig alias effective, never ingests a dependency directory, and equals a clean rebuild. Cases: 1
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BASE_FILES, cleanTmp, field, filesById, idx, indexFingerprint, makeRepo, refresh, write } from './_indexFixture.js';

afterEach(cleanTmp);

const USER_FILES = {
  'tsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@lib/*":["src/*"]}}}\n',
  '.ukit/storage/config.json': '{\n  "custom": { "keep": true }\n}\n',
  'custom.md': 'my notes mention parseWidget\n',
};

describe('b27 R2: incremental index keeps custom settings and ownership', () => {
  it('[V5-18:089 R2] after an edit, rename, delete and dependency change the user settings stay byte-identical, the alias edge follows, a dependency directory stays out, and the result equals a clean rebuild', () => {
    const root = makeRepo({
      ...BASE_FILES, ...USER_FILES,
      'src/gamma.js': "import { parseWidget } from '@lib/alpha';\nexport function mergeSprocket() { return parseWidget(); }\n",
    });
    expect(refresh(root).status).toBe(0);
    const before = Object.fromEntries(Object.keys(USER_FILES).map((f) => [f, [fs.readFileSync(path.join(root, f), 'utf8'), fs.statSync(path.join(root, f)).mtimeMs]]));
    const topBefore = fs.readdirSync(root).sort();

    write(root, 'src/beta.js', 'export function renderGizmo() {\n  return 20;\n}\n'); // edit
    fs.renameSync(path.join(root, 'src/alpha.js'), path.join(root, 'src/alphaMoved.js')); // rename
    write(root, 'src/gamma.js', "import { parseWidget } from '@lib/alphaMoved';\nexport function mergeSprocket() { return parseWidget(); }\n"); // dependency follows
    fs.rmSync(path.join(root, 'src/delta.js')); // delete
    write(root, 'node_modules/pkg/index.js', 'export function pkgFn() {}\n'); // not the project's own source
    const r = refresh(root, ['--changed', 'src/beta.js,src/alpha.js,src/alphaMoved.js,src/gamma.js,src/delta.js,node_modules/pkg/index.js']);
    expect(r.status).toBe(0);
    expect(field(r.out, 'mode')).toBe('incremental');
    expect(field(r.out, 'removed')).toBe('2');

    for (const [f, [text, mtime]] of Object.entries(before)) { // custom settings and user-owned files: bytes and mtime untouched
      expect(fs.readFileSync(path.join(root, f), 'utf8')).toBe(text);
      expect(fs.statSync(path.join(root, f)).mtimeMs).toBe(mtime);
    }
    expect(fs.readdirSync(root).sort()).toEqual([...topBefore, 'node_modules'].sort()); // the refresh itself created nothing outside .cache
    expect(idx(root, 'imports').items).toEqual([{ from: 'src/gamma.js', to: '@lib/alphaMoved', kind: 'import' }]); // custom alias edge re-pointed
    const indexed = Object.keys(filesById(root));
    expect(indexed).toEqual(expect.arrayContaining(['src/alphaMoved.js', 'src/beta.js', 'src/gamma.js']));
    expect(indexed).not.toContain('src/alpha.js');
    expect(indexed).not.toContain('src/delta.js');
    expect(Object.keys(filesById(root)).some((f) => f.startsWith('node_modules/'))).toBe(false); // ownership: dependency dir never ingested
    const incremental = indexFingerprint(root);
    expect(refresh(root, ['--force']).status).toBe(0);
    expect(indexFingerprint(root)).toEqual(incremental); // identical to a clean rebuild: nothing stale, nothing dropped
  });
});
