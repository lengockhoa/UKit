// Round 6 bug-hunt regressions: rescue state path, rescue redaction, observability emit, sol-advisor guard/redaction.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const load = (rel) => import(pathToFileURL(path.join(RT, rel)).href);
const rs = await load('rescue/recovery-state.mjs');
const rc = await load('rescue/reconstruct.mjs');
const obs = await load('observability-emit.mjs');
const adv = await load('sol-advisor.mjs');

let tmp;
beforeEach(async () => { tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-r6-')); });
afterEach(async () => { await fsp.rm(tmp, { recursive: true, force: true }); });

describe('rescue/recovery-state stateFile', () => {
  it.each(['..', '.', '...'])('missionId %j stays inside the mission directory', (id) => {
    const missionRoot = path.join(tmp, '.ukit', 'storage', 'mission');
    const rel = path.relative(missionRoot, rs.stateFile(tmp, id));
    expect(rel.startsWith('..')).toBe(false);
    expect(rel.split(path.sep).length).toBe(2);
  });

  it('transition with missionId ".." does not write outside .ukit/storage/mission', async () => {
    const r = await rs.transition({ root: tmp, missionId: '..', from: 'HEALTHY', to: 'PRESSURE', eventId: 'e1' });
    expect(r.ok).toBe(true);
    expect(fs.existsSync(path.join(tmp, '.ukit', 'storage', 'recovery.json'))).toBe(false);
  });
});

describe('rescue/reconstruct redact', () => {
  it.each([
    ['DB_PASSWORD=hunter22xx', 'hunter22xx'],
    ['GITHUB_TOKEN: abcdefgh12', 'abcdefgh12'],
    ['{"password": "hunter22xx"}', 'hunter22xx'],
    ['{"api_key":"abcdef12345"}', 'abcdef12345'],
  ])('hides the value in %j', (text, secret) => {
    expect(rc.redact(text)).not.toContain(secret);
  });
});

describe('observability-emit', () => {
  const emit = async (record) => {
    const out = [];
    const res = await obs.emitOutcomeObserved({ projectRoot: tmp, record, config: {}, deps: { writer: (r) => { out.push(r); return { ok: true }; } } });
    return { res, out };
  };

  it('model.completed (auto-filled payload.resource) is written, not dropped', async () => {
    const { res, out } = await emit({ semantic_name: 'model.completed', payload: {} });
    expect(res.status).toBe('written');
    expect(out).toHaveLength(1);
  });

  it('an explicit payload.resource validates instead of throwing', () => {
    const rec = { record_type: 'fact', semantic_name: 'model.completed', schema_version: 1, record_id: 'r', boot_id: 'b', writer_id: 'w', sequence: 0, wall_time_utc: '2026-01-01T00:00:00Z', importance: 'normal', privacy_class: 'internal', payload: { resource: { value: 1, source: 'PROVIDER' } } };
    expect(obs.validateSemanticRecord(rec).ok).toBe(true);
    rec.payload.resource.source = 'BOGUS';
    expect(obs.validateSemanticRecord(rec).ok).toBe(false);
  });

  it.each([
    'DB_PASSWORD=hunter2abc',
    'DB_PASSWORD="hunter2abc"',
    "STRIPE_SECRET='hunter2abc'",
  ])('payload string %j is redacted', async (v) => {
    const { out } = await emit({ semantic_name: 'tool.completed', payload: { note: v } });
    expect(JSON.stringify(out[0].payload)).not.toContain('hunter2abc');
  });
});

describe('sol-advisor guardItems', () => {
  it('a critical restatement of a concern in the same response is not dropped as duplicate', () => {
    const { items } = adv.guardItems([
      { kind: 'concern', title: 'Missing null check' },
      { kind: 'critical', title: 'Missing null check' },
    ], []);
    expect(items).toHaveLength(1);
    expect(items[0].kind).toBe('critical');
  });
});

describe('sol-advisor failure reason redaction', () => {
  const run = async (stderr) => {
    const spawn = () => {
      const c = new EventEmitter();
      c.stderr = new EventEmitter(); c.stdin = { on() {}, end() {} }; c.pid = 1; c.kill = () => {};
      setTimeout(() => { c.stderr.emit('data', stderr); c.emit('close', 1); }, 10);
      return c;
    };
    return adv.runAdvise({ projectRoot: tmp, sessionId: 'sess-r6', question: 'q', spawn, env: {} });
  };

  it.each([
    ['Error: request failed password: hunter22xx', 'hunter22xx'],
    ['Error: client_secret=abcdef123456 rejected', 'abcdef123456'],
    ['Error: Authorization: Basic dXNlcjpwYXNzd29yZA==', 'dXNlcjpwYXNzd29yZA'],
    ['Error: 401 {"api_key":"abcdef123456"}', 'abcdef123456'],
  ])('reason for %j hides the secret', async (stderr, secret) => {
    const r = await run(stderr);
    // V5-07: auth-shaped errors (401) report `unavailable`; others stay `failed`. Never approval either way.
    expect(['failed', 'unavailable']).toContain(r.status);
    expect(r.reason).not.toContain(secret);
  });
});
