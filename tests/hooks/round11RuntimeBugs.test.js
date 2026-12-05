import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const imp = (rel) => import(pathToFileURL(path.join(RT, rel)).href);
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r11-')));

// Fixtures built at runtime so no secret-shaped literal sits in the source file.
const AWS_SECRET = ['wJalrXUtnFEMI', 'K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/');
const BEARER = `Bearer ${'abcdef0123456789'.repeat(2)}`;
const GH = `gh${'p'}_${'a'.repeat(36)}`;
const URLCRED = ['postgres://', 'admin', ':', 'hunter2pass', '@db.example/app'].join('');

describe('round11 mission redactText gaps', () => {
  it('redacts Bearer tokens', async () => {
    const { redactText } = await imp('mission/redact.mjs');
    expect(redactText(`Authorization: ${BEARER}`).text).not.toContain('abcdef0123456789');
  });
  it('redacts URL userinfo passwords', async () => {
    const { redactText } = await imp('mission/redact.mjs');
    expect(redactText(`conn ${URLCRED}`).text).not.toContain('hunter2pass');
  });
  it('redacts SECRET_ACCESS_KEY / secretKey / private_key assignments', async () => {
    const { redactText } = await imp('mission/redact.mjs');
    expect(redactText(`export AWS_SECRET_ACCESS_KEY=${AWS_SECRET}`).text).not.toContain('EXAMPLEKEY');
    expect(redactText('secretKey=abcdefgh1234').text).not.toContain('abcdefgh1234');
    expect(redactText('private_key="abcdefgh1234"').text).not.toContain('abcdefgh1234');
  });
});

describe('round11 rescue redactors', () => {
  it('reconstruct.redact covers Bearer + URL credentials + secretKey', async () => {
    const { redact } = await imp('rescue/reconstruct.mjs');
    if (typeof redact !== 'function') return;
    const out = redact(`${BEARER} ${URLCRED} secretKey=abcdefgh1234`);
    expect(out).not.toContain('abcdef0123456789');
    expect(out).not.toContain('hunter2pass');
    expect(out).not.toContain('abcdefgh1234');
  });
  it('classify-failure.redact strips credential assignments and Bearer tokens', async () => {
    const { redact } = await imp('rescue/classify-failure.mjs');
    const out = redact(`error ${BEARER} password=hunter2pass api_key: abcd1234efgh`);
    expect(out).not.toContain('abcdef0123456789');
    expect(out).not.toContain('hunter2pass');
    expect(out).not.toContain('abcd1234efgh');
  });
});

describe('round11 shell-watch.redact', () => {
  it('redacts JSON-quoted keys with short values', async () => {
    const { redact } = await imp('shell-watch.mjs');
    expect(redact(`echo '{"token":"abc12345"}'`)).not.toContain('abc12345');
    expect(redact('curl -d {"password": "s3cr3t pass"}')).not.toContain('s3cr3t');
  });
  it('redacts URL userinfo', async () => {
    const { redact } = await imp('shell-watch.mjs');
    expect(redact(`git clone ${URLCRED}`)).not.toContain('hunter2pass');
  });
});

describe('round11 sol-review/sol-advisor reason redaction', () => {
  it('redactReason strips vendor tokens and URL credentials', async () => {
    const { redactReason } = await imp('sol-review.mjs');
    expect(redactReason(`error: request failed for ${GH}`)).not.toContain('aaaaaaaa');
    expect(redactReason(`error: cannot reach ${URLCRED}`)).not.toContain('hunter2pass');
  });
});

describe('round11 prototype-pollution via session id', () => {
  it('loop-state.recordBlock with session "__proto__" does not touch Object.prototype', async () => {
    const { recordBlock } = await imp('loop-state.mjs');
    const d = tmp();
    await recordBlock({ projectRoot: d, sessionId: '__proto__', reasonCode: 'x', fingerprint: 'f' });
    expect({}['Stop|x']).toBeUndefined();
    delete Object.prototype['Stop|x'];
  });
  it('block-breaker.adviseOnBlock with session "__proto__" does not touch Object.prototype', async () => {
    const { adviseOnBlock } = await imp('block-breaker.mjs');
    const d = tmp();
    fs.mkdirSync(path.join(d, '.ukit/storage'), { recursive: true });
    const before = Object.keys(Object.prototype).length;
    const prev = process.env.UKIT_BLOCK_BREAKER;
    delete process.env.UKIT_BLOCK_BREAKER;
    adviseOnBlock({ projectRoot: d, payload: { session_id: '__proto__', tool_name: 'Bash', tool_input: { command: 'x' } }, reason: 'denied thing here' });
    if (prev !== undefined) process.env.UKIT_BLOCK_BREAKER = prev;
    const leaked = Object.keys(Object.prototype).slice(before);
    for (const k of leaked) delete Object.prototype[k];
    expect(leaked).toEqual([]);
  });
  it('mission ensureMission persists a "__proto__" session key', async () => {
    const { ensureMission } = await imp('mission/store.mjs');
    const d = tmp();
    ensureMission({ projectRoot: d, sessionKey: '__proto__' });
    const a = JSON.parse(fs.readFileSync(path.join(d, '.ukit/storage/mission/active.json'), 'utf8'));
    expect(Object.keys(a.sessions)).toHaveLength(1);
  });
});

describe('round11 CLI entry through a symlinked path', () => {
  const link = () => {
    const base = tmp();
    const l = path.join(base, 'lnk');
    fs.symlinkSync(path.resolve('template_project/.claude/ukit'), l);
    return { base, rt: path.join(l, 'runtime') };
  };
  const run = (script, args, input = '') => {
    const { base, rt } = link();
    const env = { ...process.env, CLAUDE_CODE_SESSION_ID: 'abc', CLAUDE_PROJECT_DIR: base };
    delete env.UKIT_HARNESS;
    return spawnSync(process.execPath, [path.join(rt, script), ...args], { input, encoding: 'utf8', cwd: base, env });
  };
  it('sol-review.mjs status prints JSON', () => {
    expect(run('sol-review.mjs', ['status', '--session', 'abc']).stdout).toContain('"status":"status"');
  });
  it('pending-confirmation.mjs status prints JSON', () => {
    expect(run('pending-confirmation.mjs', ['status', '--session', 'abc']).stdout).toContain('"status"');
  });
  it('reinject-context.mjs emits its block', () => {
    expect(run('reinject-context.mjs', [], '{}').stdout).toContain('PROJECT CONTEXT');
  });
  it('output-compression.mjs compresses large output', () => {
    const big = Array.from({ length: 3000 }, (_, i) => `line of output ${i}`).join('\n');
    const payload = JSON.stringify({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: big } });
    expect(run('output-compression.mjs', [], payload).stdout).toContain('updatedToolOutput');
  });
});

describe('round11 stdin multibyte chunk split + compact-threshold keys', () => {
  const splitRun = (script, args, obj, base) => new Promise((resolve) => {
    const buf = Buffer.from(JSON.stringify(obj));
    const cut = buf.indexOf(Buffer.from('ế')) + 1; // inside the 3-byte character
    const env = { ...process.env, CLAUDE_PROJECT_DIR: base };
    delete env.UKIT_HARNESS;
    const c = spawn(process.execPath, [path.join(RT, script), ...args], { cwd: base, env });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out));
    c.stdin.write(buf.subarray(0, cut));
    setTimeout(() => c.stdin.end(buf.subarray(cut)), 150);
  });
  it('compact-threshold prompt keeps a multibyte session id intact across chunks', async () => {
    const base = tmp();
    await splitRun('compact-threshold.mjs', ['prompt'], { session_id: 'sế1', prompt: 'hello world '.repeat(20) }, base);
    const doc = JSON.parse(fs.readFileSync(path.join(base, '.ukit/storage/cache/compact-pressure.json'), 'utf8'));
    expect(Object.keys(doc.sessions || {})).toContain('sế1');
  });
  it('reinject-context PreCompact keeps a multibyte session id intact across chunks', async () => {
    const base = tmp();
    await splitRun('reinject-context.mjs', [], { hook_event_name: 'PreCompact', session_id: 'sế1' }, base);
    const f = path.join(base, '.ukit/storage/cache/compact-pressure.json');
    const keys = fs.existsSync(f) ? Object.keys(JSON.parse(fs.readFileSync(f, 'utf8')).sessions || {}) : [];
    expect(keys.some((k) => k.includes('�'))).toBe(false);
    expect(keys).toContain('sế1');
  });
  it('output-compression keeps multibyte output intact across chunks', async () => {
    const base = tmp();
    const big = Array.from({ length: 3000 }, (_, i) => `ế line ${i}`).join('\n');
    const out = await splitRun('output-compression.mjs', [], { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: { stdout: big } }, base);
    expect(out).toContain('updatedToolOutput');
    expect(out).not.toContain('�');
  });
  it('compact-threshold pressure doc does not use __proto__ as a session record key', async () => {
    const m = await imp('compact-threshold.mjs');
    const base = tmp();
    await m.writeCompactPressureState(base, { sessionTokens: 5 }, { sessionId: '__proto__' });
    const doc = JSON.parse(fs.readFileSync(path.join(base, '.ukit/storage/cache/compact-pressure.json'), 'utf8'));
    expect(Object.keys(doc.sessions)).toHaveLength(1);
    const back = await m.readCompactPressureState(base, { sessionId: '__proto__' });
    expect(back.sessionTokens).toBe(5);
    expect(Object.getPrototypeOf({}).sessionTokens).toBeUndefined();
  });
  it('compact-threshold.mjs CLI runs through a symlinked path', () => {
    const base = tmp();
    const l = path.join(base, 'lnk');
    fs.symlinkSync(path.resolve('template_project/.claude/ukit'), l);
    const env = { ...process.env, CLAUDE_PROJECT_DIR: base };
    delete env.UKIT_HARNESS;
    spawnSync(process.execPath, [path.join(l, 'runtime/compact-threshold.mjs'), 'prompt'], { input: JSON.stringify({ session_id: 'abc', prompt: 'hello world '.repeat(20) }), encoding: 'utf8', cwd: base, env });
    expect(fs.existsSync(path.join(base, '.ukit/storage/cache/compact-pressure.json'))).toBe(true);
  });
  it('sol-review status --session (no value) exits 0 without a TypeError', () => {
    const base = tmp();
    const r = spawnSync(process.execPath, [path.join(RT, 'sol-review.mjs'), 'status', '--session'], { encoding: 'utf8', cwd: base, env: { ...process.env, CLAUDE_PROJECT_DIR: base, CLAUDE_CODE_SESSION_ID: 'abc' } });
    expect(r.status).toBe(0);
    expect(r.stderr).not.toMatch(/TypeError/);
  });
});
