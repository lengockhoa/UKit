import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  scanText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from '../../src/core/sensitiveValueScanner.js';

const sha256 = (v) => createHash('sha256').update(v).digest('hex');

// One fixture per high-confidence class, matching sensitive-data-guard.sh TOKEN_PATTERNS.
const AWS_KEY = 'AKIAIOSFODNN7EXAMPLE'; // AKIA + 16
const GHP = `ghp_${'a1B2c3'.repeat(5)}`; // 30 chars after prefix
const GITHUB_PAT = `github_pat_${'Xy9_'.repeat(6)}`; // 24 chars
const GLPAT = `glpat-${'Ab3-_' .repeat(5)}`; // 25 chars
const SLACK = `xoxb-${'1234567890ab'}`; // ≥10
const STRIPE = `sk_live_${'4eC39HiyLyjWijnajMigCwTS'}`; // 24 chars
const GOOGLE = `AIza${'SyD4kJh8F2nQpR7sT1uVwXyZ0aB'}`; // >20
const JWT = `eyJ${'hbGciOiJIUzI1NiIs'}.${'c3ViIjoixMjM0NTY3ODkw'}.${'SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV'}`;
const PRIVKEY = '-----BEGIN RSA PRIVATE KEY-----';
const PEM_BLOCK = [
  '-----BEGIN RSA PRIVATE KEY-----',
  'MIIBOgIBAAJBAKj34GkxFhD90vcNLYLInFEX6Ppy1tPf9Cnzj4p4WGeKLs1Pt8Qu',
  '-----END RSA PRIVATE KEY-----',
].join('\n');
const GENERIC_CRED = 'api_key=AbCdEfGh12345678';


describe('scanText — high-confidence classes', () => {
  const cases = [
    ['AWS access key id', AWS_KEY],
    ['GitHub token', GHP],
    ['GitHub fine-grained token', GITHUB_PAT],
    ['GitLab token', GLPAT],
    ['Slack token', SLACK],
    ['Stripe live key', STRIPE],
    ['Google API key', GOOGLE],
    ['JWT', JWT],
    ['private key block', PRIVKEY],
  ];
  for (const [label, secret] of cases) {
    it(`detects ${label}`, () => {
      const res = scanText(`prefix ${secret} suffix`);
      expect(res.hasSecret).toBe(true);
      expect(res.labels).toContain(label);
    });
  }
});

describe('scanText — TASK-002 new patterns', () => {
  it('detects a whole multiline private-key block as private-key-block', () => {
    const res = scanText(`cert:\n${PEM_BLOCK}\nend`);
    expect(res.hasSecret).toBe(true);
    expect(res.labels).toContain('private-key-block');
  });
  it('detects generic key=value credentials as generic-credential', () => {
    for (const text of [
      GENERIC_CRED,
      'password: "Xy9_AbCdEfGh1234"',
      "secret='Zz9yXx8wVv7uTt6s'",
      'auth_token = QwErTyUiOp123456',
    ]) {
      const res = scanText(text);
      expect(res.hasSecret, text).toBe(true);
      expect(res.labels).toContain('generic-credential');
    }
  });
  it('does not flag short or prose credentials', () => {
    for (const text of [
      'password = "hunter2"',
      'api_key=short',
      'the secret sauce recipe',
    ]) {
      const res = scanText(text);
      expect(res.labels, text).not.toContain('generic-credential');
    }
  });
});

describe('scanText — SHA-256 exact-value allowlist', () => {
  it('allowlisted secret value is not flagged', () => {
    const res = scanText(`key is ${AWS_KEY}`, { allowlistHashes: [sha256(AWS_KEY)] });
    expect(res.hasSecret).toBe(false);
    expect(res.allowed).toBe(true);
    expect(res.labels).toEqual([]);
  });

  it('non-allowlisted lookalike is still flagged', () => {
    const other = 'AKIAZZZZZZZZZZZZZZZZ';
    const res = scanText(`key is ${other}`, { allowlistHashes: [sha256(AWS_KEY)] });
    expect(res.hasSecret).toBe(true);
    expect(res.labels).toContain('AWS access key id');
  });

  it('partial hashes or non-exact matches do not allowlist', () => {
    const res = scanText(AWS_KEY, { allowlistHashes: [sha256(AWS_KEY).slice(0, 12), 'deadbeef'] });
    expect(res.hasSecret).toBe(true);
  });
});

describe('isSensitiveDataGateEnabled', () => {
  it('returns false only for explicit security.sensitiveDataGate === false', () => {
    expect(isSensitiveDataGateEnabled({ security: { sensitiveDataGate: false } })).toBe(false);
  });
  it('returns true for missing/true/other values', () => {
    expect(isSensitiveDataGateEnabled(null)).toBe(true);
    expect(isSensitiveDataGateEnabled({})).toBe(true);
    expect(isSensitiveDataGateEnabled({ security: {} })).toBe(true);
    expect(isSensitiveDataGateEnabled({ security: { sensitiveDataGate: true } })).toBe(true);
    expect(isSensitiveDataGateEnabled({ security: { sensitiveDataGate: 'false' } })).toBe(true);
  });
  it('gate-off scan reports no detection (exit-0 semantics)', () => {
    const config = { security: { sensitiveDataGate: false } };
    const res = scanText(AWS_KEY, { gateEnabled: isSensitiveDataGateEnabled(config) });
    expect(res.hasSecret).toBe(false);
    expect(res.labels).toEqual([]);
  });
});

describe('loadSensitiveAllowlist', () => {
  it('reads SHA-256 value hashes from injected config', () => {
    const config = { security: { allowlist: { values: [sha256(AWS_KEY), 'not-a-hash', 42] } } };
    const hashes = loadSensitiveAllowlist(config);
    expect(hashes).toContain(sha256(AWS_KEY));
    expect(hashes).not.toContain('not-a-hash');
    expect(hashes).toHaveLength(1);
  });
  it('returns [] for missing config', () => {
    expect(loadSensitiveAllowlist(null)).toEqual([]);
    expect(loadSensitiveAllowlist({})).toEqual([]);
  });
  it('end-to-end: config allowlist suppresses exact secret', () => {
    const config = { security: { allowlist: { values: [sha256(GHP)] } } };
    const res = scanText(`token ${GHP}`, { allowlistHashes: loadSensitiveAllowlist(config) });
    expect(res.hasSecret).toBe(false);
  });
});

describe('scanText — benign and ambiguous input', () => {
  it('does not match ordinary prose', () => {
    const res = scanText('The quick brown fox jumps over the lazy dog. password = "hunter2" token = abc123');
    expect(res.hasSecret).toBe(false);
    expect(res.labels).toEqual([]);
  });
  it('does not match short tokens or partial prefixes', () => {
    const res = scanText('AKIAEXAMPLE gh_short glpat-abc xoxb-12 sk_live_short AIza123');
    expect(res.hasSecret).toBe(false);
  });
  it('does not match AWS-like prefix embedded in base64/blob', () => {
    const res = scanText(`AAAA${AWS_KEY}BBBB+/_-`);
    // AKIA bounded by base64 chars must NOT stand alone-match per hook boundary rules
    const res2 = scanText(`zz${AWS_KEY}zz`);
    expect(res2.hasSecret).toBe(false);
    expect(res.hasSecret).toBe(false);
  });
});

describe('scanText — leak safety', () => {
  it('result carries no secret material', () => {
    const res = scanText(`use ${AWS_KEY} and ${STRIPE}`);
    const serialized = JSON.stringify(res);
    for (const secret of [AWS_KEY, STRIPE]) {
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain(secret.slice(0, 8));
      expect(serialized).not.toContain(secret.slice(-8));
      expect(serialized).not.toContain(sha256(secret));
      expect(serialized).not.toContain(sha256(secret).slice(0, 12));
    }
    // labels only — no value/excerpt fields
    expect(Object.keys(res).sort()).toEqual(['allowed', 'hasSecret', 'labels']);
    for (const label of res.labels) {
      expect(label).not.toContain(AWS_KEY);
      expect(label).not.toContain(STRIPE);
    }
  });
});
