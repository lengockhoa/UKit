// Installed/live observations for V5-05 invalid settings and V5-06 scoped guidance, each paired with the shipped code that produces them.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';
import { dispatchStep, workerGuidanceStep, WORKER_GUIDANCE_CAP } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const load = (n) => JSON.parse(fs.readFileSync(new URL(`../../../docs/release/evidence/v5-b48-l3-${n}.json`, import.meta.url), 'utf8'));
const inv = load('invalid-config');
const wg = load('worker-guidance');
const KEY = 'orchestration.modelTiers.code.claudeModel must be a non-empty string';
const steps = (label) => inv.steps.filter((s) => s.label === label);
const denied = (s) => /"permissionDecision":"deny"/.test(s.out) && s.out.includes(KEY);
const drive = async (config) => {
  const c = await setup();
  const f = path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(config));
  const r = await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'a1', session_id: c.sessionKey, tool_input: { subagent_type: 'bug-debugger', description: 'find cause', prompt: 'find why add() fails' } } });
  return { verdict: r.verdict, row: goalStatus(c.projectRoot, c.missionId, c.sessionKey)?.dispatches.find((d) => d.toolUseId === 'a1') };
};
const BAD = { orchestration: { modelTiers: { code: { claudeModel: '' } } } };

describe('V5-05 invalid settings on the installed candidate', () => {
  it('V5-05:321 the installed candidate diagnoses the invalid key and launches no subagent, live and in shipped code', async () => {
    expect(steps('doctor')[0]).toMatchObject({ exit: 1 });
    expect(steps('doctor')[0].out).toContain(KEY);
    expect(inv.live.filter((x) => x.tool === 'Agent')).toHaveLength(1);
    expect(inv.live.some((x) => x.by === 'subagent')).toBe(false);
    const d = await drive(BAD);
    expect(d.verdict.permissionDecisionReason).toContain(KEY);
    expect(d.row?.status).not.toBe('running');
  });
  it('V5-05:329 every persistence and dispatch step keeps its command, exit status and output, with one evidence owner', () => {
    expect(inv.evidenceOwner).toMatch(/implementer/);
    const got = inv.steps.map((s) => [s.label, s.command, s.exit]);
    expect(got).toContainEqual(['update to candidate with the invalid setting present', 'ukit install', 0]);
    expect(got).toContainEqual(['doctor', 'ukit doctor', 1]);
    expect(got).toContainEqual(['Codex CLI dispatch, invalid setting', 'ukit mission --session s1 dispatch start c1 find why add() fails', 1]);
    expect(steps('Claude hook dispatch, invalid setting').some(denied)).toBe(true);
    for (const s of inv.steps) expect(Number.isInteger(s.exit), s.label).toBe(true);
  });
  it('V5-05:331 the live host operation itself carries the refusal text and no worker activity follows it', () => {
    const i = inv.live.findIndex((x) => x.tool === 'Agent');
    expect(inv.live[i + 1]).toMatchObject({ by: 'main' });
    expect(inv.live[i + 1].result).toMatch(/PreToolUse:Agent hook error/);
    expect(inv.live[i + 1].result).toContain(KEY);
    expect(inv.live.slice(i + 1).filter((x) => x.by === 'subagent' || x.tool === 'Agent')).toEqual([]);
  });
  it('V5-05:339 the diagnostic names the file, key and remedy, reaches the final answer, and following it restores dispatch', async () => {
    expect(steps('Codex CLI dispatch, invalid setting')[0].out).toMatch(/\.ukit\/storage\/config\.json: .*claudeModel.*ukit doctor.*Do not spawn it/s);
    expect(inv.live.at(-1).final).toContain('orchestration.modelTiers.code.claudeModel');
    expect(steps('Codex CLI dispatch, corrected setting')[0]).toMatchObject({ exit: 0 });
    expect(steps('Claude hook dispatch, corrected setting').some(denied)).toBe(false);
    expect((await drive({ orchestration: { modelTiers: { code: { claudeModel: 'sonnet' } } } })).row.status).toBe('running');
  });
  it('V5-05:340 the same invalid fixture crosses config persistence, the installed Claude hook, the Codex CLI and a live host', () => {
    expect(inv.invalidSettingAfterUpdate).toBe('');
    expect(steps('Claude hook dispatch, invalid setting').some(denied)).toBe(true);
    expect(steps('Codex CLI dispatch, invalid setting')[0].out).toContain('REFUSED');
    expect(steps('live claude dispatch, invalid setting')[0].command).toMatch(/^claude -p /);
    expect(inv.hostVersion).toMatch(/Claude Code/);
  });
  it('V5-05:425 an invalid setting carried through a real version update is preserved, reported by the update and refused at dispatch', async () => {
    expect([inv.predecessorVersion, inv.installed]).toEqual(['ukit 5.2.83', 'ukit 5.2.84']);
    expect(inv.invalidSettingAfterUpdate).toBe('');
    expect(steps('update to candidate with the invalid setting present')[0].out).toContain(`Invalid UKit runtime config: ${KEY}`);
    expect(steps('Codex CLI dispatch, invalid setting')[0].exit).toBe(1);
    expect((await drive(BAD)).verdict.permissionDecision).toBe('deny');
  });
});

const guidanceOf = (a) => (a.subagentStart.map((s) => s.out || '').join('').match(/<ukit-worker-guidance>.*?<\/ukit-worker-guidance>/s) || [''])[0];
const arm = (n) => wg.arms.filter((a) => a.arm === n);
const briefOf = (a) => a.calls.find((c) => c.tool === 'Agent').input.prompt;
const workerEdit = (a) => a.calls.find((c) => c.by === 'subagent' && c.tool === 'Edit').input.new_string;
const shippedGuidance = async () => {
  const c = await setup();
  await feed(c, wg.arms[0].prompt);
  return workerGuidanceStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'SubagentStart', session_id: c.sessionKey, agent_type: 'feature-implementer' } });
};

describe('V5-06 scoped guidance on the installed candidate', () => {
  it('V5-06:301 with the same prompt and brief, workers follow the owner rule only when guidance is delivered, within the size cap', async () => {
    expect([arm('guided').length, arm('control').length]).toEqual([2, 2]);
    expect(new Set(wg.arms.map((a) => a.prompt)).size).toBe(1);
    for (const a of arm('guided')) {
      expect(workerEdit(a)).toContain('// ZETA-MARK');
      expect(guidanceOf(a).length).toBeGreaterThan(50);
      expect(guidanceOf(a).length).toBeLessThanOrEqual(WORKER_GUIDANCE_CAP);
    }
    for (const a of arm('control')) { expect(guidanceOf(a)).toBe(''); expect(workerEdit(a)).not.toContain('ZETA-MARK'); }
    expect(await shippedGuidance()).toContain('start with ZETA-MARK');
  });
  it('V5-06:302 a narrow worker whose brief omits the rule receives it at start and applies it in its own edit', async () => {
    for (const a of arm('guided')) {
      expect(briefOf(a)).not.toContain('ZETA-MARK');
      expect(guidanceOf(a)).toContain('Every new code comment must start with ZETA-MARK');
      expect(workerEdit(a)).toMatch(/^\/\/ ZETA-MARK/);
      expect(a.finalSource).toContain('ZETA-MARK');
      expect(a.finalSource).toContain('a + b');
    }
    expect(await shippedGuidance()).toContain('Every new code comment must start with ZETA-MARK');
  });
  it('V5-06:308 the capture references the hook output, worker edit and resulting file of each run by candidate', () => {
    for (const a of wg.arms) {
      expect(a.candidateCommit).toMatch(/^[0-9a-f]{40}$/);
      expect(a.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(a.exit).toBe(0);
      expect(a.finalSource).toContain(workerEdit(a).trim());
      expect(a.finalSource.includes('ZETA-MARK')).toBe(guidanceOf(a) !== '');
    }
  });
  it('V5-06:313 guidance is delivered by the hook of a packed, installed candidate on a real host', async () => {
    expect(wg.install).toMatch(/npm pack.*npm install.*ukit install/);
    for (const a of arm('guided')) {
      expect(a.hostVersion).toMatch(/Claude Code/);
      expect(a.subagentStart.some((s) => s.subtype === 'hook_response' && s.out.includes('SubagentStart'))).toBe(true);
      expect(guidanceOf(a)).not.toBe('');
    }
    const files = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')).files;
    expect(files.some((f) => f.startsWith('template_project'))).toBe(true);
    expect(await shippedGuidance()).toContain('<ukit-worker-guidance>');
  });
});
