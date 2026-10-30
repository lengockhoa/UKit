// c23LaneBFixes.test.js — TASK-078 regression tests for BUG-C23-01..04, 08..10, 13 (lane B).
//
// One bug <-> one describe. Each test reproduces the register row's mechanism
// (stderr-only crash, lost same-tick write, silent deadline, clobbered streak,
// double capacity read, swallowed sweep failure, unguarded main) and asserts the
// SPEC §8 emission / bound now holds.

import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const runtimeDir = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'runtime');
const indexDir = path.join(repoRoot, 'template_project', '.claude', 'ukit', 'index');
const hooksDir = path.join(repoRoot, 'template_project', '.claude', 'hooks');
const tmpDirs = [];
const fifos = [];

function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-c23b-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}

// A FIFO that yields one JSON write then blocks any second reader — used to
// prove a path does exactly one filesystem read (C23-09) or that a deadline
// still emits while a read is parked (C23-02, C23-04).
function makeFifo(filePath) {
  fifos.push(filePath);
  spawnSync('mkfifo', [filePath]);
  return filePath;
}

afterEach(() => {
  while (fifos.length) fifos.pop();
  while (tmpDirs.length) {
    try { fs.rmSync(tmpDirs.pop(), { recursive: true, force: true }); } catch { /* best effort */ }
  }
});

function seedBrokenUkit(root, { config = {} } = {}) {
  const storage = path.join(root, '.ukit', 'storage');
  fs.mkdirSync(storage, { recursive: true });
  fs.writeFileSync(path.join(storage, 'config.json'), JSON.stringify(config));
  // `.ukit/storage/cache` as a plain file → any mkdir under it throws EEXIST.
  fs.writeFileSync(path.join(storage, 'cache'), 'not-a-dir');
  return storage;
}

function parseStdoutJson(stdout) {
  return String(stdout).split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

function seedFifoConfig(root) {
  const storage = path.join(root, '.ukit', 'storage');
  fs.mkdirSync(storage, { recursive: true });
  makeFifo(path.join(storage, 'config.json'));
}

// ── BUG-C23-01 · crash paths must announce on stdout (SPEC §8) ────────────
describe('BUG-C23-01 stderr-only crash loses the reason', () => {
  it('output-compression.mjs main().catch emits a stdout systemMessage', () => {
    const root = mkTmp('oc-crash');
    seedBrokenUkit(root, { config: { tokenPipeline: { outputCompression: true } } });
    const result = spawnSync('node', [path.join(runtimeDir, 'output-compression.mjs')], {
      input: JSON.stringify({ tool_input: { command: 'ls' }, tool_output: { stdout: `some output text ${'x'.repeat(4000)}` }, session_id: 's1' }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Failed to compress tool output|EEXIST/);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  });

  it('reinject-context.mjs main().catch emits a stdout systemMessage', () => {
    const root = mkTmp('ri-crash');
    seedBrokenUkit(root);
    const result = spawnSync('node', [path.join(runtimeDir, 'reinject-context.mjs')], {
      input: '{}',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/Failed to build compact reinject context|EEXIST/);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  });

  it('post-edit-verify.mjs main().catch emits a stdout systemMessage', () => {
    const root = mkTmp('pev-crash');
    const result = spawnSync('node', [path.join(indexDir, 'post-edit-verify.mjs')], {
      input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: '../escape.txt', old_string: 'x' } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toMatch(/post-edit ERROR|escapes project root/);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  });
});

// Hung-stdin wedge: keeps stdin open without data/EOF so the only exit is the
// armed deadline. (A parked fs read on a FIFO can't be used — on this platform
// process.exit() itself waits on the stuck threadpool request.)
function runWithHungStdin(args, env = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, ...env },
    });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
    const guard = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('child did not self-terminate within 8s — deadline broken'));
    }, 8_000);
    child.on('close', (code) => {
      clearTimeout(guard);
      resolve({ code, stdout });
    });
    child.on('error', reject);
  });
}

// ── BUG-C23-02 · runCli deadline emission must survive exit(0) ────────────
describe('BUG-C23-02 compact-threshold deadline write lost on same-tick exit', () => {
  it('deadline expiry emits §8 systemMessage JSON on stdout before exit 0', async () => {
    const root = mkTmp('ct-deadline');
    const result = await runWithHungStdin(
      [path.join(runtimeDir, 'compact-threshold.mjs'), 'prompt'],
      { CLAUDE_PROJECT_DIR: root, UKIT_COMPACT_CLI_DEADLINE_MS: '300' },
    );
    expect(result.code).toBe(0);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  }, 12_000);
});

// ── BUG-C23-03 · exit-2 block reasons must reach stdout ───────────────────
describe('BUG-C23-03 blocking gates announce the reason on stdout', () => {
  it('stale-spec-check blocked edit emits §8 JSON + exit 2', () => {
    const root = mkTmp('ssc-block');
    fs.mkdirSync(path.join(root, 'template_project'), { recursive: true });
    fs.writeFileSync(path.join(root, 'template_project', 'x.sh'), 'echo hello\n');
    const result = spawnSync('node', [path.join(indexDir, 'stale-spec-check.mjs')], {
      input: JSON.stringify({
        tool_name: 'Edit',
        tool_input: { file_path: 'template_project/x.sh', old_string: 'this string is definitely not in the file' },
      }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status).toBe(2);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  });

  it('post-edit-verify blocked delta emits §8 JSON + exit 2', () => {
    const root = mkTmp('pev-block');
    fs.mkdirSync(path.join(root, 'template_project'), { recursive: true });
    const target = path.join(root, 'template_project', 'x.sh');
    fs.writeFileSync(target, 'a\nb\nc\nd\ne\n');
    // Seed the pre-edit backup manifest post-edit-verify reads.
    const rollbackDir = path.join(root, '.ukit', 'storage', 'backups', 'rollback');
    fs.mkdirSync(rollbackDir, { recursive: true });
    fs.writeFileSync(path.join(rollbackDir, 'x.sh'), 'a\nb\nc\nd\ne\n');
    const manifestDir = path.join(root, '.ukit', 'storage', 'backups', '2026-09-18');
    fs.mkdirSync(manifestDir, { recursive: true });
    fs.writeFileSync(
      path.join(manifestDir, 'manifest.jsonl'),
      `${JSON.stringify({ file: 'template_project/x.sh', rollbackPath: '.ukit/storage/backups/rollback/x.sh' })}\n`,
    );
    // Deterministic block: template_project/ is shared-risk-strict and deltaMaxHunks=0
    // means ANY changed hunk exceeds the budget.
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { deltaMaxHunks: 1, deltaMaxChangedLines: 9999 } }),
    );
    fs.writeFileSync(target, 'a1\nb\nc1\nd\ne1\n'); // 3 separated hunks > cap 1
    const result = spawnSync('node', [path.join(indexDir, 'post-edit-verify.mjs')], {
      input: JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'template_project/x.sh' } }),
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    expect(result.status).toBe(2);
    const messages = parseStdoutJson(result.stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  });
});

// ── BUG-C23-04 · deadline expiry is a degrade — must announce ─────────────
describe('BUG-C23-04 silent deadline exits must emit §8 systemMessage', () => {
  const deadlineCases = [
    ['output-compression.mjs', runtimeDir],
    ['reinject-context.mjs', runtimeDir],
    ['post-edit-verify.mjs', indexDir],
    ['stale-spec-check.mjs', indexDir],
  ];
  for (const [file, dir] of deadlineCases) {
    it(`${file} emits stdout systemMessage JSON on deadline`, async () => {
      const root = mkTmp(`dl-${file}`);
      const result = await runWithHungStdin(
        [path.join(dir, file)],
        { CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '300' },
      );
      expect(result.code).toBe(0);
      const messages = parseStdoutJson(result.stdout);
      expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
    }, 12_000);
  }

  it('handoff-resume.sh emits stdout systemMessage JSON on deadline', async () => {
    const root = mkTmp('dl-resume');
    const handoffDir = path.join(root, 'docs', 'AI_HANDOFF');
    fs.mkdirSync(handoffDir, { recursive: true });
    makeFifo(path.join(handoffDir, 'RUN.md')); // readFile parks forever
    // A parked fs read keeps the node child alive even after its deadline
    // fires (threadpool) — killing bash leaves node holding the pipe open, so
    // resolve on a timer with whatever stdout was collected.
    const stdout = await new Promise((resolve) => {
      const child = spawn('bash', [path.join(hooksDir, 'handoff-resume.sh')], {
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '300' },
      });
      let stdout = '';
      child.stdout.on('data', (d) => { stdout += d.toString('utf8'); });
      child.stdin.end('{"source":"startup"}');
      setTimeout(() => {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* group gone */ }
        resolve(stdout);
      }, 5_000);
      child.on('error', () => resolve(stdout));
    });
    const messages = parseStdoutJson(stdout);
    expect(messages.some((m) => typeof m.systemMessage === 'string')).toBe(true);
  }, 12_000);
});

// ── BUG-C23-08 · dedupe write must not clobber the stall streak ───────────
describe('BUG-C23-08 stall-breaker streak erased by dedupe write', () => {
  it('handoff.count increments across invocations and releases at the cap', async () => {
    const { runStopCoordinator, evaluateHandoffCursor } = await import(
      pathToFileURL(path.join(runtimeDir, 'stop-coordinator.mjs')).href
    );
    const root = mkTmp('stall');
    fs.cpSync(path.join(repoRoot, 'template_project', '.claude', 'ukit'), path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.mkdirSync(path.join(root, 'docs', 'AI_HANDOFF'), { recursive: true });
    fs.writeFileSync(
      path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'),
      'RunId: stall-run\nGoal: ship it\nPhase: implement\nCursor: TASK-001\nNext: do the thing\n',
    );
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ handoff: { fullstack: { stopGateEnabled: true, stopGateMaxStalledBlocks: 3 } } }),
    );
    const provenance = await import(pathToFileURL(path.join(runtimeDir, 'handoff-provenance.mjs')).href);
    const identity = { sessionId: 'stall-session', taskInstanceId: 'stall-task', routeGeneration: 'stall-generation', runId: 'stall-run' };
    await provenance.bindHandoffRun({ projectRoot: root, ...identity });
    const routeDir = path.join(root, '.ukit/storage/cache/route-state');
    fs.mkdirSync(routeDir, { recursive: true });
    fs.writeFileSync(path.join(routeDir, 'stall-session.json'), JSON.stringify({ ...identity, handoffRunId: identity.runId }));
    const statePath = path.join(root, '.ukit', 'storage', 'cache', 'stop-coordinator', 'state.json');
    const stalledReleases = [];
    for (let i = 0; i < 6; i += 1) {
      // `now` advances past the dedupe window so every invocation writes state —
      // the clobber path this bug lives on.
      const { merged } = await runStopCoordinator({
        projectRoot: root,
        payload: { hook_event_name: 'Stop', session_id: 'stall-session' },
        rawInput: '{}',
        now: 1_000_000 + i * 60_000,
      });
      if (typeof merged?.systemMessage === 'string' && /stalled/.test(merged.systemMessage)) {
        stalledReleases.push(i);
      }
      const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
      // FS-05: the cap release (count > 3) marks RUN.md `Paused: yes`; from the next
      // invocation on, the paused advisory short-circuits before the bump, so the
      // streak HOLDS at cap+1 instead of climbing further. The C23-08 property is
      // that the dedupe write never ERASES or RESETS the streak: it only grows to
      // the cap and stays, with the signature slot surviving every dedupe write.
      expect(state.handoff?.count ?? 0).toBeGreaterThanOrEqual(Math.min(i + 1, 4));
      expect(String(state.handoff?.signature || '')).toContain('implement');
    }
    // The liveness release did fire, exactly at the cap.
    expect(stalledReleases).toEqual([3]);
    // After the release the streak holds at cap+1 (4), not 3 and not climbing further.
    expect(JSON.parse(fs.readFileSync(statePath, 'utf8')).handoff?.count).toBe(4);
    // FS-05: the release persisted the durable unfinished marker; Phase is untouched.
    const runMd = fs.readFileSync(path.join(root, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    expect(runMd).toMatch(/^Paused: yes$/m);
    expect(runMd).toMatch(/^Phase: implement$/m);
    // A later evaluation of the paused run releases with an advisory — stop allowed,
    // nothing resumed, nothing reported as completed.
    const ownership = await provenance.resolveCursorApplicability({ projectRoot: root, sessionId: identity.sessionId });
    const release = await evaluateHandoffCursor({ projectRoot: root, now: 2_000_000, ownership });
    expect(release.kind).toBe('advisory');
    expect(release.systemMessage).toMatch(/stalled|released|PAUSED/i);
  });
});

// ── BUG-C23-09 · buildCompactThresholds must read capacity once ───────────
describe('BUG-C23-09 double capacity read on the hardcap hot path', () => {
  it('a one-shot FIFO capacity record resolves within the deadline', async () => {
    const { buildCompactThresholds } = await import(
      pathToFileURL(path.join(runtimeDir, 'compact-threshold.mjs')).href
    );
    const root = mkTmp('cap-once');
    const storage = path.join(root, '.ukit', 'storage', 'cache');
    fs.mkdirSync(storage, { recursive: true });
    const recordPath = path.join(storage, 'context-capacity.json');
    makeFifo(recordPath);
    // Writer answers exactly ONE open; a second read would park forever.
    spawn('sh', ['-c', `printf '%s' '{"model":"claude-sonnet-4-5"}' > "$1"`, 'sh', recordPath], {
      detached: true,
      stdio: 'ignore',
    }).unref();
    const thresholds = await Promise.race([
      buildCompactThresholds({ projectRoot: root }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('buildCompactThresholds blocked on a second capacity read')), 4000)),
    ]);
    expect(thresholds.hardCapTokens).toBeGreaterThan(0);
  });
});

// ── BUG-C23-10 · sweep failures get a bounded degrade ─────────────────────
describe('BUG-C23-10 swallowed sweep failures surface a bounded degrade', () => {
  // Spawned per module: importing output-compression unguarded runs main()
  // (C23-13), so a bare dynamic import would corrupt this check pre-fix.
  function probeSweepFailures(file, label) {
    const result = spawnSync('node', [
      '--input-type=module',
      '-e',
      `const m = await import(${JSON.stringify('')} + ${JSON.stringify(pathToFileURL(path.join(runtimeDir, file)).href)});`
        + ` if (typeof m.noteSweepFailure !== 'function') { process.exit(3); }`
        + ` const out = [m.noteSweepFailure(new Error('${label}'))];`
        + ` for (let i = 0; i < 10; i++) out.push(m.noteSweepFailure(new Error('${label}')));`
        + ` process.stdout.write('RATES:' + JSON.stringify(out.map(v => v === null ? 0 : 1)) + '\\n');`,
    ], {
      input: '',
      env: { ...process.env, CLAUDE_PROJECT_DIR: mkTmp(`sweep-${file}`) },
      encoding: 'utf8',
      timeout: 15000,
    });
    return result;
  }

  for (const [file, label] of [
    ['hook-telemetry.mjs', 'EACCES sweep'],
    ['execution-ledger.mjs', 'ENOSPC sweep'],
    ['output-compression.mjs', 'EACCES tee sweep'],
  ]) {
    it(`${file} noteSweepFailure emits once then rate-limits`, () => {
      const result = probeSweepFailures(file, label);
      expect(result.status).toBe(0);
      const rates = JSON.parse(result.stdout.match(/RATES:(\[.*\])/)?.[1] || '[]');
      expect(rates[0]).toBe(1);
      expect(rates.slice(1).every((v) => v === 0)).toBe(true);
    });
  }
});

// ── BUG-C23-13 · import() must never run main() ───────────────────────────
describe('BUG-C23-13 unguarded main() runs on import()', () => {
  const importCases = ['reinject-context.mjs', 'output-compression.mjs'];
  for (const file of importCases) {
    it(`import('${file}') returns without running main()`, () => {
      const root = mkTmp(`import-${file}`);
      seedFifoConfig(root); // if main() ran it would park on this read forever
      const result = spawnSync('node', [
        '--input-type=module',
        '-e',
        `await import(${JSON.stringify(pathToFileURL(path.join(runtimeDir, file)).href)}); process.stdout.write('IMPORT_OK\\n');`,
      ], {
        input: '',
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root },
        encoding: 'utf8',
        timeout: 5000,
      });
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('IMPORT_OK');
    });
  }

  it('direct CLI invocation of reinject-context.mjs still runs main()', () => {
    const root = mkTmp('direct-ri');
    const result = spawnSync('node', [path.join(runtimeDir, 'reinject-context.mjs')], {
      input: '{}',
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
      encoding: 'utf8',
      timeout: 15000,
    });
    // main() ran: it emits the reinjection context block.
    expect(result.stdout).toMatch(/PROJECT CONTEXT/);
  });
});
