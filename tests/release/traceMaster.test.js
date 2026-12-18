import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseMaster, textSha, applySeeds, makeResolver, verifyRows, renderSummary, readRows, buildRows, collectMasters, parseExtracts, main } from '../../scripts/release/trace-master.mjs';

const repo = path.resolve(import.meta.dirname, '..', '..');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const r = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-trace-')); roots.push(r); return r; };
const head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim().slice(0, 12);
const numbered = (n, tail = '') => Array.from({ length: n }, (_, i) => `${String(i + 1).padStart(3, '0')}. Requirement text number ${i + 1}${tail}`).join('\n');
const parsed = (n) => parseMaster(`# UKit v5 - V5-01 of 20 - Title\n\n${numbered(n)}\n`);
const REAL_TEST = 'tests/release/corePlan.test.js#balances by recorded duration';

describe('parseMaster', () => {
  it('reads numbered requirements, tolerating a pasted_content wrapper on the first line', () => {
    const p = parseMaster(`<pasted_content id="1">\n001. First\n${numbered(60).split('\n').slice(1).join('\n')}`);
    expect(p.kind).toBe('numbered'); expect(p.reqs).toHaveLength(60); expect(p.reqs[0]).toEqual({ id: '001', text: 'First' });
  });
  it('falls back to non-blank line ordinals when numbers are absent', () => {
    const p = parseMaster('<pasted_content id="1">\nalpha\n\nbeta\n\ngamma\n</pasted_content>\n');
    expect(p.kind).toBe('line'); expect(p.reqs.map((r) => r.id)).toEqual(['L001', 'L002', 'L003']);
  });
  it('ignores a duplicated id and reports it', () => {
    const p = parseMaster(`${numbered(60)}\n005. duplicate of five\n`);
    expect(p.reqs).toHaveLength(60); expect(p.warnings.join()).toContain('duplicate id 005');
  });
  it('text-sha is whitespace-normalised and stable', () => {
    expect(textSha('a   b\n c')).toBe(textSha('a b c')); expect(textSha('a')).toHaveLength(16); expect(textSha('a')).not.toBe(textSha('b'));
  });
});

describe('status and ref resolution', () => {
  const resolve = makeResolver(repo);
  it('resolves an existing commit and a named test, rejects fakes', () => {
    expect(resolve(`commit:${head}`).ok).toBe(true);
    expect(resolve('commit:deadbeefdeadbeef').ok).toBe(false);
    expect(resolve(`test:${REAL_TEST}`)).toMatchObject({ ok: true, strong: true });
    expect(resolve('test:tests/release/corePlan.test.js#no such test name').ok).toBe(false);
    expect(resolve('test:tests/release/missing.test.js#x').ok).toBe(false);
    expect(resolve('test:../../etc/passwd#x').ok).toBe(false);
    expect(resolve('doc:docs/release/v5-acceptance-matrix.md')).toMatchObject({ ok: true, strong: false });
  });
  it('done seed with a resolving commit/test stays done', () => {
    const { requirements } = applySeeds('V5-01', parsed(60), [{ row: 'V5-01', from: 1, to: 10, status: 'done', refs: [`commit:${head}`, `test:${REAL_TEST}`] }], resolve);
    expect(requirements.filter((r) => r.status === 'done')).toHaveLength(10);
    expect(requirements[10]).toMatchObject({ status: 'open' }); expect(requirements[10].gap).toBeTruthy();
  });
  it('a seed bound to one master capture never attaches to a revised capture of the same row', () => {
    const seeds = [{ row: 'V5-01', from: 1, to: 10, status: 'done', source: 'P-old', refs: [`commit:${head}`] }, { row: 'V5-01', from: 1, to: 60, status: 'partial', source: 'new.txt#L1-60', refs: [], gap: 'remap' }];
    expect(applySeeds('V5-01', parsed(60), seeds, resolve, ['P-old']).requirements.filter((r) => r.status === 'done')).toHaveLength(10);
    const revised = applySeeds('V5-01', parsed(60), seeds, resolve, ['new.txt#L1-60']).requirements;
    expect(revised.every((r) => r.status === 'partial' && r.gap === 'remap')).toBe(true);
  });
  it.each([
    ['unresolvable commit', ['commit:deadbeefdeadbeef']],
    ['doc-only evidence', ['doc:docs/release/v5-acceptance-matrix.md']],
    ['no evidence', []],
    ['one bad ref among good ones', [`commit:${head}`, 'commit:deadbeefdeadbeef']],
  ])('downgrades done to partial with a gap: %s', (_n, refs) => {
    const { requirements } = applySeeds('V5-01', parsed(60), [{ row: 'V5-01', status: 'done', refs }], resolve);
    expect(requirements.every((r) => r.status === 'partial' && /done not accepted/.test(r.gap))).toBe(true);
  });
});

describe('verify and summary', () => {
  const rowOf = (over = {}) => ({ row: 'V5-01', title: 't', idScheme: 'numbered (NNN)', sources: [{ ref: 'P-1' }], warnings: [], missingInput: null, refs: { r1: `commit:${head}` }, requirements: [{ id: '001', textSha: '0123456789abcdef', status: 'done', evidence: ['r1'], gap: '' }], ...over });
  it('passes a well-formed row', () => { expect(verifyRows([rowOf()], repo).errors).toEqual([]); });
  it('catches done with a doc-only ref, a dangling ref, missing gap, bad sha and unknown key', () => {
    const bad = rowOf({ refs: { r1: 'doc:docs/release/v5-acceptance-matrix.md', r2: 'commit:deadbeefdeadbeef' }, requirements: [
      { id: '001', textSha: '0123456789abcdef', status: 'done', evidence: ['r1'], gap: '' },
      { id: '002', textSha: '0123456789abcdef', status: 'partial', evidence: ['r2'], gap: 'g' },
      { id: '003', textSha: '0123456789abcdef', status: 'open', evidence: [], gap: ' ' },
      { id: '004', textSha: 'nothex', status: 'open', evidence: ['r9'], gap: 'g' }] });
    const msg = verifyRows([bad], repo).errors.join('\n');
    expect(msg).toMatch(/001: done without a resolvable/); expect(msg).toMatch(/002: commit:deadbeefdeadbeef does not resolve/);
    expect(msg).toMatch(/003: open without a gap/); expect(msg).toMatch(/004: bad text-sha/); expect(msg).toMatch(/004: unknown evidence key r9/);
  });
  it('summary totals match the rows and flag missing-input rows', () => {
    const miss = { ...rowOf({ row: 'V5-12', requirements: [], refs: {} }), missingInput: 'master not found; owner to resend' };
    const md = renderSummary([rowOf(), miss]);
    expect(md).toMatch(/\| V5-01 \| P-1 \|[^\n]*\| 1 \| 1 \| 0 \| 0 \|/); expect(md).toContain('**MISSING INPUT**'); expect(md).toContain('owner to resend');
  });
});

describe('build and committed ledger', () => {
  it('builds from a prompts dir, keeps raw text out of the row files', () => {
    const root = tmp(); const prompts = path.join(root, 'prompts'); fs.mkdirSync(prompts);
    fs.writeFileSync(path.join(prompts, 'P-1.txt'), `# UKit v5 - V5-01 of 20 - Title\n\n${numbered(60, ' SECRET-OWNER-PHRASE')}\n`);
    fs.writeFileSync(path.join(prompts, 'P-2.txt'), `# UKit v5 - V5-01 of 20 - Title\n\n${numbered(60, ' SECRET-OWNER-PHRASE')}\n`);
    const out = path.join(root, 'out'); fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, 'seeds.json'), JSON.stringify({ seeds: [{ row: 'V5-01', from: 1, to: 30, status: 'partial', refs: [`commit:${head}`], gap: 'g' }] }));
    const { byRow } = collectMasters({ promptsDir: prompts });
    const rows = buildRows({ byRow, seeds: JSON.parse(fs.readFileSync(path.join(out, 'seeds.json'), 'utf8')).seeds, root: repo });
    expect(rows.map((r) => r.row)).toEqual(['V5-01']);
    expect(rows[0].sources).toHaveLength(1); expect(rows[0].sources[0].identicalCaptures).toEqual(['P-2']);
    expect(rows[0].requirements).toHaveLength(60);
    expect(JSON.stringify(rows)).not.toContain('SECRET-OWNER-PHRASE');
  });
  it('extracts rows from a line range of one master file, stores only the range and shas', () => {
    const root = tmp(); const file = path.join(root, 'master.md');
    const lines = ['intro line', '# V5-12 - Speed', 'SECRET-A first', '', 'SECRET-B second', '# V5-20 - Lang', 'SECRET-C third', 'tail'];
    fs.writeFileSync(file, lines.join('\n'));
    expect(parseExtracts('V5-12@2-5,V5-20@6-7')).toEqual([{ row: 'V5-12', from: 2, to: 5 }, { row: 'V5-20', from: 6, to: 7 }]);
    expect(() => parseExtracts('V5-12@5-2')).toThrow(/bad --extract/); expect(() => parseExtracts('nope')).toThrow(/bad --extract/);
    const { byRow } = collectMasters({ masterFile: file, extracts: parseExtracts('V5-12@2-5,V5-20@6-7') });
    const rows = buildRows({ byRow, seeds: [{ row: 'V5-12', status: 'partial', refs: [], gap: 'g' }], root: repo, onlyFound: true });
    expect(rows.map((r) => r.row)).toEqual(['V5-12', 'V5-20']);
    expect(rows[0].sources[0].ref).toBe('master.md#L2-5'); expect(rows[0].requirements.map((r) => r.id)).toEqual(['L001', 'L002', 'L003']);
    expect(rows[0].missingInput).toBeNull(); expect(rows[1].requirements[0].status).toBe('open');
    expect(JSON.stringify(rows)).not.toContain('SECRET');
    expect(() => collectMasters({ masterFile: file, extracts: parseExtracts('V5-12@2-99') })).toThrow(/beyond/);
  });
  it('the committed ledger verifies, is fresh, has no done without evidence, and covers every row', () => {
    const out = path.join(repo, 'docs/release/v5-trace');
    const rows = readRows(out);
    const names = rows.map((r) => r.row);
    for (let i = 1; i <= 20; i++) expect(names).toContain(`V5-${String(i).padStart(2, '0')}`);
    expect(names).toContain('UVE');
    expect(rows.filter((r) => r.missingInput)).toEqual([]);
    for (const n of ['V5-12', 'V5-20']) expect(rows.find((r) => r.row === n).requirements.length).toBeGreaterThan(0);
    const { errors } = verifyRows(rows, repo);
    expect(errors).toEqual([]);
    expect(fs.readFileSync(path.join(repo, 'docs/release/v5-trace-summary.md'), 'utf8')).toBe(renderSummary(rows));
    expect(main(['verify'], repo)).toBe(0);
  });
});
