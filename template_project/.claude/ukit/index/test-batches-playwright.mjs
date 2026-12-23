// Playwright Test for test-batches.mjs; the adapter contract is described in test-batches-adapters.mjs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { batchExtra, itemsOf, missingHint, nodeBin, rel, run, tail, workersOf } from './lib/batch-kit.mjs';
import { realOf as real } from './lib/kit.mjs';

// Its name on npx is the one of the command, not of the package.
const bin = (ctx) => { const b = nodeBin(ctx, '@playwright/test', 'cli.js'); return { ...b, pre: b.pre.map((a) => (a === '@playwright/test' ? 'playwright' : a)) }; };

/** Every case of a JSON report (a list or a run): { row(s) with file and id, errors, version }. One entry of `suites` is in memory at a time. */
export function readPlaywright(root, report) {
  let rest = {}; const rows = [];
  const walk = (s, titles) => {
    for (const x of s.specs ?? []) for (const t of x.tests ?? []) rows.push({ at: x.file ?? s.file, line: x.line, name: [`${t.projectName ? `[${t.projectName}] ` : ''}${[...titles, x.title].join(' > ')}`], status: t.status, expected: t.expectedStatus, runs: (t.results ?? []).map((r) => ({ status: r.status, ms: r.duration, error: r.error?.message ?? r.errors?.[0]?.message })) });
    for (const c of s.suites ?? []) walk(c, [...titles, c.title]);
  };
  for (const s of itemsOf(report, 'suites', (o) => { rest = o; })) walk(s, []); // the first title is the file
  const base = rest.config?.rootDir ?? root; const from = real(root); const ids = new Map();
  for (const r of rows) { const file = rel(from, real(path.resolve(base, r.at))); const id = `${file} > ${r.name}`; const n = (ids.get(id) ?? 0) + 1; ids.set(id, n); Object.assign(r, { file, id: n > 1 ? `${id}#${n}` : id }); }
  return { rows, errors: (rest.errors ?? []).map((e) => ({ message: String(e.message ?? e.value ?? 'error').replace(/\u001b\[[0-9;]*m/g, ''), file: e.location?.file ? rel(from, real(e.location.file)) : null })), version: rest.config?.version ?? null };
}

export const playwright = {
  name: 'playwright',
  discover(ctx) {
    const b = bin(ctx); const dir = fs.mkdtempSync(path.join(ctx.tmpDir ?? os.tmpdir(), 'playwright-')); const out = path.join(dir, 'list.json');
    try {
      const r = run(b.cmd, [...b.pre, 'test', '--list', '--reporter=json', ...ctx.extra, ...(ctx.collectFiles ?? []).map((f) => fileFilter(ctx.root, f))], { cwd: ctx.root, env: { PLAYWRIGHT_JSON_OUTPUT_NAME: out } });
      let got = null; try { got = readPlaywright(ctx.root, out); } catch { /* handled below */ }
      if (!got || got.errors.some((e) => !/^Error: No tests found/i.test(e.message))) return { ok: false, version: got?.version ?? null, error: `playwright test --list failed (exit ${r.code})${missingHint(ctx, '@playwright/test')}:\n${tail(got?.errors.map((e) => e.message).join('\n') || r.stdout + r.stderr)}` };
      const files = [...new Set(got.rows.map((t) => t.file))].sort();
      return { ok: true, version: got.version, files, tests: ctx.filesOnly ? null : got.rows.map((t) => ({ id: t.id, file: t.file, line: t.line })), listsCases: true, filesHaveCases: true };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  batchCommand(ctx, files, report) {
    const b = bin(ctx);
    return { cmd: b.cmd, args: [...b.pre, 'test', ...files.map((f) => fileFilter(ctx.root, f)), '--reporter=json', `--workers=${workersOf(ctx)}`, ...batchExtra(ctx.extra)], env: { PLAYWRIGHT_JSON_OUTPUT_NAME: report } };
  },
  parseReport(ctx, files, report) {
    if (!fs.existsSync(report)) return { ok: false, results: [], fileErrors: [], error: 'no JSON report written' };
    let got; try { got = readPlaywright(ctx.root, report); } catch (e) { return { ok: false, results: [], fileErrors: [], error: `unreadable JSON report: ${e.message}` }; }
    const wanted = new Set(files); const results = []; const fileErrors = [];
    for (const r of got.rows) {
      const failed = r.status === 'unexpected';
      // A setup project the batch depends on lives in another file: when it fails, the cases of the batch are skipped.
      if (!wanted.has(r.file)) { if (failed) for (const file of files) fileErrors.push({ file, message: `${r.id} failed, which this file depends on: ${tail(r.runs.at(-1)?.error, 600)}` }); continue; }
      const outcome = failed ? 'failed' : r.status === 'skipped' ? 'skipped' : r.expected === 'failed' ? 'xfailed' : 'passed';
      results.push({ id: r.id, file: r.file, outcome, ms: r.runs.reduce((n, x) => n + (x.ms ?? 0), 0), ...(r.status === 'flaky' ? { flaky: { attempts: r.runs.length, initial: r.runs[0].status === 'timedOut' ? 'timedOut' : 'failed' } } : {}) });
    }
    for (const e of got.errors) for (const file of e.file && wanted.has(e.file) ? [e.file] : files) fileErrors.push({ file, message: tail(e.message, 1500) });
    return { ok: true, results, fileErrors };
  },
};
// Playwright takes regular expressions over the whole path of a file; this one means a single file.
function fileFilter(root, file) { return `${path.join(real(root), file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`; }
