#!/usr/bin/env node
// C97-014 disposable baseline probe: reproduce parent compact-pressure increments
// for child-fresh / child-cache / main-fresh / main-cache payloads against a
// given output-compression.mjs. No provider/transcript access; temp roots removed.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const SCRIPT = process.argv[2];
if (!SCRIPT) { console.error('usage: probe.mjs <output-compression.mjs>'); process.exit(2); }

const PARENT_SESSION = 'parent-session-1';
const PAD = '\n' + Array.from({ length: 200 }, () => 'total 9999').join('\n');
const FAIL_PAD = '\n' + Array.from({ length: 200 }, () => 'FAIL tests/a.test.js').join('\n');

function payload({ agent = null, cmd = 'npx vitest run', body }) {
  const out = {
    tool_input: { command: cmd },
    tool_output: { stdout: body, stderr: '', exitCode: 1 },
    session_id: PARENT_SESSION,
  };
  if (agent === 'id') out.agent_id = 'child-1';
  if (agent === 'type') out.agent_type = 'feature-implementer';
  return JSON.stringify(out);
}

async function makeRoot({ promptCache = true } = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-014-probe-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
  await fs.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({
    compact: { enabled: true },
    tokenPipeline: { inputCompression: true, outputCompression: true, promptCache, outputMaxTokens: 180, outputMaxLines: 10 },
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
  }, null, 2) + '\n', 'utf8');
  return root;
}

function run(root, input) {
  const res = spawnSync('node', [SCRIPT], {
    cwd: root,
    input,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    encoding: 'utf8',
  });
  return { status: res.status, stdout: res.stdout, stderr: res.stderr };
}

async function readParent(root) {
  try {
    const doc = JSON.parse(await fs.readFile(
      path.join(root, '.ukit', 'storage', 'cache', 'compact-pressure.json'), 'utf8'));
    const rec = doc?.sessions?.[PARENT_SESSION] ?? null;
    return { present: true, sessionTokens: rec?.sessionTokens ?? null, recentOutputs: rec?.recentOutputs?.length ?? 0 };
  } catch {
    return { present: false, sessionTokens: null, recentOutputs: 0 };
  }
}

async function scenario(label, { agent, body, cmd, repeat = false, promptCache = true }) {
  const root = await makeRoot({ promptCache });
  const input = payload({ agent, body, cmd });
  const first = run(root, input);
  const afterFirst = await readParent(root);
  let afterSecond = null;
  if (repeat) {
    await new Promise((r) => setTimeout(r, 25));
    run(root, input);
    afterSecond = await readParent(root);
  }
  await fs.rm(root, { recursive: true, force: true });
  return { label, exitCode: first.status, stdoutBytes: Buffer.byteLength(first.stdout, 'utf8'), afterFirst, afterSecond };
}

const BODY = FAIL_PAD + PAD;
const results = [];
results.push(await scenario('child-fresh (agent_id)', { agent: 'id', body: BODY }));
results.push(await scenario('child-cache-hit (agent_id, promptCache on; 2nd run hits prompt-cache branch)', { agent: 'id', body: BODY, repeat: true, promptCache: true }));
results.push(await scenario('child-history-reuse (agent_id, promptCache off; 2nd run hits history branch)', { agent: 'id', body: BODY, repeat: true, promptCache: false }));
results.push(await scenario('child-type (agent_type)', { agent: 'type', body: BODY }));
results.push(await scenario('main-fresh (no marker)', { agent: null, body: BODY }));
results.push(await scenario('main-cache-hit (no marker, promptCache on; 2nd run hits prompt-cache branch)', { agent: null, body: BODY, repeat: true, promptCache: true }));

console.log(JSON.stringify({ script: SCRIPT, parentSession: PARENT_SESSION, results }, null, 2));
