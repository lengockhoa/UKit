// TASK-004 (C40): record-execution.mjs — advisory dual-mode port of
// record-execution.sh (SPEC §FR-004, §8). runHook(ctx) records the same
// receipts the `.sh --record` path does; a missing/failed runtime surfaces the
// exact "runtime script failed — run: ukit install" systemMessage; a forced
// sweep failure routes through setLedgerMessageEmitter into the step's returned
// stdout, never fd 1. The .sh becomes a thin wrapper (staging + env + node).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK_SH = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'record-execution.sh');
const HOOK_MJS = path.join(REPO_ROOT, 'template_project', '.claude', 'hooks', 'record-execution.mjs');
const LEDGER_MJS = path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');
const LEDGER_DEPS = ['async-lock.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs'];
const LIVE_HOOK_MJS = path.join(REPO_ROOT, '.claude', 'hooks', 'record-execution.mjs');
const LIVE_HOOK_SH = path.join(REPO_ROOT, '.claude', 'hooks', 'record-execution.sh');
const LIVE_LEDGER_MJS = path.join(REPO_ROOT, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');

const FAILURE_MESSAGE =
  '{"systemMessage":"UKit record execution: runtime script failed — run: ukit install"}\n';

let tempRoot;
let prevSweepProbability;

function makeProjectRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-recexec-mod-'));
}

function ledgerFile(root, sessionId = 'sess-1') {
  return path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`);
}

function readReceipts(root, sessionId = 'sess-1') {
  const file = ledgerFile(root, sessionId);
  if (!fs.existsSync(file)) return [];
  const ledger = JSON.parse(fs.readFileSync(file, 'utf8'));
  return Array.isArray(ledger.receipts) ? ledger.receipts : [];
}

const stripVolatile = (receipt) => {
  const { ts, verdict, ...rest } = receipt;
  // SPEC-typed-verdicts: the verdict record carries volatile git data (headSha,
  // baseSha, patchId, ts) — parity is asserted on kind/evidence/verifier only.
  if (verdict && typeof verdict === 'object') {
    return {
      ...rest,
      verdict: { ...verdict, ts: null, headSha: null, baseSha: null, patchId: null },
    };
  }
  return rest;
};

function runSh(payload, { projectRoot, extraEnv = {} } = {}) {
  const env = {
    ...process.env,
    UKIT_LEDGER_SWEEP_PROBABILITY: '0',
    ...extraEnv,
  };
  if (projectRoot) env.CLAUDE_PROJECT_DIR = projectRoot;
  try {
    const stdout = execFileSync(HOOK_SH, [], {
      input: typeof payload === 'string' ? payload : JSON.stringify(payload),
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      env,
    });
    return { status: 0, stdout, stderr: '' };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

function runCli(payload, { projectRoot, extraEnv = {}, argv = ['--record'] } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-recexec-in-'));
  const inputFile = path.join(dir, 'in.json');
  fs.writeFileSync(inputFile, typeof payload === 'string' ? payload : JSON.stringify(payload));
  const env = {
    ...process.env,
    INPUT_FILE: inputFile,
    PROJECT_ROOT: projectRoot || '',
    UKIT_HOOK_DEADLINE_MS: '3000',
    UKIT_HARNESS: 'claude-code',
    UKIT_LEDGER_SWEEP_PROBABILITY: '0',
    ...extraEnv,
  };
  const result = spawnSync('node', [HOOK_MJS, ...argv], { encoding: 'utf8', env, timeout: 30000 });
  return {
    status: result.status,
    stdout: result.stdout || '',
    stderr: result.stderr || '',
  };
}

async function runModule(payload, { projectRoot, payloadText, env = {}, deadlineMs = 3000 } = {}) {
  const mod = await import(pathToFileURL(HOOK_MJS).href);
  return mod.runHook({
    payload,
    payloadText: payloadText !== undefined ? payloadText : JSON.stringify(payload),
    projectRoot: projectRoot || tempRoot,
    env,
    deadlineMs,
    signal: new AbortController().signal,
  });
}

const editPayload = () => ({
  hook_event_name: 'PostToolUse',
  session_id: 'sess-1',
  tool_name: 'Edit',
  tool_use_id: 'tu-edit-1',
  tool_input: { file_path: 'src/a.js' },
  tool_output: { output: 'done' },
});
const bashVerifyPayload = () => ({
  hook_event_name: 'PostToolUse',
  session_id: 'sess-1',
  tool_name: 'Bash',
  tool_use_id: 'tu-bash-1',
  tool_input: { command: 'yarn test' },
  tool_output: { output: 'pass', exitCode: 0 },
});
const bashFailPayload = () => ({
  hook_event_name: 'PostToolUse',
  session_id: 'sess-1',
  tool_name: 'Bash',
  tool_use_id: 'tu-bash-2',
  tool_input: { command: 'yarn test' },
  tool_output: { output: 'fail', exitCode: 1 },
});
const readPayload = () => ({
  hook_event_name: 'PostToolUse',
  session_id: 'sess-1',
  tool_name: 'Read',
  tool_use_id: 'tu-read-1',
  tool_input: { file_path: 'src/a.js' },
  tool_output: { output: 'ok' },
});

beforeEach(() => {
  tempRoot = makeProjectRoot();
  prevSweepProbability = process.env.UKIT_LEDGER_SWEEP_PROBABILITY;
  process.env.UKIT_LEDGER_SWEEP_PROBABILITY = '0';
});

afterEach(() => {
  if (prevSweepProbability === undefined) delete process.env.UKIT_LEDGER_SWEEP_PROBABILITY;
  else process.env.UKIT_LEDGER_SWEEP_PROBABILITY = prevSweepProbability;
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

// ---------------------------------------------------------------------------
// Case 1: runHook records the identical receipt the `.sh --record` path writes
// for the same payloads (kind/file/success/exitCode/toolName parity).
// ---------------------------------------------------------------------------
describe('record-execution.mjs — runHook receipt parity with record-execution.sh', () => {
  it('writes byte-identical receipts (minus ts) for Edit + Bash + Read payloads', async () => {
    const shRoot = makeProjectRoot();
    const modRoot = makeProjectRoot();
    try {
      for (const payload of [editPayload(), bashVerifyPayload(), bashFailPayload(), readPayload()]) {
        const shResult = runSh(payload, { projectRoot: shRoot });
        expect(shResult.status).toBe(0);
        const modResult = await runModule(payload, { projectRoot: modRoot });
        expect(modResult.code).toBe(0);
        expect(modResult.stdout).toBe('');
      }
      const shReceipts = readReceipts(shRoot).map(stripVolatile);
      const modReceipts = readReceipts(modRoot).map(stripVolatile);
      expect(modReceipts).toEqual(shReceipts);
      expect(modReceipts).toEqual([
        { kind: 'write', success: true, toolName: 'Edit', toolUseId: 'tu-edit-1', file: 'src/a.js' },
        {
          kind: 'verification', success: true, toolName: 'Bash', toolUseId: 'tu-bash-1',
          command: 'yarn test', exitCode: 0, exitProof: 'native-exit', sessionKey: 'sess-1', lightCheck: 'verifier',
          verdict: { kind: 'test-verified', evidence: 'yarn test', verifier: 'self', headSha: null, baseSha: null, patchId: null, ts: null },
        },
        {
          kind: 'verification', success: false, toolName: 'Bash', toolUseId: 'tu-bash-2',
          command: 'yarn test', exitCode: 1, sessionKey: 'sess-1', lightFailed: true,
          verdict: { kind: 'failed', evidence: 'yarn test', verifier: 'self', headSha: null, baseSha: null, patchId: null, ts: null },
        },
        { kind: 'source', success: true, toolName: 'Read', toolUseId: 'tu-read-1', file: 'src/a.js' },
      ]);
    } finally {
      fs.rmSync(shRoot, { recursive: true, force: true });
      fs.rmSync(modRoot, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Case 2: malformed/empty payloads — silent advisory pass (code 0, no output).
// ---------------------------------------------------------------------------
describe('record-execution.mjs — malformed input passes silently', () => {
  it.each([
    ['empty object', {}],
    ['non-JSON text', 'not-json{{{'],
    ['no tool name', { hook_event_name: 'PostToolUse', tool_input: {} }],
    ['untracked tool', { hook_event_name: 'PostToolUse', tool_name: 'TodoWrite', session_id: 'sess-1' }],
  ])('runHook on %s -> code 0, no stdout/stderr, no ledger', async (label, payload) => {
    const result = await runModule(payload, { projectRoot: tempRoot });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
    expect(readReceipts(tempRoot)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Case 3: ledger import/call failure -> exact .sh failure-branch message, code 0.
// ---------------------------------------------------------------------------
describe('record-execution.mjs — runtime failure is loud but advisory', () => {
  it('missing ledger module -> runtime-failed systemMessage, code 0', async () => {
    const result = await runModule(editPayload(), {
      projectRoot: tempRoot,
      env: { UKIT_EXECUTION_LEDGER_PATH: path.join(tempRoot, 'no-such-ledger.mjs') },
    });
    expect(result.code).toBe(0);
    expect(result.stdout).toBe(FAILURE_MESSAGE);
  });

  it('throwing recordExecutionReceipt -> same message, code 0', async () => {
    const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-recexec-fx-'));
    const fixture = path.join(fixtureDir, 'bad-ledger.mjs');
    fs.writeFileSync(
      fixture,
      'export function setLedgerMessageEmitter() {}\n' +
      'export async function recordExecutionReceipt() { throw new Error("ledger exploded"); }\n',
    );
    try {
      const result = await runModule(editPayload(), {
        projectRoot: tempRoot,
        env: { UKIT_EXECUTION_LEDGER_PATH: fixture },
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toBe(FAILURE_MESSAGE);
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Case 4: setLedgerMessageEmitter captures noteSweepFailure output into the
// step's returned stdout — never fd 1 — and the emitter resets in `finally`.
// ---------------------------------------------------------------------------
describe('execution-ledger.mjs — setLedgerMessageEmitter', () => {
  it('emitter receives the sweep-failure line; fd 1 stays clean; emitter resets', async () => {
    // Fresh ledger copy so the sweepFailureCount singleton starts at 0 and the
    // first noteSweepFailure always emits.
    const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ledger-fx-'));
    const ledgerCopy = path.join(fixtureDir, 'runtime', 'execution-ledger.mjs');
    copyModuleClosureSync(LEDGER_MJS, ledgerCopy);
    for (const dep of LEDGER_DEPS) {
      fs.copyFileSync(
        path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', dep),
        path.join(fixtureDir, dep),
      );
    }
    try {
      const ledger = await import(pathToFileURL(ledgerCopy).href);
      expect(typeof ledger.setLedgerMessageEmitter).toBe('function');

      const captured = [];
      ledger.setLedgerMessageEmitter((line) => captured.push(line));
      ledger.noteSweepFailure(new Error('EACCES denied'));
      expect(captured).toHaveLength(1);
      expect(JSON.parse(captured[0]).systemMessage).toContain('dir sweep failed');
      expect(JSON.parse(captured[0]).systemMessage).toContain('EACCES denied');

      ledger.setLedgerMessageEmitter(null);
      expect(captured).toHaveLength(1);
      ledger.noteSweepFailure(new Error('after reset'));
      expect(captured).toHaveLength(1); // fell back to fd 1, emitter untouched
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });

  it('runHook routes a forced sweep failure into returned stdout and resets the emitter', async () => {
    const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ledger-fx2-'));
    const ledgerCopy = path.join(fixtureDir, 'runtime', 'execution-ledger.mjs');
    copyModuleClosureSync(LEDGER_MJS, ledgerCopy);
    for (const dep of LEDGER_DEPS) {
      fs.copyFileSync(
        path.join(REPO_ROOT, 'template_project', '.claude', 'ukit', 'runtime', dep),
        path.join(fixtureDir, dep),
      );
    }
    // Fixture ledger: re-export the real emitter + a receipt fn that forces a
    // sweep failure (the real noteSweepFailure path, exercised in-proc).
    const shim = path.join(fixtureDir, 'shim-ledger.mjs');
    fs.writeFileSync(
      shim,
      `export { setLedgerMessageEmitter } from ${JSON.stringify(pathToFileURL(ledgerCopy).href)};\n` +
      `import { noteSweepFailure } from ${JSON.stringify(pathToFileURL(ledgerCopy).href)};\n` +
      'export async function recordExecutionReceipt() { noteSweepFailure(new Error("forced sweep")); return { rejected: true }; }\n',
    );
    try {
      const result = await runModule(editPayload(), {
        projectRoot: tempRoot,
        env: { UKIT_EXECUTION_LEDGER_PATH: shim },
      });
      expect(result.code).toBe(0);
      expect(result.stdout).toContain('"systemMessage"');
      expect(result.stdout).toContain('dir sweep failed');
      expect(result.stdout).toContain('forced sweep');

      // The emitter still functions post-run for a fresh setter (the runHook
      // `finally` cleared its own, and noteSweepFailure's C22 rate limit emits
      // again at failure #25 — walk the counter there).
      const ledger = await import(pathToFileURL(ledgerCopy).href);
      const captured = [];
      ledger.setLedgerMessageEmitter((line) => captured.push(line));
      for (let i = 0; i < 30 && captured.length === 0; i += 1) {
        ledger.noteSweepFailure(new Error('post-run'));
      }
      expect(captured).toHaveLength(1);
      expect(captured[0]).toContain('dir sweep failed');
      ledger.setLedgerMessageEmitter(null);
    } finally {
      fs.rmSync(fixtureDir, { recursive: true, force: true });
    }
  });
});

// ---------------------------------------------------------------------------
// Case 5: thin .sh wrapper still records through the .mjs CLI contract.
// ---------------------------------------------------------------------------
describe('record-execution.sh — thin wrapper preserves the direct contract', () => {
  it('writes the receipt via the .mjs CLI and stays advisory (exit 0)', () => {
    const result = runSh(editPayload(), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(readReceipts(tempRoot).map(stripVolatile)).toEqual([
      { kind: 'write', success: true, toolName: 'Edit', toolUseId: 'tu-edit-1', file: 'src/a.js' },
    ]);
  });

  it('.mjs CLI reads INPUT_FILE directly (the env the wrapper exports)', () => {
    const result = runCli(readPayload(), { projectRoot: tempRoot });
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(readReceipts(tempRoot).map(stripVolatile)).toEqual([
      { kind: 'source', success: true, toolName: 'Read', toolUseId: 'tu-read-1', file: 'src/a.js' },
    ]);
  });
});

// ---------------------------------------------------------------------------
// TASK-005 (FR-005): completion receipts emit `outcome.observed` records —
// case 2 (record shape) and case 3 (enforcement per engine/env).
// ---------------------------------------------------------------------------
function outcomeRecords(root) {
  const file = path.join(root, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line))
    .filter((record) => record.semantic_name === 'outcome.observed');
}

describe('record-execution.mjs — outcome.observed emission (TASK-005)', () => {
  it('case 2: a committed write receipt emits a full OutcomeRecord payload', async () => {
    const result = await runModule(editPayload(), { projectRoot: tempRoot });
    expect(result.code).toBe(0);

    const records = outcomeRecords(tempRoot);
    expect(records.length).toBe(1);
    const [record] = records;
    for (const field of [
      'outcomeId', 'runId', 'routeFingerprint', 'ledgerKey',
      'verdict', 'evidenceIds', 'cost', 'enforcement', 'ts',
    ]) {
      expect(record.payload, `missing payload.${field}`).toHaveProperty(field);
    }
    expect(record.payload.outcomeId).toMatch(/^oc-/);
    expect(record.payload.runId).toBe('run-sess-1');
    expect(record.payload.verdict).toBe('VERIFIED');
    expect(record.payload.enforcement).toBe('enforced');
    expect(record.payload.ledgerKey).toBe('sess-sess-1');
    expect(record.payload.request_key).toMatch(/^session-boot-[0-9a-f]{24}$/);
    expect(record.payload.source).toBe('receipt-write');
  });

  it('case 3: engine=codex via UKIT_HARNESS stamps enforcement: advisory; claude-code stays enforced', async () => {
    const codexRoot = makeProjectRoot();
    const enforcedRoot = makeProjectRoot();
    try {
      await runModule(editPayload(), { projectRoot: codexRoot, env: { UKIT_HARNESS: 'codex' } });
      await runModule(editPayload(), { projectRoot: enforcedRoot, env: { UKIT_HARNESS: 'claude-code' } });

      const [codexRecord] = outcomeRecords(codexRoot);
      const [enforcedRecord] = outcomeRecords(enforcedRoot);
      expect(codexRecord.payload.enforcement).toBe('advisory');
      expect(enforcedRecord.payload.enforcement).toBe('enforced');
    } finally {
      fs.rmSync(codexRoot, { recursive: true, force: true });
      fs.rmSync(enforcedRoot, { recursive: true, force: true });
    }
  });

  it('a failed verification receipt emits verdict FAILED instead of VERIFIED', async () => {
    const result = await runModule(bashFailPayload(), { projectRoot: tempRoot });
    expect(result.code).toBe(0);
    const records = outcomeRecords(tempRoot);
    expect(records.length).toBe(1);
    expect(records[0].payload.verdict).toBe('FAILED');
    expect(records[0].payload.source).toBe('receipt-verification');
  });

  it('non-terminal source receipts emit no outcome record', async () => {
    const result = await runModule(readPayload(), { projectRoot: tempRoot });
    expect(result.code).toBe(0);
    expect(outcomeRecords(tempRoot)).toEqual([]);
  });

  it('emission is fire-and-forget: an unwritable observability root still records the receipt', async () => {
    // An unwritable (file-in-place-of-dir) observability root makes every emit
    // fail; the receipt path must still commit and return code 0.
    const broken = path.join(tempRoot, '.ukit', 'storage');
    fs.mkdirSync(broken, { recursive: true });
    fs.writeFileSync(path.join(broken, 'observability'), 'not-a-dir');
    const result = await runModule(editPayload(), { projectRoot: tempRoot });
    expect(result.code).toBe(0);
    expect(readReceipts(tempRoot).length).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Mirror parity: installed .claude/ copies are byte-identical to template_project/.
// ---------------------------------------------------------------------------
describe('.claude mirrors are byte-identical to templates', () => {
  it.each([
    ['record-execution.mjs', HOOK_MJS, LIVE_HOOK_MJS],
    ['record-execution.sh', HOOK_SH, LIVE_HOOK_SH],
    ['execution-ledger.mjs', LEDGER_MJS, LIVE_LEDGER_MJS],
  ])('%s', (label, templatePath, livePath) => {
    expect(fs.existsSync(livePath), `${label} live mirror missing`).toBe(true);
    expect(fs.readFileSync(livePath, 'utf8')).toBe(fs.readFileSync(templatePath, 'utf8'));
  });
});
