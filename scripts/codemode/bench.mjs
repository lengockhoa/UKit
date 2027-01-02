#!/usr/bin/env node
// Code Mode benchmark: traditional-simulated vs code-mode vs auto (policy.decide picks) on UKit-like workloads.
//   node scripts/codemode/bench.mjs [--files 60] [--runs 30] [--warmups 3] [--rtt-ms 1500] [--out report.json]
// Measured locally: tool execution, engine init/run, wall time, bytes to context, RSS. NOT measured: model/provider latency and
// token counts (billable, need live models). `modeledEndToEndMs` adds an ASSUMED per-round-trip latency (--rtt-ms) and is labelled simulated.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LABEL, WORKLOADS, buildFixture, runTraditional, writeConfig } from './baseline.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CM_DIR = path.join(ROOT, 'template_project', '.claude', 'ukit', 'codemode');

const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);
export const summarize = (values) => { const s = [...values].sort((a, b) => a - b); return { p50: pct(s, 50), p95: pct(s, 95), n: s.length }; };
const round = (n, d = 2) => (n === null || n === undefined ? null : Number(n.toFixed(d)));
const rounded = (s) => ({ p50: round(s.p50), p95: round(s.p95), n: s.n });
const jsonBytes = (v) => Buffer.byteLength(JSON.stringify(v ?? null));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export async function runBench({ files = 60, runs = 30, warmups = 3, rttMs = 1500, workloads = WORKLOADS, log = () => {} } = {}) {
  if (!process.env.UKIT_NATIVE_BIN) {
    const dev = path.join(ROOT, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
    if (fs.existsSync(dev)) process.env.UKIT_NATIVE_BIN = dev;
  }
  const mod = (n) => import(pathToFileURL(path.join(CM_DIR, `${n}.mjs`)).href);
  const [run, brokerMod, contracts, policy, engineMod] = await Promise.all(['run', 'broker', 'contracts', 'policy', 'engine'].map(mod));
  const avail = await engineMod.nativeQuickJsEngine.available();
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-benchm-')));
  try {
    const fixture = buildFixture(root, files);
    const enabled = { enabled: true, mode: 'prefer', breaker: { threshold: 10 } };
    const maxToolCalls = Math.min(1000, files * 3 + 50);
    const budgets = { ...contracts.DEFAULT_BUDGETS, maxToolCalls };
    const toolCfg = { enabled: true, writes: false };
    const mkBroker = () => brokerMod.createBroker({ projectRoot: root, session: { sessionId: 'benchm' }, config: toolCfg, budgets });

    const tradOnce = async (w) => { const b = mkBroker(); try { return await runTraditional(b, w); } finally { b.close(); } };
    const codeOnce = async (w) => {
      const t0 = performance.now();
      const r = await run.executeProgram({ program: w.program, projectRoot: root, sessionId: 'benchm', integration: 'bench', budgets: { maxToolCalls } }, {});
      return { r, wallMs: performance.now() - t0 };
    };
    const autoOnce = async (w) => {
      const t0 = performance.now();
      const d = await policy.decide({ projectRoot: root, sessionId: 'benchm', integration: 'bench', tools: ['read', 'list', 'glob', 'grep', 'stat'], taskShape: w.taskShape });
      if (d.allow && avail.ok) { const c = await codeOnce(w); return { chose: 'code-mode', reasons: d.reasons, ...c, wallMs: performance.now() - t0 }; }
      const t = await tradOnce(w);
      return { chose: 'traditional', reasons: d.reasons, trad: t, wallMs: performance.now() - t0 };
    };

    const results = [];
    for (const w of workloads) {
      log(`workload ${w.id}`);
      writeConfig(root, enabled);
      for (let i = 0; i < warmups; i += 1) { await tradOnce(w); if (avail.ok) await codeOnce(w); }
      const trad = []; for (let i = 0; i < runs; i += 1) trad.push(await tradOnce(w));
      const expected = trad[0].answer;
      const tl = trad[trad.length - 1];
      const traditional = {
        roundTrips: tl.roundTrips, toolCalls: tl.toolCalls, bytesToContext: tl.bytesToContext,
        wallMs: rounded(summarize(trad.map((x) => x.wallMs))), rssBytes: process.memoryUsage().rss,
      };

      let codeMode = { status: 'unavailable', reason: avail.reason }; let codeCorrect = null;
      if (avail.ok) {
        const cs = []; for (let i = 0; i < runs; i += 1) cs.push(await codeOnce(w));
        const ok = cs.filter((x) => x.r.status === 'ok');
        codeCorrect = ok.length === cs.length && ok.every((x) => same(x.r.value, expected));
        const last = cs[cs.length - 1].r;
        codeMode = {
          status: ok.length === cs.length ? 'ok' : last.status, ...(ok.length === cs.length ? {} : { category: last.category }),
          roundTrips: 1, toolCalls: last.stats?.toolCalls ?? null, bytesToContext: jsonBytes(last.value), programBytes: Buffer.byteLength(w.program),
          wallMs: rounded(summarize(cs.map((x) => x.wallMs))), engineInitUs: summarize(ok.map((x) => x.r.stats?.initUs ?? 0)).p50,
          engineRunUs: summarize(ok.map((x) => x.r.stats?.runUs ?? 0)).p50, rssBytes: process.memoryUsage().rss,
        };
      }

      writeConfig(root, { ...enabled, mode: 'auto' });
      const as = []; for (let i = 0; i < runs; i += 1) as.push(await autoOnce(w));
      const al = as[as.length - 1];
      const autoAnswers = as.map((x) => (x.chose === 'code-mode' ? (x.r.status === 'ok' ? x.r.value : Symbol('failed')) : x.trad.answer));
      const auto = {
        chose: al.chose, reasons: al.reasons, correct: autoAnswers.every((a) => same(a, expected)),
        roundTrips: al.chose === 'code-mode' ? 1 : traditional.roundTrips,
        bytesToContext: al.chose === 'code-mode' ? jsonBytes(al.r.value) : traditional.bytesToContext,
        wallMs: rounded(summarize(as.map((x) => x.wallMs))),
      };
      const modeled = (arm) => round(arm.wallMs.p50 + arm.roundTrips * rttMs, 1);
      results.push({
        id: w.id, title: w.title, suitableForCodeMode: w.suitable, taskShape: w.taskShape,
        traditional, codeMode, auto,
        correct: { codeMode: codeCorrect, auto: auto.correct },
        ...(codeMode.status === 'ok' ? { reduction: { roundTrips: `${traditional.roundTrips} -> 1`, bytesToContext: round(traditional.bytesToContext / Math.max(1, codeMode.bytesToContext), 1) } } : {}),
        modeledEndToEndMs: { assumedRoundTripMs: rttMs, traditional: modeled(traditional), codeMode: codeMode.status === 'ok' ? modeled(codeMode) : null, auto: modeled(auto), label: 'simulated: assumed model latency per round trip, not measured' },
      });
    }

    // Not-activated overhead: codeMode disabled. The traditional path is untouched (it never enters Code Mode); the only added cost is the gate.
    writeConfig(root, { enabled: false });
    const gate = [];
    for (let i = 0; i < warmups + runs; i += 1) {
      const t0 = performance.now();
      const r = await run.executeProgram({ program: 'return 1;', projectRoot: root, sessionId: 'benchm', integration: 'bench' }, {});
      const ms = performance.now() - t0;
      if (i >= warmups) gate.push({ ms, status: r.status, spawned: (r.stats?.initUs ?? 0) > 0 });
    }
    const dec = [];
    for (let i = 0; i < warmups + runs; i += 1) { const t0 = performance.now(); await policy.decide({ projectRoot: root, sessionId: 'benchm', tools: [] }); if (i >= warmups) dec.push(performance.now() - t0); }
    const notActivated = {
      executeProgramWhenDisabledMs: rounded(summarize(gate.map((g) => g.ms))), policyDecideWhenDisabledMs: rounded(summarize(dec)),
      statuses: [...new Set(gate.map((g) => g.status))], engineSpawned: gate.some((g) => g.spawned),
      note: 'disabled: no engine process, no tool work; the ordinary tool path adds zero cost (the MCP server is not registered or started by this measurement)',
    };

    return {
      label: LABEL, generatedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version,
      method: { files, runs, warmups, statistic: 'p50/p95 of wall ms per workload after warmups', arms: ['traditional-simulated', 'code-mode', 'auto (policy.decide with the workload taskShape)'], modelLatency: 'simulated, not measured', tokens: 'not measured (needs billable live models); bytes to context is the proxy' },
      fixture, engine: { id: engineMod.nativeQuickJsEngine.id, available: Boolean(avail.ok), reason: avail.reason },
      workloads: results, notActivated, peakRssBytes: process.resourceUsage().maxRSS * 1024,
      allCorrect: results.every((r) => (r.correct.codeMode === null || r.correct.codeMode === true) && r.correct.auto === true),
    };
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
}

export function formatBench(r) {
  const lines = [`Code Mode bench - ${r.label}`, `engine ${r.engine.id} ${r.engine.available ? 'available' : `unavailable (${r.engine.reason})`}; ${r.method.files} files, ${r.method.runs} runs, ${r.method.warmups} warmups`];
  for (const w of r.workloads) {
    const c = w.codeMode;
    lines.push(`${w.id}: trad ${w.traditional.roundTrips} rt ${w.traditional.bytesToContext}B p50 ${w.traditional.wallMs.p50}ms | code ${c.status === 'ok' ? `1 rt ${c.bytesToContext}B p50 ${c.wallMs.p50}ms p95 ${c.wallMs.p95}ms` : c.status} | auto->${w.auto.chose} p50 ${w.auto.wallMs.p50}ms | correct ${JSON.stringify(w.correct)}`);
  }
  lines.push(`not activated: executeProgram ${r.notActivated.executeProgramWhenDisabledMs.p50}ms p50, decide ${r.notActivated.policyDecideWhenDisabledMs.p50}ms p50, engine spawned ${r.notActivated.engineSpawned}`);
  return lines.join('\n');
}

const num = (argv, name, d) => { const i = argv.indexOf(name); const n = i === -1 ? NaN : Number(argv[i + 1]); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : d; };

async function main(argv) {
  const report = await runBench({ files: num(argv, '--files', 60), runs: num(argv, '--runs', 30), warmups: num(argv, '--warmups', 3), rttMs: num(argv, '--rtt-ms', 1500), log: (m) => console.error(m) });
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : null;
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(report, null, 2)); }
  console.log(formatBench(report));
  process.exitCode = report.allCorrect ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) await main(process.argv.slice(2));
