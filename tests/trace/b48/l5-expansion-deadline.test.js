// b48 lane 5: the router of a prompt or a command expansion gets the time its chain grants (a live run on a busy machine lost the first route after 3 s and
// left /ukit:sol-review unbound), and a review asked before the binding says what to do next. Packed package, isolated prefix and HOME.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { resolveChainChildBudgetMs } from '../../../template_project/.claude/ukit/runtime/hook-chain-budget.mjs';
import { host, task } from './l5-admission.js';
import { mkBase, packPrefix } from './l5-installed.js';

it('the router keeps its 3 s limit for a tool call, gets 8 s for a prompt and 12 s for a command expansion, and an explicit limit wins; an unbound review names the next step', () => {
  const base = mkBase('exp-dl'); const p = packPrefix(base); const root = task(base, 'proj', p);
  const { UKIT_HOOK_DEADLINE_MS: _drop, ...env } = { ...p.env, CLAUDE_PROJECT_DIR: root };
  const core = path.join(root, '.claude/ukit/runtime/skill-router-core.mjs'); const real = fs.readFileSync(core, 'utf8');
  expect(real).toContain("process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000"); // what the router does with the value printed below
  fs.writeFileSync(core, "process.stdout.write('limit=' + (process.env.UKIT_HOOK_DEADLINE_MS || 'default'));\n");
  const limit = (event, more = {}) => spawnSync('bash', [path.join(root, '.claude/hooks/skill-router.sh')], { cwd: root, env: { ...env, ...more }, input: JSON.stringify({ session_id: 's', hook_event_name: event, prompt: 'Add tests', command_name: 'ukit:sol-review', command_args: 'Add tests' }), encoding: 'utf8' }).stdout.match(/limit=\w+/)?.[0];
  expect(limit('PreToolUse')).toBe('limit=default'); expect(limit('UserPromptSubmit')).toBe('limit=8000'); expect(limit('UserPromptExpansion')).toBe('limit=12000'); expect(limit('UserPromptExpansion', { UKIT_HOOK_DEADLINE_MS: '2500' })).toBe('limit=2500');
  fs.writeFileSync(core, real);
  const chains = JSON.parse(fs.readFileSync(path.join(root, '.claude/settings.json'), 'utf8')).hooks; const routed = [...chains.UserPromptExpansion, ...chains.UserPromptSubmit].flatMap((e) => e.hooks.map((h) => h.command)).filter((c) => c.includes('skill-router.sh'));
  expect(routed).toHaveLength(3); for (const c of routed) expect(Number(c.match(/skill-router\.sh":(\d+)/)[1])).toBeGreaterThan(12); // the chain budget stays above the router's own limit
  expect(8000 + 2000).toBeLessThan(resolveChainChildBudgetMs({})); // omp declares no budget: its default also covers the 2 s input stage

  // the activation exists, the route does not: refused as before, now with the next step
  fs.mkdirSync(path.join(root, '.ukit/storage/sol-review'), { recursive: true });
  const at = new Date().toISOString(); fs.writeFileSync(path.join(root, '.ukit/storage/sol-review/early.json'), JSON.stringify({ schema: 'ukit-sol-review/1', sessionId: 'early', tasks: { pending: { goal: 'Add tests', goals: [{ text: 'Add tests', source: 'sol-review' }], activatedAt: at, preflight: { details: {} }, plan: null, final: null, jobs: [], cancelled: false } }, activeTaskId: 'pending' }));
  const r = host(p, root, 'early').sol('final');
  expect(r).toMatchObject({ exit: 3, status: 'failed', reason: 'not-bound' }); expect(r.nextAction).toContain('run this command again after the next edit or prompt');
}, 300_000);
