// Validates the committed S30 installed-goal record (docs/release/evidence/v5-02-goal-installed-*.json) and
// unit-tests the pure helpers of scripts/e2e/v5-goal-installed.mjs. No network, no spawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ITEM_MAP, KIND, NEEDLES, buildItems, contextOf, denyOf, openIdsOf, scanForLeaks, verdictFor } from '../../scripts/e2e/v5-goal-installed.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = 'docs/release/evidence/v5-02-goal-installed-2026-12-16.json';
const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
const record = JSON.parse(raw);
const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/v5-trace/V5-02.json'), 'utf8'));
const byCheck = Object.fromEntries(record.checks.map((c) => [c.id, c]));
const o = (id) => byCheck[`S30.${id}`].observed;

describe('S30 installed goal record', () => {
  it('has the declared kind, version and top-level fields', () => {
    expect(record.kind).toBe(KIND);
    expect(record.version).toMatch(/^\d+\.\d+\.\d+$/);
    for (const k of ['recordedAt', 'candidate', 'layout', 'checks', 'items', 'limits', 'totals', 'measurements']) expect(record[k], k).toBeTruthy();
    expect(record.layout.realHomeTouched).toBe(false);
    expect(record.layout.realHomeUkitUntouched).toBe(true);
  });

  it('records the isolated candidate install and provenance checks pass', () => {
    expect(record.candidate.integrity).toMatch(/^sha512-/);
    expect(o('candidate-resolved')).toMatchObject({ installedVersion: record.version, ukitResolvesInsideIsolatedPrefix: true });
    const files = o('source-package-installed-same');
    expect(files.map((f) => f.file)).toContain('template_project/.claude/ukit/runtime/mission/goal.mjs');
    for (const f of files) { expect(f.repoEqualsPackage, f.file).toBe(true); expect(f.installedProjectCopyEqualsPackage, f.file).not.toBe(false); }
    expect(o('hook-entry-points-resolve').viaInstalledChainRunner).toBe(o('hook-entry-points-resolve').hookCommands);
  });

  it('every check has an id, a mode, a reason and non-empty observed data', () => {
    expect(record.checks.length).toBeGreaterThanOrEqual(20);
    for (const c of record.checks) {
      expect(c.id).toMatch(/^S30\./);
      expect(['cli', 'replay', 'finding']).toContain(c.mode);
      expect(String(c.why).length, c.id).toBeGreaterThan(10);
      expect(JSON.stringify(c.observed ?? ''), c.id).not.toBe('""');
    }
  });

  it('every non-finding check passed', () => {
    expect(record.checks.filter((c) => c.mode !== 'finding' && c.ok !== true).map((c) => c.id)).toEqual([]);
  });

  it('every open ledger requirement is listed exactly once with its textSha', () => {
    const got = record.items.map((i) => i.item.split(':')[1]);
    expect(new Set(got).size).toBe(got.length);
    for (const id of openIdsOf(ledger)) expect(got, id).toContain(id);
    for (const i of record.items) expect(i.textSha, i.item).toMatch(/^[0-9a-f]{16,64}$/);
  });

  it('the ledger closes only S30 items the independent audit accepted', () => {
    expect(record.audit?.accepted).toBeGreaterThan(0);
    const accepted = new Set(record.items.filter((i) => i.verdict === 'proved' && i.audit?.verdict === 'accepted').map((i) => i.item.split(':')[1]));
    for (const i of record.items.filter((x) => x.verdict === 'proved')) expect(['accepted', 'rejected'], i.item).toContain(i.audit?.verdict);
    const docKey = Object.keys(ledger.refs).find((k) => ledger.refs[k] === `doc:${rel}`);
    const closed = ledger.requirements.filter((q) => q.status === 'done' && (q.evidence ?? []).includes(docKey)).map((q) => q.id);
    for (const id of closed) {
      const other = ledger.requirements.find((q) => q.id === id).evidence.filter((e) => e !== docKey && !/v5GoalInstalled/.test(ledger.refs[e]));
      if (other.length === 0) expect(accepted.has(id), id).toBe(true);
    }
    for (const id of accepted) expect(closed, id).toContain(id);
  });

  it('items carry a verdict and reason; totals match', () => {
    for (const i of record.items) { expect(['proved', 'not-proved']).toContain(i.verdict); expect(String(i.why).length, i.item).toBeGreaterThan(0); }
    expect(record.totals.proved).toBe(record.items.filter((i) => i.verdict === 'proved').length);
    expect(record.totals.proved + record.totals.notProved).toBe(record.items.length);
  });

  it('a proved item rests only on passing non-finding checks, and the declared item map agrees', () => {
    for (const i of record.items.filter((x) => x.verdict === 'proved')) {
      expect(i.checks.length, i.item).toBeGreaterThan(0);
      for (const c of i.checks) { expect(byCheck[c]?.ok, `${i.item} -> ${c}`).toBe(true); expect(byCheck[c].mode).not.toBe('finding'); }
      expect(Object.keys(ITEM_MAP.proved), i.item).toContain(i.item.split(':')[1]);
    }
  });
});

describe('S30 discriminating observations', () => {
  it('no goal before the first dispatch; the first dispatch activates exactly one goal bound to the owner prompt', () => {
    expect(o('no-goal-before-dispatch')).toMatchObject({ userPromptsJournaled: 1, goalActivateEvents: 0, statusGoalLine: '(none)' });
    const f = o('first-dispatch-activates-one-goal');
    expect(f.goalActivateEvents).toBe(1);
    expect(f.boundPromptId).toBe(f.firstUserPromptId);
    expect(f.dispatchGoalId).toBe(f.goalId);
    expect(f.dispatchHost).toBe('claude');
    expect(f.denied).toBeNull();
    expect(f.statusGoalLine).toContain(f.goalId);
  });

  it('replay and concurrent first dispatches match the intended counts', () => {
    expect(o('replay-same-tool-use-id').observed).toEqual(o('replay-same-tool-use-id').intended);
    expect(o('concurrent-first-dispatch').observed).toEqual({ goalActivate: 1, dispatchEvents: 2, distinctGoalIds: 1 });
  });

  it('nested work, background job and reviewer attach to the parent goal; the control session gets its own', () => {
    const n = o('nested-under-parent');
    expect(n.nestedDispatchGoalId).toBe(n.parentGoalId);
    expect(n.parentAgent).toBe('agent-worker-7');
    expect(n.goalActivateInParentSession).toBe(1);
    expect(n.controlOtherSessionGoalId).not.toBe(n.parentGoalId);
    const a = o('assignments-attach-to-goal');
    expect(a.backgroundJob).toMatchObject({ goalId: a.goalId, endStatus: 'completed' });
    expect(a.reviewer).toEqual({ goalId: a.goalId, subagentType: 'code-reviewer' });
    expect(a.workerReturn).toEqual({ status: 'completed', goalId: a.goalId });
  });

  it('steering keeps the binding and both prompts are reachable verbatim', () => {
    const s = o('steering-keeps-binding');
    expect(s.goalActivateInSession).toBe(1);
    expect(s.goalPromptId).not.toBe(s.latestSteeringPromptId);
    expect(s).toMatchObject({ rawOriginalMatches: true, rawSteeringMatches: true });
  });

  it('other session, other project and the codex CLI path each get a distinct goal; the first stays usable', () => {
    const b = o('other-session-new-goal');
    expect(b.otherSessionGoalId).not.toBe(b.firstSessionGoalId);
    expect(b.otherSessionBoundPromptId).toBe(b.otherSessionFirstPromptId);
    const u = o('unrelated-goal-preserved');
    expect(u.firstSessionEventsUnchangedDuringOtherTask).toBe(true);
    expect(u.firstSessionNextDispatch.goalId).toBe(b.firstSessionGoalId);
    expect(u.firstSessionNextDispatch.denied).toBeNull();
    const p = o('other-project-new-goal');
    expect(p.otherProjectGoalId).not.toBe(p.firstProjectGoalId);
    expect(p.otherProjectMission).not.toBe(p.firstProjectMission);
    expect(o('codex-cli-activation')).toMatchObject({ goalActivate: 1, engine: 'codex', dispatchEvents: 2 });
  });

  it('native status is reported per host with exact reasons; met/cleared never closes the UKit goal', () => {
    expect(o('native-status-cli')).toMatchObject({ omp: { status: 'unobservable' }, claudeNoTranscript: { status: 'unknown', reason: 'no-transcript-path' }, claudeGoalSet: { status: 'active' }, claudeNoGoal: { status: 'none' }, codexNoThread: { status: 'unknown', reason: 'no-thread-id' } });
    expect(o('activation-native-support')).toMatchObject({ claudeNoTranscript: { mode: 'ukit-continuation', fallbackReason: 'native-state-unknown' }, claudeNativeGoalSet: { mode: 'native', continuationOwner: 'host-native-goal' }, claudeNoNativeGoal: { fallbackReason: 'native-goal-not-set' }, ompFixture: { fallbackReason: 'native-unavailable' } });
    const m = o('native-met-not-closure');
    const by = Object.fromEntries(m.continuationEvents.map((e) => [e.native, e]));
    expect(by.met.nativeMetIsNotClosure).toBe(true);
    expect(by.cleared.nativeMetIsNotClosure).toBe(true);
    expect(by.active).toMatchObject({ owner: 'host-native-goal', nativeMetIsNotClosure: false });
    expect(m.goalCloseEvents).toBe(0);
    expect(m.closeCheck.exit).not.toBe(0);
  });

  it('owner STOP fences, survives restart replay, a refused resume keeps the fence, a recorded resume reopens the same goal', () => {
    expect(o('stop-fences-new-dispatch')).toMatchObject({ stopContextNamesRunning: true, goalStopEvents: 1, runningAtStop: ['w1'], newDispatchEndReason: 'owner-stop' });
    expect(o('stop-survives-session-restart-replay')).toMatchObject({ duplicateStopAddsNoEvent: true, goalActivateEvents: 1, afterCompactResumeAndAck: { goalResumeEvents: 0 } });
    expect(o('resume-refused-under-foreign-lease')).toMatchObject({ goalResumeEvents: 0, goalStopped: 'stopped' });
    expect(o('refused-resume-keeps-fence')).toMatchObject({ dispatchEndReason: 'owner-stop', goalResumeEvents: 0 });
    const r = o('resume-after-release');
    expect(r.goalResume).toMatchObject({ count: 1, goalId: r.originalGoalId });
    expect(r.nextDispatch).toMatchObject({ goalId: r.originalGoalId, denied: null });
    expect(r.stopRequestedWorkerSettled).toBe('killed');
  });
});

describe('S30 privacy', () => {
  it('a planted secret in an owner prompt reaches no goal event', () => {
    expect(o('no-secret-in-goal-events')).toMatchObject({ leakHits: [], goalActivateForSecretPrompt: 1 });
  });

  it('limits name the replay-only scope and the bug fixed in this cycle', () => {
    expect(record.limits.some((l) => /no live host turn/.test(l))).toBe(true);
    expect(record.limits.some((l) => /^Fixed in this cycle/.test(l) && /w52StopResume/.test(l))).toBe(true);
  });

  it('the record carries no planted value, user home, tmp path or secret', () => {
    for (const [name, n] of Object.entries(NEEDLES)) expect(raw.includes(n), name).toBe(false);
    expect(raw).not.toMatch(/\/Users\/[A-Za-z0-9._-]+/);
    expect(raw).not.toMatch(/\/var\/folders\//);
    expect(raw).not.toMatch(/\/tmp\/claude-\d+/);
    expect(raw).not.toMatch(/(?<![A-Za-z])sk-[A-Za-z0-9_-]{12,}/); // not 'task-notification'
    expect(raw).not.toContain('sk-ant-');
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

  it('denyOf and contextOf read hook JSON output only', () => {
    const deny = { stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'deny', permissionDecisionReason: 'no' } }) };
    expect(denyOf([{ stdout: '' }, deny])).toBe('no');
    expect(denyOf([{ stdout: JSON.stringify({ hookSpecificOutput: { permissionDecision: 'allow' } }) }, { stdout: 'not json' }])).toBeNull();
    expect(contextOf([{ stdout: JSON.stringify({ hookSpecificOutput: { additionalContext: 'a' } }) }, { stdout: '' }])).toBe('a');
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
    expect(items.map((i) => [i.item, i.verdict, i.why])).toEqual([['V5-02:001', 'proved', 'x'], ['V5-02:002', 'not-proved', 'why2'], ['V5-02:003', 'not-proved', 'dflt']]);
  });

  it('the item map never maps an item to an unknown check id', () => {
    for (const e of Object.values(ITEM_MAP.proved)) for (const c of e.checks) expect(byCheck[c], c).toBeTruthy();
  });
});
