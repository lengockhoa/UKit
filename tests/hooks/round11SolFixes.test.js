import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runHook } from '../../template_project/.claude/hooks/security-batch-guard.mjs';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { makeRepo, rm } from '../security/_fixture.js';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const imp = (rel) => import(pathToFileURL(path.join(RT, rel)).href);
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r11s-')));

// Secret-bearing fixtures built at runtime; each has an escape-hostile core.
const CORE = 'ab"cd-secret-xyz\\q9';
const single = JSON.stringify({ password: CORE });
const double = JSON.stringify({ note: single });
const triple = JSON.stringify({ n: double });
const FRAGS = ['cd-secret', 'secret-xyz', 'xyz', 'q9', 'ab\\"cd'];

async function redactors() {
  const mission = (await imp('mission/redact.mjs')).redactText;
  const rescue = (await imp('rescue/classify-failure.mjs')).redact;
  const sw = (await imp('shell-watch.mjs')).redact;
  return { mission: (t) => mission(t).text, rescue, shellWatch: sw };
}

describe('R-fb3f2444 escaped-quote credentials', () => {
  for (const [name, enc] of [['single', single], ['double', double], ['triple', triple]]) {
    for (const who of ['mission', 'rescue', 'shellWatch']) {
      it(`${who} leaves no fragment of a ${name}-encoded secret`, async () => {
        const out = (await redactors())[who](`log ${enc} end`);
        for (const f of FRAGS) expect(out).not.toContain(f);
      });
    }
  }
  it('nested JSON secret with quotes, spaces and a trailing backslash is fully redacted', async () => {
    const v = 'ab"c d\\';
    const s = JSON.stringify({ x: JSON.stringify({ password: v }) });
    const r = await redactors();
    for (const who of ['mission', 'rescue', 'shellWatch']) {
      const out = r[who](s);
      expect(out, who).not.toMatch(/ab|c d/);
      expect(out, who).not.toMatch(/\\{2,}\\?"\}/);
    }
  });
  it('mission/rescue stay linear on 200KB adversarial input', async () => {
    const r = await redactors();
    const inputs = ['password="' + '\\"a'.repeat(70000), 'password=\\"' + 'a\\\\'.repeat(70000), 'token: ' + '"a\\'.repeat(70000), 'a-'.repeat(100000) + 'password='];
    for (const fn of [r.mission, r.rescue, r.shellWatch]) {
      for (const inp of inputs) {
        const t = performance.now();
        fn(inp);
        expect(performance.now() - t).toBeLessThan(200);
      }
    }
  });
  it('plain quoted and unquoted values still redact', async () => {
    const r = await redactors();
    expect(r.mission('password="hunter2hunter2"')).not.toContain('hunter2');
    expect(r.mission('API_KEY=abcdefgh1234')).not.toContain('abcdefgh1234');
    expect(r.rescue("token: 'abcdefgh1234'")).not.toContain('abcdefgh1234');
  });
});

describe('R-5e2d49b7 reserved-id maps use raw keys in null-prototype storage', () => {
  const RESERVED = ['constructor', '_constructor', '__proto__', 'prototype'];
  const polluted = () => ['lastSeq', 'missionId', 'Stop|x'].filter((k) => k in Object.prototype);
  it('mission: reservedSafe is the identity; sessions stay independent across a JSON round trip', async () => {
    const s = await imp('mission/store.mjs');
    for (const id of [...RESERVED, 'normal', '_private']) expect(s.reservedSafe(id)).toBe(id);
    const root = tmp();
    for (const id of RESERVED) s.ensureMission({ projectRoot: root, sessionKey: id });
    const raw = fs.readFileSync(path.join(root, '.ukit/storage/mission/active.json'), 'utf8');
    expect(Object.keys(JSON.parse(raw).sessions).sort()).toEqual([...RESERVED].sort());
    const active = s.readActive(root);
    expect(Object.getPrototypeOf(active.sessions)).toBe(null);
    for (const id of RESERVED) expect(Object.hasOwn(active.sessions, id)).toBe(true);
    expect(polluted()).toEqual([]);
  });
  it('mission: legacy {"_constructor":{lastSeq:73}} is read only by session _constructor', async () => {
    const s = await imp('mission/store.mjs');
    const root = tmp();
    fs.mkdirSync(path.join(root, '.ukit/storage/mission'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/mission/active.json'), JSON.stringify({ v: 1, activeMissionId: 'M-1', sessions: { _constructor: { missionId: 'M-1', lastSeq: 73, _saved: true } } }));
    const active = s.readActive(root);
    expect(Object.hasOwn(active.sessions, 'constructor')).toBe(false);
    expect(active.sessions._constructor.lastSeq).toBe(73);
    s.ensureMission({ projectRoot: root, sessionKey: 'constructor' });
    const back = s.readActive(root);
    expect(back.sessions.constructor.lastSeq).toBe(0);
    expect(back.sessions._constructor.lastSeq).toBe(73);
  });
  it('mission hook lookup finds the raw session key', async () => {
    const s = await imp('mission/store.mjs');
    const root = tmp();
    const { missionId } = s.ensureMission({ projectRoot: root, sessionKey: 'constructor' });
    expect(s.readActive(root).sessions.constructor.missionId).toBe(missionId);
    expect(Object.keys(s.readActive(root).sessions)).toEqual(['constructor']);
  });
  it('loop-state: constructor/_constructor/__proto__ are independent own keys; legacy _constructor not read by constructor', async () => {
    const { recordBlock } = await imp('loop-state.mjs');
    const d = tmp();
    const f = path.join(d, '.ukit/storage/cache/loop-state.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ sessions: { _constructor: { 'Stop|x': { attemptCount: 9, progressFingerprint: 'f', firstBlockedAt: 1, lastBlockedAt: 1, terminal: true } } } }));
    const r = await recordBlock({ projectRoot: d, sessionId: 'constructor', reasonCode: 'x', fingerprint: 'f' });
    for (const id of ['_constructor', '__proto__']) await recordBlock({ projectRoot: d, sessionId: id, reasonCode: 'x', fingerprint: 'f' });
    const j = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(Object.keys(j.sessions).sort()).toEqual(['__proto__', '_constructor', 'constructor']);
    expect(j.sessions.constructor['Stop|x'].attemptCount).toBe(1);
    expect(j.sessions._constructor['Stop|x'].attemptCount).toBe(9);
    expect(polluted()).toEqual([]);
    expect(r).toBeTruthy();
  });
  it('block-breaker: reserved ids round-trip as raw own keys', async () => {
    const { adviseOnBlock } = await imp('block-breaker.mjs');
    const d = tmp();
    fs.mkdirSync(path.join(d, '.ukit/storage'), { recursive: true });
    const prev = process.env.UKIT_BLOCK_BREAKER; delete process.env.UKIT_BLOCK_BREAKER;
    for (const id of RESERVED) adviseOnBlock({ projectRoot: d, payload: { session_id: id, tool_name: 'Bash', tool_input: { command: 'x' } }, reason: 'denied thing here' });
    if (prev !== undefined) process.env.UKIT_BLOCK_BREAKER = prev;
    const j = JSON.parse(fs.readFileSync(path.join(d, '.ukit/storage/cache/block-breaker.json'), 'utf8'));
    expect(Object.keys(j.sessions).sort()).toEqual([...RESERVED].sort());
    expect(polluted()).toEqual([]);
  });
  it('compact-threshold: reserved ids keep independent pressure records; legacy _constructor not read by constructor', async () => {
    const m = await imp('compact-threshold.mjs');
    const base = tmp();
    const f = path.join(base, '.ukit/storage/cache/compact-pressure.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ v: 2, sessions: { _constructor: { sessionTokens: 73, updatedAt: 1 } } }));
    for (const [i, id] of ['constructor', '__proto__'].entries()) await m.writeCompactPressureState(base, { sessionTokens: 5 + i }, { sessionId: id });
    const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(Object.keys(doc.sessions).sort()).toEqual(['__proto__', '_constructor', 'constructor']);
    expect((await m.readCompactPressureState(base, { sessionId: 'constructor' })).sessionTokens).toBe(5);
    expect((await m.readCompactPressureState(base, { sessionId: '__proto__' })).sessionTokens).toBe(6);
    expect(doc.sessions._constructor.sessionTokens).toBe(73);
    expect(polluted()).toEqual([]);
  });
  it('null-prototype object with an own __proto__ key serializes it and assigning does not pollute', () => {
    const o = Object.assign(Object.create(null), JSON.parse('{"__proto__":{"a":1}}'));
    expect(Object.hasOwn(o, '__proto__')).toBe(true);
    expect(JSON.stringify(o)).toBe('{"__proto__":{"a":1}}');
    expect({}.a).toBeUndefined();
  });
});

let root;
afterEach(() => { if (root) rm(root); root = null; });
function activate() {
  root = makeRepo();
  const b = B.saveBatch(root, B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', status: 'open' }, { id: 'F2', file: 'src/routes/admin.js', status: 'open' }], { root }).batches[0]);
  B.approveBatch(root, b.id, { by: 'owner', hash: b.hash }); B.startBatch(root, b.id);
}
const patch = (input, key = 'input') => runHook({ payload: { tool_name: 'Edit', tool_input: { [key]: input } }, projectRoot: root, env: { CLAUDE_PROJECT_DIR: root } });
const mk = (body) => `*** Begin Patch\n${body}\n*** End Patch`;
const denied = (r) => r.stderr.startsWith('BLOCKED');

describe('R-7941d757 apply_patch targets in patch body', () => {
  it('all-allowlisted targets pass', async () => {
    activate();
    const r = await patch(mk('*** Update File: src/routes/user.js\n@@\n-a\n+b'));
    expect(r).toEqual({ code: 0, stdout: '', stderr: '' });
  });
  it('a target outside the batch is denied (first, last, Move to, Add, Delete)', async () => {
    activate();
    expect(denied(await patch(mk('*** Update File: src/core/engine.js\n@@\n-a\n+b')))).toBe(true);
    expect(denied(await patch(mk('*** Update File: src/routes/user.js\n@@\n-a\n+b\n*** Add File: src/core/engine.js\n+x')))).toBe(true);
    expect(denied(await patch(mk('*** Update File: src/routes/user.js\n*** Move to: src/core/engine.js\n@@\n-a\n+b')))).toBe(true);
    expect(denied(await patch(mk('*** Delete File: src/core/engine.js')))).toBe(true);
    expect(denied(await patch(mk('*** Update File: src/routes/user.js\n@@\n-a\n+b'), 'patch'))).toBe(false);
  });
  it('unparseable patch fails closed', async () => {
    activate();
    expect(denied(await patch('*** Begin Patch\n*** End Patch'))).toBe(true);
    expect(denied(await patch('*** Begin Patch\n*** Frobnicate File: x\n*** End Patch'))).toBe(true);
    // an indented/odd-spaced header next to a valid one must not be silently skipped
    expect(denied(await patch(mk('*** Update File: src/routes/user.js\n@@\n-a\n+b\n  *** Add File: src/core/engine.js\n+x')))).toBe(true);
    expect(denied(await patch(mk('*** Update File: src/routes/user.js\n***  Add File: src/core/engine.js\n+x')))).toBe(true);
  });
  it('unified diff targets are checked', async () => {
    activate();
    expect(denied(await patch('--- a/src/core/engine.js\n+++ b/src/core/engine.js\n@@ -1 +1 @@\n-a\n+b\n', 'patch'))).toBe(true);
  });
  it('bridge normalisation lifts patch targets into paths', async () => {
    const src = fs.readFileSync(path.resolve('template_project/.omp/hooks/pre/ukit-bridge.js'), 'utf8');
    expect(src).toMatch(/Update File\|Add File\|Delete File\|Move to/);
  });
});

const PROSE = ['Add a basic implementation of login', 'Weak HTTP Basic authentication enabled'];
async function allRedactors() {
  const r = await redactors();
  const rr = (await imp('sol-review.mjs')).redactReason;
  const adv = (await imp('sol-advisor.mjs')).redactText;
  return { ...r, solReview: rr, solAdvisor: adv };
}

describe('over-broad Bearer/Basic redaction', () => {
  for (const who of ['shellWatch', 'solReview', 'solAdvisor']) {
    it(`${who} keeps "the bearer of bad news" but still redacts a lower-case bearer token`, async () => {
      const fn = (await allRedactors())[who];
      expect(fn('the bearer of bad news')).toBe('the bearer of bad news');
      expect(fn('bearer eyJhbGciOi.x.y')).not.toMatch(/eyJhbGciOi/);
    });
  }
  for (const who of ['mission', 'rescue', 'shellWatch', 'solReview', 'solAdvisor']) {
    it(`${who} leaves credential-free prose unchanged`, async () => {
      const fn = (await allRedactors())[who];
      for (const p of PROSE) expect(fn(p)).toBe(p);
    });
  }
  it('real Bearer/Basic tokens still redact', async () => {
    const r = await allRedactors();
    const tok = 'abcdef0123456789abcdef';
    for (const who of Object.keys(r)) {
      expect(r[who](`Authorization failed with Bearer ${tok} here`)).not.toContain(tok);
      expect(r[who](`header Basic dXNlcjpwYXNzd29yZA== sent`)).not.toContain('dXNlcjpwYXNz');
    }
  });
});

describe('URL userinfo regex is linear everywhere', () => {
  for (const who of ['mission', 'rescue', 'shellWatch', 'solReview', 'solAdvisor']) {
    it(`${who} handles 200KB of a-a-a under 300ms and still redacts userinfo`, async () => {
      const fn = (await allRedactors())[who];
      const t = performance.now();
      fn('a-'.repeat(100000));
      expect(performance.now() - t).toBeLessThan(300);
      expect(fn('conn postgres://admin:hunter2pass@db.example/app')).not.toContain('hunter2pass');
    });
  }
});

describe('Sol r3: quoted credential longer than the 4000 cap', () => {
  it('nested and plain JSON values over the cap leave no tail fragment', async () => {
    const r = await redactors();
    const v = `pre"${'x'.repeat(4500)}endmarker`;
    for (const s of [JSON.stringify({ x: JSON.stringify({ password: v }) }), JSON.stringify({ password: v })]) {
      for (const who of ['mission', 'rescue', 'shellWatch']) {
        const out = r[who](s);
        expect(out, who).not.toMatch(/endmarker|xxxxxxxx/);
      }
    }
  });
});
