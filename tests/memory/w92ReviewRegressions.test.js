// @test-size medium
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, expect, it } from 'vitest';
import { makeSandbox, HOOK } from './w92Harness.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { resolveProjectIdentityMirror } from '../../template_project/.claude/ukit/runtime/memory-policy.mjs';
let sb;
afterEach(() => { sb?.cleanup(); sb = null; });

// V5-17 #261
it('an unrelated same named project cannot inherit an absent root identity', async () => {
  sb = makeSandbox('w92-alias-');
  const original = sb.project('old');
  const identity = await resolveProjectIdentity(original, { homeDir: sb.home });
  fs.rmSync(original, { recursive: true });
  const unrelated = sb.project('other');
  const result = await resolveProjectIdentityMirror(unrelated, { homeDir: sb.home });
  expect(result.projectId).not.toBe(identity.projectId);
  expect(result.ambiguous).toBe(true);
});

// V5-17 #336
it('cached previous context cannot resurrect a forgotten record', async () => {
  sb = makeSandbox('w92-cache-');
  const root = sb.project('a');
  const record = await sb.add(root, 'walrus audit archive retains fourteen years');
  await sb.add(root, 'walrus audit archive uses monthly rotation');
  await sb.cli(root, ['forget', record.id]);
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify({ sessionId: 'cache', ts: Date.now(), routingContext: { promptText: 'walrus audit archive' }, previousContext: { line: '[project_rule] walrus audit archive retains fourteen years' } }));
  const r = spawnSync(process.execPath, [HOOK], { input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: 'cache' }), env: { ...process.env, HOME: sb.home, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8' });
  expect(r.status).toBe(0);
  expect(r.stdout).not.toContain('fourteen years');
  expect(r.stdout).toContain('monthly rotation');
});

// V5-17 #336
it.each(['off', 'shadow'])('forgotten migrated decision stays absent in compact context at %s stage', async (stage) => {
  sb = makeSandbox('w92-stage-');
  const root = sb.project('a');
  const dir = path.join(root, '.ukit/storage/memory/projects');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app.json'), JSON.stringify({ id: 'app', conventions: ['walrus export uses monthly batches'], decisions: [{ what: 'walrus export uses quokka queue', why: 'ordering' }] }));
  await resolveProjectIdentity(root, { homeDir: sb.home });
  const out = await sb.cli(root, ['search', 'walrus', 'quokka']);
  const id = out.match(/v1-[a-f0-9]+/)[0];
  await sb.cli(root, ['forget', id]);
  const cfgPath = path.join(root, '.ukit/storage/config.json');
  const config = JSON.parse(fs.readFileSync(cfgPath));
  config.memoryV2 = { eligibility: { stage } };
  fs.writeFileSync(cfgPath, JSON.stringify(config));
  const previous = sb.precompact(root, 'walrus export').previous;
  expect(previous).not.toContain('quokka queue');
  expect(previous).toContain('monthly batches');
});
