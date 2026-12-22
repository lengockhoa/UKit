#!/usr/bin/env node
// V5-17 #405: time-to-diagnosis of a wrong memory recall, `recall --explain` vs the pre-existing
// tooling (search + expand + export / records.json). Disposable fixture project, isolated HOME,
// real `node bin/ukit memory ...` child processes.
//
//   node scripts/bench/memory-diagnosis.mjs [--runs 5] [--out <file>]
//
// Measured per run and path: CLI invocations, bytes of stdout+stderr a diagnostician must read,
// wall time, and whether each root cause is NAMED in that output (machine-checked: record id AND
// the reason). Human time-to-diagnosis is not measurable here and is recorded as UNKNOWN.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord } from '../../src/core/memory/storeV2.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN = path.join(REPO, 'bin', 'ukit');
const QUERY = 'payments retry policy';
const CURRENT_TASK = 'task-A';

export function buildFixture() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mem-diag-')));
  const home = path.join(base, 'home');
  const root = path.join(base, 'app');
  fs.mkdirSync(home);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'app' }));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({
    version: '1.4.0', agent: 'claude-code',
    memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
    tokenPipeline: { inputCompression: false, outputCompression: false, promptCache: false },
  }));
  return { base, home, root, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

// Wrong-recall situation: an agent in task-A acted on "linear backoff" (a record that was
// superseded) and on "retry limit nine" (a record that belongs to task-B).
export async function seedFixture(fx) {
  const { projectId } = await resolveProjectIdentity(fx.root, { homeDir: fx.home });
  const add = (text, extra = {}) => addRecord(fx.root, {
    type: 'project_rule', scope: 'repo', text, createdBy: 'bench', projectId, ...extra,
  }, { homeDir: fx.home });
  const stale = await add('payments retry policy uses linear backoff');
  const current = await add('payments retry policy uses exponential backoff', { supersedes: [stale.id] });
  const otherTask = await add('payments retry policy limit is nine for the ledger migration', {
    scope: 'task', meta: { taskId: 'task-B' },
  });
  for (const t of ['billing invoices are generated nightly', 'payments webhook signatures use hmac sha256', 'retry budget dashboards live in grafana']) await add(t);
  return { staleId: stale.id, currentId: current.id, otherTaskId: otherTask.id };
}

function runCli(fx, args) {
  const t0 = process.hrtime.bigint();
  const res = spawnSync(process.execPath, [BIN, 'memory', ...args], {
    cwd: fx.root, encoding: 'utf8', timeout: 60000,
    env: { ...process.env, HOME: fx.home, USERPROFILE: fx.home, CODEX_HOME: path.join(fx.home, '.codex'), UKIT_NO_UPDATE_CHECK: '1' },
  });
  const wallMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const output = `${res.stdout ?? ''}${res.stderr ?? ''}`;
  return { args, status: res.status, output, bytes: Buffer.byteLength(output), wallMs };
}

const near = (text, id, re) => text.split('\n').some((l) => l.includes(id) && re.test(l));

// Root cause "named" = the record id appears together with the reason on one output line.
// `outOfScopeReasonOnly` = the reason is reported (e.g. a count) but no record id is attached.
function checkNamed(text, ids) {
  const outOfScope = near(text, ids.otherTaskId, /task-?mismatch|out[- ]of[- ]scope/i);
  return {
    superseded: near(text, ids.staleId, /superseded/i) && text.includes(ids.currentId),
    outOfScope,
    outOfScopeReasonOnly: !outOfScope && /task-mismatch/.test(text),
  };
}

// records.json read directly: the only place the pre-existing path exposes the raw fields.
function recordsJsonNamed(recordsText, ids) {
  let list = [];
  try {
    const data = JSON.parse(recordsText);
    list = Array.isArray(data) ? data : data.records ?? [];
  } catch { /* unparsable file names nothing */ }
  const byId = new Map(list.map((r) => [r.id, r]));
  const stale = byId.get(ids.staleId);
  const other = byId.get(ids.otherTaskId);
  return {
    superseded: Boolean(stale && stale.superseded_by === ids.currentId),
    outOfScope: Boolean(other && other.scope === 'task' && other.meta?.taskId && other.meta.taskId !== CURRENT_TASK),
    outOfScopeReasonOnly: false,
  };
}

export async function measureOnce(fx, ids) {
  const sum = (calls) => ({
    cliInvocations: calls.length,
    bytesRead: calls.reduce((n, c) => n + c.bytes, 0),
    wallMs: Number(calls.reduce((n, c) => n + c.wallMs, 0).toFixed(1)),
    allExit0: calls.every((c) => c.status === 0),
  });
  const anyOf = (a, b2) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] || b2[k]]));

  const explainCall = runCli(fx, ['recall', '--explain', '--task', CURRENT_TASK, ...QUERY.split(' ')]);
  const explain = { ...sum([explainCall]), named: checkNamed(explainCall.output, ids) };

  // Pre-existing path: search, expand each returned id, export, then read records.json.
  const search = runCli(fx, ['search', ...QUERY.split(' ')]);
  const found = [...new Set(search.output.match(/mem_[0-9a-f]{12}/g) ?? [])];
  const expands = found.map((id) => runCli(fx, ['expand', id]));
  const exp = runCli(fx, ['export']);
  const calls = [search, ...expands, exp];
  const cliNamed = checkNamed(calls.map((c) => c.output).join('\n'), ids);
  const t0 = process.hrtime.bigint();
  const recordsText = fs.readFileSync(path.join(fx.root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), 'utf8');
  const fileReadMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const fileNamed = recordsJsonNamed(recordsText, ids);
  const base = sum(calls);
  const preExisting = {
    ...base,
    // records.json is a manual file read (not a CLI call): counted as one extra step and its bytes.
    manualFileReads: 1,
    bytesReadWithRecordsJson: base.bytesRead + Buffer.byteLength(recordsText),
    wallMsWithRecordsJson: Number((base.wallMs + fileReadMs).toFixed(1)),
    searchReturnedIds: found.length,
    namedByCliOnly: cliNamed,
    named: anyOf(cliNamed, fileNamed),
  };
  return { explain, preExisting };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Number(((s[m - 1] + s[m]) / 2).toFixed(1));
};

export async function runBench({ runs = 5 } = {}) {
  const fx = buildFixture();
  try {
    const ids = await seedFixture(fx);
    const rows = [];
    for (let i = 1; i <= runs; i++) rows.push({ run: i, ...(await measureOnce(fx, ids)) });
    const med = (path_) => ({
      cliInvocations: median(rows.map((r) => r[path_].cliInvocations)),
      bytesRead: median(rows.map((r) => r[path_].bytesRead)),
      wallMs: median(rows.map((r) => r[path_].wallMs)),
      ...(path_ === 'preExisting' ? {
        bytesReadWithRecordsJson: median(rows.map((r) => r[path_].bytesReadWithRecordsJson)),
        wallMsWithRecordsJson: median(rows.map((r) => r[path_].wallMsWithRecordsJson)),
      } : {}),
    });
    const all = (path_, k, key = 'named') => rows.every((r) => r[path_][key][k]);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    return {
      bench: 'memory-diagnosis', date: new Date().toISOString().slice(0, 10),
      platform: `${process.platform}-${process.arch}`, node: process.version, ukitVersion: pkg.version,
      query: QUERY, currentTask: CURRENT_TASK, runs,
      fixture: { records: 6, rootCauses: ['stale record superseded by a newer one', 'task-B record outside task-A scope'] },
      humanTimeToDiagnosis: 'UNKNOWN',
      note: 'wallMs/bytes are machine measures of the tool path; human reading time is not measured and not estimated.',
      perRun: rows,
      medians: { explain: med('explain'), preExisting: med('preExisting') },
      rootCauseNamedInAllRuns: {
        explain: { superseded: all('explain', 'superseded'), outOfScope: all('explain', 'outOfScope'), outOfScopeReasonOnly: all('explain', 'outOfScopeReasonOnly') },
        preExistingCliOnly: { superseded: all('preExisting', 'superseded', 'namedByCliOnly'), outOfScope: all('preExisting', 'outOfScope', 'namedByCliOnly') },
        preExistingWithRecordsJson: { superseded: all('preExisting', 'superseded'), outOfScope: all('preExisting', 'outOfScope') },
      },
    };
  } finally { fx.cleanup(); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
  const result = await runBench({ runs: Math.max(1, Number(opt('--runs', '5')) || 5) });
  const out = opt('--out', null);
  const json = `${JSON.stringify(result, null, 2)}\n`;
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, json); }
  process.stdout.write(out ? `wrote ${out}\n${JSON.stringify(result.medians)}\n${JSON.stringify(result.rootCauseNamedInAllRuns)}\n` : json);
}
