// Validates the committed installed-project observation record (docs/release/evidence/v5-05-06-installed-live-*.json)
// and unit-tests the pure helpers of the repo-only harness scripts/e2e/v5-director-playbook-live.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checksForItem, loadItemMap, redact, redactDeep, roleOf, verdictFor } from '../../scripts/e2e/v5-director-playbook-live.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EVIDENCE = path.join(ROOT, 'docs/release/evidence/v5-05-06-installed-live-2026-12-15.json');
const record = JSON.parse(fs.readFileSync(EVIDENCE, 'utf8'));
const raw = fs.readFileSync(EVIDENCE, 'utf8');
const ok = (id, mode = 'cli', observed = { a: 1 }) => ({ id, ok: true, observed, mode, why: `${id} held` });

describe('v5 installed observation record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe('ukit-v5-installed-observation');
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'hosts', 'layout', 'scenarios', 'items', 'limits']) expect(record[k], k).toBeTruthy();
  });

  it('every item references an existing scenario, with a valid verdict and a reason', () => {
    const ids = new Set(record.scenarios.map((s) => s.id));
    for (const i of record.items) {
      expect(ids.has(i.scenario), i.item).toBe(true);
      expect(['proved', 'not-proved']).toContain(i.verdict);
      expect(String(i.why || '').length, i.item).toBeGreaterThan(0);
    }
  });

  it('every proved item carries non-empty observed data', () => {
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(String(i.observed || '').trim().length, i.item).toBeGreaterThan(0);
  });

  it('item ids are well formed, appear once and fit the 346-id ledger with the notProvable list', () => {
    const ids = record.items.map((i) => i.item);
    expect(ids.every((x) => /^V5-0[56]:\d+$/.test(x))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    const np = (record.notProvable || []).map((n) => n.item);
    expect(new Set(np).size).toBe(np.length);
    expect(ids.some((x) => np.includes(x))).toBe(false);
    expect(ids.length + np.length).toBeLessThanOrEqual(346);
  });

  it('no notProvable item is marked proved', () => {
    for (const n of record.notProvable || []) expect(n.verdict).not.toBe('proved');
  });

  it('a proved item never rests on a failed or not-run check of its scenario role set', () => {
    const checks = Object.fromEntries(record.scenarios.flatMap((s) => s.checks.map((c) => [c.id, c])));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(i.observed.includes('FAIL') || i.observed.includes('not-run'), i.item).toBe(false);
    expect(Object.keys(checks).length).toBeGreaterThan(50);
  });

  it('the ledger closes exactly the proved items the independent audit accepted', () => {
    const DOC = 'doc:docs/release/evidence/v5-05-06-installed-live-2026-12-15.json';
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item));
    expect(record.items.filter((i) => i.verdict === 'proved').every((i) => ['accepted', 'rejected'].includes(i.audit?.verdict))).toBe(true);
    expect(record.audit.accepted).toBe(accepted.size);
    for (const row of ['V5-05', 'V5-06']) {
      const led = JSON.parse(fs.readFileSync(path.join(ROOT, `docs/release/v5-trace/${row}.json`), 'utf8'));
      const docKey = Object.keys(led.refs).find((k) => led.refs[k] === DOC);
      for (const q of led.requirements) {
        const key = `${row}:${q.id}`;
        const closedHere = q.status === 'done' && (q.evidence ?? []).includes(docKey);
        expect(closedHere, key).toBe(accepted.has(key));
      }
    }
  });

  it('live host turns are labelled live and failures keep their text', () => {
    for (const t of record.hostTurns || []) {
      expect(t.mode).toBe('live');
      if (!t.ok) expect(String(t.failure || '').length, t.id).toBeGreaterThan(0);
    }
    expect((record.hostTurns || []).filter((t) => t.attempted).length).toBeLessThanOrEqual(12);
  });

  it('contains no secret-looking strings and no /Users/<name> or /home/<name> path', () => {
    expect(raw).not.toMatch(/\bsk-[A-Za-z0-9_-]{16,}/);
    expect(raw).not.toMatch(/\b(?:ghp|gho|ghs|github_pat)_[A-Za-z0-9_]{16,}/);
    expect(raw).not.toMatch(/\bnpm_[A-Za-z0-9]{20,}/);
    expect(raw).not.toMatch(/Bearer\s+[A-Za-z0-9._~+/-]{16,}/);
    expect(raw).not.toMatch(/\beyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}\./);
    expect(raw).not.toMatch(/\/Users\/(?!<user>)[^/\s"]+/);
    expect(raw).not.toMatch(/\/home\/(?!<user>)[^/\s"]+/);
    expect(raw).not.toMatch(/ANTHROPIC_AUTH_TOKEN["']?\s*[:=]\s*["']?[A-Za-z0-9]/);
  });
});

describe('harness pure helpers', () => {
  it('verdictFor proves only when every check holds with observed data', () => {
    expect(verdictFor('V5-05:1', 'S01', [ok('S01.a'), ok('S01.b', 'replay')]).verdict).toBe('proved');
    expect(verdictFor('V5-05:1', 'S01', [ok('S01.a'), { ...ok('S01.b'), ok: false, why: 'contradicted' }]).verdict).toBe('not-proved');
  });

  it('verdictFor refuses empty observations, not-run checks and an empty check list', () => {
    expect(verdictFor('x', 'S01', []).verdict).toBe('not-proved');
    expect(verdictFor('x', 'S01', [ok('S01.a', 'cli', '')]).verdict).toBe('not-proved');
    expect(verdictFor('x', 'S01', [{ ...ok('S01.a'), ok: null }]).verdict).toBe('not-proved');
  });

  it('verdictFor states the contradiction text for a failed check', () => {
    const v = verdictFor('x', 'S02', [{ id: 'S02.reconciled', ok: false, observed: { m: 'opus' }, why: 'settings pins opus but config says null', mode: 'cli' }]);
    expect(v.why).toContain('opus');
  });

  it('redact masks the real home, temp root, user paths and secrets', () => {
    // Synthetic user paths are assembled from segments: they are redaction inputs, never touched on disk.
    const alice = ['', 'Users', 'alice'].join('/'); const bob = ['', 'home', 'bob'].join('/'); const root = ['', 'tmp', 'root'].join('/');
    const s = redact(`${alice}/x ${root}/a sk-abcdefghijklmnop1234 Bearer abcdefghijklmnopqrstu ${bob}/y`, { realHome: alice, root });
    expect(s).toContain(['~', 'x'].join('/'));
    expect(s).toContain('$W/a');
    expect(s).toContain(`${['', 'home', '<user>'].join('/')}/y`);
    expect(s).not.toMatch(/sk-abcdefghijklmnop/);
    expect(s).not.toMatch(/Bearer abcdefghijklmnopqrstu/);
  });

  it('redactDeep walks arrays and objects', () => {
    const o = redactDeep({ a: [`${['', 'Users', 'zed'].join('/')}/p`], b: { c: 'token=abcdefghijklmnopqrstuvwx' } }, { realHome: '/nowhere' });
    expect(JSON.stringify(o)).not.toMatch(/zed|abcdefghijklmnopqrstuvwx/);
  });

  it('roleOf maps ledger wording to a role', () => {
    expect(roleOf('Use authorized scoped test fixtures for mutation, failure injection, or recovery along X')).toBe('mut');
    expect(roleOf('something unrelated')).toBeNull();
  });

  it('checksForItem uses only the explicit map; an unmapped item is not-proved with no fallback', () => {
    const checks = { 'S02.a': ok('S02.a'), 'S02.b': ok('S02.b') };
    const r = checksForItem('V5-05:1', 'anything', checks, {});
    expect(r.sel).toEqual([]);
    expect(r.reason).toMatch(/not in the explicit/);
    const map = { 'V5-05:1': { scenario: 'S02', checks: ['a'], basis: 'because a' } };
    const m = checksForItem('V5-05:1', 'anything', checks, map);
    expect(m.sel.map((c) => c.id)).toEqual(['S02.a']);
    expect(m.basis).toBe('because a');
    expect(m.reason).toBeNull();
  });

  it('checksForItem refuses a missing or placeholder mapped check', () => {
    const map = { 'V5-05:1': { scenario: 'S02', checks: ['a', 'gone'], basis: 'b' } };
    expect(checksForItem('V5-05:1', 't', { 'S02.a': ok('S02.a') }, map).reason).toMatch(/missing or placeholder/);
    const ph = { 'S02.a': { id: 'S02.a', ok: null, mode: 'cli', observed: '', why: 'placeholder' } };
    expect(checksForItem('V5-05:1', 't', ph, { 'V5-05:1': { scenario: 'S02', checks: ['a'], basis: 'b' } }).reason).toMatch(/missing or placeholder/);
  });

  it('live-demanding wording needs a passing live check', () => {
    const map = { 'V5-05:1': { scenario: 'S02', checks: ['a'], basis: 'b' } };
    expect(checksForItem('V5-05:1', 'Prove it in real execution', { 'S02.a': ok('S02.a', 'cli') }, map).reason).toMatch(/live/);
    expect(checksForItem('V5-05:1', 'Prove it in real execution', { 'S02.a': ok('S02.a', 'live') }, map).reason).toBeNull();
    expect(checksForItem('V5-05:1', 'Exercise it through a supported boundary', { 'S02.a': ok('S02.a', 'cli') }, map).reason).toBeNull();
  });

  it('the shipped item map gives every entry a scenario, checks and a basis', () => {
    const map = loadItemMap();
    expect(Object.keys(map).length).toBeGreaterThan(100);
    for (const [k, e] of Object.entries(map)) {
      expect(/^V5-0[56]:\d+$/.test(k), k).toBe(true);
      expect(/^S\d\d$/.test(e.scenario), k).toBe(true);
      expect(e.checks.length, k).toBeGreaterThan(0);
      expect(String(e.basis || '').length, k).toBeGreaterThan(0);
    }
  });
});
