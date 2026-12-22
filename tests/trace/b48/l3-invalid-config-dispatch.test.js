// V5-05 validation: route settings UKit cannot honour refuse the dispatch and name the key, on the hook path (Claude Code, omp) and the CLI path (Codex).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { dispatchConfigProblems } from '../../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { validateRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { runMission } from '../../../src/cli/commands/mission.js';

afterEach(cleanRoots);
const INVALID = {
  'empty model': { modelTiers: { code: { claudeModel: '' } } },
  'tier not an object': { modelTiers: { lite: 'haiku' } },
  'unknown prohibited route': { routeFallback: { prohibited: ['nonexistent'] } },
  'unknown unavailable reason': { routeFallback: { unavailable: { code: 'tired' } } },
  'substitute maps to itself': { routeFallback: { substitute: { code: 'code' } } },
  'routeFallback not an object': { routeFallback: 'none' },
};
const cfgFile = (c) => path.join(c.projectRoot, '.ukit', 'storage', 'config.json');
const write = (c, body) => { fs.mkdirSync(path.dirname(cfgFile(c)), { recursive: true }); fs.writeFileSync(cfgFile(c), typeof body === 'string' ? body : JSON.stringify(body)); };
const call = (c, id, extra = {}) => dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, session_id: c.sessionKey, tool_input: { subagent_type: 'bug-debugger', description: 'find cause', prompt: 'find why add() fails' }, ...extra } });
const row = (c, id) => goalStatus(c.projectRoot, c.missionId, c.sessionKey)?.dispatches.find((d) => d.toolUseId === id);

describe('invalid route settings', () => {
  for (const [name, orchestration] of Object.entries(INVALID)) {
    it(`V5-05 ${name}: the dispatch is refused with the exact key, and the CLI validator rejects the same settings`, async () => {
      const c = await setup();
      write(c, { orchestration });
      const v = (await call(c, 'a1')).verdict;
      const key = dispatchConfigProblems({ orchestration })[0].split(' ')[0];
      expect(v.permissionDecision).toBe('deny');
      expect(v.permissionDecisionReason).toContain(key);
      expect(row(c, 'a1')?.status).not.toBe('running');
      expect(validateRuntimeConfig({ orchestration }).errors.join('\n')).toContain(key);
    });
  }
  it('V5-05 an unparseable config.json refuses the dispatch, and correcting it admits the next one', async () => {
    const c = await setup();
    write(c, '{"orchestration": ');
    expect((await call(c, 'a1')).verdict.permissionDecisionReason).toContain('not valid JSON');
    write(c, {});
    expect((await call(c, 'a2')).verdict?.permissionDecision).not.toBe('deny');
    expect(row(c, 'a2').status).toBe('running');
  });
  it('V5-05 valid, default and absent settings dispatch as before', async () => {
    const c = await setup();
    for (const [i, orch] of [undefined, {}, { modelTiers: { code: { claudeModel: 'sonnet' } }, routeFallback: { prohibited: ['smart'], unavailable: { lite: 'quota' }, substitute: { lite: 'code' } } }].entries()) {
      write(c, orch === undefined ? {} : { orchestration: orch });
      expect((await call(c, `ok${i}`)).verdict?.permissionDecision, JSON.stringify(orch)).not.toBe('deny');
    }
    fs.unlinkSync(cfgFile(c));
    expect((await call(c, 'none')).verdict?.permissionDecision).not.toBe('deny');
  });
  it('V5-05 the Codex CLI path refuses the same settings with exit 1 and a usable diagnostic', async () => {
    const c = await setup();
    write(c, { orchestration: INVALID['empty model'] });
    const out = []; process.exitCode = 0;
    await runMission({ projectRoot: c.projectRoot, argv: ['--session', c.sessionKey, 'dispatch', 'start', 'c1', 'find why add() fails'], log: (m) => out.push(m) });
    const code = process.exitCode; process.exitCode = 0;
    expect(code).toBe(1);
    expect(out.join('\n')).toMatch(/dispatch c1 REFUSED.*orchestration\.modelTiers\.code\.claudeModel.*Do not spawn it/s);
  });
});
