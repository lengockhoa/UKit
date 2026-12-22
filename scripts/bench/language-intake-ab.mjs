#!/usr/bin/env node
// language-intake-ab.mjs (V5-20 #040 #225 #456 #457 #495) — baseline vs candidate measurement of the language intake
// through INSTALLED packages from the public npm registry (not the source checkout):
//   baseline  = the last release before V5-20 language admission (default 4.0.1, no language policy)
//   candidate = the version users get now (default: registry latest)
// Same workload for both: the matched English and Vietnamese masters in fixtures/language-intake (24 requirements each,
// same literals), one fresh copy of a freshly `ukit install --tools=all` project per run, runs interleaved
// (rep -> version -> language) so machine drift hits both sides alike.
//
// Per run it measures, for each version x language:
//   ingress   Claude Code / omp production path: the installed `.claude/hooks/mission-capture.mjs` UserPromptSubmit
//             step (child-process wall time incl. node start, plus the in-process step time) and the bytes it injects
//   codex     the hookless path: `ukit mission capture "<master>"` wall time and output bytes
//   restore   `ukit mission restore` wall time and output bytes (the context a resumed session reads)
//   storage   bytes added under .ukit/storage by the intake
//   calls     normalization records stored (`normalized/<sha>.json`) and whether the intake asked for a normalization
// Candidate + Vietnamese also runs the "with normalization" arm (#040): reserve -> store the English representation ->
// restore, and a second reserve (duplicate-work check: must reuse, never a new translation).
//
//   node scripts/bench/language-intake-ab.mjs [--baseline 4.0.1] [--candidate <version>] [--runs 7] [--out <file>]
// Isolated HOME / npm prefix / cache under the OS temp dir; nothing touches the real ~/.ukit, ~/.claude or global npm.
// Network: npm registry reads by the npm CLI child processes only. Numbers are host-dependent; the record states the host.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { npmInvocation } from '../../src/core/npmCommand.js';

const PKG = '@ngockhoale/ukit';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, 'fixtures', 'language-intake');
const TIMEOUT = 600000;
const DRIVER = `import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
const [hook, root, promptFile, sid] = process.argv.slice(2);
const mod = await import(pathToFileURL(hook).href);
const prompt = fs.readFileSync(promptFile, 'utf8');
const t0 = process.hrtime.bigint();
const r = await mod.runHook({ projectRoot: root, deadlineMs: 60000, env: {}, payload: { hook_event_name: 'UserPromptSubmit', prompt, session_id: sid, cwd: root } });
const stepMs = Number(process.hrtime.bigint() - t0) / 1e6;
process.stdout.write(JSON.stringify({ stepMs, code: r?.code ?? null, stdout: r?.stdout ?? '' }));
`;

const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const round = (n) => Math.round(n * 10) / 10;
const stats = (a) => ({ n: a.length, median: round(median(a)), min: round(Math.min(...a)), max: round(Math.max(...a)) });
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const globalRootOf = (prefix) => (process.platform === 'win32' ? path.join(prefix, 'node_modules') : path.join(prefix, 'lib', 'node_modules'));

function timed(cmd, args, opts) {
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: TIMEOUT, ...opts });
  return { ms: Number(process.hrtime.bigint() - t0) / 1e6, status: r.status, stdout: r.stdout || '', out: `${r.stdout || ''}${r.stderr || ''}${r.error ? r.error.message : ''}` };
}
function dirBytes(dir) {
  let n = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) n += dirBytes(p); else if (e.isFile()) n += fs.statSync(p).size;
  }
  return n;
}
function normalizedRecords(dir) {
  const hits = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (!e.isDirectory()) continue;
      if (e.name === 'normalized') hits.push(...fs.readdirSync(p).filter((f) => /^[a-f0-9]{64}\.json$/.test(f))); else walk(p);
    }
  };
  walk(dir);
  return hits.length;
}
const bytes = (s) => Buffer.byteLength(s, 'utf8');
// The text a host actually feeds to the model: Claude Code reads hookSpecificOutput.additionalContext from the JSON line.
const injected = (stdout) => { try { return JSON.parse(stdout.trim()).hookSpecificOutput?.additionalContext ?? stdout; } catch { return stdout; } };
const asksNormalization = (text) => /ukit mission normalize|normalize --prompt/.test(text);

export function setupVersion({ root, version, env, log }) {
  const base = path.join(root, `v-${version}`);
  const prefix = path.join(base, 'prefix'); const pristine = path.join(base, 'project');
  for (const d of [prefix, pristine]) fs.mkdirSync(d, { recursive: true });
  const e = { ...env, npm_config_prefix: prefix };
  const inv = npmInvocation(['install', '-g', `${PKG}@${version}`], { env: e });
  const ig = spawnSync(inv.command, inv.args, { encoding: 'utf8', timeout: TIMEOUT, env: e, ...inv.options });
  const pkgDir = path.join(globalRootOf(prefix), PKG);
  const installed = readJson(path.join(pkgDir, 'package.json'))?.version;
  if (ig.status !== 0 || installed !== version) throw new Error(`npm install -g ${PKG}@${version} failed: ${String(ig.stdout || '') + String(ig.stderr || '')}`.slice(0, 600));
  const ukit = path.join(pkgDir, 'bin', 'ukit');
  const sub = { cwd: pristine, env: e };
  spawnSync('git', ['init', '-q'], { ...sub, timeout: TIMEOUT });
  const inst = timed(process.execPath, [ukit, 'install', '--tools=all'], sub);
  if (inst.status !== 0) throw new Error(`ukit install (${version}) failed: ${inst.out.slice(-600)}`);
  const hook = path.join(pristine, '.claude', 'hooks', 'mission-capture.mjs');
  if (!fs.existsSync(hook)) throw new Error(`${version}: installed project has no .claude/hooks/mission-capture.mjs`);
  log(`installed ${PKG}@${version} and a fresh project (ukit install ${Math.round(inst.ms)} ms)`);
  return { version, ukit, pristine, env: e };
}

export function measureRun({ v, lang, rep, root, driver, masters }) {
  const master = masters[lang];
  const fresh = (tag) => {
    const d = path.join(root, 'runs', `${v.version}-${lang}-${rep}-${tag}`);
    fs.cpSync(v.pristine, d, { recursive: true, verbatimSymlinks: true });
    return d;
  };
  const storage = (d) => path.join(d, '.ukit', 'storage');
  const out = { version: v.version, lang, rep };

  // Production hook path (Claude Code / omp UserPromptSubmit) on its own fresh copy.
  const a = fresh('hook');
  const s0 = dirBytes(storage(a));
  const h = timed(process.execPath, [driver, path.join(a, '.claude', 'hooks', 'mission-capture.mjs'), a, master.file, `bench-${rep}`], { cwd: a, env: v.env });
  const hr = (() => { try { return JSON.parse(h.stdout); } catch { return null; } })();
  // A hook that errored or hit its deadline is not a valid timing: the step must report success (code 0).
  if (h.status !== 0 || !hr || hr.code !== 0) throw new Error(`${v.version}/${lang}: hook driver failed (code ${hr?.code ?? 'none'}): ${h.out.slice(-400)}`);
  const ctx = injected(hr.stdout);
  out.ingress = { code: hr.code, wallMs: h.ms, stepMs: hr.stepMs, injectedBytes: bytes(ctx), asksNormalization: asksNormalization(ctx) };
  const r1 = timed(process.execPath, [v.ukit, 'mission', 'restore'], { cwd: a, env: v.env });
  out.restore = { ms: r1.ms, bytes: bytes(r1.stdout), ok: r1.status === 0 && /mission|MISSION|Mission/.test(r1.stdout) };
  out.storageBytes = dirBytes(storage(a)) - s0;
  out.normalizationRecords = normalizedRecords(storage(a));

  // Hookless path (Codex): the CLI capture on its own fresh copy.
  const b = fresh('cli');
  const c = timed(process.execPath, [v.ukit, 'mission', 'capture', master.text], { cwd: b, env: v.env });
  if (c.status !== 0 || !/prompt captured/.test(c.stdout)) throw new Error(`${v.version}/${lang}: mission capture failed: ${c.out.slice(-400)}`);
  out.codex = { ms: c.ms, bytes: bytes(c.stdout), asksNormalization: asksNormalization(c.stdout) };

  // With-normalization arm: only where the installed version has the command (candidate) and the master is Vietnamese.
  if (lang === 'vi' && v.hasNormalize) {
    const res = timed(process.execPath, [v.ukit, 'mission', 'normalize', '--prompt', 'P-1', '--reserve'], { cwd: b, env: v.env });
    const st = timed(process.execPath, [v.ukit, 'mission', 'normalize', '--prompt', 'P-1', '--file', masters.en.file], { cwd: b, env: v.env });
    const r2 = timed(process.execPath, [v.ukit, 'mission', 'restore'], { cwd: b, env: v.env });
    const dup = timed(process.execPath, [v.ukit, 'mission', 'normalize', '--prompt', 'P-1', '--reserve'], { cwd: b, env: v.env });
    out.normalized = {
      reserveMs: res.ms, storeMs: st.ms, stored: /English representation stored for P-1/.test(st.stdout),
      restoreMs: r2.ms, restoreBytes: bytes(r2.stdout), records: normalizedRecords(storage(b)),
      duplicateReused: /already stored; reuse it/.test(dup.stdout),
    };
  }
  fs.rmSync(a, { recursive: true, force: true });
  fs.rmSync(b, { recursive: true, force: true });
  return out;
}

export function summarize(rows) {
  const by = {};
  for (const r of rows) {
    const k = `${r.version}/${r.lang}`;
    by[k] ||= [];
    by[k].push(r);
  }
  const summary = {};
  for (const [k, rs] of Object.entries(by)) {
    summary[k] = {
      ingressWallMs: stats(rs.map((r) => r.ingress.wallMs)),
      ingressStepMs: stats(rs.map((r) => r.ingress.stepMs)),
      ingressInjectedBytes: stats(rs.map((r) => r.ingress.injectedBytes)),
      codexCaptureMs: stats(rs.map((r) => r.codex.ms)),
      codexCaptureBytes: stats(rs.map((r) => r.codex.bytes)),
      restoreMs: stats(rs.map((r) => r.restore.ms)),
      restoreBytes: stats(rs.map((r) => r.restore.bytes)),
      restoreOk: rs.every((r) => r.restore.ok),
      storageBytes: stats(rs.map((r) => r.storageBytes)),
      normalizationRecords: [...new Set(rs.map((r) => r.normalizationRecords))],
      askedNormalization: rs.some((r) => r.ingress.asksNormalization || r.codex.asksNormalization),
    };
    const n = rs.filter((r) => r.normalized).map((r) => r.normalized);
    if (n.length) {
      summary[k].withNormalization = {
        reserveMs: stats(n.map((x) => x.reserveMs)), storeMs: stats(n.map((x) => x.storeMs)),
        restoreMs: stats(n.map((x) => x.restoreMs)), restoreBytes: stats(n.map((x) => x.restoreBytes)),
        allStored: n.every((x) => x.stored), records: [...new Set(n.map((x) => x.records))], duplicateAlwaysReused: n.every((x) => x.duplicateReused),
      };
    }
  }
  return { summary, runs: rows.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
  const runs = Math.max(1, Number(opt('--runs', '7')) || 7);
  const baseline = opt('--baseline', '4.0.1');
  const outFile = opt('--out', null);
  const log = (l) => process.stderr.write(`${l}\n`);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-lang-ab-'));
  const home = path.join(root, 'home'); const cache = path.join(root, 'cache');
  for (const d of [home, cache]) fs.mkdirSync(d, { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), npm_config_cache: cache, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', UKIT_NO_UPDATE_CHECK: '1' };
  for (const k of Object.keys(env)) if (/^npm_config_.*registry$/i.test(k)) delete env[k]; // public registry only
  try {
    const viewInv = npmInvocation(['view', PKG, 'dist-tags.latest', '--json'], { env });
    const latest = JSON.parse(spawnSync(viewInv.command, viewInv.args, { encoding: 'utf8', timeout: TIMEOUT, env, ...viewInv.options }).stdout || 'null');
    const candidate = opt('--candidate', latest);
    const integrity = (ver) => { const i = npmInvocation(['view', `${PKG}@${ver}`, 'dist.integrity', '--json'], { env }); return JSON.parse(spawnSync(i.command, i.args, { encoding: 'utf8', timeout: TIMEOUT, env, ...i.options }).stdout || 'null'); };
    const driver = path.join(root, 'hook-driver.mjs');
    fs.writeFileSync(driver, DRIVER);
    const masters = Object.fromEntries(['en', 'vi'].map((l) => { const file = path.join(FIX, `master-${l}.md`); return [l, { file, text: fs.readFileSync(file, 'utf8') }]; }));
    const versions = [baseline, candidate].map((version) => setupVersion({ root, version, env, log }));
    for (const v of versions) {
      const help = timed(process.execPath, [v.ukit, 'mission', 'normalize'], { cwd: v.pristine, env: v.env });
      v.hasNormalize = /normalize needs/.test(help.out); // 4.0.1 has no normalize subcommand (usage error instead)
    }
    const rows = [];
    for (let rep = 1; rep <= runs; rep++) {
      const order = rep % 2 ? versions : [...versions].reverse();
      for (const v of order) for (const lang of rep % 2 ? ['en', 'vi'] : ['vi', 'en']) rows.push(measureRun({ v, lang, rep, root, driver, masters }));
      log(`run ${rep}/${runs} done`);
    }
    const { summary } = summarize(rows);
    const record = {
      kind: 'ukit-language-intake-ab',
      ranAt: new Date().toISOString(),
      host: { platform: `${process.platform}-${process.arch}`, os: `${os.type()} ${os.release()}`, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model ?? null, memGiB: round(os.totalmem() / 2 ** 30), node: process.version },
      baseline: { version: baseline, integrity: integrity(baseline), languagePolicy: false },
      candidate: { version: candidate, integrity: integrity(candidate), languagePolicy: true },
      workload: {
        masters: Object.fromEntries(Object.entries(masters).map(([l, m]) => [l, { file: path.relative(path.join(HERE, '..', '..'), m.file), bytes: bytes(m.text), lines: m.text.trim().split('\n').length }])),
        runsPerCell: runs, order: 'interleaved: odd runs baseline->candidate, en->vi; even runs reversed',
        project: 'fresh copy of a `ukit install --tools=all` project per measurement; isolated HOME/prefix/cache',
        paths: ['ingress: installed .claude/hooks/mission-capture.mjs UserPromptSubmit (Claude Code/omp production step)', 'codex: ukit mission capture "<master>"', 'restore: ukit mission restore'],
      },
      summary,
      rows,
      limits: ['single host; numbers are host-dependent', 'wall time includes node process start', 'context volume is UTF-8 bytes of the text the host injects or prints, not tokenizer tokens', 'the with-normalization arm stores a prepared English representation; the time a model takes to write that translation is not measured'],
    };
    const text = `${JSON.stringify(record, null, 2)}\n`;
    if (outFile) { fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true }); fs.writeFileSync(outFile, text); log(`wrote ${outFile}`); } else process.stdout.write(text);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
