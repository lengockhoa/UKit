// b48 lane 1: closing native work through the installed UKit (packed, `ukit install`, installed planner, real cargo, mission journal).
// Every verdict below comes from the installed `ukit mission` commands.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cargo, cargoSuite, closeCheck, events, planFor } from './l5-cargo.js';
import { available, key, NAME, NATIVE } from './l5-installed-native.js';
import { commitAll, readJson, REPO, sha256, write } from './l5-installed.js';

// exits 0 only when the installed binary and its manifest are the ones the package holds for the named target
const TARGET_JS = `import crypto from 'node:crypto';import fs from 'node:fs';
const [target, index] = process.argv.slice(2); const want = JSON.parse(fs.readFileSync(index, 'utf8')).targets[target];
const dir = '${NATIVE.replace(/\/?$/, '/')}'.replace('${NAME}', ''); const got = JSON.parse(fs.readFileSync(dir + 'manifest.json', 'utf8'));
const sha = crypto.createHash('sha256').update(fs.readFileSync(dir + '${NAME}')).digest('hex');
const ok = sha === want.sha256 && got.sha256 === sha; console.log((ok ? 'PASS ' : 'FAIL ') + target + ' ' + sha.slice(0, 12)); process.exit(ok ? 0 : 1);
`;
const PARITY = 'node tools/parity.mjs';
const PARITY_JS = `import fs from 'node:fs';import { spawnSync } from 'node:child_process';
const build = (env) => { fs.rmSync('.cache/index', { recursive: true, force: true });
  const r = spawnSync(process.execPath, ['.claude/ukit/index/build-index.mjs'], { env: { ...process.env, ...env }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return ['symbols.json', 'imports.json', 'calls.json'].map((f) => fs.readFileSync('.cache/index/' + f, 'utf8').replace(/"[a-zA-Z]*At":\\s*"[^"]*"/g, '')).join(); };
const { resolveNativeBackend } = await import('../.claude/ukit/index/lib/native.mjs');
const backend = resolveNativeBackend(); const same = build({ UKIT_NATIVE: '0' }) === build({ UKIT_NATIVE: '1' });
console.log(JSON.stringify({ native: backend.ok, reason: backend.reason ?? null, same })); process.exit(backend.ok && same ? 0 : 1);
`;
const crate = (name) => `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n`;
const LIB = (n) => `pub fn n() -> usize { ${n} }\n#[cfg(test)]\nmod tests { #[test] fn n() { assert_eq!(super::n(), ${n}); } }\n`;
const as = ([platform, arch, libc]) => ({ NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(`Object.defineProperty(process,'arch',{value:'${arch}'});Object.defineProperty(process,'platform',{value:'${platform}'});${libc ? `process.report.getReport=()=>({header:${libc === 'gnu' ? "{glibcVersionRuntime:'2.39'}" : '{}'}});` : ''}`)}` });

// the native crates have published dependencies: cargo needs the machine's own store of them, and nothing is downloaded here
// the crates cargo already downloaded for this account (the suite runs under a HOME of its own); without them the case is skipped
const accountHome = () => { try { return os.userInfo().homedir; } catch { return os.homedir(); } };
const STORE = { CARGO_HOME: process.env.CARGO_HOME || path.join(accountHome(), '.cargo'), CARGO_NET_OFFLINE: 'true' };
const haveStore = cargo && spawnSync('cargo', ['metadata', '--offline', '--locked', '--format-version', '1', '--manifest-path', 'native/Cargo.toml'], { cwd: REPO, env: { ...process.env, ...STORE }, encoding: 'utf8', maxBuffer: 1e8, timeout: 60_000 }).status === 0;

describe.skipIf(!cargo || !available)('b48 l1: closing native work', () => {
  let s;
  beforeAll(() => { s = cargoSuite('l1-journey'); }, 400_000);
  afterAll(() => { if (s) fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 5 }); });
  const task = (root, text) => {
    const m = (...a) => s.mission(root, a); expect(m('capture', text).code).toBe(0);
    return { root, m, prove: (cmd, env, on = 'all') => s.mission(root, ['verify', on, 'test', cmd, '--run'], env), claim: (text2, on = 'all') => m('verify', on, 'receipt', text2), close: () => closeCheck(s, root), runs: () => events(root, 'verify.run').map((e) => e.data) };
  };

  it('V5-16:175 the prebuilt matrix rests on one recorded check per target that names its producer, and an observation nobody produced is refused', () => {
    const index = path.join(s.prefix.pkg, 'prebuilds/manifest.json'); const root = s.bare({ 'tools/target.mjs': TARGET_JS, 'src/a.js': 'export const a = 1;\n' });
    const p = task(root, 'Check that each prebuilt binary of the package is installed for its own platform.');
    const cells = [[process.platform, process.arch, key.split('-')[2]], ['linux', 'x64', 'musl'], ['darwin', process.arch === 'arm64' ? 'x64' : 'arm64']]; const check = (t) => `node tools/target.mjs ${t} "${path.relative(root, index)}"`;
    for (const line of ['linux-x64-musl: installed and checked', `PASS linux-x64-musl ${readJson(index).targets['linux-x64-musl'].sha256.slice(0, 12)}`]) {
      p.claim(line); expect(p.close(), line).toMatchObject({ verdict: 'not-closable', unverified: [{ reason: 'receipt-without-run-proof' }] });
    }
    const engines = ['claude-code', 'codex', 'omp']; const names = cells.map((c) => c.filter(Boolean).join('-'));
    cells.forEach((c, i) => { expect(s.ukit(root, ['install'], as(c)).code).toBe(0); expect(p.prove(check(names[i]), { UKIT_HOST: engines[i] }).code, names[i]).toBe(0); });
    // the binary of the last cell is not the one of the first: the same check says so, under its own producer
    expect(p.prove(check(names[0]), { UKIT_HOST: 'codex' }).code).toBe(1); expect(p.close().verdict).toBe('not-closable');
    expect(p.runs().map((r) => [r.command, r.status, r.producer.engine, /^[0-9a-f]{12}$/.test(r.producer.session)])).toEqual([...names.map((n, i) => [check(n), 'passed', engines[i], true]), [check(names[0]), 'failed', 'codex', true]]);
    // an observation that quotes the recorded check is linked to that producer and counts; the same words without a run did not
    expect(s.ukit(root, ['install']).code).toBe(0); expect(p.prove(check(names[0])).code).toBe(0); expect(p.close().verdict).toBe('closable');
  }, 400_000);

  it('V5-16:259 standalone, workspace and mixed-language ownership count when cargo ran live; pasted output and a repeated old result are told apart', () => {
    const shapes = {
      standalone: [() => s.bare({ 'Cargo.toml': crate('solo'), 'src/lib.rs': LIB(3) }), 'src/lib.rs', /^cargo test\b(?!.*--manifest-path)/],
      workspace: [() => s.fresh(), 'crates/other/src/lib.rs', /^cargo test -p other\b/],
      mixed: [() => s.bare({ 'package.json': '{"name":"mixed","type":"module"}', 'src/a.js': 'export const a = 1;\n', 'native/Cargo.toml': crate('addon'), 'native/src/lib.rs': LIB(5) }), 'native/src/lib.rs', /^cargo test .*--manifest-path native\/Cargo\.toml/],
    };
    for (const [name, [make, target, owner]] of Object.entries(shapes)) {
      const root = make(); const p = task(root, `Keep the tests of ${target} passing.`); const [cmd] = planFor(root, target).commands; expect(cmd, name).toMatch(owner);
      p.claim('test result: ok. 1 passed; 0 failed'); expect(p.close().unverified.map((u) => u.reason), name).toEqual(['receipt-without-run-proof']);
      expect(p.prove(cmd).code, name).toBe(0); expect(p.close().verdict, name).toBe('closable');
      const [run] = p.runs(); expect([run.command, run.observed.exitCode, /test result: ok\. 1 passed/.test(run.observed.output)], name).toEqual([cmd, 0, true]);
      fs.appendFileSync(path.join(root, target), '// moved\n');
      expect(p.m('verify', 'all', 'test', cmd).code, name).not.toBe(0); expect(p.close().verdict, name).toBe('not-closable'); // the old result again, nothing executed
      expect(p.prove(cmd).code, name).toBe(0); expect(p.close().verdict, name).toBe('closable');
      const seen = (...a) => { const o = p.m('metrics', '--json', ...a).out; return JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)).observation; };
      expect([seen(), seen('--replay')], name).toEqual(['live', 'replay']);
    }
  }, 500_000);

  it.skipIf(!haveStore)('V5-16:427 the native workspace of UKit itself, as an installed consumer, closes on the runs its planner names and not on a claim or a broken crate', () => {
    // a real project: the tracked files of this repository's native/ folder
    const list = spawnSync('git', ['ls-files', 'native'], { cwd: REPO, encoding: 'utf8' }).stdout.trim().split('\n'); expect(list.length).toBeGreaterThan(5);
    const root = s.bare({ 'package.json': '{"name":"real","type":"module"}', 'tools/parity.mjs': PARITY_JS, ...Object.fromEntries(list.map((f) => [f, fs.readFileSync(path.join(REPO, f), 'utf8')])) });
    fs.copyFileSync(path.join(REPO, 'native/Cargo.lock'), path.join(root, 'native/Cargo.lock')); commitAll(root);
    const target = 'native/crates/ukit-core/src/lib.rs'; const p = task(root, `Change ${target} without breaking its tests.`);
    const { commands } = planFor(root, target); expect(commands.length).toBeGreaterThan(0); expect(commands[0]).toMatch(/-p ukit-core\b/);
    expect(commands).toContain('cargo check --all-targets -p ukit-native --manifest-path native/crates/ukit-native/Cargo.toml --locked'); // it has no test of its own: `cargo test` would run nothing
    p.claim('works in every supported consumer'); expect(p.close().verdict).toBe('not-closable');
    const file = path.join(root, target); const kept = fs.readFileSync(file, 'utf8'); fs.writeFileSync(file, `${kept}\n#[cfg(test)]\nmod broken { #[test] fn no() { assert_eq!(1, 2); } }\n`);
    expect(p.prove(commands[0].replace(/ (?!-)[\w:]+$/, ''), STORE)).toMatchObject({ code: 1 }); expect(p.close().verdict).toBe('not-closable');
    fs.writeFileSync(file, `${kept}\n// changed\n`);
    // each supported host continues the same task; its run is recorded under its own name
    const hosts = ['claude-code', 'codex', 'omp']; for (const h of hosts) for (const cmd of [...commands, PARITY]) expect(p.prove(cmd, { UKIT_HOST: h, ...STORE }).code, `${h}: ${cmd}`).toBe(0);
    expect(p.close().verdict).toBe('closable');
    const ok = p.runs().filter((r) => r.status === 'passed'); expect([...new Set(ok.map((r) => r.producer.engine))]).toEqual(hosts);
    expect(ok.filter((r) => r.command.startsWith('cargo test')).every((r) => /test result: ok\. [1-9]/.test(r.observed.output))).toBe(true);
  }, 600_000);

  it('V5-16:349 proof of the native result establishes that one requirement; the other stays open, and a JavaScript fallback proves neither', () => {
    const root = s.bare({ 'tools/parity.mjs': PARITY_JS, 'src/a.js': '/* a */ export const a = 1;\n', 'Cargo.toml': crate('solo'), 'src/lib.rs': LIB(3) });
    const p = task(root, '1. Show that the native index in this project returns the same result as the JavaScript one.\n2. Keep the tests of src/lib.rs passing.');
    const acs = events(root, 'ac.add').map((e) => e.data.id ?? e.data.ac?.id); const open = () => { const c = p.close(); return [...c.unverified, ...c.stale].map((u) => u.id).sort(); };
    expect([acs.length, open().length]).toEqual([2, 2]); const [first, second] = open();
    const at = path.join(root, NATIVE, 'manifest.json'); const kept = fs.readFileSync(at); fs.unlinkSync(at);
    expect(p.prove(PARITY, {}, acs[0])).toMatchObject({ code: 1, out: expect.stringContaining('"native":false') }); expect(open()).toEqual([first, second]); // superseded path
    fs.writeFileSync(at, kept);
    expect(p.prove(PARITY, {}, acs[0]).code).toBe(0); expect([open(), p.close().verdict]).toEqual([[second], 'not-closable']); // the dependency that remains is named
    expect(p.runs().at(-1).expected.map((x) => x.ac)).toEqual([acs[0]]);
    expect(p.prove('cargo test --locked', {}, acs[1]).code).toBe(0); expect([open(), p.close().verdict]).toEqual([[], 'closable']);
  }, 400_000);

  it('V5-16:355 a green cargo command that selected no case is not accepted, and the accepted one shows how many cases it covers', () => {
    const p = task(s.fresh(), 'Finish moving the comma parser in crates/core/src/parser.rs to one implementation and remove the old one.');
    // a name that matches nothing, and a case that exists only behind a feature: cargo exits 0 for both
    for (const cmd of ['cargo test -p core-lib --locked no_such_case', 'cargo test -p core-lib --locked fast_agrees']) {
      const r = p.prove(cmd); expect([r.code === 0, /executed no test/.test(r.out)], cmd).toEqual([false, true]); expect(p.close().verdict, cmd).toBe('not-closable');
    }
    const good = 'cargo test --features fast -p core-lib --locked fast_agrees'; expect(p.prove(good).code).toBe(0); expect(p.close().verdict).toBe('closable');
    const run = p.runs().find((r) => r.status === 'passed'); expect([run.command, /1 passed; 0 failed; .*[1-9]\d* filtered out/.test(run.observed.output)]).toEqual([good, true]);
  }, 400_000);
});
