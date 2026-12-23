// The inventory of repeated setup, copied code and tree copies that a lean pass starts from: what the script finds in a small
// repository, and what the committed inventory of this repository names. Nothing here claims that a candidate was removed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inventory } from '../../../scripts/audit/uve-lean-inventory.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l1-lean-inventory.json'), 'utf8'));
const E = 'template_project/.claude/ukit/index/';
const freshness = (name) => `async function ${name}(root) {\n  const built = readMeta(root)?.generatedAtMs ?? null; // when\n  if (built === null) return rebuild(root);\n  if (Date.now() - built > MAX_AGE_MS) return rebuild(root);\n  return built;\n}\n`;
let dir; let found;

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-lean-')); const put = (f, s) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), s); };
  put('tests/a.test.js', "const run = () => 1;\nbeforeEach(async () => { await runInstallPipeline({ root }); });\nit('a', () => {});\nit('b', () => {});\n");
  put('tests/b.test.js', "it('a', () => { spawnSync('node', []); execFileSync('git', ['init']); });\n"); put('tests/c.test.js', "it('a', () => expect(1).toBe(1));\n");
  put('tests/fixtures/one/data.json', '{"a":1}\n'); put('tests/fixtures/two/data.json', '{"a":1}\n'); put('tests/fixtures/two/other.json', '{"a":2}\n');
  put(`${E}query.mjs`, freshness('ensureFresh')); put(`${E}triage.mjs`, `export ${freshness('freshOrBuild').replace(' // when', '').replace(/\n {2}/g, '\n    ')}`); put(`${E}other.mjs`, freshness('ensureFresh').replace('>', '>='));
  put(`${E}find.mjs`, "/*\n * /\\.test\\.js$/ is only a comment */\nexport const isTest = (f) => /\\.(test|spec)\\.[jt]s$/.test(f) || /_test\\.py$/.test(f);\n");
  put('scripts/release/prepare.mjs', "git(['worktree', 'add', dir]);\nfs.cpSync(a, b, { recursive: true });\nfs.cpSync(a, b);\n");
  put('scripts/bench/used.mjs', 'x();\n'); put('scripts/bench/unused.mjs', 'x();\n'); put('package.json', '{"scripts":{"bench":"node scripts/bench/used.mjs"}}\n'); put('docs/notes.md', 'run scripts/bench/unused.mjs and scripts/release/prepare.mjs\n');
  for (const a of [['init', '-q'], ['add', '-A']]) expect(spawnSync('git', a, { cwd: dir }).status).toBe(0);
  put('tests/untracked.test.js', "it('a', () => { spawnSync('node'); });\n"); found = inventory(dir);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

describe('what the script finds', () => {
  it('UVE:038 names the file that installs before every case, the files that start processes, and the fixture that exists twice', () => {
    expect(found.testFiles).toBe(3); expect(found.suite.perTestSetups.top).toEqual([expect.objectContaining({ file: 'tests/a.test.js', installs: 1 }), expect.objectContaining({ file: 'tests/b.test.js', repositories: 1 })]);
    expect(found.suite.processStarts).toMatchObject({ files: 1, sites: 2, top: [{ file: 'tests/b.test.js', starts: 2 }] });
    expect(found.suite.duplicateFixtures).toEqual([{ bytes: 8, files: ['tests/fixtures/one/data.json', 'tests/fixtures/two/data.json'] }]);
  });

  it('UVE:452 finds a copied function under another name, spacing and comment, not one with another condition, and every written-out test file rule', () => {
    expect(found.engine.duplicateFunctions.map((d) => d.copies)).toEqual([[{ file: `${E}query.mjs`, name: 'ensureFresh', line: 1 }, { file: `${E}triage.mjs`, name: 'freshOrBuild', line: 1 }]]);
    expect(found.engine.testFilePatterns.map((p) => [p.file, p.line, p.pattern])).toEqual([[`${E}find.mjs`, 3, '/\\.(test|spec)\\.[jt]s$/'], [`${E}find.mjs`, 3, '/_test\\.py$/']]);
  });

  it('UVE:451 lists worktrees and recursive copies with their line, not the copy of one file', () => {
    expect(found.copySites).toEqual([{ file: 'scripts/release/prepare.mjs', line: 1, kind: 'git-worktree' }, { file: 'scripts/release/prepare.mjs', line: 2, kind: 'copy-tree' }]);
  });

  it('UVE:450 lists scripts that no command or code names, and does not count a document as a caller', () => {
    expect(found.scripts.map((s) => [s.script, s.callers, s.docs])).toEqual([['scripts/bench/unused.mjs', [], 1], ['scripts/release/prepare.mjs', [], 1]]);
  });
});

describe('the committed inventory of this repository', () => {
  const files = (list) => new Set(list.map((x) => x.file)); const { suite, engine, copySites, findings } = doc;

  it('UVE:038 has the setups repeated for every case, the process starts and both kinds of copies, with the files that lead each list', () => {
    expect(doc.commit).toMatch(/^[0-9a-f]{40}$/); expect(doc.testFiles).toBeGreaterThan(2000);
    expect(suite.perTestSetups.files).toBeGreaterThan(200); expect(suite.perTestSetups.top[0].installs).toBeGreaterThan(suite.perTestSetups.top[20].installs);
    expect(suite.processStarts.sites).toBeGreaterThan(suite.processStarts.files); expect(suite.processStarts.top[0].starts).toBeGreaterThanOrEqual(suite.processStarts.top[39].starts);
    expect(suite.duplicateHelpers[0].copies.length).toBeGreaterThan(20); for (const f of suite.duplicateFixtures) expect(f.files.length).toBeGreaterThan(1);
  });

  it('UVE:450 names each superseded verification script with the script that replaces it and what still calls it', () => {
    expect(findings.verificationScripts.map((s) => s.script)).toEqual(['scripts/bench/uve-scale.mjs', 'scripts/bench/uve-shared-core.mjs', 'scripts/audit/test-speed-inventory.mjs', 'scripts/release/run-core-batch.mjs']);
    for (const s of findings.verificationScripts) { expect(fs.existsSync(path.join(ROOT, s.supersededBy)), s.supersededBy).toBe(true); expect(s.supersededBy).not.toBe(s.script); for (const k of ['reason', 'before']) expect(s[k].length).toBeGreaterThan(20); }
    const idle = doc.scripts.map((s) => s.script); for (const s of findings.verificationScripts) expect(idle.includes(s.script), s.script).toBe(s.blockedBy.length === 0); // "nothing calls it" is what the scan saw
  });

  it('UVE:451 judges the paths that make or copy a tree, each found by the scan or named in the installer', () => {
    const sites = files(copySites); const judged = findings.copyPaths; expect(judged.filter((c) => c.verdict === 'redundant').map((c) => c.paths)).toEqual([['scripts/dev/worktree-preflight.mjs', 'scripts/release/prepare-release-worktree.mjs'], [`${E}uve-candidate.mjs`, 'scripts/bench/uve-shadow.mjs']]);
    for (const c of judged) { expect(['redundant', 'overlapping', 'needed']).toContain(c.verdict); expect(c.paths.some((p) => sites.has(p)), c.paths.join()).toBe(true); }
    const named = new Set(judged.flatMap((c) => c.paths)); // every worktree the product or the release makes was judged
    for (const s of copySites) if (s.kind === 'git-worktree' && !/^scripts\/(?:e2e|dev)\//.test(s.file) && !s.file.endsWith('mission/worktree-binding.mjs')) expect(named.has(s.file), s.file).toBe(true);
  });

  it('UVE:452 names the copied discovery rules and staleness checks, and the scan holds every copy', () => {
    const copies = (name) => engine.duplicateFunctions.filter((d) => d.copies.some((c) => c.name === name)).flatMap((d) => d.copies.map((c) => c.file)).sort(); const by = Object.fromEntries(findings.discoveryAndInvalidation.map((f) => [f.what, f]));
    for (const name of ['ensureFreshIndex', 'isTestLikeFile']) { expect(by[name].files).toHaveLength(4); expect(copies(name)).toEqual([...by[name].files].sort()); }
    for (const f of by['test file pattern'].files) expect(files(engine.testFilePatterns).has(f), f).toBe(true);
    expect(new Set(findings.discoveryAndInvalidation.map((f) => f.kind))).toEqual(new Set(['test discovery', 'cache invalidation']));
  });
});
