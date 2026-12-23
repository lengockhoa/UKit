// UVE part 1, equal results end there: an edit whose parsed rows come out as they were leaves everything derived from them alone.
// The shipped index code on a real small project. What a refresh leaves behind is compared with a build from nothing.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as core from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';

const build = core.buildCodeIndex ?? core.buildIndex;
const DERIVED = ['symbols', 'imports', 'calls', 'archetypes', 'relations', 'analogs'];
const FILES = {
  'package.json': '{"name":"cutoff","type":"module"}\n',
  'tsconfig.json': '{"compilerOptions":{"baseUrl":".","paths":{"@lib/*":["src/lib/*"]}}}\n',
  'src/lib/base.js': 'export function base(a) { return a + 1; }\n',
  'src/lib/other.js': 'export function other(a) { return a + 2; }\n',
  'src/lib/more.js': 'export function more(a) { return a + 3; }\n',
  'src/app.js': "import { base } from './lib/base.js';\nimport { other } from '@lib/other.js';\nexport function app(a) { return base(other(a)); }\n",
  'src/userService.js': "import { app } from './app.js';\nexport function userService(a) { return app(a); }\n",
  'src/orderService.js': "import { app } from './app.js';\nexport function orderService(a) { return app(a); }\n",
  'tests/app.test.js': "import { app } from '../src/app.js';\napp(1);\n",
};
let box; let root;
const at = (rel, dir = root) => path.join(dir, rel);
const put = (rel, text) => { fs.mkdirSync(path.dirname(at(rel)), { recursive: true }); fs.writeFileSync(at(rel), text); };
const artifact = (name, dir = root) => JSON.parse(fs.readFileSync(at(`.cache/index/${name}.json`, dir), 'utf8'));
const rows = (dir) => Object.fromEntries([...DERIVED, 'tests-map'].map((n) => [n, artifact(n, dir).items.map((x) => JSON.stringify(x)).sort()]));
/** One refresh: the derived artifacts it wrote, and what it said about itself. */
async function refresh(changedFiles) {
  const r = await build({ rootDir: root, ...(changedFiles ? { changedFiles } : {}) });
  return { ...r, written: DERIVED.filter((n) => artifact(n).generatedAt === r.generatedAt) };
}
let round = 0;
async function fromNothing() {
  const dir = path.join(box, `clean${round += 1}`);
  fs.cpSync(root, dir, { recursive: true, filter: (f) => !f.includes(`${path.sep}.cache`) });
  await build({ rootDir: dir });
  return rows(dir);
}

describe('equal results end there', () => {
  beforeAll(async () => {
    box = fs.realpathSync(fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'l1-cutoff-'))); root = path.join(box, 'p');
    for (const [rel, text] of Object.entries(FILES)) put(rel, text);
    await build({ rootDir: root });
  });
  afterAll(() => fs.rmSync(box, { recursive: true, force: true }));

  for (const [how, hint] of [['a full refresh', null], ['a refresh with the changed file named', ['src/lib/base.js']]]) {
    it(`UVE:552 UVE:553 ${how} stops at the first equal result: a comment writes nothing derived, a body only the calls, an import what follows from imports`, async () => {
      const step = async (text) => { put('src/lib/base.js', text); const r = await refresh(hint); expect(r.mode).toBe(hint ? 'incremental' : 'full'); expect(rows()).toEqual(await fromNothing()); return r; };
      const comment = await step(`${FILES['src/lib/base.js']}// a note\n`);
      expect(comment.written).toEqual([]);
      expect(comment.unchangedRows).toEqual({ symbols: true, imports: true, calls: true });
      expect((await step('export function base(a) { return Number(parseIt(a)); }\nfunction parseIt(x) { return x; }\n')).written).toEqual(expect.arrayContaining(['symbols', 'calls']));
      const body = await step('export function base(a) { return Number(a); }\nfunction parseIt(x) { return x; }\n');
      expect(body.written).toEqual(['calls']);
      const edge = await step("import { more } from './more.js';\nexport function base(a) { return Number(a); }\nfunction parseIt(x) { return x; }\n");
      expect(edge.written).toEqual(expect.arrayContaining(['imports', 'relations']));
      expect(edge.unchangedRows.imports).toBe(false);
      await step(FILES['src/lib/base.js']);
    });
  }

  it('UVE:552 a kept result is still the right one after files come, go and move, an alias changes, or an artifact is damaged', async () => {
    const same = async (hint) => { await refresh(hint); expect(rows()).toEqual(await fromNothing()); };
    put('src/invoiceService.js', "import { app } from './app.js';\nexport function invoiceService(a) { return app(a); }\n"); await same(['src/invoiceService.js']);
    fs.renameSync(at('src/lib/more.js'), at('src/lib/extra.js')); await same();
    fs.rmSync(at('src/orderService.js')); await same(['src/orderService.js']);
    put('src/lib2/other.js', FILES['src/lib/other.js']); await same();
    put('tsconfig.json', FILES['tsconfig.json'].replace('src/lib/*', 'src/lib2/*')); put('src/app.js', `${FILES['src/app.js']}// a note\n`); await same(['src/app.js']);
    expect(artifact('relations').items.find((x) => x.filePath === 'src/lib2/other.js')).toBeTruthy();
    for (const n of ['relations', 'archetypes', 'imports']) {
      const damaged = artifact(n); damaged.items = damaged.items.slice(1); fs.writeFileSync(at(`.cache/index/${n}.json`), JSON.stringify(damaged));
      put('src/app.js', `${FILES['src/app.js']}// ${n}\n`); await same(['src/app.js']);
    }
  });
});
