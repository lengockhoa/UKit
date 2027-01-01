// @test-size medium
// V5-05 wave 16 (N=3): installed-artifact proof. A consumer produced by the real install pipeline (not a copy of
// template_project) is driven through the installed hook; edited source and installed managed artifacts are byte-equal.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { installConsumer, hookRunner, dispatches, REPO } from './w163InstalledHarness.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
let c; let hook;
const prior = { orchestration: { director: { engine: 'omp', model: 'prior-model' }, routeFallback: { unavailable: { code: 'quota' }, substitute: { code: 'smart' } } } };
const cfgFile = () => path.join(c.tmp, '.ukit/storage/config.json');

beforeAll(async () => {
  c = await installConsumer();
  hook = hookRunner(c.tmp);
}, 60000);
afterAll(async () => { await c.rm(); });

describe('V5-05 installed routing artifacts', () => {
  // V5-05 #445
  it('edited template source and installed managed runtime files are byte-identical for the routing modules', async () => {
    for (const rel of ['runtime/mission/route-fallback.mjs', 'runtime/mission/roleflow.mjs', 'runtime/mission/hooks.mjs']) {
      const src = await fs.readFile(path.join(REPO, 'template_project/.claude/ukit', rel));
      const inst = await fs.readFile(path.join(c.tmp, '.claude/ukit', rel));
      expect(sha(inst), rel).toBe(sha(src));
    }
  });

  // V5-05 #445
  it('the installed settings.json reaches the installed mission hook that owns dispatch routing', async () => {
    const settings = await fs.readFile(path.join(c.tmp, '.claude/settings.json'), 'utf8');
    expect(settings).toContain('mission-capture');
    await expect(fs.access(path.join(c.tmp, '.claude/hooks/mission-capture.mjs'))).resolves.toBeUndefined();
  });

  // V5-05 #444
  it('valid prior state survives a repeat install and the installed hook then applies it to a real dispatch', async () => {
    await fs.mkdir(path.dirname(cfgFile()), { recursive: true });
    await fs.writeFile(cfgFile(), JSON.stringify({ version: '1.0.0', agent: 'claude-code', ...prior }, null, 2));
    await c.install();
    const after = JSON.parse(await fs.readFile(cfgFile(), 'utf8'));
    expect(after.orchestration.director).toEqual(prior.orchestration.director);
    expect(after.orchestration.routeFallback).toEqual(prior.orchestration.routeFallback);
    hook({ hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to src/report.js.' });
    const r = hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'i1', tool_input: { description: 'x', prompt: 'Add a CSV export to src/a.js' } });
    expect(r.code).toBe(0);
    expect(r.verdict).toBeNull();
    const [d] = await dispatches(c.tmp);
    expect(d.data).toMatchObject({ toolUseId: 'i1', tier: 'smart', routeFallback: { from: 'code', to: 'smart', reason: 'quota' } });
  });

  // V5-05 #455
  it('the omp and Codex stamps reach the same installed fallback and are recorded as distinct engines', async () => {
    hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'i2', ukit_harness: 'codex', tool_input: { description: 'x', prompt: 'Add a CSV export to docs/a.md' } });
    hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'i3', ukit_harness: 'omp', tool_input: { description: 'x', prompt: 'Add a CSV export to docs/b.md' } });
    const ds = await dispatches(c.tmp);
    expect(ds.map((d) => [d.data.toolUseId, d.engine])).toEqual([['i1', 'claude'], ['i2', 'codex'], ['i3', 'omp']]);
    expect(ds.every((d) => d.data.routeFallback?.to === 'smart')).toBe(true);
  });

  // V5-05 #222
  it('routing is bound to the installed entry point: editing config.json after install changes the next real dispatch', async () => {
    await fs.writeFile(cfgFile(), JSON.stringify({ version: '1.0.0', agent: 'claude-code', orchestration: { routeFallback: { unavailable: { code: 'quota' }, prohibited: ['smart', 'lite'] } } }, null, 2));
    const r = hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'i4', tool_input: { description: 'x', prompt: 'Add a CSV export to docs/c.md' } });
    expect(r.verdict.permissionDecision).toBe('deny');
    expect(r.verdict.permissionDecisionReason).toContain('No eligible worker route: code tier is quota');
    expect((await dispatches(c.tmp)).find((d) => d.data.toolUseId === 'i4')?.data.routeBlocked).toMatchObject({ preferred: 'code', reason: 'quota' });
  });
});
