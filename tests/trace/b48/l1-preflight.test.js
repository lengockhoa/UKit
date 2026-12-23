// The environment preflight of `test-batches.mjs run`: real broken trees, the shipped CLI, and proof of what did or did not start.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ENVIRONMENT_FAILURES, missingNeeds, runPreflight } from '../../../template_project/.claude/ukit/index/uve-preflight.mjs';
import { nativePlatformKey } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { project } from './l1-kit.js';

const TOKEN = ['{', '{ project.name }', '}'].join('');
const LOGGED = "import fs from 'node:fs';\nimport { expect, it } from 'vitest';\nit('runs', () => { fs.appendFileSync(process.env.L1_LOG, 'x'); expect(process.env.L1_WANT ?? 'ok').toBe('ok'); });\n";
let p; let saved;
const at = (...x) => path.join(p.root, ...x);
const log = () => path.join(p.home, 'started');
const run = async (args = ['run'], env = {}) => { fs.rmSync(log(), { force: true }); const r = await p.json(args, { L1_LOG: log(), ...env }); return { ...r.body, status: r.status, started: fs.existsSync(log()) }; };
const ids = (xs) => xs.map((x) => x.id);
// Each entry builds one environment the wrong way and returns nothing; the tree is restored after every case.
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const install = (hashes, files = {}) => { p.write('.claude/ukit/.ukit/install.json', JSON.stringify({ managedHashes: hashes })); p.write('.ukit/storage/config.json', '{}'); for (const [f, t] of Object.entries(files)) p.write(f, t); };
const BUILD = {
  'config-unreadable': () => p.write('.ukit/storage/test-batches.json', '{ "workers": 2,'),
  'config-incomplete': () => { install({}); fs.rmSync(at('.ukit', 'storage', 'config.json')); },
  'config-placeholder': () => p.write('vitest.config.js', `export default { test: { name: '${TOKEN}' } };\n`),
  'instructions-placeholder': () => p.write('CLAUDE.md', `# ${TOKEN}\n`),
  'nested-source-copy': () => { for (const f of ['package.json', 'tests/a.test.js']) p.write(`copy/${f}`, fs.readFileSync(at(f), 'utf8')); },
  'engine-missing': () => install({ '.claude/ukit/index/uve.mjs': sha('x') }),
  'needs-invalid': () => p.write('.ukit/storage/test-batches.json', '{ "needs": [{ "kind": "oven" }] }'),
  'dependencies-drift': () => { fs.unlinkSync(at('node_modules')); p.write('node_modules/vitest/package.json', '{}'); for (const [f, v] of [['package-lock.json', '1.0.0'], ['node_modules/.package-lock.json', '1.0.1']]) p.write(f, JSON.stringify({ packages: { 'node_modules/one': { version: v } } })); },
  'mirror-stale': () => install({ '.claude/ukit/index/uve.mjs': sha('x') }, { '.claude/ukit/index/uve.mjs': 'y' }),
};

beforeAll(async () => { p = await project({ 'tests/a.test.js': LOGGED }, { index: false }); saved = path.join(p.home, 'saved'); fs.cpSync(p.root, saved, { recursive: true, verbatimSymlinks: true }); });
afterEach(() => { for (const e of fs.readdirSync(p.root)) fs.rmSync(at(e), { recursive: true, force: true }); fs.cpSync(saved, p.root, { recursive: true, verbatimSymlinks: true }); });
afterAll(() => p?.cleanup());

describe('environment preflight', () => {
  it('UVE:034 every catalogued way to build a wrong environment is found by its own check', () => {
    const seen = new Set();
    const check = (id, opts = {}) => { const r = runPreflight(p.root, { framework: 'vitest', ...opts }); expect(ids([...r.failures, ...r.warnings]), id).toContain(id); seen.add(id); };
    const reset = () => { for (const e of fs.readdirSync(p.root)) fs.rmSync(at(e), { recursive: true, force: true }); fs.cpSync(saved, p.root, { recursive: true, verbatimSymlinks: true }); };
    const clean = runPreflight(p.root, { framework: 'vitest' });
    expect([clean.ok, ids(clean.warnings).filter((x) => x !== 'root-in-tmp')]).toEqual([true, ['node-modules-symlink']]); // the fixture links its dependencies
    seen.add('node-modules-symlink');
    for (const [id, build] of Object.entries(BUILD)) { expect(ids([...clean.failures, ...clean.warnings]), id).not.toContain(id); build(); check(id); reset(); }
    fs.rmSync(at('node_modules')); check('runner-missing', { env: { PATH: p.home } }); reset();
    // A native executable whose manifest does not describe it.
    const dir = path.join(p.home, 'native'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'), 'binary'); fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ protocol: 1, platform: nativePlatformKey(), sha256: 'no' }));
    check('native-invalid', { nativeDir: dir });
    p.write('.cache/index/meta.json', '{'); // the index cannot be written over a directory
    fs.mkdirSync(at('.cache', 'index', 'imports.json')); check('index-missing', { index: true });
    p.write('.ukit/storage/test-batches.json', '{ "needs": [{ "kind": "database", "name": "a", "tests": ["tests/"], "check": { "env": "L1_NOT_SET" } }] }');
    for (const f of missingNeeds(p.root, ['tests/a.test.js'], { env: {} })) seen.add(f.id); // only the selected tests can tell
    // The one mode a fixture cannot build everywhere: the shared temporary directory of the host.
    if (process.platform !== 'win32') expect(ids([...runPreflight('/tmp').failures, ...runPreflight('/tmp').warnings])).toContain('root-in-tmp');
    seen.add('root-in-tmp');
    expect([...seen].sort()).toEqual(ids(ENVIRONMENT_FAILURES).sort());
  }, 60_000);

  it('UVE:095 UVE:297 unreadable managed configuration stops the run before any test process starts', async () => {
    expect((await run()).started).toBe(true); // the same tree runs when its configuration is readable
    BUILD['config-unreadable']();
    const r = await run();
    expect([r.status, r.verdict, r.started, ids(r.environment.failures)]).toEqual([2, 'INCOMPLETE', false, ['config-unreadable']]);
    expect(r.environment.failures[0].detail).toContain('.ukit/storage/test-batches.json');
    expect(fs.existsSync(path.join(p.home, '.ukit', 'uve', 'slots'))).toBe(true); // from the good run; the refused one never queued
    expect(r.batchDetail).toBeUndefined();
  }, 60_000);

  it('UVE:292 a mirror that is missing files stops the run; one that drifted is named, and stops a release verification', async () => {
    BUILD['engine-missing'](); const missing = await run();
    expect([missing.started, ids(missing.environment.failures)]).toEqual([false, ['engine-missing']]);
    BUILD['mirror-stale'](); const daily = await run();
    expect([daily.verdict, daily.started]).toEqual(['PASS', true]);
    expect(daily.environment.warnings.find((w) => w.id === 'mirror-stale').detail).toContain('.claude/ukit/index/uve.mjs');
    const release = await run(['run'], { UKIT_RELEASE_VERIFY: '1' });
    expect([release.verdict, release.started, ids(release.environment.failures)]).toEqual(['INCOMPLETE', false, ['mirror-stale']]);
    // In UKit's own repository the template is what the mirror is generated from.
    fs.rmSync(at('.claude'), { recursive: true }); p.write('template_project/.claude/ukit/index/a.mjs', '1'); expect(ids(runPreflight(p.root, { purpose: 'release' }).failures)).toEqual(['mirror-stale']); // no mirror at all
    p.write('.claude/ukit/index/a.mjs', '2'); p.write('template_project/.claude/ukit/index/new.mjs', '1');
    expect(ids(runPreflight(p.root, { purpose: 'release' }).failures)).toEqual(['mirror-stale']);
    expect(runPreflight(p.root).ok).toBe(true); // a template being edited does not stop daily runs
    p.write('.claude/ukit/index/new.mjs', '1'); p.write('.claude/ukit/index/a.mjs', '1'); expect(runPreflight(p.root, { purpose: 'release' }).ok).toBe(true);
  }, 60_000);

  it('UVE:293 a missing or damaged index is rebuilt from the sources and then used', async () => {
    p.write('tests/a.test.js', `${LOGGED}// edited\n`);
    const first = await run(['run', '--changed']);
    expect(first.environment.regenerated).toEqual(['meta.json', 'imports.json', 'files.json', 'tests-map.json'].map((f) => `.cache/index/${f}`));
    expect(JSON.parse(fs.readFileSync(at('.cache', 'index', 'files.json'), 'utf8')).items.map((f) => f.filePath)).toContain('tests/a.test.js');
    expect([first.plan.forcedAll, first.plan.index.files > 0]).toEqual([null, true]); // the plan used it
    fs.writeFileSync(at('.cache', 'index', 'tests-map.json'), '{"items":[');
    const second = await run(['run', '--changed']);
    expect(second.environment.regenerated).toEqual(['.cache/index/tests-map.json']);
    expect((await run(['run', '--changed'])).environment.regenerated).toEqual([]);
  }, 90_000);

  it('UVE:294 a tree that contains a copy of itself is refused instead of running either version', async () => {
    BUILD['nested-source-copy']();
    const r = await run();
    expect([r.verdict, r.started, ids(r.environment.failures)]).toEqual(['INCOMPLETE', false, ['nested-source-copy']]);
    expect(r.environment.failures[0].detail).toMatch(/: copy$/);
    fs.rmSync(at('copy'), { recursive: true }); // the root re-created under itself by an absolute-path copy
    if (process.platform !== 'win32') { p.write(`${p.root.slice(1)}/package.json`, '{}'); expect((await run()).environment.failures[0].id).toBe('nested-source-copy'); fs.rmSync(at(p.root.split('/')[1]), { recursive: true }); }
    // A package with its own manifest is an ordinary workspace member.
    p.write('packages-app/package.json', '{"name":"other"}'); p.write('packages-app/tests/b.test.js', LOGGED);
    expect((await run()).verdict).toBe('PASS');
  }, 60_000);

  it('UVE:295 an unresolved placeholder in a configuration stops the run, in instructions it is reported', async () => {
    BUILD['config-placeholder'](); const r = await run();
    expect([r.started, ids(r.environment.failures)]).toEqual([false, ['config-placeholder']]);
    expect(r.environment.failures[0].detail).toContain('vitest.config.js');
    p.write('vitest.config.js', 'export default {};\n'); BUILD['instructions-placeholder']();
    const text = await run(); expect([text.verdict, ids(text.environment.warnings)]).toEqual(['PASS', expect.arrayContaining(['instructions-placeholder'])]);
  }, 60_000);

  it('UVE:296 a missing test framework or an invalid native executable is found before testing', async () => {
    fs.rmSync(at('node_modules')); const env = { PATH: path.dirname(process.execPath) };
    const r = await run(['run', '--framework', 'cargo'], { PATH: p.home }); // cargo is nowhere on this PATH
    expect([r.verdict, r.started, r.environment.failures[0]]).toEqual(['INCOMPLETE', false, expect.objectContaining({ id: 'runner-missing', detail: 'cargo is not on PATH' })]);
    expect(runPreflight(p.root, { framework: 'vitest', env: { PATH: p.home } }).failures[0]).toMatchObject({ id: 'runner-missing', class: 'environment' });
    expect(runPreflight(p.root, { framework: 'pytest', python: path.join(p.home, 'no-python'), env }).failures[0].detail).toMatch(/no-python was not found$/);
    for (const [manifest, why] of [[null, 'manifest-missing'], [{ protocol: 99 }, 'protocol-mismatch'], [{ protocol: 1, platform: 'plan9-mips' }, 'platform-mismatch'], [{ protocol: 1, platform: nativePlatformKey(), sha256: '0' }, 'checksum-mismatch']]) {
      const dir = path.join(p.home, `native-${why}`); fs.mkdirSync(dir); // one folder each: the loader resolves a folder once per process
      fs.writeFileSync(path.join(dir, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'), 'binary');
      if (manifest) fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest));
      const res = runPreflight(p.root, { nativeDir: dir, purpose: 'release' });
      expect(res.failures.map((f) => [f.id, f.detail.split(' ')[0]])).toEqual([['native-invalid', why]]);
      expect(runPreflight(p.root, { nativeDir: dir }).ok).toBe(true); // daily work falls back to the built-in analysis
    }
  }, 60_000);

  it('UVE:298 UVE:299 an environment error is reported apart from a failing test and leaves a record that reproduces it', async () => {
    const failing = await run(['run'], { L1_WANT: 'no' });
    expect([failing.verdict, failing.status, failing.failureClass, failing.environment.failures]).toEqual(['FAIL', 1, undefined, []]);
    BUILD['config-placeholder']();
    const secret = ['l1', 'env', 'secret'].join('-');
    const broken = await run(['run', '--batch-files', '3'], { L1_WANT: secret });
    expect([broken.verdict, broken.status, broken.failureClass, broken.failedIds]).toEqual(['INCOMPLETE', 2, 'environment', undefined]);
    const text = (await p.cli(['run'], { L1_LOG: log() })).stdout;
    expect(text).toMatch(/ {2}ENVIRONMENT config-placeholder: .*vitest\.config\.js - render/); expect(text).not.toMatch(/FAILED/);
    const raw = fs.readFileSync(path.join(p.root, broken.runDir, 'environment.json'), 'utf8'); const rec = JSON.parse(raw);
    expect(rec).toMatchObject({ kind: 'verification-environment', runId: broken.runId, framework: 'vitest', host: { platform: process.platform, arch: process.arch, node: process.versions.node }, source: { head: p.git('rev-parse', 'HEAD').stdout.trim(), dirty: 1 }, failures: broken.environment.failures });
    expect(rec.frameworkVersion).toMatch(/^\d+\./);
    expect(raw.includes(secret) || raw.includes(p.home)).toBe(false);
    // The recorded command, run as written, fails the same way.
    const [, script, ...args] = rec.command; expect(args).toEqual(['run', '--batch-files', '3', '--json']);
    const again = await (await import('../b27/_uve-fixture.js')).sh([path.resolve(p.root, script), ...args], p.root, p.env);
    expect(JSON.parse(again.stdout).environment.failures).toEqual(broken.environment.failures);
  }, 90_000);
});
