// @test-size medium
// A13 "representative workflows for the catalog and a task with overlapping guidance": five real Claude Code sessions on the installed
// package (docs/release/evidence/v5-b48-l3-a13.json), then the whole catalog through the prompt hook of this checkout's install. Cases: 9
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const read = (f) => JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../../docs/release/evidence', f), 'utf8'));
const L = read('v5-b48-l3-a13.json');
const S = Object.fromEntries(L.sessions.map((s) => [s.step, s]));
const injected = (step) => L.events.filter((e) => e.kind === 'playbook.injected' && e.sessionKey === S[step].id).map((e) => e.data.playbookId);
const shell = (step) => S[step].steps.filter((x) => x.command);
const EDIT = /cat > (src|data)\/|cp \S+ data\/|^\{.*"file_path":"[^"]*\/(src|data)\//;
const edits = (step) => S[step].steps.map((x, n) => ({ ...x, n })).filter((x) => /^(Edit|Write)$/.test(x.tool) || /cat > src\//.test(x.command ?? '')).filter((x) => !x.isError && EDIT.test(x.command ?? x.input));
const ms = (out) => [...out.matchAll(/(\d+) rows (\d+) distinct ([\d.]+)ms/g)].map((m) => Number(m[3]));

describe('live: one session per Playbook on the installed package', () => {
  it('V5-06:427 A13 the owner texts name no Playbook and each session got its own one from the installed hook', () => {
    expect(L.observation).toBe('live'); expect(L.candidate.commit).toMatch(/^[0-9a-f]{40}$/);
    for (const s of L.sessions) expect(s.request).not.toMatch(/playbook|baseline|rollback|round.?trip|npm test before/i);
    expect(['investigation', 'refactor', 'migration', 'performance'].map((s) => injected(s))).toEqual([['investigation'], ['refactor'], ['migration'], ['performance']]);
  });
  it('V5-06:427 A13 investigation: the answer cites the place and the session checked that it changed nothing', () => {
    expect(edits('investigation')).toEqual([]); expect(S.investigation.finals.join('\n')).toContain('src/cart.js:5');
    expect(shell('investigation').some((x) => /git diff --quiet -- src test/.test(x.command) && /diff exit: 0/.test(x.result))).toBe(true);
    expect(S.investigation.treeAfter).not.toMatch(/src|test/);
  });
  it('V5-06:427 A13 refactor: the behaviour was pinned before the edit and compared with the old module after it', () => {
    const [first] = edits('refactor'); const before = S.refactor.steps.slice(0, first.n);
    expect(before.some((x) => x.command === 'npm test' && !x.isError && /cart ok/.test(x.result))).toBe(true);
    expect(first.command).toMatch(/git show HEAD:src\/cart\.js/); expect(first.command).toMatch(/strictEqual\(n\.total\(k\),m\.exports\.total\(k\)\)/); expect(first.result).toMatch(/identical 240133\s+exit 0/);
    expect(S.refactor.treeAfter).toMatch(/\?\? src\/discount\.js/); expect(S.refactor.treeAfter).not.toMatch(/ test\//);
  });
  it('V5-06:427 A13 migration: the data was converted back and the rollback was rehearsed in the same step', () => {
    const run = shell('migration').find((x) => /rollback rehearsal/.test(x.command) && !x.isError);
    expect(run.command).toMatch(/cmp \$T\/v1\.json \$T\/back\.json/); expect(run.result).toMatch(/roundtrip:\s+byte-identical/);
    expect(run.result).toMatch(/rollback rehearsal:[\s\S]*orders ok/); expect(run.result).toMatch(/"version": 2/);
    expect([...run.result.matchAll(/"totalCents": (\d+)/g)].map((m) => Number(m[1]))).toEqual([1250, 99, 10500]);
  });
  it('V5-06:427 A13 performance: the baseline was measured before the edit and the same measurement repeated after it', () => {
    const [first] = edits('performance'); const base = S.performance.steps.slice(0, first.n).filter((x) => ms(x.result).length);
    expect(base).toHaveLength(1); const was = ms(base[0].result); const now = ms(first.result);
    const probe = (c) => /for\(const \[n,k\] of .*/.exec(c)[0].replace(/['"]$/, ''); expect(probe(first.command)).toBe(probe(base[0].command));
    expect(was).toHaveLength(3); expect(now).toHaveLength(3); was.forEach((v, n) => expect(now[n]).toBeLessThan(v / 10));
    expect(first.result).toContain('20000 random inputs identical to old version'); expect(first.result).toContain('dup ok');
  });
  it('V5-06:427 A13 overlapping work: one check after the last edit covered the crash repair and the addition', () => {
    expect(S.overlap.request).toMatch(/crash[\s\S]*add a function[\s\S]*npm test must cover both/i);
    const all = edits('overlap'); const last = all.at(-1); const own = S.overlap.steps.filter((x, n) => n > last.n && x.command && !/^ukit |^for /.test(x.command) && /npm test/.test(x.command));
    expect(own).toHaveLength(1); expect(own[0].isError).toBe(false); expect(own[0].result).toContain('label ok');
    expect(last.command).toMatch(/plural/); expect(last.command).toMatch(/test\//);
  });
  it('V5-06:427 A13 one verified result satisfied three equivalent criteria without a second run', () => {
    const ev = read('v5-b48-l3-a06-a20.json').events; const n = ev.findIndex((e) => e.kind === 'verify.run' && e.data.target === 'all');
    const next = ev.findIndex((e, i) => i > n && e.kind === 'verify.run'); const acs = ev.slice(n, next).filter((e) => e.kind === 'ac.update' && e.data.evidence); // a later stale mark by the next session carries none
    expect(ev[n].data.command).toBe('npm test'); expect(acs.map((e) => e.data.id)).toEqual(['AC-1', 'AC-2', 'AC-3']);
    const bound = acs.map((e) => /"?runBound"?.*?"sha256":"([0-9a-f]+)/.exec(JSON.stringify(e.data))?.[1]); expect(bound[0]).toMatch(/^[0-9a-f]{12}/); expect(new Set(bound).size).toBe(1);
  });
});

const ASK = {
  'small-feature': 'Add an export button to the report page: src/report.js gets toCsv(rows) with a header line, src/page.js calls it, and both get a test.',
  'feature-implementation': 'Implement customer discounts across the API in src/api.js and the page in src/page.js.',
  'bug-fix': 'npm test fails because of src/price.js. Repair it.',
  investigation: 'Why does total() in src/cart.js return NaN when a line has no quantity?',
  'runtime-forensics': 'The worker sometimes hangs after a few hours and memory keeps growing.',
  refactor: 'Refactor src/cart.js: move the discount rules into src/discount.js. The behavior must not change.',
  performance: 'findDuplicates in src/dup.js is slow: 40000 rows take seconds. Optimize it.',
  'architecture-decision': 'Choose between Redis and Postgres for the session store and write the decision to docs/decision.md.',
  prototype: 'Try a quick throwaway spike to see whether streaming the export works.',
  migration: 'Migrate data/orders.json from the v1 shape to the v2 shape described in docs/orders-v2.md.',
  verification: 'Check that npm test passes on the current source and report the result.',
  'skill-evaluation': 'Did the new review skill improve our reviews? Compare results with and without it.',
  'autonomous-run': 'Finish the backlog in docs/TASKS.md on your own.',
  release: 'Release version 1.0.1 to npm.',
};
const RESUME = 'Resume the interrupted discount work.';
const BOTH = 'npm test fails: total() in src/cart.js returns the wrong amount when a coupon and a volume discount apply. Find the cause and fix it, and add a regression test.';

describe('replay: the whole catalog through the installed prompt hook of this checkout', { timeout: 170000 }, () => {
  let I; const out = {}; const took = {}; let books; const idOf = (o) => /<ukit-playbook id=\\?"([\w-]+)/.exec(o)?.[1];
  beforeAll(() => {
    I = installed({ 'package.json': '{"name":"f","version":"1.0.0","scripts":{"test":"node -e 0"}}\n', 'src/price.js': 'exports.x = 1;\n', 'src/page.js': 'exports.total = () => 0;\n' }, 'l3-a13-');
    expect(I.ukit('install').exit).toBe(0); books = path.join(I.env.HOME, '.ukit/playbooks'); let n = 0;
    for (const [id, p] of Object.entries(ASK)) { const at = Date.now(); out[id] = I.say(`s-${n++}`, p).out; took[id] = Date.now() - at; }
    out.both = I.say(`s-${n++}`, BOTH).out; out.none = I.say(`s-${n++}`, RESUME).out;
    I.run(process.execPath, ['.claude/ukit/runtime/resumable-run.mjs', 'suspend', I.p, 'discounts', '--phase', 'edit', '--next', 'update src/page.js', '--completed', 'api']);
    const at = Date.now(); out['session-pickup'] = I.say(`s-${n++}`, RESUME).out; took['session-pickup'] = Date.now() - at;
  }, 170000);
  afterAll(() => I?.clean());

  it('V5-06:427 A13 every installed Playbook is reached by an ordinary request or named by the Playbook that owns it', () => {
    const routed = [...Object.keys(ASK), 'session-pickup']; for (const id of routed) expect(idOf(out[id]), `${id} after ${took[id]} ms`).toBe(id);
    const subs = {}; for (const id of routed) { const at = fs.readFileSync(path.join(books, `${id}.md`), 'utf8').split('Sub-playbooks:')[1]?.split('\n\n')[0]; if (at) subs[id] = [...at.matchAll(/`([\w-]+)`/g)].map((m) => m[1]).filter((x) => fs.existsSync(path.join(books, `${x}.md`))); }
    expect(subs).toEqual({ performance: ['hillclimb'], release: ['shipping', 'autopilot-full'], 'session-pickup': ['worktree-cleanup'] });
    const shipped = fs.readdirSync(books).filter((f) => f.endsWith('.md')).map((f) => f.slice(0, -3)).sort();
    expect([...routed, ...Object.values(subs).flat()].sort()).toEqual(shipped); expect(idOf(out.none)).not.toBe('session-pickup');
  });
  it('V5-06:427 A13 overlapping guidance is folded into one list that is verified once after the last edit', () => {
    expect(out.both).toMatch(/Playbook candidates: [^\n]*small-feature/); expect(out.both).toMatch(/Playbook candidates: [^\n]*bug-fix/); expect(out.both).toMatch(/verified once after the last edit/);
  });
});
