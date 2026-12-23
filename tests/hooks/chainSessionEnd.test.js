// @test-serial: it asserts a wall-clock limit of a few hundred ms
// TASK-002 — chain-sessionend-all residual: SessionEnd group is already a
// single hook-chain-runner call; these tests pin the contract (one runner,
// `session-episode.sh:8`, outer timeout >= 8, installed/template parity,
// fail-open on missing script) and measure the residual spawn cost.
import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { renderTemplateString } from '../../src/render/renderTemplate.js';
import { loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, '.claude/ukit/runtime/hook-chain-runner.mjs');
const SETTINGS = path.join(ROOT, 'template_project/.claude/settings.json');

const settings = JSON.parse(fs.readFileSync(SETTINGS, 'utf8'));
const sessionEnd = settings.hooks.SessionEnd;

function renderedHooks() {
  const rendered = JSON.parse(renderTemplateString(fs.readFileSync(SETTINGS, 'utf8'), {
    compact: { autoCompactWindow: String(loadShippedCompactBudget().autoCompactWindow) },
  }));
  return rendered.hooks;
}

describe('SessionEnd chain settings contract', () => {
  it('invokes hook-chain-runner.mjs exactly once with session-episode.sh:8 and timeout >= 8', () => {
    expect(sessionEnd).toHaveLength(1);
    const cmds = sessionEnd[0].hooks.map((h) => h.command || '');
    const runnerCmds = cmds.filter((c) => c.includes('hook-chain-runner.mjs'));
    expect(runnerCmds).toHaveLength(1);
    expect(runnerCmds[0]).toContain('session-episode.sh":8');
    // No bare .sh spawns left in the group.
    expect(cmds.filter((c) => !c.includes('hook-chain-runner'))).toEqual([]);
    for (const h of sessionEnd[0].hooks) {
      expect(h.timeout).toBeGreaterThanOrEqual(8);
    }
  });

  it('installed .claude/settings.json SessionEnd deep-equals the rendered template group', () => {
    const installed = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
    expect(installed.hooks.SessionEnd).toEqual(renderedHooks().SessionEnd);
  });

  it('runner exits 0 fail-open when session-episode.sh is absent', () => {
    const res = spawnSync('node', [
      RUNNER, '--emit-verdict', '-', '/nonexistent/session-episode.sh:8',
    ], {
      input: JSON.stringify({ session_id: 't', hook_event_name: 'SessionEnd', cwd: ROOT }),
      encoding: 'utf8',
      timeout: 60000,
    });
    expect(res.status).toBe(0);
  });
});

describe('SessionEnd chain residual cost', () => {
  it('median wall-time over >=10 iterations is <= 300ms', () => {
    const payload = JSON.stringify({ session_id: 'bench', hook_event_name: 'SessionEnd', cwd: ROOT });
    const missing = '/nonexistent/session-episode.sh:8';
    const times = [];
    for (let i = 0; i < 10; i++) {
      const start = performance.now();
      const res = spawnSync('node', [RUNNER, '--emit-verdict', '-', missing], {
        input: payload,
        encoding: 'utf8',
        timeout: 30000,
      });
      times.push(performance.now() - start);
      expect(res.status).toBe(0);
    }
    times.sort((a, b) => a - b);
    const median = times[Math.floor(times.length / 2)];
    console.log(`SessionEnd residual median: ${median.toFixed(1)}ms (n=${times.length}, min=${times[0].toFixed(1)}, max=${times[times.length - 1].toFixed(1)})`);
    expect(median).toBeLessThanOrEqual(300);
  });
});
