import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCorpus } from './reader.mjs';
import { computeMetrics } from './metrics.mjs';
import { computeDuplicates } from './duplicates.mjs';
import { renderMarkdown } from './render.mjs';

const MISSING = [
  'Provider/gateway id is not recorded in transcript usage.',
  'Native request latency is unavailable; timestamp gaps are only approximate.',
  'Retry counts are not recorded as a distinct telemetry field.',
  'Per-sub-agent request-shape cost is unavailable.',
  'Price table is absent; currency cost cannot be calculated.',
  'Codex and omp transcripts are not included by this Claude Code reader.',
  'Observability token categories are unavailable.',
];

export async function buildReport(root, opts = {}) {
  const corpus = await loadCorpus(root, { since: opts.since ?? null, until: opts.until ?? null });
  // Wave-1 reader predates the normalized call.depth field; derive it without
  // changing that shared module, while honoring depth when it is already present.
  const depthByAgent = new Map(corpus.agents.map((agent) => [`${agent.sessionId}\u0000${agent.agentId}`, agent.depth]));
  for (const call of corpus.calls) {
    if (call.depth == null) call.depth = call.agentId == null ? 0 : (depthByAgent.get(`${call.sessionId}\u0000${call.agentId}`) ?? 1);
  }
  const metrics = computeMetrics(corpus);
  const duplicates = computeDuplicates(corpus);
  const headline = {
    subShare: metrics.share.subOfInputSide,
    subUncachedShare: metrics.share.subOfUncached,
    contextAmplification: duplicates.amplification,
    duplicateContextRatio: duplicates.duplicateRatio,
    avgCallsPerTask: metrics.perTask.avgCalls,
  };
  return {
    schema: 'subagent-cost/v1',
    generatedAt: new Date().toISOString(),
    root: path.basename(path.resolve(root)),
    window: { since: opts.since ?? null, until: opts.until ?? null },
    stats: corpus.stats,
    headline,
    metrics,
    duplicates,
    missing: [...MISSING],
  };
}

function parseArgs(args) {
  const opts = {};
  const allowed = new Set(['--root', '--since', '--until', '--json', '--md']);
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (!allowed.has(flag)) throw new Error(`bad flag: ${flag}`);
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${flag}`);
    if (opts[flag]) throw new Error(`duplicate flag: ${flag}`);
    opts[flag] = value;
    i += 1;
  }
  if (!opts['--root']) throw new Error('missing required --root');
  for (const flag of ['--since', '--until']) {
    if (opts[flag] && !Number.isFinite(Date.parse(opts[flag]))) throw new Error(`invalid ISO date for ${flag}: ${opts[flag]}`);
  }
  if (opts['--since'] && opts['--until'] && Date.parse(opts['--since']) > Date.parse(opts['--until'])) throw new Error('--since must be <= --until');
  return opts;
}

async function main(args) {
  let opts;
  try {
    opts = parseArgs(args);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  let report;
  try {
    report = await buildReport(opts['--root'], { since: opts['--since'] ?? null, until: opts['--until'] ?? null });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const markdown = renderMarkdown(report);
  try {
    if (opts['--json']) {
      fs.mkdirSync(path.dirname(path.resolve(opts['--json'])), { recursive: true });
      fs.writeFileSync(opts['--json'], `${JSON.stringify(report, null, 2)}\n`);
    }
    if (opts['--md']) {
      fs.mkdirSync(path.dirname(path.resolve(opts['--md'])), { recursive: true });
      fs.writeFileSync(opts['--md'], markdown);
    }
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  process.stdout.write(`subagent-cost: ${report.metrics.totals.main.calls + report.metrics.totals.sub.calls} calls, ${report.stats.files} files, headline subShare=${report.headline.subShare}\n`);
  if (opts['--json']) process.stdout.write(`json: ${path.resolve(opts['--json'])}\n`);
  if (opts['--md']) process.stdout.write(`md: ${path.resolve(opts['--md'])}\n`);
  return 0;
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : null;
if (invokedPath === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
