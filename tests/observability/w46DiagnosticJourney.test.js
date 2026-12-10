// V5-19 wave-4: route/ledger correlation into compact events, and the operator timeline journey.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { adaptRouteOutcomes } from '../../src/core/observability/adapters/routeAdapter.js';
import { buildTimeline, renderTimeline } from '../../src/core/observability/support/timeline.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46j-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const tmp = () => { const d = path.join(base, `p${n++}`); fs.mkdirSync(d, { recursive: true }); return d; };
const latDir = (root) => path.join(root, '.ukit/storage/cache/hook-latency');
const writeRows = (root, session, rows) => {
  fs.mkdirSync(latDir(root), { recursive: true });
  fs.writeFileSync(path.join(latDir(root), `${session}.jsonl`), rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
};
const row = (o = {}) => ({ v: 1, ts: 1000, hook: 'a.mjs', hookEvent: 'PreToolUse', elapsedMs: 5, outcome: 'ok', traceId: 'trace-1', spanId: 'span-1', goalId: 'G-1', missionId: 'M-1', ...o });
const FIXED = { bootId: 'boot-w46', clock: () => '2026-01-01T00:00:00.000Z' };
const cli = (cwd, args) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'bin/ukit'), 'telemetry', 'timeline', ...args], { cwd, encoding: 'utf8', timeout: 30000, env: { ...process.env, UKIT_TELEMETRY: '0' } });
  return { code: r.status, out: r.stdout, err: r.stderr };
};

describe('V5-19 route and ledger correlation', () => {
  // V5-19 #61 #76 an audit row with no ledger evidence is only a start, never a fabricated outcome, and is marked incomplete
  it('an audit only row becomes execution.started with telemetry_complete false', () => {
    const [rec] = adaptRouteOutcomes([{ audit: { requestKey: 'rk-1', taskType: 'bug-fix', executionMode: 'direct', ts: 1000 } }], FIXED);
    expect(rec.semantic_name).toBe('execution.started');
    expect(rec.payload).toMatchObject({ request_key: 'rk-1', task_type: 'bug-fix', write_succeeded: false, telemetry_complete: false });
  });

  // V5-19 #61 #73 a joined audit plus ledger row is complete and its outcome comes from the ledger owner
  it('a joined row with a successful write is execution.completed and telemetry_complete true', () => {
    const [rec] = adaptRouteOutcomes([{ audit: { requestKey: 'rk-2' }, ledger: { requestKey: 'rk-2', writeAttempted: true, writeSucceeded: true } }], FIXED);
    expect(rec.semantic_name).toBe('execution.completed');
    expect(rec.payload.telemetry_complete).toBe(true);
  });

  // V5-19 #69 #108 receipt references come from the ledger receipts only, by id, capped and without content
  it('receipt_refs list only ids from ledger receipts and skip entries without an id', () => {
    const [rec] = adaptRouteOutcomes([{ audit: { requestKey: 'rk-3' }, ledger: { requestKey: 'rk-3', receipts: [{ receiptId: 'rc-1', body: 'raw output' }, { id: 'rc-2' }, { other: 1 }] } }], FIXED);
    expect(rec.payload.receipt_refs).toEqual(['rc-1', 'rc-2']);
    expect(JSON.stringify(rec)).not.toContain('raw output');
  });

  // V5-19 #75 #78 a rescue mode is a blocked state while a failed write is a failure: two distinct observable outcomes
  it('rescue mode maps to execution.blocked and a failed write maps to execution.failed', () => {
    const recs = adaptRouteOutcomes([
      { audit: { requestKey: 'rk-4', rescueMode: 'loop-guard' }, ledger: { requestKey: 'rk-4' } },
      { audit: { requestKey: 'rk-5' }, ledger: { requestKey: 'rk-5', writeAttempted: true, writeSucceeded: false } },
    ], FIXED);
    expect(recs.map((r) => [r.payload.request_key, r.semantic_name])).toEqual([['rk-4', 'execution.blocked'], ['rk-5', 'execution.failed']]);
    expect(recs[0].payload.rescue_mode).toBe('loop-guard');
  });

  // V5-19 #69 #100 the adapter stamps its own writer identity by default and keeps one boot and an increasing sequence
  it('records default to writer adapter-route with one boot id and increasing sequence', () => {
    const recs = adaptRouteOutcomes([{ audit: { requestKey: 'a' } }, { audit: { requestKey: 'b' } }], FIXED);
    expect(recs.map((r) => [r.writer_id, r.boot_id, r.sequence])).toEqual([['adapter-route', 'boot-w46', 1], ['adapter-route', 'boot-w46', 2]]);
    expect(adaptRouteOutcomes([{ audit: { requestKey: 'a' } }], { ...FIXED, writerId: 'ingest-routes' })[0].writer_id).toBe('ingest-routes');
  });

  // V5-19 #82 #91 the event time is the audit trigger time, and the injected clock is used only when no time exists
  it('wall time is the audit ts and falls back to the clock only without any time', () => {
    const [withTs, noTs] = adaptRouteOutcomes([{ audit: { requestKey: 'a', ts: 1000 } }, { audit: { requestKey: 'b' } }], FIXED);
    expect(withTs.wall_time_utc).toBe('1970-01-01T00:00:01.000Z');
    expect(noTs.wall_time_utc).toBe('2026-01-01T00:00:00.000Z');
  });

  // V5-19 #95 #101 model usage the host never reported stays UNKNOWN and incomplete, an estimate is labelled ESTIMATED
  it('unknown model usage is null UNKNOWN while an estimate keeps the ESTIMATED source', () => {
    const recs = adaptRouteOutcomes([
      { audit: { requestKey: 'm1' }, ledger: { requestKey: 'm1', model: { status: 'ok' } } },
      { audit: { requestKey: 'm2' }, ledger: { requestKey: 'm2', model: { usage: { estimatedTokens: 50 } } } },
    ], FIXED).filter((r) => r.semantic_name.startsWith('model.'));
    expect(recs[0].payload).toMatchObject({ resource: { value: null, source: 'UNKNOWN' }, telemetry_complete: false });
    expect(recs[1].payload).toMatchObject({ resource: { value: 50, source: 'ESTIMATED' }, telemetry_complete: true });
  });

  // V5-19 #88 #110 rows without a request key or of the wrong shape are dropped, and a non array input yields nothing
  it('rows without a request key are skipped and non array input returns an empty list', () => {
    expect(adaptRouteOutcomes([null, 7, { audit: {} }, { audit: { requestKey: 'ok' } }], FIXED).map((r) => r.payload.request_key)).toEqual(['ok']);
    expect(adaptRouteOutcomes('rows', FIXED)).toEqual([]);
  });

  // V5-19 #74 #80 flat owner rows with the same field names are accepted like joined pairs
  it('a flat owner row is adapted the same as a joined pair', () => {
    const [flat] = adaptRouteOutcomes([{ requestKey: 'f1', taskType: 't', writeAttempted: true, writeSucceeded: true }], FIXED);
    expect(flat).toMatchObject({ semantic_name: 'execution.completed', payload: { request_key: 'f1', task_type: 't', write_succeeded: true } });
  });

  // V5-19 #117 the adapter is read only: the owner rows are not mutated
  it('adapting does not mutate the input rows', () => {
    const rows = [{ audit: { requestKey: 'x', ts: 5 }, ledger: { requestKey: 'x', receipts: [{ id: 'r' }] } }];
    const snap = JSON.stringify(rows);
    adaptRouteOutcomes(rows, FIXED);
    expect(JSON.stringify(rows)).toBe(snap);
  });
});

describe('V5-19 diagnostic journey through the timeline', () => {
  // V5-19 #202 #204 #212 rows without a trace id are grouped per session instead of merged into another task
  it('untraced rows group as untraced per session and stay separate from traced work', () => {
    const root = tmp();
    writeRows(root, 'sA', [{ v: 1, ts: 1, hook: 'x.mjs', elapsedMs: 3, outcome: 'ok' }]);
    writeRows(root, 'sB', [{ v: 1, ts: 2, hook: 'y.mjs', elapsedMs: 3, outcome: 'ok' }, row({ ts: 3 })]);
    const ids = buildTimeline({ projectRoot: root }).traces.map((t) => t.traceId).sort();
    expect(ids).toEqual(['trace-1', 'untraced:sA', 'untraced:sB']);
  });

  // V5-19 #203 #213 the digest is bounded by limit and names how many older traces were omitted
  it('limit keeps the newest traces and the rendered digest says how many were omitted', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ traceId: 't-a', ts: 10 }), row({ traceId: 't-b', ts: 20, spanId: 's2' }), row({ traceId: 't-c', ts: 30, spanId: 's3' })]);
    const tl = buildTimeline({ projectRoot: root, limit: 1 });
    expect(tl.traces.map((t) => t.traceId)).toEqual(['t-c']);
    expect(tl.tracesTotal).toBe(3);
    expect(renderTimeline(tl)).toContain('(2 older trace(s) omitted; use --limit)');
  });

  // V5-19 #217 #95 a trace with only chain or work rows has no measured step and renders no_data, never 0
  it('a trace without measured hook steps renders no_data for p50, p95 and total', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ hook: 'hook-chain-runner', elapsedMs: 40 }), row({ hook: 'dispatch:code-reviewer', spanId: 's2', ts: 1001, elapsedMs: 900 })]);
    const tl = buildTimeline({ projectRoot: root });
    expect(tl.traces[0].summary).toMatchObject({ hooks: 2, stepP50Ms: null, stepP95Ms: null, totalStepMs: null });
    expect(renderTimeline(tl)).toContain('step p50=no_data p95=no_data total=no_data');
  });

  // V5-19 #207 #210 a torn log line is skipped and the remaining rows still form the timeline
  it('a torn jsonl line is skipped while valid rows remain', () => {
    const root = tmp();
    fs.mkdirSync(latDir(root), { recursive: true });
    fs.writeFileSync(path.join(latDir(root), 's1.jsonl'), `${JSON.stringify(row())}\n{"v":1,"ts":\n${JSON.stringify(row({ spanId: 's2', ts: 1002 }))}\n`);
    expect(buildTimeline({ projectRoot: root }).traces[0].hooks.map((h) => h.spanId)).toEqual(['span-1', 's2']);
  });

  // V5-19 #215 #218 the session filter binds the digest to one session only
  it('the session filter returns only traces recorded in that session', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ traceId: 't-1' })]);
    writeRows(root, 's2', [row({ traceId: 't-2' })]);
    expect(buildTimeline({ projectRoot: root, session: 's2' }).traces.map((t) => t.traceId)).toEqual(['t-2']);
  });
});

describe('V5-19 installed timeline command', () => {
  // V5-19 #203 #109 the operator command prints the json digest from the project hook latency rows
  it('ukit telemetry timeline --json prints the trace with its goal for the cwd project', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ traceId: 'trace-cli', goalId: 'G-cli' })]);
    const r = cli(root, ['--json']);
    expect(r.code).toBe(0);
    const j = JSON.parse(r.out);
    expect(j.tracesTotal).toBe(1);
    expect(j.traces[0]).toMatchObject({ traceId: 'trace-cli', goalId: 'G-cli', session: 's1' });
  });

  // V5-19 #210 #88 an unknown flag keeps usage failure semantics with exit 1 and no digest
  it('an unknown flag exits 1 and names the flag', () => {
    const r = cli(tmp(), ['--bogus']);
    expect(r.code).toBe(1);
    expect(r.err).toContain('Unknown telemetry flag(s): --bogus');
  });

  // V5-19 #203 #213 the trace option filters the rendered text digest
  it('the --trace option renders only the requested trace', () => {
    const root = tmp();
    writeRows(root, 's1', [row({ traceId: 'keep-me' }), row({ traceId: 'drop-me', spanId: 'z', ts: 2000 })]);
    const r = cli(root, ['--trace', 'keep-me']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('## trace keep-me');
    expect(r.out).not.toContain('drop-me');
  });

  // V5-19 #217 with no rows the command says so plainly instead of printing an empty success
  it('an empty project prints that no hook latency rows were found', () => {
    const r = cli(tmp(), []);
    expect(r.code).toBe(0);
    expect(r.out).toContain('timeline: no hook latency rows found');
  });
});
