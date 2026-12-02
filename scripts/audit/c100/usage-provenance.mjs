#!/usr/bin/env node
// TASK-C100-001 — usage-field provenance + model/provider/gateway cache-accounting extractor.
// Analysis-only (SPEC C100 FR-001 + FR-012 + FR-013): reads raw Claude Code transcripts and the
// C99 snapshot; classifies per model whether usage/cache keys are absent, zero or positive.
// No LLM calls, no runtime/schema changes. Absent usage keys are NEVER merged into zero.

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..');
const DEFAULT_ROOT = process.env.HOME
  ? path.join(process.env.HOME, '.claude', 'projects', '-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit')
  : null;
const DEFAULT_OUT = path.join(REPO_ROOT, 'docs', 'analysis', 'c100', 'usage-provenance.json');
const DEFAULT_SNAPSHOT = path.join(REPO_ROOT, 'docs', 'analysis', 'subagent-cost-report.json');

// DeepSeek alias pair documented in SPEC FR-013; extendable via repeatable --alias "<alias>=<canonical>".
const DEFAULT_ALIAS_GROUPS = [
  { canonical: 'deepseek/deepseek-v4.1-flash', aliases: ['deepseek-flash', 'deepseek/deepseek-v4.1-flash'] },
];

// Core token-accounting keys; any OTHER usage key doubles as a provider/gateway signal.
const CORE_USAGE_KEYS = new Set([
  'input_tokens', 'output_tokens',
  'cache_read_input_tokens', 'cache_creation_input_tokens',
  'cache_read_tokens', 'cache_creation_tokens',
]);
// Top-level record keys that may name a provider/gateway. Model name is NOT in this list (FR-013).
const PROVIDER_TOP_KEYS = [
  'requestId', 'provider', 'gateway', 'gatewayName', 'apiProvider',
  'upstream', 'upstreamModel', 'routedVia', 'baseURL', 'baseUrl',
];

function parseArgs(argv) {
  const args = { root: DEFAULT_ROOT, out: DEFAULT_OUT, snapshot: DEFAULT_SNAPSHOT, alias: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    if (flag === '--root') args.root = argv[(i += 1)];
    else if (flag === '--out') args.out = argv[(i += 1)];
    else if (flag === '--snapshot') args.snapshot = argv[(i += 1)];
    else if (flag === '--alias') args.alias.push(argv[(i += 1)]);
    else {
      console.error(`unknown flag: ${flag}`);
      process.exit(1);
    }
  }
  if (!args.root) {
    console.error('root not found: (no --root and no default corpus path)');
    process.exit(1);
  }
  return args;
}

// id prefix SHAPE is a provider/gateway signal present in the record itself (not the model
// name). Shapes are normalized (msg_/chatcmpl- style delimited prefixes, numeric, uuid,
// alphanumeric) so raw id material never leaks into providerSignals.
function idSignal(id) {
  if (typeof id !== 'string' || !id) return null;
  if (/^[0-9]/.test(id)) return 'idPrefix:numeric';
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/i.test(id)) return 'idPrefix:uuid';
  const delimited = /^([a-zA-Z]+)([_-])/.exec(id);
  if (delimited) return `idPrefix:${delimited[1]}${delimited[2]}`;
  const alpha = /^([a-zA-Z]+)/.exec(id);
  if (!alpha) return 'idPrefix:other';
  return alpha[1].length <= 4 ? 'idPrefix:alphanumeric' : `idPrefix:${alpha[1].slice(0, 12)}`;
}

// Classify one cache metric: 'absent' (no usable recorded value — never treated as zero),
// 'zero' (key present, explicit 0) or 'positive'. Non-numeric/negative values are unusable
// recordings, so they fall in the absent bucket; the rule is stated in notes.
function classifyCacheMetric(usage, ...keys) {
  if (!usage) return { state: 'absent', value: 0 };
  for (const key of keys) {
    const value = usage[key];
    if (value === undefined || value === null) continue;
    // Only a real number (or a non-blank numeric string) is a recording; '' / true / [] coerce to 0 via Number().
    const numeric = typeof value === 'number' ? value
      : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(numeric) || numeric < 0) return { state: 'absent', value: 0 };
    return { state: numeric === 0 ? 'zero' : 'positive', value: numeric };
  }
  return { state: 'absent', value: 0 };
}

const READ_KEYS = ['cache_read_input_tokens', 'cache_read_tokens'];
const WRITE_KEYS = ['cache_creation_input_tokens', 'cache_creation_tokens'];

function newSplit() {
  return {
    calls: 0, usageAbsent: 0,
    cacheReadKeyAbsent: 0, cacheReadZero: 0, cacheReadPositive: 0,
    cacheWriteKeyAbsent: 0, cacheWriteZero: 0, cacheWritePositive: 0,
  };
}

function tallySplit(split, usage, read, write) {
  split.calls += 1;
  if (!usage) {
    split.usageAbsent += 1;
    return;
  }
  split[read.state === 'absent' ? 'cacheReadKeyAbsent' : read.state === 'zero' ? 'cacheReadZero' : 'cacheReadPositive'] += 1;
  split[write.state === 'absent' ? 'cacheWriteKeyAbsent' : write.state === 'zero' ? 'cacheWriteZero' : 'cacheWritePositive'] += 1;
}

function transcriptFiles(root) {
  const files = [];
  const rootEntries = fs.readdirSync(root, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of rootEntries) {
    if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push({ file: path.join(root, entry.name), isAgent: false });
    }
  }
  for (const entry of rootEntries) {
    if (!entry.isDirectory()) continue;
    const subagentsDir = path.join(root, entry.name, 'subagents');
    let subagentEntries;
    try {
      subagentEntries = fs.readdirSync(subagentsDir, { withFileTypes: true });
    } catch (error) {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') continue;
      throw error;
    }
    for (const agentEntry of subagentEntries.sort((a, b) => a.name.localeCompare(b.name))) {
      if (agentEntry.isFile() && agentEntry.name.endsWith('.jsonl')) {
        files.push({
          file: path.join(subagentsDir, agentEntry.name),
          metaFile: path.join(subagentsDir, agentEntry.name.slice(0, -'.jsonl'.length) + '.meta.json'),
          isAgent: true,
        });
      }
    }
  }
  return files;
}

async function readJsonl(file, stats, consume) {
  const stream = fs.createReadStream(file, { encoding: 'utf8' });
  const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      stats.lines += 1;
      if (!line.trim()) continue;
      let record;
      try {
        record = JSON.parse(line);
      } catch {
        stats.malformed += 1;
        continue;
      }
      consume(record);
    }
  } finally {
    lines.close();
    stream.destroy();
  }
}

async function readMeta(file) {
  try {
    const value = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function signalsFor(record, message, usage) {
  const signals = [];
  const idShape = idSignal(message.id ?? record.requestId);
  if (idShape) signals.push(idShape);
  for (const key of PROVIDER_TOP_KEYS) {
    if (record[key] != null) signals.push(`topKey:${key}`);
  }
  if (usage) {
    for (const key of Object.keys(usage)) {
      if (!CORE_USAGE_KEYS.has(key)) signals.push(`usageKey:${key}`);
    }
  }
  return signals;
}

const bucketFor = (split) => (split.calls === 0 ? null : {
  calls: split.calls,
  usageAbsent: split.usageAbsent,
  cacheReadKeyAbsent: split.cacheReadKeyAbsent,
  cacheReadZero: split.cacheReadZero,
  cacheReadPositive: split.cacheReadPositive,
  cacheWriteKeyAbsent: split.cacheWriteKeyAbsent,
  cacheWriteZero: split.cacheWriteZero,
  cacheWritePositive: split.cacheWritePositive,
});

// FR-013 verdict: default UNKNOWN unless provenance evidence in this JSON is decisive.
// - recording-difference: cache_read key absent on ALL calls -> the snapshot zero was an
//   absent-key coercion, not a measurement.
// - real-cost: key present with explicit 0 on ALL calls -> the provider itself recorded zero
//   cache usage (its truthfulness stays unverifiable; noted in evidence).
function verdictFor(rawSplit) {
  if (!rawSplit || rawSplit.calls === 0) {
    return { verdict: 'UNKNOWN', evidence: '[UNKNOWN] no raw-transcript calls found for this model; verdict cannot be assessed.' };
  }
  const { calls, cacheReadKeyAbsent, cacheReadZero, cacheReadPositive } = rawSplit;
  if (cacheReadKeyAbsent === calls) {
    return { verdict: 'recording-difference', evidence: `[OBSERVED] cache_read key absent on all ${calls} calls; the snapshot cacheRead=0 is an absent-key coercion, not a measured zero.` };
  }
  if (cacheReadZero === calls) {
    return { verdict: 'real-cost', evidence: `[OBSERVED] cache_read key present with explicit 0 on all ${calls} calls; the provider itself recorded zero cache usage (provider truthfulness unverifiable).` };
  }
  return { verdict: 'UNKNOWN', evidence: `[UNKNOWN] mixed cache_read provenance (absent=${cacheReadKeyAbsent}, zero=${cacheReadZero}, positive=${cacheReadPositive} of ${calls} calls); no decisive provenance evidence.` };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let rootStat;
  try {
    rootStat = fs.statSync(args.root);
  } catch {
    console.error(`root not found: ${args.root}`);
    process.exit(1);
  }
  if (!rootStat.isDirectory()) {
    console.error(`root not found: ${args.root}`);
    process.exit(1);
  }

  const stats = {
    files: 0, lines: 0, malformed: 0, missingMeta: 0,
    calls: 0, usageAbsent: 0, streamingChunkDisagreement: 0,
    snapshot: 'missing',
  };
  const byModel = new Map(); // model -> { split, keySignatures:Map, providerSignals:Map }
  const byAgentType = new Map();
  const rawForCrossCheck = new Map(); // model -> { calls, cacheRead, cacheWrite, cacheReadKeyAbsent }

  const modelBucket = (model) => {
    let bucket = byModel.get(model);
    if (!bucket) {
      bucket = { split: newSplit(), keySignatures: new Map(), providerSignals: new Map() };
      byModel.set(model, bucket);
    }
    return bucket;
  };
  const agentTypeBucket = (agentType) => {
    let bucket = byAgentType.get(agentType);
    if (!bucket) {
      bucket = newSplit();
      byAgentType.set(agentType, bucket);
    }
    return bucket;
  };

  const files = transcriptFiles(args.root);
  for (const fileInfo of files) {
    stats.files += 1;
    const meta = fileInfo.isAgent ? await readMeta(fileInfo.metaFile) : null;
    if (fileInfo.isAgent && !meta) stats.missingMeta += 1;
    const agentType = fileInfo.isAgent ? (meta?.agentType ?? 'unknown') : 'main';
    // Streaming chunks share message.id; last chunk wins, disagreement counted (SPEC §10).
    const chunks = new Map();

    await readJsonl(fileInfo.file, stats, (record) => {
      if (record?.type !== 'assistant') return;
      const message = record.message ?? {};
      const model = message.model ?? record.model ?? 'unknown';
      const usage = message.usage && typeof message.usage === 'object' ? message.usage : null;
      const read = classifyCacheMetric(usage, ...READ_KEYS);
      const write = classifyCacheMetric(usage, ...WRITE_KEYS);
      const key = message.id ?? record.requestId;
      const mapKey = key != null ? String(key) : `line:${stats.lines}`;
      const prior = chunks.get(mapKey);
      const disagree = Boolean(prior) && (
        prior.read.state !== read.state || prior.read.value !== read.value
        || prior.write.state !== write.state || prior.write.value !== write.value
      );
      chunks.set(mapKey, {
        model, agentType, usage, read, write,
        messageId: message.id, requestId: record.requestId,
        disagree: Boolean(prior?.disagree) || disagree,
      });
    });

    for (const chunk of chunks.values()) {
      const bucket = modelBucket(chunk.model);
      const agentSplit = agentTypeBucket(chunk.agentType);
      tallySplit(bucket.split, chunk.usage, chunk.read, chunk.write);
      tallySplit(agentSplit, chunk.usage, chunk.read, chunk.write);
      stats.calls += 1;
      if (!chunk.usage) stats.usageAbsent += 1;
      if (chunk.disagree) {
        bucket.split.streamingChunkDisagreement = (bucket.split.streamingChunkDisagreement ?? 0) + 1;
        stats.streamingChunkDisagreement += 1;
      }
      const signature = chunk.usage ? Object.keys(chunk.usage).sort().join(',') : '(usage-absent)';
      bucket.keySignatures.set(signature, (bucket.keySignatures.get(signature) ?? 0) + 1);
      const signals = signalsFor({ requestId: chunk.requestId }, { id: chunk.messageId }, chunk.usage);
      if (signals.length === 0) {
        bucket.providerSignals.set('unknown', (bucket.providerSignals.get('unknown') ?? 0) + 1);
      } else {
        for (const signal of signals) {
          bucket.providerSignals.set(signal, (bucket.providerSignals.get(signal) ?? 0) + 1);
        }
      }
      // Raw totals mirror the snapshot's absent->0 coercion so cross-check is apples-to-apples;
      // the absent count beside them exposes the coercion (FR-012).
      let raw = rawForCrossCheck.get(chunk.model);
      if (!raw) {
        raw = { calls: 0, cacheRead: 0, cacheWrite: 0, cacheReadKeyAbsent: 0 };
        rawForCrossCheck.set(chunk.model, raw);
      }
      raw.calls += 1;
      raw.cacheRead += chunk.read.value;
      raw.cacheWrite += chunk.write.value;
      if (chunk.read.state === 'absent') raw.cacheReadKeyAbsent += 1;
    }
  }

  // ---- snapshot cross-check (FR-012) ----
  const snapshotCrossCheck = {};
  let snapshotByModel = null;
  if (args.snapshot) {
    try {
      const snapshot = JSON.parse(fs.readFileSync(args.snapshot, 'utf8'));
      snapshotByModel = snapshot?.metrics?.byModel ?? null;
      stats.snapshot = snapshotByModel ? 'loaded' : 'missing';
    } catch {
      stats.snapshot = 'missing';
    }
  }
  if (snapshotByModel) {
    const models = new Set([...Object.keys(snapshotByModel), ...rawForCrossCheck.keys()]);
    let mismatches = 0;
    for (const model of [...models].sort()) {
      const snap = snapshotByModel[model] ?? null;
      const raw = rawForCrossCheck.get(model) ?? { calls: 0, cacheRead: 0, cacheWrite: 0, cacheReadKeyAbsent: 0 };
      const entry = {
        snapshot: {
          calls: snap?.calls ?? 0, cacheRead: snap?.cacheRead ?? 0, cacheWrite: snap?.cacheWrite ?? 0,
          presentInSnapshot: Boolean(snap),
        },
        raw: {
          calls: raw.calls, cacheRead: raw.cacheRead, cacheWrite: raw.cacheWrite,
          cacheReadKeyAbsent: raw.cacheReadKeyAbsent,
        },
        matches: Boolean(snap)
          && snap.calls === raw.calls
          && (snap.cacheRead ?? 0) === raw.cacheRead
          && (snap.cacheWrite ?? 0) === raw.cacheWrite,
      };
      if (!entry.matches) mismatches += 1;
      snapshotCrossCheck[model] = entry;
    }
    stats.snapshotMismatches = mismatches;
  }

  // ---- alias groups (FR-013) ----
  const aliasGroups = [];
  const groups = [...DEFAULT_ALIAS_GROUPS];
  for (const pair of args.alias) {
    const [alias, canonical] = String(pair).split('=');
    if (!alias || !canonical) continue;
    const group = groups.find((entry) => entry.canonical === canonical);
    if (group) {
      if (!group.aliases.includes(alias)) group.aliases.push(alias);
    } else {
      groups.push({ canonical, aliases: [alias, canonical] });
    }
  }
  for (const group of groups) {
    const present = group.aliases.filter((alias) => byModel.has(alias));
    const signaturesByAlias = Object.fromEntries(present.map((alias) => [
      alias, [...byModel.get(alias).keySignatures.keys()].sort(),
    ]));
    const distinct = new Set(present.map((alias) => JSON.stringify(signaturesByAlias[alias])));
    aliasGroups.push({
      canonical: group.canonical,
      aliases: present,
      aliasSignatureDiffers: present.length >= 2 && distinct.size > 1,
      keySignaturesByAlias: signaturesByAlias,
    });
  }

  // ---- largest uncached groups, quantified from the snapshot (FR-013) ----
  const largestGroupsMethod = 'Two largest snapshot.byModel groups by uncached tokens. Verdict defaults to UNKNOWN; upgraded to recording-difference only when cache_read key is absent on ALL raw calls (snapshot zero = coercion artifact), or to real-cost only when the key is present with explicit 0 on ALL raw calls. Cache-read ratio is never treated as a quota-savings ratio.';
  const largestGroups = [];
  if (snapshotByModel) {
    const totals = Object.entries(snapshotByModel)
      .map(([model, entry]) => ({ model, uncached: Number(entry?.uncached) || 0 }))
      .sort((a, b) => b.uncached - a.uncached);
    const totalUncached = totals.reduce((sum, entry) => sum + entry.uncached, 0);
    for (const { model, uncached } of totals.slice(0, 2)) {
      const split = byModel.has(model) ? bucketFor(byModel.get(model).split) : null;
      const { verdict, evidence } = verdictFor(split);
      largestGroups.push({
        model,
        snapshotUncached: uncached,
        shareOfUncached: totalUncached > 0 ? Number((uncached / totalUncached).toFixed(4)) : 0,
        sharePercent: totalUncached > 0 ? Number(((uncached / totalUncached) * 100).toFixed(1)) : 0,
        verdict,
        evidence,
      });
    }
  }

  // ---- notes: every claim line carries an evidence label ----
  const notes = [
    '[OBSERVED] Absent usage/cache keys are counted as absent and are never merged into zero buckets; per-model usageAbsent + cacheReadKeyAbsent + cacheReadZero + cacheReadPositive equals calls.',
    '[ESTIMATED] Usage values present but non-numeric or negative are treated as absent (unusable recording); rule applied uniformly.',
    '[UNKNOWN] Provider/gateway identity is never derived from the model name (FR-013); providerSignals lists only signals present in records (id prefix shape, provider-ish top-level keys, non-core usage keys), with "unknown" when none.',
    '[OBSERVED] Streaming chunks sharing a message.id collapse to the last chunk; any differing cache values among its chunks increment streamingChunkDisagreement (SPEC §10).',
    '[OBSERVED] Cache-read ratio in this analysis is a recording statistic and is never treated as a quota-savings ratio (FR-013).',
  ];
  if (stats.snapshot === 'missing') {
    notes.push(`[UNKNOWN] Snapshot not found or unreadable at ${args.snapshot}; snapshotCrossCheck and largestGroups were skipped.`);
  } else {
    notes.push(`[OBSERVED] Snapshot cross-check compared ${Object.keys(snapshotCrossCheck).length} models; ${stats.snapshotMismatches} mismatched on calls/cacheRead/cacheWrite totals.`);
    notes.push('[UNKNOWN] Largest-group verdicts default to UNKNOWN unless the provenance split in this JSON is decisive (see largestGroupsMethod).');
  }
  for (const group of aliasGroups) {
    if (group.aliases.length >= 2) {
      notes.push(`[${group.aliasSignatureDiffers ? 'OBSERVED' : 'UNKNOWN'}] Alias group ${group.aliases.join(' vs ')}: usage key signatures ${group.aliasSignatureDiffers ? 'differ' : 'do not differ or cannot be compared'} across alias forms.`);
    }
  }

  const result = {
    schema: 'c100-usage-provenance/v1',
    generatedAt: new Date().toISOString(),
    root: args.root,
    snapshot: stats.snapshot === 'loaded' ? args.snapshot : null,
    stats,
    snapshotCrossCheck,
    byModel: Object.fromEntries([...byModel.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([model, bucket]) => {
      const entry = bucketFor(bucket.split);
      entry.streamingChunkDisagreement = bucket.split.streamingChunkDisagreement ?? 0;
      entry.keySignatures = Object.fromEntries([...bucket.keySignatures.entries()].sort(([a], [b]) => a.localeCompare(b)));
      entry.providerSignals = Object.fromEntries([...bucket.providerSignals.entries()].sort(([a], [b]) => a.localeCompare(b)));
      return [model, entry];
    })),
    aliasGroups,
    largestGroups,
    largestGroupsMethod,
    byAgentType: Object.fromEntries([...byAgentType.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([agentType, split]) => [agentType, bucketFor(split)])),
    notes,
  };

  fs.mkdirSync(path.dirname(path.resolve(args.out)), { recursive: true });
  fs.writeFileSync(path.resolve(args.out), `${JSON.stringify(result, null, 2)}\n`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
