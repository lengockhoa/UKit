// The clean-up of the test engine must not have rewritten anything else. What its commits changed outside the engine is
// recorded from git (l2-cleanup.mjs) and judged here: definitions were taken away because a shared module has them, and every
// line put in their place either imports that definition or calls it.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanup, COMMITS, hasHistory, RECORD, ROOT, wiring } from './l2-cleanup.mjs';

const IDX = 'template_project/.claude/ukit/index'; const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const doc = JSON.parse(read(RECORD)); const files = doc.commits.flatMap((c) => Object.entries(c.files).map(([file, v]) => ({ file, ...v })));
const shared = [...fs.readdirSync(path.join(ROOT, IDX, 'lib')).filter((f) => f.endsWith('.mjs')).map((f) => `${IDX}/lib/${f}`), `${IDX}/verification-map.mjs`];
/** Three of them were the same helper under a second name. */
const RENAMED = { isEntry: 'isDirectRun', safeReadJson: 'readJson', readFileSafe: 'readText' };
const known = (name, file) => RENAMED[name] ?? (name === 'buildRequestKey' ? `build${file.endsWith('verify-context.mjs') ? 'Verify' : 'Resolve'}ContextRequestKey` : name);
/** The shared module that offers it, or keeps it to itself. */
const defines = (name) => { const at = (head) => shared.filter((f) => new RegExp(`^${head}(?:async )?(?:function\\*? ${name}\\b|const ${name}\\b)`, 'm').test(read(f))); const offered = at('export '); return offered.length ? offered : at(''); };

describe('the clean-up of the test engine stayed with the test engine', () => {
  it('UVE-P2:L465 no product file was added, removed or rewritten: each lost only definitions that a shared module holds once', () => {
    expect(doc.commits.map((c) => c.commit.slice(0, 9))).toEqual(COMMITS); expect(files.length).toBeGreaterThan(25);
    for (const f of files) {
      expect(f.status, f.file).toBe('M');
      for (const name of f.gone) expect(defines(known(name, f.file)), `${name} of ${f.file}`).toHaveLength(1);
    }
    expect(files.flatMap((f) => f.gone).length).toBeGreaterThan(80);
  });

  it('UVE-P2:L465 the few lines written in their place only call the shared definition', () => {
    const rest = files.flatMap((f) => f.added.map((l) => [path.basename(f.file), l])).filter(([, l]) => l !== 'if (isDirectRun(import.meta.url)) {');
    expect(rest).toEqual([
      ['triageBug.js', 'return shippedTriageBug({ rootDir, signature });'],
      ['route-task.mjs', 'export { isTestLikeFile, unique };'], ['route-task.mjs', 'const rootDir = getRootDir(args, readFlagValue);'],
      ['sidecar-decision.mjs', 'const raw = await readStdin(MAX_STDIN_BYTES);'], ['source-snapshot.mjs', 'const isMain = isDirectRun(import.meta.url);'],
      ['unic-decision.mjs', 'const raw = await readStdin(MAX_STDIN_BYTES);'],
      ['verification-map.mjs', 'const classRow = isPlainObject(map.artifactClasses) && Object.hasOwn(map.artifactClasses, cls) ? map.artifactClasses[cls] : null;'],
      ['verification-map.mjs', 'const row = isPlainObject(map.playbooks) && Object.hasOwn(map.playbooks, id) ? map.playbooks[id] : null;'],
      ['verify-context.mjs', 'const requestKey = buildVerifyContextRequestKey({'],
    ]);
  });

  it('a line with behaviour in it is not taken for wiring', () => {
    for (const l of ["import { a } from './lib/kit.mjs';", "export * from './x.mjs';", '// why', ' * more', '']) expect(wiring(l), l).toBe(true);
    for (const l of ['return a + 1;', 'export const a = 1;', 'export function a() {}', "import { a } from './a.mjs'; run(a);"]) expect(wiring(l), l).toBe(false);
  });

  it.skipIf(!hasHistory())('the record is what git says', () => { for (const c of doc.commits) expect(c.files).toEqual(cleanup(c.commit)); }, 60_000);
});
