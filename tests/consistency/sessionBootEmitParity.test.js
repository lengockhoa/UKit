import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-003 parity gate: the installed runtime mirror
// (.claude/ukit/runtime/observability-emit.mjs) cannot import package source,
// so it is a deliberate mirror of src/core/observability/emit/sessionBoot.js.
// Both implementations must produce the SAME record shape — run both against
// deterministic inputs and compare the persisted lines with only the volatile
// ids normalized out.

import * as SRC from '../../src/core/observability/emit/sessionBoot.js';
import * as MIRROR from '../../template_project/.claude/ukit/runtime/observability-emit.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIVE_RT = path.join(ROOT, '.claude', 'ukit', 'runtime');
const TEMPLATE_RT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime');

const tmpRoots = [];
function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-emit-parity-'));
  tmpRoots.push(dir);
  return dir;
}
afterEach(() => {
  while (tmpRoots.length) fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
});

function readRecords(root) {
  const file = path.join(root, '.ukit', 'storage', 'observability', 'segments', 'active.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => JSON.parse(line));
}

// Everything a fresh recorder/boot stamps per-process or per-record —
// compared by shape, never by value.
const VOLATILE_KEYS = new Set([
  'record_id',
  'boot_id',
  'writer_id',
  'trace_id',
  'span_id',
  'execution_id',
  'project_ref',
  'wall_time_utc',
  'monotonic_ns',
]);

function normalize(record) {
  const out = {};
  for (const [key, value] of Object.entries(record)) {
    if (!VOLATILE_KEYS.has(key)) out[key] = value;
  }
  // request_key derives from the project root, so the two roots used here
  // produce different values — the derivation contract is asserted on the
  // exported helper below, the regex pins the key's shape in the payload.
  if (out.payload && typeof out.payload === 'object') {
    out.payload = { ...out.payload };
    delete out.payload.request_key;
  }
  return out;
}

describe('shared derivation constants', () => {
  it('sessionBootRequestKey is identical on both implementations', () => {
    const args = { projectRoot: '/tmp/proj-x', sessionId: 'sess-42' };
    expect(MIRROR.sessionBootRequestKey(args)).toBe(SRC.sessionBootRequestKey(args));
    expect(MIRROR.sessionBootRequestKey(args)).toMatch(/^session-boot-[0-9a-f]{24}$/);
  });
});

describe('sessionBoot canonical ↔ mirror parity (FR-003)', () => {
  const deps = {
    nowMs: 1_700_000_000_000,
    nowNs: 1_234_567_890_000,
    iso: '2026-09-27T00:00:00.000Z',
  };

  it('emitSessionBoot writes the same record shape on both implementations', async () => {
    const srcRoot = tmp();
    const mirrorRoot = tmp();
    const srcResult = await SRC.emitSessionBoot({
      projectRoot: srcRoot,
      engine: 'claude-code',
      sessionId: 'sess-parity',
      deps,
    });
    const mirrorResult = await MIRROR.emitSessionBoot({
      projectRoot: mirrorRoot,
      engine: 'claude-code',
      sessionId: 'sess-parity',
      deps,
    });
    expect(srcResult.status).toBe('written');
    expect(mirrorResult.status).toBe('written');
    const [srcRecord] = readRecords(srcRoot);
    const [mirrorRecord] = readRecords(mirrorRoot);
    expect(srcRecord).toBeTruthy();
    expect(mirrorRecord).toBeTruthy();
    expect(normalize(srcRecord)).toEqual(normalize(mirrorRecord));

    // Volatile fields still carry the same SHAPE on both sides.
    for (const key of VOLATILE_KEYS) {
      expect(typeof srcRecord[key], key).toBe(typeof mirrorRecord[key]);
    }
    // request_key is derived from the project root, so both own roots differ —
    // assert the same key scheme landed, not a shared value.
    expect(srcRecord.payload.request_key).toMatch(/^session-boot-[0-9a-f]{24}$/);
    expect(mirrorRecord.payload.request_key).toMatch(/^session-boot-[0-9a-f]{24}$/);
  });

  it('emitOutcomeObserved writes the same record shape on both implementations', async () => {
    const srcRoot = tmp();
    const mirrorRoot = tmp();
    const record = {
      session_id: 'sess-outcome',
      execution_id: 'exec-fixed',
      payload: { request_key: 'route-xyz', verdict: 'accepted', enforcement: 'enforced' },
    };
    const srcResult = await SRC.emitOutcomeObserved({ projectRoot: srcRoot, record, deps });
    const mirrorResult = await MIRROR.emitOutcomeObserved({ projectRoot: mirrorRoot, record, deps });
    expect(srcResult.status).toBe('written');
    expect(mirrorResult.status).toBe('written');
    const [srcRecord] = readRecords(srcRoot);
    const [mirrorRecord] = readRecords(mirrorRoot);
    expect(normalize(srcRecord)).toEqual(normalize(mirrorRecord));
    expect(srcRecord.execution_id).toBe('exec-fixed');
    expect(mirrorRecord.execution_id).toBe('exec-fixed');
  });

  it('denied payload fields are dropped identically on both implementations', async () => {
    const srcRoot = tmp();
    const mirrorRoot = tmp();
    const record = {
      payload: { request_key: 'route-deny', prompt: 'DROP-ME', url: 'https://x.example/y' },
    };
    await SRC.emitOutcomeObserved({ projectRoot: srcRoot, record, deps });
    await MIRROR.emitOutcomeObserved({ projectRoot: mirrorRoot, record, deps });
    const [srcRecord] = readRecords(srcRoot);
    const [mirrorRecord] = readRecords(mirrorRoot);
    expect(normalize(srcRecord)).toEqual(normalize(mirrorRecord));
    expect(srcRecord.payload.prompt).toBeUndefined();
    expect(srcRecord.payload.url).toBeUndefined();
  });
});

describe('dev mirror byte parity', () => {
  // `.claude/` is gitignored install output: absent on a fresh checkout, so
  // the byte-parity check applies whenever the live dev mirror exists (same
  // convention as projectImportantRuntimeParity's live-present lane).
  const livePresent = fs.existsSync(LIVE_RT);
  const name = 'observability-emit.mjs';
  it(`.claude/ukit/runtime/${name} is byte-identical to the template`, (ctx) => {
    if (!livePresent) ctx.skip();
    const live = path.join(LIVE_RT, name);
    expect(fs.existsSync(live), `live dev mirror missing: ${live}`).toBe(true);
    expect(fs.readFileSync(live)).toEqual(fs.readFileSync(path.join(TEMPLATE_RT, name)));
  });
});
