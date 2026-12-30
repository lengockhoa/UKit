#!/usr/bin/env node
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  buildCompactMachineKey,
  buildRuntimePaths,
  compactContextBlock,
  estimateTokenCount,
  readJson,
  readPromptCacheEntry,
  recordCompaction,
  writePromptCacheEntry,
} from './token-utils.mjs';
import {
  buildThresholdCompactPlan,
  readCompactPressureState,
  resetCompactPressureState,
  writeCompactPressureState,
  writeThresholdCompactPlan,
} from './compact-threshold.mjs';
import {
  readResumableRun,
  resumableRunSourceFingerprint,
} from './resumable-run.mjs';
import {
  eligible as memoryRecordEligible,
  resolveProjectIdentityMirror,
} from './memory-policy.mjs';
// Optional: a runtime-only tree (no index/) keeps working on the stored evidence list.
let planRequiredEvidence = null;
try {
  ({ planRequiredEvidence } = await import('../index/execution-contracts.mjs'));
} catch {
  planRequiredEvidence = null;
}
import { resolveRecordFreshness } from './memory-freshness.mjs';
import { resetEpoch, startsEpoch } from './epoch-once.mjs';
import { resolveMemoryStage } from './memory-flags.mjs';
import { recallForHook, redactRecallDocs, renderMarkdownDoc } from './memory-recall.mjs';
import { withValidity, staleSuffix } from './memory-validity.mjs';
// Hook-context self-deadline (2.4.1 orphan-leak class): the reinject-context hook passes
// UKIT_HOOK_DEADLINE_MS so a wedged read can never orphan this process past the hook
// budget. Non-hook usage never sets it and is never self-killed.
// SPEC §8 degrade channel: stdout is the only surface the hook consumer reliably
// shows the user; stderr is model-facing. writeSync(1) because a same-tick
// process.exit() can discard a buffered async write on a pipe.
function emitSystemMessage(text) {
  try {
    fsSync.writeSync(1, `${JSON.stringify({ systemMessage: text })}\n`);
  } catch { /* stdout already gone */ }
}

// Degrade in steps: `ready` holds the most important text built so far (the task, its restrictions and next step), so a
// run that is cut short still hands that over instead of only a notice.
let ready = '';
let delivered = false;
// Bookkeeping after the text is out may wait on a lock; the session must not wait with it for the whole deadline.
const AFTER_DELIVERY_MS = 1200;
const SHORTENED_NOTE = '[UKit] This restore was cut short: routing hints and recent command output are missing. Task state on disk: ukit mission status';

function deliverReady() {
  try {
    let rest = Buffer.from(`${ready}\n`, 'utf8');
    while (rest.length) rest = rest.subarray(fsSync.writeSync(1, rest));
  } catch { /* stdout already gone */ }
}

async function deliver(text) {
  delivered = true;
  await new Promise((resolve) => { process.stdout.write(text, () => resolve()); });
  if (HOOK_DEADLINE_MS > 0) setTimeout(() => process.exit(0), AFTER_DELIVERY_MS).unref();
}

const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
  setTimeout(() => {
    if (delivered) process.exit(0);
    if (ready) {
      deliverReady();
      process.exit(0);
    }
    // BUG-C23-04: deadline expiry abandons the configured context reinjection —
    // a degrade, and §8(ii) requires it be announced before the exit.
    emitSystemMessage(
      `UKit reinject-context exceeded its ${HOOK_DEADLINE_MS}ms hook deadline — `
      + 'post-compaction context reinjection skipped this pass (likely stalled filesystem). '
      + 'If this repeats, check the .ukit volume or raise UKIT_HOOK_DEADLINE_MS.',
    );
    process.exit(0);
  }, HOOK_DEADLINE_MS).unref();
}

// Cross-session bound only: route state owned by the CALLING session is restored at any age
// (multi-hour runs compact long after their last prompt).
const STATE_TTL_MS = 24 * 60 * 60 * 1000;
const INLINE_SUMMARY_MAX_SEGMENTS = 5;
const INLINE_SUMMARY_SIGNAL_PATTERNS = [
  /\b(error|fail(?:ed)?|warning|assertionerror|exception|fatal|deprecated|unmet peer|ignored build scripts)\b/i,
  /(^|\s)(src|app|lib|docs|ukit|\.claude|\.codex|tests?)\//i,
  /^\s*FAIL\b/i,
  /^\s*stderr\s*\|/i,
  /^\s*stdout\s*\|/i,
];
const INLINE_SUMMARY_TAIL_PATTERNS = [
  /\b(Test Files|Tests|Packages:|Done in|short test summary info)\b/i,
  /\b(Duration|Start at)\b/i,
];


// TASK-007 (M04.1, FR-015): on compaction resume, consume the SAME C10 record
// route-task persisted (no second format, no master-doc reread). The shared
// route state carries the bounded pointer (routeSummary.resumableRun); the
// record under .ukit/storage/runs/ supplies phase/nextAction/hypotheses.
// Stage 'off' (or absent/malformed) → no read at all. A stale record still
// reinjects its surviving sections — the invalidation already dropped the
// dependent plans. Never throws: resume is advisory.
async function buildResumableRunLines(projectRoot, state, config) {
  try {
    const stage = config?.continuity?.resumableRun?.stage;
    if (typeof stage !== 'string' || stage === 'off') return [];
    const pointer = state?.routeSummary?.resumableRun;
    if (!pointer || typeof pointer.taskId !== 'string' || !pointer.taskId) return [];
    const sourceFingerprint = await resumableRunSourceFingerprint(projectRoot);
    const resumed = await readResumableRun(projectRoot, {
      taskId: pointer.taskId,
      taskBoundary: typeof pointer.taskBoundary === 'string' ? pointer.taskBoundary : undefined,
      sourceFingerprint,
    });
    if (resumed.status === 'absent' || resumed.status === 'invalid') return [];
    const record = resumed.record;
    if (!record) return [];
    const lines = [];
    // BL-024 (session-pickup): the state-verify receipt — record-vs-worktree
    // fingerprint agreement (or the divergent keys) announced before any
    // resumed plan lines, so a cold pickup never trusts the record silently.
    if (resumed.status === 'stale') {
      const keys = Array.isArray(resumed.changed) && resumed.changed.length > 0
        ? resumed.changed.join(', ')
        : 'source/index';
      lines.push(`- Resumed state verify: stale — recorded fingerprints diverge (${keys}); dependent plans were invalidated, completed receipts kept.`);
    } else {
      lines.push('- Resumed state verify: fresh — recorded fingerprints match the live index/config.');
    }
    const phase = String(record.workflow?.phase ?? '').trim();
    if (phase) lines.push(`- Resumed run phase: ${phase}`);
    const nextAction = typeof record.nextAction === 'string' ? record.nextAction.trim() : '';
    if (nextAction) lines.push(`- Resumed next action: ${nextAction}`);
    const plan = (Array.isArray(record.decisions) ? record.decisions : []).find((d) => d && d.type === 'decomposition');
    if (plan && Array.isArray(plan.tasks)) {
      lines.push(`- Resumed decomposition plan (${plan.tasks.length} steps, parent acceptance preserved): dispatch scoped subtasks, do not replan unless sources change`);
      for (const t of plan.tasks.slice(0, 6)) {
        lines.push(`  - ${t.id}: ${(t.files ?? []).join(', ') || 'integration'} deps=[${(t.deps ?? []).join(',')}]`);
      }
    }
    for (const hypothesis of (Array.isArray(record.hypotheses) ? record.hypotheses : []).slice(0, 3)) {
      const text = String(hypothesis ?? '').trim();
      if (text) lines.push(`- Resumed hypothesis: ${text}`);
    }
    return lines;
  } catch {
    return [];
  }
}
// v4 M1: derive from the plan when stamped; pre-M1 states fall back to the stored list.
function stateMissingEvidence(state) {
  const summary = state?.routeSummary;
  if ([1, 2].includes(summary?.executionContract?.planVersion) && typeof planRequiredEvidence === 'function') {
    return unique(planRequiredEvidence(summary.executionContract, summary));
  }
  return unique(summary?.completionState?.missingEvidence ?? []);
}

export const HOST_CONTEXT_CAP = 10000;
// What the steps of the same hook printed before this one counts against the host's limit too (hook-chain-runner.mjs).
// The reserve is for the step after it (a pending owner question).
const SPOKEN_CHARS = Math.max(0, Number(process.env.UKIT_HOOK_CONTEXT_USED) || 0);
// When little is left the reserve is given up, never the limit: the entry stays within 10,000 characters and the
// hint block goes first (finalizeOutput keeps the restored task, cuts the hints).
const ROOM_WITH_RESERVE = SPOKEN_CHARS ? HOST_CONTEXT_CAP - SPOKEN_CHARS - 400 : HOST_CONTEXT_CAP;
const CONTEXT_ROOM = ROOM_WITH_RESERVE >= 1500
  ? ROOM_WITH_RESERVE
  : Math.max(0, Math.min(1500, HOST_CONTEXT_CAP - SPOKEN_CHARS - 1));
// Around a compaction the hint block carries only what this session's route state adds; the fixed rules are in CLAUDE.md
// and AGENTS.md, which the host keeps in context (Fast Classification, Execution Contract, Long-Run Continuity, Index-First Loop).
const HINT_MAX_TOKENS = 240;
const HINT_LINE_CHARS = 420;
const FIXED_RULE_LINE = /^- (?:Continue rule|Execution rule|Post-compact discipline|If Claude hooks block|Context resolver available)\b/;
export const PRECOMPACT_OUTPUT_CAP = 4000;
export const RESCUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

// Resolves to undefined when `work` takes longer than `ms`. The caller goes on with what it has.
async function within(work, ms) {
  let timer;
  try {
    return await Promise.race([work, new Promise((resolve) => { timer = setTimeout(resolve, ms); })]);
  } finally { clearTimeout(timer); }
}
// The settings and the rescue bundle add to the task; neither may hold it back.
const OPTIONAL_READ_MS = 400;

// WP-R3: a fresh rescue bundle is appended to the SessionStart restoration output once per session
// (hash dedupe marker). Returns '' when absent, stale, already injected, unreadable or too slow to read; a bundle that
// was too slow is not marked, so the next start can still show it.
export async function readRescueInjection(projectRoot, sessionId, now = Date.now()) {
  const dir = path.join(projectRoot, '.ukit', 'storage', 'rescue');
  const markerFile = path.join(dir, 'injected.json');
  const read = async () => {
    const latest = JSON.parse(await fs.readFile(path.join(dir, 'latest.json'), 'utf8'));
    const created = Date.parse(latest.createdAt);
    if (!latest.bundlePath || !latest.sha256 || !Number.isFinite(created) || now - created > RESCUE_MAX_AGE_MS) return null;
    const sid = String(sessionId || 'unknown').replace(/[^A-Za-z0-9_.-]/g, '_').slice(0, 80);
    let marker = {};
    try { marker = JSON.parse(await fs.readFile(markerFile, 'utf8')) || {}; } catch { /* first injection */ }
    if (marker[sid] === latest.sha256) return null;
    const text = await fs.readFile(latest.bundlePath, 'utf8');
    const keys = Object.keys(marker).slice(-15);
    const next = Object.fromEntries(keys.map((k) => [k, marker[k]]));
    next[sid] = latest.sha256;
    return { text, next };
  };
  try {
    const found = await within(read(), OPTIONAL_READ_MS);
    if (!found) return '';
    await within(fs.writeFile(markerFile, JSON.stringify(found.next)), OPTIONAL_READ_MS);
    return found.text.slice(0, 6000).replace(/[\uD800-\uDBFF]$/, '');
  } catch { return ''; }
}

// WP4: mission continuity glue. Fail-open — any error degrades to the pre-WP4 behavior.
async function missionHooks() {
  return import(new URL('./mission/hooks.mjs', import.meta.url).href);
}
export async function missionPreCompact(projectRoot, payload, options = {}) {
  try { return await (await missionHooks()).preCompactStep({ projectRoot, payload, ...options }); } catch { return ''; }
}
export async function missionRestore(projectRoot, payload, rescue = '', options = {}) {
  try { return await (await missionHooks()).sessionRestoreStep({ projectRoot, payload, rescue, ...options }); } catch { return String(rescue || '').slice(0, 6000).replace(/[\uD800-\uDBFF]$/, ''); }
}

// The task first, then the rescue bundle: `ready` holds the task before the bundle is looked for.
async function restoreWithRescue(projectRoot, payload, options) {
  const mission = await missionRestore(projectRoot, payload, '', options);
  const rescue = await readRescueInjection(projectRoot, payload.session_id);
  if (!rescue) return mission;
  try { return (await missionHooks()).joinRescue(mission, rescue); } catch { return mission || rescue; }
}

export function capSummaryInstructions(output, cap = PRECOMPACT_OUTPUT_CAP) {
  if (output.length <= cap) return output;
  let end = Math.max(0, cap - 1);
  // Never cut between the halves of a surrogate pair: a lone high surrogate is invalid text.
  const last = output.charCodeAt(end - 1);
  if (end > 0 && last >= 0xd800 && last <= 0xdbff) end -= 1;
  return `${output.slice(0, end)}…`;
}

async function main() {
  const projectRoot = process.env.CLAUDE_PROJECT_DIR && path.isAbsolute(process.env.CLAUDE_PROJECT_DIR)
    ? process.env.CLAUDE_PROJECT_DIR
    : process.cwd();
  const configRead = loadRuntimeConfig(projectRoot);
  // Session-scoped pressure bookkeeping: this PreCompact run must zero ONLY the calling
  // session's record. Reading stdin here is safe — the harness payload is modest and this
  // process owns it exclusively.
  const rawHookInput = await (async () => {
    if (process.stdin.isTTY) return '';
    const chunks = [];
    for await (const chunk of process.stdin) {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  })();
  const hookPayload = (() => {
    try {
      return JSON.parse(rawHookInput || '{}');
    } catch {
      return {};
    }
  })();
  const hookEvent = typeof hookPayload.hook_event_name === 'string' ? hookPayload.hook_event_name : '';
  // A new context epoch (compaction, /clear, new session; not resume): once-per-epoch text is given in full again.
  if (startsEpoch(hookEvent, hookPayload.source)) resetEpoch(projectRoot, hookPayload.session_id ?? hookPayload.sessionId);
  const keepReady = (text) => {
    const withNote = text && `${text}\n${SHORTENED_NOTE}`;
    ready = withNote && (withNote.length <= CONTEXT_ROOM ? withNote : text.slice(0, CONTEXT_ROOM).replace(/[\uD800-\uDBFF]$/, ''));
  };
  // Settings that cannot be read in time count as unset: the mission step falls back to its defaults.
  const missionOptions = async (onReady) => ({ onReady, config: (await within(configRead, OPTIONAL_READ_MS)) ?? {}, room: CONTEXT_ROOM - 1 });
  // Claude Code only injects SessionStart stdout into model context, so the restoration block
  // is emitted there (source=compact). PreCompact is the checkpoint writer.
  if (hookEvent === 'SessionStart' && hookPayload.source !== 'compact') {
    // Fresh/resumed/cleared session after a rescue: only the on-disk restoration bundle applies.
    // Resume also restores the mission graph (WP4); startup/clear keep the rescue-only behavior.
    const restored = hookPayload.source === 'resume'
      ? await restoreWithRescue(projectRoot, hookPayload, await missionOptions(keepReady))
      : await readRescueInjection(projectRoot, hookPayload.session_id);
    if (restored) await deliver(restored.slice(0, CONTEXT_ROOM).replace(/[\uD800-\uDBFF]$/, ''));
    return;
  }
  let missionNote = '';
  let restored = '';
  if (hookEvent === 'PreCompact') missionNote = await missionPreCompact(projectRoot, hookPayload, await missionOptions((note) => { if (hookPayload.ukit_harness !== 'omp') ready = note; }));
  if (hookEvent === 'SessionStart') {
    // First, not last: everything after this is a hint, this is the task itself.
    // Mission restore + rescue bundle share one <=6000-char budget (WP4), deduped against each other.
    restored = await restoreWithRescue(projectRoot, hookPayload, await missionOptions(keepReady));
    keepReady(restored);
  }
  const config = await configRead;
  const sessionConfig = {
    ...config,
    sessionId: typeof hookPayload.session_id === 'string' && hookPayload.session_id.trim()
      ? hookPayload.session_id.trim()
      : undefined,
  };
  if (hookEvent !== 'SessionStart') {
    // PreCompact checkpoint: persist the durable resume intent for the post-compaction session.
    try {
      const ledgerRuntime = await import('./execution-ledger.mjs');
      await ledgerRuntime.writeResumeIntent(projectRoot, hookPayload);
    } catch { /* checkpoint is best-effort; the block below still builds */ }
    // omp delivers the block from its session_compact chain (SessionStart/compact) — emitting it
    // here too would inject the same context twice.
    if (hookEvent === 'PreCompact' && hookPayload.ukit_harness === 'omp') return;
  }
  const finalizeOutput = (out) => {
    if (hookEvent === 'SessionStart') {
      if (!restored) return out.slice(0, CONTEXT_ROOM).replace(/[\uD800-\uDBFF]$/, '');
      const room = CONTEXT_ROOM - restored.length - 1;
      const hints = room > 0 ? out.slice(0, room).replace(/[\uD800-\uDBFF]$/, '') : '';
      return (hints ? `${hints}\n${restored}` : restored).slice(0, CONTEXT_ROOM).replace(/[\uD800-\uDBFF]$/, '');
    }
    if (hookEvent !== 'PreCompact') return out;
    if (!missionNote) return capSummaryInstructions(out);
    // The mission note must survive the 4000-char cap: shrink the generic block, never the note.
    return `${capSummaryInstructions(out, PRECOMPACT_OUTPUT_CAP - missionNote.length - 1)}\n${missionNote}`;
  };
  const state = await loadFreshRouteState(projectRoot, sessionConfig.sessionId);
  const compressEnabled = shouldCompress(config);
  const header = '=== PROJECT CONTEXT (post-compaction) ===';
  const footer = '=== END ===';

  const brief = hookEvent === 'SessionStart' || hookEvent === 'PreCompact';
  const rawStaticLines = buildStaticGuidanceLines(state, { compact: false });
  const staticLines = brief ? [] : buildStaticGuidanceLines(state, { compact: compressEnabled });

  const allDynamicLines = [
    ...await buildRouteStateLines(state),
    ...buildApproachSelectorLines(state),
    ...await buildPreviousContextLines(projectRoot, state, config),
    ...await buildRecentOutputLines(projectRoot, config, sessionConfig.sessionId),
    ...await buildResolverHintLines(projectRoot, state),
    ...await buildResumableRunLines(projectRoot, state, config),
    ...await buildDuraOneHintLines(projectRoot),
    // Post-compact discipline: the host summary keeps whatever it kept — the fastest way to
    // re-inflate a just-compacted session is re-reading old files/logs to "recover" detail
    // that is already on disk. Say it once, right where the fresh context starts.
    '- Post-compact discipline: do NOT re-read old files/logs/tool outputs to rebuild context — durable state is on disk and in this block. Delegate broad reads/searches to subagents (separate windows), keep replies short, and let the main window rebuild headroom before any wide investigation.',
    '- If Claude hooks block broad verification, follow the routed targeted order or ask for explicit full-suite confirmation.',
  ].filter(Boolean);

  const dynamicLines = brief ? briefHints(allDynamicLines) : allDynamicLines;

  const rawBodyLines = [...rawStaticLines, ...allDynamicLines];
  const bodyLines = [...staticLines, ...dynamicLines];
  const pressureState = await readCompactPressureState(projectRoot, sessionConfig);

  // Reset the hard-cap tracker on every path, cache hit included: this hook fires on every
  // real compaction, and it is the only signal that context actually shrank. Skipping it would
  // leave context-hardcap-gate.sh permanently tripped. Downstream writes
  // (writeThresholdCompactPlan) re-read from disk, so they build on the zeroed state and
  // keep their own stats increments intact. Session-scoped: sibling sessions keep their
  // own records.
  const resetPressure = async () => writeCompactPressureState(projectRoot, await resetCompactPressureState(pressureState, sessionConfig), sessionConfig);
  // State files are written only after the text is out: a busy lock or an unwritable cache folder
  // must never cost the session its context. The files are independent, so one busy file does not hold up the rest.
  const finish = async (out, bookkeeping) => {
    await deliver(finalizeOutput(out));
    const failed = (await Promise.allSettled(bookkeeping.map((step) => step()))).find((r) => r.status === 'rejected');
    if (!failed) return;
    if (!hookEvent) throw failed.reason;
    console.error('[UKit] reinject-context: the context was delivered, but its state could not be saved:', failed.reason?.message || String(failed.reason));
  };
  const anchorLines = dynamicLines.filter((line) => (
    line.startsWith('- Recent routed lane:')
    || line.startsWith('- Current approach:')
    || line.startsWith('- Completion debt:')
    || line.startsWith('- Execution rule:')
    || line.startsWith('- Continuation required:')
    || line.startsWith('- Stuck-lane rescue:')
    || line.startsWith('- Rescue rule:')
    || line.startsWith('- Continue rule:')
    || line.startsWith('- Decision rule:')
    || line.startsWith('- Previous context:')
    || line.startsWith('- Recent command output:')
    || line.startsWith('- Resumed run')
    || line.startsWith('- Resumed next action:')
    || line.startsWith('- Resumed hypothesis:')
    || line.startsWith('- Recent delegation hint:')
  ));
  const configuredTokens = Math.max(160, Math.min(640, Number(config.memory?.maxInjectionTokens) || 320));
  const maxTokens = brief ? Math.min(HINT_MAX_TOKENS, configuredTokens) : configuredTokens;
  const thresholdPlan = await buildThresholdCompactPlan({
    state: pressureState,
    config,
    routeState: state,
    staticLines,
    dynamicLines,
    maxTokens,
  });
  const requestKey = buildCompactMachineKey('precompact-reinject-v1', {
    maxTokens,
    taskPrompt: String(state?.routingContext?.lastExplicitUserPromptText || state?.routingContext?.promptText || '').trim(),
    targetFile: state?.routingContext?.targetFile || null,
    routeSummary: state?.routeSummary || null,
    activeSkills: Array.isArray(state?.activeSkills) ? state.activeSkills.map((item) => getActiveSkillPath(item)) : [],
    bodyLines: thresholdPlan.active ? thresholdPlan.lines : bodyLines,
    thresholdPhase: thresholdPlan.active ? thresholdPlan.phase : 'monitor',
    // Only key on the token count when the threshold plan is active — that is the only case
    // where it changes the rendered output. Keying on the live pressure value while inactive
    // would miss the cache on every run, since the reset above zeroes it between runs.
    estimatedTotalTokens: thresholdPlan.active ? thresholdPlan.estimatedTotalTokens : 0,
  });

  if (config.tokenPipeline?.promptCache) {
    const cached = await readPromptCacheEntry(projectRoot, requestKey, { touch: false });
    if (cached?.content) {
      await finish(String(cached.content), [
        resetPressure,
        () => readPromptCacheEntry(projectRoot, requestKey, { touch: true }),
      ]);
      return;
    }
  }

  const rawText = [header, ...rawBodyLines, footer].join('\n');
  const compactedBody = thresholdPlan.active
    ? {
        text: thresholdPlan.lines.join('\n'),
        tokensBefore: estimateTokenCount(rawBodyLines.join('\n')),
        tokensAfter: estimateTokenCount(thresholdPlan.lines.join('\n')),
        savedTokens: Math.max(0, estimateTokenCount(rawBodyLines.join('\n')) - estimateTokenCount(thresholdPlan.lines.join('\n'))),
      }
    : (
      compressEnabled
        ? compactContextBlock(bodyLines, {
            maxTokens,
            maxLines: 14,
            anchorLines: anchorLines.slice(0, 6),
            maxAnchors: 6,
          })
        : {
            text: bodyLines.join('\n'),
            tokensBefore: estimateTokenCount(bodyLines.join('\n')),
            tokensAfter: estimateTokenCount(bodyLines.join('\n')),
            savedTokens: 0,
          }
    );
  const compactedLines = compactedBody.text ? compactedBody.text.split(/\r?\n/) : [];
  const output = [header, ...compactedLines, footer].join('\n');

  const compactSource = thresholdPlan.active
    ? `threshold-${thresholdPlan.phase}-precompact`
    : 'precompact-reinject';
  const rawTokens = estimateTokenCount(rawText);
  const outputTokens = estimateTokenCount(output);

  const savePressure = async () => {
    await resetPressure();
    if (!thresholdPlan.active) return;
    await writeThresholdCompactPlan(projectRoot, {
      ...thresholdPlan,
      tokensBefore: compactedBody.tokensBefore,
      tokensAfter: compactedBody.tokensAfter,
      savedTokens: compactedBody.savedTokens,
      sessionId: sessionConfig.sessionId,
    }, sessionConfig);
  };

  const savePromptCache = async () => {
    if (!config.tokenPipeline?.promptCache) return;
    await writePromptCacheEntry(projectRoot, {
      requestKey,
      kind: compactSource,
      updatedAt: Date.now(),
      tokensBefore: rawTokens,
      tokensAfter: outputTokens,
      savedTokens: Math.max(0, rawTokens - outputTokens),
      content: output,
      metadata: {
        hasRouteSummary: Boolean(state?.routeSummary),
        hasPreviousContext: dynamicLines.some((line) => line.startsWith('- Previous context:')),
        thresholdPhase: thresholdPlan.active ? thresholdPlan.phase : null,
      },
    });
  };

  const saveHistory = () => recordCompaction(projectRoot, {
    timestamp: Date.now(),
    source: compactSource,
    tokensBefore: rawTokens,
    tokensAfter: outputTokens,
    savedTokens: Math.max(0, rawTokens - outputTokens),
    metadata: {
      hasRouteSummary: Boolean(state?.routeSummary),
      hasPreviousContext: dynamicLines.some((line) => line.startsWith('- Previous context:')),
      thresholdPhase: thresholdPlan.active ? thresholdPlan.phase : null,
    },
  });

  await finish(output, [savePressure, savePromptCache, saveHistory]);
}

// The state of this session only: fixed rules go, the reasons of a continuation that the debt line already names go, and a
// long line is cut (the output is stored under .ukit/storage/cache/tee, a memory answers `ukit memory recall`).
function briefHints(lines) {
  const debt = lines.some((line) => line.startsWith('- Completion debt:'));
  return lines.filter((line) => !FIXED_RULE_LINE.test(line)).map((line) => {
    const short = debt && line.startsWith('- Continuation required:') ? line.replace(/ \| reasons=[^|]*(?= \||$)/, '') : line;
    if (short.length <= HINT_LINE_CHARS) return short;
    const rest = short.startsWith('- Previous context:') ? 'ukit memory recall' : short.startsWith('- Recent command output:') ? '.ukit/storage/cache/tee' : '.claude/ukit/skill-router-state.json';
    return `${short.slice(0, HINT_LINE_CHARS - rest.length - 12).replace(/[\uD800-\uDBFF]$/, '')}… (whole: ${rest})`;
  });
}

function shouldCompress(config) {
  return Boolean(
    config?.compact?.enabled
    || config?.tokenPipeline?.inputCompression
    || config?.tokenPipeline?.outputCompression,
  );
}

function defaultRuntimeConfig() {
  return {
    compact: {
      enabled: true,
    },
    tokenPipeline: {
      inputCompression: true,
      outputCompression: true,
      promptCache: true,
    },
    memory: {
      enabled: true,
      progressiveRetrieval: true,
      maxInjectionTokens: 320,
    },
    // M06 rollout defaults (FR-001): the shipped default keeps the v2 read
    // lane live; absent user config must not resolve 'off'.
    memoryV2: {
      eligibility: { stage: 'default' },
      killSwitch: false,
      canaryProjects: [],
    },
  };
}

function deepMerge(base, override) {
  if (!override || typeof override !== 'object' || Array.isArray(override)) {
    return override === undefined ? base : override;
  }

  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (
      value
      && typeof value === 'object'
      && !Array.isArray(value)
      && merged[key]
      && typeof merged[key] === 'object'
      && !Array.isArray(merged[key])
    ) {
      merged[key] = deepMerge(merged[key], value);
      continue;
    }

    merged[key] = value;
  }

  return merged;
}

async function loadRuntimeConfig(projectRoot) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const raw = await readJson(runtimePaths.configPath, {});
  return deepMerge(defaultRuntimeConfig(), raw && typeof raw === 'object' ? raw : {});
}

// W3-RI1: route state is session-scoped — its top-level `sessionId` is the
// owner stamp both writers (skill-router.sh and route-task.mjs) persist.
// Comparing it before reinjecting matters: session A's compaction must never
// adopt session B's lane/plans as its own. Fail conservative (planner note):
// a state whose stored sessionId is absent or different is not reinjected for
// a sessioned caller; a sessionless payload (legacy/unknown harness) compares
// against nothing and is left to the same equality — ownerless↔ownerless only.
async function loadFreshRouteState(projectRoot, sessionId) {
  const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  const state = await readJson(statePath, {});
  if (!state || typeof state !== 'object') return {};
  const ownerId = typeof state.sessionId === 'string' && state.sessionId.trim()
    ? state.sessionId.trim()
    : null;
  const sameSession = ownerId !== null && ownerId === (sessionId ?? null);
  if (!sameSession && typeof state?.ts === 'number' && (Date.now() - state.ts) > STATE_TTL_MS) {
    return {};
  }
  if (ownerId !== (sessionId ?? null)) {
    // The shared file is single-slot: a concurrent session that routed later owns it. This session's own route
    // is still in its per-session record — use that instead of dropping the routed context (same rule as
    // execution-ledger readRouteState).
    if (sessionId) {
      const safe = String(sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
      const own = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safe}.json`), null);
      if (own && typeof own === 'object' && String(own.sessionId ?? '').trim() === String(sessionId).trim()
        && own.routePublicationIncomplete !== true) return own;
    }
    try {
      process.stderr.write(
        `[UKit] reinject-context: skipped shared route state owned by a different session (owner=${ownerId ?? 'none'}).\n`,
      );
    } catch {
      // diagnostics are best-effort
    }
    return {};
  }
  // Advisory hints only, but a pending or unconfirmed publication is an interrupted write, not a route.
  if (ownerId && (state.routePublicationIncomplete || state.routePersistenceRevision)) {
    const safe = ownerId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    const sidecar = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safe}.json`), {});
    if (state.routePublicationIncomplete || sidecar.routePublicationIncomplete || sidecar.routePersistenceRevision !== state.routePersistenceRevision) return {};
  } else if (ownerId) {
    const safe = ownerId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    const sidecar = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${safe}.json`), {});
    if (sidecar.routePublicationIncomplete) return {};
  }
  return state;
}

function unique(values) {
  return [...new Set((values || []).filter(Boolean))];
}

function deriveCanonicalSkillPath(skillId) {
  const normalized = String(skillId || '').trim();
  if (!normalized) {
    return null;
  }

  return `.claude/skills/${normalized}/SKILL.md`;
}

function getActiveSkillPath(skill = {}) {
  const explicitPath = typeof skill?.path === 'string' ? skill.path.trim() : '';
  if (explicitPath) {
    return explicitPath;
  }

  return deriveCanonicalSkillPath(skill?.id);
}

function summarize(values, limit = 2) {
  const normalized = unique(values);
  return {
    items: normalized.slice(0, limit),
    total: normalized.length,
  };
}

function normalizeTaskType(taskType) {
  const normalized = String(taskType || '').trim().toLowerCase();
  return ['trivial', 'simple', 'non-trivial'].includes(normalized) ? normalized : '';
}

function buildStaticGuidanceLines(state = {}, { compact = true } = {}) {
  const taskType = normalizeTaskType(state?.routingContext?.taskType);
  if (!compact) {
    return [
      '- Trivial: act directly; no doc reads.',
      '- Simple: read docs/MEMORY.md; use context resolver for related files.',
      '- Non-trivial: read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.',
      '- WORKLOG: read only for continuation/debugging.',
      '- If one safe path is clear, execute it; ask only when choices or risk need a user decision.',
      '- Reuse existing code. Use yarn. Run tests after code changes.',
      '- Scope-based verification: match verify effort to change scope.',
      '- Auto-activate matching project-local skills from prompt + tool/file signals.',
    ];
  }

  const currentLaneLine = taskType === 'trivial'
    ? '- Current lane: trivial => act directly; no doc reads.'
    : (
      taskType === 'simple'
        ? '- Current lane: simple => read docs/MEMORY.md; use context resolver for related files.'
        : (
          taskType === 'non-trivial'
            ? '- Current lane: non-trivial => read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.'
            : '- Task lanes: trivial=act directly; simple=read docs/MEMORY.md + resolver; non-trivial=read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.'
        )
    );

  return [
    currentLaneLine,
    '- WORKLOG: read only for continuation/debugging.',
    '- If one safe path is clear, execute it; ask only when choices or risk need a user decision.',
    '- Reuse existing code; use yarn; verify after changes with scope-matched effort.',
    '- Auto-activate matching project-local skills from prompt + tool/file signals.',
  ];
}

function formatSegment(label, summary) {
  const items = summary?.items || [];
  if (items.length === 0) return null;
  const extraCount = Math.max((summary?.total || items.length) - items.length, 0);
  return label + '=' + items.join(',') + (extraCount > 0 ? ',+' + extraCount : '');
}

function stripShellQuotes(value) {
  return String(value || '').replace(/^['"]|['"]$/g, '');
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) return null;

  const normalized = command.trim().replace(/\s+/g, ' ');
  const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!scriptMatch) return normalized.length > 96 ? normalized.slice(0, 93).replace(/[\uD800-\uDBFF]$/, '') + '...' : normalized;

  const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
  const rest = scriptMatch[2] || '';
  const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
  const typeMatch = rest.match(/--type\s+(\S+)/);
  const parts = [scriptName];
  if (targetMatch) parts.push('target=' + stripShellQuotes(targetMatch[1]));
  if (typeMatch) parts.push('type=' + typeMatch[1]);
  return parts.join(' ');
}

function extractSegment(line, label) {
  if (typeof line !== 'string' || !line.trim()) {
    return null;
  }

  const match = line.match(new RegExp(`(?:^|\\|\\s*)${label}=([^|]+)`, 'i'));
  return match ? `${label}=${String(match[1] || '').trim()}` : null;
}

function hasStructuredRouteSummaryField(state, field) {
  return Boolean(
    state?.routeSummary
    && Object.prototype.hasOwnProperty.call(state.routeSummary, field),
  );
}

function derivePolicyMode(state) {
  return hasStructuredRouteSummaryField(state, 'policyMode')
    ? (state?.routeSummary?.policyMode || null)
    : (
      state?.verificationRecommendation?.executionPolicy?.policyMode
      || null
    );
}

function deriveHelperHint(state) {
  const hasStructuredNextActionCommand = hasStructuredRouteSummaryField(state, 'nextActionCommand');
  return state?.routeSummary?.helperHint
    || state?.helpers?.verificationHelperHint
    || (
      (!hasStructuredNextActionCommand && state?.nextAction?.command)
        ? null
        : compactHelperHint(
            (
              hasStructuredRouteSummaryField(state, 'nextActionType')
                ? state?.routeSummary?.nextActionType
                : state?.nextAction?.type
            ) === 'pull-indexed-context'
              ? state?.contextRecommendation?.command
              : state?.verificationRecommendation?.helperCommand,
          )
    )
    || null;
}

function deriveNextActionSegment(state) {
  const nextActionCommand = hasStructuredRouteSummaryField(state, 'nextActionCommand')
    ? (state?.routeSummary?.nextActionCommand || '')
    : (state?.nextAction?.command || '');
  if (nextActionCommand) {
    return `next=${nextActionCommand}`;
  }

  const nextActionType = hasStructuredRouteSummaryField(state, 'nextActionType')
    ? (state?.routeSummary?.nextActionType || '')
    : (state?.nextAction?.type || '');
  return nextActionType ? `next=${nextActionType}` : null;
}

function deriveNextActionType(state) {
  if (hasStructuredRouteSummaryField(state, 'nextActionType')) {
    return state?.routeSummary?.nextActionType || '';
  }

  if (state?.nextAction?.type) {
    return state.nextAction.type;
  }

  const nextSegment = extractSegment(state?.routeSummary?.line || '', 'next');
  return nextSegment ? String(nextSegment).replace(/^next=/, '').trim() : '';
}

function inferTargetSegmentFromHelperHint(helperHint) {
  if (typeof helperHint !== 'string' || !helperHint.trim()) {
    return null;
  }

  const match = helperHint.match(/(?:^|\s)target=([^\s]+)/);
  return match ? `targets=${String(match[1] || '').trim()}` : null;
}

function buildStructuredRouteLine(state, legacyRouteLine = '') {
  const helperHint = deriveHelperHint(state);
  const policyMode = derivePolicyMode(state);
  const nextActionType = deriveNextActionType(state);
  const hasStructuredPolicyMode = hasStructuredRouteSummaryField(state, 'policyMode');
  const hasStructuredNextAction = hasStructuredRouteSummaryField(state, 'nextActionCommand')
    || hasStructuredRouteSummaryField(state, 'nextActionType');
  const hasStructuredHelperHint = hasStructuredRouteSummaryField(state, 'helperHint');
  const helperOwnsTarget = typeof helperHint === 'string'
    && /(?:^|\s)target=([^\s]+)/.test(helperHint);
  const helperFirstLane = helperOwnsTarget && (
    nextActionType === 'pull-indexed-context'
    || nextActionType === 'ask-user-confirmation'
  );

  return [
    state?.routingContext?.taskType ? 'task=' + state.routingContext.taskType : null,
    helperFirstLane
      ? null
      : (extractSegment(legacyRouteLine, 'targets') || inferTargetSegmentFromHelperHint(helperHint)),
    helperFirstLane ? null : extractSegment(legacyRouteLine, 'tests'),
    helperFirstLane ? null : extractSegment(legacyRouteLine, 'styles'),
    policyMode
      ? 'policy=' + policyMode
      : (hasStructuredPolicyMode ? null : extractSegment(legacyRouteLine, 'policy')),
    deriveNextActionSegment(state)
      || (hasStructuredNextAction ? null : extractSegment(legacyRouteLine, 'next')),
    helperHint
      ? 'helper=' + helperHint
      : (hasStructuredHelperHint ? null : extractSegment(legacyRouteLine, 'helper')),
  ].filter(Boolean).join(' | ');
}

function extractDelegateHint(state, routeLine) {
  const explicit = typeof state?.routeSummary?.delegateHint === 'string'
    ? state.routeSummary.delegateHint.trim()
    : '';
  if (explicit) {
    return explicit;
  }
  if (hasStructuredRouteSummaryField(state, 'delegateHint')) {
    return '';
  }

  const line = typeof routeLine === 'string' ? routeLine : '';
  const match = line.match(/(?:^|\|\s*)delegate=([^|]+)/i);
  return match ? String(match[1] || '').trim() : '';
}

function inferIndexFirstDelegationOrder(state, routeLine) {
  const nextActionType = deriveNextActionType(state);
  if (nextActionType === 'pull-indexed-context') {
    return true;
  }

  const helperHint = deriveHelperHint(state);
  if (typeof helperHint === 'string' && /^resolve-context\.mjs(?:\s|$)/i.test(helperHint)) {
    return true;
  }

  return typeof routeLine === 'string' && /(?:^|\|\s*)next=pull-indexed-context(?:\s*\||$)/i.test(routeLine);
}

function buildLegacyRouteLine(state) {
  const preview = state?.contextRecommendation?.preview || {};
  const nextAction = state?.nextAction || null;
  const policyMode = state?.verificationRecommendation?.executionPolicy?.policyMode || null;
  const helperHint = nextAction?.command
    ? null
    : compactHelperHint(
        nextAction?.type === 'pull-indexed-context'
          ? state?.contextRecommendation?.command
          : state?.verificationRecommendation?.helperCommand,
      );

  return [
    state?.routingContext?.taskType ? 'task=' + state.routingContext.taskType : null,
    formatSegment('targets', summarize(preview.primaryTargets || [], 2)),
    formatSegment('tests', summarize(preview.relatedTests || [], 2)),
    formatSegment('styles', summarize(preview.styleFiles || [], 1)),
    policyMode ? 'policy=' + policyMode : null,
    nextAction?.command
      ? 'next=' + nextAction.command
      : nextAction?.type
        ? 'next=' + nextAction.type
        : null,
    helperHint ? 'helper=' + helperHint : null,
  ].filter(Boolean).join(' | ');
}

async function buildRouteStateLines(state) {
  const lines = [];
  const rawSkillPaths = unique(
    Array.isArray(state?.activeSkills) ? state.activeSkills.map((item) => getActiveSkillPath(item)) : [],
  );
  const legacyRouteLine = state?.routeSummary?.line || buildLegacyRouteLine(state);
  const routeLine = buildStructuredRouteLine(state, legacyRouteLine) || legacyRouteLine;
  const delegateHint = extractDelegateHint(state, legacyRouteLine || routeLine);
  const indexFirstDelegationOrder = inferIndexFirstDelegationOrder(state, legacyRouteLine || routeLine);
  const shouldShowSkillSignals = rawSkillPaths.length > 0 && (!routeLine || rawSkillPaths.length > 1);
  const skillPaths = summarize(rawSkillPaths, routeLine ? 1 : 2);

  if (shouldShowSkillSignals && skillPaths.items.length > 0) {
    lines.push('- Recent skill signals: ' + skillPaths.items.join(', ') + (skillPaths.total > skillPaths.items.length ? ', +' + (skillPaths.total - skillPaths.items.length) + ' more' : ''));
  }
  if (routeLine) {
    lines.push('- Recent routed lane: ' + routeLine);
  }
  if (delegateHint) {
    lines.push('- Recent delegation hint: ' + (indexFirstDelegationOrder
      ? `after indexed context, prefer internal lane ${delegateHint}`
      : `prefer internal lane ${delegateHint}`));
  }

  return lines;
}

function buildApproachSelectorLines(state = {}) {
  const approachSelector = deriveApproachSelector(state);
  const lines = [];
  if (approachSelector) {
    const approachSegments = [
      approachSelector.executionMode || null,
      approachSelector.riskLevel ? `risk=${approachSelector.riskLevel}` : null,
      approachSelector.contextPolicy ? `context=${approachSelector.contextPolicy}` : null,
      approachSelector.verificationPolicy ? `verify=${approachSelector.verificationPolicy}` : null,
    ].filter(Boolean);

    if (approachSegments.length > 0) {
      lines.push('- Current approach: ' + approachSegments.join(' | '));
    }

    const missingEvidence = stateMissingEvidence(state);
    if (missingEvidence.length > 0) {
      const completionRule = approachSelector.completionRule
        || state?.routeSummary?.executionContract?.completionRule
        || null;
      lines.push('- Completion debt: ' + missingEvidence.join(', ') + (completionRule ? ` | gate=${completionRule}` : ''));
      lines.push('- Continue rule: while completion debt remains, do not end with done/applied/fixed language unless a real blocker is found.');
      if (missingEvidence.includes('write-evidence')) {
        lines.push('- Execution rule: execute the next safe milestone first; explain only if blocked or the risk changes.');
      }
    }
  }

  const continuationState = deriveContinuationState(state);
  if (continuationState?.required) {
    const reasonText = unique(continuationState.reasons ?? []).join(', ');
    lines.push('- Continuation required: yes' + (reasonText ? ` | reasons=${reasonText}` : '') + (continuationState.nextMilestone ? ` | next=${continuationState.nextMilestone}` : ''));
    if (Number(continuationState.repeatCount ?? 0) >= 2 || continuationState.rescueMode) {
      lines.push('- Stuck-lane rescue: active'
        + ` | repeats=${Number(continuationState.repeatCount ?? 0)}`
        + (continuationState.stuckRisk ? ` | risk=${continuationState.stuckRisk}` : '')
        + (continuationState.rescueMode ? ` | mode=${continuationState.rescueMode}` : ''));
    }
    if (continuationState.wideningBlocked) {
      lines.push('- Rescue rule: do not widen reads yet; execute the current milestone before more analysis.');
    }
    if ((continuationState.reasons ?? []).includes('pending-bounded-context')) {
      lines.push('- Continue rule: pull-indexed-context is an internal continuation step; after the bounded read, continue to edit/verify in the same turn when safe.');
    }
  }

  return lines;
}

function deriveApproachSelector(state = {}) {
  const explicit = state?.routeSummary?.approachSelector;
  if (explicit && typeof explicit === 'object') {
    return explicit;
  }

  const executionMode = state?.routeSummary?.executionMode
    || state?.routingContext?.executionMode
    || null;
  if (!executionMode) {
    return null;
  }

  return {
    executionMode,
    verificationPolicy: state?.routeSummary?.executionContract?.verificationPolicy || null,
    completionRule: state?.routeSummary?.executionContract?.completionRule || null,
  };
}

function deriveContinuationState(state = {}) {
  const explicit = state?.routeSummary?.continuationState;
  if (explicit && typeof explicit === 'object') {
    return explicit;
  }

  const nextActionType = deriveNextActionType(state);
  const missingEvidence = stateMissingEvidence(state);
  const reasons = [];

  if (nextActionType === 'pull-indexed-context') {
    reasons.push('pending-bounded-context');
  }
  if (missingEvidence.includes('write-evidence')) {
    reasons.push('missing-write-evidence');
  }
  if (missingEvidence.includes('verification-evidence') || missingEvidence.includes('verification-plan')) {
    reasons.push('missing-verification-evidence');
  }
  if (missingEvidence.includes('impact-evidence')) {
    reasons.push('missing-impact-evidence');
  }

  if (reasons.length === 0) {
    return null;
  }

  return {
    required: true,
    reasons,
    doneLanguageBlocked: true,
    stopAllowedOnlyFor: ['real-blocker'],
    nextMilestone: reasons.includes('pending-bounded-context')
      ? 'complete-bounded-context-then-continue'
      : null,
    repeatCount: 1,
    stuckRisk: null,
    rescueMode: null,
    wideningBlocked: false,
    milestonePriority: 'normal',
  };
}

async function buildRecentOutputLines(projectRoot, config, sessionId) {
  if (!config?.tokenPipeline?.outputCompression) {
    return [];
  }

  const runtimePaths = buildRuntimePaths(projectRoot);
  const outputHistory = await readJson(runtimePaths.outputHistoryPath, { entries: [] });
  const entries = Array.isArray(outputHistory?.entries) ? outputHistory.entries : [];
  const fresh = entries
    .filter((entry) => typeof entry?.timestamp === 'number' && (Date.now() - entry.timestamp) <= (30 * 60 * 1000))
    // Another session's command output is not this session's context (unstamped rows are kept).
    .filter((entry) => !entry.sessionId || !sessionId || entry.sessionId === sessionId)
    .slice(0, 1);

  if (fresh.length === 0) {
    return [];
  }

  return fresh.map((entry) => `- Recent command output: ${compactInlineSummary(entry.summary)}`);
}

function compactInlineSummary(summary, { maxSegments = INLINE_SUMMARY_MAX_SEGMENTS } = {}) {
  const lines = unique(
    String(summary || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean),
  );
  if (lines.length === 0) {
    return '';
  }

  if (lines.length <= maxSegments) {
    return lines.join(' | ');
  }

  const firstLine = lines[0];
  const middleLines = lines.slice(1, -1);
  const selectedMiddle = [];

  for (const line of middleLines) {
    if (selectedMiddle.length >= Math.max(0, maxSegments - 2)) {
      break;
    }
    if (!INLINE_SUMMARY_SIGNAL_PATTERNS.some((pattern) => pattern.test(line))) {
      continue;
    }
    if (!selectedMiddle.includes(line)) {
      selectedMiddle.push(line);
    }
  }

  for (const line of middleLines) {
    if (selectedMiddle.length >= Math.max(0, maxSegments - 2)) {
      break;
    }
    if (!selectedMiddle.includes(line)) {
      selectedMiddle.push(line);
    }
  }

  const tailLine = selectInlineSummaryTail(lines);
  const selected = unique([firstLine, ...selectedMiddle, tailLine]).slice(0, maxSegments);
  const remaining = Math.max(0, lines.length - selected.length);
  return remaining > 0
    ? `${selected.join(' | ')} | +${remaining} more`
    : selected.join(' | ');
}

function selectInlineSummaryTail(lines = []) {
  for (const pattern of INLINE_SUMMARY_TAIL_PATTERNS) {
    for (let index = lines.length - 1; index >= 0; index -= 1) {
      if (pattern.test(lines[index])) {
        return lines[index];
      }
    }
  }

  return lines[lines.length - 1] ?? '';
}

function routeStateHasExplicitResolverHint(state = {}) {
  const helperHint = String(state?.routeSummary?.helperHint || '').trim();
  if (/resolve-context\.mjs/i.test(helperHint)) {
    return true;
  }

  const routeLine = String(state?.routeSummary?.line || '').trim();
  const lineHelperMatch = routeLine.match(/(?:^|\|\s*)helper=([^|]+)/i);
  if (lineHelperMatch && /resolve-context\.mjs/i.test(String(lineHelperMatch[1] || '').trim())) {
    return true;
  }

  return false;
}

async function buildResolverHintLines(projectRoot, state = {}) {
  if (routeStateHasExplicitResolverHint(state)) {
    return [];
  }

  try {
    await fs.access(path.join(projectRoot, '.cache', 'index', 'analogs.json'));
    return [
      '- Context resolver available: node .claude/ukit/index/resolve-context.mjs "<intent>"; use analog retrieval for clone/follow-pattern tasks.',
    ];
  } catch {
    return [];
  }
}

async function buildDuraOneHintLines(projectRoot) {
  try {
    await fs.access(path.join(projectRoot, '.claude', 'skills', 'duraone', 'SKILL.md'));
    return ['- DuraOne active: ALWAYS read .claude/skills/duraone/SKILL.md before coding.'];
  } catch {
    return [];
  }
}

function getMemoryTimestamp(item) {
  return item.content?.updatedAt
    ?? item.content?.endedAt
    ?? item.content?.startedAt
    ?? 0;
}

function buildMemorySegments(item) {
  const content = item.content ?? {};
  if (item.type === 'record') {
    return [
      { text: content.recordType, weight: 1 },
      { text: content.text, weight: 3 },
    ];
  }

  if (item.type === 'project') {
    return [
      { text: content.name, weight: 2 },
      { text: content.architecture, weight: 3 },
      { text: (content.techStack ?? []).join(' '), weight: 2 },
      { text: (content.activeRules ?? []).join(' '), weight: 2 },
      { text: (content.decisions ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 7 },
    ];
  }

  if (item.type === 'session') {
    return [
      { text: content.taskDescription, weight: 4 },
      { text: content.outcome, weight: 1 },
      { text: (content.keyActions ?? []).join(' '), weight: 3 },
      { text: (content.nextSteps ?? []).join(' '), weight: 2 },
      { text: (content.filesChanged ?? []).join(' '), weight: 1 },
      { text: (content.decisionsMade ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 4 },
    ];
  }

  return [
    { text: JSON.stringify(content.preferences ?? {}), weight: 1 },
    { text: (content.rules ?? []).join(' '), weight: 2 },
  ];
}

async function readDirectoryJsonItems(dirPath) {
  let entries = [];
  try {
    entries = await fs.readdir(dirPath, { withFileTypes: true });
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) {
      continue;
    }

    const fullPath = path.join(dirPath, entry.name);
    const content = await readJson(fullPath, null);
    if (content && typeof content === 'object') {
      items.push({
        fileName: entry.name,
        filePath: fullPath,
        content,
      });
    }
  }

  return items.sort((left, right) => left.fileName.localeCompare(right.fileName));
}

// M01-05: project identity is owned by memory-policy.mjs (read-only mirror —
// never mints, never writes). Legacy project/session items are keyed by the
// display name, so binding also accepts the alias names (pkg name, basename).
async function resolveProjectBinding(projectRoot) {
  const identity = await resolveProjectIdentityMirror(projectRoot).catch(() => null);
  const names = new Set();
  const base = path.basename(projectRoot);
  if (base) names.add(base);
  const pkg = await readJson(path.join(projectRoot, 'package.json'), null);
  if (typeof pkg?.name === 'string' && pkg.name.trim()) {
    names.add(pkg.name.trim());
  }
  return {
    projectId: identity?.projectId ?? null,
    ambiguous: identity?.ambiguous === true,
    // Registry-attested aliases only (never raw pkg name) — migrated v1
    // records carry the legacy name as project_id.
    aliases: Array.isArray(identity?.aliases) ? identity.aliases : [],
    names,
  };
}

function matchesProjectBinding(item, binding) {
  const boundId = item.type === 'project' ? item.content?.id : item.content?.projectId;
  if (boundId == null) return false;
  if (binding.projectId != null && boundId === binding.projectId) return true;
  return binding.names.has(boundId);
}

// v2/legacy dedup (M01-05): meta.legacyId → session:<id>; project_id →
// project:<id>. The legacy item wins — richer structured summary.
function recordLegacyKey(item) {
  const record = item.record;
  if (!record) return null;
  const legacyId = record.meta?.legacyId;
  if (typeof legacyId === 'string' && legacyId) {
    return `session:${legacyId}`;
  }
  if (typeof record.project_id === 'string' && record.project_id) {
    return `project:${record.project_id}`;
  }
  return null;
}

// v2 lane (M01-05): approved records live in a single records.json document.
// Missing/malformed store → [] (never-throw, same as readDirectoryJsonItems).
// Stale snapshots excluded here AND re-checked by eligible() downstream.
// M06 rollout flag (FR-005): eligibility stage 'off' (incl. killSwitch or an
// unlisted canary project) suppresses v2 record items entirely — identical
// verdict to src/core/memory/memoryFlags.js via memory-flags.mjs.
// Accepts either a runtimePaths object or a projectRoot string (tests).
export async function listMemoryV2RecordItems(runtimePathsOrRoot, { config, projectId, migratedFallback = false } = {}) {
  const memoryRoot = typeof runtimePathsOrRoot === 'string'
    ? path.join(runtimePathsOrRoot, '.ukit', 'storage', 'memory')
    : runtimePathsOrRoot.memoryRoot;
  const off = resolveMemoryStage(config, 'eligibility', { projectId }) === 'off';
  if (off && !migratedFallback) return [];
  const doc = await readJson(path.join(memoryRoot, 'v2', 'records.json'), null);
  const records = typeof doc?.schemaVersion === 'number' && doc.schemaVersion <= 2 && Array.isArray(doc.records) ? doc.records : [];
  const now = Date.now();

  return records
    .filter((record) => record && typeof record === 'object')
    .filter((record) => !off || (record.created_by === 'migration' && typeof record.provenance === 'string' && record.provenance.startsWith('legacy:')))
    .filter((record) => record.status === 'active')
    .filter((record) => record.valid_until == null || record.valid_until > now)
    .map((record) => ({
      id: `record:${record.id}`,
      type: 'record',
      record,
      content: {
        recordType: record.type,
        text: record.text,
        projectId: record.project_id,
        updatedAt: record.created_at,
      },
    }));
}

async function listMemoryItems(projectRoot, { config, projectId } = {}) {
  const runtimePaths = buildRuntimePaths(projectRoot);
  const userMemory = (await readJson(runtimePaths.userMemoryPath, null)) ?? { preferences: {}, rules: [] };
  // Once a v2 store exists it is authoritative, including archived records and
  // tombstones. Never revive its legacy source files after forget or corruption.
  let legacy = false;
  try { await fs.access(path.join(runtimePaths.memoryRoot, 'v2', 'records.json')); }
  catch (error) { legacy = error?.code === 'ENOENT'; }
  const projectMemories = legacy ? await readDirectoryJsonItems(runtimePaths.projectsDir) : [];
  const sessionMemories = legacy ? await readDirectoryJsonItems(runtimePaths.sessionsDir) : [];
  const recordMemories = await listMemoryV2RecordItems(runtimePaths, { config, projectId, migratedFallback: !legacy });
  return [
    {
      id: 'user:user',
      type: 'user',
      content: userMemory,
    },
    ...projectMemories.map((item) => ({
      id: `project:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'project',
      content: item.content,
    })),
    ...sessionMemories.map((item) => ({
      id: `session:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
      type: 'session',
      content: item.content,
    })),
    ...recordMemories,
  ];
}

// M05-01 (FR-008): record snippets carry a freshness label — ' [stale]' or
// ' [unknown]' — resolved via memory-freshness.mjs for the ≤2 rendered items
// only. `unknown` is rendered only when the record carries evidence that
// failed verification; no-evidence records stay unlabeled (token cost).
function buildPreviousContextSnippet(item, freshness = null) {
  const content = item.content ?? {};
  if (item.type === 'record') {
    const text = String(content.text ?? '').trim();
    const truncated = text.length > 120 ? `${text.slice(0, 117).replace(/[\uD800-\uDBFF]$/, '')}...` : text;
    const label = freshness?.state === 'stale'
      ? ' [stale]'
      : freshness?.state === 'unknown' && Array.isArray(item.record?.evidence) && item.record.evidence.length > 0
        ? ' [unknown]'
        : '';
    return `[${content.recordType ?? 'record'}] ${truncated}${label}`;
  }

  if (item.type === 'project') {
    const decisions = compactPhraseList((content.decisions ?? []).map((decision) => decision.what), { limit: 1 });
    const rules = compactPhraseList(content.activeRules ?? [], { limit: 1 });
    return `[project] ${content.name ?? content.id ?? 'project'} — decisions: ${decisions || 'n/a'}${rules ? ` — rules: ${rules}` : ''}`;
  }

  if (item.type === 'session') {
    const actions = compactPhraseList(content.keyActions ?? [], { limit: 1 });
    const nextSteps = compactPhraseList(content.nextSteps ?? [], { limit: 1 });
    return `[session] ${content.taskDescription ?? item.id} — outcome: ${content.outcome ?? 'unknown'}${actions ? ` — actions: ${actions}` : ''}${nextSteps ? ` — next: ${nextSteps}` : ''}`;
  }

  const rules = compactPhraseList(content.rules ?? [], { limit: 1 });
  return `[user] rules: ${rules || 'n/a'}`;
}

function compactPhraseList(values, { limit = 1, fallback = 'n/a' } = {}) {
  const normalized = unique(
    (values ?? [])
      .map((value) => String(value ?? '').trim())
      .filter(Boolean),
  );

  if (normalized.length === 0) {
    return fallback;
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join('; ')} (+${remaining} more)`
    : shown.join('; ');
}

async function buildPreviousContextLines(projectRoot, state, config) {
  if (!config?.memory?.enabled || !config?.memory?.progressiveRetrieval) {
    return [];
  }

  const taskQuery = String(
    state?.routingContext?.lastExplicitUserPromptText
    || state?.routingContext?.promptText
    || state?.routingContext?.targetFile
    || '',
  ).trim();
  if (!taskQuery) {
    return [];
  }

  const binding = await resolveProjectBinding(projectRoot);
  const items = await redactRecallDocs(
    await listMemoryItems(projectRoot, { config, projectId: binding.projectId }), config,
  );
  // v2/legacy dedup (M01-05): drop a record whose logical twin
  // (meta.legacyId → session:<id>, project_id → project:<id>) exists.
  const legacyIds = new Set(
    items.filter((item) => item.type !== 'record').map((item) => item.id),
  );
  const eligibleCtx = { projectId: binding.projectId, projectAliases: binding.aliases, includeUser: false };
  const eligibleItems = items
    .filter((item) => item.type !== 'user')
    .filter((item) => {
      if (item.type === 'record') {
        if (!memoryRecordEligible(item.record, eligibleCtx).ok) return false;
        const legacyKey = recordLegacyKey(item);
        return !(legacyKey && legacyIds.has(legacyKey));
      }
      if (item.type === 'project' || item.type === 'session') {
        return matchesProjectBinding(item, binding);
      }
      return true;
    });
  // Score-before-cut (3.5.1): every eligible item plus the markdown source
  // bullets goes through the shared BM25 engine; only then is the top 2 cut.
  const itemById = new Map();
  const docs = eligibleItems.map((item) => {
    itemById.set(item.id, item);
    return {
      id: item.id,
      type: item.type === 'record' ? item.record.type : item.type,
      provenance: item.type === 'record' ? item.record.provenance : undefined,
      // Records go in as their raw text, exactly as the CLI lane passes them: a
      // type prefix would defeat the engine's start-anchored episode shape checks.
      text: item.type === 'record'
        ? String(item.record.text ?? '')
        : buildMemorySegments(item).map((segment) => String(segment.text ?? '')).join(' '),
      created_at: getMemoryTimestamp(item),
    };
  });
  const recalled = await recallForHook({
    projectRoot, query: taskQuery, docs, config, limit: 2,
    annotate: (pool) => withValidity(projectRoot, pool),
  });
  const validityById = new Map(recalled.ranked.map((entry) => [entry.doc.id, entry.doc]));
  const rankedItems = recalled.ranked.map((entry) => (entry.doc.type === 'markdown'
    ? { id: entry.doc.id, type: 'markdown', doc: entry.doc }
    : itemById.get(entry.doc.id))).filter(Boolean);

  if (rankedItems.length === 0) {
    return [];
  }
  // Freshness is resolved post-limit only — the ≤2 rendered items, never the
  // pool. Resolver errors degrade to `unknown` and never break the hook.
  const freshnessById = new Map();
  await Promise.all(rankedItems.map(async (item) => {
    if (item.type !== 'record') return;
    try {
      freshnessById.set(item.id, await resolveRecordFreshness(item.record, { projectRoot }));
    } catch { /* absent → unlabeled */ }
  }));

  return [`- Previous context: ${rankedItems.map((item) => (item.type === 'markdown'
    ? renderMarkdownDoc(item.doc, 120)
    : `${buildPreviousContextSnippet(item, freshnessById.get(item.id))}${staleSuffix(validityById.get(item.id))}`)).join(' | ')}`];
}

// BUG-C23-13: only run main() on direct CLI invocation — an unguarded bottom
// call executes on ANY import(), reading the importer's stdin and exiting its
// process. Guard shape matches compact-threshold.mjs.
const isDirectRunMain = () => {
  if (!process.argv[1]) return false;
  try {
    const a = path.resolve(process.argv[1]);
    return pathToFileURL(a).href === import.meta.url || pathToFileURL(fsSync.realpathSync(a)).href === import.meta.url;
  } catch { return false; }
};
if (isDirectRunMain()) {
  main().catch((error) => {
    console.error('[UKit] Failed to build compact reinject context:', error?.message || String(error));
    if (!delivered && ready) {
      // The task state was already built: hand it over. Exit 0, because hosts drop the stdout of a failed hook.
      deliverReady();
      return;
    }
    // BUG-C23-01: stderr alone is invisible to the hook consumer — the §8
    // announce contract requires a stdout systemMessage on the crash path too.
    if (delivered) process.stdout.write('\n');
    emitSystemMessage(
      delivered
        ? 'UKit reinject-context rebuilt the context block but could not save its state. Run `ukit doctor` if this repeats.'
        : 'UKit reinject-context failed before it could rebuild the compact context block; '
          + 'the session continues without reinjected context this pass. Run `ukit doctor` if this repeats.',
    );
    process.exitCode = 1;
  });
}
