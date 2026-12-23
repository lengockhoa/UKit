// @test-size light
// RECORD: docs/release/evidence/v5-b48-l3-change-reassessment.json, the author's reassessment of the product changes of this slice.
// DRIVE: each entry is checked against the current shipped tree (files, callers) and its changed and unchanged behaviour is run. Cases: 14
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup } from '../../mission/_wp3-helpers.js';
import { cli, events, launch, load, REPO, say } from './_l3-drive.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import { resolveDirector } from '../../../src/core/runtimeConfig.js';
import { collectSkillAccuracy } from '../../../src/diagnostics/skillAccuracy.js';
import * as srcCatalog from '../../../src/index/routeCatalog.js';
import * as catalog from '../../../template_project/.claude/ukit/index/route-catalog.mjs';
import { projectPlaybookNote } from '../../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { producerOf } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { playbookStep, workerGuidanceStep, WORKER_GUIDANCE_CAP } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { planEffortApplication, resolveDirectorBinding } from '../../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const REC = load('change-reassessment');
const change = (id) => REC.changes.find((c) => c.id === id);
const put = (root, rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); return f; };
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? walk(path.join(d, e.name)) : /\.(?:m?js|cjs|sh)$|^ukit$/.test(e.name) ? [path.join(d, e.name)] : []));
const TREE = ['src', 'bin', 'template_project'].flatMap((d) => walk(path.join(REPO, d))).map((f) => [path.relative(REPO, f).split(path.sep).join('/'), fs.readFileSync(f, 'utf8')]);
const callersOf = (s) => TREE.filter(([, t]) => new RegExp(`(?<![\\w$])${s}(?![\\w$])`).test(t)).map(([f]) => f).sort();
// The entry still describes the shipped tree: a new caller, a moved edit or a dropped file needs a new reassessment.
const current = (id) => { const c = change(id); expect(callersOf(c.symbol), 'callers').toEqual([...c.callers].sort()); for (const [f, mark] of Object.entries(c.marks)) { expect(c.files).toContain(f); expect(TREE.find(([x]) => x === f)[1], f).toContain(mark); } for (const k of ['callers', 'behavior', 'authority']) expect(c.widened[k].length).toBeGreaterThan(3); return c; };
const env = async (vars, fn) => { const old = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]])); Object.assign(process.env, vars); try { return await fn(); } finally { for (const [k, v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const taskOf = (c, id) => events(c, 'dispatch').find((e) => e.data.toolUseId === id)?.data.taskId;
async function twoSessions() { const a = await setup('s1'); const b = { ...a, sessionKey: 's2' }; await say(a, 'Fix the rounding error in src/tax.js.'); await say(b, 'Add a CSV export to the reports page.'); return { a, b }; }
async function owner(vars, ...args) { const c = await setup('owner-1'); await say(c, 'Fix the failing add test.'); await env(vars, () => runMission({ projectRoot: c.projectRoot, argv: [...args, 'verify', 'AC-1', 'test', 'node -e 0', '--run'], log: () => {} })); return (await loadGraph(c)).state.acs['AC-1'].evidence[0]?.producer.session; }
const digest = (sessionKey) => producerOf({ sessionKey }).session;
async function planned() { const c = await setup('s1'); await say(c, 'Release the package.'); const f = put(c.projectRoot, 'plan.json', '{"objective":"ship"}'); const plan = (...a) => cli(c, 'plan', ...a); await plan('set', f); await plan('candidate', 'c1', '9.9.9'); for (const k of ['release-verify', 'review']) await plan('evidence', k, `${k} ok`); return { c, plan, reconcile: async (id) => (await plan('reconcile', '--candidate', id, '--version', '9.9.9', '--registry-version', '9.9.8')).out }; }
async function accuracy(entries) { const root = mkRoot(); put(root, '.ukit/storage/cache/route-audit.json', JSON.stringify({ entries: entries.map(([k, taskKind]) => ({ ts: 1, source: 'route-task', requestKey: k, taskType: 'x', executionMode: 'x', skillIds: [k.split('-')[0]], taskKind })) })); for (const [k, , ledger] of entries) put(root, `.ukit/storage/cache/exec-ledger/${k}.json`, JSON.stringify({ requestKey: k, writeSucceeded: false, ...ledger })); return collectSkillAccuracy(root); }
const SKILL = (id, extra = '') => `---\nname: ${id}\ndescription: Use for docs/rules/${id}.md work.\n${extra}---\nBody\n`;
const pb = (id, body) => `---\nid: ${id}\nlanes: [find-cause]\n---\n${body}\n`;

describe('product changes of this slice, reassessed', () => {
  it('V5-02:051 the entry change reached no new caller, and the owner still decides when a session takes over earlier work', async () => {
    const c = current('session-bound-worker'); expect(c.callers.filter((f) => /otherSessionReqs\([\s\S]{0,200}\)\.foreign/.test(TREE.find(([x]) => x === f)[1]))).toEqual(['template_project/.claude/ukit/runtime/mission/hooks.mjs']);
    const { a, b } = await twoSessions(); await launch(b, 'w2', 'Do the work.'); await launch(a, 'w1', 'Do the work.'); expect([taskOf(a, 'w1'), taskOf(a, 'w2')]).toEqual(['T-1', 'T-2']);
    const s3 = { ...a, sessionKey: 's3' }; await say(s3, 'Continue the earlier work.'); await launch(s3, 'w3', 'Do the work.'); expect(taskOf(a, 'w3')).toBe('T-1');
  });
  it('V5-02:052 the entry fix is one optional argument and one call: with a single session or a named task nothing else changes', async () => {
    const c = current('session-bound-worker'); expect(c.files).toEqual(Object.keys(c.marks).sort()); expect(c.size.added + c.size.removed).toBeLessThan(15);
    const one = await setup('s1'); await say(one, 'Fix the rounding error in src/tax.js.'); await launch(one, 'w1', 'Do the work.'); expect(taskOf(one, 'w1')).toBe('T-1');
    const { a, b } = await twoSessions(); await launch(b, 'w', '[ukit-task T-1] do the work.'); expect(taskOf(a, 'w')).toBe('T-1');
  });
  it('V5-02:234 the evidence owner change is local to verify, and a session the owner names still wins', async () => {
    current('evidence-owner'); const id = { UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'host-1' };
    expect(await owner(id)).toBe(digest('host-1')); expect(await owner(id, '--session', 'named')).toBe(digest('named'));
  });
  it('V5-02:235 the evidence owner change is one edit in one file: Codex and omp record what they recorded before', async () => {
    const c = current('evidence-owner'); expect(c.files).toEqual(Object.keys(c.marks)); expect(c.size.added).toBeLessThanOrEqual(3);
    expect(await owner({ UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: 'host-2' })).toBe(digest('host-2')); for (const h of ['codex', 'omp']) expect(await owner({ UKIT_HARNESS: h, CLAUDE_CODE_SESSION_ID: 'host-1' }), h).toBe(digest('codex'));
  });
  it('V5-05:051 status and dispatch read the Director through one function, the default stays Claude Code with model null, and an owner value is honoured', () => {
    current('one-director-resolver'); expect(resolveDirector).toBe(resolveDirectorBinding); const d = (director) => resolveDirector({ orchestration: { director } });
    for (const v of [undefined, null, 'codex', { engine: 'nope', model: 'x' }]) expect(d(v)).toEqual({ engine: 'claude-code', model: null }); expect(resolveDirector(null)).toEqual({ engine: 'claude-code', model: null });
    const own = Object.freeze({ engine: 'codex', model: 'owner-model' }); expect(d(own)).toEqual({ engine: 'codex', model: 'owner-model' });
  });
  it('V5-05:173 high effort is applied in one verified case only: an owner rule, an unknown mode, an explicit effort and the other hosts keep it advisory', () => {
    current('high-effort'); const ok = { engine: 'claude', effort: 'high', hostVersion: '2.1.332', permissionMode: 'default' }; const plan = (more) => planEffortApplication({ ...ok, ...more });
    expect(plan()).toEqual({ applied: 'applied-host-input', effort: 'high' }); for (const effort of ['medium', 'low', null]) expect(plan({ effort })).toBeNull();
    const why = { 'deny-rule-would-be-skipped': { permissionRule: 'deny' }, 'ask-rule-would-be-skipped': { permissionRule: 'ask' }, 'permission-mode-unknown-or-plan': { permissionMode: 'plan' }, 'explicit-effort': { callerEffort: 'low' }, 'host-effort-input-not-verified': { hostVersion: '2.1.331' }, 'fork-runs-at-parent-effort': { subagentType: 'fork' }, 'unsupported-shape': { batch: true }, 'omp-bridge-cannot-rewrite-input': { engine: 'omp' }, 'codex-no-hooks': { engine: 'codex' } };
    for (const [w, more] of Object.entries(why)) expect(plan(more), w).toEqual({ applied: 'advisory', why: w });
  });
  it('V5-05:234 the reconcile change reached no other reader of the publish decision, and the asked candidate is no longer called eligible on the results of another one', async () => {
    current('reconcile-candidate'); const p = await planned(); expect(await p.reconcile('c1')).toMatch(/plan publish: eligible/); expect(await p.reconcile('c2')).toContain('plan publish: not-eligible (evidence belongs to another candidate)');
  });
  it('V5-05:235 the reconcile change is one text line in one file: after a new result for the new candidate it reads eligible again', async () => {
    const c = current('reconcile-candidate'); expect(c.files).toEqual(Object.keys(c.marks)); expect(c.size.added).toBeLessThanOrEqual(3);
    const p = await planned(); await p.plan('candidate', 'c2', '9.9.9'); expect(await p.reconcile('c2')).not.toMatch(/plan publish: eligible/); for (const k of ['release-verify', 'review']) await p.plan('evidence', k, `${k} on c2`); expect(await p.reconcile('c2')).toMatch(/plan publish: eligible/);
  });
  it('V5-06:047 every catalog entry added since v5.0.0 names an approved requirement, and nothing was removed', () => {
    const { baseline, added, removed } = REC.catalog; const now = catalog.ROUTE_CATALOG.map((e) => e.id); expect(baseline.ids.length).toBe(30);
    expect(now.filter((id) => !baseline.ids.includes(id))).toEqual(added.map((a) => a.id)); expect(baseline.ids.filter((id) => !now.includes(id))).toEqual(removed); expect(srcCatalog.ROUTE_CATALOG.map((e) => e.id)).toEqual(now);
    for (const a of added) for (const ref of a.approvedBy) { const [slice, id] = ref.split(':'); const row = JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/v5-trace/${slice}.json`), 'utf8')).requirements.find((r) => r.id === id); expect(row?.textSha, ref).toMatch(/^[0-9a-f]{16}$/); }
  });
  it('V5-06:051 owner Skills became routable without a new caller, and a managed id is never taken over by a file of the owner', async () => {
    current('owner-skill-route'); const root = mkRoot(); for (const [id, x] of [['debugging-toolkit', ''], ['invoice-rules', ''], ['notes', ''], ['tax', 'triggers: [vat]\n']]) put(root, `.claude/skills/${id}/SKILL.md`, SKILL(id, x));
    const managed = catalog.ROUTE_CATALOG.map((e) => e.id); for (const m of [catalog, srcCatalog]) { const es = await m.loadCustomSkillEntries(root, managed); const hit = (p) => es.filter((e) => e.signals.some((s) => s.type === 'prompt' && s.regex.test(p))).map((e) => e.id); expect(es.map((e) => e.id)).not.toContain('debugging-toolkit'); expect(hit('apply the invoice rules')).toEqual(['invoice-rules']); expect(hit('send an invoice; take notes')).toEqual([]); expect(hit('see docs/rules/notes.md')).toEqual(['notes']); expect(hit('check the vat')).toEqual(['tax']); }
  });
  it('V5-06:112 a worker is sent to the project copy of its Playbook only when there is one, and its guidance stays limited to its part', async () => {
    current('worker-playbook-path'); const run = async (own) => { const c = await setup('s1'); if (own) put(c.projectRoot, '.ukit/playbooks/bug-fix.md', pb('bug-fix', 'owner')); await say(c, 'Fix the rounding error in src/tax.js.'); await playbookStep({ projectRoot: c.projectRoot, payload: { session_id: 's1' }, playbookId: 'bug-fix', playbookFile: '/x/bug-fix.md' }); await launch(c, 'w', '[ukit-task T-1] Fix src/tax.js.', { subagent_type: 'feature-implementer' }); return workerGuidanceStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SubagentStart', session_id: 's1', agent_type: 'feature-implementer' } }); };
    const [own, none] = [await run(true), await run(false)]; expect(own).toContain('(.ukit/playbooks/bug-fix.md in this project)'); expect(none).toContain('(~/.ukit/playbooks/bug-fix.md)'); for (const t of [own, none]) { expect(t).toContain('apply its rules to your part only'); expect(t.length).toBeLessThanOrEqual(WORKER_GUIDANCE_CAP + 40); }
  });
  it('V5-06:173 both routers name the Playbook files of the owner, never write them, and say nothing where there are none', async () => {
    const c = current('owner-playbook-note'); expect(c.callers).toEqual(expect.arrayContaining(['template_project/.claude/ukit/index/route-task.mjs', 'template_project/.claude/ukit/runtime/skill-router-core.mjs']));
    const root = mkRoot(); expect(await projectPlaybookNote({ projectRoot: root })).toBe(''); const f = put(root, '.ukit/playbooks/bug-fix.md', pb('bug-fix', 'owner text')); put(root, '.ukit/playbooks/broken.md', 'no frontmatter'); const before = fs.readFileSync(f, 'utf8');
    const note = await projectPlaybookNote({ projectRoot: root }); expect(note).toContain('bug-fix → '); expect(note).not.toContain('broken'); expect(await projectPlaybookNote({ projectRoot: root, skip: 'bug-fix' })).toBe(''); expect(fs.readFileSync(f, 'utf8')).toBe(before);
  });
  it('V5-06:234 the accuracy change keeps its readers: a report-only route is counted apart, and a missed write still lowers the number', async () => {
    current('report-only-metric'); const r = await accuracy([['review-1', 'READ_ONLY'], ['review-2', 'READ_ONLY'], ['fix-1', 'CODE_IMPLEMENTATION'], ['fix-2', 'CODE_IMPLEMENTATION']]); expect(r.skills.review).toMatchObject({ triggers: 2, joined: 2, reportOnly: 2, accuracy: null }); expect(r.skills.fix).toMatchObject({ joined: 2, writeFail: 2, accuracy: 0 }); expect(r.lowAccuracy.map((x) => x.id)).toEqual(['fix']);
  });
  it('V5-06:235 the accuracy change is one branch in one file: a report-only route that did try to write is scored as before', async () => {
    const c = current('report-only-metric'); expect(c.files).toEqual(Object.keys(c.marks)); expect(c.size.added).toBeLessThanOrEqual(5);
    const r = await accuracy([['review-1', 'READ_ONLY', { writeAttempted: true }], ['review-2', 'READ_ONLY', { writeSucceeded: true }], ['fix-1', 'CODE_IMPLEMENTATION', { writeSucceeded: true }]]); expect(r.skills.review).toMatchObject({ joined: 2, writeOk: 1, writeFail: 1, accuracy: 0.5 }); expect(r.skills.review.reportOnly ?? 0).toBe(0); expect(r.skills.fix.accuracy).toBe(1);
  });
});
