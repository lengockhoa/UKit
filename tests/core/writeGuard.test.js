import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  guardWritePayload,
  redactWritePayload,
} from '../../src/core/memory/writeGuard.js';

const sha256 = (v) => createHash('sha256').update(v).digest('hex');

// Synthetic secret-shaped fixtures — never real values.
const API_KEY = `sk-ant-${'k9Xw2'.repeat(6)}`;
const PEM_BLOCK = [
  '-----BEGIN RSA PRIVATE KEY-----',
  'MIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX6Ppy1tPf9Cnzj4p4WGeKLs1Pt8Qu',
  'KUpRKfFLfRYC9AIKjbJTWit+CqvjWYzvQwECAwEAAQJAIJLixBy2qpFoS4DSmoEm',
  '-----END RSA PRIVATE KEY-----',
].join('\n');
const GENERIC_CRED = `api_key=AbCdEfGh12345678`;

const cleanPayload = () => ({
  text: 'remember that the deploy window is Friday',
  meta: { note: 'user prefers concise summaries', nested: { tags: ['deploy', 'friday'] } },
  evidence: [{ locator: 'session:2026-09-25#msg-12', fingerprint: 'fp-benign-1' }],
});

describe('guardWritePayload', () => {
  it('case 1: clean payload passes', () => {
    expect(guardWritePayload(cleanPayload())).toEqual({ ok: true });
  });

  it('case 2: secret in meta.note is rejected with labels only', () => {
    const payload = cleanPayload();
    payload.meta.note = `token is ${API_KEY}`;
    const res = guardWritePayload(payload);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('secret-detected');
    expect(res.labels).toContain('OpenAI/Anthropic-style API key');
    expect(JSON.stringify(res)).not.toContain(API_KEY);
    expect(JSON.stringify(res)).not.toContain(API_KEY.slice(0, 10));
  });

  it('case 3: multiline private-key block in text is detected', () => {
    const payload = cleanPayload();
    payload.text = `here is the key:\n${PEM_BLOCK}\nend`;
    const res = guardWritePayload(payload);
    expect(res.ok).toBe(false);
    expect(res.labels).toContain('private-key-block');
  });

  it('case 4: generic credential in evidence locator is detected', () => {
    const payload = cleanPayload();
    payload.evidence[0].locator = GENERIC_CRED;
    const res = guardWritePayload(payload);
    expect(res.ok).toBe(false);
    expect(res.labels).toContain('generic-credential');
  });

  it('case 5: allowlisted value passes; gate off passes through', () => {
    const payload = cleanPayload();
    payload.text = `key ${API_KEY}`;
    const allowCfg = { security: { allowlist: { values: [sha256(API_KEY)] } } };
    expect(guardWritePayload(payload, { config: allowCfg })).toEqual({ ok: true });
    const offCfg = { security: { sensitiveDataGate: false } };
    expect(guardWritePayload(payload, { config: offCfg })).toEqual({ ok: true });
  });

  it('non-object / non-string input passes through', () => {
    for (const input of [null, undefined, 42, 'plain string', []]) {
      expect(guardWritePayload(input)).toEqual({ ok: true });
    }
    expect(guardWritePayload({ text: 42, meta: 'x' })).toEqual({ ok: true });
  });
});

describe('redactWritePayload', () => {
  it('clean payload passes through untouched', () => {
    const payload = cleanPayload();
    const res = redactWritePayload(payload);
    expect(res.redacted).toBe(false);
    expect(res.labels).toEqual([]);
    expect(res.payload).toEqual(payload);
  });

  it('case 3: private-key block redacts to a single [REDACTED:private-key-block] span', () => {
    const payload = cleanPayload();
    payload.text = `key:\n${PEM_BLOCK}\ndone`;
    const res = redactWritePayload(payload);
    expect(res.redacted).toBe(true);
    expect(res.labels).toContain('private-key-block');
    expect(res.payload.text).toBe('key:\n[REDACTED:private-key-block]\ndone');
    expect(res.payload.text).not.toContain('PRIVATE KEY-----');
  });

  it('case 4: generic credential in evidence locator is redacted', () => {
    const payload = cleanPayload();
    payload.evidence[0].locator = `see ${GENERIC_CRED} here`;
    const res = redactWritePayload(payload);
    expect(res.redacted).toBe(true);
    expect(res.labels).toContain('generic-credential');
    expect(res.payload.evidence[0].locator).toBe('see [REDACTED:generic-credential] here');
    expect(res.payload.evidence[0].locator).not.toContain('AbCdEfGh12345678');
  });

  it('case 6: two secret classes → both labels, zero matched substrings in output', () => {
    const payload = cleanPayload();
    payload.text = `a ${API_KEY} b`;
    payload.meta.note = `cred ${GENERIC_CRED}`;
    const res = redactWritePayload(payload);
    expect(res.redacted).toBe(true);
    expect(res.labels).toEqual(
      expect.arrayContaining(['OpenAI/Anthropic-style API key', 'generic-credential']),
    );
    const serialized = JSON.stringify(res);
    for (const secret of [API_KEY, 'AbCdEfGh12345678']) {
      expect(serialized).not.toContain(secret);
    }
    expect(res.payload.text).toBe('a [REDACTED:OpenAI/Anthropic-style API key] b');
  });

  it('does not mutate the input payload', () => {
    const payload = cleanPayload();
    payload.text = `a ${API_KEY} b`;
    const before = JSON.stringify(payload);
    redactWritePayload(payload);
    expect(JSON.stringify(payload)).toBe(before);
  });

  it('gate off → clean passthrough; non-object input → passthrough', () => {
    const payload = cleanPayload();
    payload.text = `key ${API_KEY}`;
    const res = redactWritePayload(payload, { config: { security: { sensitiveDataGate: false } } });
    expect(res).toEqual({ payload, redacted: false, labels: [] });
    for (const input of [null, undefined, 42, 'x']) {
      const r = redactWritePayload(input);
      expect(r.redacted).toBe(false);
      expect(r.labels).toEqual([]);
    }
  });

  it('allowlisted value is left intact', () => {
    const payload = cleanPayload();
    payload.text = `key ${API_KEY}`;
    const config = { security: { allowlist: { values: [sha256(API_KEY)] } } };
    const res = redactWritePayload(payload, { config });
    expect(res.redacted).toBe(false);
    expect(res.payload.text).toBe(`key ${API_KEY}`);
  });
});
