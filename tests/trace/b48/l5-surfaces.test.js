// @test-size heavy
// b48 lane 5: the six surfaces an installed UKit acts through (command, runtime, hook, host adapter, generated asset, test
// run), each driven from the packed product in a disposable project: with the intended fixture and policy, damaged and
// recovered, and with its input or capability changed between the decision and the execution.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { batches, commitAll, hostless, linkDeps, mkBase, packPrefix, project, readJson, suiteFiles, ukit, write } from './l5-installed.js';

const FILES = {
  ...suiteFiles({ one: { cases: 1 }, two: { cases: 1 } }),
  'src/price.js': 'export const price = (p) => p;\n', 'src/cart.js': "import { price } from './price.js';\nexport const total = (l) => l.map(price);\n",
  'tests/price.check.mjs': "import { price } from '../src/price.js';\nprocess.exit(price(2) === 2 ? 0 : 1);\n",
};
const CHECK = 'node tests/price.check.mjs';
const SECRET = '.env.local'; // classified by name; no such file is ever written
const GUARD = '.claude/hooks/sensitive-data-guard.mjs'; const BRIDGE = '.omp/hooks/pre/ukit-bridge.js';
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('surf'); prefix = packPrefix(base); seed = project(base, 'seed', FILES, prefix); linkDeps(seed); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

function app() {
  const root = path.join(base, `a${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true });
  const at = (rel) => path.join(root, rel); const read = (rel) => fs.readFileSync(at(rel), 'utf8');
  const env = { ...hostless(), HOME: prefix.env.HOME, CODEX_HOME: prefix.env.CODEX_HOME, CLAUDE_PROJECT_DIR: root };
  const node = (...args) => { const r = spawnSync(process.execPath, args, { cwd: root, env, encoding: 'utf8', timeout: 120_000 }); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const cli = (...args) => { const r = ukit(prefix, root, args); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  /** A tool call through the exact commands the installed settings.json wires for it. */
  const claude = (tool_name, tool_input) => {
    const runs = readJson(at('.claude/settings.json')).hooks.PreToolUse.filter((m) => !m.matcher || new RegExp(`^(?:${m.matcher})$`).test(tool_name)).flatMap((m) => m.hooks)
      .map((h) => spawnSync(h.command, { cwd: root, env, shell: true, encoding: 'utf8', timeout: 60_000, input: JSON.stringify({ hook_event_name: 'PreToolUse', session_id: 's1', cwd: root, tool_name, tool_input }) }));
    expect(runs.length).toBeGreaterThan(0);
    return { blocked: runs.some((r) => r.status === 2 || /"permissionDecision":"deny"/.test(r.stdout)), out: runs.map((r) => `${r.stdout}${r.stderr}`).join('') };
  };
  /** The same call as omp makes it: the installed bridge, loaded in a new process with omp's own event shape. */
  const omp = (toolName, input) => {
    const r = node('--input-type=module', '-e', `import { spawnSync } from 'node:child_process';
const on = {}; const m = await import(${JSON.stringify(`file://${at(BRIDGE)}`)});
m.default({ on: (e, f) => { on[e] = f; }, sendMessage() {}, exec: async (c, a, o) => { const r = spawnSync(c, a, { cwd: o?.cwd, encoding: 'utf8' }); return { stdout: r.stdout, stderr: r.stderr, code: r.status }; } });
const v = await on.tool_call({ toolName: '${toolName}', toolCallId: 'c1', input: ${JSON.stringify(input)} }, { cwd: ${JSON.stringify(root)}, sessionManager: { getSessionId: () => 's1' } });
console.log('VERDICT ' + JSON.stringify(v ?? { block: false })); process.exit(0);`);
    const verdict = /VERDICT (.*)/.exec(r.out)?.[1]; return { loaded: Boolean(verdict), blocked: verdict ? JSON.parse(verdict).block : null, out: r.out };
  };
  const install = () => { const r = cli('install'); expect(r.code, r.out).toBe(0); return r.out; };
  const query = (q) => node('.claude/ukit/index/query-index.mjs', q).out;
  const run = (...args) => batches(root, ['run', ...args], env);
  const close = () => JSON.parse(cli('mission', 'close-check', '--json').out);
  const prove = () => cli('mission', 'verify', 'all', 'test', CHECK, '--run', '--files', 'src/price.js').code;
  return { root, at, read, node, cli, claude, omp, install, query, run, close, prove };
}

describe('b48 l5: the six surfaces of an installed UKit', () => {
  it('V5-13:248 command, runtime, hook, host adapters, generated asset and test run each act on the fixture under its policy', () => {
    const a = app();
    // command: the same guard answers by the owner's current word
    a.cli('mission', 'capture', 'Fix the price in src/price.js.'); expect(a.cli('mission', 'guard', 'git', 'commit', '-m', 'x').code).toBe(0);
    a.cli('mission', 'capture', 'stop'); expect(a.cli('mission', 'guard', 'git', 'commit', '-m', 'x')).toMatchObject({ code: 1, out: expect.stringContaining('owner STOP is in effect') });
    a.cli('mission', 'capture', 'resume the work now');
    // runtime: the index names the real definition and its caller
    expect(a.query('price')).toMatch(/1\. src\/price\.js[\s\S]*export const price[\s\S]*src\/cart\.js[\s\S]*imports_match:src\/price\.js/);
    // hook and host adapters: one policy, in each host's own wording of the call
    expect(a.claude('Read', { file_path: a.at(SECRET) })).toMatchObject({ blocked: true, out: expect.stringContaining('sensitive data') });
    expect(a.claude('Read', { file_path: a.at('src/price.js') }).blocked).toBe(false);
    for (const p of [SECRET, `${SECRET}:1-5`, 'certs/server.pem:1-5', `src;${SECRET}`]) expect(a.omp('read', { path: p }), p).toMatchObject({ loaded: true, blocked: true, out: expect.stringContaining('sensitive data') });
    expect(a.omp('read', { path: 'src/price.js:1-1' })).toMatchObject({ loaded: true, blocked: false });
    expect(fs.realpathSync(a.at('.codex/skills/rust/SKILL.md'))).toBe(fs.realpathSync(a.at('.claude/skills/rust/SKILL.md'))); // Codex reads the same Skill
    // generated asset: rendered for this project's package manager, for both instruction files
    for (const [lock, pm] of [['yarn.lock', 'yarn'], ['pnpm-lock.yaml', 'pnpm']]) {
      write(a.root, lock, ''); a.install(); for (const f of ['CLAUDE.md', 'AGENTS.md']) expect(a.read(f), f).toContain(`PM: ${pm} |`); fs.rmSync(a.at(lock));
    }
    // test run: the project's own batch policy
    write(a.root, '.ukit/storage/test-batches.json', '{"batchFiles":1}'); const single = a.run('--json');
    expect([single.code, single.ops.filter((o) => !o.n.endsWith(':end')).map((o) => o.n).sort()]).toEqual([0, ['one#0', 'two#0']]); expect(single.json.batches).toMatchObject({ planned: 2, completed: 2 });
    write(a.root, '.ukit/storage/test-batches.json', '{"batchFiles":2}'); expect(a.run('--json').json.batches).toMatchObject({ planned: 1, completed: 1 });
  }, 400_000);

  it('V5-13:249 each surface is broken inside the disposable project, says so, and recovers', () => {
    const a = app();
    // command: the process dies while its proof is being appended (the state files are still those of before, the last line is torn)
    a.cli('mission', 'capture', 'Fix the price in src/price.js.'); const missions = a.at('.ukit/storage/mission'); const before = path.join(base, 'before'); fs.cpSync(missions, before, { recursive: true });
    expect(a.prove()).toBe(0); expect(a.close().verdict).toBe('closable'); const log = path.join(missions, fs.readdirSync(missions).find((d) => d.startsWith('M-')), 'events.jsonl');
    const whole = fs.readFileSync(log, 'utf8'); const last = whole.trimEnd().split('\n').findLastIndex((l) => l.includes('"verify.run"'));
    fs.rmSync(missions, { recursive: true }); fs.cpSync(before, missions, { recursive: true }); fs.writeFileSync(log, `${whole.split('\n').slice(0, last).join('\n')}\n${whole.split('\n')[last].slice(0, 40)}`);
    expect(a.close()).toMatchObject({ verdict: 'not-closable', requirements: { total: 1, satisfied: 0 } }); // the torn proof is not counted
    expect(a.prove()).toBe(0); expect(a.close().verdict).toBe('closable');
    // runtime: the index is gone, then unreadable
    for (const breakIt of [() => fs.rmSync(a.at('.cache/index'), { recursive: true, force: true }), () => fs.writeFileSync(a.at('.cache/index/files.json'), '{broken')]) {
      breakIt(); a.node('.claude/ukit/index/refresh-index.mjs', '--force'); expect(a.query('price')).toMatch(/1\. src\/price\.js/);
    }
    // hook: a secret guard that cannot run refuses instead of passing, and install repairs it
    const guard = a.read(GUARD); fs.writeFileSync(a.at(GUARD), 'not ( javascript');
    expect(a.claude('Read', { file_path: a.at('src/price.js') }).blocked).toBe(true);
    expect(a.install()).toMatch(/Replaced managed file\(s\) you edited.*sensitive-data-guard\.mjs/); expect(a.read(GUARD)).toBe(guard);
    expect([SECRET, 'src/price.js'].map((f) => a.claude('Read', { file_path: a.at(f) }).blocked)).toEqual([true, false]);
    // host adapter
    const bridge = a.read(BRIDGE); fs.writeFileSync(a.at(BRIDGE), 'not ( javascript'); expect(a.omp('read', { path: SECRET }).loaded).toBe(false);
    a.install(); expect(a.read(BRIDGE)).toBe(bridge); expect(a.omp('read', { path: SECRET })).toMatchObject({ loaded: true, blocked: true });
    // generated asset: UKit's part is made again, the owner's own hook and key stay
    const settings = readJson(a.at('.claude/settings.json')); const own = { matcher: 'Read', hooks: [{ type: 'command', command: 'echo owner' }] }; const wired = settings.hooks.PreToolUse.length;
    write(a.root, '.claude/settings.json', JSON.stringify({ ...settings, ownerKey: 1, hooks: { PreToolUse: [own] } })); expect(a.claude('Read', { file_path: a.at(SECRET) }).blocked).toBe(false);
    a.install(); const healed = readJson(a.at('.claude/settings.json'));
    expect([healed.ownerKey, healed.hooks.PreToolUse.length, healed.hooks.PreToolUse.some((h) => h.hooks[0].command === 'echo owner')]).toEqual([1, wired + 1, true]);
    expect(a.claude('Read', { file_path: a.at(SECRET) }).blocked).toBe(true);
    // test run: a mutated case fails the whole verdict by name, and passes again once restored
    const two = a.read('tests/s/two.test.js'); fs.writeFileSync(a.at('tests/s/two.test.js'), two.replace('toBe(1)', 'toBe(2)'));
    const red = a.run(); expect([red.code === 0, red.out + red.err]).toEqual([false, expect.stringContaining('tests/s/two.test.js')]);
    fs.writeFileSync(a.at('tests/s/two.test.js'), two); expect(a.run().code).toBe(0);
  }, 400_000);

  it('V5-13:050 a change between decision and execution is seen by each surface', () => {
    const a = app();
    // command: the owner stops after the intent was accepted, before the effect
    a.cli('mission', 'capture', 'Fix the price in src/price.js.'); write(a.root, '.ukit/plan-l5.json', JSON.stringify({ objective: 'price', milestones: [{ id: 'M1', title: 'fix' }] }));
    expect(a.cli('mission', 'plan', 'set', '.ukit/plan-l5.json').code).toBe(0); expect(a.cli('mission', 'plan', 'intent', 'i1', 'commit').code).toBe(0);
    a.cli('mission', 'capture', 'stop'); expect(a.cli('mission', 'guard', 'git', 'commit', '-m', 'x').code).toBe(1); a.cli('mission', 'capture', 'resume the work now');
    // runtime: the symbol a lookup named is renamed before the next step uses it
    expect(a.query('price')).toContain('symbol_exact:price'); const price = a.read('src/price.js');
    write(a.root, 'src/price.js', 'export const cost = (p) => p;\n'); const now = a.query('price');
    expect(now).toContain('stale index refreshed'); expect(now).toContain('export const cost'); expect(now).not.toContain('symbol_exact:price');
    write(a.root, 'src/price.js', price);
    // hook and adapter: the owner approves exactly this file between two calls, then withdraws it
    const verdicts = () => [a.claude('Read', { file_path: a.at(SECRET) }).blocked, a.omp('read', { path: a.at(SECRET) }).blocked, a.claude('Read', { file_path: a.at('.env') }).blocked];
    const allow = '.ukit/storage/security/allowlist.json'; expect(verdicts()).toEqual([true, true, true]);
    write(a.root, allow, JSON.stringify({ paths: [SECRET] })); expect(verdicts()).toEqual([false, false, true]);
    fs.rmSync(a.at(allow)); expect(verdicts()).toEqual([true, true, true]);
    // generated asset: the owner edits it after one install decided its content, before the next one writes
    const skill = '.claude/skills/rust/SKILL.md'; const text = a.read(skill); fs.appendFileSync(a.at(skill), '\nMine.\n');
    expect(a.install()).toMatch(/Replaced managed file\(s\) you edited.*rust\/SKILL\.md/); expect(a.read(skill)).toBe(text);
    const kept = a.at('.claude/ukit/.ukit/backups/.claude/skills/rust'); expect(fs.readFileSync(path.join(kept, fs.readdirSync(kept)[0]), 'utf8')).toBe(`${text}\nMine.\n`);
    // test run: the source changes after its check passed; the check is then run again on the new source
    const b = app(); b.cli('mission', 'capture', 'Fix the price in src/price.js.'); expect(b.prove()).toBe(0); expect(b.close().verdict).toBe('closable');
    write(b.root, 'src/price.js', 'export const price = (p) => p + 1;\n'); expect(b.close()).toMatchObject({ verdict: 'not-closable', stale: [{ files: ['src/price.js'] }] });
    expect(b.prove()).toBe(1); write(b.root, 'src/price.js', price); expect(b.prove()).toBe(0); expect(b.close().verdict).toBe('closable');
  }, 400_000);
});
