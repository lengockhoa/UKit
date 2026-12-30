// ukit intel — Lean Intelligence CLI (bounded read-only recon of shipped artifacts). Lazy-imported.
// Every failure warns with cause + fix and skips (exit 0); exit 3 only with --strict. Never downloads.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { typedPath } from '../../core/projectRoot.js';
import { hostJsonText, parseHostJson } from '../../core/fileOps.js';
import { loadRuntimeConfig } from '../../core/runtimeConfig.js';
import { admitTarget } from '../../core/techIntel/admission.js';
import { allowRoot, authorizeTarget } from '../../core/techIntel/authorize.js';
import { degrade, shouldWarn, oneLine, NON_ERROR_CODES } from '../../core/techIntel/degrade.js';
import { decideTechIntel } from '../../core/techIntel/decide.js';
import { projectForModel, projectJson } from '../../core/techIntel/evidence.js';
import { LEAN_VERSION, resolveTrustedTool } from '../../core/techIntel/lean.js';
import { listRuns, reconcileRuns } from '../../core/techIntel/lifecycle.js';
import { promoteClaim, writeBrief } from '../../core/techIntel/knowledge.js';
import { runTechIntel } from '../../core/techIntel/run.js';
import { cacheStatus, clearCache, gitignoreCoversStorage, listEnvelopes, readEnvelope, techPaths } from '../../core/techIntel/store.js';

const TOOLS = ['otool', 'nm', 'readelf', 'objdump', 'sqlite3', 'go'];

function parseArgs(argv) {
  const flags = {}; const pos = []; const finds = [];
  const valued = new Set(['question', 'gap', 'gap-kind', 'section', 'claim', 'task', 'target', 'depth', 'find']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (valued.has(k)) {
        const next = argv[i + 1];
        // A following flag is never a value: leave it for the next iteration.
        if (typeof next === 'string' && !next.startsWith('--')) { if (k === 'find') finds.push(next); else flags[k] = next; i += 1; }
      } else flags[k] = true;
    } else pos.push(a);
  }
  return { flags, pos, finds: finds.filter((f) => typeof f === 'string' && f) };
}

const out = (s) => process.stdout.write(`${s}\n`);

async function emitSkip(projectRoot, skipped, { json, strict }) {
  const storage = techPaths(projectRoot).root;
  if (json) out(JSON.stringify(skipped));
  if (await shouldWarn(storage, { code: skipped.code }).catch(() => true)) process.stderr.write(`${skipped.warning}\n`);
  else if (!json) process.stderr.write(`[UKit intel] skipped: ${skipped.code} (already warned this session)\n`);
  if (strict && !NON_ERROR_CODES.has(skipped.code)) process.exitCode = 3;
}

/** Status for `intel status` / doctor. Never throws. */
export async function inspectIntel({ projectRoot, homeDir = os.homedir() } = {}) {
  let config = {};
  try { config = (await loadRuntimeConfig(projectRoot, { homeDir })).techIntel ?? {}; } catch { /* defaults */ }
  const tools = {};
  for (const t of TOOLS) tools[t] = resolveTrustedTool(t);
  let cache = { entries: 0, bytes: 0 };
  try { cache = await cacheStatus(projectRoot); } catch { /* none */ }
  return { ready: true, provider: 'lean', version: LEAN_VERSION, enabled: config.enabled !== false, autoRoute: config.autoRoute !== false, tools, cache, node: process.versions.node, storageGitignored: await gitignoreCoversStorage(projectRoot) };
}

export async function inspectIntelForDoctor({ projectRoot, homeDir }) {
  try {
    const i = await inspectIntel({ projectRoot, homeDir });
    if (i.enabled === false) return null;
    const found = Object.entries(i.tools).filter(([, v]) => v).map(([k]) => k);
    return `OK lean intelligence ${i.version} ready (pure Node; trusted tools: ${found.join(', ') || 'none'})`;
  } catch { return null; }
}

async function setEnabled(projectRoot, value) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  let doc = {};
  let raw = null;
  try { raw = await fs.readFile(file, 'utf8'); } catch { /* new */ }
  if (raw !== null) {
    try { doc = parseHostJson(raw); } catch (e) {
      throw new Error(`${file} is not valid JSON (${e.message}); fix it before enable/disable so settings are not overwritten`);
    }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) throw new Error(`${file} is not a JSON object; fix it before enable/disable`);
  }
  doc.techIntel = { ...(doc.techIntel ?? {}), enabled: value };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, hostJsonText(raw, doc));
}

export async function runIntel({ projectRoot, cwd = projectRoot, argv = [], homeDir = os.homedir() }) {
  const { flags, pos, finds } = parseArgs(argv);
  const sub = pos[0];
  const json = flags.json === true;
  const strict = flags.strict === true;
  const at = (file) => typedPath(file, cwd, projectRoot);
  try {
    if (!sub || flags.help) {
      out('Usage: ukit intel <status|decide|recon|compare|evidence|brief|promote|runs|cache|allow|enable|disable> [options]');
      out('Lean technical intelligence for shipped artifacts: bounded, read-only, zero install. Failures warn with a fix and skip (exit 0; --strict exits 3).');
      return;
    }
    const reconciled = await reconcileRuns(projectRoot).catch(() => []);
    let config = {};
    try { config = (await loadRuntimeConfig(projectRoot, { homeDir })).techIntel ?? {}; } catch { /* defaults */ }

    if (sub === 'status') {
      const i = await inspectIntel({ projectRoot, homeDir });
      i.reconciled = reconciled.length;
      if (json) out(JSON.stringify({ status: 'ok', ...i }));
      else {
        out(`[UKit intel] OK lean ${i.version} (pure Node, zero install) enabled=${i.enabled} autoRoute=${i.autoRoute}`);
        out(`  trusted tools: ${Object.entries(i.tools).map(([k, v]) => `${k}=${v ?? 'missing'}`).join(' ')}`);
        out(`  cache: ${i.cache.entries} entries, ${i.cache.bytes} bytes`);
        if (!i.storageGitignored) out('  - note: .ukit/storage is not covered by .gitignore here; run `ukit install` to add it');
      }
      return;
    }
    if (sub === 'enable' || sub === 'disable') { await setEnabled(projectRoot, sub === 'enable'); out(`[UKit intel] ${sub}d`); return; }
    if (sub === 'allow') {
      const r = await allowRoot(pos[1] ?? '', { homeDir });
      if (r.ok) out(`[UKit intel] allowed root: ${r.root}`);
      else { process.stderr.write(`[UKit intel] ${r.code}: ${oneLine(r.detail ?? '')}\n`); process.exitCode = 2; }
      return;
    }
    if (sub === 'decide') {
      const target = at(flags.target ?? pos[1]);
      let targetBytes = 0; let targetKind = 'directory'; let digest = null;
      if (target) {
        const a = await authorizeTarget({ projectRoot, target, homeDir });
        if (a.ok) { const ad = await admitTarget(a.real); if (ad.ok) { targetBytes = ad.bytes; targetKind = ad.kind; digest = ad.digest; } }
      }
      const d = decideTechIntel({ question: flags.question, target, gap: flags.gap, gapKind: flags['gap-kind'], targetBytes, targetKind, config, forceStatic: flags['force-static'] === true });
      out(json ? JSON.stringify({ ...d, digest }) : `[UKit intel] decision: ${d.action} - ${d.reason}`);
      return;
    }
    if (sub === 'recon' || sub === 'compare') {
      const base = { projectRoot, homeDir, finds, question: flags.question, gap: flags.gap ?? flags.question ?? 'explicit recon request', gapKind: flags['gap-kind'], config, forceStatic: flags['force-static'] === true, force: flags.force === true, hypotheses: flags.claim ? [flags.claim] : [] };
      const r = await runTechIntel(sub === 'compare' ? { ...base, op: 'compare', targets: [at(pos[1]), at(pos[2])] } : { ...base, op: 'recon', target: at(pos[1]) });
      if (r.status === 'skipped') { await emitSkip(projectRoot, r, { json, strict }); return; }
      if (r.status === 'no-new-evidence') { out(json ? JSON.stringify({ status: 'no-new-evidence', evidenceId: r.evidenceId, info: r.info }) : `[UKit intel] ${r.info}`); return; }
      if (r.status === 'decision') { out(json ? JSON.stringify({ status: 'decision', ...r.decision }) : `[UKit intel] ${r.decision.action}: ${r.decision.reason}`); return; }
      out(json ? JSON.stringify({ status: 'completed', evidenceId: r.evidenceId, cacheHit: r.cacheHit, projection: projectJson(r.envelope) }) : `${projectForModel(r.envelope)}`);
      return;
    }
    if (sub === 'evidence') {
      const env = await readEnvelope(projectRoot, pos[1]);
      if (!env) { await emitSkip(projectRoot, degrade('bad-output', 'evidence id not found'), { json, strict }); return; }
      out(json ? JSON.stringify(projectJson(env, { section: flags.section, claim: flags.claim })) : projectForModel(env, { section: flags.section, claim: flags.claim }));
      return;
    }
    if (sub === 'brief') {
      const env = await readEnvelope(projectRoot, pos[1]);
      if (!env) { await emitSkip(projectRoot, degrade('bad-output', 'evidence id not found'), { json, strict }); return; }
      out(await writeBrief(projectRoot, env, { claim: flags.claim }));
      return;
    }
    if (sub === 'promote') {
      const env = await readEnvelope(projectRoot, pos[1]);
      if (!env) { await emitSkip(projectRoot, degrade('knowledge-unavailable', 'evidence id not found'), { json, strict }); return; }
      const r = await promoteClaim(projectRoot, env, flags.claim, { homeDir });
      if (r.ok) out(`[UKit intel] promoted as candidate (${r.status}${r.recordId ? ` ${r.recordId}` : ''})`);
      else await emitSkip(projectRoot, degrade(r.code, r.detail), { json, strict });
      return;
    }
    if (sub === 'runs') {
      const runs = await listRuns(projectRoot, { taskId: flags.task });
      // The evidence id is what `evidence|brief|promote` take (and what the bad-output fix sends users here for).
      out(json ? JSON.stringify(runs) : runs.map((r) => `${r.runId} ${r.state} task=${r.taskId} ${r.startedAt}${r.evidenceId ? ` evidence=${r.evidenceId}` : ''}`).join('\n') || '(no runs)');
      return;
    }
    if (sub === 'cache') {
      if (pos[1] === 'clear') out(JSON.stringify(await clearCache(projectRoot)));
      else out(JSON.stringify({ ...(await cacheStatus(projectRoot)), envelopes: (await listEnvelopes(projectRoot)).length }));
      return;
    }
    process.stderr.write(`[UKit intel] unknown subcommand: ${oneLine(sub, 40)}. Run \`ukit intel --help\`.\n`);
    process.exitCode = 2;
  } catch (e) {
    await emitSkip(projectRoot, degrade('spawn-error', e?.message ?? 'unexpected'), { json, strict }).catch(() => {});
  }
}
