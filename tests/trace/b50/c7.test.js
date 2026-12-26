// @test-size large
// b50 lane c7: V5-14 / V5-15 rows that no earlier test proved in full. The packed UKit is really installed into disposable
// projects. "Smallest change" is shown by taking the feature apart: every contract line holds, and each shipped line that
// serves the contract is cut on its own, after which exactly the contract lines that need it stop holding.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from '../b48/l5-cargo.js';
import { areasOf, expectReassessed, growAreas } from '../b48/l5-reassess.js';
import { REPO, commitAll, mkBase, packPrefix, project, sha256, ukit, write } from '../b48/l5-installed.js';
import { ACCEPT_KEY, applyRouteDecisionAccept, writeAcceptCachedResult } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { probeRegistryDestination, readPlan, recordDecision, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const UKIT = 'template_project/.claude/ukit'; const PLAN = `${UKIT}/runtime/mission/plan.mjs`; const CLI = 'src/cli/commands/mission.js';
const CONFIRM = `${UKIT}/runtime/pending-confirmation.mjs`;
let base; let prefix; let n = 0;
beforeAll(() => { base = mkBase('c7'); prefix = packPrefix(base); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

/** A committed project with the packed package installed, one captured request and a two-step plan. */
function start(ask = 'Rename the helper in src/a.js.', files = {}) {
  const root = project(base, `p${n += 1}`, { 'package.json': '{"name":"s","type":"module"}\n', '.gitignore': '.ukit/\n.cache/\n', 'src/a.js': 'export const a = 1;\n', ...files }, prefix);
  commitAll(root);
  const m = (...args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  const setPlanFile = (milestones) => { write(root, 'docs/c7-plan.json', JSON.stringify({ objective: ask, milestones })); return m('plan', 'set', 'docs/c7-plan.json').code; };
  expect(m('capture', ask).code).toBe(0);
  expect(setPlanFile([{ id: 'M1', title: 'First' }, { id: 'M2', title: 'Second' }])).toBe(0);
  return { root, m, setPlanFile, json: () => JSON.parse(m('plan', 'json').out), show: () => m('plan', 'show').out, close: () => closeCheck({ mission: (_, a) => m(...a) }, root) };
}

/** Contract lines that do not hold in `seen`. */
const broken = (contract, seen) => Object.entries(contract).filter(([, ok]) => { try { return ok(seen) !== true; } catch { return true; } }).map(([k]) => k).sort();
/** Run `drive` on the package as shipped, then once per cut; each cut is undone before the next. */
function takeApart(contract, drive, cuts) {
  expect(broken(contract, drive())).toEqual([]);
  const lost = {};
  for (const [name, file, from, to] of cuts) {
    const at = path.join(prefix.pkg, file); const good = fs.readFileSync(at, 'utf8');
    edit(prefix.pkg, file, [from, to]);
    try { lost[name] = broken(contract, drive()); } finally { fs.writeFileSync(at, good); }
  }
  return lost;
}

describe('b50 c7: the change that carries each contract is no larger than it needs to be', () => {
  it('V5-15:113 every shipped line of scope expansion handling is needed by its contract, and cutting any one breaks only what it serves', () => {
    const drive = () => {
      const p = start(); const s = {};
      s.proposed = p.m('plan', 'expansion', 'propose', 'E1', 'Rewrite the helper', '--evidence', 'src/a.js', '--modules', 'src/a.js').code;
      p.m('plan', 'expansion', 'propose', 'E2', 'Another idea');
      s.show = p.show(); s.scopeBefore = p.json().milestones.map((x) => x.id);
      s.early = p.m('plan', 'milestone', 'x-E1', 'done');
      s.unknown = p.m('plan', 'expansion', 'accepted', 'E9');
      s.accepted = p.m('plan', 'expansion', 'accepted', 'E1').code; s.admitted = p.json().milestones.find((x) => x.id === 'x-E1');
      s.declined = p.m('plan', 'expansion', 'declined', 'E2').code; s.reopened = p.m('plan', 'expansion', 'accepted', 'E2');
      s.after = p.json(); s.showAfter = p.show();
      p.setPlanFile([{ id: 'M1', title: 'First' }, { id: 'M3', title: 'Third' }]); s.revised = p.json().milestones.map((x) => x.id);
      return s;
    };
    const contract = {
      'an idea is recorded as optional and shown as such': (s) => s.proposed === 0 && /optional expansion awaiting owner decision \(does not hold this scope open\): E1 Rewrite the helper; E2/.test(s.show) && s.scopeBefore.join() === 'M1,M2',
      'a result for scope nobody admitted is refused with that reason': (s) => s.early.code === 1 && s.early.out.includes('unadmitted-expansion (proposed)'),
      'an unknown idea is refused by name': (s) => s.unknown.code === 1 && s.unknown.out.includes('unknown-expansion'),
      'an accepted idea becomes an open step': (s) => s.accepted === 0 && s.admitted.status === 'pending' && s.admitted.title === 'Rewrite the helper',
      'a declined idea stays declined and adds no step': (s) => s.declined === 0 && s.reopened.code === 1 && s.reopened.out.includes('already-declined') && !s.after.milestones.some((x) => x.id === 'x-E2'),
      'a decided idea is no longer offered': (s) => !s.showAfter.includes('optional expansion awaiting owner decision'),
      'a plan revision keeps what the owner accepted': (s) => s.revised.includes('x-E1'),
    };
    const C = Object.fromEntries(['idea', 'early', 'unknown', 'accept', 'decline', 'decided', 'revision'].map((k, i) => [k, Object.keys(contract)[i]]));
    const lost = takeApart(contract, drive, [
      ['reason', PLAN, "const x = mid.startsWith('x-') ? st.expansions.find((e) => `x-${e.id}` === mid) : null;", 'const x = null;'],
      ['unknown', PLAN, "if (!x) return { ok: false, reason: 'unknown-expansion' };", ''],
      ['final', PLAN, "if (x.status !== 'proposed') return x.status === decision ? { ok: true, duplicate: true } : { ok: false, reason: `already-${x.status}` };", ''],
      ['step', PLAN, "if (d.decision === 'accepted' && !st.milestones.some((m) => m.id === `x-${x.id}`))", 'if (false)'],
      ['status', PLAN, 'x.status = d.decision; x.decidedAt = e.ts;', ''],
      ['revision', PLAN, 'return [...ms, ...kept];', 'return ms;'],
      ['shown', PLAN, 'if (optional.length) L.push(', 'if (false) L.push('],
      ['propose', CLI, "if (op === 'propose') {", "if (op === 'never') {"],
      ['decide', CLI, "if (op === 'accepted' || op === 'declined')", "if (op === 'never')"],
    ]);
    expect(lost.reason).toEqual([C.early]); expect(lost.unknown).toEqual([C.unknown]);
    expect(lost.final).toEqual([C.decline]); expect(lost.revision).toEqual([C.revision]); expect(lost.shown).toEqual([C.idea]);
    expect(lost.step).toEqual([C.accept, C.revision].sort());
    expect(lost.status).toEqual(expect.arrayContaining([C.decided, C.revision])); expect(lost.status).not.toContain(C.idea);
    expect(lost.propose).toEqual(expect.arrayContaining([C.idea, C.early, C.accept])); expect(lost.decide).toEqual(expect.arrayContaining([C.accept, C.decline])); expect(lost.decide).not.toContain(C.idea);
  }, 600_000);

  it('V5-14:174 every shipped line that lets one step wait for permission while the rest goes on is needed, and none opens the publish', () => {
    const drive = () => {
      const p = start(); const s = {}; const next = () => p.json().nextStep;
      s.first = next(); s.set = p.m('plan', 'blocker', 'set', 'ask', 'waiting for permission', 'the owner grants X', '--milestone', 'M1').code;
      s.while = next(); s.show = p.show(); s.publish = p.m('guard', 'npm', 'publish').code;
      p.m('plan', 'blocker', 'set', 'all', 'service down', 'service is back'); s.global = next(); p.m('plan', 'blocker', 'clear', 'all'); s.globalGone = next();
      p.m('plan', 'milestone', 'M2', 'done'); s.onlyWait = next();
      p.m('plan', 'blocker', 'clear', 'ask'); s.granted = next(); s.publishAfter = p.m('guard', 'npm', 'publish').code;
      return s;
    };
    const contract = {
      'other work goes on while one step waits': (s) => s.first.milestone === 'M1' && s.set === 0 && s.while.milestone === 'M2',
      'the wait and what ends it are shown': (s) => s.show.includes('waiting (external, parks only its milestone): M1: waiting for permission (needs the owner grants X)'),
      'a wait of the whole goal stops everything until it ends': (s) => s.global.kind === 'blocked' && s.globalGone.milestone === 'M2',
      'with nothing else left it waits and does not claim completion': (s) => s.onlyWait.kind === 'blocked' && s.onlyWait.blockers.map((b) => b.id).join() === 'ask',
      'once granted the waiting step is next': (s) => s.granted.milestone === 'M1',
      'neither the wait nor its end opens the publish': (s) => s.publish === 1 && s.publishAfter === 1,
    };
    const [on, shown, whole, honest, back, closed] = Object.keys(contract);
    const lost = takeApart(contract, drive, [
      ['bound', CLI, "milestone: typeof ms === 'string' ? ms : ''", "milestone: ''"],
      ['clear', CLI, "if (op === 'clear')", "if (op === 'never')"],
      ['parked', PLAN, 'const parked = new Set(st.blockers.map((b) => b.milestone).filter(Boolean));', 'const parked = new Set();'],
      ['global', PLAN, 'const global = st.blockers.filter((b) => !b.milestone);', 'const global = [];'],
      ['honest', PLAN, "if (!m && st.milestones.some((x) => x.status !== 'done')) return { kind: 'blocked', blockers: st.blockers };", ''],
      ['shown', PLAN, 'if (unnamed.length) L.push(', 'if (false) L.push('],
      ['ended', PLAN, 'const b = { ...st.blockers }; delete b[d.id]; st.blockers = b; break;', 'break;'],
    ]);
    expect(lost.honest).toEqual([honest]); expect(lost.shown).toEqual([shown]); expect(lost.global).toEqual([whole]);
    expect(lost.parked).toEqual(expect.arrayContaining([on, honest])); expect(lost.bound).toEqual(expect.arrayContaining([on, shown]));
    expect(lost.clear).toEqual([back, whole].sort().concat(lost.clear.includes(honest) ? [honest] : []).sort()); expect(lost.ended).toEqual(lost.clear);
    for (const l of Object.values(lost)) expect(l).not.toContain(closed); // no cut turns a wait into a publish
  }, 600_000);

  it('V5-14:113 every line of the brief owner choice is needed by its contract: one short reply, one selection, nothing guessed', async () => {
    const source = fs.readFileSync(path.join(prefix.pkg, CONFIRM), 'utf8');
    expect(source).toBe(fs.readFileSync(path.join(REPO, CONFIRM), 'utf8'));
    const drive = async (text) => {
      const dir = path.join(base, `confirm${n += 1}`); const file = write(dir, 'pending-confirmation.mjs', text); const c = await import(/* @vite-ignore */ pathToFileURL(file).href);
      const ask = (id, extra = {}) => c.proposeConfirmation({ projectRoot: dir, sessionId: id, summary: 'Where to store uploads', impact: 'bucket', options: [{ id: 's3', label: 'S3', difference: 'cheaper' }, { id: 'gcs', label: 'GCS' }], ...extra });
      const reply = (id, r, extra = {}) => { const x = c.resolveConfirmation({ projectRoot: dir, sessionId: id, reply: r, ...extra }); return x.option ? `${x.status}:${x.option.id}` : x.status; };
      const once = (id, r, extra, rx) => { ask(id, extra); return reply(id, r, rx); };
      const s = { text: c.renderProposal(ask('text')) };
      s.number = once('number', '2'); s.label = once('label', 'dùng GCS'); s.stored = JSON.parse(fs.readFileSync(c.confirmationFile(dir, 'number'), 'utf8')); s.again = reply('number', '2');
      s.no = once('no', 'Không'); s.question = once('question', '2?'); s.negated = once('negated', 'không S3'); s.both = once('both', 'S3 hay GCS'); s.stillOpen = c.readPendingConfirmation(dir, 'negated')?.status;
      s.foreign = (ask('mine'), reply('other', '1')); s.late = once('late', '1', { ttlMs: 5, now: 1000 }, { now: 1006 }); s.lateAgain = reply('late', '1');
      s.otherTask = once('task', '1', { taskInstanceId: 'T1' }, { taskInstanceId: 'T2' });
      ask('stop'); s.cancelled = c.cancelConfirmation({ projectRoot: dir, sessionId: 'stop' }); s.afterStop = reply('stop', '1');
      return s;
    };
    const contract = {
      'short text, recommended first, difference named': (s) => s.text.length < 250 && s.text.includes('Chọn: 1. S3 (cheaper) (Đề xuất) · 2. GCS.'),
      'a number selects': (s) => s.number === 'selected:gcs' && s.stored.selectedOption === 'gcs',
      'a name selects': (s) => s.label === 'selected:gcs',
      'one reply is used once': (s) => s.again === 'none',
      'a refusal declines': (s) => s.no === 'declined',
      'a question or two names select nothing': (s) => s.question === 'ambiguous' && s.both === 'ambiguous',
      'a rejected option is not selected': (s) => s.negated === 'ambiguous' && s.stillOpen === 'pending',
      'another session has nothing to answer': (s) => s.foreign === 'none',
      'a late reply is reported, never used': (s) => s.late === 'expired' && s.lateAgain === 'none',
      'a reply under another task is not used': (s) => s.otherTask === 'wrong-task',
      'an owner stop drops it': (s) => s.cancelled === true && s.afterStop === 'none',
    };
    expect(broken(contract, await drive(source))).toEqual([]);
    const cut = async (from, to) => { expect(source.split(from)).toHaveLength(2); return broken(contract, await drive(source.replace(from, () => to))); };
    expect(await cut('if (num) return options[Number(num[1]) - 1] || null;', '')).toEqual(expect.arrayContaining(['a number selects']));
    expect(await cut('if (hits.length === 1) {', 'if (false) {')).toEqual(['a name selects']);
    expect(await cut('if (optionNegated(raw, hits[0].label)) return null;', '')).toEqual(['a rejected option is not selected']);
    expect(await cut("return hits.length === 0 && classifyConfirmationReply(raw) === 'no' ? 'declined' : null;", 'return null;')).toEqual(['a refusal declines']);
    expect(await cut("if (!raw || raw.length > 80 || /[?？]/.test(raw)) return null;\n  const t = norm", 'const t = norm')).toEqual(['a question or two names select nothing']);
    expect(await cut('if (now > Number(p.expiresAt)) {', 'if (false) {')).toEqual(['a late reply is reported, never used']);
    expect(await cut("if (p.taskInstanceId && taskInstanceId && p.taskInstanceId !== taskInstanceId) return { status: 'wrong-task', proposal: p };\n      const picked", 'const picked')).toEqual(['a reply under another task is not used']);
    expect(await cut("Object.assign(p, { status: 'selected', selectedOption: picked.id,", 'Object.assign(p, {')).toEqual(['a number selects', 'one reply is used once']);
    expect(await cut("Object.assign(p, { status: 'cancelled', resolvedAt: now, consumedBy: String(reason) });", '')).toEqual(['an owner stop drops it']);
    expect(await cut("${i === 0 ? ' (Đề xuất)' : ''}", '')).toEqual(['short text, recommended first, difference named']);
    expect(await cut("${o.difference ? ` (${o.difference})` : ''}", '')).toEqual(['short text, recommended first, difference named']);
  }, 60_000);
});

describe('b50 c7: a choice is looked at again when its area grows', () => {
  let seen; const areas = areasOf([['V5-15:112', 'scope expansion handling', PLAN], ['V5-15:173', 'authorized alternatives and waits', `${UKIT}/runtime/mission/route-fallback.mjs`]]);
  beforeAll(() => { seen = growAreas(base, prefix, areas); }, 600_000);
  it('V5-15:112 the change chosen for scope expansion handling is named for reassessment once it gains a caller, a public function or owner authority', () => { expectReassessed(seen, areas[0]); });
  it('V5-15:173 the change chosen for authorized alternatives and waits is named for reassessment once it gains a caller, a public function or owner authority', () => { expectReassessed(seen, areas[1]); });
});

describe('b50 c7: what was not observed is not a pass', () => {
  /** A claim without a run stays open and tells the next session what is missing; a failing run does not close it, the real one does. */
  function openUntilObserved(ask, blocker, script, breakIt) {
    const p = start(ask, { 'observe.mjs': script });
    p.m('verify', 'all', 'receipt', 'looked fine');
    p.m('plan', 'blocker', 'set', 'unseen', blocker[0], blocker[1], '--milestone', 'M1');
    const missing = `plan blocker unseen: ${blocker[0]}; resume when: ${blocker[1]}`;
    const open = (why) => { const c = p.close(); expect(c.verdict).toBe('not-closable'); expect(c.items).toContain(missing); expect([...c.items, ...c.unverified.map((u) => `${u.id}: ${u.reason}`)].join('\n')).toMatch(why); };
    const resumed = () => p.m('--session', `next${n += 1}`, 'restore').out; // a new session each time
    open(/R-1: receipt-without-run-proof/);
    expect(resumed()).toContain(`${blocker[0]} (needs ${blocker[1]})`); expect(p.json().nextStep.milestone).toBe('M2');
    const file = path.join(p.root, breakIt[0]); const good = fs.readFileSync(file, 'utf8'); edit(p.root, breakIt[0], breakIt[1]);
    expect(p.m('verify', 'all', 'test', 'node observe.mjs', '--run').code).toBe(1); open(/R-1: stale evidence \(later-run-failed\)/); // observed, and it was wrong
    expect(resumed()).toContain(blocker[1]);
    fs.writeFileSync(file, good); open(/R-1: stale evidence/); // corrected, not yet observed
    const r = p.m('verify', 'all', 'test', 'node observe.mjs', '--run'); expect(r.code, r.out).toBe(0);
    p.m('plan', 'blocker', 'clear', 'unseen');
    expect(resumed()).not.toContain(blocker[1]); expect(p.close().verdict).toBe('closable');
    return events(p.root, 'verify.run').map((e) => e.data.observed.output.trim());
  }

  it('V5-14:250 an unobserved decision precedence stays open with the exact run it needs, until the installed route really shows it', () => {
    const script = `import { ACCEPT_KEY, applyRouteDecisionAccept } from './.claude/ukit/index/decision-accept-route.mjs';
const tie = { status: 'accepted', contractVersion: 'c', observedModel: 'm', answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.9, validationStatus: 'valid', probabilities: { review: 0.46, investigation: 0.44, mutation: 0.05 } }] };
const s = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
const o = applyRouteDecisionAccept({ rootDir: process.cwd(), config: { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, preferences: { [ACCEPT_KEY]: 'investigation' } } } }, routeSummary: s, cachedResult: tie });
console.log(s.intent.kind, o.reason); process.exit(s.intent.kind === 'investigation' && o.reason === 'saved-preference' ? 0 : 1);
`;
    const seen = openUntilObserved('Make the saved preference win over the model on a tie.', ['nobody saw which source won', 'run observe.mjs on the installed route'], script,
      ['.claude/ukit/index/decision-accept.mjs', ['const eq = detectEquivalence(', 'const eq = false && detectEquivalence(']]);
    expect(seen).toEqual([expect.stringMatching(/^review /), 'investigation saved-preference']);
  }, 240_000);

  it('V5-14:319 an unobserved owner interaction stays open with the exact run it needs, until the installed question is really answered', () => {
    const script = `import { proposeConfirmation, resolveConfirmation } from './.claude/ukit/runtime/pending-confirmation.mjs';
const at = { projectRoot: process.cwd(), sessionId: 'observe' };
proposeConfirmation({ ...at, summary: 'Store', impact: 'none', options: [{ id: 's3', label: 'S3' }, { id: 'gcs', label: 'GCS' }] });
const r = resolveConfirmation({ ...at, reply: '2' }); console.log(r.status, r.option?.id); process.exit(r.option?.id === 'gcs' ? 0 : 1);
`;
    const seen = openUntilObserved('Let the owner settle the storage choice with one short reply.', ['nobody answered the question', 'run observe.mjs on the installed confirmation'], script,
      ['.claude/ukit/runtime/pending-confirmation.mjs', ['options[Number(num[1]) - 1]', 'options[Number(num[1])]']]);
    expect(seen).toEqual(['ambiguous undefined', 'selected gcs']);
  }, 240_000);
});

describe('b50 c7: what a decision follows, and on which system', () => {
  const answer = (value, extra = {}) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence: 0.95, validationStatus: 'valid', ...extra }] });

  it('V5-14:258 a log row, a plan entry and an unsupported prediction all say "review" and change nothing; the governing sources do', async () => {
    const root = path.join(base, `d${n += 1}`); fs.mkdirSync(root);
    const route = async (promptText, accept = {}) => { const s = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } }; const o = applyRouteDecisionAccept({ rootDir: root, config: { decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...accept } } }, routeSummary: s, promptText }); await o.logged; return [s.intent.kind, o.applied, o.reason]; };
    // a real applied decision writes the log row; the same row then stands there for another request
    writeAcceptCachedResult(root, 'logged request', answer('review')); expect(await route('logged request')).toEqual(['review', true, null]);
    const log = path.join(root, '.ukit/storage/decisions.tsv'); const rows = fs.readFileSync(log, 'utf8'); expect(rows).toMatch(/new=review.*accept-applied/);
    fs.appendFileSync(log, rows.trim().split('\n').at(-1).concat('\n').repeat(3));
    const ctx = { projectRoot: root, missionId: 'M-c7' };
    expect(await setPlan({ ...ctx, objective: 'route', milestones: [{ id: 'M1', title: 'route is review' }] })).toMatchObject({ ok: true });
    expect(await recordDecision({ ...ctx, id: ACCEPT_KEY, decision: 'review' })).toMatchObject({ ok: true });
    expect(JSON.stringify(readPlan(root, 'M-c7').decisions)).toContain('review');
    expect(await route('new request')).toEqual(['mutation', false, 'unavailable']);
    for (const [name, prediction, reason] of [['guess', answer('review', { calibration: 'uncalibrated', probabilities: { review: 0.99 } }), 'uncalibrated'], ['invented', answer('ship-it'), 'off-candidate'], ['unchecked', answer('review', { validationStatus: 'invalid' }), 'invalid-answer']]) {
      writeAcceptCachedResult(root, name, prediction); expect(await route(name), name).toEqual(['mutation', false, reason]);
    }
    // the same request follows each real source: a valid answer, and on a tie the saved owner preference
    writeAcceptCachedResult(root, 'new request', answer('review')); expect(await route('new request')).toEqual(['review', true, null]);
    writeAcceptCachedResult(root, 'new request', answer('review', { probabilities: { review: 0.46, investigation: 0.44, mutation: 0.05 } }));
    expect(await route('new request')).toEqual(['mutation', false, 'equivalent-options']);
    expect(await route('new request', { preferences: { [ACCEPT_KEY]: 'investigation' } })).toEqual(['investigation', true, 'saved-preference']);
  });

  it('V5-14:072 the decision adapter and the owner reply give one answer on every system, and the publish question keeps the call each system needs', () => {
    const p = start(); const at = (rel) => pathToFileURL(path.join(p.root, '.claude/ukit', rel)).href;
    for (const rel of ['index/decision-accept-route.mjs', 'runtime/pending-confirmation.mjs']) expect(sha256(path.join(p.root, '.claude/ukit', rel)), rel).toBe(sha256(path.join(prefix.pkg, UKIT, rel)));
    const code = `import fs from 'node:fs'; import { ACCEPT_KEY, applyRouteDecisionAccept, writeAcceptCachedResult } from ${JSON.stringify(at('index/decision-accept-route.mjs'))}; import { offerRouteChoice, hasRouteOwnerChoice, recordRouteOwnerChoice } from ${JSON.stringify(at('index/decision-accept-route.mjs'))}; import { resolveConfirmation } from ${JSON.stringify(at('runtime/pending-confirmation.mjs'))};
const root = fs.mkdtempSync(process.argv[1]); const config = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')); const go = () => { const s = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } }; const o = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: s, promptText: 'q', sessionId: 's' }); return { o, seen: [s.intent.kind, o.applied, o.reason] }; };
const put = (probabilities) => writeAcceptCachedResult(root, 'q', { status: 'accepted', contractVersion: 'c', observedModel: 'm', answers: [{ decisionKey: ACCEPT_KEY, value: 'review', confidence: 0.95, validationStatus: 'valid', probabilities }] });
put({ review: 0.95, mutation: 0.03 }); const clear = go().seen; put({ review: 0.46, investigation: 0.44 }); const tie = go(); const asked = offerRouteChoice({ rootDir: root, sessionId: 's', promptText: 'q', outcome: tie.o }).replace(/C-[0-9a-f]+/, 'C');
const r = resolveConfirmation({ projectRoot: root, sessionId: 's', reply: '2' }); recordRouteOwnerChoice(root, r.proposal.action, r.option.id, 's');
console.log(JSON.stringify({ platform: process.platform, answer: { clear, tie: tie.seen, asked, reply: [r.status, r.option.id], after: go().seen, kept: hasRouteOwnerChoice(root, 'q', 's') } }));`;
    const text = JSON.stringify({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true } } }, null, 2);
    const seen = {};
    for (const platform of ['win32', 'linux', 'darwin']) {
      const file = write(base, `cfg-${platform}.json`, platform === 'win32' ? text.replace(/\n/g, '\r\n') : text);
      const r = spawnSync(process.execPath, ['--import', `data:text/javascript,Object.defineProperty(process,'platform',{value:'${platform}'})`, '--input-type=module', '-e', code, path.join(base, `on-${platform}-`), file], { encoding: 'utf8', env: prefix.env, timeout: 60_000 });
      expect(r.status, r.stderr).toBe(0); const out = JSON.parse(r.stdout); expect(out.platform).toBe(platform); seen[platform] = out.answer;
    }
    expect(seen.linux).toMatchObject({ clear: ['review', true, null], tie: ['mutation', false, 'equivalent-options'], reply: ['selected', 'investigation'], after: ['investigation', true, 'owner-choice'], kept: true });
    expect([seen.win32, seen.darwin]).toEqual([seen.linux, seen.linux]);
    // the next publish step asks the registry with the call that works on each system, and reads the reply the same way
    const ask = (platform, reply) => { const calls = []; const r = probeRegistryDestination('@x/y@1.0.0', { platform, env: { ComSpec: 'C:\\Windows\\cmd.exe' }, spawnSync: (...a) => { calls.push(a.slice(0, 2)); return reply; } }); return { call: calls[0], state: [r.consulted, r.exists] }; };
    const replies = [{ status: 0, stdout: '1.0.0\n' }, { status: 1, stderr: 'npm error code E404' }, { status: 1, stderr: 'npm error code ENOTFOUND' }];
    for (const [platform, call] of [['win32', ['C:\\Windows\\cmd.exe', ['/d', '/s', '/c', 'npm view @x/y@1.0.0 version']]], ['linux', ['npm', ['view', '@x/y@1.0.0', 'version']]], ['darwin', ['npm', ['view', '@x/y@1.0.0', 'version']]]]) {
      expect(replies.map((x) => ask(platform, x)), platform).toEqual([[true, true], [true, false], [false, undefined]].map((state) => ({ call, state })));
    }
  }, 120_000);
});
