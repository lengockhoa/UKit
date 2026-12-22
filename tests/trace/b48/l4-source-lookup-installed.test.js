// Lookup, worktrees and the changing index of a project that installed the packed tree, beside 5.2.83, against outcomes
// committed before the run. The live drive of this tree is in l4-source-goal.test.js. Cases: 21.
import { describe, expect, it } from 'vitest';
import { CHG, L, R, S, V, W, X, digestAt, git, hit, known, med } from './l4-source-record.mjs';

const P = S.lab.prev; const right = (l) => l.symbols.filter((s) => hit(s.got) === `${s.want.file}:${s.want.line}`).length; const placed = (l) => l.literals.filter((s) => s.got.hits.some((h) => h.file === s.want.file && h.line === s.want.line)).length; const I = L.incremental;
const bound = (side, commit) => { for (const [m, d] of Object.entries(side.modules)) { expect(d).toMatch(/^[0-9a-f]{64}$/); const at = commit && digestAt(commit, m); if (at) expect(at, m).toBe(d); } };

describe('a question about the source', () => {
  it('V5-18:241 every labeled symbol and text of the lab leads to the file and line that hold it', () => {
    expect(X.discovery.symbolOwner).toMatch(/file and line/); expect(L.symbols.length).toBeGreaterThanOrEqual(19); expect(right(L)).toBe(L.symbols.length); expect(placed(L)).toBe(L.literals.length); expect(L.absentSymbol.none).toBe(true); expect(L.absentLiteral.hits.every((h) => h.line === null)).toBe(true);
  });
  it('V5-18:307 precision and errors are counted on the labeled cases, and the misses of the earlier version are named', () => {
    expect(right(P)).toBeLessThan(P.symbols.length); expect(P.symbols.filter((s) => hit(s.got) !== `${s.want.file}:${s.want.line}`).map((s) => s.q)).toEqual(expect.arrayContaining(['Cart.total', 'Order.total'])); for (const k of ['prev', 'cand']) { const l = S.speed.precision[k]; expect(l.length).toBeGreaterThanOrEqual(30); for (const c of l) { expect(c).toHaveProperty('first'); expect(typeof c.ok).toBe('boolean'); } } expect(S.speed.precision.cand.filter((c) => c.ok).length).toBeGreaterThanOrEqual(S.speed.precision.prev.filter((c) => c.ok).length);
  });
  it('V5-18:041 the command line, the parser and the managed Skill meet in one answer', () => {
    const t = L.parser['src/cart.js'].find((s) => s.name === 'total'); expect(hit(L.symbols.find((s) => s.q === 'Cart.total').got)).toBe(`src/cart.js:${t.line}`); const named = L.skills.find((s) => s.skill === 'project-intelligence'); expect(named.names).toEqual(expect.arrayContaining(['refresh-index.mjs', 'query-index.mjs', 'resolve-context.mjs'])); expect(L.skillRun.query.hits[0].file).toBe('src/price.js'); expect(L.skillRun.context).toMatch(/2: export function priceWithTax/); expect(I.edit.refresh.out).toMatch(/completed/);
  });
  it('V5-18:253 V5-18:428 each answer keeps the candidate, the machine, the command and how it ended', () => {
    expect(R.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(R.candidate.sha256).toMatch(/^[0-9a-f]{64}$/); expect(R.host).toMatchObject({ os: expect.stringMatching(/Darwin/), node: expect.stringMatching(/^v22/) }); for (const s of [...L.symbols, ...L.literals]) { expect(s.got.command).toContain(s.q); expect(s.got.exit).toBe(0); expect(s.got.ms).toBeGreaterThan(0); }
  });
  it('V5-18:258 V5-18:410 the answers were given by the installed modules, not by a plan or a log', () => {
    expect(L.projectVersion).toBe(R.candidate.version); expect(P.projectVersion).toBe(R.comparator.version); bound(L, R.candidate.commit); expect(L.modules['index/query-index.mjs']).not.toBe(P.modules['index/query-index.mjs']); expect(R.boundaries.mode).toMatch(/installed commands are live observations/);
  });
  it('V5-18:259 V5-18:434 a model session and a repeated command are recorded as two kinds of observation', () => {
    for (const r of V.runs) { expect(r.session.mode).toBe('live-host'); expect(r.session.command).toMatch(/^claude -p/); expect(r.session.hostVersion).toBeTruthy(); } expect(V.replay.mode).toBe('controlled-replay'); expect(V.replay.got).not.toHaveProperty('session'); expect(hit(V.replay.got)).toBe(`${V.runs[0].want.file}:${V.runs[0].want.line}`);
  });
  it('V5-18:255 V5-18:278 V5-18:430 the callers and tests of a changed module are listed and run before the change is accepted', () => {
    expect(I.deps0).toEqual({ callers: 'src/cart.js, tests/price.test.js', tests: 'tests/price.test.js' }); const r = S.edit.cand.runner; expect(r.changed.plan['tests/cart.test.js'][1]).toMatch(/imports \(transitively\) src\/cart\.js/); expect(r.changed.verdict).toBe('PASS'); expect(r.broken).toMatchObject({ exit: 1, verdict: 'FAIL' }); expect(r.broken.counts.failed).toBe(2); expect(r.restored.candidate).toBe(r.base.candidate); expect(r.broken.candidate).not.toBe(r.base.candidate);
  });
});

describe('two worktrees with the same symbol', () => {
  it('V5-18:261 V5-18:500 each tree answers with its own line, and a result kept from the first is refused in the second', () => {
    expect([hit(W.a), hit(W.b)]).toEqual(['src/price.js:2', 'src/price.js:5']); expect(W.shas[0]).not.toBe(W.shas[1]); expect(W.staleInB.exit).toBe(1); expect(W.staleInB.out).toMatch(/Stale snapshot/); expect(W.bUntouched).toBe(true); expect(W.freshInB.exit).toBe(0); expect(W.bPatched).toBe(true); expect(W.aUntouched).toBe(true); expect(hit(W.afterEdit)).not.toBe(hit(W.b)); expect(hit(W.mainStill)).toBe(hit(W.a));
  });
  it('V5-18:276 the result of a tree keeps its bytes, its command and the version of the module that answered', () => {
    expect(W.freshInB.receipt.sha256.before).toBe(W.shas[1]); expect(W.freshInB.receipt.sha256.after).toMatch(/^[0-9a-f]{64}$/); expect(W.a.command).toMatch(/--symbol/); bound(L, R.candidate.commit); expect(L.modules).toHaveProperty(['index/lib/impact.mjs']);
  });
  it('V5-18:142 the one worktree claim of the mission decides who may write', () => {
    expect(W.claim.exit).toBe(0); expect(W.status).toMatch(/tree-a: bound \(claimed-by-session\)[\s\S]*tree-b: unbound/); expect(W.foreignClaim.exit).toBe(1); expect(W.foreignClaim.out).toMatch(/foreign-session/); expect(W.hookSibling.at(-1).decision).toBe('deny'); expect(W.hookOwn.every((h) => h.decision === null)).toBe(true);
  });
});

describe('an index that follows the source', () => {
  it('V5-18:281 an edit, a rename and a delete refresh only their own entries, and no old answer is left', () => {
    expect(I.edit.refresh.out).toMatch(/mode: incremental[\s\S]*parsed: 1\n/); expect(I.edit.refresh.out).toMatch(/reused: \d+/); expect(I.edit.unaffected).toBe(I.unaffected0); expect(I.removeSymbol.gone.none).toBe(true); expect(hit(I.rename.found)).toMatch(/^src\/purchase\.js:/); expect(I.rename.found.hits.every((h) => h.file !== 'src/order.js')).toBe(true); expect(I.delete.left.hits.map((h) => h.file)).toEqual(['src/b/open.js']); expect(I.sameAsFullRebuild).toBe(true);
  });
  it('V5-18:299 each refresh keeps its command, its end and what was asked afterwards', () => {
    for (const k of ['edit', 'removeSymbol', 'rename', 'newDependent', 'dropDependent', 'delete']) { expect(I[k].command, k).toMatch(/^refresh-index\.mjs --changed src\//); expect(I[k].refresh.exit, k).toBe(0); expect(I[k].refresh.ms).toBeGreaterThan(0); expect(I[k].refresh.out).toMatch(/completed/); }
  });
  it('V5-18:287 V5-18:364 cold build, incremental refresh and query were measured with time and memory beside the version before', () => {
    for (const k of ['prev-native', 'prev-js', 'cand-native', 'cand-js']) for (const op of ['cold', 'incremental', 'query']) { const l = S.speed.runs[k][op]; expect(l.length, k).toBeGreaterThanOrEqual(3); for (const s of l) { expect(s.exit).toBe(0); expect(s.cpuMs).toBeGreaterThan(0); expect(s.rssMb).toBeGreaterThan(20); expect(s.load).toBeGreaterThan(0); } } for (const k of ['prev-native', 'cand-native']) expect(med(S.speed.runs[k].incremental.map((s) => s.cpuMs))).toBeLessThan(med(S.speed.runs[k].cold.map((s) => s.cpuMs)));
  });
  it('V5-18:155 V5-18:094 walking the imports was chosen over a text search because it finds dependents the search misses, at a measured cost', () => {
    const { edit, shared } = S.speed.impact; for (const i of [edit, shared]) { expect(i.walkMs.length).toBeGreaterThanOrEqual(3); expect(i.grepMs.length).toBe(i.walkMs.length); expect(i.onlyWalk).toBeGreaterThan(50); expect(med(i.walkMs)).toBeGreaterThan(med(i.grepMs)); expect(i.walkTests).toBeGreaterThan(i.grepTests); }
  });
});

describe('the size of the source change', () => {
  const by = (s) => CHG.changes.find((c) => c.slice === s); const ok = known(CHG.baseCommit) && known(CHG.headCommit); const show = (c, f) => git('show', `${c}:${f}`).stdout; const importers = (c, f) => git('grep', '-lE', `(from|import\\()\\s*['"\`][^'"\`]*/${f.split('/').at(-1).replace('.', '\\.')}['"\`]`, c, '--', 'src', 'bin', 'template_project/.claude').stdout.trim().split('\n').filter(Boolean).map((l) => l.slice(l.indexOf(':') + 1)).sort(); const exported = (c, f) => [...show(c, f).matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map((m) => m[1]);
  const files = ['source-discovery', 'source-index'].flatMap((s) => by(s).files); const CORE = 'template_project/.claude/ukit/index/lib/index-core.mjs';
  it('V5-18:051 V5-18:234 no lookup module gained a caller or lost an exported name', () => {
    expect(files).toHaveLength(2); for (const f of files) { expect(git('ls-files', f).stdout.trim() || !known('HEAD')).toBeTruthy(); if (ok) { expect(importers(CHG.headCommit, f), f).toEqual(importers(CHG.baseCommit, f)); expect(exported(CHG.headCommit, f), f).toEqual(expect.arrayContaining(exported(CHG.baseCommit, f))); } }
  });
  it('V5-18:052 V5-18:460 the lookup diff is the two recorded files, and every changed module belongs to one recorded slice', () => {
    for (const s of ['source-discovery', 'source-index']) expect(by(s).scope).toMatch(/unchanged/); if (ok) expect(git('diff', '--name-only', CHG.baseCommit, CHG.headCommit, '--', 'src', 'bin', 'native', 'prebuilds', 'template_project').stdout.trim().split('\n').sort()).toEqual(CHG.changes.flatMap((c) => c.files).sort());
  });
  it('V5-18:112 the parser is the function it was', () => {
    const fn = (s) => { const i = s.indexOf('export function extractSymbols'); return s.slice(i, s.indexOf('\n}\n', i)); }; expect(by('source-index').scope).toMatch(/parser.*unchanged/); expect(L.parser['src/price.js']).toEqual(P.parser['src/price.js']); expect(L.parser['tools/report.py']).toEqual(P.parser['tools/report.py']); if (ok) { expect(fn(show(CHG.headCommit, CORE)).length).toBeGreaterThan(2000); expect(fn(show(CHG.headCommit, CORE))).toBe(fn(show(CHG.baseCommit, CORE))); }
  });
  it('V5-18:173 V5-18:174 the choice of the native program needed no change', () => {
    expect(CHG.notChanged.native.length).toBeGreaterThan(0); expect(S.speed.native.cand.sha).toBe(S.speed.native.prev.sha); expect(L.modules['index/lib/native.mjs']).toBe(P.modules['index/lib/native.mjs']); if (ok) expect(git('diff', '--name-only', CHG.baseCommit, CHG.headCommit, '--', ...CHG.notChanged.native).stdout).toBe('');
  });
});
