// V5-03 Auto Decision: intake keeps each prompt part as its original kind (examples, alternatives, prohibitions, late
// work), classifies follow-ups against the live requirement map, invalidates proof a later requirement affects,
// selects Playbooks by risk as well as markers, and does not turn historic publish text into a release obligation.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, loadGraph, persistGraph, setup } from './_wp3-helpers.js';
import { extractRequirements, classifyPrompt, isRestrictionReq } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { closureCheck, wantsPublish } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { resolvePlaybookId } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';

afterEach(cleanRoots);
const MASTER = [
  'Urgent: fix the login crash in src/auth.js first.',
  'Example:',
  '```sh',
  'npm publish',
  '```',
  'Alternatively you could cache tokens.',
  'Do not touch the billing module.',
  'Later, add a logout test in tests/auth.test.js.',
].join('\n');
const reqs = (g) => Object.values(g.state.reqs);
const byText = (g, re) => reqs(g).find((r) => re.test(r.text));
const route = (promptText, executionMode, escalationTriggers = []) => resolvePlaybookId({ promptText, executionMode, escalationTriggers, builtinDir: '/nonexistent-w53' });

describe('V5-03 prompt parts keep their original kind', () => {
  // V5-03 #65
  it('an example command block is inert and an alternative stays a suggestion, never an order', () => {
    const r = extractRequirements(MASTER).requirements;
    expect(r.map((x) => x.text)).not.toContain('npm publish');
    expect(r.some((x) => /^Example/.test(x.text))).toBe(false);
    const alt = r.find((x) => /Alternatively/.test(x.text));
    expect(alt.kind).toBe('suggestion');
    expect(isRestrictionReq(alt.kind, alt.text)).toBe(true);
    // the same command outside an example block is an order
    expect(wantsPublish('Fix the login crash, then npm publish')).toBe(true);
  });

  // V5-03 #65
  it('an advisory clause inside an order is kept as an attached suggestion while the order stays work', () => {
    const [r] = extractRequirements('Add retry to the client, ideally with jitter').requirements;
    expect(r.kind).toBe('feature');
    expect(r.suggestions).toEqual(['ideally with jitter']);
  });

  // V5-03 #127 #65
  it('late and negative requirements are preserved while the urgent first item is prioritized', async () => {
    const c = await setup('w53-in');
    const r = await feed(c, MASTER);
    const g = await loadGraph(c);
    const first = byText(g, /login crash/);
    const late = byText(g, /logout test/);
    const neg = byText(g, /billing/);
    expect(first).toMatchObject({ kind: 'defect', priority: 'high' });
    expect(late).toMatchObject({ kind: 'test', status: 'active' });
    expect(neg).toMatchObject({ kind: 'prohibition', status: 'active' });
    // work items get tasks; the prohibition and the alternative are kept as restrictions, not tasks
    const tasked = new Set(Object.values(g.state.tasks).flatMap((t) => t.reqIds));
    expect(tasked.has(first.id)).toBe(true);
    expect(tasked.has(late.id)).toBe(true);
    expect(tasked.has(neg.id)).toBe(false);
    expect(tasked.has(byText(g, /Alternatively/).id)).toBe(false);
    expect(r.applied.reqIds).toHaveLength(4);
  });

  // V5-03 #127
  it('a mixed prohibition that also carries an order stays work, a pure one stays a restriction', () => {
    expect(isRestrictionReq('prohibition', 'Do not touch the billing module')).toBe(true);
    expect(isRestrictionReq('prohibition', 'Never use var, then rewrite utils.js')).toBe(false);
    expect(isRestrictionReq('prohibition', "Don't forget to add tests")).toBe(false);
  });
});

describe('V5-03 classification against the full requirement map', () => {
  const LIVE = [
    { id: 'R1', text: 'Fix the JSON parser crash on empty input', kind: 'defect', status: 'active' },
    { id: 'R2', text: 'Add a dark mode toggle to the settings page', kind: 'ui', status: 'active' },
  ];
  // V5-03 #122
  it('the same follow-up shape relates to the requirement it overlaps, not to the prompt alone', () => {
    expect(classifyPrompt({ text: 'The JSON parser still crashes on empty input', requirements: LIVE }).relation).toMatchObject({ type: 'defect', targets: ['R1'] });
    expect(classifyPrompt({ text: 'Instead of the dark mode toggle, use a theme dropdown on the settings page', requirements: LIVE }).relation).toMatchObject({ type: 'supersedes', targets: ['R2'] });
    expect(classifyPrompt({ text: 'Also add keyboard shortcuts to the dark mode toggle', requirements: LIVE }).relation).toMatchObject({ type: 'extends', targets: ['R2'] });
    // without the map the same defect text has no target
    expect(classifyPrompt({ text: 'The JSON parser still crashes on empty input', requirements: [] }).relation).toMatchObject({ type: 'defect', targets: [] });
    // a superseded requirement is no longer part of the live map
    const gone = LIVE.map((r) => (r.id === 'R2' ? { ...r, status: 'superseded' } : r));
    expect(classifyPrompt({ text: 'Also add keyboard shortcuts to the dark mode toggle', requirements: gone }).relation.targets).not.toContain('R2');
  });

  // V5-03 #137 #128
  it('a regression report invalidates the verified task and stales its proof, keeping the original requirement', async () => {
    const c = await setup('w53-reg');
    await feed(c, 'Fix the login crash in src/auth.js');
    let g = await loadGraph(c);
    const [t1] = Object.values(g.state.tasks);
    for (const id of t1.acIds) g.recordEvidence(id, { kind: 'test', ref: 'vitest#login' });
    await persistGraph(g, c);
    g = await loadGraph(c);
    expect(g.state.tasks[t1.id].status).toBe('verified');
    const r = await feed(c, 'The login crash in src/auth.js still happens');
    expect(r.applied.relation).toMatchObject({ type: 'defect', targets: ['R-1'] });
    g = await loadGraph(c);
    expect(g.state.tasks[t1.id].status).toBe('invalidated');
    expect(t1.acIds.map((id) => g.state.acs[id].status)).toEqual(['stale']);
    expect(g.state.reqs['R-1']).toMatchObject({ status: 'active', text: 'Fix the login crash in src/auth.js' });
    expect(extractRequirements('Fix the login crash in src/auth.js').requirements[0].files).toEqual(['src/auth.js']);
  });

  // V5-03 #128
  it('a superseding prompt keeps the old requirement on record with a reference to its replacement', async () => {
    const c = await setup('w53-sup');
    await feed(c, 'Add a dark mode toggle to the settings page');
    const r = await feed(c, 'Instead of the dark mode toggle, use a theme dropdown on the settings page');
    const neu = byText(await loadGraph(c), /theme dropdown/);
    expect(r.applied.relation).toMatchObject({ type: 'supersedes', targets: ['R-1'] });
    // the replaced requirement leaves the live map but is kept on record (archive) with its replacement reference
    expect(byText(await loadGraph(c), /^Add a dark mode/)).toBeUndefined();
    const archive = fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), 'graph-archive.jsonl'), 'utf8')
      .split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const old = archive.find((x) => x.kind === 'reqs' && x.item.id === 'R-1').item;
    expect(old).toMatchObject({ status: 'superseded', supersededBy: neu.id, text: 'Add a dark mode toggle to the settings page' });
    expect(archive.find((x) => x.kind === 'tasks' && x.item.reqIds.includes('R-1')).item.status).toBe('cancelled');
  });
});

describe('V5-03 Playbook selection by markers, scope and risk', () => {
  // V5-03 #123
  it('a trivial lane gets no Playbook unless the prompt carries a risk signal', async () => {
    expect(await route('fix the typo in the README', 'tiny-fix')).toMatchObject({ playbookId: null, workGroup: null, reason: 'trivial-lane' });
    const risky = await route('fix the typo in the auth password check', 'tiny-fix');
    expect(risky.reason).not.toBe('trivial-lane');
    expect(risky.workGroup).toBe('bug-fix');
    const flagged = await route('fix the typo in the README', 'tiny-fix', ['security']);
    expect(flagged.workGroup).toBe('bug-fix');
  });

  // V5-03 #123
  it('a prompt matching two Playbooks is surfaced as ambiguous with both candidates rather than guessed', async () => {
    const r = await route('fix the auth token crash in the migration', 'local-fix');
    expect(r).toMatchObject({ playbookId: null, reason: 'ambiguous-route' });
    expect(r.candidates).toEqual(['bug-fix', 'migration']);
  });
});

describe('V5-03 development-only case with historical publish text', () => {
  // V5-03 #364
  it('a past release narration adds no release obligation, a present publish order does', async () => {
    const dev = await setup('w53-dev');
    await feed(dev, 'Version 2.0.0 was already published to npm last week. Fix the rounding bug in src/totals.js.');
    let g = await loadGraph(dev);
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
    await persistGraph(g, dev);
    const d = await closureCheck({ projectRoot: dev.projectRoot, missionId: dev.missionId, sessionKey: dev.sessionKey });
    expect(d.release).toBeUndefined();
    expect(d.releaseScope).toMatchObject({ applicable: false, reason: 'historic-release-mention' });

    const ship = await setup('w53-ship');
    await feed(ship, 'Fix the rounding bug in src/totals.js and publish the fix to npm.');
    g = await loadGraph(ship);
    for (const ac of Object.values(g.state.acs)) g.recordEvidence(ac.id, { kind: 'test', ref: 'vitest#totals' });
    await persistGraph(g, ship);
    const s = await closureCheck({ projectRoot: ship.projectRoot, missionId: ship.missionId, sessionKey: ship.sessionKey });
    expect(s.verdict).toBe('not-closable');
    expect(s.release).toMatchObject({ code: 'release-receipt-missing' });
  });
});
