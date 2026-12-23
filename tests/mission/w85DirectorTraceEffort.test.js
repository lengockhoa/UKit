// Wave 8 (N=5): V5-05 Director trace through the installed status entry and worker effort / escalation on the real dispatch path.
// Every case runs in its own temp project; config is written to .ukit/storage/config.json or passed explicitly.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { buildStatusReport, formatStatusReport, buildDirectorTrace } from '../../src/core/status.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { dispatchStep, assignmentKey, assignmentDepthCues } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { classifyModelTier } from '../../template_project/.claude/ukit/index/tier-lane.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); cleanRoots(); });
const project = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w85-dir-')); dirs.push(d); return d; };
const writeCfg = (dir, obj) => { fs.mkdirSync(path.join(dir, '.ukit/storage'), { recursive: true }); fs.writeFileSync(path.join(dir, '.ukit/storage/config.json'), JSON.stringify(obj)); };
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };
const lines = (r) => [].concat(formatStatusReport(r)).join('\n');

const TIERS = { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } };
const cfg = (extra = {}) => ({ orchestration: { modelTiers: TIERS, ...extra } });
const pay = (c, id, input) => ({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input });
const start = (c, id, input, config = cfg()) => dispatchStep({ projectRoot: c.projectRoot, config, payload: pay(c, id, input) });
const finish = (c, id, input, response, config = cfg()) => dispatchStep({ projectRoot: c.projectRoot, config, payload: { hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: input, tool_response: response } });
const dispatchOf = (c, id) => readEvents(c.projectRoot, c.missionId).find((e) => e.kind === 'dispatch' && e.data.toolUseId === id);
const FIX = { description: 'fix parser', prompt: 'Fix the crash in `parseRow` in src/parser.js and add a regression test' };

describe('Director resolver: persisted engine, raw model and effective worker models observed separately', () => {
  // V5-05 #21 #500
  it('status keeps the saved raw Director, the resolved binding and each worker lane model as three observations', async () => {
    const p = project();
    writeCfg(p, { orchestration: { director: { engine: 'omp', model: 'unic-smart' }, modelTiers: { code: { claudeModel: 'my-sonnet', genericModel: 'my-code', ompRole: 'default' } } } });
    const r = await buildStatusReport(p);
    expect(r.directorTrace.persisted).toEqual({ engine: 'omp', model: 'unic-smart' });
    expect(r.directorTrace.resolved).toEqual({ engine: 'omp', model: 'unic-smart' });
    expect(r.directorTrace.dropped).toBe(false);
    expect(r.directorTrace.workers.code).toEqual({ claudeModel: 'my-sonnet', genericModel: 'my-code', ompRole: 'default' });
    expect(r.directorTrace.workers.lite).toEqual({ claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' });
    expect(lines(r)).toMatch(/Worker lanes:\s+lite claude-haiku-4-5\|unic-lite\|smol \/ code my-sonnet\|my-code\|default \/ smart claude-opus-5\|unic-smart\|slow/);
  });

  // V5-05 #21 #53
  it('a saved Director the resolver cannot use stays visible as saved while the resolved default applies', async () => {
    const p = project();
    writeCfg(p, { orchestration: { director: { engine: 'gemini', model: 'g-1' } } });
    const r = await quiet(() => buildStatusReport(p));
    expect(r.directorTrace.persisted).toEqual({ engine: 'gemini', model: 'g-1' });
    expect(r.director).toEqual({ engine: 'claude-code', model: null });
    expect(r.directorTrace.dropped).toBe(true);
    expect(lines(r)).toContain('Dir. saved:     engine "gemini" / model "g-1" (not usable; resolved value above applies)');
  });

  // V5-05 #21 #52
  it('an empty saved model is shown as dropped to the host default, while a project without a Director key reports nothing saved', async () => {
    const p = project();
    writeCfg(p, { orchestration: { director: { engine: 'codex', model: '' } } });
    const r = await quiet(() => buildStatusReport(p));
    expect(r.directorTrace).toMatchObject({ persisted: { engine: 'codex', model: '' }, dropped: true });
    const q = project();
    writeCfg(q, { orchestration: {} });
    const r2 = await buildStatusReport(q);
    expect(r2.directorTrace).toMatchObject({ persisted: null, resolved: { engine: 'claude-code', model: null }, dropped: false });
    expect(lines(r2)).not.toContain('Dir. saved');
  });

  // V5-05 #54
  it('the trace is a pure function of the stored file, so another session reading the same file sees the same binding', () => {
    const raw = { orchestration: { director: { engine: 'codex', model: 'gpt-x' } } };
    const config = buildDefaultRuntimeConfig(raw);
    const a = buildDirectorTrace(raw, config);
    const b = buildDirectorTrace(JSON.parse(JSON.stringify(raw)), buildDefaultRuntimeConfig(JSON.parse(JSON.stringify(raw))));
    expect(a).toEqual(b);
    expect(a.resolved).toEqual({ engine: 'codex', model: 'gpt-x' });
  });

  // V5-05 #492
  it('each configured worker lane model maps back to its own lite, code or smart class', async () => {
    const p = project();
    writeCfg(p, {});
    const { workers } = (await buildStatusReport(p)).directorTrace;
    const config = buildDefaultRuntimeConfig();
    for (const t of ['lite', 'code', 'smart']) {
      for (const m of Object.values(workers[t])) expect(classifyModelTier(m, config)).toBe(t);
    }
  });
});

describe('worker effort resolution and justified escalation on the dispatch path', () => {
  // V5-05 #161 #169
  it('a repeated failure on the same target raises the next dispatch one tier with the failure count as the recorded reason', async () => {
    const c = await setup();
    await start(c, 'f1', FIX);
    const base = dispatchOf(c, 'f1').data;
    await finish(c, 'f1', FIX, { is_error: true, content: 'failed' });
    await start(c, 'f2', FIX);
    await finish(c, 'f2', FIX, { is_error: true, content: 'failed' });
    await start(c, 'f3', FIX);
    const esc = dispatchOf(c, 'f3').data;
    expect(base.escalatedFrom).toBeUndefined();
    expect(esc.escalatedFrom).toBe(base.tier);
    expect(['code', 'smart']).toContain(esc.tier);
    expect(esc.tier).not.toBe(base.tier);
    expect(esc.laneReason).toMatch(/^escalated: .*failed=2/);
    expect(esc.key).toBe(assignmentKey(FIX.prompt));
  });

  // V5-05 #175 #176
  it('the escalation evidence is read from the persisted goal status, so a fresh read sees the failed attempts that justify it', async () => {
    const c = await setup();
    await start(c, 'g1', FIX);
    await finish(c, 'g1', FIX, { is_error: true, content: 'failed' });
    const st = goalStatus(c.projectRoot, c.missionId, c.sessionKey);
    expect(st.dispatches.filter((d) => d.status === 'failed' && d.key === assignmentKey(FIX.prompt))).toHaveLength(1);
  });

  // V5-05 #178
  it('a failure on another target does not escalate an unrelated assignment', async () => {
    const c = await setup();
    const other = { description: 'other', prompt: 'Fix the crash in `renderRow` in src/view.js' };
    await start(c, 'o1', other);
    await finish(c, 'o1', other, { is_error: true, content: 'failed' });
    await start(c, 'o2', other);
    await finish(c, 'o2', other, { is_error: true, content: 'failed' });
    await start(c, 'n1', FIX);
    expect(dispatchOf(c, 'n1').data.escalatedFrom).toBeUndefined();
    expect(assignmentKey(other.prompt)).not.toBe(assignmentKey(FIX.prompt));
  });

  // V5-05 #141 #159
  it('per-assignment characterization: an ambiguous design question routes smart, a cross-module defect keeps its tier with depth reason', async () => {
    expect(assignmentDepthCues('Requirements are ambiguous; pick an architecture decision for the cache')).toEqual({ ambiguity: true, crossModule: false });
    expect(assignmentDepthCues('The defect spans two modules between the parser and render modules')).toEqual({ ambiguity: false, crossModule: true });
    const c = await setup();
    await start(c, 'amb', { description: 'design', prompt: 'Implement the cache in src/cache.js; requirements are ambiguous, several interpretations exist' });
    expect(dispatchOf(c, 'amb').data).toMatchObject({ tier: 'smart', effort: 'high', laneReason: expect.stringMatching(/depth: ambiguity/) });
  });

  // V5-05 #145
  it('the requested subagent model is classified by its configured value, not by its name, and a mismatch triggers the lane advisory', async () => {
    const c = await setup();
    const r = await start(c, 'm1', { description: 'design', prompt: 'Implement the cache in src/cache.js; requirements are ambiguous', model: 'my-cheap' }, cfg({ modelTiers: { ...TIERS, lite: { ...TIERS.lite, claudeModel: 'my-cheap' } } }));
    expect(dispatchOf(c, 'm1').data).toMatchObject({ tier: 'smart', requestedTier: 'lite' });
    expect(r.verdict.additionalContext).toMatch(/\[lane\] this assignment routes to .* \(smart tier, effort \w+\) but the subagent model is lite tier/);
  });
});
