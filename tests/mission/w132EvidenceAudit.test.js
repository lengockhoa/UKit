// @test-size medium
// V5-01 w13 lane 2: what a verification record captures (candidate, environment, inputs, terminal result) and how the
// closure audit and the production command boundary (capture hook + CLI) expose original-source identity.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { candidateOf, envOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { getPrompt, readPromptText, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const git = (c, ...a) => execFileSync('git', a, { cwd: c.projectRoot, encoding: 'utf8' }).trim();
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const cli = async (c, sessionKey, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey }); return lines.join('\n'); };
async function repo() {
  const c = await setup();
  git(c, 'init', '-q'); git(c, 'config', 'user.email', 'w132@example.invalid'); git(c, 'config', 'user.name', 'w132');
  fs.writeFileSync(path.join(c.projectRoot, '.gitignore'), '.ukit\n');
  fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), 'export const a = 1;\n');
  git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
  return c;
}
const firstAc = async (c) => Object.values((await loadGraph(c)).state.acs)[0];
const verify = async (c, ac, ref, extra = { files: ['src/a.js'] }) => {
  const g = await loadGraph(c);
  expect(g.recordEvidence(ac.id, { kind: 'test', ref, ...extra })).toBe(true);
  await persistGraph(g, c);
};

describe('a verification record captures candidate, environment, inputs and terminal result', () => {
  // V5-01 #428
  it('the record stores the current git candidate, platform and arch, the bound input files with hashes, and the result reference', async () => {
    const c = await repo();
    await feed(c, 'Add pagination to the audit table.');
    const ac = await firstAc(c);
    await verify(c, ac, 'vitest pagination 2 passed');
    const ev = (await firstAc(c)).evidence[0];
    expect(ev.candidate).toEqual(candidateOf(c.projectRoot));
    expect(ev.candidate.head).toBe(git(c, 'rev-parse', 'HEAD'));
    expect(ev.env).toEqual({ platform: process.platform, arch: process.arch });
    expect(ev.files).toEqual(['src/a.js']);
    expect(ev.hashes['src/a.js']).toBe(crypto.createHash('sha1').update('export const a = 1;\n').digest('hex'));
    expect(ev.ref).toBe('vitest pagination 2 passed');
    expect((await firstAc(c)).status).toBe('verified');
  });
  // V5-01 #428
  it('an explicitly supplied runner environment and candidate are kept instead of the recording process values', async () => {
    const c = await repo();
    await feed(c, 'Add pagination to the audit table.');
    const ac = await firstAc(c);
    const cand = { head: 'deadbeef', dirtySha: null };
    await verify(c, ac, 'runner build 7 passed', { files: ['src/a.js'], env: { platform: 'plan9', arch: 'mips', node: '99' }, candidate: cand });
    const ev = (await firstAc(c)).evidence[0];
    expect(ev.env).toEqual({ platform: 'plan9', arch: 'mips', node: '99' });
    expect(ev.candidate).toEqual(cand);
  });
  // V5-01 #446
  it('the record carries invocation (kind and ref), environment, the expected result (AC text) and the terminal status verified', async () => {
    const c = await repo();
    await feed(c, 'Add pagination to the audit table.');
    const g0 = await loadGraph(c);
    const ac0 = Object.values(g0.state.acs)[0];
    expect(ac0.status).not.toBe('verified');
    const expected = g0.acText(ac0);
    expect(expected).toMatch(/pagination/i);
    await verify(c, ac0, 'yarn vitest run pagination -> 2 passed');
    const g = await loadGraph(c);
    const ac = g.state.acs[ac0.id];
    expect(g.acText(ac)).toBe(expected);
    expect(ac.status).toBe('verified');
    expect(ac.evidence[0]).toMatchObject({ kind: 'test', ref: 'yarn vitest run pagination -> 2 passed', env: envOf() });
    expect(ac.evidence[0].taskId).toBe(ac.taskId);
  });
  // V5-01 #446
  it('an unknown or unavailable observed result is not a terminal status: the AC stays unverified and the rejection is explicit', async () => {
    const c = await repo();
    await feed(c, 'Add pagination to the audit table.');
    const ac = await firstAc(c);
    const g = await loadGraph(c);
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'UNKNOWN', files: ['src/a.js'] })).toBe(false);
    expect(g.lastRejection).toBe('unavailable-evidence');
    expect(g.state.acs[ac.id].status).not.toBe('verified');
  });
});

describe('closure audit gives concise current evidence per requirement', () => {
  // V5-01 #487
  it('the audit names each requirement with its source prompt and clips every result ref to 120 characters', async () => {
    const c = await repo();
    await feed(c, 'Add pagination to the audit table.');
    await verify(c, await firstAc(c), `vitest ${'x'.repeat(400)} passed`);
    const r = await check(c);
    expect(r.verdict).toBe('closable');
    expect(r.audit).toHaveLength(1);
    expect(r.audit[0]).toMatchObject({ id: 'R-1', promptId: 'P-1', outcome: 'satisfied' });
    expect(r.audit[0].results).toHaveLength(1);
    expect(r.audit[0].results[0].ref.length).toBe(120);
    expect(r.audit[0].results[0].kind).toBe('test');
  });
  // V5-01 #487
  it('the stored original at the capture hook boundary has the sha256 of the exact prompt the user sent', async () => {
    const c = await repo();
    const prompt = 'Add pagination to the audit table.\nAlso add a CSV export button.';
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(rec.textSha256).toBe(sha(prompt));
    expect(readPromptText(c.projectRoot, c.missionId, rec)).toMatchObject({ text: prompt, complete: true });
  });
  // V5-01 #488
  it('a fresh session retrieves the original of a long master through the CLI and its sha256 matches the journaled identity', async () => {
    const c = await repo();
    const filler = Array.from({ length: 700 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer, its history and the surrounding systems only.`).join(' ');
    const prompt = `Add a CSV export to the reports page.\n${filler}\nAppendix\nAdd an audit log viewer to the admin page.`;
    expect(prompt.length).toBeGreaterThan(PROMPT_TEXT_CAP);
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    expect(rec.textSha256).toBe(sha(prompt));
    const out = await cli(c, 'a-brand-new-session', 'raw', 'P-1');
    expect(sha(out)).toBe(rec.textSha256);
  });
  // V5-01 #489
  it('every requirement span maps back to its sentence in the stored original, including the final appendix requirement', async () => {
    const c = await repo();
    const prompt = 'Add a CSV export to the reports page.\nBackground text that is not a requirement at all.\nAppendix\nAdd an audit log viewer to the admin page.';
    await feed(c, prompt);
    const g = await loadGraph(c);
    const stored = readPromptText(c.projectRoot, c.missionId, getPrompt(c.projectRoot, c.missionId, 'P-1')).text;
    const reqs = Object.values(g.state.reqs);
    expect(reqs.length).toBeGreaterThanOrEqual(2);
    for (const r of reqs) expect(stored.slice(r.span.start, r.span.end)).toBe(r.text);
    const last = reqs[reqs.length - 1];
    expect(last.text).toContain('audit log viewer');
    expect(last.span.start).toBeGreaterThan(stored.indexOf('Appendix'));
    expect((await check(c)).audit.map((a) => a.id)).toEqual(reqs.map((r) => r.id));
  });
  // V5-01 #490
  it('a lost side file is reported as refused (incomplete source) and restoring it recovers closure under the same mission and requirement', async () => {
    const c = await repo();
    const filler = 'lorem ipsum dolor sit amet '.repeat(1400);
    await feed(c, `Add pagination to the audit table.\n${filler}`);
    const g = await loadGraph(c);
    for (const a of Object.values(g.state.acs)) expect(g.recordEvidence(a.id, { kind: 'test', ref: 'vitest all 1 passed', files: ['src/a.js'] })).toBe(true);
    await persistGraph(g, c);
    expect((await check(c)).verdict).toBe('closable');
    const rec = getPrompt(c.projectRoot, c.missionId, 'P-1');
    const side = path.join(c.projectRoot, '.ukit', 'storage', 'mission', c.missionId, rec.fullRef);
    const saved = fs.existsSync(side) ? fs.readFileSync(side) : null;
    expect(saved).not.toBeNull();
    fs.unlinkSync(side);
    const broken = await check(c);
    expect(broken.status).toBe('refused');
    expect(broken.refused).toHaveLength(Object.keys(g.state.reqs).length);
    expect(broken.refused[0]).toEqual({ id: 'R-1', promptId: 'P-1', reason: 'source-prompt-incomplete' });
    expect(broken.audit[0]).toMatchObject({ id: 'R-1', outcome: 'refused', results: [] });
    fs.writeFileSync(side, saved);
    const healed = await check(c);
    expect(healed).toMatchObject({ verdict: 'closable', missionId: c.missionId });
    expect(healed.audit[0]).toMatchObject({ id: 'R-1', outcome: 'satisfied' });
  });
  // V5-01 #492
  it('one scoped dispatch carries a resolver and the full original stays reachable through it', async () => {
    const c = await repo();
    const filler = Array.from({ length: 300 }, (_, i) => `Context sentence number ${i} describes the legacy background of the importer, its history and the surrounding systems only.`).join(' ');
    const prompt = `Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.\n${filler}\nAppendix\nThe release gate must write the notes to docs/release/x.md.`;
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
    const r = await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: 'worker w1', prompt: 'work w1', run_in_background: true, task_id: 'T-1' } } });
    const ctx = r.verdict.additionalContext;
    expect(ctx).toContain('Add a CSV export to the reports page');
    expect(ctx).not.toContain('audit log viewer');
    expect(ctx).toMatch(/ukit mission (raw|detail)/);
    const full = await cli(c, c.sessionKey, 'raw', 'P-1');
    expect(full).toContain('docs/release/x.md');
    expect(sha(full)).toBe(getPrompt(c.projectRoot, c.missionId, 'P-1').textSha256);
  });
});
