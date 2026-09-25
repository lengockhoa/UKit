#!/usr/bin/env node
// TASK-004 — canary delta review + kill-switch drill (SPEC §5 FR-009/FR-010).
//
// Runs the medium-tier corpus manifest twice against a seeded temp project:
//   baseline  — every memoryV2 plane 'off' (the pre-rollout behavior)
//   candidate — planes at --candidate-stage ('shadow' default: the new path
//               executes for measurement, emits bounded receipts, and the
//               served output stays byte-identical to the legacy lane;
//               'canary': live only for --canary-projects projectIds)
// and emits an aggregate-only delta report: counts, latency bands, error
// codes, token budget classes. Query text, record bodies, ids, and secrets
// never reach the report — the audit in tests/bench/memoryCanary.test.js
// enforces the schema.
//
// The kill-switch drill flips memoryV2.killSwitch between two runs and
// proves instant rollback for read AND writer with zero store mutation
// (generation unchanged). Rollback is config-only — no reverse migration
// exists or is needed.
//
// Exit codes: 0 = report written, 1 = usage/fixture error, 2 = crash.

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CORPUS_GEN = path.join(REPO_ROOT, 'scripts/bench/memory-corpus.mjs');
const DEFAULT_PROJECT_ID = 'proj-alpha';

const USAGE = `Usage: node scripts/bench/memory-canary.mjs --out <file.json> [options]

Baseline-vs-candidate aggregate delta on the memory corpus + kill-switch drill.

Options:
  --out <file>            Report destination (required).
  --tier <t>              small|medium|large corpus tier (default medium).
  --fixture-root <dir>    Reuse an existing corpus dir (records.json+manifest.json).
  --seed <n>              Corpus seed when generating (default corpus default).
  --candidate-stage <s>   shadow|canary (default shadow).
  --canary-projects <csv> Project ids opted in when stage=canary (default none).
  --project-id <id>       Project id the probes run as (default ${DEFAULT_PROJECT_ID}).

Exit codes: 0 = report written, 1 = usage/fixture error, 2 = crash.`;

function parseArgs(argv) {
  const opts = {
    out: null, tier: 'medium', fixtureRoot: null, seed: null,
    candidateStage: 'shadow', canaryProjects: [], projectId: DEFAULT_PROJECT_ID,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => argv[++i];
    switch (arg) {
      case '--out': opts.out = next(); break;
      case '--tier': opts.tier = next(); break;
      case '--fixture-root': opts.fixtureRoot = next(); break;
      case '--seed': opts.seed = Number(next()); break;
      case '--candidate-stage': opts.candidateStage = next(); break;
      case '--canary-projects': {
        const csv = next() ?? '';
        opts.canaryProjects = csv.split(',').map((s) => s.trim()).filter(Boolean);
        break;
      }
      case '--project-id': opts.projectId = next(); break;
      case '--help': case '-h': console.log(USAGE); process.exit(0);
      default: throw new Error(`unknown arg: ${arg}`);
    }
  }
  if (!opts.out) throw new Error('--out is required');
  if (!['small', 'medium', 'large'].includes(opts.tier)) throw new Error(`bad --tier ${opts.tier}`);
  if (!['shadow', 'canary'].includes(opts.candidateStage)) {
    throw new Error(`bad --candidate-stage ${opts.candidateStage}`);
  }
  return opts;
}

// ---------- fixture ----------

function ensureCorpus(opts, workRoot) {
  if (opts.fixtureRoot) {
    const recordsPath = path.join(opts.fixtureRoot, 'records.json');
    const manifestPath = path.join(opts.fixtureRoot, 'manifest.json');
    if (!fs.existsSync(recordsPath) || !fs.existsSync(manifestPath)) {
      throw new Error(`fixture-root missing records.json/manifest.json: ${opts.fixtureRoot}`);
    }
    return { recordsPath, manifest: JSON.parse(fs.readFileSync(manifestPath, 'utf8')) };
  }
  const dir = path.join(workRoot, 'corpus');
  const args = [CORPUS_GEN, '--tier', opts.tier, '--out', dir];
  if (opts.seed != null) args.push('--seed', String(opts.seed));
  // The corpus child gets an explicit lifetime bound (FR-022): a hung
  // generator must never park the canary forever. killSignal SIGKILL, not the
  // default SIGTERM — see src/core/update.js:18-24: a signal-ignoring child
  // keeps spawnSync waiting past the timeout under SIGTERM; SIGKILL returns
  // ~immediately. UKIT_CANARY_CORPUS_TIMEOUT_MS lets tests shrink the bound.
  const corpusTimeoutMs = Number(process.env.UKIT_CANARY_CORPUS_TIMEOUT_MS) || 120_000;
  const res = spawnSync(process.execPath, args, {
    encoding: 'utf8', timeout: corpusTimeoutMs, killSignal: 'SIGKILL',
  });
  if (res.status !== 0 || res.error) {
    throw new Error(`corpus generation failed: ${res.error?.message ?? res.stderr ?? res.stdout ?? 'unknown error'}`);
  }
  return {
    recordsPath: path.join(dir, 'records.json'),
    manifest: JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')),
  };
}

function seedProject(workRoot, recordsPath, configPatch) {
  const projectRoot = path.join(workRoot, 'project');
  const v2Dir = path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2');
  fs.mkdirSync(v2Dir, { recursive: true });
  fs.copyFileSync(recordsPath, path.join(v2Dir, 'records.json'));
  writeConfig(projectRoot, configPatch);
  return projectRoot;
}

function writeConfig(projectRoot, patch) {
  fs.writeFileSync(
    path.join(projectRoot, '.ukit', 'storage', 'config.json'),
    `${JSON.stringify(patch, null, 2)}\n`,
  );
}

// ---------- aggregate buckets (no content ever leaves these) ----------

const BANDS = ['p50', 'p95', 'p99', 'over'];
const TOKEN_CLASSES = ['small', 'medium', 'large'];

function emptyAgg() {
  return {
    counts: { queries: 0, hits: 0 },
    latencyBands: { p50: 0, p95: 0, p99: 0, over: 0 },
    errorCodes: {},
    tokenBudget: { small: 0, medium: 0, large: 0 },
    receipts: { total: 0, byPlane: {}, byOutcome: {} },
    hitIdsMatchBaseline: null,
  };
}

function tokenClassForChars(chars) {
  // Budget classes, not raw counts: ~4 chars/token, small<200, medium<800.
  const approxTokens = chars / 4;
  if (approxTokens < 200) return 'small';
  if (approxTokens < 800) return 'medium';
  return 'large';
}

function bump(map, key) {
  map[key] = (map[key] ?? 0) + 1;
}

function diffAgg(baseline, candidate) {
  const delta = {
    queries: candidate.counts.queries - baseline.counts.queries,
    hits: candidate.counts.hits - baseline.counts.hits,
    latencyBands: {}, errorCodes: {}, tokenBudget: {},
    receipts: candidate.receipts.total - baseline.receipts.total,
  };
  for (const band of BANDS) {
    delta.latencyBands[band] = candidate.latencyBands[band] - baseline.latencyBands[band];
  }
  for (const cls of TOKEN_CLASSES) {
    delta.tokenBudget[cls] = candidate.tokenBudget[cls] - baseline.tokenBudget[cls];
  }
  const codes = new Set([...Object.keys(baseline.errorCodes), ...Object.keys(candidate.errorCodes)]);
  for (const code of codes) {
    delta.errorCodes[code] = (candidate.errorCodes[code] ?? 0) - (baseline.errorCodes[code] ?? 0);
  }
  return delta;
}

// ---------- run ----------

async function readReceipts(projectRoot) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'memory', 'rollout-receipts.jsonl');
  try {
    return (await fsp.readFile(file, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
  } catch {
    return [];
  }
}

async function runQueries(projectRoot, manifest, { config, projectId, latencyBandForMs }) {
  const { search } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/retrieval.js')));
  const { resolveMemoryStage } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/memoryFlags.js')));
  const agg = emptyAgg();
  const hitIdSets = [];
  for (const query of manifest.queries) {
    const startedAt = Date.now();
    try {
      const hits = await search(query.text, 'all', 5, { projectRoot, projectId });
      agg.counts.queries += 1;
      agg.counts.hits += hits.length;
      hitIdSets.push(hits.map((h) => h.id).sort().join(','));
      bump(agg.latencyBands, latencyBandForMs(Date.now() - startedAt));
      bump(agg.errorCodes, 'ok');
      bump(agg.tokenBudget, tokenClassForChars(hits.reduce((n, h) => n + String(h.summary ?? '').length, 0)));
    } catch {
      agg.counts.queries += 1;
      bump(agg.latencyBands, 'over');
      bump(agg.errorCodes, 'search-error');
    }
  }
  const receipts = await readReceipts(projectRoot);
  for (const receipt of receipts) {
    agg.receipts.total += 1;
    bump(agg.receipts.byPlane, String(receipt.plane ?? 'unknown'));
    bump(agg.receipts.byOutcome, String(receipt.outcome ?? 'unknown'));
  }
  agg.resolvedStage = resolveMemoryStage(config, 'eligibility', { projectId });
  return { agg, hitIdSets };
}

// ---------- kill-switch drill ----------

async function killSwitchDrill(projectRoot, projectId, probeText) {
  const { search } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/retrieval.js')));
  const { mutateMemory } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/mutateMemory.js')));
  const { loadV2Records } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/storeV2Loader.js')));
  const { loadRecordsDetailed } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/storeV2.js')));
  const V2_SOURCES = new Set(['project_rule', 'derived_fact', 'procedure', 'episode']);
  const generation = async () => (await loadRecordsDetailed(projectRoot)).generation;

  const drill = { read: {}, write: {}, storeMutation: 'none' };
  const gen0 = await generation();

  // Live read: v2 lane serves record-typed hits.
  const liveRead = await loadV2Records(projectRoot, {}, {
    config: { memoryV2: { eligibility: { stage: 'default' } } }, projectId,
  });
  const liveHits = await search(probeText, 'all', 5, { projectRoot, projectId });
  drill.read.before = { state: liveRead.state, v2Hits: liveHits.filter((h) => V2_SOURCES.has(h.source)).length };

  // Kill: read resolves 'missing' → legacy lane; writer returns disabled.
  writeConfig(projectRoot, { memoryV2: { killSwitch: true } });
  const killedRead = await loadV2Records(projectRoot, {}, {
    config: { memoryV2: { killSwitch: true } }, projectId,
  });
  const killedHits = await search(probeText, 'all', 5, { projectRoot, projectId });
  drill.read.after = {
    state: killedRead.state,
    v2Hits: killedHits.filter((h) => V2_SOURCES.has(h.source)).length,
  };
  drill.read.rolledBack = drill.read.before.v2Hits > 0
    && killedRead.state === 'missing' && drill.read.after.v2Hits === 0;

  const killedWrite = await mutateMemory({ kind: 'project', projectRoot }, {
    op: 'add',
    payload: { type: 'derived_fact', scope: 'repo', text: 'post-kill probe', provenance: 'drill', createdBy: 'drill' },
  });
  drill.write.after = { status: killedWrite.status, reason: killedWrite.reason ?? null };
  drill.write.rolledBack = killedWrite.status === 'disabled';

  const gen1 = await generation();
  drill.storeMutation = gen1 === gen0 ? 'none' : `generation ${gen0}→${gen1}`;
  drill.generationUnchanged = gen1 === gen0;
  drill.verdict = drill.read.rolledBack && drill.write.rolledBack && drill.generationUnchanged
    ? 'pass' : 'fail';
  return drill;
}

// ---------- main ----------

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const workRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-canary-'));
  try {
    const { recordsPath, manifest } = ensureCorpus(opts, workRoot);
    const { latencyBandForMs } = await import(pathToFileURL(path.join(REPO_ROOT, 'src/core/memory/memoryFlags.js')));

    const baseConfig = { memoryV2: {
      eligibility: { stage: 'off' }, writer: { stage: 'off' },
      index: { stage: 'off' }, decision: { stage: 'off' },
      canaryProjects: [], killSwitch: false,
    } };
    const candConfig = { memoryV2: {
      eligibility: { stage: opts.candidateStage }, writer: { stage: opts.candidateStage },
      index: { stage: opts.candidateStage }, decision: { stage: 'off' },
      canaryProjects: opts.canaryProjects, killSwitch: false,
    } };

    const baselineRoot = seedProject(path.join(workRoot, 'baseline'), recordsPath, baseConfig);
    const baseline = await runQueries(baselineRoot, manifest, {
      config: baseConfig, projectId: opts.projectId, latencyBandForMs,
    });

    const candidateRoot = seedProject(path.join(workRoot, 'candidate'), recordsPath, candConfig);
    const candidate = await runQueries(candidateRoot, manifest, {
      config: candConfig, projectId: opts.projectId, latencyBandForMs,
    });
    candidate.agg.hitIdsMatchBaseline = candidate.hitIdSets.join('|') === baseline.hitIdSets.join('|');

    // Drill runs on a third store so the delta runs stay pristine.
    const drillRoot = seedProject(path.join(workRoot, 'drill'), recordsPath, {
      memoryV2: { eligibility: { stage: 'default' }, writer: { stage: 'default' }, index: { stage: 'default' } },
    });
    const drill = await killSwitchDrill(drillRoot, opts.projectId, manifest.queries[0]?.text ?? 'memory');

    const report = {
      version: 1,
      tier: manifest.tier ?? opts.tier,
      seed: manifest.seed ?? opts.seed ?? null,
      recordCount: manifest.recordCount ?? null,
      queryCount: manifest.queries.length,
      projectId: opts.projectId,
      candidateStage: opts.candidateStage,
      canaryProjects: opts.canaryProjects,
      baseline: baseline.agg,
      candidate: candidate.agg,
      delta: diffAgg(baseline.agg, candidate.agg),
      killSwitchDrill: drill,
    };
    delete report.baseline.hitIdsMatchBaseline;

    fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
    fs.writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`);
    console.log(`memory-canary: tier=${report.tier} queries=${report.queryCount} drill=${drill.verdict} → ${opts.out}`);
    return 0;
  } finally {
    fs.rmSync(workRoot, { recursive: true, force: true });
  }
}

main().then((code) => process.exit(code)).catch((error) => {
  console.error(`memory-canary: ${error.message}`);
  process.exit(error.message.startsWith('unknown arg') || error.message.includes('required') || error.message.startsWith('bad') || error.message.includes('fixture-root') ? 1 : 2);
});
