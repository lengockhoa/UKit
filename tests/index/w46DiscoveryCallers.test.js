// V5-18 wave-4: discovery lanes and the installed query/refresh CLI callers.
// Temp dirs only; the semantic lane points at a closed local port, so no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const IDX = path.join(ROOT, 'template_project/.claude/ukit/index');
const core = await import(path.join(IDX, 'lib/index-core.mjs'));

let base; let n = 0;
const savedEnv = {};
const ENV = { UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9', UKIT_INDEX_EMBED_AUTO: '0' };
beforeAll(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46d-'));
  for (const [k, v] of Object.entries(ENV)) { savedEnv[k] = process.env[k]; process.env[k] = v; }
});
afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  fs.rmSync(base, { recursive: true, force: true });
});
const mk = (files) => {
  const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true });
  for (const [f, c] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), c); }
  return d;
};
const cli = (script, args) => {
  const r = spawnSync(process.execPath, [path.join(IDX, script), ...args], { encoding: 'utf8', env: { ...process.env, ...ENV }, timeout: 60000 });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
};
const BILLING = {
  'src/billing/invoice.js': 'export function computeInvoiceTotal(lines) {\n  if (lines < 0) throw new Error("invoice total cannot be negative here");\n  return lines;\n}\n',
  'src/util/format.js': 'export function formatMoney(v) { return String(v); }\n',
};

describe('V5-18 discovery lanes', () => {
  // V5-18 #43 #46 a symbol name resolves by exact symbol lookup without opening the content lane
  it('exact symbol query is answered by the symbol lane and leaves the content lane closed', async () => {
    const d = mk(BILLING); await core.buildCodeIndex({ rootDir: d });
    const r = await core.queryCodeIndex({ rootDir: d, query: 'computeInvoiceTotal', limit: 3 });
    expect(r[0].filePath).toBe('src/billing/invoice.js');
    expect(r[0].reasons.join(',')).toMatch(/symbol_exact/);
    expect(r.contentLane).toBe(false);
  });

  // V5-18 #43 #46 an exact path query is served by the path lane
  it('exact path query is answered by the path lane', async () => {
    const d = mk(BILLING); await core.buildCodeIndex({ rootDir: d });
    const r = await core.queryCodeIndex({ rootDir: d, query: 'src/util/format.js', limit: 3 });
    expect(r[0].filePath).toBe('src/util/format.js');
    expect(r[0].reasons.join(',')).toMatch(/path_exact/);
  });

  // V5-18 #43 #46 a literal error message falls to the literal content lane and cites the exact line
  it('literal message query opens the content lane and cites file and line', async () => {
    const d = mk(BILLING); await core.buildCodeIndex({ rootDir: d });
    const r = await core.queryCodeIndex({ rootDir: d, query: 'invoice total cannot be negative here', limit: 3 });
    expect(r.contentLane).toBe(true);
    expect(r[0].filePath).toBe('src/billing/invoice.js');
    expect(r[0].reasons.join(',')).toContain('content_match:src/billing/invoice.js:2');
  });

  // V5-18 #47 #107 #57 the semantic lane only engages for a question and falls back to lexical when the embed service is down
  it('question query with an unreachable embed service marks semanticFellBack and still returns lexical results', async () => {
    const d = mk(BILLING); await core.buildCodeIndex({ rootDir: d });
    const q = await core.queryCodeIndex({ rootDir: d, query: 'how is the invoice total computed', limit: 3, semantic: true });
    expect(q.semanticFellBack).toBe(true);
    expect(q.map((x) => x.filePath)).toContain('src/billing/invoice.js');
    const exact = await core.queryCodeIndex({ rootDir: d, query: 'formatMoney', limit: 3, semantic: true });
    expect(exact.semanticFellBack).toBeFalsy();
  });

  // V5-18 #44 #97 repeating the same query against an unchanged index reuses the cached result object
  it('a repeated query on unchanged evidence returns the identical cached result', async () => {
    const d = mk(BILLING); await core.buildCodeIndex({ rootDir: d });
    const a = await core.queryCodeIndex({ rootDir: d, query: 'formatMoney', limit: 3 });
    const b = await core.queryCodeIndex({ rootDir: d, query: 'formatMoney', limit: 3 });
    expect(b).toBe(a);
  });
});

describe('V5-18 installed query-index caller', () => {
  // V5-18 #42 #48 #79 #50 the CLI entry notices a worktree edit after the index was built and refreshes before answering
  it('query-index --symbol refreshes a stale index and reports the current line', async () => {
    const d = mk({ 'src/s.js': 'export function shared() { return 1; }\n' });
    await core.buildCodeIndex({ rootDir: d });
    fs.writeFileSync(path.join(d, 'src/s.js'), '// moved\n// moved\nexport function shared() { return 2; }\n');
    const stale = await core.inspectIndexStaleness({ rootDir: d });
    expect(stale.stale).toBe(true);
    const r = cli('query-index.mjs', ['--symbol', 'shared', '--root', d]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/stale index refreshed/);
    expect(r.out).toContain('source: index');
    expect(r.out).toContain('src/s.js:3');
  });

  // V5-18 #109 #108 duplicate symbols reach the CLI caller as confirm-first candidates, never a silent pick
  it('query-index --symbol prints both duplicate definitions flagged needs-confirmation', async () => {
    const d = mk({ 'a/dup.js': 'export function twin() {}\n', 'b/dup.js': 'export function twin() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const r = cli('query-index.mjs', ['--symbol', 'twin', '--root', d]);
    expect(r.out).toContain('a/dup.js:1');
    expect(r.out).toContain('b/dup.js:1');
    expect(r.out.match(/needs-confirmation: true \(candidate, not a substitution\)/g)).toHaveLength(2);
  });

  // V5-18 #57 #58 #118 an unusable index directory degrades to a labelled bounded source search with exit 0
  it('query-index falls back to source search when the index location is unusable', async () => {
    const d = mk({ 'src/k.js': 'export function kettleBoil() {}\n' });
    fs.mkdirSync(path.join(d, '.cache'), { recursive: true });
    fs.writeFileSync(path.join(d, '.cache/index'), 'not a directory');
    const r = cli('query-index.mjs', ['--symbol', 'kettleBoil', '--root', d]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/index unavailable — source: fallback-search \(1 matches for: kettleBoil\)/);
    expect(r.out).toContain('src/k.js:1 (reason=fallback-search)');
  });

  // V5-18 #58 missing input keeps its usage failure semantics
  it('query-index without a query prints usage and exits 1', () => {
    const r = cli('query-index.mjs', []);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/Usage: node \.claude\/ukit\/index\/query-index\.mjs/);
  });

  // V5-18 #56 #74 results that point at files deleted after the build are dropped instead of cited
  it('query-index drops a cached result whose file no longer exists', async () => {
    const d = mk({ 'src/gone.js': 'export function ghostly() {}\n', 'src/stay.js': 'export function ghostlyKeep() {}\n' });
    const first = cli('query-index.mjs', ['ghostly', '--root', d, '--no-outline']);
    expect(first.out).toContain('src/gone.js');
    fs.rmSync(path.join(d, 'src/gone.js'));
    const second = cli('query-index.mjs', ['ghostly', '--root', d, '--no-outline']);
    expect(second.out).not.toContain('src/gone.js');
  });
});

describe('V5-18 installed refresh-index caller', () => {
  // V5-18 #81 #93 #100 a changed-file hint takes the incremental path and reports what it removed and parsed
  it('refresh-index --changed reports incremental mode with removed files', async () => {
    const d = mk({ 'src/a.js': 'export function a() {}\n', 'src/b.js': 'export function b() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    fs.rmSync(path.join(d, 'src/b.js'));
    const r = cli('refresh-index.mjs', ['--root', d, '--changed', 'src/b.js']);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/mode:\s*incremental/);
    expect(r.out).toMatch(/changed-files-hint: src\/b\.js/);
    expect(r.out).toMatch(/removed: 1\nparsed|parsed: 0[\s\S]*removed: 1/);
    expect(await core.querySymbolCandidates({ rootDir: d, query: 'b' })).toEqual([]);
  });

  // V5-18 #95 #75 an unsafe hint is not trusted: the build goes full and names the reason
  it('an escaping changed-file hint forces a full build with an explicit fallback reason', async () => {
    const d = mk({ 'src/a.js': 'export function a() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['../outside.js'] });
    expect(s.mode).toBe('full');
    expect(s.incrementalFallbackReason).toBe('unsafe-changed-file-hints');
  });

  // V5-18 #81 #98 deleting a dependency drops its relation rows while the importer edge stays attributed to the importer
  it('incremental delete removes the deleted file relation and keeps the importer edge', async () => {
    const d = mk({ 'src/a.js': "import { b } from './b.js';\nexport function a() { return b(); }\n", 'src/b.js': 'export function b() { return 1; }\n' });
    await core.buildCodeIndex({ rootDir: d });
    fs.rmSync(path.join(d, 'src/b.js'));
    const s = await core.buildCodeIndex({ rootDir: d, changedFiles: ['src/b.js'] });
    expect(s.mode).toBe('incremental');
    expect(s.removedFiles).toEqual(['src/b.js']);
    const rel = JSON.parse(fs.readFileSync(path.join(d, '.cache/index/relations.json'), 'utf8')).items;
    expect(rel.map((x) => x.filePath)).toEqual(['src/a.js']);
    const imp = JSON.parse(fs.readFileSync(path.join(d, '.cache/index/imports.json'), 'utf8')).items;
    expect(imp).toEqual([{ from: 'src/a.js', to: './b.js', kind: 'import' }]);
  });

  // V5-18 #55 #71 a fresh index is not rebuilt: the ready condition is observable as a skip
  it('refresh-index on a fresh index reports the cache is fresh', async () => {
    const d = mk({ 'src/a.js': 'export function a() {}\n' });
    await core.buildCodeIndex({ rootDir: d });
    const r = cli('refresh-index.mjs', ['--root', d]);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/skipped \(cache fresh\)/);
  });
});
