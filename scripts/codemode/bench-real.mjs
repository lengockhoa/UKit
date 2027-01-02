// Code Mode bench parts that need no fixture (requirements 220, 617, 618, 760):
//   runRealTree      the two-arm method on this repository's own files. READ-ONLY: no config, journal, telemetry or slot is written
//                    under the tree (policy/scheduler/telemetry/journal are switched off through deps; `git status` is compared
//                    before and after and reported).
//   measureOverhead  bytes of the `tools/list` schema and of the guidance text, converted to a token ESTIMATE with a documented ratio.
//   node scripts/codemode/bench-real.mjs [--runs 5] [--warmups 1] [--out report.json]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REAL_WORKLOADS } from './workloads-extra.mjs';
import { runTraditional } from './baseline.mjs';
import { summarize } from './bench.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CM_DIR = path.join(ROOT, 'template_project', '.claude', 'ukit', 'codemode');
const mod = (n) => import(pathToFileURL(path.join(CM_DIR, `${n}.mjs`)).href);
const round = (n, d = 2) => (n === null || n === undefined ? null : Number(n.toFixed(d)));
const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** Bytes-per-token ratio of the estimate. A heuristic for English prose and JSON (typically 3.5-4.5); NOT a tokenizer. */
export const BYTES_PER_TOKEN = 4;
export const ESTIMATE_LABEL = `estimate: ceil(bytes / ${BYTES_PER_TOKEN}); not a tokenizer count and not measured on a live model`;
export const tokenEstimate = (bytes, ratio = BYTES_PER_TOKEN) => Math.ceil(bytes / ratio);

const gitState = (root) => { try { return execFileSync('git', ['status', '--porcelain=v1', '--untracked-files=all'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 60000 }); } catch { return null; } };

export async function runRealTree({ root = ROOT, runs = 5, warmups = 1, workloads = REAL_WORKLOADS } = {}) {
  if (!process.env.UKIT_NATIVE_BIN) {
    const dev = path.join(ROOT, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    if (fs.existsSync(dev)) process.env.UKIT_NATIVE_BIN = dev;
  }
  const [run, brokerMod, contracts, engineMod] = await Promise.all(['run', 'broker', 'contracts', 'engine'].map(mod));
  const avail = await engineMod.nativeQuickJsEngine.available();
  const before = gitState(root);
  const budgets = { ...contracts.DEFAULT_BUDGETS, maxToolCalls: 1000 };
  const config = { enabled: true, writes: false };
  // every side-effect seam off: no policy/config file, no scheduler slot dir, no telemetry, no journal
  const policy = { decide: async () => ({ allow: true, strategy: 'code-mode', reasons: ['bench-real'] }) }; // always allow: the bench compares arms, it is not testing the selector
  const deps = { config, policy, scheduler: null, telemetry: null, journalApi: null, journal: null };
  const tradOnce = async (w) => { const b = brokerMod.createBroker({ projectRoot: root, session: { sessionId: 'benchreal' }, config, budgets }); try { return await runTraditional(b, w); } finally { b.close(); } };
  const codeOnce = async (w) => {
    const t0 = performance.now();
    const r = await run.executeProgram({ program: w.program, projectRoot: root, sessionId: 'benchreal', integration: 'bench', budgets: { maxToolCalls: 1000 } }, deps);
    return { r, wallMs: performance.now() - t0 };
  };
  const results = [];
  for (const w of workloads) {
    for (let i = 0; i < warmups; i += 1) { await tradOnce(w); if (avail.ok) await codeOnce(w); }
    const trad = []; for (let i = 0; i < runs; i += 1) trad.push(await tradOnce(w));
    const tl = trad[trad.length - 1];
    const traditional = { roundTrips: tl.roundTrips, toolCalls: tl.toolCalls, bytesToContext: tl.bytesToContext, wallMs: rounded(summarize(trad.map((x) => x.wallMs))) };
    let codeMode = { status: 'unavailable', reason: avail.reason }; let correct = null;
    if (avail.ok) {
      const cs = []; for (let i = 0; i < runs; i += 1) cs.push(await codeOnce(w));
      const ok = cs.filter((x) => x.r.status === 'ok');
      correct = ok.length === cs.length && ok.every((x) => same(x.r.value, tl.answer));
      const last = cs[cs.length - 1].r;
      codeMode = { status: ok.length === cs.length ? 'ok' : last.status, ...(ok.length === cs.length ? {} : { category: last.category }), roundTrips: 1, toolCalls: last.stats?.toolCalls ?? null, bytesToContext: jsonBytes(last.value), programBytes: Buffer.byteLength(w.program), wallMs: rounded(summarize(cs.map((x) => x.wallMs))) };
    }
    results.push({ id: w.id, title: w.title, traditional, codeMode, correct, ...(codeMode.status === 'ok' ? { reduction: { roundTrips: `${traditional.roundTrips} -> 1`, bytesToContext: round(traditional.bytesToContext / Math.max(1, codeMode.bytesToContext), 1) } } : {}) });
  }
  const after = gitState(root);
  return { label: 'real UKit tree, read-only; local runtime measurement; model latency not measured', root: path.basename(root), engine: { available: Boolean(avail.ok), reason: avail.reason }, runs, warmups, workloads: results, treeUnchanged: before === null || after === null ? null : before === after, allCorrect: results.every((r) => r.correct === null || r.correct === true) };
}
const rounded = (s) => ({ p50: round(s.p50), p95: round(s.p95), n: s.n });

/** Bytes and token ESTIMATE of what Code Mode adds to a model's context when it is enabled. */
export async function measureOverhead({ root = ROOT } = {}) {
  const server = await mod('server');
  const schemaBytes = (writes) => Buffer.byteLength(JSON.stringify({ tools: server.TOOL_DEFS(writes) }));
  const read = (rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };
  const SKILLS = ['delegation-routing', 'code-review', 'testing-quality'].map((n) => `template_project/.claude/skills/${n}/SKILL.md`);
  const pointer = SKILLS.map((rel) => ({ file: rel, bytes: Buffer.byteLength(read(rel).split('\n').filter((l) => /Code Mode/.test(l)).join('\n')) }));
  const refRel = 'template_project/.claude/skills/delegation-routing/references/code-mode.md';
  const refBytes = Buffer.byteLength(read(refRel));
  const rootBytes = ['CLAUDE.md', 'AGENTS.md', 'template_project/CLAUDE.md', 'template_project/AGENTS.md'].reduce((n, rel) => n + (read(rel).match(/Code Mode/gi) || []).length, 0);
  const pointerBytes = pointer.reduce((n, p) => n + p.bytes, 0);
  const row = (bytes) => ({ bytes, tokensEstimate: tokenEstimate(bytes) });
  return {
    label: ESTIMATE_LABEL, bytesPerToken: BYTES_PER_TOKEN,
    toolsListSchema: { readOnly: row(schemaBytes(false)), withWrites: row(schemaBytes(true)), tools: server.TOOL_DEFS(false).map((t) => t.name), note: 'present only while the ukit-codemode MCP server is registered (codemode enabled); zero when disabled' },
    instructionPointers: { ...row(pointerBytes), files: pointer, note: 'conditional one-line pointers inside existing skills; loaded with those skills only' },
    onDemandReference: { file: refRel, ...row(refBytes), note: 'read only when a program is about to be written' },
    rootInstructionMentions: { count: rootBytes, note: 'occurrences of "Code Mode" in root and template CLAUDE.md/AGENTS.md; must stay 0 (requirements 605-608)' },
    totalWhenEnabled: row(schemaBytes(false) + pointerBytes),
  };
}

/** Tokens saved per task (bytes to context, both arms) against the schema cost: how many tasks pay the schema back. */
export function breakEven(overhead, workloads) {
  const schema = overhead.toolsListSchema.readOnly.tokensEstimate;
  return workloads.filter((w) => w.codeMode?.status === 'ok').map((w) => {
    const saved = tokenEstimate(w.traditional.bytesToContext) - tokenEstimate(w.codeMode.bytesToContext + w.codeMode.programBytes);
    return { id: w.id, savedTokensEstimate: saved, tasksToRepaySchema: saved > 0 ? Math.ceil(schema / saved) : null };
  });
}

async function main(argv) {
  const num = (name, d) => { const i = argv.indexOf(name); const n = i === -1 ? NaN : Number(argv[i + 1]); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d; };
  const real = await runRealTree({ runs: num('--runs', 5), warmups: num('--warmups', 1) });
  const overhead = await measureOverhead();
  const report = { real, overhead, breakEven: breakEven(overhead, real.workloads) };
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2)); }
  for (const w of real.workloads) console.log(`${w.id}: trad ${w.traditional.roundTrips} rt ${w.traditional.bytesToContext}B p50 ${w.traditional.wallMs.p50}ms | code ${w.codeMode.status === 'ok' ? `1 rt ${w.codeMode.bytesToContext}B p50 ${w.codeMode.wallMs.p50}ms` : w.codeMode.status} | correct ${w.correct}`);
  console.log(`tree unchanged: ${real.treeUnchanged}; schema ${overhead.toolsListSchema.readOnly.bytes}B ~ ${overhead.toolsListSchema.readOnly.tokensEstimate} tokens (${ESTIMATE_LABEL})`);
  process.exitCode = real.allCorrect ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
