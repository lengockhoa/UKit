import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { codeModeRegistrationState, detectNativeCodeMode, registerCodeMode, unregisterCodeMode } from '../../core/codeModeRegistration.js';
import { typedPath } from '../../core/projectRoot.js';

// `ukit codemode status|enable|disable|reset|run <file|->|bench` - Universal Code Mode (Capability 23).
// The runtime is the project's own .claude/ukit/codemode, else the copy in this package (maintainers, `ukit codemode bench`).
const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PKG_DIR = path.join(PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'codemode');
const LABEL = 'local runtime measurement; model/provider latency simulated: not measured';

const codemodeDir = (projectRoot) => {
  const own = path.join(projectRoot, '.claude', 'ukit', 'codemode');
  return fs.existsSync(path.join(own, 'run.mjs')) ? own : PKG_DIR;
};
const loadModule = (dir, name) => import(pathToFileURL(path.join(dir, `${name}.mjs`)).href);
// A maintainer checkout: use the cargo build when no prebuild is installed and UKIT_NATIVE_BIN is not set.
function useDevBinary() {
  if (process.env.UKIT_NATIVE_BIN) return;
  const dev = path.join(PACKAGE_ROOT, 'native', 'target', 'release', process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  if (fs.existsSync(dev)) process.env.UKIT_NATIVE_BIN = dev;
}
const installed = (projectRoot) => fs.existsSync(path.join(projectRoot, '.claude', 'ukit', 'codemode', 'server.mjs'));

export function printCodeModeHelp(log = console.log) {
  log('Usage: ukit codemode <command>');
  log('  status [--json]           enabled/mode, engine, breaker, suspensions, MCP registration');
  log('  enable                    turn Code Mode on and register the `ukit-codemode` MCP server (.mcp.json, .codex/config.toml)');
  log('  disable                   turn it off (persistent) and remove only UKit\'s registration entry');
  log('  reset                     clear breaker state and automatic suspensions (keeps enabled/disabled)');
  log('  run <file|-> [--json]     run a program file (or stdin) through Code Mode and print the result contract');
  log('  bench [--files N] [--runs N] [--json]   deterministic local benchmark: sequential tool calls vs one program');
  log('Code Mode is OFF by default. The server is started by your AI tool; restart it after enable/disable.');
}

const flag = (argv, name, fallback) => {
  const i = argv.indexOf(name);
  if (i === -1) return fallback;
  const n = Number(argv[i + 1]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

const fsReadJson = async (file) => { try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; } };

export async function codeModeStatus(projectRoot) {
  const dir = codemodeDir(projectRoot);
  if (dir === PKG_DIR) useDevBinary();
  const [policy, breaker, engineMod] = await Promise.all([loadModule(dir, 'policy'), loadModule(dir, 'breaker'), loadModule(dir, 'engine')]);
  const cfg = policy.readCodeModeConfig(projectRoot);
  const avail = await engineMod.nativeQuickJsEngine.available().catch((e) => ({ ok: false, reason: String(e?.message ?? e) }));
  const state = breaker.normalizeState(await fsReadJson(path.join(policy.storageDir(projectRoot), 'policy-state.json')));
  const now = Date.now();
  const [native, codex] = await Promise.all([detectNativeCodeMode(), loadModule(dir, 'broker').then((b) => b.loadCodexPolicy(projectRoot)).catch(() => null)]);
  const circuits = Object.entries(state.circuits).map(([key, c]) => ({
    key, scope: key.includes(':') ? key.slice(0, key.indexOf(':')) : 'model', ...breaker.stats(c),
    ...(c.state === 'open' ? { until: c.until, retryAfterMs: Math.max(0, (c.until || 0) - now) } : {}),
  }));
  return {
    enabled: cfg.enabled,
    mode: cfg.mode,
    writes: cfg.writes,
    runtime: dir === PKG_DIR ? 'package' : 'installed',
    engine: { id: engineMod.nativeQuickJsEngine.id, available: Boolean(avail.ok), reason: avail.reason },
    breaker: { threshold: cfg.breaker.threshold, circuits },
    suspensions: state.suspensions.filter((s) => s.until === null || s.until > now),
    registration: await codeModeRegistrationState({ projectRoot }),
    nativeCodeMode: native,
    // adapter limits: Codex reads .codex/config.toml (and so our MCP entry) only in a project it trusts
    hostCaveats: codex && fs.existsSync(path.join(projectRoot, '.codex')) && !codex.trusted ? ['codex: project is not trusted in ~/.codex/config.toml, so .codex/config.toml (the ukit-codemode entry) is ignored until you trust it'] : [],
  };
}

function printStatus(s, log) {
  log(`Code Mode: ${s.enabled ? 'enabled' : 'disabled'} (mode ${s.mode}, writes ${s.writes ? 'on' : 'off'}, runtime ${s.runtime})`);
  log(`Engine: ${s.engine.id} ${s.engine.available ? 'available' : `unavailable (${s.engine.reason})`}`);
  const open = s.breaker.circuits.filter((c) => c.state !== 'closed');
  log(`Breaker: threshold ${s.breaker.threshold}; ${s.breaker.circuits.length} circuit(s), ${open.length} not closed`);
  for (const c of open) log(`  circuit ${c.key} (scope ${c.scope}): ${c.state}${c.retryAfterMs !== undefined ? `, retry in ${Math.ceil(c.retryAfterMs / 1000)}s (at ${new Date(c.until).toISOString()})` : ''}`);
  log(`Suspensions: ${s.suspensions.length ? s.suspensions.map((x) => `${x.scope}${x.key === '*' ? '' : `:${x.key}`} (${x.by}${x.until ? ` until ${new Date(x.until).toISOString()}` : ''})`).join(', ') : 'none'}`);
  log(`MCP registration: .mcp.json ${s.registration.mcp}; .codex/config.toml ${s.registration.codex}`);
  if (s.nativeCodeMode?.detected) log(`Claude Code native Code Mode looks enabled (${s.nativeCodeMode.key} in ${s.nativeCodeMode.source}): UKit does not register a second code mode in .mcp.json.`);
  for (const c of s.hostCaveats ?? []) log(`Caveat: ${c}`);
}

async function readProgram(source, cwd, projectRoot) {
  if (source === '-') {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return Buffer.concat(chunks).toString('utf8');
  }
  return fsp.readFile(path.resolve(projectRoot, typedPath(source, cwd, projectRoot)), 'utf8');
}

// ---- bench -------------------------------------------------------------------------------------------------------------
const pct = (sorted, p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] : null);
const summary = (values) => { const s = [...values].sort((a, b) => a - b); return { p50: pct(s, 50), p95: pct(s, 95), n: s.length }; };
const round = (n, d = 2) => (n === null || n === undefined ? null : Number(n.toFixed(d)));

function buildFixture(root, files) {
  let bytes = 0;
  for (let f = 0; f < files; f += 1) {
    const dir = path.join(root, 'src', `d${String(f % 10).padStart(2, '0')}`);
    fs.mkdirSync(dir, { recursive: true });
    const lines = 30 + ((f * 7) % 41); // 30..70 lines, deterministic
    const body = Array.from({ length: lines }, (_, i) => `line ${i + 1} of file ${f}${(i + f) % 9 === 0 ? ' TODO refine this' : ''} ${'x'.repeat(24)}`).join('\n');
    fs.writeFileSync(path.join(dir, `f${String(f).padStart(3, '0')}.txt`), body);
    bytes += Buffer.byteLength(body);
  }
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify({ codeMode: { enabled: true, mode: 'prefer' } }));
  return bytes;
}

const BENCH_PROGRAM = `const g = await tools.glob({ pattern: 'src/**/*.txt', maxEntries: 5000 });
let total = 0, todo = 0; const sizes = [];
for (let i = 0; i < g.paths.length; i += 16) {
  const batch = g.paths.slice(i, i + 16);
  const out = await Promise.all(tools.parallel(batch.map((p) => ({ tool: 'read', args: { path: p } }))));
  out.forEach((r, k) => { const n = r.text.split('\\n').length; total += n; todo += (r.text.match(/TODO/g) || []).length; sizes.push([batch[k], n]); });
}
sizes.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
return { files: g.paths.length, lines: total, todo, largest: sizes.slice(0, 3) };`;

// The traditional agent: one tool call per model round trip, every full output enters the context.
async function traditionalRun(broker, files) {
  const t0 = performance.now();
  let calls = 0; let bytes = 0;
  const one = async (tool, args) => {
    calls += 1;
    const [r] = await broker.dispatch([{ id: `b${calls}`, tool, args }]);
    bytes += Buffer.byteLength(JSON.stringify(r.value ?? r.error ?? null));
    return r.value;
  };
  const g = await one('glob', { pattern: 'src/**/*.txt', maxEntries: 5000 });
  let lines = 0; let todo = 0; const sizes = [];
  for (const p of g.paths.slice(0, files)) {
    const r = await one('read', { path: p });
    const n = r.text.split('\n').length; lines += n; todo += (r.text.match(/TODO/g) || []).length; sizes.push([p, n]);
  }
  sizes.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return { wallMs: performance.now() - t0, calls, bytes, answer: { files: g.paths.length, lines, todo, largest: sizes.slice(0, 3) } };
}

export async function runBench({ projectRoot, files = 200, runs = 10 }) {
  const dir = codemodeDir(projectRoot);
  const [run, brokerMod, contracts, toolsMod, engineMod] = await Promise.all(['run', 'broker', 'contracts', 'tools', 'engine'].map((n) => loadModule(dir, n)));
  useDevBinary();
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-bench-')));
  try {
    const fixtureBytes = buildFixture(root, files);
    const config = { enabled: true, writes: false };
    const budgets = { ...contracts.DEFAULT_BUDGETS, maxToolCalls: Math.min(1000, files + 50) };
    const mkBroker = () => brokerMod.createBroker({ projectRoot: root, session: { sessionId: 'bench' }, config, budgets });
    const avail = await engineMod.nativeQuickJsEngine.available();

    await traditionalRun(mkBroker(), files); // warm the file cache for both sides
    const trad = []; let expected = null;
    for (let i = 0; i < runs; i += 1) { const broker = mkBroker(); trad.push(await traditionalRun(broker, files)); broker.close(); expected = trad[i].answer; }

    let codeMode = { status: 'unavailable', reason: avail.reason };
    let correct = null;
    if (avail.ok) {
      const results = [];
      const once = () => run.executeProgram({ program: BENCH_PROGRAM, projectRoot: root, sessionId: 'bench', integration: 'unknown', budgets: { maxToolCalls: budgets.maxToolCalls } }, {});
      await once();
      for (let i = 0; i < runs; i += 1) { const t0 = performance.now(); const r = await once(); results.push({ r, wallMs: performance.now() - t0 }); }
      const ok = results.filter((x) => x.r.status === 'ok');
      correct = ok.length === results.length && ok.every((x) => JSON.stringify(x.r.value) === JSON.stringify(expected));
      const last = results[results.length - 1].r;
      codeMode = {
        status: ok.length === results.length ? 'ok' : (last.status ?? 'error'),
        ...(ok.length === results.length ? {} : { category: last.category }),
        roundTrips: 1,
        toolCalls: last.stats?.toolCalls ?? null,
        bytesToContext: Buffer.byteLength(JSON.stringify(last.value ?? null)),
        programBytes: Buffer.byteLength(BENCH_PROGRAM),
        wallMs: { p50: round(summary(results.map((x) => x.wallMs)).p50), p95: round(summary(results.map((x) => x.wallMs)).p95), n: results.length },
        engineInitUs: summary(ok.map((x) => x.r.stats?.initUs ?? 0)).p50,
        engineRunUs: summary(ok.map((x) => x.r.stats?.runUs ?? 0)).p50,
        intermediateBytes: last.stats?.intermediateBytes ?? null,
      };
    }
    const t = trad[trad.length - 1];
    const tw = summary(trad.map((x) => x.wallMs));
    const traditional = { roundTrips: t.calls + 1, toolCalls: t.calls, bytesToContext: t.bytes, wallMs: { p50: round(tw.p50), p95: round(tw.p95), n: tw.n } };
    return {
      label: LABEL,
      fixture: { files, bytes: fixtureBytes, runs },
      task: 'count lines and TODO markers in every src file and report the 3 largest files',
      engine: { id: engineMod.nativeQuickJsEngine.id, available: Boolean(avail.ok), reason: avail.reason },
      traditional,
      codeMode,
      correct,
      ...(codeMode.status === 'ok' ? { reduction: { roundTrips: `${traditional.roundTrips} -> 1`, bytesToContext: round(traditional.bytesToContext / Math.max(1, codeMode.bytesToContext), 1) } } : {}),
      peakRssBytes: process.resourceUsage().maxRSS * 1024, // Node reports KiB on every platform
      toolsRegistered: [...toolsMod.toolNames(config)],
    };
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function printBench(r, log) {
  log(`Code Mode bench (${r.fixture.files} files, ${r.fixture.runs} runs) - ${r.label}`);
  log(`Task: ${r.task}`);
  log(`Engine: ${r.engine.id} ${r.engine.available ? 'available' : `unavailable (${r.engine.reason})`}`);
  const t = r.traditional; const c = r.codeMode;
  log(`traditional (simulated sequential calls): ${t.roundTrips} round trips, ${t.toolCalls} tool calls, ${t.bytesToContext} bytes to context, wall p50 ${t.wallMs.p50} ms p95 ${t.wallMs.p95} ms`);
  if (c.status === 'ok') {
    log(`code mode (one program): 1 round trip, ${c.toolCalls} tool calls, ${c.bytesToContext} bytes to context (+${c.programBytes} program bytes), wall p50 ${c.wallMs.p50} ms p95 ${c.wallMs.p95} ms, engine init ${c.engineInitUs} us run ${c.engineRunUs} us`);
    log(`same answer: ${r.correct}; reduction: round trips ${r.reduction.roundTrips}, bytes to context ${r.reduction.bytesToContext}x`);
  } else log(`code mode: ${c.status}${c.reason ? ` (${c.reason})` : ''}${c.category ? ` [${c.category}]` : ''}`);
  log(`peak RSS of this process: ${(r.peakRssBytes / 1048576).toFixed(1)} MiB`);
}

export async function runCodeMode({ projectRoot = process.cwd(), cwd = projectRoot, argv = [], log = console.log } = {}) {
  const sub = (argv[0] ?? '').toLowerCase();
  const json = argv.includes('--json');
  if (!sub || sub === 'help' || sub === '--help' || sub === '-h') { printCodeModeHelp(log); return; }
  if (sub === 'status') {
    const s = await codeModeStatus(projectRoot);
    if (json) log(JSON.stringify(s, null, 2)); else printStatus(s, log);
    return;
  }
  if (sub === 'enable' || sub === 'disable') {
    if (!installed(projectRoot)) throw new Error('Code Mode is not installed in this project. Run `ukit install` first.');
    const dir = codemodeDir(projectRoot);
    const policy = await loadModule(dir, 'policy');
    const on = sub === 'enable';
    if (!policy.setEnabled(projectRoot, on)) throw new Error('Could not update .ukit/storage/config.json (unreadable); fix or remove it and retry.');
    if (on) policy.resume({ projectRoot, scope: 'global' });
    else policy.suspend({ projectRoot, scope: 'global', by: 'user' }); // the owner's choice survives a config reset
    const reg = on ? await registerCodeMode({ projectRoot }) : await unregisterCodeMode({ projectRoot });
    log(`Code Mode ${on ? 'enabled' : 'disabled'}. MCP registration: .mcp.json ${reg.mcp}; .codex/config.toml ${reg.codex}.`);
    if (on && reg.nativeCodeMode) log(`Warning: Claude Code native Code Mode looks enabled (${reg.nativeCodeMode.key} in ${reg.nativeCodeMode.source}); the ukit-codemode .mcp.json entry was not added to avoid two code modes. Turn that flag off to use UKit Code Mode.`);
    log('Restart your AI tool so it starts (or stops) the `ukit-codemode` MCP server; Codex reads .codex/config.toml only in a trusted project.');
    return;
  }
  if (sub === 'reset') {
    const policy = await loadModule(codemodeDir(projectRoot), 'policy');
    await fsp.rm(path.join(policy.storageDir(projectRoot), 'policy-state.json'), { force: true });
    log('Code Mode breaker state and suspensions cleared (enabled/disabled is unchanged).');
    return;
  }
  if (sub === 'run') {
    const source = argv[1];
    if (!source || (source.startsWith('-') && source !== '-')) throw new Error('Usage: ukit codemode run <file|->');
    const program = await readProgram(source, cwd, projectRoot);
    const { executeProgram } = await loadModule(codemodeDir(projectRoot), 'run');
    const result = await executeProgram({ program, projectRoot, sessionId: `cli-${process.pid}`, integration: 'unknown' }, {});
    log(JSON.stringify(result, null, json ? 2 : 0));
    if (result.status === 'error' || result.status === 'denied') process.exitCode = 1;
    return;
  }
  if (sub === 'bench') {
    const report = await runBench({ projectRoot, files: flag(argv, '--files', 200), runs: flag(argv, '--runs', 10) });
    if (json) log(JSON.stringify(report, null, 2)); else printBench(report, log);
    return;
  }
  throw new Error(`Unknown codemode command: ${sub}. Run \`ukit codemode --help\`.`);
}
