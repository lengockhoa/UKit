#!/usr/bin/env node
// TASK-004 — G3-FR06 decision-gateway cost/latency measurement probe.
//
// Probes the configured unic-decision gateway through the real client path
// (createDecisionClient + resolveGatewayBaseUrl/ApiKey env indirection —
// NO new credentials) and writes evidence to
//   docs/AI_HANDOFF/inventory/g3-gateway-measurement.{json,md}
//
// Rules (PLAN §5 / TASK-004):
//   - cost is provider-reported usage when present, else literal 'unknown';
//     chars/4 estimates are forbidden.
//   - unreachable gateway → availability:'unavailable' + errorClass + zero
//     samples — a recorded outcome, NOT a probe failure.
//   - partial samples → samples:<n> + partial:true; never padded.
//
// Usage: node scripts/measure-decision-gateway.mjs [--samples N] [--out dir]
// Exit codes: 0 = artifact written (any availability), 2 = artifact write failed.

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';

import { createDecisionClient } from '../src/decision/client.js';
import {
  resolveGatewayApiKey,
  resolveGatewayBaseUrl,
} from '../src/core/gatewayProbe.js';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_SAMPLES = 20;
const DEFAULT_OUT_DIR = path.join(REPO_ROOT, 'docs/AI_HANDOFF/inventory');
const PROBE_BATCH_ID = 'g3-gateway-measurement';
const PROBE_QUESTIONS = [
  {
    decisionKey: 'probe.intent',
    kind: 'choice',
    instruction: 'Pick the intent kind.',
    candidates: ['fix', 'feature', 'docs'],
  },
];

// ---------- pure helpers (unit-tested) ----------

/**
 * Nearest-rank percentile over a numeric sample array.
 * @param {number[]} samples latencies in ms (need not be sorted)
 * @param {number} p percentile in (0, 100]
 * @returns {number|null} null for empty input — never fabricated
 */
export function percentile(samples, p) {
  const clean = (samples ?? []).filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (clean.length === 0) return null;
  const rank = Math.ceil((p / 100) * clean.length);
  return clean[Math.min(Math.max(rank, 1), clean.length) - 1];
}

/**
 * Extract provider-reported cost/usage from a raw chat-completions JSON body.
 * Returns the provider's `usage` object verbatim when present, else 'unknown'.
 * Never estimates.
 */
export function extractCost(parsedBody) {
  const usage = parsedBody?.usage;
  if (usage && typeof usage === 'object' && Object.keys(usage).length > 0) {
    return usage;
  }
  return 'unknown';
}

/**
 * Build the machine-readable measurement artifact.
 * @param {{availability:'ok'|'unavailable', samples:number[], failures:number,
 *          attempted:number, checkpoint:string|null, cost:object|'unknown',
 *          errorClass?:string|null, endpointSource?:string|null}} probe
 */
export function buildMeasurementArtifact(probe, { gitSha, measuredAt } = {}) {
  const latencies = probe?.samples ?? [];
  const artifact = {
    schema: 'g3-gateway-measurement/1',
    availability: probe?.availability === 'ok' ? 'ok' : 'unavailable',
    samples: latencies.length,
    attempted: probe?.attempted ?? latencies.length,
    failures: probe?.failures ?? 0,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    minMs: latencies.length ? Math.min(...latencies) : null,
    maxMs: latencies.length ? Math.max(...latencies) : null,
    checkpoint: probe?.checkpoint ?? null,
    cost: probe?.cost ?? 'unknown',
    measuredAt: measuredAt ?? new Date().toISOString(),
    gitSha: gitSha ?? null,
  };
  if (probe?.errorClass) artifact.errorClass = probe.errorClass;
  if (probe?.endpointSource) artifact.endpointSource = probe.endpointSource;
  // Honest sample count: anything below the attempted size is partial, never padded.
  if (artifact.attempted > 0 && artifact.samples < artifact.attempted) {
    artifact.partial = true;
  }
  return artifact;
}

/** Render the markdown evidence summary from an artifact object. */
export function renderMeasurementMarkdown(artifact) {
  const lines = [
    '# G3 Gateway Measurement — unic-decision',
    '',
    `- Measured at: ${artifact.measuredAt}`,
    `- Git SHA: ${artifact.gitSha ?? 'unknown'}`,
    `- Availability: **${artifact.availability}**`,
    `- Checkpoint: ${artifact.checkpoint ?? 'unresolved'}`,
    `- Endpoint source: ${artifact.endpointSource ?? 'none'}`,
    `- Samples: ${artifact.samples} ok / ${artifact.attempted} attempted` +
      (artifact.partial ? ' (**partial**)' : ''),
    `- p50 latency: ${artifact.p50Ms ?? 'n/a'} ms`,
    `- p95 latency: ${artifact.p95Ms ?? 'n/a'} ms`,
    `- min/max: ${artifact.minMs ?? 'n/a'} / ${artifact.maxMs ?? 'n/a'} ms`,
    `- Cost (provider-reported): ${artifact.cost === 'unknown' ? 'unknown' : JSON.stringify(artifact.cost)}`,
  ];
  if (artifact.errorClass) lines.push(`- Error class: ${artifact.errorClass}`);
  const interpretation =
    artifact.availability === 'ok'
      ? `Gateway reachable; ${artifact.samples} successful decision-batch ` +
        `probes measured over the real client path (createDecisionClient → ` +
        `resolveGatewayBaseUrl/ApiKey). Owner classification: local Lava/JEV ` +
        `deployment, near-zero marginal cost [owner-cited context, not measured].`
      : artifact.errorClass === 'endpoint-rejected'
        ? 'Endpoint resolved and answered HTTP, but every decision-batch probe ' +
          'was rejected (400/404/422 → `endpoint-rejected`) — the gateway is ' +
          'reachable yet does not accept the C13 tools-encoded batch on this ' +
          'checkpoint. No latency could be sampled; fallback path absorbs this.'
        : 'Gateway was NOT reachable (or no endpoint configured) during this ' +
          'probe. This is a recorded outcome — the scheduler fallback path ' +
          'absorbs it; re-run the probe when the gateway is expected to be up.';
  lines.push(
    '',
    '## Interpretation',
    '',
    interpretation,
    '',
    '## Explicit unknowns',
    '',
    artifact.cost === 'unknown'
      ? '- `cost`: the provider response carried no `usage` block → recorded `unknown` (estimates forbidden).'
      : '- `cost`: recorded verbatim from the provider `usage` block.',
    artifact.checkpoint === null
      ? '- `checkpoint`: unresolved (no successful request).'
      : null,
    '',
  );
  return lines.filter((l) => l !== null).join('\n');
}

export function writeMeasurementArtifacts(artifact, outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'g3-gateway-measurement.json');
  const mdPath = path.join(outDir, 'g3-gateway-measurement.md');
  fs.writeFileSync(jsonPath, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8');
  fs.writeFileSync(mdPath, renderMeasurementMarkdown(artifact), 'utf8');
  return { jsonPath, mdPath };
}

// ---------- live probe ----------

function gitSha() {
  try {
    return execSync('git rev-parse HEAD', { cwd: REPO_ROOT, encoding: 'utf8', timeout: 10_000 }).trim();
  } catch {
    return null;
  }
}

function parseArgs(argv) {
  const opts = { samples: DEFAULT_SAMPLES, outDir: DEFAULT_OUT_DIR };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--samples') {
      i += 1;
      opts.samples = Number(argv[i]);
    } else if (argv[i] === '--out') {
      i += 1;
      opts.outDir = path.resolve(argv[i]);
    } else if (argv[i] === '--help' || argv[i] === '-h') {
      return { help: true };
    } else {
      throw new Error(`Unknown argument: ${argv[i]}`);
    }
  }
  return opts;
}

/** Wrap fetch to capture the last successful response's provider `usage`. */
function captureCostTransport(baseTransport, sink) {
  return async (url, init) => {
    const res = await baseTransport(url, init);
    if (res?.ok !== false && typeof res?.clone === 'function') {
      try {
        const body = await res.clone().json();
        const cost = extractCost(body);
        if (cost !== 'unknown') sink.cost = cost;
      } catch {
        // clone/parse failure must never break the probe
      }
    }
    return res;
  };
}

async function runProbe({ samples }) {
  const projectRoot = REPO_ROOT;
  const env = process.env;
  const base = await resolveGatewayBaseUrl({ projectRoot, env });
  const key = await resolveGatewayApiKey({ projectRoot, env });
  const endpointSource = base?.source ?? null;

  if (!base?.baseUrl) {
    return {
      availability: 'unavailable',
      errorClass: 'endpoint-unconfigured',
      endpointSource: null,
      samples: [],
      failures: 0,
      attempted: 0,
      checkpoint: null,
      cost: 'unknown',
    };
  }

  const sink = { cost: 'unknown' };
  const client = createDecisionClient({
    config: {},
    transport: captureCostTransport(globalThis.fetch.bind(globalThis), sink),
    projectRoot,
    env,
  });

  const health = await client.healthProbe();
  const latencies = [];
  let failures = 0;
  let lastErrorClass = null;
  let checkpoint = health?.checkpoint ?? null;

  if (health.status === 'ok' || health.status === 'unavailable' || health.status === 'timeout') {
    for (let i = 0; i < samples; i += 1) {
      const started = performance.now();
      const result = await client.requestBatch({
        batchId: `${PROBE_BATCH_ID}-${i}`,
        boundary: 'measurement',
        statePacket: { stateVersion: 1, taskClass: 'measurement', probeIndex: i },
        questions: PROBE_QUESTIONS,
        deadlineMs: 10_000,
      });
      const elapsed = performance.now() - started;
      if (result.status === 'ok' || result.status === 'accepted' || result.answers?.length > 0) {
        latencies.push(Math.round(elapsed * 100) / 100);
        checkpoint = checkpoint ?? result.checkpoint ?? null;
      } else {
        failures += 1;
        lastErrorClass = result.fallbackCode ?? result.status;
        checkpoint = checkpoint ?? result.checkpoint ?? null;
      }
    }
  }

  const available = latencies.length > 0;
  return {
    availability: available ? 'ok' : 'unavailable',
    errorClass: available
      ? null
      : (lastErrorClass ?? (health.status === 'ok' ? null : health.status)),
    endpointSource: base.source ?? (key?.source ? `key:${key.source}` : null),
    samples: latencies,
    failures,
    attempted: samples,
    checkpoint,
    cost: sink.cost,
    healthStatus: health.status,
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
      console.log('Usage: node scripts/measure-decision-gateway.mjs [--samples N] [--out dir]');
      process.exit(0);
    }
    if (!Number.isInteger(opts.samples) || opts.samples < 1) {
      throw new Error('--samples must be a positive integer');
    }
    const probe = await runProbe(opts);
    const artifact = buildMeasurementArtifact(probe, {
      gitSha: gitSha(),
      measuredAt: new Date().toISOString(),
    });
    const { jsonPath, mdPath } = writeMeasurementArtifacts(artifact, opts.outDir);
    console.log(`availability=${artifact.availability} samples=${artifact.samples} p50=${artifact.p50Ms} p95=${artifact.p95Ms} cost=${artifact.cost === 'unknown' ? 'unknown' : 'provider'}`);
    console.log(`wrote ${jsonPath}`);
    console.log(`wrote ${mdPath}`);
    process.exit(0);
  } catch (err) {
    console.error(`measure-decision-gateway: ${err?.message ?? err}`);
    process.exit(2);
  }
}
