// @test-size heavy
// b48 lane 5: the inventory of who uses a rule (command, runtime module, hook, host adapter, generated asset, test), as an
// installed UKit keeps it in its index: who may write it, when it is ready, what a failure leaves, and whose work is open.
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkBase, packPrefix, readJson, REPO, write } from './l5-installed.js';
import { observe, shop, USERS } from './l5-inventory.js';

let base; let prefix;
beforeAll(() => { base = mkBase('inv'); prefix = packPrefix(base); }, 240_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const LATE = "import { checkRule } from './rules.js';\nexport const late = checkRule(9);\n";
const WITH_LATE = [...USERS, 'src/late.js'].sort();
const until = async (ok, ms = 60_000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) throw new Error('condition not reached'); await new Promise((r) => { setTimeout(r, 25); }); } };
/** A real installed refresh, held just before it publishes its generation; `go()` lets it finish. */
async function heldRefresh(s, name) {
  const at = path.join(base, `${name}-at`); const go = path.join(base, `${name}-go`);
  const hook = write(base, 'pause.mjs', `import fs from 'node:fs'; import fsp from 'node:fs/promises'; import { syncBuiltinESMExports } from 'node:module';
const real = fsp.rename; fsp.rename = async (a, b) => { if (/index[\\\\/]meta\\.json$/.test(String(b))) { fs.writeFileSync(process.env.L5_AT, ''); while (!fs.existsSync(process.env.L5_GO)) await new Promise((r) => setTimeout(r, 20)); } return real(a, b); };
syncBuiltinESMExports();\n`);
  const child = spawn(process.execPath, ['--import', pathToFileURL(hook).href, '.claude/ukit/index/refresh-index.mjs'], { cwd: s.root, env: { ...s.env, L5_AT: at, L5_GO: go }, stdio: ['ignore', 'pipe', 'pipe'] });
  let said = ''; for (const o of [child.stdout, child.stderr]) o.on('data', (d) => { said += d; });
  let end = null; const ended = new Promise((r) => { child.on('close', (code, signal) => { end = { code, signal }; r(end); }); });
  try { await until(() => fs.existsSync(at) || end); if (!fs.existsSync(at)) throw new Error('the refresh ended before it published'); }
  catch (e) { child.kill('SIGKILL'); throw new Error(`${e.message}: ${JSON.stringify(end)} ${said.slice(-1500)}`); }
  return { pid: child.pid, go: () => { fs.writeFileSync(go, ''); return ended; }, kill: () => { child.kill('SIGKILL'); return ended; } };
}
const LOCK = '.cache/index/index-build.lock';

describe('b48 l5: inventory of callers and owners in an installed project', () => {
  it('V5-13:053 the index build is the one producer of the inventory, and every diagnostic names the generation or artifact it speaks about', () => {
    const s = shop(base, prefix, 'producer'); s.query('checkRule'); const first = s.meta().generatedAt;
    expect(s.users()).toEqual(USERS); expect(s.query('--symbol', 'checkRule').out).toMatch(/source: index\n1\. checkRule src\/rules\.js:1 /);
    write(s.root, 'src/late.js', LATE); const told = s.callers();
    expect(told.out).toContain(`stale index refreshed (last=${first})`); expect(s.meta().generatedAt).not.toBe(first); expect(s.users()).toEqual(WITH_LATE);
    // another writer puts a caller that is none into the inventory: the next refresh refuses that artifact by name and builds its own
    const file = s.at('.cache/index/imports.json'); const forged = readJson(file); const n = forged.items.length;
    forged.items.push({ ...forged.items.find((i) => i.from === 'src/late.js'), from: 'src/rules.js' }); fs.writeFileSync(file, JSON.stringify(forged));
    fs.appendFileSync(s.at('src/late.js'), '// touched\n'); const refused = s.ix('refresh-index', '--changed', 'src/late.js');
    expect(refused.code).toBe(0); expect(refused.out + refused.err).toContain(`artifact-item-counts-mismatch (imports.json: recorded ${n}, actual ${n + 1})`);
    expect(s.users()).toEqual(WITH_LATE);
  }, 120_000);

  it('V5-13:055 the inventory is ready when the path policy, the sources and the build state all say so, and each one is visible when it does not', async () => {
    const s = shop(base, prefix, 'ready'); s.query('checkRule'); const ready = () => { const r = s.query('--symbol', 'checkRule'); return [r.code, /stale index refreshed/.test(r.out), /WARNING/.test(r.err)]; };
    expect([ready(), s.users()]).toEqual([[0, false, false], USERS]);
    // policy: installed packages and build output are not callers, and do not make the inventory unready
    for (const f of ['node_modules/k/index.js', 'dist/x.js']) write(s.root, f, LATE.replace('./rules.js', '../src/rules.js'));
    expect(spawnSync('git', ['add', '-f', 'dist/x.js'], { cwd: s.root }).status).toBe(0); expect(ready()).toEqual([0, false, false]); expect(s.ix('refresh-index', '--force').code).toBe(0); expect(s.users()).toEqual(USERS);
    // source: one more caller makes it unready; the lookup says so, and is ready again afterwards
    write(s.root, 'src/late.js', LATE); expect(ready()).toEqual([0, true, false]); expect(ready()).toEqual([0, false, false]); expect(s.users()).toEqual(WITH_LATE);
    // execution: while a build is open the previous generation is served, and named as such
    const served = s.meta().generatedAt; fs.appendFileSync(s.at('src/late.js'), '// touched\n'); const build = await heldRefresh(s, 'ready');
    try { const r = s.query('--symbol', 'checkRule'); expect(r.err).toContain(`index refresh still pending (build lock held) — serving stale prior generation (last=${served})`); expect(r.out).toContain('1. checkRule src/rules.js:1 '); } finally { expect(await build.go()).toEqual({ code: 0, signal: null }); }
    expect(ready()).toEqual([0, false, false]); expect(s.meta().generatedAt).not.toBe(served);
  }, 180_000);

  it('V5-13:057 a lost, cut short or unwritable inventory: the first two are built again before the answer, the last is answered from the sources and says so', () => {
    const s = shop(base, prefix, 'recover'); s.query('checkRule'); const whole = s.callers().out; expect(whole).toContain('callers: adapters/codex.js, bin/tool.js');
    const cut = (...names) => () => { for (const f of names) fs.truncateSync(s.at(`.cache/index/${f}`), 40); };
    const cases = [['lost', () => fs.rmSync(s.at('.cache/index'), { recursive: true }), 'no previous cache timestamp'], ['imports', cut('imports.json'), 'last='], ['edges', cut('edit-graph.json'), 'last='], ['symbols', cut('files.json', 'symbols.json'), 'last=']];
    for (const [name, breakIt, why] of cases) {
      breakIt(); const r = s.callers(); expect(r.code, name).toBe(0); expect(r.out, name).toContain(`stale index refreshed (${why}`);
      expect(r.out.slice(r.out.indexOf('[ukit:context]\n')), name).toBe(whole); expect(s.users(), name).toEqual(USERS); expect(s.callers().out, name).toBe(whole);
    }
    fs.rmSync(s.at('.cache'), { recursive: true }); fs.writeFileSync(s.at('.cache'), 'in the way'); const r = s.query('checkRule');
    expect(r.code).toBe(0); expect(r.out).toContain('index unavailable — source: fallback-search'); expect(r.out).not.toContain('source: index\n');
    const named = [...r.out.matchAll(/^\d+\. (\S+):\d+ \(reason=fallback-search\)$/gm)].map((m) => m[1]); expect(named).toEqual(expect.arrayContaining(['adapters/codex.js', 'bin/tool.js'])); for (const f of named) { const text = fs.readFileSync(s.at(f), 'utf8'); expect(text, f).toMatch(/check/i); expect(text, f).toMatch(/rule/i); }
    fs.rmSync(s.at('.cache')); expect(s.callers().out).toContain('no previous cache timestamp'); expect(s.callers().out).toBe(whole); // exact recovery condition: the obstacle is gone
  }, 180_000);

  it('V5-13:058 the same questions and failures get the answers published 5.2.83 gave, except the cut short index, which 5.2.83 answered wrongly', () => {
    const before = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-inventory-5.2.83.json')); expect(before.version).toBe('5.2.83');
    // Since 5.2.83 an answer the index cannot confirm is followed by places found in the text, labelled as such. An answer read from the index also names
    // its snapshot (V5-18:344). These two are the only additions.
    const SEARCHED = /\nsource: text-search \(not an index entry\)((?:\n\d+\. \S+:\d+ needs-confirmation: true)+)$/; const searched = [];
    const SNAPSHOT = /\nsnapshot: [\w-]{12} \(index built [\dT:.-]+Z\)(?=\n|$)/; const named = [];
    const now = Object.fromEntries(Object.entries(observe(base, prefix)).map(([f, qs]) => [f, Object.fromEntries(Object.entries(qs).map(([q, r]) => [q, { ...r, out: r.out.replace(SNAPSHOT, () => { named.push(`${f}: ${q}`); return ''; }).replace(SEARCHED, () => { searched.push(`${f}: ${q}`); return ''; }) }]))]));
    expect(named).toContain('intact: symbol'); expect(named.filter((x) => x.endsWith('callers'))).toEqual([]);
    expect(searched).toContain('rule deleted: symbol'); expect(searched.filter((x) => /unknown|nothing|callers/.test(x))).toEqual([]);
    const { 'index cut short': torn, ...same } = now; const { 'index cut short': tornBefore, ...sameBefore } = before.observed;
    expect(Object.keys(same)).toHaveLength(6); expect(same).toEqual(sameBefore);
    expect(tornBefore.symbol.out).toBe('[ukit:index:symbol] no matches'); expect(tornBefore.callers.out).not.toContain('callers:');
    const body = (o) => Object.fromEntries(Object.entries(o).map(([k, r]) => [k, { ...r, out: r.out.replace(/^.*stale index refreshed.*\n/, '') }])); expect(body(torn)).toEqual(body(now.intact));
  }, 240_000);

  it('V5-13:060 an open refresh of the inventory is recorded under the process that runs it; a second lookup neither takes it over nor hides that it gave up', async () => {
    const s = shop(base, prefix, 'open'); s.query('checkRule'); const served = s.meta().generatedAt; write(s.root, 'src/late.js', LATE);
    const owner = () => readJson(s.at(`${LOCK}/owner`)); const build = await heldRefresh(s, 'open'); const mine = owner(); let done;
    try {
      expect(mine).toMatchObject({ pid: build.pid, token: expect.stringMatching(new RegExp(`^${build.pid}-`)) });
      expect(s.query('--symbol', 'checkRule').err).toContain('build lock held'); expect(owner()).toEqual(mine); // still the first one's work
      const drops = fs.readFileSync(s.at('.cache/index/index-build.lock-drops.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
      expect(drops).toEqual([expect.objectContaining({ file: 'index-build', reason: 'lock-wait-expired' })]); expect(drops[0].pid).not.toBe(build.pid); expect(s.meta().generatedAt).toBe(served);
    } finally { done = await build.go(); }
    expect(done).toEqual({ code: 0, signal: null }); expect(fs.existsSync(s.at(LOCK))).toBe(false); expect(s.meta().generatedAt).not.toBe(served); expect(s.users()).toEqual(WITH_LATE); // accepted from its owner
    // the owner dies in the middle: its record still names it, and only then does the next lookup do the work itself
    fs.appendFileSync(s.at('src/late.js'), '// touched\n'); const last = s.meta().generatedAt; const lost = await heldRefresh(s, 'lost'); await lost.kill(); expect(owner().pid).toBe(lost.pid); expect(s.meta().generatedAt).toBe(last);
    const next = s.query('--symbol', 'checkRule'); expect(next.out).toContain(`stale index refreshed (last=${last})`); expect(next.err).not.toContain('WARNING'); expect(fs.existsSync(s.at(LOCK))).toBe(false); expect(s.meta().generatedAt).not.toBe(last);
  }, 180_000);
});
