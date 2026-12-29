// /ukit:sol-review bug-fix regressions (B1-B10 + mirror parity). Unit-style, <= 20 cases; temp dirs removed in afterEach.
import { describe, it, expect, afterAll, beforeAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const ROOT = path.resolve('.');
const RT = path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs');
const GATE = path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs');
const sol = await import(pathToFileURL(RT).href);
const gate = await import(pathToFileURL(GATE).href);

// POSIX sh stand-in for the codex CLI (same argv contract as before, minus a ~40 ms node start per call).
// The argv log keeps one JSON-escaped argument per line.
const FAKE = `#!/bin/sh
a1="$1"; help=0; schema=""; out=""; prev=""
for x in "$@"; do
  [ "$x" = "--help" ] && help=1
  [ "$prev" = "--output-schema" ] && schema="$x"
  [ "$prev" = "-o" ] && out="$x"
  prev="$x"
done
[ "$a1" = "--version" ] && { echo 'codex 9.9'; exit 0; }
[ "$a1" = "exec" ] && [ "$help" = 1 ] && { echo '--output-schema --sandbox'; exit 0; }
[ "$a1" = "login" ] && { echo 'Logged in'; exit 0; }
if [ "$a1" = "exec" ]; then
  [ -n "$FAKE_CODEX_LOG" ] && printf '%s\\n' "$@" | sed 's/\\\\/\\\\\\\\/g; s/"/\\\\"/g' >> "$FAKE_CODEX_LOG"
  if [ -z "$schema" ]; then
    [ -n "$FAKE_RM_ROUTE" ] && rm -f "$FAKE_RM_ROUTE"
    echo OK; exit 0
  fi
  cat >/dev/null
  printf '%s' '{"verdict":"ĐỒNG Ý","grounds":["g"],"findings":[]}' > "$out"
  exit 0
fi
exit 1
`;

let tmp; let saved; const dirs = [];
const SID = 'bugfix-sess';
const g = (cwd, ...x) => execFileSync('git', x, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
const commit = (cwd) => g(cwd, '-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solbf-'))); dirs.push(d); return d; };
// Golden committed repos built once (real git), then copied without spawning git: a.txt committed as 'x\n' / '1\n'.
const goldens = {};
const buildGolden = (content) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solbf-gold-')));
  fs.writeFileSync(path.join(d, 'a.txt'), content); g(d, 'init', '-q'); g(d, 'add', '.'); commit(d); return d;
};
const seed = (gold, dest) => { fs.cpSync(goldens[gold], dest, { recursive: true }); return dest; };
beforeAll(() => { goldens.x = buildGolden('x\n'); goldens.one = buildGolden('1\n'); });
afterAll(() => { for (const d of Object.values(goldens)) fs.rmSync(d, { recursive: true, force: true }); });
const bundle = (root, phase = 'plan') => {
  const dir = sol._buildBundleForTest({ projectRoot: root, phase, planText: 'P', approvedPlan: 'P' });
  const t = fs.readFileSync(path.join(dir, 'bundle.md'), 'utf8'); fs.rmSync(dir, { recursive: true, force: true }); return t;
};
const setCfg = (c) => { fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: c })); };

beforeEach(() => {
  tmp = mk();
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'codexhome'));
  fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CODEX_HOME = path.join(tmp, 'codexhome');
  delete process.env.UKIT_HARNESS;
});
afterEach(() => { process.env = saved; for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

describe('B1/B2/B4 bundle', () => {
  it('B1 subdir repo: pkg/.env diff and a renamed .env are withheld, both paths listed', () => {
    const repo = mk(); const pkg = path.join(repo, 'pkg'); fs.mkdirSync(pkg);
    fs.writeFileSync(path.join(pkg, '.env'), 'A=1\n'); fs.writeFileSync(path.join(pkg, 'other.txt'), 'x\n');
    g(repo, 'init', '-q'); g(repo, 'add', '.'); commit(repo);
    fs.writeFileSync(path.join(pkg, '.env'), 'A=FAKE_SECRET_VALUE_123\n');
    const t1 = bundle(pkg);
    expect(t1).not.toContain('FAKE_SECRET_VALUE_123'); expect(t1).toContain('pkg/.env');
    g(repo, 'checkout', '-q', '--', '.');
    fs.writeFileSync(path.join(pkg, '.env'), 'A=FAKE_SECRET_VALUE_123\n'); g(repo, 'add', '.'); commit(repo);
    g(repo, 'mv', 'pkg/.env', 'pkg/conf.txt');
    const t2 = bundle(pkg);
    expect(t2).not.toContain('FAKE_SECRET_VALUE_123');
    const skipped = t2.split('# SKIPPED')[1];
    expect(skipped).toContain('pkg/.env'); expect(skipped).toContain('pkg/conf.txt');
  });
  it('B2 sensitive names (untracked and tracked-modified) are withheld, id_*.pub too (S36 superset of src/index/sensitivePath.js)', () => {
    const cases = [['id_ed25519', true], ['id_ecdsa', true], ['id_rsa', true], ['id_rsa.pub', true], ['.npmrc', true], ['.netrc', true], ['k.pfx', true], ['id_ed25519.pub', true], ['notes.txt', false]];
    // one repo reused: each untracked name is written, bundled, then removed (same state as a fresh repo per name)
    const repo = seed('x', mk());
    for (const [name, withheld] of cases) {
      fs.writeFileSync(path.join(repo, name), 'plain-body-zzz\n');
      expect(bundle(repo, 'final').includes('plain-body-zzz'), `untracked ${name}`).toBe(!withheld);
      fs.rmSync(path.join(repo, name));
    }
    fs.writeFileSync(path.join(repo, 'id_ecdsa'), 'old\n'); g(repo, 'add', '.'); commit(repo);
    fs.writeFileSync(path.join(repo, 'id_ecdsa'), 'plain-body-zzz\n');
    const t = bundle(repo);
    expect(t).not.toContain('plain-body-zzz'); expect(t).toContain('id_ecdsa');
  });
  it('B1 hardening: diff.relative=true and a renamed .ukit/storage file in a subdir project leak nothing', () => {
    const repo = mk(); const pkg = path.join(repo, 'pkg'); fs.mkdirSync(path.join(pkg, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(pkg, '.env'), 'A=1\n'); fs.writeFileSync(path.join(pkg, '.ukit/storage/x.json'), 'old\n');
    g(repo, 'init', '-q'); g(repo, 'config', 'diff.relative', 'true'); g(repo, 'add', '-f', '.'); commit(repo);
    fs.writeFileSync(path.join(pkg, '.env'), 'PLAIN_VALUE_ZQX\n');
    expect(bundle(pkg)).not.toContain('PLAIN_VALUE_ZQX');
    g(repo, 'checkout', '-q', '--', '.');
    fs.writeFileSync(path.join(pkg, '.ukit/storage/x.json'), 'PLAIN_STATE_ZQX\n'); g(repo, 'add', '-f', '.'); commit(repo);
    g(repo, 'mv', 'pkg/.ukit/storage/x.json', 'pkg/notes.txt');
    expect(bundle(pkg)).not.toContain('PLAIN_STATE_ZQX');
    // project dir whose name starts with a space: show-prefix must not be trimmed
    const sp = path.join(repo, ' sp'); fs.mkdirSync(path.join(sp, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(sp, '.claude/ukit/s.txt'), 'PLAIN_SP_ZQX\n'); g(repo, 'add', '-f', '.'); commit(repo);
    g(repo, 'mv', ' sp/.claude/ukit/s.txt', ' sp/pub.txt');
    expect(bundle(sp)).not.toContain('PLAIN_SP_ZQX');
    // a failed name listing withholds the patch instead of sending it unfiltered
    const bad = path.join(repo, 'bad-index'); fs.writeFileSync(bad, 'not an index');
    process.env.GIT_INDEX_FILE = bad;
    try { expect(bundle(pkg)).toContain('[diff omitted: could not list changed files]'); } finally { delete process.env.GIT_INDEX_FILE; }
  });
  it('B4 unborn repo: staged file is in the bundle and the fingerprint tracks staged edits', async () => {
    const repo = mk(); fs.writeFileSync(path.join(repo, 'n.txt'), 'one\n'); g(repo, 'init', '-q'); g(repo, 'add', '.');
    expect(bundle(repo)).toContain('+one');
    const f1 = await sol.currentFingerprint(repo);
    fs.writeFileSync(path.join(repo, 'n.txt'), 'two\n'); g(repo, 'add', '.');
    expect(await sol.currentFingerprint(repo)).not.toBe(f1);
  });
  it('B4 broken HEAD: diff section says unavailable, never silent (none)', () => {
    const repo = mk(); g(repo, 'init', '-q');
    fs.writeFileSync(path.join(repo, '.git/HEAD'), 'ref: refs/heads/x\n'); fs.mkdirSync(path.join(repo, '.git/refs/heads'), { recursive: true });
    fs.writeFileSync(path.join(repo, '.git/refs/heads/x'), 'garbage\n');
    expect(bundle(repo)).toContain('[diff unavailable: git could not resolve HEAD]');
    // HEAD pointing at a non-branch ref is broken, not unborn
    const r3 = mk(); g(r3, 'init', '-q'); fs.writeFileSync(path.join(r3, 'n.txt'), 'one\n'); g(r3, 'add', '.');
    fs.writeFileSync(path.join(r3, '.git/HEAD'), 'ref: refs/tags/missing\n');
    expect(bundle(r3)).toContain('[diff unavailable: git could not resolve HEAD]');
    // unborn SHA-256 repo still gets an empty tree (skipped where git lacks the format)
    const r2 = mk(); let sha = true; try { g(r2, 'init', '-q', '--object-format=sha256'); } catch { sha = false; }
    if (sha) { fs.writeFileSync(path.join(r2, 'n.txt'), 'one\n'); g(r2, 'add', '.'); expect(bundle(r2)).toContain('+one'); }
  });
});

describe('S1 diff/listing race', () => {
  it('omits the diff and records (git diff) when the listing changed during bundling', () => {
    const skipped = [];
    expect(sol.diffIfListingStable('PATCH', 'M\0a\0', 'M\0a\0M\0.env\0', skipped)).toBe('[diff omitted: worktree changed while bundling]');
    expect(skipped).toEqual(['(git diff)']);
  });
  it('keeps the diff when the listing is unchanged', () => {
    const skipped = [];
    expect(sol.diffIfListingStable('PATCH', 'M\0a\0', 'M\0a\0', skipped)).toBe('PATCH');
    expect(skipped).toEqual([]);
  });
  it('patch headers naming a withheld path are rejected; ordinary paths pass', () => {
    const sens = (p) => p.endsWith('.env');
    expect(sol.patchPathsAllowed('diff --git a/src/a.js b/src/a.js\n+1\n', sens)).toBe(true);
    expect(sol.patchPathsAllowed('diff --git a/x b/x\n+1\ndiff --git a/old.txt b/conf/.env\n+K=1\n', sens)).toBe(false);
  });
  it('a failing git diff is reported as unavailable, never as an empty diff', () => {
    const d = seed('one', mk());
    fs.writeFileSync(path.join(d, 'a.txt'), '2\n');
    // --no-ext-diff patch fails when the configured diff driver errors; force via an invalid diff.algorithm
    g(d, 'config', 'diff.algorithm', 'not-an-algorithm');
    const out = bundle(d);
    expect(out).not.toContain('# DIFF vs HEAD\n(none)');
    expect(out).toMatch(/diff unavailable: git diff failed|diff omitted: could not list changed files/);
  });
  it('real bundle of a quiet repo still carries the diff', () => {
    const d = seed('one', mk());
    fs.writeFileSync(path.join(d, 'a.txt'), '2\n');
    expect(bundle(d)).toContain('+2');
  });
});

describe('B3 redactReason / B6 config / B9 args / B10 catalog', () => {
  it('B3 picks the error line over the banner and redacts new secret forms', () => {
    expect(sol.redactReason('OpenAI Codex v1\nmodel: x\nERROR: 429 quota exceeded for model x\nError: exec failed')).toBe('ERROR: 429 quota exceeded for model x');
    const r = sol.redactReason('401 unauthorized api_key: hunter2 "token": "tok123" password=pw9 Authorization: Basic QWxhZGRpbg==');
    for (const s of ['hunter2', 'tok123', 'pw9', 'QWxhZGRpbg']) expect(r).not.toContain(s);
    expect(sol.redactReason('401 Bearer sk-secret123 key=abcd')).not.toMatch(/sk-secret123|abcd/);
    expect(sol.redactReason('only line')).toBe('only line');
    expect(sol.redactReason('workdir: /tmp/x404 author\nERROR: unexpected status 429 Too Many Requests: quota exceeded')).toContain('429');
    expect(sol.redactReason('error "token": "a\\"bsecret" x')).not.toMatch(/bsecret|a\\"/);
    expect(sol.redactReason('Authorization: Basic dXNlcjpwYXNz')).not.toContain('dXNlcjpwYXNz');
    expect(sol.redactReason('workdir: /tmp/error-logs\nERROR: operation aborted')).toBe('ERROR: operation aborted');
    expect(sol.redactReason('429 Too Many Requests\nError: exec failed')).toBe('429 Too Many Requests');
  });
  it('B6 bad numbers/effort fall back to defaults; valid kept', () => {
    setCfg({ timeoutMs: true, maxRounds: true, effort: true });
    expect(sol.readSolReviewConfig(tmp)).toMatchObject({ timeoutMs: 600000, maxRounds: 3, effort: 'high' });
    setCfg({ effort: '1', timeoutMs: '5000', maxRounds: 2 });
    expect(sol.readSolReviewConfig(tmp)).toMatchObject({ timeoutMs: 5000, maxRounds: 2, effort: 'high' });
    setCfg({ effort: 'medium', timeoutMs: '600000', maxRounds: 'abc' });
    expect(sol.readSolReviewConfig(tmp)).toMatchObject({ effort: 'medium', timeoutMs: 600000, maxRounds: 3 });
  });
  it('B6 effort reaches codex argv as a TOML string', async () => {
    setCfg({ effort: 'medium' });
    const log = path.join(tmp, 'argv.log'); process.env.FAKE_CODEX_LOG = log;
    seed('x', tmp);
    fs.appendFileSync(path.join(tmp, '.git/info/exclude'), 'bin/\ncodexhome/\n.ukit/\n');
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const rd = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(rd, { recursive: true });
    fs.writeFileSync(path.join(rd, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
    await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p' });
    expect(fs.readFileSync(log, 'utf8')).toContain('model_reasoning_effort=\\"medium\\"');
  });
  it('B9 --key=value parsing keeps later tokens', () => {
    const m = sol._parseArgsForTest(['--plan-file=a=b.md', '--session', 'S', 'x']);
    expect(m['plan-file']).toBe('a=b.md'); expect(m.session).toBe('S'); expect(m._).toEqual(['x']);
    const o = sol._parseArgsForTest(['--plan-file=a=b.md', '--session', 'S', '--file=x', '--file', 'y', '--session=z', 'rest']);
    expect(o['plan-file']).toBe('a=b.md'); expect(o.file).toEqual(['x', 'y']); expect(o.session).toBe('z'); expect(o._).toEqual(['rest']);
  });
  it('B10 relative model_catalog_json resolves under CODEX_HOME, also when it starts with a byte order mark', async () => {
    fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), 'model_catalog_json = "cat.json"\n');
    fs.writeFileSync(path.join(tmp, 'codexhome/cat.json'), JSON.stringify({ models: [{ slug: 'unic-sol' }] }));
    const spawnFn = async (cmd, args) => ({ status: 0, stdout: args.includes('--help') ? '--output-schema --sandbox' : 'ok', stderr: '', error: null });
    const check = () => sol.preflight({ projectRoot: tmp, env: { ...process.env, CODEX_HOME: path.join(tmp, 'codexhome') }, spawn: spawnFn, probe: false });
    expect((await check()).ok).toBe(true);
    fs.writeFileSync(path.join(tmp, 'codexhome/cat.json'), `\uFEFF${JSON.stringify({ models: [{ slug: 'unic-sol' }] })}`);
    expect((await check()).ok).toBe(true);
  });
});

describe('B5 lock', () => {
  // pid of a process that has already exited (spawnSync reaps it): provably dead holder, one spawn for the block
  let deadPid;
  beforeAll(() => { const r = spawnSync(process.execPath, ['-e', '0']); expect(r.status).toBe(0); deadPid = r.pid; });
  const lockPath = () => path.join(tmp, 'state.json.lock');
  const writeLock = (info, ageSec) => { fs.writeFileSync(lockPath(), JSON.stringify(info)); const t = new Date(Date.now() - ageSec * 1000); fs.utimesSync(lockPath(), t, t); };
  it('live holder with an old lock is never stolen: waiter times out, lock intact', async () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(()=>{},20000)'], { stdio: 'ignore' });
    try {
      writeLock({ pid: child.pid, host: os.hostname(), token: 'live' }, 60);
      process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS = '10';
      let err; try { sol._withLockForTest(path.join(tmp, 'state.json'), () => 1); } catch (e) { err = e; }
      expect(err?.code).toBe('SOL_LOCK_TIMEOUT');
      expect(JSON.parse(fs.readFileSync(lockPath(), 'utf8')).token).toBe('live');
    } finally { child.kill('SIGKILL'); }
  });
  it('dead holder with an old lock is recovered', () => {
    const pid = deadPid;
    writeLock({ pid, host: os.hostname(), token: 'dead' }, 60);
    expect(sol._withLockForTest(path.join(tmp, 'state.json'), () => 'ran')).toBe('ran');
    expect(fs.existsSync(lockPath())).toBe(false);
    writeLock({ pid, host: os.hostname(), token: '' }, 60);
    process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS = '10';
    let e2; try { sol._withLockForTest(path.join(tmp, 'state.json'), () => 1); } catch (e) { e2 = e; }
    expect(e2?.code).toBe('SOL_LOCK_TIMEOUT'); // incomplete metadata waits for the hard limit
  });
  it('.steal held + stealable dead lock: waiter times out within the deadline (no spin)', () => {
    const pid = deadPid;
    writeLock({ pid, host: os.hostname(), token: 'dead' }, 60);
    fs.writeFileSync(`${lockPath()}.steal`, '');
    process.env.UKIT_SOL_REVIEW_LOCK_WAIT_MS = '15';
    const t0 = Date.now(); let err; try { sol._withLockForTest(path.join(tmp, 'state.json'), () => 1); } catch (e) { err = e; }
    expect(err?.code).toBe('SOL_LOCK_TIMEOUT'); expect(Date.now() - t0).toBeLessThan(300);
    const old = new Date(Date.now() - 6000); fs.utimesSync(`${lockPath()}.steal`, old, old);
    try { sol._withLockForTest(path.join(tmp, 'state.json'), () => 1); } catch { /* timeout expected */ }
    expect(fs.existsSync(`${lockPath()}.steal`)).toBe(true); // another reaper's mutex is never expired early
  });
  it('a lock replaced between re-check and rename survives the steal', () => {
    const pid = deadPid;
    writeLock({ pid, host: os.hostname(), token: 'dead' }, 60);
    sol._stealLockForTest(lockPath(), () => { fs.unlinkSync(lockPath()); fs.writeFileSync(lockPath(), JSON.stringify({ pid: process.pid, host: os.hostname(), token: 'fresh' })); });
    expect(JSON.parse(fs.readFileSync(lockPath(), 'utf8')).token).toBe('fresh');
    expect(fs.readdirSync(tmp).filter((f) => f.endsWith('.stale') || f.endsWith('.steal'))).toEqual([]);
  });
  it('a replaced lock is not removed by the earlier holder', () => {
    sol._withLockForTest(path.join(tmp, 'state.json'), () => { fs.writeFileSync(lockPath(), JSON.stringify({ pid: 1, host: 'other', token: 'next' })); });
    expect(JSON.parse(fs.readFileSync(lockPath(), 'utf8')).token).toBe('next');
    expect(fs.readdirSync(tmp).filter((f) => /\.(rel|stale|steal)$/.test(f))).toEqual([]);
  });
});

describe('B7 gate / B8 BOM / mirrors', () => {
  it('B7 post-preflight "needs a goal" block leaves no claim-only state file', async () => {
    seed('x', tmp);
    const rd = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(rd, { recursive: true });
    const route = path.join(rd, `${SID}.json`);
    fs.writeFileSync(route, JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
    process.env.FAKE_RM_ROUTE = route;
    const r = await gate.runHook({
      projectRoot: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
      payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: '', session_id: SID },
    });
    expect(r.code).toBe(2); expect(JSON.parse(r.stdout).reason).toContain('chưa có mục tiêu');
    expect(fs.existsSync(route)).toBe(false); // the fake probe ran and removed the route
    expect(sol.readSolState(tmp, SID)).toBeNull();
    const sdir = path.join(tmp, '.ukit/storage/sol-review');
    expect(fs.existsSync(sdir) ? fs.readdirSync(sdir).filter((f) => f.endsWith('.json') && f !== 'models') : []).toEqual([]);
  });
  it('B8 BOM counter and plan files are accepted by the CLI and hash like the no-BOM plan', () => {
    seed('x', tmp);
    fs.appendFileSync(path.join(tmp, '.git/info/exclude'), 'bin/\ncodexhome/\n.ukit/\n*.md\n*.json\n');
    sol.writeActivation(tmp, { sessionId: SID, goal: 'g', details: {} });
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    const rd = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(rd, { recursive: true });
    fs.writeFileSync(path.join(rd, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1' }));
    fs.writeFileSync(path.join(tmp, 'c.json'), '\uFEFF[]'); fs.writeFileSync(path.join(tmp, 'p.md'), '\uFEFFplan');
    const env = { ...process.env, CLAUDE_CODE_SESSION_ID: SID, UKIT_HARNESS: 'claude' };
    const r = spawnSync(process.execPath, [RT, 'plan', '--session', SID, '--root', tmp, '--plan-file', path.join(tmp, 'p.md'), '--counter-file', path.join(tmp, 'c.json')], { encoding: 'utf8', env, cwd: tmp });
    expect(JSON.parse(r.stdout)).toMatchObject({ status: 'done', verdict: 'ĐỒNG Ý' });
    const st = sol.readSolState(tmp, SID); const pl = Object.values(st.tasks).pop().plan;
    const crypto = require('node:crypto');
    expect(pl.hash).toBe(crypto.createHash('sha256').update('plan').digest('hex'));
    expect(pl.text).toBe('plan');
  });
  it('mirrors stay byte-identical to the template canon', () => {
    for (const rel of ['.claude/ukit/runtime/sol-review.mjs', '.claude/hooks/sol-review-gate.mjs']) {
      expect(fs.readFileSync(path.join(ROOT, rel)).equals(fs.readFileSync(path.join(ROOT, 'template_project', rel)))).toBe(true);
    }
  });
});

describe('solObligations after plan approval', () => {
  it('does not report counter-review pending for an approved plan phase', () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solob-'));
    try {
      const sid = 'sid-ob'; const tid = 'task-ob';
      const f = { id: 'R-aaaaaaaa', severity: 'minor', blocking: false, status: 'OPEN', counter: null, history: [] };
      const st = { schema: 'ukit-sol-review/1', sessionId: sid, activeTaskId: tid, tasks: { [tid]: { goal: 'g', plan: { verdict: 'ĐỒNG Ý', hash: 'h' }, final: null, jobs: [], cancelled: false,
        review: { plan: { rounds: 3, roundsSinceApproval: 0, everApproved: true, outcome: 'PRIMARY_DECISION', findings: [f] } } } } };
      fs.mkdirSync(path.join(d, '.ukit/storage/sol-review'), { recursive: true });
      fs.writeFileSync(path.join(d, '.ukit/storage/sol-review', `${sid}.json`), JSON.stringify(st));
      expect(sol.solObligations(d, sid, tid).counterPending).toEqual([]);
      st.tasks[tid].plan.verdict = 'PHẢN BIỆN'; st.tasks[tid].review.plan.outcome = 'CHANGES_REQUESTED';
      fs.writeFileSync(path.join(d, '.ukit/storage/sol-review', `${sid}.json`), JSON.stringify(st));
      expect(sol.solObligations(d, sid, tid).counterPending).toEqual(['R-aaaaaaaa']);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});
