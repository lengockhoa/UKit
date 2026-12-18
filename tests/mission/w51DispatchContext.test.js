// V5-01 wave-5: dispatch context. A worker bound to a task receives the exact applicable requirement excerpts (never the
// whole master) plus a supported resolver; the full original stays reachable from the journal, including an appendix past
// the inline cap; replays never duplicate the first dispatch; a blocked dependency never invalidates independent dispatch;
// a host Goal field gets a compact pointer while the journal keeps the full master.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from './_wp3-helpers.js';
import { seedGitRepo } from '../helpers/gitSeed.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { mutateGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { getPrompt, listPrompts, readPromptText, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { detail, raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const APPENDIX = 'The release gate must set maxConcurrentSubagents=8 and write the notes to docs/release/x.md.';
const filler = Array.from({ length: 300 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer, its history and the surrounding systems only.`).join(' ');
const LONG = [MASTER, filler, 'Appendix', APPENDIX].join('\n');
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const dispatch = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: `worker ${id}`, prompt: `work ${id}`, run_in_background: true, ...extra } } });
const gs = (c) => goalStatus(c.projectRoot, c.missionId, c.sessionKey);
const src = (c, pid) => readPromptText(c.projectRoot, c.missionId, getPrompt(c.projectRoot, c.missionId, pid));
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };

describe('worker excerpts and resolver', () => {
  // V5-01 #145
  it('a worker bound to a task receives the exact source text of its requirement with its span and the detail resolver', async () => {
    const c = await setup();
    await send(c, MASTER);
    const r = await dispatch(c, 'w1', { task_id: 'T-2' });
    const ctx = r.verdict.additionalContext;
    const g = await loadGraph(c);
    const r2 = g.state.reqs['R-2'];
    const text = src(c, 'P-1').text;
    expect(ctx).toContain(`- R-2 (P-1 ${r2.span.start}-${r2.span.end}): ${text.slice(r2.span.start, r2.span.end)}`);
    expect(ctx).toContain('`ukit mission detail <R-n|P-n>`');
    expect(gs(c).dispatches[0]).toMatchObject({ toolUseId: 'w1', taskId: 'T-2', taskRevision: 1 });
  });

  // V5-01 #146
  it('the excerpt is bounded to the bound task: other requirements and the whole master never appear', async () => {
    const c = await setup();
    await send(c, LONG);
    const ctx = (await dispatch(c, 'w1', { task_id: 'T-1' })).verdict.additionalContext;
    expect(ctx).toContain('Add a CSV export to the reports page');
    expect(ctx).not.toContain('audit log viewer');
    expect(ctx).not.toContain('Context sentence number');
    expect(ctx).not.toContain('maxConcurrentSubagents');
    expect(ctx.length).toBeLessThan(600);
    const c2 = await setup();
    await send(c2, MASTER);
    expect((await dispatch(c2, 'w0')).verdict?.additionalContext || '').not.toContain('applicable requirement excerpts'); // unbound: no guessed excerpt
  });

  // V5-01 #344
  it('a second original excerpt is retrieved by its requirement reference through detail and the CLI', async () => {
    const c = await setup();
    await send(c, MASTER);
    const text = src(c, 'P-1').text;
    const d = await detail('R-2', { projectRoot: c.projectRoot, missionId: c.missionId });
    expect(d).toMatchObject({ id: 'R-2', kind: 'requirement', promptId: 'P-1' });
    expect(d.text).toBe(text.slice(d.span.start, d.span.end));
    expect(d.text).toBe('Add an audit log viewer to the admin page');
    expect(d.tasks.map((t) => t.id)).toEqual(['T-2']);
    const out = JSON.parse(await cli(c, 'detail', 'R-2'));
    expect(out.text).toBe(d.text);
    expect(await detail('R-99', { projectRoot: c.projectRoot, missionId: c.missionId })).toBeNull();
  });
});

describe('full original past the inline cap', () => {
  // V5-01 #153
  it('a scoped dispatch reaches the full original source: the inline record is capped, the journal side file is complete', async () => {
    const c = await setup();
    await send(c, LONG);
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(rec.truncated).toBe(true);
    expect(Buffer.byteLength(rec.text)).toBeLessThanOrEqual(PROMPT_TEXT_CAP);
    expect(rec.text).not.toContain('maxConcurrentSubagents'); // the appendix is not in the capped inline copy
    expect(src(c, 'P-1')).toEqual({ text: LONG, complete: true });
    expect(raw('P-1', { projectRoot: c.projectRoot, missionId: c.missionId })).toBe(LONG);
    const ctx = (await dispatch(c, 'w1', { task_id: 'T-1' })).verdict.additionalContext;
    expect(ctx).toMatch(/full original stays in the mission journal/);
  });

  // V5-01 #341
  it('the claimed support level holds end to end: the CLI dispatch prints the excerpt and the resolver returns the exact appendix text', async () => {
    const c = await setup();
    await send(c, LONG);
    const g = await loadGraph(c);
    const app = Object.values(g.state.reqs).find((r) => r.text.includes('maxConcurrentSubagents'));
    const tid = g.tasksForReq(app.id)[0].id;
    const out = await cli(c, 'dispatch', 'start', 'cw1', '--task', tid, 'implement', 'the', 'release', 'gate');
    expect(out).toContain(`dispatch cw1 on goal`);
    expect(out).toContain(`${app.id} (P-1 ${app.span.start}-${app.span.end}): ${APPENDIX.replace(/\.$/, '')}`);
    const d = JSON.parse(await cli(c, 'detail', app.id));
    expect(d.text).toBe(LONG.slice(app.span.start, app.span.end));
    expect(app.span.start).toBeGreaterThan(PROMPT_TEXT_CAP);
  });

  // V5-01 #343
  it('a branch dispatched for the binding appendix requirement receives it although it lies beyond the compact inline copy', async () => {
    const c = await setup();
    await send(c, LONG);
    const g = await loadGraph(c);
    const app = Object.values(g.state.reqs).find((r) => r.text.includes('maxConcurrentSubagents'));
    expect(app.span.start).toBeGreaterThan(PROMPT_TEXT_CAP);
    const tid = g.tasksForReq(app.id)[0].id;
    const r = await dispatch(c, 'branch-app', { task_id: tid });
    expect(r.verdict.additionalContext).toContain(APPENDIX.replace(/\.$/, ''));
    expect(gs(c).dispatches.find((d) => d.toolUseId === 'branch-app')).toMatchObject({ taskId: tid });
  });
});

describe('replay, dependency and cause', () => {
  // V5-01 #346
  it('replaying the same admission keeps one logical first dispatch, one activation and one dispatch event', async () => {
    const c = await setup();
    await send(c, MASTER);
    const a = await dispatch(c, 'first', { task_id: 'T-1' });
    expect(a.activated).toBe(true);
    const b = await dispatch(c, 'first', { task_id: 'T-1' });
    expect(b.activated).toBe(false);
    expect(b.goalId).toBe(a.goalId);
    expect(gs(c).dispatches.map((d) => d.toolUseId)).toEqual(['first']);
    expect(gs(c).openJobs).toHaveLength(1);
    const evs = readEvents(c.projectRoot, c.missionId);
    const count = (k) => evs.filter((e) => e.kind === k).length;
    expect([count('goal.activate'), count('dispatch'), count('job.start')]).toEqual([1, 1, 1]); // no second job for the replay
  });

  // V5-01 #147
  it('a blocked dependency on one task leaves dispatch to an independent task admitted, bound and ready', async () => {
    const c = await setup();
    await send(c, MASTER);
    await mutateGraph(c, (g) => g.setBlocker('T-1', { code: 'dep-unavailable', reason: 'payments sandbox is down' }));
    const g = await loadGraph(c);
    expect(g.readySet().map((t) => t.id)).toEqual(['T-2']);
    const r = await dispatch(c, 'indep', { task_id: 'T-2' });
    expect(r.verdict?.permissionDecision).not.toBe('deny');
    expect(gs(c).dispatches[0]).toMatchObject({ toolUseId: 'indep', taskId: 'T-2' });
    expect((await loadGraph(c)).state.blockers['T-1']).toMatchObject({ reason: 'payments sandbox is down' });
  });

  // V5-01 #347
  it('the first useful action is traceable to the mandatory requirement that caused it', async () => {
    const c = await setup();
    await send(c, MASTER);
    await dispatch(c, 'first', { task_id: 'T-2' });
    const d0 = gs(c).dispatches[0];
    const g = await loadGraph(c);
    const causes = g.state.tasks[d0.taskId].reqIds.map((id) => g.state.reqs[id]);
    expect(causes.map((r) => [r.id, r.promptId, r.text])).toEqual([['R-2', 'P-1', 'Add an audit log viewer to the admin page']]);
    expect(listPrompts(c.projectRoot, c.missionId).map((p) => p.promptId)).toEqual(['P-1']);
  });
});

describe('host Goal field gets a compact reference', () => {
  // V5-01 #144
  it('a sol-review master file sets a short pointer as the Goal while the journal holds the full master', async () => {
    const ROOT = path.resolve('.');
    const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
    const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);
    const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w51-')));
    const saved = { ...process.env };
    try {
      const fake = [
        '#!/usr/bin/env node',
        'const fs = require("fs"); const a = process.argv.slice(2);',
        'const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };',
        'if (a[0] === "--version") { console.log("codex 9.9"); process.exit(0); }',
        'if (a[0] === "exec" && a.includes("--help")) { console.log("--output-schema --sandbox"); process.exit(0); }',
        'if (a[0] === "login") { console.log("Logged in"); process.exit(0); }',
        'if (a[0] === "exec") { const o = val("-o"); if (!val("--output-schema")) { console.log("OK"); process.exit(0); } fs.writeFileSync(o, JSON.stringify({ verdict: "ĐỒNG Ý", grounds: ["g"], findings: [] })); process.exit(0); }',
        'process.exit(1);',
      ].join('\n');
      fs.mkdirSync(path.join(tmp, 'bin'));
      fs.writeFileSync(path.join(tmp, 'bin/codex'), fake, { mode: 0o755 });
      fs.mkdirSync(path.join(tmp, 'docs'));
      fs.writeFileSync(path.join(tmp, 'docs/m.md'), LONG);
      seedGitRepo(tmp);
      fs.mkdirSync(path.join(tmp, 'codexhome'));
      fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
      process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
      process.env.CODEX_HOME = path.join(tmp, 'codexhome');
      delete process.env.UKIT_HARNESS;
      const tp = path.join(tmp, 't.jsonl');
      fs.writeFileSync(tp, `${JSON.stringify({ type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5-20260101' } })}\n`);
      const r = await gate.runHook({
        projectRoot: tmp, env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1' },
        payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: '--master docs/m.md', session_id: 'sess-M', transcript_path: tp },
      });
      expect(r.code, r.stderr).toBe(0);
      const goal = sol.readSolState(tmp, 'sess-M').tasks.pending.goal;
      expect(goal).toBe('Complete the master file docs/m.md (captured in full in the mission journal).');
      expect(goal.length).toBeLessThan(120);
      const { readActive } = await import('../../template_project/.claude/ukit/runtime/mission/store.mjs');
      const act = readActive(tmp);
      const mid = act.sessions['sess-M']?.missionId || act.activeMissionId;
      expect(readPromptText(tmp, mid, listPrompts(tmp, mid)[0])).toEqual({ text: LONG, complete: true });
    } finally {
      process.env = saved;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});
