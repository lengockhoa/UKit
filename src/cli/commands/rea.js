// ukit rea — technical intelligence CLI. Lazy-imported. Every failure warns with cause + fix and
// skips (exit 0); exit 3 only with --strict. Setup is the only command that downloads.
import os from 'node:os';

import { loadRuntimeConfig } from '../../core/runtimeConfig.js';
import { allowRoot } from '../../core/techIntel/authorize.js';
import { degrade, shouldWarn, oneLine, NON_ERROR_CODES } from '../../core/techIntel/degrade.js';
import { decideTechIntel } from '../../core/techIntel/decide.js';
import { projectForModel, projectJson } from '../../core/techIntel/evidence.js';
import { listRuns, reconcileRuns } from '../../core/techIntel/lifecycle.js';
import { promoteClaim, writeBrief } from '../../core/techIntel/knowledge.js';
import { resolveRea, setupRea, selfTestRea, readProfile, REA_VERSION, nodeSupported, REA_ENGINE_RANGE } from '../../core/techIntel/provider.js';
import { runTechIntel } from '../../core/techIntel/run.js';
import { authorizeTarget } from '../../core/techIntel/authorize.js';
import { admitTarget } from '../../core/techIntel/admission.js';
import { cacheStatus, clearCache, gitignoreCoversStorage, listEnvelopes, readEnvelope, techPaths } from '../../core/techIntel/store.js';
import { ensureReaProvider, syncRea } from '../../core/techIntel/sync.js';
import { activePath } from '../../core/techIntel/provider.js';
import fs from 'node:fs/promises';
import path from 'node:path';

function parseArgs(argv) {
  const flags = {}; const pos = [];
  const valued = new Set(['question', 'gap', 'gap-kind', 'section', 'claim', 'task', 'target', 'depth']);
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const k = a.slice(2);
      if (valued.has(k)) { flags[k] = argv[i + 1]; i += 1; } else flags[k] = true;
    } else pos.push(a);
  }
  return { flags, pos };
}

const out = (s) => process.stdout.write(`${s}\n`);

async function emitSkip(projectRoot, skipped, { json, strict }) {
  const storage = techPaths(projectRoot).root;
  if (json) out(JSON.stringify(skipped));
  if (await shouldWarn(storage, { code: skipped.code }).catch(() => true)) process.stderr.write(`${skipped.warning}\n`);
  else if (!json) process.stderr.write(`[UKit rea] skipped: ${skipped.code} (already warned this session)\n`);
  if (strict && !NON_ERROR_CODES.has(skipped.code)) process.exitCode = 3;
}

/** Problems for status / doctor. Never throws. */
export async function inspectRea({ projectRoot, homeDir = os.homedir(), verify = false } = {}) {
  const problems = [];
  const info = { version: REA_VERSION, engine: REA_ENGINE_RANGE, node: process.versions.node };
  let config = {};
  try { config = (await loadRuntimeConfig(projectRoot, { homeDir })).techIntel ?? {}; } catch { /* defaults */ }
  info.enabled = config.enabled !== false;
  if (!nodeSupported()) problems.push(degrade('node-unsupported', `Node ${process.versions.node}`));
  const prov = await resolveRea({ homeDir });
  info.provider = prov.ok ? { ok: true, root: prov.root, profileId8: prov.profileId.slice(0, 8), selfTest: prov.active.selfTest } : { ok: false, code: prov.code, detail: prov.detail };
  if (!prov.ok && prov.code !== 'node-unsupported') problems.push(degrade(prov.code, prov.detail));
  if (prov.ok && verify) {
    const st = await selfTestRea(prov.root);
    info.selfTestNow = st;
    if (!st.ok) problems.push(degrade('selftest-failed', st.reason));
  }
  info.pin = REA_VERSION;
  try {
    const raw = JSON.parse(await fs.readFile(activePath(homeDir), 'utf8'));
    info.active = raw.version ?? null;
    info.lastSelfTest = raw.selfTest ?? null;
    info.rollback = raw.rollback?.version ?? null;
  } catch { info.active = null; info.lastSelfTest = null; info.rollback = null; }
  info.storageGitignored = await gitignoreCoversStorage(projectRoot);
  return { info, problems, config };
}

export async function inspectReaForDoctor({ projectRoot, homeDir }) {
  try {
    const { info, problems } = await inspectRea({ projectRoot, homeDir });
    if (info.enabled === false) return null;
    const real = problems.find((p) => !NON_ERROR_CODES.has(p.code));
    return real ? `WARN technical intelligence (rea) unavailable: ${real.code} - fix: ${real.fix} (optional; continuing source-first)` : null;
  } catch { return null; }
}

async function setEnabled(projectRoot, value) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  let doc = {};
  try { doc = JSON.parse(await fs.readFile(file, 'utf8')); } catch { /* new */ }
  doc.techIntel = { ...(doc.techIntel ?? {}), enabled: value };
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
}

export async function runRea({ projectRoot, argv = [], homeDir = os.homedir() }) {
  const { flags, pos } = parseArgs(argv);
  const sub = pos[0];
  const json = flags.json === true;
  const strict = flags.strict === true;
  try {
    if (!sub || flags.help) {
      out('Usage: ukit rea <status|setup|sync|enable|disable|allow|decide|analyze|compare|evidence|brief|promote|runs|cache> [options]');
      out('Technical intelligence for shipped artifacts. Failures warn with a fix and skip (exit 0; --strict exits 3).');
      return;
    }
    const reconciled = await reconcileRuns(projectRoot).catch(() => []);
    let config = {};
    try { config = (await loadRuntimeConfig(projectRoot, { homeDir })).techIntel ?? {}; } catch { /* defaults */ }

    if (sub === 'status') {
      const r = await inspectRea({ projectRoot, homeDir, verify: flags.verify === true });
      r.info.reconciled = reconciled.length;
      if (json) out(JSON.stringify({ status: r.problems.length ? 'warn' : 'ok', ...r.info, problems: r.problems.map(({ code, warning, fix }) => ({ code, warning, fix })) }));
      else {
        out(`[UKit rea] ${r.problems.length ? 'WARN' : 'OK'} rea-agents@${REA_VERSION} node ${r.info.node} (needs ${REA_ENGINE_RANGE}) enabled=${r.info.enabled}`);
        out(`  pin=${r.info.pin} active=${r.info.active ?? 'none'} lastSelfTest=${r.info.lastSelfTest ? `${r.info.lastSelfTest.ok ? 'ok' : 'FAIL'} @ ${r.info.lastSelfTest.at ?? '?'}` : 'none'} rollback=${r.info.rollback ?? 'none'}`);
        for (const p of r.problems) out(`  - ${p.warning}`);
        if (!r.info.storageGitignored) out('  - note: .ukit/storage is not covered by .gitignore here; run `ukit install` to add it');
      }
      return;
    }
    if (sub === 'setup') {
      out(`[UKit rea] Installing rea-agents@${REA_VERSION} into ~/.ukit/providers/rea (explicit setup; downloads from npm)...`);
      const r = await setupRea({ homeDir, repair: flags.repair === true });
      if (r.ok) { out(`[UKit rea] ready: ${r.dir}${r.alreadyInstalled ? ' (already installed and verified)' : ''}`); return; }
      await emitSkip(projectRoot, degrade(r.code, r.detail), { json, strict });
      return;
    }
    if (sub === 'sync') {
      if (flags['after-update']) { await ensureReaProvider({ context: 'update', homeDir, projectRoot, argv }); return; }
      const r = await syncRea({ homeDir, projectRoot });
      if (r.status === 'skipped') {
        if (json) out(JSON.stringify(r)); else process.stderr.write(`[UKit] WARNING: ${r.warning}\n`);
        if (strict && !NON_ERROR_CODES.has(r.code)) process.exitCode = 3;
      } else out(json ? JSON.stringify(r) : `[UKit] ${r.message}`);
      return;
    }
    if (sub === 'enable' || sub === 'disable') { await setEnabled(projectRoot, sub === 'enable'); out(`[UKit rea] ${sub}d`); return; }
    if (sub === 'allow') {
      const r = await allowRoot(pos[1] ?? '', { homeDir });
      if (r.ok) out(`[UKit rea] allowed root: ${r.root}`);
      else { process.stderr.write(`[UKit rea] ${r.code}: ${oneLine(r.detail ?? '')}\n`); process.exitCode = 2; }
      return;
    }
    if (sub === 'decide') {
      const target = flags.target ?? pos[1];
      let targetBytes = 0; let targetKind = 'directory'; let digest = null;
      if (target) {
        const a = await authorizeTarget({ projectRoot, target, homeDir });
        if (a.ok) { const ad = await admitTarget(a.real); if (ad.ok) { targetBytes = ad.bytes; targetKind = ad.kind; digest = ad.digest; } }
      }
      const d = decideTechIntel({ question: flags.question, target, gap: flags.gap, gapKind: flags['gap-kind'], targetBytes, targetKind, config, forceStatic: flags['force-static'] === true });
      out(json ? JSON.stringify({ ...d, digest }) : `[UKit rea] decision: ${d.action} - ${d.reason}`);
      return;
    }
    if (sub === 'analyze' || sub === 'compare') {
      const base = { projectRoot, homeDir, question: flags.question, gap: flags.gap ?? flags.question ?? 'explicit analyze request', gapKind: flags['gap-kind'], config, forceStatic: flags['force-static'] === true, force: flags.force === true, hypotheses: flags.claim ? [flags.claim] : [] };
      const r = await runTechIntel(sub === 'compare' ? { ...base, op: 'compare', targets: [pos[1], pos[2]] } : { ...base, op: flags.artifact ? 'artifact' : 'js-app', target: pos[1] });
      if (r.status === 'skipped') { await emitSkip(projectRoot, r, { json, strict }); return; }
      if (r.status === 'no-new-evidence') { out(json ? JSON.stringify({ status: 'no-new-evidence', evidenceId: r.evidenceId, info: r.info }) : `[UKit rea] ${r.info}`); return; }
      if (r.status === 'decision') { out(json ? JSON.stringify({ status: 'decision', ...r.decision }) : `[UKit rea] ${r.decision.action}: ${r.decision.reason}`); return; }
      out(json ? JSON.stringify({ status: 'completed', evidenceId: r.evidenceId, cacheHit: r.cacheHit, projection: projectJson(r.envelope) }) : `${projectForModel(r.envelope)}`);
      return;
    }
    if (sub === 'evidence') {
      const env = await readEnvelope(projectRoot, pos[2] ?? pos[1]);
      if (!env) { await emitSkip(projectRoot, degrade('bad-output', 'evidence id not found'), { json, strict }); return; }
      out(json ? JSON.stringify(projectJson(env, { section: flags.section })) : projectForModel(env, { section: flags.section }));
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
      if (r.ok) out(`[UKit rea] promoted as candidate (${r.status}${r.recordId ? ` ${r.recordId}` : ''})`);
      else await emitSkip(projectRoot, degrade(r.code, r.detail), { json, strict });
      return;
    }
    if (sub === 'runs') {
      const runs = await listRuns(projectRoot, { taskId: flags.task });
      out(json ? JSON.stringify(runs) : runs.map((r) => `${r.runId} ${r.state} task=${r.taskId} ${r.startedAt}`).join('\n') || '(no runs)');
      return;
    }
    if (sub === 'cache') {
      if (pos[1] === 'clear') out(JSON.stringify(await clearCache(projectRoot)));
      else out(JSON.stringify({ ...(await cacheStatus(projectRoot)), envelopes: (await listEnvelopes(projectRoot)).length }));
      return;
    }
    process.stderr.write(`[UKit rea] unknown subcommand: ${oneLine(sub, 40)}. Run \`ukit rea --help\`.\n`);
    process.exitCode = 2;
  } catch (e) {
    await emitSkip(projectRoot, degrade('spawn-error', e?.message ?? 'unexpected'), { json, strict }).catch(() => {});
  }
}
void readProfile;
