import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// TASK-C97-014 / FR-M5-004 — isolate a subagent's raw tool output from its parent's
// compact-pressure session while keeping compression, summary, history, tee and every
// safety gate intact.
//
// The suite drives the real runtime CLI (stdin JSON, CLAUDE_PROJECT_DIR) exactly as the
// compress-output hook does; the template copy is the shipped source of truth. RED against
// an unfixed baseline is reproducible by pointing the override at the pre-fix file:
//   C97_014_RUNTIME=<unfixed output-compression.mjs> \
//     node node_modules/vitest/vitest.mjs run tests/hooks/c97SubagentOutputPressure.test.js
// The default (no override) always targets template_project, i.e. the real path under test.
const PROJECT_ROOT = path.resolve(process.cwd());
const RUNTIME = process.env.C97_014_RUNTIME
  || path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'output-compression.mjs');

const PARENT_SESSION = 'parent-session-1';
const CHILD_SESSION = 'child-session-9';

// Over the 600-token skip-small fast path (matches outputCompressionHook.test.js padding).
const OVER_BUDGET_PAD = '\n' + Array.from({ length: 200 }, () => 'total 9999').join('\n');

function childBody() {
  return [
    ' RUN  v2.1.9 /repo',
    'FAIL tests/child.test.js > flow',
    'Error: child-zeta-token failed',
  ].join('\n') + OVER_BUDGET_PAD;
}

function payloadFor({
  agentId,
  agentType,
  sessionId = PARENT_SESSION,
  body = childBody(),
  command = 'npx vitest run',
  includeCommand = true,
  exitCode = 1,
} = {}) {
  const payload = {
    tool_input: includeCommand ? { command } : {},
    tool_output: { stdout: body, stderr: '', exitCode },
    session_id: sessionId,
  };
  if (agentId !== undefined) payload.agent_id = agentId;
  if (agentType !== undefined) payload.agent_type = agentType;
  return payload;
}

async function makeRoot({ promptCache = true, outputCompression = true } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-014-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.writeFile(
    path.join(root, '.ukit', 'storage', 'config.json'),
    JSON.stringify({
      compact: { enabled: true },
      tokenPipeline: { inputCompression: true, outputCompression, promptCache, outputMaxTokens: 180, outputMaxLines: 10 },
      memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
    }, null, 2) + '\n',
    'utf8',
  );
  return root;
}

function runCli(root, input) {
  return spawnSync('node', [RUNTIME], {
    cwd: root,
    input: typeof input === 'string' ? input : JSON.stringify(input),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    encoding: 'utf8',
  });
}

const pressurePath = (root) => path.join(root, '.ukit', 'storage', 'cache', 'compact-pressure.json');
const historyPath = (root) => path.join(root, '.ukit', 'storage', 'cache', 'output-history.json');
const cacheDir = (root) => path.join(root, '.ukit', 'storage', 'cache');

async function fileExists(p) {
  return fs.access(p).then(() => true, () => false);
}

async function readParent(root, sessionId = PARENT_SESSION) {
  const raw = await fs.readFile(pressurePath(root), 'utf8').catch(() => null);
  if (raw === null) return { present: false, raw: null, sessionTokens: null, sessions: [] };
  const doc = JSON.parse(raw);
  const sessions = Object.keys(doc?.sessions ?? {});
  return {
    present: true,
    raw,
    sessionTokens: doc?.sessions?.[sessionId]?.sessionTokens ?? null,
    sessions,
  };
}

// bh5323: a summary that replaced the output (it names its tee log) charges its own size;
// otherwise the raw output stayed in context and its size is charged.
function chargedTokens(entry) {
  return entry.summary.includes(`Tee log: ${entry.rawPath}`) && entry.rawPath ? entry.tokensAfter : entry.tokensBefore;
}

async function readHistory(root) {
  const raw = await fs.readFile(historyPath(root), 'utf8').catch(() => null);
  return raw ? JSON.parse(raw) : { entries: [] };
}

async function listTee(root) {
  return fs.readdir(path.join(cacheDir(root), 'tee')).catch(() => []);
}

function seedPressure(root, { sessionTokens = 555, updatedAt = 1_700_000_000_000 } = {}) {
  return fs.writeFile(
    pressurePath(root),
    JSON.stringify({
      updatedAt,
      v: 2,
      sessions: {
        [PARENT_SESSION]: {
          sessionTokens,
          estimatedTotalTokens: sessionTokens,
          updatedAt,
          recentOutputs: [],
        },
      },
    }, null, 2) + '\n',
    'utf8',
  );
}

async function seedPromptCache(root, requestKey, content) {
  // Seed the exact request-key entry the CLI will look up for this fixture. The key is a
  // machine key over command + hashed stdout/stderr + exit code + budget, so it is derived
  // by first running the fixture once (writes the cache) and then reusing the file verbatim.
  await fs.mkdir(cacheDir(root), { recursive: true });
  await fs.writeFile(path.join(cacheDir(root), 'prompt-cache.json'), JSON.stringify({
    version: 1,
    entries: [{ requestKey, kind: 'tool-output', updatedAt: Date.now(), tokensBefore: 300, tokensAfter: 40, savedTokens: 260, content }],
  }, null, 2) + '\n', 'utf8');
}

let root;

beforeEach(async () => {
  root = await makeRoot();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('c97 subagent raw-output compact pressure isolation (FR-M5-004)', () => {
  it('regression: child fresh output with the shared parent session leaves the parent pressure untouched', async () => {
    const res = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(res.status).toBe(0);

    // Parent pressure file must stay absent when it started absent (no fabricated record).
    expect(await fileExists(pressurePath(root))).toBe(false);

    // ...while the compressed summary, failure anchor, history and tee are all retained.
    expect(res.stdout.trim().length).toBeGreaterThan(0);
    expect(res.stdout).toContain('child-zeta-token');
    const history = await readHistory(root);
    expect(history.entries).toHaveLength(1);
    expect(history.entries[0].summary).toContain('child-zeta-token');
    expect(history.entries[0].recoveryReason).toBe('failure');
    expect(history.entries[0].rawSaved).toBe(true);
    expect((await listTee(root)).length).toBeGreaterThan(0);
  });

  it('regression: child fresh output leaves a pre-existing parent record byte-identical (timestamps included)', async () => {
    await seedPressure(root);
    const before = await fs.readFile(pressurePath(root), 'utf8');
    const res = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(res.status).toBe(0);
    const after = await fs.readFile(pressurePath(root), 'utf8');
    expect(after).toBe(before);
  });

  it('control: the same fixture WITHOUT a child marker (main session) increments the parent sessionTokens', async () => {
    const res = runCli(root, payloadFor({}));
    expect(res.status).toBe(0);
    const parent = await readParent(root);
    expect(parent.present).toBe(true);
    const history = await readHistory(root);
    expect(parent.sessionTokens).toBe(chargedTokens(history.entries[0]));
    expect(parent.sessionTokens).toBeGreaterThan(0);
  });

  it('regression/cache: child prompt-cache hit writes no parent pressure on the cache-hit branch', async () => {
    // First run populates the prompt cache; second run hits the cache branch (site #2).
    const first = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(first.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);

    await new Promise((resolve) => setTimeout(resolve, 25));
    const second = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    // Baseline increments the parent on the cache-hit branch (1604 -> 3208); the fix must not.
    expect(await fileExists(pressurePath(root))).toBe(false);
  });

  it('regression/cache: child history-reuse branch writes no parent pressure and keeps summary bytes', async () => {
    root = await makeRoot({ promptCache: false });
    const first = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(first.status).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 25));
    const second = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(second.status).toBe(0);
    expect(second.stdout).toBe(first.stdout);
    expect(await fileExists(pressurePath(root))).toBe(false);
  });

  it('control: main fresh then prompt-cache-hit each add their charged tokens to the parent', async () => {
    const first = runCli(root, payloadFor({}));
    expect(first.status).toBe(0);
    const history = await readHistory(root);
    const perCall = chargedTokens(history.entries[0]);
    expect((await readParent(root)).sessionTokens).toBe(perCall);

    await new Promise((resolve) => setTimeout(resolve, 25));
    const second = runCli(root, payloadFor({}));
    expect(second.status).toBe(0);
    // Two accounted main calls: 2 x the charge (history-reuse must not zero the counter).
    expect((await readParent(root)).sessionTokens).toBe(perCall * 2);
  });

  it('boundary/identity: a nonempty string agent_type alone identifies the child', async () => {
    const res = runCli(root, payloadFor({ agentType: 'feature-implementer' }));
    expect(res.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);
  });

  it('boundary/identity: blank, whitespace and nonstring markers fall through to existing main accounting', async () => {
    for (const marker of ['', '   ', 123, null, {}, []]) {
      const local = await makeRoot();
      const res = runCli(local, payloadFor({ agentId: marker }));
      expect(res.status).toBe(0);
      const parent = await readParent(local);
      expect(parent.present).toBe(true);
      expect(parent.sessionTokens).toBeGreaterThan(0);
      await fs.rm(local, { recursive: true, force: true });
    }
  });

  it('boundary/identity: marker text nested inside the tool output is never authority', async () => {
    const nestedBody = `${JSON.stringify({ agent_id: 'child-1' })}\n${childBody()}`;
    const res = runCli(root, payloadFor({ body: nestedBody }));
    expect(res.status).toBe(0);
    // No top-level marker -> the main session is charged, as before.
    expect((await readParent(root)).sessionTokens).toBeGreaterThan(0);
  });

  it('boundary/identity: a valid child marker never invents a child pressure record for a distinct session', async () => {
    const res = runCli(root, payloadFor({ agentId: 'child-1', sessionId: CHILD_SESSION }));
    expect(res.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);
  });

  it('error/fast-path: invalid JSON exits 0 with no new pressure or cache write', async () => {
    const res = runCli(root, '{ this is not json');
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
    expect(await fileExists(pressurePath(root))).toBe(false);
    expect(await fileExists(path.join(cacheDir(root), 'prompt-cache.json'))).toBe(false);
  });

  it('error/fast-path: missing command, empty output and small output all exit 0 with no pressure write', async () => {
    const noCommand = runCli(root, payloadFor({ agentId: 'child-1', includeCommand: false }));
    expect(noCommand.status).toBe(0);

    const emptyOut = runCli(root, payloadFor({ agentId: 'child-1', body: '' }));
    expect(emptyOut.status).toBe(0);

    const small = runCli(root, payloadFor({ agentId: 'child-1', body: 'ok\n1 test passed' }));
    expect(small.status).toBe(0);

    expect(await fileExists(pressurePath(root))).toBe(false);
  });

  it('error/fast-path: compression disabled exits 0 with no new pressure or cache write', async () => {
    root = await makeRoot({ outputCompression: false });
    const res = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(res.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);
    expect(await fileExists(path.join(cacheDir(root), 'prompt-cache.json'))).toBe(false);
  });

  it('compatibility: Claude and omp hook-shaped child payloads reach the same accounting decision', async () => {
    // Claude shape (tool_input/tool_output/session_id/agent_id)
    const claude = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(claude.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);

    // omp shape (hook_event_name + tool_name + tool_input + tool_output + session_id)
    const ompPayload = {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'npx vitest run' },
      tool_output: { stdout: childBody(), stderr: '', exitCode: 1 },
      session_id: PARENT_SESSION,
      agent_id: 'child-1',
    };
    const omp = runCli(root, ompPayload);
    expect(omp.status).toBe(0);
    expect(await fileExists(pressurePath(root))).toBe(false);
    expect(omp.stdout).toBe(claude.stdout);
  });

  it('compatibility/safety: a child payload still compresses (no early exit that could bypass a gate)', async () => {
    // The suppression is scoped to the two pressure updates, not an early return: a child call
    // must still run compression + history + tee and emit a summary, so downstream hard-cap
    // checks and the hook chain keep their existing inputs.
    const res = runCli(root, payloadFor({ agentId: 'child-1' }));
    expect(res.status).toBe(0);
    expect(res.stdout).toContain('Recent command');
    expect(res.stdout.length).toBeGreaterThan(0);
    const history = await readHistory(root);
    expect(history.entries).toHaveLength(1);
    await expect(fs.readFile(path.join(cacheDir(root), 'compact-history.json'), 'utf8')).resolves.toContain('tool-output');
  });
});
