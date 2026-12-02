#!/usr/bin/env node
// TASK-C100-003 — feature-implementer per-invocation cost attribution (SPEC C100 FR-003).
// Analysis-only, read-only over the transcript corpus: no LLM calls, no runtime/schema changes.
// Per feature-implementer invocation: calls, uncached (input + cacheWrite, metrics.mjs formula),
// context growth, prompt-size complexity tier, files-changed/tests-run from raw Edit/Write/Bash
// tool_use blocks (paths only as sha1-12), outcome/review/rework signals else literal `unknown`.
// Cross-checks the invocation count against docs/analysis/subagent-cost-report.json byType.
// Every non-derivable metric is `unknown`, never 0 (PLAN §3 ambiguity default).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadCorpus } from '../subagent-cost/reader.mjs';

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, '..', '..', '..');
const DEFAULT_ROOT = process.env.HOME
  ? path.join(process.env.HOME, '.claude', 'projects', '-Volumes-KHOA-EXTENAL-WORKING-PROJECT-WORKING-UKit')
  : null;
const DEFAULT_OUT = path.join(REPO_ROOT, 'docs', 'analysis', 'c100', 'implementer.json');
const DEFAULT_SNAPSHOT = path.join(REPO_ROOT, 'docs', 'analysis', 'subagent-cost-report.json');

const AGENT_TYPE = 'feature-implementer';
// Documented complexity tiers: delegated-prompt token estimate (loadCorpus promptTokensEst,
// ceil(chars/4)). Boundaries are inclusive-exclusive so assignment is deterministic.
const TIER_ORDER = ['small', 'medium', 'large', 'unattributed'];
const tierFor = (promptTokensEst) => (promptTokensEst == null
  ? 'unattributed'
  : promptTokensEst < 500 ? 'small' : promptTokensEst < 2000 ? 'medium' : 'large');
// ESTIMATED matcher for Bash tool_use blocks counted as test executions; command text is never
// emitted, only the count and the canonical runner names that matched.
const RUNNER_RE = /\b(yarn test|npm test|npm run test|npx vitest|npx jest|vitest|jest|pytest|python3? -m pytest|go test|cargo test|make test)\b/i;

const sha1 = (value) => createHash('sha1').update(value).digest('hex').slice(0, 12);

function parseArgs(args) {
  const opts = {};
  const allowed = new Set(['--root', '--out', '--snapshot']);
  for (let i = 0; i < args.length; i += 1) {
    const flag = args[i];
    if (!allowed.has(flag)) throw new Error(`bad flag: ${flag}`);
    const value = args[i + 1];
    if (!value || value.startsWith('--')) throw new Error(`missing value for ${flag}`);
    if (opts[flag]) throw new Error(`duplicate flag: ${flag}`);
    opts[flag] = value;
    i += 1;
  }
  return opts;
}

/** Same traversal as reader.transcriptFiles, restricted to agent transcripts. */
function listAgentTranscripts(root) {
  const files = [];
  const entries = fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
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
      if (!agentEntry.isFile() || !agentEntry.name.endsWith('.jsonl')) continue;
      const stem = agentEntry.name.slice(0, -'.jsonl'.length);
      files.push({
        file: path.join(subagentsDir, agentEntry.name),
        metaFile: path.join(subagentsDir, `${stem}.meta.json`),
        key: path.join(entry.name, 'subagents', agentEntry.name),
        sessionId: entry.name,
        agentId: stem.replace(/^agent-/, ''),
      });
    }
  }
  return files;
}

async function readMeta(file) {
  try {
    const value = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

const explicitOutcome = (record) => {
  if (typeof record?.outcome === 'string' && record.outcome) return record.outcome;
  if (record?.subtype === 'success' || record?.subtype === 'error' || record?.subtype === 'failure') return record.subtype;
  return null;
};

/**
 * Raw pass over feature-implementer agent transcripts only. Collects Edit/Write file_path
 * hashes, test-runner Bash counts and explicit outcome signals. Assistant records sharing a
 * message.id dedupe last-wins (same rule as reader.mjs). Read-only.
 */
async function rawToolPass(root) {
  const byKey = new Map();
  let filesScanned = 0;
  let implementerFiles = 0;
  for (const info of listAgentTranscripts(root)) {
    filesScanned += 1;
    const meta = await readMeta(info.metaFile);
    if ((meta?.agentType ?? null) !== AGENT_TYPE) continue;
    implementerFiles += 1;
    const entry = { fileHashes: new Set(), testRunners: new Set(), testsExecuted: 0, toolUseSeen: false, outcome: null };
    const stream = fs.createReadStream(info.file, { encoding: 'utf8' });
    const lines = readline.createInterface({ input: stream, crlfDelay: Infinity });
    let lineNumber = 0;
    const assistants = new Map(); // message.id -> record, last chunk wins (reader.mjs convention)
    let orderedKeys = [];
    try {
      for await (const line of lines) {
        lineNumber += 1;
        if (!line.trim()) continue;
        let record;
        try {
          record = JSON.parse(line);
        } catch {
          continue; // malformed lines are counted by loadCorpus (stats.malformed)
        }
        if (entry.outcome == null) entry.outcome = explicitOutcome(record);
        if (record.type !== 'assistant') continue;
        const message = record.message ?? {};
        const dedupeKey = message.id ?? record.requestId ?? record.uuid ?? `line:${lineNumber}`;
        if (!assistants.has(dedupeKey)) orderedKeys.push(dedupeKey);
        assistants.set(dedupeKey, record);
      }
    } finally {
      lines.close();
      stream.destroy();
    }
    for (const key of orderedKeys) {
      const message = assistants.get(key).message ?? {};
      for (const part of message.content ?? []) {
        if (part?.type !== 'tool_use') continue;
        entry.toolUseSeen = true;
        if ((part.name === 'Edit' || part.name === 'Write') && typeof part.input?.file_path === 'string' && part.input.file_path) {
          entry.fileHashes.add(sha1(part.input.file_path));
        }
        if (part.name === 'Bash' && typeof part.input?.command === 'string') {
          const match = RUNNER_RE.exec(part.input.command);
          if (match) {
            entry.testsExecuted += 1;
            entry.testRunners.add(match[1].toLowerCase());
          }
        }
      }
    }
    byKey.set(info.key, entry);
  }
  return { byKey, filesScanned, implementerFiles };
}

const agentFileKey = (agent) => path.join(agent.sessionId, 'subagents', `agent-${agent.agentId}.jsonl`);

function buildInvocations(corpus, raw) {
  const callsByAgent = new Map();
  for (const call of corpus.calls) {
    if (call.agentId == null || call.agentType !== AGENT_TYPE) continue;
    const key = `${call.sessionId}\u0000${call.agentId}`;
    if (!callsByAgent.has(key)) callsByAgent.set(key, []);
    callsByAgent.get(key).push(call);
  }
  const rows = corpus.agents
    .filter((agent) => agent.agentType === AGENT_TYPE)
    .map((agent) => {
      const calls = (callsByAgent.get(`${agent.sessionId}\u0000${agent.agentId}`) ?? [])
        .slice()
        .sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0) || String(a.id ?? '').localeCompare(String(b.id ?? '')));
      const uncached = calls.reduce((sum, call) => sum + (call.input ?? 0) + (call.cacheWrite ?? 0), 0);
      const inputSide = calls.reduce((sum, call) => sum + (call.input ?? 0) + (call.cacheRead ?? 0) + (call.cacheWrite ?? 0), 0);
      const output = calls.reduce((sum, call) => sum + (call.output ?? 0), 0);
      const first = (calls[0]?.input ?? 0) + (calls[0]?.cacheWrite ?? 0);
      const cumulativeLast = uncached;
      const contextGrowth = calls.length >= 2
        ? { tokensPerCall: (cumulativeLast - first) / (calls.length - 1), label: 'ESTIMATED' }
        : { tokensPerCall: null, label: 'UNKNOWN' };
      const rawEntry = raw.byKey.get(agentFileKey(agent)) ?? null;
      const filesChanged = rawEntry ? rawEntry.fileHashes.size : null;
      const filesChangedBasis = rawEntry
        ? (rawEntry.toolUseSeen ? 'OBSERVED' : 'OBSERVED_ZERO_TOOL_USE')
        : 'UNKNOWN';
      const testsExecuted = rawEntry ? rawEntry.testsExecuted : null;
      const testsExecutedBasis = rawEntry
        ? (rawEntry.toolUseSeen ? 'OBSERVED' : 'OBSERVED_ZERO_TOOL_USE')
        : 'UNKNOWN';
      return {
        agentId: agent.agentId,
        sessionId: agent.sessionId,
        turnId: agent.turnId,
        tier: tierFor(agent.promptTokensEst),
        promptTokensEst: agent.promptTokensEst ?? null,
        promptHash: agent.promptHash ?? null,
        calls: calls.length,
        uncached,
        inputSide,
        output,
        contextGrowth,
        filesChanged,
        filesChangedBasis,
        fileHashes: rawEntry ? [...rawEntry.fileHashes].sort() : [],
        testsExecuted,
        testsExecutedBasis,
        testRunners: rawEntry ? [...rawEntry.testRunners].sort() : [],
        outcome: rawEntry?.outcome ?? 'unknown',
        reviewFindings: 'unknown',
        rework: agent.promptHash == null ? 'unknown' : null, // resolved in second pass below
        firstTs: agent.firstTs ?? null,
      };
    });
  rows.sort((a, b) => a.sessionId.localeCompare(b.sessionId) || a.agentId.localeCompare(b.agentId));
  // rework: an EARLIER feature-implementer invocation in the same session carries the same
  // promptHash — this invocation is the repeat (ESTIMATED signal, never guessed otherwise).
  const bySessionPrompt = new Map();
  for (const row of rows) {
    if (row.promptHash == null) continue;
    const key = `${row.sessionId}\u0000${row.promptHash}`;
    if (!bySessionPrompt.has(key)) bySessionPrompt.set(key, []);
    bySessionPrompt.get(key).push(row);
  }
  for (const group of bySessionPrompt.values()) {
    group.sort((a, b) => ((a.firstTs ?? 0) - (b.firstTs ?? 0)) || a.agentId.localeCompare(b.agentId));
    for (let i = 1; i < group.length; i += 1) group[i].rework = 'repeated-prompt';
  }
  for (const row of rows) {
    if (row.rework == null) row.rework = 'none-observed';
    delete row.firstTs; // internal ordering field, not part of the emitted contract
  }
  return rows;
}

const emptySplit = () => ({ invocations: 0, calls: 0, uncached: 0 });
const addTo = (split, row) => {
  split.invocations += 1;
  split.calls += row.calls;
  split.uncached += row.uncached;
};

function buildByTier(invocations) {
  const byTier = new Map();
  for (const tier of TIER_ORDER) byTier.set(tier, { tier, invocations: 0, calls: 0, uncached: 0, withFilesChanged: 0, withTestsExecuted: 0 });
  for (const row of invocations) {
    const bucket = byTier.get(row.tier);
    bucket.invocations += 1;
    bucket.calls += row.calls;
    bucket.uncached += row.uncached;
    if (row.filesChangedBasis === 'OBSERVED' && row.filesChanged > 0) bucket.withFilesChanged += 1;
    if (row.testsExecutedBasis === 'OBSERVED' && row.testsExecuted > 0) bucket.withTestsExecuted += 1;
  }
  return TIER_ORDER
    .filter((tier) => byTier.get(tier).invocations > 0)
    .map((tier) => {
      const bucket = byTier.get(tier);
      bucket.avgCallsPerInvocation = bucket.invocations ? bucket.calls / bucket.invocations : null;
      bucket.avgUncachedPerInvocation = bucket.invocations ? bucket.uncached / bucket.invocations : null;
      return bucket;
    });
}

/** Newest mtime across top-level corpus entries (files and session dirs), ISO or null. */
function newestTranscriptMtime(root) {
  let newest = null;
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return null;
  }
  const consider = (target) => {
    try {
      const mtime = fs.statSync(target).mtime;
      if (newest == null || mtime > newest) newest = mtime;
    } catch {
      // unreadable entry: not evidence, skip
    }
  };
  for (const entry of entries) {
    consider(path.join(root, entry.name));
    if (!entry.isDirectory()) continue;
    // New sub-agent transcripts change <session>/subagents (and their own mtime), never the session dir.
    const subagentsDir = path.join(root, entry.name, 'subagents');
    let subagentEntries = [];
    try { subagentEntries = fs.readdirSync(subagentsDir); } catch { continue; }
    consider(subagentsDir);
    for (const name of subagentEntries) consider(path.join(subagentsDir, name));
  }
  return newest ? newest.toISOString() : null;
}

function buildCrossCheck(snapshotPath, invocations, rawTotals, root) {
  let snapshot;
  try {
    snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  } catch {
    return {
      snapshotPath, available: false,
      note: `[UNKNOWN] snapshot unreadable at ${snapshotPath}; invocation-count cross-check skipped, no comparison asserted.`,
    };
  }
  const snap = snapshot?.metrics?.byType?.[AGENT_TYPE] ?? null;
  const snapshotGeneratedAt = typeof snapshot?.generatedAt === 'string' ? snapshot.generatedAt : null;
  const newestMtime = newestTranscriptMtime(root);
  const matches = Boolean(snap) && snap.agents === invocations.length;
  const result = {
    snapshotPath,
    available: true,
    snapshot: {
      presentInSnapshot: Boolean(snap),
      generatedAt: snapshotGeneratedAt,
      agents: snap?.agents ?? null,
      calls: snap?.calls ?? null,
      uncached: snap?.uncached ?? null,
    },
    raw: { invocations: invocations.length, calls: rawTotals.calls, uncached: rawTotals.uncached },
    newestTranscriptMtime: newestMtime,
    invocationCountMatches: matches,
    callsMatches: Boolean(snap) && snap.calls === rawTotals.calls,
    uncachedMatches: Boolean(snap) && snap.uncached === rawTotals.uncached,
  };
  if (!matches && snapshotGeneratedAt != null && newestMtime != null && newestMtime > snapshotGeneratedAt) {
    result.driftEvidence = `[OBSERVED] newest corpus transcript mtime ${newestMtime} postdates snapshot generatedAt ${snapshotGeneratedAt}; the corpus grew after the snapshot was generated, so a higher raw count is consistent with post-snapshot invocations (difference reported, never reconciled).`;
  }
  return result;
}

export async function buildOutputs(root, { snapshotPath = DEFAULT_SNAPSHOT } = {}) {
  const corpus = await loadCorpus(root);
  const raw = await rawToolPass(root);
  const invocations = buildInvocations(corpus, raw);
  const byTier = buildByTier(invocations);
  const totals = emptySplit();
  for (const row of invocations) addTo(totals, row);

  const productive = emptySplit();
  const overhead = emptySplit();
  const unclassified = emptySplit();
  for (const row of invocations) {
    if (row.filesChangedBasis === 'UNKNOWN') addTo(unclassified, row);
    else if (row.filesChanged === 0 || row.rework === 'repeated-prompt') addTo(overhead, row);
    else addTo(productive, row);
  }

  const crossCheck = buildCrossCheck(snapshotPath, invocations, totals, root);

  const method = {
    source: 'loadCorpus() from scripts/audit/subagent-cost/reader.mjs joined per agent, plus one read-only raw pass over feature-implementer agent transcripts for Edit/Write/Bash tool_use blocks',
    uncached: 'per call = input_tokens + cache_creation_input_tokens (same formula as scripts/audit/subagent-cost/metrics.mjs). The reader coerces absent usage keys to 0 — that coercion is quantified in TASK-C100-001 and documented here, not re-fixed (out of scope).',
    contextGrowth: '(uncached of last call - uncached of first call) / (calls - 1) tokens per call; ESTIMATED; literal unknown label when calls < 2 (SPEC §10 single-call agents)',
    tiers: 'complexity tier is a prompt-size proxy, NOT a measure of task value: delegated-prompt token estimate from loadCorpus (ceil(chars/4)) -> small <500, medium 500-1999, large >=2000, unattributed when no parent link yields no delegated prompt; boundaries inclusive-exclusive so assignment is deterministic; ESTIMATED',
    filesChanged: 'distinct sha1-12 hashes of tool_use input.file_path where tool name is Edit or Write; OBSERVED count when tool_use blocks exist, OBSERVED_ZERO_TOOL_USE (literal 0, zero tool_use blocks seen in the transcript) or UNKNOWN when the transcript could not be read; path text never emitted',
    testsExecuted: 'count of Bash tool_use blocks whose input.command matches the documented runner regex (yarn test|npm test|npm run test|npx vitest|npx jest|vitest|jest|pytest|python -m pytest|go test|cargo test|make test); ESTIMATED matcher; command text never emitted, only counts and matched runner names',
    outcome: 'explicit record.outcome or subtype success|error|failure in the agent transcript only; otherwise the literal unknown (never guessed)',
    reviewFindings: 'no reviewer-to-invocation linkage exists in raw transcripts; the literal unknown for every invocation (FR-003 else-unknown rule)',
    rework: 'repeated-prompt when an EARLIER feature-implementer invocation in the same session carries the identical promptHash (this invocation repeated work; ESTIMATED); none-observed otherwise; unknown when promptHash is null (no parent link, cannot compare)',
    productiveVsOverhead: 'productive = filesChangedBasis OBSERVED with filesChanged >= 1 and rework != repeated-prompt (verifiable artifact, no repeated-work signal). overhead = OBSERVED filesChanged == 0 (no artifact) or rework == repeated-prompt (identical prompt already ran). unclassified = filesChangedBasis UNKNOWN. Rule-based split (ESTIMATED); no percentage is emitted anywhere in this JSON (a saving % would require a calc: line per FR-009).',
    crossCheck: 'invocation count compared with docs/analysis/subagent-cost-report.json metrics.byType["feature-implementer"].agents; mismatch is reported with both values as a finding, never silently reconciled; when the newest corpus transcript mtime postdates the snapshot generatedAt, that OBSERVED drift evidence is attached (post-snapshot invocations), otherwise the mismatch stays unexplained ([UNKNOWN])',
    privacy: 'prompt text, delegated prompts, descriptions and file paths are never emitted; only sha1-12 hashes, token estimates and counts',
  };

  const labels = {
    calls: 'OBSERVED', uncached: 'OBSERVED (reader absent-key coercion documented in method.uncached)',
    contextGrowth: 'ESTIMATED; UNKNOWN when calls < 2', tier: 'ESTIMATED prompt-size proxy',
    filesChanged: 'OBSERVED | OBSERVED_ZERO_TOOL_USE | UNKNOWN', testsExecuted: 'OBSERVED | OBSERVED_ZERO_TOOL_USE | UNKNOWN',
    outcome: 'UNKNOWN unless explicit signal', reviewFindings: 'UNKNOWN (no linkage signal in transcripts)',
    rework: 'ESTIMATED repeated-prompt | none-observed | unknown', productiveVsOverhead: 'ESTIMATED rule-based split, counts only',
    crossCheck: 'OBSERVED',
  };

  const notes = [
    '[OBSERVED] Absent usage keys are never treated as measurements; uncached inherits the reader coercion documented in method.uncached and TASK-C100-001 quantifies it.',
    '[OBSERVED] filesChanged/testsExecuted come from raw tool_use blocks only; zero tool_use blocks is an OBSERVED zero (basis OBSERVED_ZERO_TOOL_USE), while an unreadable transcript is UNKNOWN — missing data is never written as 0.',
    '[UNKNOWN] reviewFindings is the literal unknown for every invocation: raw transcripts carry no reviewer-to-invocation linkage signal (FR-003 else-unknown rule).',
    '[ESTIMATED] Complexity tiers, context growth, the test-runner matcher and the rework signal are documented heuristics; none is a measure of task value or a policy threshold.',
    '[OBSERVED] Privacy: prompt text and file paths never appear in this JSON; only sha1-12 hashes and estimates.',
  ];
  if (!crossCheck.available) {
    notes.push(crossCheck.note);
  } else if (!crossCheck.snapshot.presentInSnapshot) {
    notes.push(`[UNKNOWN] Snapshot has no metrics.byType["${AGENT_TYPE}"] entry; invocation-count cross-check cannot assert a match (raw invocations=${invocations.length}).`);
  } else {
    notes.push(`[OBSERVED] Snapshot cross-check: raw invocations=${invocations.length} vs snapshot agents=${crossCheck.snapshot.agents} — ${crossCheck.invocationCountMatches ? 'match' : 'MISMATCH; both values reported as a finding, not reconciled'}.`);
    if (crossCheck.driftEvidence) notes.push(crossCheck.driftEvidence);
    else if (!crossCheck.invocationCountMatches) notes.push('[UNKNOWN] Invocation-count mismatch has no drift evidence (snapshot generatedAt or corpus mtimes unavailable); the difference is reported, not explained away.');
  }

  return {
    schema: 'c100-implementer-attribution/v1',
    generatedAt: new Date().toISOString(),
    root: path.resolve(root),
    stats: {
      agentFilesScanned: raw.filesScanned,
      featureImplementerFiles: raw.implementerFiles,
      invocations: invocations.length,
      calls: totals.calls,
      missingMeta: corpus.stats.missingMeta,
      malformed: corpus.stats.malformed,
      corpusUnattributed: corpus.stats.unattributed,
    },
    method,
    labels,
    invocations,
    byTier,
    summary: {
      invocations: invocations.length,
      calls: totals.calls,
      uncached: totals.uncached,
      inputSide: invocations.reduce((sum, row) => sum + row.inputSide, 0),
      output: invocations.reduce((sum, row) => sum + row.output, 0),
      productive: { ...productive, rule: method.productiveVsOverhead.split('. overhead')[0] },
      overhead: { ...overhead, rule: 'OBSERVED filesChanged == 0 (no verifiable artifact) or rework == repeated-prompt (identical prompt already ran); ESTIMATED' },
      unclassified: { ...unclassified, rule: 'filesChangedBasis UNKNOWN (transcript unreadable); never guessed' },
      crossCheck,
    },
    notes,
  };
}

export async function main(args) {
  let opts;
  try {
    opts = parseArgs(args);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
  const root = opts['--root'] ?? DEFAULT_ROOT;
  let rootStat;
  try {
    rootStat = fs.statSync(root);
  } catch {
    process.stderr.write(`root not found: ${root}\n`);
    return 1;
  }
  if (!rootStat.isDirectory()) {
    process.stderr.write(`root not found: ${root}\n`);
    return 1;
  }
  const out = opts['--out'] ?? DEFAULT_OUT;
  const snapshotPath = opts['--snapshot'] ?? DEFAULT_SNAPSHOT;
  const outputs = await buildOutputs(root, { snapshotPath });
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
  fs.writeFileSync(path.resolve(out), `${JSON.stringify(outputs, null, 2)}\n`);
  const cross = outputs.summary.crossCheck;
  process.stdout.write(`invocations: ${outputs.summary.invocations}, calls: ${outputs.summary.calls}, uncached: ${outputs.summary.uncached}\n`);
  process.stdout.write(`byTier: ${outputs.byTier.map((t) => `${t.tier}=${t.invocations}`).join(' ')}\n`);
  process.stdout.write(`crossCheck: available=${cross.available} matches=${cross.invocationCountMatches ?? 'n/a'}\n`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
