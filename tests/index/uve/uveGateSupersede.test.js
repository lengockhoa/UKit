import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkCriteria, readLedger, readSupersessions, evaluateGate, readGate, ledgerDir, prebuildKey, SUPERSEDE_RULE } from '../../../template_project/.claude/ukit/index/uve.mjs';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults, cmp } from '../../helpers/uveGateLedger.mjs';

// Rule fixed-and-cleared-v1: a confirmed miss stops closing the gate only with a declaration, a miss snapshot that is a strict
// ancestor of the fix commit, and a clean rerun of the same mutation on the same platform at a snapshot containing the fix.
const projects = [];
const mk = () => { const p = makeProject({ 'package.json': '{"name":"@ngockhoale/ukit","version":"9.9.9"}\n' }); projects.push(p); return p; };
afterEach(() => { while (projects.length) projects.pop().cleanup(); });
const CUR = prebuildKey();
const OTHER = CUR === 'linux-x64-gnu' ? 'darwin-arm64' : 'linux-x64-gnu';
const PRE = '1'.repeat(40); const FIX = '2'.repeat(40); const POST = '3'.repeat(40);
const order = [PRE, FIX, POST];
const isAncestor = (a, b) => order.indexOf(a) >= 0 && order.indexOf(b) >= 0 && order.indexOf(a) <= order.indexOf(b);
// Every comparison carries the harness mutation digest (sha256 of what the mutation changes).
const dig = (id) => id.toString(16).padStart(64, '0');
const good = () => goodResults().map((r) => ({ ...r, mutationDigest: dig(r.id) }));
const missResults = () => good().map((r) => (r.id === 14 ? { ...r, falseNegatives: ['tests/core/locks.test.js'] } : r));
const with14 = (over) => good().map((r) => (r.id === 14 ? { ...r, ...over } : r));
const snap = (head) => ({ head, tree: 'b'.repeat(40), clean: true });

function ledger(p, { cleanHead = POST, cleanPlatform = OTHER, cleanResults = good() } = {}) {
  writeShadow(p.root, good(), { name: 'shadow-cur.json', over: { platform: CUR, snapshot: snap(POST) } });
  writeShadow(p.root, missResults(), { name: 'shadow-miss.json', over: { platform: OTHER, snapshot: snap(PRE) } });
  if (cleanHead) writeShadow(p.root, cleanResults, { name: 'shadow-clean.json', over: { platform: cleanPlatform, snapshot: snap(cleanHead) } });
  return readLedger(p.root).find((e) => e.name === 'shadow-miss.json').id;
}
function declare(p, over = {}, missOver = {}) {
  const evidence = readLedger(p.root).find((e) => e.name === 'shadow-miss.json').id;
  const rec = { kind: 'uve-supersede', rule: SUPERSEDE_RULE, platform: OTHER, fixCommit: FIX, cause: 'win32 EPERM on lock mkdir treated as error',
    misses: [{ evidence, id: 14, tests: ['tests/core/locks.test.js'], ...missOver }], ...over };
  fs.writeFileSync(path.join(ledgerDir(p.root), 'supersede-test.json'), `${JSON.stringify(rec)}\n`);
}
const check = (p, ancestor = isAncestor) => checkCriteria(readLedger(p.root), { nativeOk: true, supersessions: readSupersessions(p.root), isAncestor: ancestor });

describe('miss supersession (fixed-and-cleared-v1)', () => {
  it('without a declaration a pre-fix miss still closes every platform', () => {
    const p = mk(); ledger(p);
    const c = check(p);
    expect(c.totalMisses).toBe(1); expect(c.open).toBe(false); expect(c.superseded).toEqual([]);
  });
  it('declaration + fix ancestry + clean rerun of the same mutation retires the miss and records the proof', () => {
    const p = mk(); ledger(p); declare(p);
    const c = check(p);
    expect(c.totalMisses).toBe(0); expect(c.open).toBe(true); expect(c.platforms[OTHER].open).toBe(true);
    expect(c.superseded).toHaveLength(1);
    expect(c.superseded[0]).toMatchObject({ platform: OTHER, mutation: 14, fixCommit: FIX, tests: ['tests/core/locks.test.js'] });
  });
  it.each([
    ['no clean rerun at all', { cleanHead: null }],
    ['the clean rerun predates the fix', { cleanHead: PRE }],
    ['the clean rerun is on another platform', { cleanPlatform: CUR }],
    ['the clean rerun missed the same mutation again', { cleanResults: missResults() }],
    ['the clean rerun errored on that mutation', { cleanResults: with14({ error: 'boom' }) }],
    ['the clean rerun mutated a different file under that id', { cleanResults: with14({ file: 'src/other.js' }) }],
    ['the mutation was redefined under the same id and file (digest differs)', { cleanResults: with14({ mutationDigest: 'e'.repeat(64) }) }],
    ['the clean rerun carries no mutation digest', { cleanResults: with14({ mutationDigest: undefined }) }],
    ['the clean rerun changed the mutation kind', { cleanResults: with14({ kind: 'other-edit' }) }],
  ])('keeps the miss when %s', (_, opts) => {
    const p = mk(); ledger(p, opts); declare(p);
    expect(check(p).totalMisses).toBeGreaterThanOrEqual(1);
  });
  it.each([
    ['wrong rule', { rule: 'other' }, {}],
    ['wrong platform', { platform: CUR }, {}],
    ['malformed fix commit', { fixCommit: 'abc' }, {}],
    ['empty cause', { cause: ' ' }, {}],
    ['wrong mutation id', {}, { id: 15 }],
    ['missed test not declared', {}, { tests: ['tests/other.test.js'] }],
    ['a declared test list that covers only part of the missed tests', {}, { tests: ['tests/core/locks.test.js'] }, ['tests/core/locks.test.js', 'tests/core/other.test.js']],
    ['stale evidence id (miss file edited after declaring)', {}, { evidence: 'f'.repeat(64) }],
    ['fix equals the miss snapshot', { fixCommit: PRE }, {}],
  ])('keeps the miss for a declaration with %s', (_, over, missOver, missed) => {
    const p = mk(); ledger(p);
    if (missed) writeShadow(p.root, with14({ falseNegatives: missed }), { name: 'shadow-miss.json', over: { platform: OTHER, snapshot: snap(PRE) } });
    declare(p, over, missOver);
    expect(check(p).totalMisses).toBeGreaterThanOrEqual(1);
  });
  it('one valid declaration retires the miss even next to an invalid one', () => {
    const p = mk(); ledger(p); declare(p);
    const evidence = readLedger(p.root).find((e) => e.name === 'shadow-miss.json').id;
    fs.writeFileSync(path.join(ledgerDir(p.root), 'supersede-bad.json'), JSON.stringify({ kind: 'uve-supersede', rule: SUPERSEDE_RULE, platform: OTHER, fixCommit: 'abc', cause: 'x', misses: [{ evidence, id: 14, tests: ['tests/core/locks.test.js'] }] }));
    expect(check(p).totalMisses).toBe(0);
  });
  it('a repeated mutation id inside one evidence file is ambiguous and is never retired', () => {
    const p = mk(); ledger(p);
    const dup = [...missResults(), { ...missResults().find((r) => r.id === 14), file: 'src/dup.js' }];
    writeShadow(p.root, dup, { name: 'shadow-miss.json', over: { platform: OTHER, snapshot: snap(PRE) } });
    declare(p);
    expect(check(p).totalMisses).toBe(2);
  });
  it('fails closed when ancestry cannot be proven (no git / unknown commit)', () => {
    const p = mk(); ledger(p); declare(p);
    expect(check(p, () => false).totalMisses).toBe(1);
  });
  it('a miss recorded AFTER the fix is never retired', () => {
    const p = mk();
    writeShadow(p.root, good(), { name: 'shadow-cur.json', over: { platform: CUR, snapshot: snap(POST) } });
    writeShadow(p.root, missResults(), { name: 'shadow-miss.json', over: { platform: OTHER, snapshot: snap(POST) } });
    writeShadow(p.root, good(), { name: 'shadow-clean.json', over: { platform: OTHER, snapshot: snap(POST) } });
    declare(p);
    expect(check(p).totalMisses).toBe(1);
  });
});

describe('miss supersession through evaluateGate/readGate with real git ancestry', () => {
  const git = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  function repo() {
    const p = mk();
    git(p.root, 'init', '-q'); git(p.root, 'config', 'user.email', 't@e.invalid'); git(p.root, 'config', 'user.name', 't');
    const commit = (m) => { fs.writeFileSync(path.join(p.root, 'f.txt'), m); git(p.root, 'add', 'f.txt'); git(p.root, 'commit', '-qm', m); return git(p.root, 'rev-parse', 'HEAD'); };
    return { p, pre: commit('pre'), fix: commit('fix'), post: commit('post') };
  }
  it('opens with the proof recorded; a later unretired miss closes it again in readGate', async () => {
    const { p, pre, fix, post } = repo();
    writeShadow(p.root, good(), { name: 'shadow-cur.json', over: { platform: CUR, snapshot: snap(post) } });
    writeShadow(p.root, missResults(), { name: 'shadow-miss.json', over: { platform: CUR, snapshot: snap(pre) } });
    const evidence = readLedger(p.root).find((e) => e.name === 'shadow-miss.json').id;
    fs.writeFileSync(path.join(ledgerDir(p.root), 'supersede-x.json'), JSON.stringify({ kind: 'uve-supersede', rule: SUPERSEDE_RULE, platform: CUR, fixCommit: fix, cause: 'lock bug', misses: [{ evidence, id: 14, tests: ['tests/core/locks.test.js'] }] }));
    const r = await evaluateGate(p.root, { nativeProbe: async () => true });
    expect(r.open).toBe(true);
    expect(r.record.missed).toBe(0);
    expect(r.record.superseded).toHaveLength(1);
    expect(r.record.superseded[0]).toMatchObject({ fixCommit: fix, mutation: 14 });
    expect(readGate(p.root).open).toBe(true);
    fs.renameSync(path.join(ledgerDir(p.root), 'supersede-x.json'), path.join(ledgerDir(p.root), 'retired.txt'));
    expect(readGate(p.root)).toMatchObject({ open: false }); // declaration removed after opening -> the miss counts again
    fs.renameSync(path.join(ledgerDir(p.root), 'retired.txt'), path.join(ledgerDir(p.root), 'supersede-x.json'));
    expect(readGate(p.root).open).toBe(true);
    writeShadow(p.root, [cmp(70, 'function', { falseNegatives: ['tests/y.test.js'] })], { name: 'shadow-late.json', over: { platform: OTHER, snapshot: snap(post) } });
    expect(readGate(p.root)).toMatchObject({ open: false });
  });
  it('an unknown fix commit keeps the gate closed', async () => {
    const { p, pre, post } = repo();
    writeShadow(p.root, good(), { name: 'shadow-cur.json', over: { platform: CUR, snapshot: snap(post) } });
    writeShadow(p.root, missResults(), { name: 'shadow-miss.json', over: { platform: CUR, snapshot: snap(pre) } });
    const evidence = readLedger(p.root).find((e) => e.name === 'shadow-miss.json').id;
    fs.writeFileSync(path.join(ledgerDir(p.root), 'supersede-x.json'), JSON.stringify({ kind: 'uve-supersede', rule: SUPERSEDE_RULE, platform: CUR, fixCommit: '9'.repeat(40), cause: 'lock bug', misses: [{ evidence, id: 14, tests: ['tests/core/locks.test.js'] }] }));
    const r = await evaluateGate(p.root, { nativeProbe: async () => true });
    expect(r.open).toBe(false); expect(r.record.missed).toBe(1);
  });
});
