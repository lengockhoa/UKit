import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const COMPACT_THRESHOLD_SCRIPT = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'runtime',
  'compact-threshold.mjs',
);

let tmpDir;

function runPromptMode(cwd, { promptText = 'test prompt', transcriptPath } = {}) {
  const payload = JSON.stringify({
    prompt: promptText,
    ...(transcriptPath ? { transcript_path: transcriptPath } : {}),
  });
  return execFileSync('node', [COMPACT_THRESHOLD_SCRIPT, 'prompt'], {
    cwd,
    input: payload,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
    },
    encoding: 'utf8',
  });
}

async function seedConfig(cwd, config) {
  const configPath = path.join(cwd, '.ukit', 'storage', 'config.json');
  await fs.mkdir(path.dirname(configPath), { recursive: true });
  await fs.writeFile(configPath, JSON.stringify(config), 'utf8');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-compact-threshold-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('compact-threshold hook prompt mode', () => {
  it('stays silent while context pressure is still in the monitor phase', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 999_999 } });
    const output = runPromptMode(tmpDir, { promptText: 'small unrelated prompt' });
    expect(output).not.toContain('Context pressure');
  });

  it('surfaces a context-pressure warning to the model once the phase reaches soft/hard', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 10 } });
    const output = runPromptMode(tmpDir, { promptText: 'push the session over threshold' });
    expect(output).toMatch(/\[ukit-skill-router\] Context pressure: (soft|hard)/);
    expect(output).toContain('/compact');
  });

  it('hard phase keeps the run going instead of stopping to ask the user for /compact', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 10 } });
    const output = runPromptMode(tmpDir, { promptText: 'push the session over threshold' });
    expect(output).toMatch(/\[ukit-skill-router\] Context pressure: hard/);
    expect(output).toContain('Do NOT end the turn to ask the user for /compact');
    expect(output).not.toMatch(/gõ \/compact|FIRST THING IN YOUR REPLY/);
  });

  it('heals a stale hard-cap counter from a transcript compact boundary before warning', async () => {
    // Regression for 2.2.14: auto-compact paths that skip the PreCompact hook left
    // sessionTokens counting compacted-away history, producing a phantom total (528k)
    // that hard-cap blocked a healthy session.
    await seedConfig(tmpDir, { compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 } });
    const pressurePath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json');
    await fs.mkdir(path.dirname(pressurePath), { recursive: true });
    const boundaryAt = Date.now() - 60_000;
    await fs.writeFile(pressurePath, JSON.stringify({
      sessionTokens: 500_000,
      estimatedTotalTokens: 518_000,
      phase: 'hard',
    }), 'utf8');
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
    await fs.writeFile(transcriptPath, [
      JSON.stringify({ type: 'user', message: { content: 'hello' } }),
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: new Date(boundaryAt).toISOString() }),
      JSON.stringify({ type: 'assistant', message: { content: 'ok' } }),
    ].join('\n') + '\n', 'utf8');

    const output = runPromptMode(tmpDir, { promptText: 'continue the task', transcriptPath });

    expect(output).not.toContain('Context pressure');
    const healed = JSON.parse(await fs.readFile(pressurePath, 'utf8'));
    expect(healed.lastCompactBoundaryAt).toBe(boundaryAt);
    expect(healed.sessionTokens).toBeLessThan(1_000);
    expect(healed.estimatedTotalTokens).toBeLessThan(150_000);
  });

  it('detects the newest parsable compact boundary in a transcript', async () => {
    // Run through plain node: vite's transform pipeline cannot load a file URL that has
    // encoded spaces, but the hook itself always executes via plain node.
    const transcriptPath = path.join(tmpDir, 'transcript.jsonl');
    await fs.writeFile(transcriptPath, [
      JSON.stringify({ type: 'user', message: { content: 'hi' } }),
      '{broken json',
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-09-05T08:00:00.000Z' }),
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: '2026-09-05T09:00:00.000Z' }),
      JSON.stringify({ type: 'system', subtype: 'compact_boundary' }),
      JSON.stringify({ type: 'assistant', message: { content: 'done' } }),
    ].join('\n') + '\n', 'utf8');

    const missingPath = path.join(tmpDir, 'missing.jsonl');
    const probePath = path.join(tmpDir, 'boundary-probe.mjs');
    await fs.writeFile(probePath, [
      'const mod = await import(process.argv[2]);',
      'const out = {',
      '  newest: await mod.detectLatestCompactBoundaryAt(process.argv[3]),',
      '  missing: await mod.detectLatestCompactBoundaryAt(process.argv[4]),',
      '  empty: await mod.detectLatestCompactBoundaryAt(""),',
      '};',
      'console.log(JSON.stringify(out));',
    ].join('\n'), 'utf8');

    const out = JSON.parse(execFileSync('node', [probePath, COMPACT_THRESHOLD_SCRIPT, transcriptPath, missingPath], {
      cwd: tmpDir,
      encoding: 'utf8',
    }));
    expect(out.newest).toBe(Date.parse('2026-09-05T09:00:00.000Z'));
    expect(out.missing).toBe(0);
    expect(out.empty).toBe(0);
  });

  it('fires the hard advisory before the negotiated hard cap, not above it (C92-H-01)', async () => {
    // Shipped defaults + a negotiated capacity record: the negotiated cap is 100k,
    // and a session already at ~127k est must surface the hard advisory. Before the
    // fix the explicit 150k tokenThreshold kept phase=soft/monitor well past the cap.
    await seedConfig(tmpDir, { compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 } });
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(
      path.join(cacheDir, 'context-capacity.json'),
      JSON.stringify({ model: 'claude-sonnet-4-5-20250929' }),
      'utf8',
    );
    await fs.writeFile(
      path.join(cacheDir, 'compact-pressure.json'),
      JSON.stringify({
        v: 2,
        sessions: {
          _sessionless: {
            sessionTokens: 100_000,
            phase: 'monitor',
            updatedAt: Date.now(),
          },
        },
      }),
      'utf8',
    );

    const output = runPromptMode(tmpDir, { promptText: 'continue the task' });
    expect(output).toMatch(/\[ukit-skill-router\] Context pressure: hard/);
  });

  it('stays silent at the same pressure when no capacity was negotiated', async () => {
    await seedConfig(tmpDir, { compact: { tokenThreshold: 150_000, hardCapTokens: 500_000 } });
    const cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(
      path.join(cacheDir, 'compact-pressure.json'),
      JSON.stringify({
        v: 2,
        sessions: {
          _sessionless: {
            sessionTokens: 100_000,
            phase: 'monitor',
            updatedAt: Date.now(),
          },
        },
      }),
      'utf8',
    );

    const output = runPromptMode(tmpDir, { promptText: 'continue the task' });
    expect(output).not.toContain('Context pressure');
  });

});
