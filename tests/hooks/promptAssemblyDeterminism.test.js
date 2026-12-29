import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';

// TASK-027 — CTX-01 (same logical input/config -> same segment bytes) and CTX-04
// (no clock/random values in static injected content) locks for the UKit hook surfaces
// that inject into model context.
//
// Event map matters here and is taken from the LIVE wiring in
// `template_project/.claude/settings.json`, not from the task/PLAN prose:
//   - skill-router.sh            -> UserPromptSubmit (dynamic-last)
//   - context-window-guard.sh    -> UserPromptSubmit (dynamic-last; NOT SessionStart)
//   - reinject-context.sh        -> PreCompact
//   - project-important.sh, auto-prune-bash.sh, reset-compact-pressure.sh,
//     handoff-resume.sh        -> SessionStart (mandate FIRST, spec §9)
//   - session-start.md           -> NOT wired into settings.json (manifest-only static doc)

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOKS_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks');
const RUNTIME_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const SETTINGS_TEMPLATE = path.join(PROJECT_ROOT, 'template_project', '.claude', 'settings.json');
const SKILL_ROUTER_HOOK = path.join(HOOKS_DIR, 'skill-router.sh');
const REINJECT_CONTEXT_HOOK = path.join(HOOKS_DIR, 'reinject-context.sh');
const SESSION_START_HOOKS = [
  'project-important.sh',
  'auto-prune-bash.sh',
  'reset-compact-pressure.sh',
  'handoff-resume.sh',
];
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);

// ISO-8601 date, or a wall-clock time-only token — neither may appear in a SessionStart
// injection (CTX-04: volatile metadata stays outside model-visible static content).
const ISO_DATE_RE = /\b\d{4}-\d{2}-\d{2}\b/;
const WALL_CLOCK_RE = /\b\d{2}:\d{2}:\d{2}\b/;

let tmpDir;

function runHookSync(hookName, { cwd, input = {}, env = {} } = {}) {
  return execFileSync(path.join(HOOKS_DIR, hookName), [], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd, ...env },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function runHookResult(hookName, { cwd, input } = {}) {
  const result = spawnSync(path.join(HOOKS_DIR, hookName), [], {
    cwd,
    env: { ...process.env, CLAUDE_PROJECT_DIR: cwd },
    input: typeof input === 'string' ? input : JSON.stringify(input ?? {}),
    encoding: 'utf8',
    timeout: 20000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}

// Deterministic memory fixture: three session entries that all score EXACTLY the same
// against the query ('implement' is a stopword, so only authentication/flow count), plus a
// project entry that matches nothing. Only the tie-break can order the injected pair.
async function seedTiedMemory({ a, b, c }) {
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'package.json'),
    JSON.stringify({ name: 'demo-project' }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ memory: { enabled: true, progressiveRetrieval: true } }, null, 2) + '\n',
    'utf8',
  );
  await fs.writeFile(
    path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
    JSON.stringify({
      id: 'demo-project',
      name: 'Demo Project',
      decisions: [{ what: 'Use a relational store', why: 'stable choice' }],
      activeRules: ['keep scope tight'],
      updatedAt: 1,
    }, null, 2) + '\n',
    'utf8',
  );
  for (const [id, endedAt] of [['session-a', a], ['session-b', b], ['session-c', c]]) {
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', `${id}.json`),
      JSON.stringify({
        id,
        projectId: 'demo-project',
        taskDescription: `Implement authentication flow ${id}`,
        outcome: 'done',
        keyActions: [],
        nextSteps: [],
        endedAt,
      }, null, 2) + '\n',
      'utf8',
    );
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prompt-determinism-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(
    ROUTE_CATALOG_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
    path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  );
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('hook prompt-assembly determinism (CTX-01/CTX-04)', () => {
  it('hook output is byte-identical across runs', async () => {
    // Two isolated sandboxes with the SAME logical memory content but different volatile
    // timestamps (as happens whenever entries are re-saved). CTX-01: the same logical input
    // must produce the same injected bytes, so updatedAt/endedAt must not influence output.
    // (Re-running in one sandbox would hit the router's intentional same-request debounce —
    // a separate, correct behavior that must not be mistaken for a determinism signal.)
    async function runInFreshSandbox(timestamps) {
      const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prompt-determinism-run-'));
      const previous = tmpDir;
      tmpDir = sandbox;
      try {
        await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
        await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
        await fs.copyFile(
          ROUTE_CATALOG_TEMPLATE,
          path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
        );
        await fs.copyFile(
          path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
          path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
        );
        await createSkill('delivery');
        await seedTiedMemory(timestamps);
        const stdout = runHookSync('skill-router.sh', {
          cwd: tmpDir,
          input: { prompt: 'Implement authentication flow' },
        });
        const state = await fs.readFile(
          path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
          'utf8',
        );
        return { stdout, state };
      } finally {
        tmpDir = previous;
        await fs.rm(sandbox, { recursive: true, force: true });
      }
    }

    const first = await runInFreshSandbox({ a: 1_700_000_000_000, b: 1_700_000_100_000, c: 1_700_000_200_000 });
    const second = await runInFreshSandbox({ a: 1_700_000_200_000, b: 1_700_000_000_000, c: 1_700_000_100_000 });

    // user-visible stdout AND the persisted injected block (re-surfaced by the PreCompact
    // reinject hook) must both be a pure function of the logical input.
    expect(second.stdout).toBe(first.stdout);
    expect(JSON.parse(second.state).previousContext).toEqual(
      JSON.parse(first.state).previousContext,
    );
  });

  it('surfaces the reinjected PreCompact block byte-identically across runs', async () => {
    await createSkill('delivery');
    await seedTiedMemory({ a: 1_700_000_000_000, b: 1_700_000_100_000, c: 1_700_000_200_000 });
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    // No previousContext.line -> the hook falls back to the shared memory ranking, which is
    // the block the model actually sees at compaction time.
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        routingContext: { lastExplicitUserPromptText: 'Implement authentication flow' },
      }) + '\n',
      'utf8',
    );

    const first = runHookSync('reinject-context.sh', { cwd: tmpDir });
    const second = runHookSync('reinject-context.sh', { cwd: tmpDir });

    expect(first).toContain('Previous context');
    expect(second).toBe(first);
    expect(first).not.toMatch(ISO_DATE_RE);
  });

  it('missing/corrupt state -> deterministic empty-safe output', async () => {
    // No skills, no route catalog beyond the seeded one, and a garbage shared state file.
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    const statePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    await fs.writeFile(statePath, '{"broken": ', 'utf8');

    const first = runHookResult('skill-router.sh', {
      cwd: tmpDir,
      input: { prompt: 'Implement authentication flow' },
    });
    const second = runHookResult('skill-router.sh', {
      cwd: tmpDir,
      input: { prompt: 'Implement authentication flow' },
    });

    expect(first.status).toBe(0);
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    // No timestamp/counter fallback may leak into the injected text on the corrupt path.
    expect(first.stdout).not.toMatch(ISO_DATE_RE);
    expect(first.stdout).not.toMatch(WALL_CLOCK_RE);
  });

  it('SessionStart injections carry no per-run volatile values', async () => {
    // Healthy fixtures so each SessionStart hook reaches its emit/exit decision instead of
    // short-circuiting on a missing file.
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'runtime'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'settings.local.json'), '{}\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', 'permission-usage.json'), '{}\n', 'utf8');
    for (const runtimeFile of ['project-important.mjs', 'sensitive-value-scanner.mjs']) {
      await fs.copyFile(
        path.join(RUNTIME_DIR, runtimeFile),
        path.join(tmpDir, '.claude', 'ukit', 'runtime', runtimeFile),
      );
    }
    await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'Stable owner body.\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      JSON.stringify({ v: 2, sessions: { 'session-a': { updatedAt: 1, sessionTokens: 5 } } }) + '\n',
      'utf8',
    );

    for (const hookName of SESSION_START_HOOKS) {
      const result = runHookResult(hookName, { cwd: tmpDir, input: {} });
      expect(result.status, `${hookName} must exit 0`).toBe(0);
      expect(result.stdout, `${hookName} stdout must carry no date`).not.toMatch(ISO_DATE_RE);
      expect(result.stdout, `${hookName} stdout must carry no clock time`).not.toMatch(WALL_CLOCK_RE);
    }

    // session-start.md is a shipped static instruction block: header placeholders only, no
    // baked-in date/timestamp.
    const sessionStartMd = await fs.readFile(path.join(HOOKS_DIR, 'session-start.md'), 'utf8');
    expect(sessionStartMd).not.toMatch(ISO_DATE_RE);
    expect(sessionStartMd).not.toMatch(WALL_CLOCK_RE);
  });
});

describe('PROJECT_IMPORTANT mandate ordering + once-per-epoch (TASK-041, spec §7/§9)', () => {
  it('project-important.sh is the FIRST SessionStart hook, before dynamic output', async () => {
    const settings = JSON.parse(await fs.readFile(SETTINGS_TEMPLATE, 'utf8'));
    const commands = (settings.hooks?.SessionStart?.[0]?.hooks ?? []).map((h) => h.command);
    // TASK-234: SessionStart hooks run inside the chain runner; the mandate has the first
    // entry to itself (the host caps the output per entry), before every dynamic producer.
    expect(commands[0]).toContain('project-important.mjs');
    const chainCmd = commands.join('\n');
    expect(chainCmd).toContain('hook-chain-runner.mjs');
    expect(chainCmd.indexOf('project-important.mjs')).toBeGreaterThan(-1);
    expect(chainCmd.indexOf('project-important.mjs'))
      .toBeLessThan(chainCmd.indexOf('auto-prune-bash.sh'));
    expect(chainCmd.indexOf('project-important.mjs'))
      .toBeLessThan(chainCmd.indexOf('handoff-resume.sh'));
    // Once per epoch: exactly one wiring entry, not repeated across hook events.
    const allHookCommands = JSON.stringify(settings.hooks ?? {});
    expect(allHookCommands.match(/project-important\.mjs/g)?.length ?? 0).toBe(1);
  });

  it('emits the mandate envelope exactly once per hook run (one epoch = one block)', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'runtime'), { recursive: true });
    for (const runtimeFile of ['project-important.mjs', 'sensitive-value-scanner.mjs']) {
      await fs.copyFile(
        path.join(RUNTIME_DIR, runtimeFile),
        path.join(tmpDir, '.claude', 'ukit', 'runtime', runtimeFile),
      );
    }
    await fs.writeFile(path.join(tmpDir, 'PROJECT_IMPORTANT.md'), 'Epoch body.\n', 'utf8');

    const result = runHookResult('project-important.sh', { cwd: tmpDir, input: { source: 'startup' } });
    expect(result.status).toBe(0);
    expect(result.stdout.split('<ukit_project_important').length - 1).toBe(1);
    expect(result.stdout.split('</ukit_project_important>').length - 1).toBe(1);
    // Identical logical input -> identical bytes (CTX-01), so a resumed epoch
    // renders the same prefix-stable block.
    const second = runHookResult('project-important.sh', { cwd: tmpDir, input: { source: 'startup' } });
    expect(second.stdout).toBe(result.stdout);
  });
});
