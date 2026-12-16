// Validates the committed S34 installed owner-STOP record (docs/release/evidence/v5-09-stop-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-stop-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GUARD_REFUSED, ITEM_MAP, KIND, NEEDLES, OWNER_STOP_DENY, OWNER_STOP_DISPATCH, STOP_RELEASED, buildItems, hookVerdict, mismatches, openIdsOf, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-stop-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-09-stop-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-09.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S34.${id}`].observed;

describe('S34 installed owner-STOP record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
  });

  it('records the isolated candidate install and provenance checks pass', () => {
    expect(byCheck['S34.candidate-resolved'].ok).toBe(true);
    expect(byCheck['S34.source-package-installed-same'].ok).toBe(true);
    expect(o('candidate-resolved').installedVersion).toBe(record.version);
    for (const f of o('source-package-installed-same')) expect(f.repoEqualsPackage, f.file).toBe(true);
    expect(o('hook-entry-points-resolve').ownerStopGateRegistered).toBe(true);
  });

  it('every check has an id, a mode, a reason and non-empty observed data', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(15);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S34\./);
      expect(['cli', 'replay', 'import', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
  });

  it('every check passed, including the foreign dispatch end diagnosis, and no finding remains', () => {
    expect(record.checks.filter((c) => c.ok !== true).map((c) => c.id)).toEqual([]);
    expect(record.checks.filter((c) => c.mode === 'finding').map((c) => c.id)).toEqual([]);
    expect(o('foreign-dispatch-end-diagnosis').otherDispatchEnd.out).toMatch(/refused \(foreign-dispatch\).*belongs to session cA/);
  });

  it('pins the candidate to a clean git HEAD; a dirty record proves nothing', () => {
    expect(record.candidate.gitHead).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof record.candidate.dirty).toBe('boolean');
    if (record.candidate.dirty) expect(record.items.filter((i) => i.verdict === 'proved')).toEqual([]);
  });

  it('the ledger closes only S34 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5StopInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    for (const id of openIdsOf(ledger)) expect(got, id).toContain(id);
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('items carry a verdict and reason; totals match', () => {
    for (const i of record.items) { expect(['proved', 'not-proved']).toContain(i.verdict); expect(String(i.why).length, i.item).toBeGreaterThan(0); }
    expect(record.totals.checks).toBe(record.checks.length);
    expect(record.totals.passed).toBe(record.checks.filter((c) => c.ok === true).length);
    expect(record.totals.findings).toBe(record.checks.filter((c) => c.mode === 'finding').length);
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.proved + record.totals.notProved).toBe(record.items.length);
  });

  it('a proved item rests only on passing non-finding checks, and the declared item map agrees', () => {
    const proved = record.items.filter((x) => x.verdict === 'proved');
    expect(proved.map((i) => i.item.split(':')[1]).sort()).toEqual(Object.keys(ITEM_MAP.proved).sort());
    for (const i of proved) {
      expect(i.checks.length, i.item).toBeGreaterThan(0);
      expect(i.checks, i.item).toEqual(ITEM_MAP.proved[i.item.split(':')[1]].checks);
      for (const c of i.checks) { expect(byCheck[c]?.ok, `${i.item} -> ${c}`).toBe(true); expect(byCheck[c].mode, `${i.item} -> ${c}`).not.toBe('finding'); }
    }
  });
});

describe('S34 discriminating observations', () => {
  it('STOP wording: every EN/VI stop phrase stops, every lookalike / log / plan does not', () => {
    const w = o('stop-wording-en-vi');
    expect(w.mismatches).toEqual([]);
    expect(w.rows.length).toBeGreaterThanOrEqual(12);
    for (const r of w.rows) expect([r.goalStopDelta, r.routeOwnerControl, r.bashDenied], r.text).toEqual([1, 'stop', true]);
    expect(w.rows.some((r) => /dừng/.test(r.text))).toBe(true);
    for (const id of ['stop-lookalikes-not-control', 'logs-plans-not-control']) {
      expect(o(id).mismatches, id).toEqual([]);
      for (const r of o(id).rows) expect([r.goalStopDelta, r.routeOwnerControl, r.bashDenied], r.text).toEqual([0, null, false]);
    }
    expect(o('logs-plans-not-control').counterfactualRealStopInSameSessions.every(Boolean)).toBe(true);
  });

  it('an ordinary turn end is blocked as NOT complete; an owner STOP turn end is released by owner-stop', () => {
    const t = o('ordinary-turn-end-not-released');
    expect(t.firstStop.decision).toBe('block');
    expect(t.firstStop.policyOwner).toBe('completion-gate');
    expect(t.reentryStop.systemMessage).toContain('Unmet task obligation(s): write-evidence, verification-evidence');
    expect(t.reentryStop.policyOwner).not.toBe('owner-stop');
    expect(t.goalStopEvents).toBe(0);
    const s = o('stop-turn-end-released');
    expect(s.afterOwnerStop.policyOwner).toBe('owner-stop');
    expect(s.afterOwnerStop.systemMessage.startsWith(STOP_RELEASED)).toBe(true);
    expect(s.readOnlyQuestion.policyOwner).not.toBe('owner-stop');
  });

  it('the fence denies tools/edits/subagents and git mutations in the stopped mission only', () => {
    const f = o('stop-fence');
    expect(f.stopPromptListsRunningDispatch).toBe(true);
    expect(f.bash).toBe(OWNER_STOP_DENY);
    expect(f.edit).toBe(OWNER_STOP_DENY);
    expect([OWNER_STOP_DENY, OWNER_STOP_DISPATCH]).toContain(f.agent);
    for (const g of f.guard) expect([g.exit, g.out], g.cmd).toEqual([1, GUARD_REFUSED]);
    expect(f.readOnlyGuard.exit).toBe(0);
    expect(f.sameMissionSecondSession.guardCommitExit).toBe(1);
    expect(f.sessionOutsideMission).toMatchObject({ bashDenied: false, guardCommitExit: 0 });
  });

  it('STOP survives compaction, session restarts and loss of the route state', () => {
    const p = o('stop-persists');
    expect(Object.values(p.bashDenied).every((x) => x === true)).toBe(true);
    expect(Object.keys(p.bashDenied)).toEqual(expect.arrayContaining(['sessionStart:compact', 'sessionStart:clear', 'routeStateDeleted']));
    expect(p.guardNpmPublish.exit).toBe(1);
  });

  it('Claude hook, omp bridge and Codex CLI enforce the same fence, and a resume lifts it', () => {
    const a = o('adapter-parity');
    expect(a.claudeHook).toMatchObject({ stopped: OWNER_STOP_DENY, sameMission: 'denied', outside: 'allowed' });
    expect(a.omp.runToolCallBlock).toBe(true);
    expect(a.omp.ownerStopBlocksStart).toEqual({ stopped: true, sameMission: true, outside: false });
    expect(a.codex.stoppedDispatchStartExit).toBe(1);
    expect(a.codex.refusedDispatchRecordedKilled).toBe(true);
    expect(a.codex.guardCommitExit).toEqual({ stopped: 1, sameMission: 1, outside: 0 });
    const r = o('resume-lifts-fence');
    expect(r).toMatchObject({ bashDeniedAfterResume: false, ompBlocksAfterResume: false, taskStillOpen: true });
    expect(r.guardCommit.exit).toBe(0);
    const s = o('state-change-valid-state-usable');
    expect(s).toMatchObject({ routeStateDeletedWhileStopped: true, stopStillInForce: true });
    expect(s.restoreTaskLine).toContain('ACTIVE TASK T-1');
    expect(s.afterResume).toMatchObject({ bashDenied: false, newDispatchExit: 0, newDispatchRecordedOpen: true });
  });

  it('a controller mismatch names the true holder and generation from the lease on disk', () => {
    const c = o('controller-mismatch-diagnosis');
    expect(c.leaseOnDisk).toEqual({ owner: 'cA', generation: 1 });
    expect(c.otherAcquire.exit).toBe(1);
    expect(c.otherAcquire.out).toContain(`held by ${c.leaseOnDisk.owner} generation ${c.leaseOnDisk.generation}`);
    for (const k of ['otherDispatchStart', 'otherJobStart', 'otherPlanEvidence']) { expect(c[k].exit, k).toBe(1); expect(c[k].out, k).toContain('controller-held'); }
    expect(o('foreign-dispatch-end-diagnosis').otherDispatchEnd.out).toContain('foreign-dispatch');
  });
});

describe('S34 privacy and limits', () => {
  it('states the replay-only and platform limits', () => {
    expect(record.limits.some((l) => /no live Claude Code, Codex or omp turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /macOS only/.test(l))).toBe(true);
  });

  it('the record carries no planted value, user home, tmp path or secret', () => {
    for (const [name, n] of Object.entries(NEEDLES)) expect(raw.includes(n), name).toBe(false);
    expect(raw).not.toMatch(/\/Users\/[A-Za-z0-9._-]+/);
    expect(raw).not.toMatch(/\/var\/folders\//);
    expect(raw).not.toMatch(/\/tmp\/claude-\d+/);
    expect(raw).not.toMatch(/sk-[A-Za-z0-9_-]{12,}/);
    expect(raw).not.toMatch(/npm_[A-Za-z0-9]{20,}/);
  });
});

describe('helpers', () => {
  it('scanForLeaks finds a planted value and stays empty when clean', () => {
    expect(scanForLeaks({ f: 'x secret123 y' }, { s: 'secret123' })).toEqual([{ file: 'f', needle: 's' }]);
    expect(scanForLeaks({ f: 'x y' }, { s: 'secret123' })).toEqual([]);
    expect(scanForLeaks({ f: 'x' }, { s: '' })).toEqual([]);
  });

  it('openIdsOf returns only non-done ids', () => {
    expect(openIdsOf({ requirements: [{ id: '001', status: 'done' }, { id: '002', status: 'partial' }] })).toEqual(['002']);
    expect(openIdsOf(null)).toEqual([]);
  });

  it('hookVerdict reads deny, decision and stop-coordinator fields and ignores noise', () => {
    const deny = JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'no' } });
    const stop = JSON.stringify({ decision: 'block', reason: 'gate', systemMessage: 'm', policyOwner: 'completion-gate' });
    expect(hookVerdict([{ stdout: `noise\n${deny}` }, { stdout: '{bad json' }, { stdout: stop }])).toEqual({ deny: true, denyReason: 'no', decision: 'block', reason: 'gate', systemMessage: 'm', policyOwner: 'completion-gate' });
    expect(hookVerdict([])).toMatchObject({ deny: false, decision: null, policyOwner: null });
    expect(hookVerdict(undefined).deny).toBe(false);
  });

  it('mismatches flags partial or missing STOP effects in both directions', () => {
    const full = { goalStopDelta: 1, routeOwnerControl: 'stop', bashDenied: true };
    const none = { goalStopDelta: 0, routeOwnerControl: null, bashDenied: false };
    expect(mismatches([{ text: 'a', expectStop: true, ...full }, { text: 'b', expectStop: false, ...none }])).toEqual([]);
    expect(mismatches([{ text: 'c', expectStop: true, ...full, bashDenied: false }]).map((m) => m.text)).toEqual(['c']);
    expect(mismatches([{ text: 'd', expectStop: false, ...none, goalStopDelta: 1 }]).map((m) => m.text)).toEqual(['d']);
  });

  it('verdictFor proves only when every mapped check passed with observed data', () => {
    const ok = { id: 'a', ok: true, observed: { n: 1 } };
    expect(verdictFor({ checks: ['a'], basis: 'b' }, { a: ok }).verdict).toBe('proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: false } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, ok: null } }).why).toMatch(/not run/);
    expect(verdictFor({ checks: ['a'] }, { a: { ...ok, observed: {} } }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: ['a', 'b'] }, { a: ok }).verdict).toBe('not-proved');
    expect(verdictFor({ checks: [] }, {}).verdict).toBe('not-proved');
  });

  it('buildItems maps explicit entries, reasons and the default', () => {
    const map = { proved: { '001': { checks: ['a'], basis: 'x' } }, reasons: [{ ids: ['002'], reason: 'why2' }], defaultReason: 'dflt' };
    const items = buildItems(['001', '002', '003'], map, { a: { id: 'a', ok: true, observed: 1 } });
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-09:001', 'proved', 'x'], ['V5-09:002', 'not-proved', 'why2'], ['V5-09:003', 'not-proved', 'dflt']]);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});
