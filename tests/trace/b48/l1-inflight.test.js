// Lane 1: sessions that ask the native program the same question at the same moment get one answer. Real processes, the shipped
// planner, the built program behind a small script that writes down every run and holds the first one until the others wait.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { askTogether, askTogetherSync, untouchedSince } from '../../../template_project/.claude/ukit/index/uve-inflight.mjs';
import { getNativeCapabilities } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { BASIC, makeProject, universeOf } from '../../helpers/uveFixture.mjs';
import { deliverBinary, resolveHostBinary } from '../../native/helpers/hostBinary.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN = resolveHostBinary(); const able = process.platform !== 'win32' && (await getNativeCapabilities({ env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: BIN ?? 'none' } })).includes('select');
const open = []; let kit;
const temp = (n) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), n))); open.push(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const nap = (ms) => new Promise((r) => { setTimeout(r, ms); });
async function until(f, what) { for (let i = 0; i < 400; i += 1) { if (f()) return; await nap(25); } throw new Error(`waited in vain: ${what}`); }
beforeAll(() => { kit = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-kit-'))); fs.cpSync(path.join(REPO, 'template_project/.claude/ukit'), path.join(kit, '.claude/ukit'), { recursive: true }); });
afterEach(() => { while (open.length) open.pop()(); });
afterAll(() => fs.rmSync(kit, { recursive: true, force: true }));

// One session: plans the change and prints what it decided.
const SESSION = `import fs from 'node:fs'; const [kit, root, universe, index] = process.argv.slice(1);
const { planWithUve } = await import('file://' + kit + '/.claude/ukit/index/uve.mjs');
const p = await planWithUve({ root, universe: JSON.parse(universe), changed: ['src/leaf.js'], index: JSON.parse(fs.readFileSync(index, 'utf8')), lastEnv: null, runner: { name: 'vitest', version: '3.0.0' }, semanticEnabled: false });
console.log(JSON.stringify({ files: p.files, order: p.order, native: p.native.backend, authority: p.authority, selector: p.selector }));`;
function project() {
  const p = makeProject({ 'package.json': '{"type":"module"}\n', ...BASIC }); open.push(() => p.cleanup()); const dir = temp('uve-two-'); const home = path.join(dir, 'home'); fs.mkdirSync(path.join(home, '.ukit'), { recursive: true });
  fs.writeFileSync(path.join(home, '.ukit/uve-integrity.key'), 'ab'.repeat(32)); // there since the first recorded pass; one made meanwhile is a change like any other
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(p.index())); const log = path.join(dir, 'runs'); const hold = path.join(dir, 'hold'); fs.writeFileSync(log, '');
  // The program reads its request first, notes the operation, and while the file "hold-<op>" is there it does not answer.
  const bin = path.join(dir, 'program'); fs.writeFileSync(bin, `#!/bin/sh
IFS= read -r line
op=other
case "$line" in *'"op":"select"'*) op=select;; *'"op":"impact"'*) op=impact;; esac
echo "$op" >> '${log}'
while [ -e '${hold}-'"$op" ]; do sleep 0.02; done
printf '%s\\n' "$line" | '${BIN}'
`, { mode: 0o755 }); deliverBinary(path.join(kit, '.claude/ukit'), bin);
  const root = fs.realpathSync(p.root); const store = path.join(root, '.ukit/storage/uve/inflight');
  const session = () => new Promise((done, fail) => { const c = spawn(process.execPath, ['--input-type=module', '-e', SESSION, kit, root, JSON.stringify(universeOf(root)), path.join(dir, 'index.json')], { timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: bin } }); let out = ''; let err = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { err += d; }); c.on('error', fail); c.on('close', () => { try { done(JSON.parse(out)); } catch { fail(new Error(err || out)); } }); });
  const waiting = () => { try { return fs.readdirSync(store).filter((n) => !n.endsWith('.gone')).flatMap((n) => fs.readdirSync(path.join(store, n))).filter((n) => n.startsWith('wait-')).length; } catch { return 0; } };
  return { root, store, session, waiting, runs: (op) => fs.readFileSync(log, 'utf8').split('\n').filter((l) => l === op).length, hold: (op) => fs.writeFileSync(`${hold}-${op}`, ''), release: (op) => fs.rmSync(`${hold}-${op}`) };
}

describe.skipIf(!able)('two sessions that plan the same change at the same time', () => {
  for (const op of ['impact', 'select']) {
    it(`UVE:556 the ${op} question of both is asked once, and both get the plan that a session alone gets`, async () => {
      const p = project(); const alone = await p.session(); await nap(100); const before = p.runs(op); expect(before).toBe(1);
      p.hold(op); const first = p.session(); await until(() => p.runs(op) === before + 1, 'first run'); const second = p.session(); await until(() => p.waiting() === 1, 'second waits'); p.release(op);
      const [a, b] = await Promise.all([first, second]); expect(p.runs(op)).toBe(before + 1);
      const plain = ({ selector, ...r }) => r; expect(plain(a)).toEqual(plain(alone)); expect(plain(b)).toEqual(plain(alone)); expect(alone.native).toBe('native'); expect(alone.selector.backend).toBe('native');
      if (op === 'select') expect([a, b].filter((r) => r.selector.sharedWith)).toHaveLength(1);
      expect(fs.readdirSync(p.store)).toEqual([]); // nothing is kept for later: asked again, the program runs again
      await p.session(); expect(p.runs(op)).toBe(before + 2);
    }, 60_000);
  }
  it('UVE:556 a session that comes after a file was edited does not take the answer about the old contents', async () => {
    const p = project(); await p.session(); await nap(100); const before = p.runs('impact');
    p.hold('impact'); const first = p.session(); await until(() => p.runs('impact') === before + 1, 'first run'); await nap(100);
    fs.appendFileSync(path.join(p.root, 'src/other.js'), '// edited meanwhile\n'); const second = p.session(); await until(() => p.waiting() === 1, 'second waits'); p.release('impact');
    await Promise.all([first, second]); expect(p.runs('impact')).toBe(before + 2);
  }, 60_000);
});

describe('an answer is taken from another session only when it is surely the same', () => {
  const opts = (dir, more = {}) => ({ dir, key: 'k', sign: (r) => `s-${r.token}`, valid: (r) => r.integrity === `s-${r.token}`, untouched: () => true, share: () => true, waitMs: 2000, ...more });
  const slow = (calls, value = 'answer') => async () => { calls.push(1); await nap(120); return value; };
  const both = async (dir, one = {}, two = one) => { const calls = []; const got = await Promise.all([askTogether(opts(dir, one), slow(calls)), askTogether(opts(dir, two), slow(calls))]); return { runs: calls.length, joined: got.filter((g) => g.joined).length, values: got.map((g) => g.value), left: fs.readdirSync(dir) }; };
  it('UVE:556 same question: one run; another question, a touched file, a foreign signature or an answer that is no answer: two', async () => {
    expect(await both(temp('in-'))).toEqual({ runs: 1, joined: 1, values: ['answer', 'answer'], left: [] });
    for (const [one, two] of [[{}, { key: 'other' }], [{ untouched: () => false }], [{ sign: () => 'forged' }], [{ share: () => false }], [{ key: null }]]) expect(await both(temp('in-'), one, two)).toEqual({ runs: 2, joined: 0, values: ['answer', 'answer'], left: [] });
  });
  it('UVE:556 a leader that fails, died or does not finish holds nobody back', async () => {
    const dir = temp('in-'); const calls = []; const broken = askTogether(opts(dir), async () => { await nap(80); throw new Error('no'); }).catch((e) => e.message);
    const next = askTogether(opts(dir), slow(calls)); expect(await broken).toBe('no'); expect(await next).toEqual({ value: 'answer', joined: false });
    const left = (pid) => { fs.mkdirSync(path.join(dir, 'k')); fs.writeFileSync(path.join(dir, 'k/owner'), JSON.stringify({ pid, token: 't' })); };
    left(2 ** 30); expect(askTogetherSync(opts(dir), () => 1)).toEqual({ value: 1, joined: false }); expect(fs.readdirSync(dir)).toEqual([]);
    left(process.pid); const t = Date.now(); expect(askTogetherSync(opts(dir, { waitMs: 60 }), () => 2)).toEqual({ value: 2, joined: false }); expect(Date.now() - t).toBeGreaterThanOrEqual(60);
    const old = new Date(Date.now() - 120_000); fs.utimesSync(path.join(dir, 'k'), old, old); expect(askTogetherSync(opts(dir, { key: 'z' }), () => 3).value).toBe(3); expect(fs.readdirSync(dir)).toEqual([]);
  });
  it('UVE:556 a store that cannot be written costs only the sharing', () => {
    const dir = temp('in-'); fs.writeFileSync(path.join(dir, 'file'), ''); expect(askTogetherSync(opts(path.join(dir, 'file')), () => 4)).toEqual({ value: 4, joined: false });
  });
  it('UVE:556 a changed, removed, added or replaced file is noticed, also when its time was set back', async () => {
    const dir = temp('in-'); fs.mkdirSync(path.join(dir, 'a/b'), { recursive: true }); const f = path.join(dir, 'a/b/f'); fs.writeFileSync(f, '1'); const list = ['a/b/f', 'a/b/later'];
    const mark = () => { const m = path.join(temp('in-'), 'm'); fs.writeFileSync(m, ''); return fs.statSync(m).mtimeMs; };
    const calm = async () => { await nap(60); const since = mark(); expect(untouchedSince(dir, list, since)).toBe(true); await nap(5); return since; };
    let s = await calm(); const was = fs.statSync(f); fs.writeFileSync(f, '2'); fs.utimesSync(f, was.atime, was.mtime); expect(untouchedSince(dir, list, s)).toBe(false);
    s = await calm(); fs.writeFileSync(path.join(dir, 'a/b/later'), ''); expect(untouchedSince(dir, list, s)).toBe(false);
    s = await calm(); fs.rmSync(path.join(dir, 'a/b/later')); expect(untouchedSince(dir, list, s)).toBe(false);
    fs.mkdirSync(path.join(dir, 'c/b'), { recursive: true }); fs.writeFileSync(path.join(dir, 'c/b/f'), 'other'); s = await calm();
    fs.renameSync(path.join(dir, 'a'), path.join(dir, 'x')); fs.renameSync(path.join(dir, 'c'), path.join(dir, 'a')); expect(untouchedSince(dir, list, s)).toBe(false);
    await nap(60); fs.symlinkSync(f, path.join(dir, 'link')); await nap(60); expect(untouchedSince(dir, ['link'], mark())).toBe(false);
  });
});
