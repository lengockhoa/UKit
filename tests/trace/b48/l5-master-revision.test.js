// @test-size large
// b48 lane 5: work proven against an admitted master. Every row runs its own check on its own subject through the packed
// UKit; the proof counts only while both the admitted text and the sources in its scope are the ones it was made on.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILES, cargo, closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, ukit, write } from './l5-installed.js';

const HEAD = `import { spawnSync } from 'node:child_process'; import assert from 'node:assert'; import fs from 'node:fs';
const run = (args, input, cwd) => spawnSync(process.execPath, args, { encoding: 'utf8', input, cwd });
const ukit = (...a) => run([process.env.UKIT_BIN, ...a]);
const version = () => assert.equal(ukit('--version').stdout.match(/\\d+\\.\\d+\\.\\d+\\S*/)[0], process.env.UKIT_WANT);
`;
const JS = { 'package.json': '{"name":"shop","version":"1.0.0","type":"module","main":"src/total.js","files":["src"]}\n', 'README.md': 'shop\n', 'src/total.js': 'export function total(list) {\n  return list.reduce((a, b) => a + b, 0);\n}\n' };
const CASES = [
  { id: 'V5-13:254', files: JS, scope: ['src/total.js', '.claude/hooks/block-dangerous.mjs'],
    ac: 'AC-1: every installed surface of the project answers for `src/total.js`.', breaks: { rel: '.claude/hooks/block-dangerous.mjs', text: 'process.exit(0);\n' },
    check: `version();                                                                            // command
assert.equal(ukit('status').status, 0);                                                   // runtime
const steps = JSON.parse(fs.readFileSync('.claude/settings.json', 'utf8')).hooks.PreToolUse.filter((h) => new RegExp('^(?:' + h.matcher + ')$').test('Bash')).flatMap((h) => h.hooks.map((x) => x.command));
const input = JSON.stringify({ session_id: 's', hook_event_name: 'PreToolUse', cwd: process.cwd(), tool_name: 'Bash', tool_input: { command: 'git push' + ' --force origin main' } });
assert.ok(steps.some((h) => /"deny"/.test(spawnSync('sh', ['-c', h], { input, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: process.cwd() } }).stdout))); // hook
assert.match(fs.readFileSync('AGENTS.md', 'utf8'), /ukit/i);                                                 // adapter
run(['.claude/ukit/index/refresh-index.mjs']);
assert.match(run(['.claude/ukit/index/query-index.mjs', 'total']).stdout, /src\\/total\\.js/);               // generated asset
const { total } = await import('../src/total.js'); assert.equal(total([1, 2]), 3);                           // test` },
  { id: 'V5-13:277', files: JS, scope: ['.claude/ukit/index/safe-patch.mjs'],
    ac: 'AC-1: `safe-patch.mjs` changes the one named place and refuses an unclear one.', breaks: { rel: '.claude/ukit/index/safe-patch.mjs', from: "if (anchorStatus !== 'unique') {", to: "if (anchorStatus === 'not-found') {" },
    check: `fs.mkdirSync('.ukit/try', { recursive: true }); fs.writeFileSync('.ukit/try/a.js', 'a();\\nb();\\na();\\n');
const patch = (anchor, old, next) => run(['.claude/ukit/index/safe-patch.mjs', '--file', '.ukit/try/a.js', '--anchor', anchor, '--old', old, '--new', next, '--json']);
assert.equal(patch('b();', 'b();', 'c();').status, 0);
assert.equal(fs.readFileSync('.ukit/try/a.js', 'utf8'), 'a();\\nc();\\na();\\n');
const unclear = patch('a();', 'c();', 'd();'); assert.equal(unclear.status, 1); assert.match(unclear.stderr, /ambiguous/);
assert.equal(fs.readFileSync('.ukit/try/a.js', 'utf8'), 'a();\\nc();\\na();\\n');` },
  { id: 'V5-13:300', files: JS, scope: ['.claude/ukit/index/lib/index-core.mjs', '.claude/ukit/index/query-index.mjs'],
    ac: 'AC-1: normal callers reach the one retained index core of the installed package.', breaks: { rel: '.claude/ukit/index/lib/index-core.mjs', text: 'export {};\n' },
    check: `version();
const shipped = process.env.UKIT_BIN.replace(/bin\\/[^/]+$/, 'template_project/.claude/ukit/index/lib/index-core.mjs');
assert.ok(fs.readFileSync(shipped).equals(fs.readFileSync('.claude/ukit/index/lib/index-core.mjs')));           // same artifact
const writer = run(['.claude/ukit/index/refresh-index.mjs']); assert.equal(writer.status, 0, writer.stderr);
const caller = run(['.claude/ukit/index/query-index.mjs', 'total']); assert.equal(caller.status, 0, caller.stderr); assert.match(caller.stdout, /src\\/total\\.js/);` },
  { id: 'V5-13:429', files: JS, scope: ['src/total.js', 'package.json'],
    ac: 'AC-1: the packed `package.json` gives a consumer a working total.', breaks: { rel: 'package.json', from: 'src/total.js","files"', to: 'src/gone.js","files"' },
    check: `fs.rmSync('.ukit/try', { recursive: true, force: true }); fs.mkdirSync('.ukit/try/node_modules/shop', { recursive: true });
const pack = spawnSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', '.ukit/try'], { encoding: 'utf8', shell: process.platform === 'win32' });
assert.equal(pack.status, 0, pack.stderr); spawnSync('tar', ['-xzf', '.ukit/try/shop-1.0.0.tgz', '--strip-components=1', '-C', '.ukit/try/node_modules/shop']);
const consumer = run(['--input-type=module', '-e', "import { total } from 'shop'; console.log(total([1, 2]))"], undefined, '.ukit/try');
assert.equal(consumer.stdout.trim(), '3', consumer.stderr);` },
  { id: 'V5-16:300', files: FILES, scope: ['.claude/ukit/index/verify-context.mjs', 'crates/core/Cargo.toml'],
    ac: 'AC-1: the inspection of `crates/core/src/parser.rs` names the focused Cargo test of its own crate.', breaks: { rel: 'crates/core/Cargo.toml', from: 'core-lib', to: 'renamed-lib' },
    check: `const plan = run(['.claude/ukit/index/verify-context.mjs', '--target', 'crates/core/src/parser.rs', 'fix parser bug']).stdout;
assert.match(plan, /cargo test -p core-lib (--locked )?parser/); assert.match(plan, /cargo test -p app/);
assert.ok(fs.readFileSync(process.env.UKIT_BIN.replace(/bin\\/[^/]+$/, 'template_project/.claude/skills/rust/SKILL.md')).equals(fs.readFileSync('.claude/skills/rust/SKILL.md')));` },
  { id: 'V5-16:429', files: FILES, scope: ['crates/core/src/parser.rs', 'crates/app/src/main.rs'], cargo: true,
    ac: 'AC-1: the release build of `crates/app/src/main.rs` counts the columns.', breaks: { rel: 'crates/core/src/parser.rs', from: "s.split(',').count()", to: "s.split(',').filter(|p| !p.is_empty()).count() + 1" },
    check: `version();
const c = (...a) => spawnSync('cargo', [...a, '--offline', '--locked'], { encoding: 'utf8' });
const t = c('test', '-p', 'core-lib', '-p', 'app'); assert.equal(t.status, 0, t.stdout + t.stderr);
const r = c('run', '--release', '-q', '-p', 'app'); assert.equal(r.stdout.trim(), '3', r.stderr);` },
];
const MASTER = 'docs/master.md';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
let base; let prefix; let env;
beforeAll(() => { base = mkBase('revision'); prefix = packPrefix(base); env = { UKIT_BIN: path.join(prefix.pkg, readJson(path.join(prefix.pkg, 'package.json')).bin.ukit), UKIT_WANT: prefix.version, CARGO_NET_OFFLINE: 'true' }; }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const mission = (root, args) => { const r = ukit(prefix, root, ['mission', ...args], env); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const close = (root) => closeCheck({ mission }, root);

describe('b48 l5: proof belongs to the admitted master and the sources it ran on', () => {
  const row = (id) => {
    const c = CASES.find((x) => x.id === id);
    const root = project(base, c.id.replace(':', '-'), { ...c.files, '.gitignore': 'target\n.ukit/\n.cache/\n', 'checks/row.mjs': HEAD + c.check }, prefix);
    if (c.cargo) spawnSync('cargo', ['generate-lockfile', '--offline'], { cwd: root });
    const text = `# Master\n\n- ${c.ac}\n`; write(root, MASTER, text); commitAll(root);
    expect(mission(root, ['capture', '--master', MASTER]).code).toBe(0);
    const prove = () => mission(root, ['verify', 'all', 'test', 'node checks/row.mjs', '--run', '--files', c.scope.join(',')]);
    const first = prove(); expect(first, first.out).toMatchObject({ code: 0 });
    const ok = close(root);
    expect(ok).toMatchObject({ verdict: 'closable', masters: [{ file: MASTER, state: 'bound', sha256: sha(text) }] });
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();
    const [run] = events(root, 'verify.run');
    expect(run.data.candidate.head).toBe(head);
    expect(run.data.expected).toEqual([expect.objectContaining({ text: expect.stringContaining(c.ac.slice(6, 40)) })]);
    write(root, 'notes.md', 'unrelated\n'); expect(close(root).verdict).toBe('closable'); // outside the scope

    const file = path.join(root, c.breaks.rel); const good = fs.readFileSync(file, 'utf8');
    if (c.breaks.text) fs.writeFileSync(file, c.breaks.text); else edit(root, c.breaks.rel, [c.breaks.from, c.breaks.to]);
    expect(close(root).verdict).toBe('not-closable'); // the proof was made on other bytes
    expect(prove().code).not.toBe(0); // and the check really looks at them
    fs.writeFileSync(file, good); expect(prove().code).toBe(0); expect(close(root).verdict).toBe('closable');

    write(root, MASTER, text.replace('AC-1:', 'AC-1: (revised)'));
    expect(prove().code).toBe(0); // the check still passes, against a text nobody admitted
    const moved = close(root);
    expect(moved.verdict).toBe('not-closable'); expect(moved.masters[0].state).toBe('changed');
    expect(moved.items).toEqual([expect.stringMatching(/^master docs\/master\.md changed since P-\d+ was captured/)]);
  };
  it.skipIf(process.platform === 'win32')('V5-13:254 a command, the runtime, a hook, an adapter, a generated asset and a test: proven on the admitted master and matching sources only', () => row('V5-13:254'), 240_000);
  it('V5-13:277 the input, result and effect of the canonical edit operation: proven on the admitted master and matching sources only', () => row('V5-13:277'), 240_000);
  it('V5-13:300 the retained module behind the installed command and the installed script: proven on the admitted master and matching sources only', () => row('V5-13:300'), 240_000);
  it('V5-13:429 the repository change, its proof and the packed package a consumer installs: proven on the admitted master and matching sources only', () => row('V5-13:429'), 240_000);
  it('V5-16:300 the Rust guidance and the inspection of the crate: proven on the admitted master and matching sources only', () => row('V5-16:300'), 240_000);
  it.skipIf(!cargo)('V5-16:429 the installed UKit, the Cargo workflow and the release build: proven on the admitted master and matching sources only', () => row('V5-16:429'), 240_000);
});
