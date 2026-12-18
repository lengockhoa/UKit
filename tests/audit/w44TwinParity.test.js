import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as srcAccept from '../../src/decision/accept.js';
import * as canonAccept from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import * as srcLease from '../../src/decision/lease.js';
import * as canonLease from '../../template_project/.claude/ukit/runtime/decision-lease.mjs';
import * as srcTier from '../../src/index/tierSelection.js';
import * as canonTier from '../../template_project/.claude/ukit/index/tier-selection.mjs';
import { grantEscalationLease, consumeEscalationLease, expireEscalationLease } from '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';

// Duplicate-vs-canonical behaviour: the src twins and the shipped runtime modules give the same values,
// errors and effects for normal and edge input, every caller reaches the single implementation, and the
// older unique regressions still catch the defects they were written for.
import { resolveDirector } from '../../src/core/runtimeConfig.js';
import { resolveDirectorBinding } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const ACCEPT = path.join(ROOT, 'template_project/.claude/ukit/index/decision-accept.mjs');
const LEASE = path.join(ROOT, 'template_project/.claude/ukit/runtime/decision-lease.mjs');
const TIER = path.join(ROOT, 'template_project/.claude/ukit/index/tier-selection.mjs');
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w44-twin-')); roots.push(d); return d; };
const errorOf = (fn) => { try { fn(); return null; } catch (e) { return { name: e.name, message: e.message }; } };

const KEY = 'route.intent-kind.v1';
const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {} };
const ans = (o) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna', answers: [{ decisionKey: KEY, validationStatus: 'valid', ...o }] });
const ACCEPT_CASES = [
  { name: 'applied', args: { result: ans({ value: 'fix', confidence: 0.95 }) } },
  { name: 'low', args: { result: ans({ value: 'fix', confidence: 0.5 }) } },
  { name: 'no-confidence', args: { result: ans({ value: 'fix' }) } },
  { name: 'off-candidate', args: { result: ans({ value: 'deploy', confidence: 0.99 }) } },
  { name: 'invalid', args: { result: ans({ value: 'fix', confidence: 0.99, validationStatus: 'invalid' }) } },
  { name: 'uncalibrated', args: { result: ans({ value: 'fix', probabilities: { fix: 0.97, docs: 0.03 }, calibration: 'uncalibrated' }) } },
  { name: 'tie', args: { result: ans({ value: 'fix', probabilities: { fix: 0.5, docs: 0.48 } }) } },
  { name: 'timeout', args: { result: { status: 'timeout' } } },
  { name: 'rejected', args: { result: { status: 'rejected' } } },
  { name: 'no-answer', args: { result: { status: 'accepted', answers: [] } } },
  { name: 'null', args: { result: null } },
  { name: 'no-baseline', args: { deterministicValue: null, result: ans({ value: 'fix', confidence: 0.95 }) } },
  { name: 'disabled', args: { policy: { ...policy, enabled: false }, result: ans({ value: 'fix', confidence: 0.95 }) } },
  { name: 'guard', args: { guard: () => false, result: ans({ value: 'fix', confidence: 0.95 }) } },
];
const run = (mod, args) => mod.decideAcceptance({ decisionKey: KEY, deterministicValue: 'docs', candidates: ['fix', 'docs'], policy, ...args });

describe('equivalent normal and edge inputs through the suspected duplicates', () => {
  // V5-13 #262
  // V5-13 #62
  it('accept decisions give identical values, reasons and receipts through the src twin and the shipped module for every outcome kind', () => {
    const reasons = new Set();
    for (const c of ACCEPT_CASES) {
      const a = run(srcAccept, c.args);
      const b = run(canonAccept, c.args);
      expect(a, c.name).toEqual(b);
      reasons.add(a.reason);
    }
    expect([...reasons].sort()).toEqual([null, 'accept-disabled', 'equivalent-options', 'guard-blocked', 'invalid-answer', 'low-confidence', 'no-answer', 'no-baseline', 'no-confidence', 'not-accepted', 'off-candidate', 'uncalibrated', 'unavailable'].sort((x, y) => String(x).localeCompare(String(y))));
  });

  // V5-13 #85
  // V5-13 #88
  // V5-13 #62
  it('lease input failures raise the same TypeError messages through both, and consume and invalidate return the same records', () => {
    const bad = [
      (m) => m.createLease(0),
      (m) => m.createLease(1.5),
      (m) => m.createLease(1, 'minutes'),
      (m) => m.createLease(3, 'generation', { choices: [1, 2, 5] }),
      (m) => m.consumeLease(m.invalidateLease(m.createLease(2), 'tool-failure')),
      (m) => m.invalidateLease(m.createLease(2), 'because'),
      (m) => m.invalidateLease(null, 'new-input'),
    ];
    for (const fn of bad) {
      const e = errorOf(() => fn(srcLease));
      expect(e?.name).toBe('TypeError');
      expect(e).toEqual(errorOf(() => fn(canonLease)));
    }
    const seq = (m) => { const l = m.createLease(2, 'semantic-step'); const c = m.consumeLease(l); return [l, c, m.isLeaseActive(c), m.invalidateLease(m.invalidateLease(c, 'new-input'), 'new-input')]; };
    expect(seq(srcLease)).toEqual(seq(canonLease));
    expect(seq(canonLease)[3]).toEqual({ unit: 'semantic-step', granted: 2, remaining: 0, invalidationCodes: ['new-input'] });
  });

  // V5-13 #63
  it('cache epoch changes before lane entry, on insensitive fields, with and without verified native proof agree through both', () => {
    for (const m of [srcLease, canonLease]) {
      const epoch = m.createCacheEpoch({ id: 'e1', prefixFingerprint: 'fp' });
      expect(m.applyEpochChange(null, { field: 'executionLane' })).toMatchObject({ changeMode: 'pre-lane', requiresPreflight: true });
      expect(m.applyEpochChange(epoch, { field: 'notes' })).toMatchObject({ changeMode: 'native-cache-safe', requiresPreflight: false });
      expect(m.applyEpochChange(epoch, { field: 'executionModelId', verifiedNativeUpdate: true, preservationEvidenceRef: 'ev-1' }).epoch).toMatchObject({ id: 'e1', preservationEvidenceRef: 'ev-1' });
      const fresh = m.applyEpochChange(epoch, { field: 'executionModelId', newEpochId: 'e2' });
      expect(fresh).toMatchObject({ changeMode: 'new-epoch', requiresPreflight: true });
    }
    const pair = [srcLease, canonLease].map((m) => m.applyEpochChange(m.createCacheEpoch({ id: 'e1' }), { field: 'reasoningEffort', newEpochId: 'e2' }));
    expect(pair[0]).toEqual(pair[1]);
  });

  // V5-13 #62
  it('measured tier statistics and picks agree for thin, mixed and model-id rows through both', () => {
    const rows = [
      { audit: { executionMode: 'local-fix', modelTier: 'lite' }, ledger: { writeSucceeded: true } },
      { audit: { executionMode: 'local-fix', modelTier: 'lite' }, ledger: { writeSucceeded: false } },
      { audit: { executionMode: 'local-fix', modelTier: 'code' }, ledger: { writeSucceeded: true } },
      { audit: { executionMode: 'local-fix', modelTier: 'claude-sonnet-4' }, ledger: { writeSucceeded: true } },
      null,
    ];
    const a = srcTier.deriveTierStats(rows);
    expect(a).toEqual(canonTier.deriveTierStats(rows));
    for (const floor of [0.4, 0.9, undefined]) {
      expect(srcTier.resolveMeasuredTier({ executionMode: 'local-fix', stats: a, reliabilityFloor: floor }))
        .toBe(canonTier.resolveMeasuredTier({ executionMode: 'local-fix', stats: a, reliabilityFloor: floor }));
    }
    expect(canonTier.resolveMeasuredTier({ executionMode: 'local-fix', stats: a, reliabilityFloor: 0.4 })).toBe('lite');
    expect(canonTier.resolveMeasuredTier({ executionMode: 'local-fix', stats: a, reliabilityFloor: 0.9 })).toBe('code');
  });
});

describe('every caller reaches the one canonical implementation', () => {
  const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (/\.(m?js)$/.test(e.name)) out.push(p); } return out; };
  const files = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'template_project/.claude/ukit')), ...walk(path.join(ROOT, 'scripts'))];
  const NAMES = { decideAcceptance: ACCEPT, resolveAcceptPolicy: ACCEPT, createLease: LEASE, consumeLease: LEASE, invalidateLease: LEASE, loadTierMap: TIER, applyMeasuredTier: TIER };
  const TWINS = { [ACCEPT]: path.join(ROOT, 'src/decision/accept.js'), [LEASE]: path.join(ROOT, 'src/decision/lease.js'), [TIER]: path.join(ROOT, 'src/index/tierSelection.js') };

  // V5-13 #83
  // V5-13 #282
  // V5-13 #305
  it('each accept, lease and tier-map function is defined exactly once, in the shipped runtime module', () => {
    for (const [name, home] of Object.entries(NAMES)) {
      const defs = files.filter((f) => new RegExp(`export\\s+(async\\s+)?function\\s+${name}\\b`).test(fs.readFileSync(f, 'utf8')));
      expect(defs, name).toEqual([home]);
    }
  });

  // V5-13 #84
  // V5-13 #282
  // V5-13 #67
  it('normal src callers and installed runtime callers import these functions only from the canonical module or its re-export twin', () => {
    const seen = new Set();
    for (const f of files) {
      for (const m of fs.readFileSync(f, 'utf8').matchAll(/import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/g)) {
        const names = m[1].split(',').map((s) => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
        for (const n of names.filter((x) => NAMES[x])) {
          const target = path.resolve(path.dirname(f), m[2]);
          expect([NAMES[n], TWINS[NAMES[n]]], `${path.relative(ROOT, f)} imports ${n}`).toContain(target);
          seen.add(path.relative(ROOT, f));
        }
      }
    }
    for (const caller of ['src/index/taskRouting.js', 'template_project/.claude/ukit/index/route-task.mjs', 'template_project/.claude/ukit/index/decision-accept-route.mjs', 'template_project/.claude/ukit/index/fix-loop-escalation.mjs']) {
      expect(seen).toContain(caller);
    }
  });

  // V5-13 #87
  it('the package ships the canonical modules: their template paths are inside a published directory and no exclusion matches them', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    const include = pkg.files.filter((p) => !p.startsWith('!'));
    const exclude = pkg.files.filter((p) => p.startsWith('!')).map((p) => p.slice(1));
    const toRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '(.*/)?')}`);
    for (const abs of [ACCEPT, LEASE, TIER, ...Object.values(TWINS)]) {
      const rel = path.relative(ROOT, abs).split(path.sep).join('/');
      expect(include.some((d) => rel.startsWith(d)), rel).toBe(true);
      expect(exclude.filter((g) => toRe(g).test(rel)), rel).toEqual([]);
    }
  });

  // V5-13 #305
  it('the escalation lane of the updated runtime rides the canonical lease semantics, including its invalidation vocabulary', () => {
    const lease = grantEscalationLease({ config: { orchestration: { escalation: { leaseAttempts: 2, leaseTtlMs: 1000 } } }, now: 0, baseLane: 'local-fix', toLane: 'find-cause' });
    expect(lease).toMatchObject({ ...canonLease.createLease(2, 'generation'), expiresAt: 1000 });
    const once = consumeEscalationLease(lease, 10);
    expect(once).toEqual(canonLease.consumeLease(lease));
    expect(consumeEscalationLease(once, 2000)).toBeNull();
    expect(() => expireEscalationLease(lease, 'because')).toThrow(/unknown lease invalidation code/);
    expect(expireEscalationLease(lease, 'source-revision').invalidationCodes).toEqual(['source-revision']);
  });
});

describe('hand-off, provenance, expected failures and atomic persistence', () => {
  // V5-13 #78
  it('every non-applied accept outcome hands the deterministic value on with a known typed reason; an applied one hands the accepted value', () => {
    for (const c of ACCEPT_CASES) {
      const o = run(canonAccept, c.args);
      if (o.applied) {
        expect(o).toMatchObject({ value: 'fix', receipt: { applied: true, appliedValue: 'fix', previousValue: 'docs' } });
      } else {
        expect([...canonAccept.ACCEPT_FALLBACK_REASONS, 'equivalent-options']).toContain(o.reason);
        expect(o.value).toBe(c.args.deterministicValue === null ? null : 'docs');
        expect(o.receipt.appliedValue).toBe(o.value);
      }
    }
  });

  // V5-13 #69
  it('receipts carry the observed contract version and model, and UNKNOWN when the provider did not report them', () => {
    expect(run(canonAccept, ACCEPT_CASES[0].args).receipt).toMatchObject({ receiptVersion: 1, contractVersion: 'c1', observedModel: 'gpt-6-luna', confidence: 0.95, threshold: 0.8 });
    const bare = run(canonAccept, { result: { status: 'accepted', answers: [{ decisionKey: KEY, validationStatus: 'valid', value: 'fix', confidence: 0.95 }] } });
    expect(bare.receipt).toMatchObject({ contractVersion: 'UNKNOWN', observedModel: 'UNKNOWN', applied: true });
  });

  // V5-13 #124
  it('the safety guard and candidate allowlist still refuse a confident answer through both twins', () => {
    for (const m of [srcAccept, canonAccept]) {
      const seen = [];
      expect(run(m, { guard: (v) => { seen.push(v); return false; }, result: ans({ value: 'fix', confidence: 0.99 }) })).toMatchObject({ applied: false, value: 'docs', reason: 'guard-blocked' });
      expect(seen).toEqual(['fix']);
      expect(run(m, { result: ans({ value: 'rm -rf', confidence: 0.99 }) })).toMatchObject({ applied: false, value: 'docs', reason: 'off-candidate' });
    }
  });

  // V5-13 #75
  it('concurrent tier-map writers leave one complete artifact and no temp file', async () => {
    const root = tmp();
    const arts = Array.from({ length: 8 }, (_, i) => ({ version: 1, derivedAt: new Date().toISOString(), joinedRoutes: i, agreement: 0.7, decision: 'hold', byMode: { 'local-fix': 'lite' } }));
    const out = await Promise.all(arts.map((a, i) => (i % 2 ? srcTier : canonTier).writeTierMap(root, a)));
    expect(out.every((o) => o.written)).toBe(true);
    const dir = path.dirname(path.join(root, canonTier.TIER_MAP_PATH_REL));
    expect(fs.readdirSync(dir)).toEqual(['tier-map.json']);
    const loaded = await canonTier.loadTierMap(root);
    expect(arts.map((a) => a.joinedRoutes)).toContain(loaded.joinedRoutes);
  });

  // V5-13 #73
  it('applying a measured tier changes only the route summary in memory; the tier map file is owned by the writer', async () => {
    const root = tmp();
    const map = { version: 1, derivedAt: new Date().toISOString(), decision: 'promote', byMode: { 'local-fix': 'lite' } };
    const summary = { executionMode: 'local-fix', executionContract: { modelTier: 'code' } };
    const r = await canonTier.applyMeasuredTier({ projectRoot: root, routeSummary: summary, tierMap: map });
    expect(r).toMatchObject({ staticTier: 'code', measuredPick: 'lite', promoted: true });
    expect(summary).toEqual({ executionMode: 'local-fix', measuredTier: 'lite', executionContract: { modelTier: 'lite' } });
    expect(fs.readdirSync(root)).toEqual([]);
    const held = { executionMode: 'local-fix', executionContract: { modelTier: 'code' } };
    await canonTier.applyMeasuredTier({ projectRoot: root, routeSummary: held, tierMap: { ...map, decision: 'hold' } });
    expect(held.executionContract.modelTier).toBe('code');
  });
});

describe('older unique regressions still detect their defects', () => {
  const mutate = async (src, from, to) => {
    const text = fs.readFileSync(src, 'utf8');
    expect(text).toContain(from);
    const f = path.join(tmp(), path.basename(src));
    fs.writeFileSync(f, text.replace(from, to));
    return import(pathToFileURL(f).href);
  };

  // V5-13 #264
  // V5-13 #323
  // V5-13 #66
  it('the future-dated tier map regression catches a loader that drops the negative-age guard', async () => {
    const root = tmp();
    const f = path.join(root, canonTier.TIER_MAP_PATH_REL);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ version: 1, derivedAt: new Date(Date.now() + 30 * 86400000).toISOString(), decision: 'promote', byMode: { 'local-fix': 'lite' } }));
    expect(await canonTier.loadTierMap(root)).toBeNull();
    const broken = await mutate(TIER, ' || ageMs < -TIER_MAP_MAX_AGE_MS', '');
    expect(await broken.loadTierMap(root)).not.toBeNull();
  });

  // V5-13 #264
  // V5-13 #323
  it('the uncalibrated-threshold regression catches an accept path that lets a stated distribution apply', async () => {
    const args = { result: ans({ value: 'fix', probabilities: { fix: 0.97, docs: 0.03 }, calibration: 'uncalibrated' }) };
    expect(run(canonAccept, args)).toMatchObject({ applied: false, reason: 'uncalibrated' });
    const broken = await mutate(ACCEPT, "if (answer.calibration === 'uncalibrated') {", 'if (false) {');
    expect(run(broken, args)).toMatchObject({ applied: true, value: 'fix' });
  });

  // V5-13 #264
  it('the lease-choice regression catches a lease that accepts a grant outside the owner-bounded choices', async () => {
    expect(errorOf(() => canonLease.createLease(3, 'generation', { choices: [1, 2, 5] }))?.message).toMatch(/owner-bounded choices: 1, 2, 5/);
    const broken = await mutate(LEASE, 'if (bounds && !bounds.includes(granted)) {', 'if (false) {');
    expect(broken.createLease(3, 'generation', { choices: [1, 2, 5] }).granted).toBe(3);
  });
});

describe('Director binding twin (dispatch provenance)', () => {
  it.each([
    [null], [{}], [{ orchestration: {} }], [{ orchestration: { director: null } }],
    [{ orchestration: { director: { engine: 'omp', model: 'm' } } }],
    [{ orchestration: { director: { engine: 'codex', model: '  ' } } }],
    [{ orchestration: { director: { engine: 'gemini', model: 'x' } } }],
    [{ orchestration: { director: { engine: 'claude-code', model: 5 } } }],
    [{ orchestration: { director: [] } }],
  ])('resolveDirectorBinding equals src resolveDirector for %j', (cfg) => {
    expect(resolveDirectorBinding(cfg)).toEqual(resolveDirector(cfg));
  });
});
