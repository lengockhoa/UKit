// The shipped way a test batch runs and is answered, for the worker-protocol tests: `answer` hands frames to the one reader the
// runner uses (streamResponse), `processes` runs real batch processes through runBatch with a scripted framework.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeContext, parseArgs, runBatch } from '../../template_project/.claude/ukit/index/test-batches.mjs';
import { streamResponse } from '../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';

export const receiptIds = (r) => ({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId });
export const frameLines = (...frames) => frames.map((f) => `${JSON.stringify(f)}\n`).join('');

/** The response to `req` when the control file holds `text`; `results` is what the reader delivered, in order. */
export function answer(req, text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-frames-'));
  try {
    const file = path.join(dir, 'control.jsonl'); fs.writeFileSync(file, text);
    const results = [];
    const res = streamResponse(req, file, (rs) => results.push(...rs));
    return { ...res, results };
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

/** Batches of real processes: `run(body)` starts `node -e body` as the framework; `report`, `log` and `green()` are in its scope. */
export function processes(files = ['tests/a.test.js']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'uve-batch-'));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), '\n'); }
  let index = 0;
  const ctx = (o = {}) => ({ ...makeContext(parseArgs(['run', '--framework', 'vitest']), root), timeoutMs: 20_000, ...o });
  const framework = (cmd, args) => ({
    name: 'vitest',
    batchCommand: (_c, _files, report) => ({ cmd, args: args(report), env: {} }),
    parseReport: (_c, _files, report) => { try { return { ok: true, fileErrors: [], ...JSON.parse(fs.readFileSync(report, 'utf8')) }; } catch (e) { return { ok: false, error: `no report: ${e.message}`, results: [], fileErrors: [] }; } },
  });
  const script = (body) => framework(process.execPath, (report) => ['-e', `const fs=require('fs');const files=${JSON.stringify(files)};const report=${JSON.stringify(report)};
const green=(o={})=>fs.writeFileSync(report,JSON.stringify({results:files.map(f=>({id:f+' > a',file:f,outcome:o[f]??'passed'}))}));
const event=(event,file)=>fs.appendFileSync(process.env.UKIT_BATCH_EVENTS,JSON.stringify({event,file,at:Date.now()})+'\\n');
${body}`]);
  const run = async (what, o = {}) => {
    const { batch, ...over } = o; const c = ctx(over); const at = batch ?? (index += 1);
    const result = await runBatch(c, typeof what === 'string' ? script(what) : what, { index: at, files, cases: files.length });
    return { ...result, dir: path.join(c.runDir, `batch-${String(at).padStart(3, '0')}`) };
  };
  return { root, files, run, framework, script, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}
