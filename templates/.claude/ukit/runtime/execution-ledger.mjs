#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { withFileLock } from './token-utils.mjs';

const LEDGER_VERSION = 1;
const RESUME_INTENT_VERSION = 1;
const RESUME_INTENT_TTL_MS = 30 * 60 * 1000;
const MAX_RECEIPTS = 24;
const MAX_SOURCE_FILES = 16;
const MAX_CONTINUATIONS = 6;
const IMPLEMENT_MODES = new Set([
  'tiny-fix',
  'local-fix',
  'local-build',
  'shared-edit',
  'find-cause',
  'map-impact',
]);

function safeSegment(value) {
  return String(value || 'default')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96) || 'default';
}

function firstDefined(values) {
  return values.find((value) => value !== undefined && value !== null);
}

function explicitSessionId(value = {}) {
  const candidate = firstDefined([
    value.session_id,
    value.sessionId,
  ]);
  const normalized = candidate === undefined || candidate === null ? '' : String(candidate).trim();
  return normalized || null;
}

function sessionIdentity(payload = {}) {
  const sessionId = explicitSessionId(payload);
  if (sessionId) return safeSegment(sessionId);

  const transcriptPath = firstDefined([
    payload.transcript_path,
    payload.transcriptPath,
  ]);
  if (transcriptPath) {
    return `transcript-${crypto.createHash('sha256').update(String(transcriptPath)).digest('hex').slice(0, 20)}`;
  }
  return 'default';
}

function ledgerPath(projectRoot, payload = {}) {
  return path.join(
    projectRoot,
    '.ukit',
    'storage',
    'cache',
    'exec-ledger',
    `${sessionIdentity(payload)}.json`,
  );
}

function resumeIntentPath(projectRoot, sessionId) {
  return path.join(
    projectRoot,
    '.ukit',
    'storage',
    'cache',
    'resume-intents',
    `${safeSegment(sessionId)}.json`,
  );
}

async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${process.pid}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  await fs.rename(tempPath, filePath);
}

export async function readRouteState(projectRoot, payload = {}) {
  const state = await readJson(path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json'), null);
  const sessionId = explicitSessionId(payload);
  const stateSessionId = explicitSessionId(state || {});
  if (!state || !sessionId) return state;
  if (!stateSessionId) return null;
  return stateSessionId === sessionId ? state : null;
}

export async function readExecutionLedger(projectRoot, payload = {}) {
  return readJson(ledgerPath(projectRoot, payload), null);
}

function promptKeyFromText(promptText) {
  const normalized = String(promptText || '').trim();
  if (!normalized) return null;
  return `prompt-${crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 20)}`;
}

function explicitPromptKey(routeState = {}) {
  return promptKeyFromText(routeState?.routingContext?.lastExplicitUserPromptText);
}

function hasUnfinishedCompletion(state = {}, ledger = {}) {
  if (ledger?.blocker) return false;
  const mode = state?.routeSummary?.executionMode || state?.routeSummary?.approachSelector?.executionMode;
  if (!IMPLEMENT_MODES.has(mode)) return false;
  const required = requiredEvidence(state);
  if (required.length === 0) return false;
  return required.some((item) => !evidenceSatisfied(item, ledger, state?.routeSummary || {}));
}

function resumeSessionHash(sessionId) {
  return crypto.createHash('sha256').update(String(sessionId)).digest('hex').slice(0, 32);
}

export async function readResumableExecution(projectRoot, payload = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  if (!state || !ledger || !ledger.sessionId || ledger.sessionId !== sessionId
    || ledger.sessionKey !== safeSegment(sessionId) || !ledger.requestKey
    || !ledger.promptKey || !promptKey || ledger.promptKey !== promptKey
    || !hasUnfinishedCompletion(state, ledger)) {
    return null;
  }
  return { state, ledger, sessionId };
}

export async function readResumeIntent(projectRoot, payload = {}, { consume = false, now = Date.now() } = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const intent = await readJson(resumeIntentPath(projectRoot, sessionId), null);
  if (!intent || intent.version !== RESUME_INTENT_VERSION) return null;
  if (intent.sessionKey !== safeSegment(sessionId) || intent.sessionHash !== resumeSessionHash(sessionId)) return null;
  if (!intent.promptKey || !intent.requestKey || !Number.isFinite(intent.expiresAt) || intent.expiresAt <= now) return null;

  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  // Identity is session + promptKey, NOT requestKey. The router re-keys requestKey on
  // every tool call (commandText/targetFile are part of the key), so requiring requestKey
  // equality invalidated the intent after the FIRST tool call between the gate block and
  // the compaction — the post-compact session then had no continuation instruction and
  // sat idle silently. hasUnfinishedCompletion still re-validates against the CURRENT
  // ledger evidence, so a request that finished meanwhile consumes nothing and never
  // resumes; a genuinely different prompt produces a different promptKey and stays dead.
  if (!state || !ledger || ledger.sessionId !== sessionId
    || ledger.sessionKey !== safeSegment(sessionId)
    || promptKey !== intent.promptKey
    || ledger.promptKey !== intent.promptKey
    || !hasUnfinishedCompletion(state, ledger)) {
    return null;
  }
  if (consume) {
    await fs.rm(resumeIntentPath(projectRoot, sessionId), { force: true });
  }
  return intent;
}

export async function writeResumeIntent(projectRoot, payload = {}, { now = Date.now() } = {}) {
  const sessionId = explicitSessionId(payload);
  if (!sessionId) return null;
  const state = await readRouteState(projectRoot, payload);
  const ledger = await readExecutionLedger(projectRoot, payload);
  const promptKey = explicitPromptKey(state || {});
  if (!state || !ledger || ledger.sessionId !== sessionId || !promptKey
    || ledger.promptKey !== promptKey || !ledger.requestKey || !hasUnfinishedCompletion(state, ledger)) {
    return null;
  }
  const intent = {
    version: RESUME_INTENT_VERSION,
    sessionKey: safeSegment(sessionId),
    sessionHash: resumeSessionHash(sessionId),
    promptKey,
    requestKey: ledger.requestKey,
    routeFingerprint: state.fingerprint || null,
    createdAt: now,
    expiresAt: now + RESUME_INTENT_TTL_MS,
  };
  await writeJsonAtomic(resumeIntentPath(projectRoot, sessionId), intent);
  return intent;
}

function explicitError(payload = {}) {
  return [
    payload.isError,
    payload.is_error,
    payload.tool_output?.isError,
    payload.tool_output?.is_error,
    payload.tool_result?.isError,
    payload.tool_result?.is_error,
    payload.tool_response?.isError,
    payload.tool_response?.is_error,
  ].some((value) => value === true);
}

function extractExitCode(payload = {}) {
  const candidates = [
    payload.tool_output?.exitCode,
    payload.tool_output?.exit_code,
    payload.tool_result?.details?.exitCode,
    payload.tool_result?.details?.exit_code,
    payload.tool_result?.exitCode,
    payload.tool_result?.exit_code,
    payload.tool_response?.exitCode,
    payload.tool_response?.exit_code,
    payload.exitCode,
    payload.exit_code,
  ];
  for (const value of candidates) {
    const number = Number(value);
    if (Number.isFinite(number)) return number;
  }
  return null;
}

function isVerificationCommand(command) {
  const text = String(command || '').trim();
  if (!text) return false;
  return [
    /(?:^|\s)(?:vitest|jest|mocha|ava|pytest|py\.test)(?:\s|$)/i,
    /(?:^|\s)(?:npm|pnpm|yarn|bun)(?:\s+run)?\s+(?:test|lint|typecheck|check|build)(?:\s|$)/i,
    /(?:^|\s)(?:tsc|eslint|biome|ruff|mypy)(?:\s|$)/i,
    /(?:^|\s)node\s+--check(?:\s|$)/i,
  ].some((pattern) => pattern.test(text));
}

function compactReceipt(receipt) {
  const compact = {
    ts: receipt.ts,
    kind: receipt.kind,
    success: receipt.success,
  };
  for (const key of ['toolName', 'toolUseId', 'file', 'command', 'exitCode', 'scope', 'error']) {
    if (receipt[key] !== undefined && receipt[key] !== null && receipt[key] !== '') {
      compact[key] = receipt[key];
    }
  }
  return compact;
}

/**
 * Target-aware matching between a receipt's file and a routed expected file. Both sides
 * may disagree about absolute vs relative spelling (hook payloads carry absolute paths,
 * the router carries repo-relative ones), so exact equality, path-suffix, and bare-name
 * matches all count.
 */
function fileMatchesExpected(receiptFile, expectedFile) {
  if (!receiptFile || !expectedFile) return false;
  const receipt = String(receiptFile).replace(/\\/g, '/').replace(/^\.\//, '');
  const expected = String(expectedFile).replace(/\\/g, '/').replace(/^\.\//, '');
  if (receipt === expected) return true;
  if (receipt.endsWith(`/${expected}`) || expected.endsWith(`/${receipt}`)) return true;
  if (!expected.includes('/')) {
    const base = receipt.split('/').pop();
    return base === expected;
  }
  return false;
}

function terminalShellCommandUnit(command) {
  const text = String(command || '').trim();
  if (!text) return null;

  let quote = null;
  let escaped = false;
  let segmentStart = 0;
  let hasAndChain = false;

  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      continue;
    }

    // This deliberately recognizes only a simple top-level `&&` chain. Other shell
    // control/grouping syntax can mask a terminal command's status, so it must remain
    // broad rather than being trusted as targeted completion evidence.
    if (char === ';' || char === '|' || char === '`' || char === '(' || char === ')' || char === '\n' || char === '\r') {
      return null;
    }
    if (char === '&') {
      if (text[index + 1] !== '&') return null;
      if (!text.slice(segmentStart, index).trim()) return null;
      hasAndChain = true;
      segmentStart = index + 2;
      index += 1;
    }
  }

  if (quote || escaped) return null;
  const terminalUnit = text.slice(segmentStart).trim();
  if (!terminalUnit) return null;
  return hasAndChain ? terminalUnit : text;
}

function matchesRoutedCommand(command, routedCommand) {
  const receipt = terminalShellCommandUnit(command);
  const routed = String(routedCommand || '').trim();
  if (!receipt || !routed) return false;
  return receipt === routed || receipt.startsWith(routed) || routed.startsWith(receipt);
}

function routedVerificationCommands(routeSummary = {}) {
  const preferred = Array.isArray(routeSummary?.preferredOrder) ? routeSummary.preferredOrder : [];
  const primary = Array.isArray(routeSummary?.primaryCommands) ? routeSummary.primaryCommands : [];
  return preferred.length > 0 ? preferred : primary;
}

function appendReceipt(receipts, receipt) {
  return [...(receipts || []), compactReceipt(receipt)].slice(-MAX_RECEIPTS);
}

// A re-key within the same logical request must not drop the evidence the request
// already produced — that turned one finished task into a cap-exhausted forced stop.
// A genuinely different prompt keeps a clean slate so old work never satisfies a new
// request's completion gate.
function carriedEvidenceLedger(fresh, current) {
  if (!current || !fresh.promptKey || !current.promptKey || current.promptKey !== fresh.promptKey) {
    return fresh;
  }
  return {
    ...fresh,
    sourceSucceeded: fresh.sourceSucceeded || current.sourceSucceeded === true,
    // targeted-verification evidence (2.3.0) must survive the same re-key carry as the
    // coarse flags, or the stricter gates re-demand evidence mid-request — the exact
    // stall this carry exists to prevent.
    targetedVerificationSucceeded: fresh.targetedVerificationSucceeded
      || current.targetedVerificationSucceeded === true,
    sourceFiles: [...new Set([...(current.sourceFiles || []), ...(fresh.sourceFiles || [])])]
      .slice(-MAX_SOURCE_FILES),
    writeAttempted: fresh.writeAttempted || current.writeAttempted === true,
    writeSucceeded: fresh.writeSucceeded || current.writeSucceeded === true,
    verificationAttempted: fresh.verificationAttempted || current.verificationAttempted === true,
    verificationSucceeded: fresh.verificationSucceeded || current.verificationSucceeded === true,
    verificationFailed: fresh.verificationFailed || current.verificationFailed === true,
    receipts: [...(current.receipts || [])].slice(-MAX_RECEIPTS),
  };
}

// The router rebuilds requestKey per tool call (commandText/targetFile are part of the
// key), so requestKey changes mid-request on every verification command — and a subagent's
// Edit can additionally re-classify executionMode/taskType for the same user prompt. The
// logical request identity is therefore the prompt text alone: hash it so completion
// evidence survives any re-key/re-route within one request without leaking across requests.
// States with no recorded prompt text get no identity and never carry evidence.
function evidencePromptKey(routeState) {
  const promptText = String(routeState?.routingContext?.lastExplicitUserPromptText || '').trim();
  if (!promptText) return null;
  return `prompt-${crypto.createHash('sha256').update(promptText).digest('hex').slice(0, 20)}`;
}

function freshLedger(payload, routeState, harness) {
  return {
    version: LEDGER_VERSION,
    sessionKey: sessionIdentity(payload),
    sessionId: payload.session_id || payload.sessionId || null,
    transcriptPath: payload.transcript_path || payload.transcriptPath || null,
    harness,
    requestKey: routeState?.requestKey || null,
    promptKey: evidencePromptKey(routeState),
    routeFingerprint: routeState?.fingerprint || null,
    sourceSucceeded: false,
    sourceFiles: [],
    writeAttempted: false,
    writeSucceeded: false,
    verificationAttempted: false,
    verificationSucceeded: false,
    verificationFailed: false,
    receipts: [],
    blocker: null,
    continuationCount: 0,
    notified: false,
    updatedAt: Date.now(),
  };
}

export async function recordExecutionReceipt({
  projectRoot,
  payload = {},
  toolName = payload.tool_name,
  harness = 'unknown',
} = {}) {
  if (!projectRoot || !toolName) return null;
  const routeState = await readRouteState(projectRoot, payload);
  const current = await readExecutionLedger(projectRoot, payload);
  const ledger = !current || current.requestKey !== (routeState?.requestKey || null)
    ? carriedEvidenceLedger(freshLedger(payload, routeState, harness), current)
    : { ...current, harness: current.harness || harness };

  const failed = explicitError(payload);
  const exitCode = extractExitCode(payload);
  const success = !failed && (exitCode === null || exitCode === 0);
  const toolInput = payload.tool_input || {};
  const receipt = {
    ts: Date.now(),
    toolName,
    toolUseId: payload.tool_use_id || null,
    success,
    exitCode,
  };

  if (toolName === 'Read' || toolName === 'Grep' || toolName === 'Glob') {
    receipt.kind = 'source';
    receipt.file = toolInput.file_path || toolInput.path || null;
    ledger.sourceSucceeded ||= success;
    if (success && receipt.file) {
      ledger.sourceFiles = [...new Set([...(ledger.sourceFiles || []), receipt.file])].slice(-MAX_SOURCE_FILES);
    }
  } else if (toolName === 'Edit' || toolName === 'Write') {
    receipt.kind = 'write';
    receipt.file = toolInput.file_path || toolInput.path || toolInput.paths?.[0] || null;
    ledger.writeAttempted = true;
    ledger.writeSucceeded ||= success;
  } else if (toolName === 'Bash' && isVerificationCommand(toolInput.command)) {
    receipt.kind = 'verification';
    receipt.command = String(toolInput.command || '').trim();
    // WS-C routed-verification receipt: a command counts as "targeted" when it matches the
    // routed plan (preferredOrder / primaryCommands). Off-plan verification still records
    // as broad — counted only when the route carried no commands at all.
    const routedCommands = routedVerificationCommands(routeState?.routeSummary);
    if (routedCommands.length > 0) {
      const matched = routedCommands.find((cmd) => matchesRoutedCommand(receipt.command, cmd));
      receipt.scope = matched ? 'targeted' : 'broad';
      if (receipt.scope === 'targeted') {
        ledger.targetedVerificationSucceeded ||= success;
      }
    }
    ledger.verificationAttempted = true;
    ledger.verificationSucceeded ||= success;
    ledger.verificationFailed ||= !success;
  } else {
    return ledger;
  }

  ledger.receipts = appendReceipt(ledger.receipts, receipt);
  ledger.updatedAt = Date.now();
  await writeJsonAtomic(ledgerPath(projectRoot, payload), ledger);
  return ledger;
}

function requiredEvidence(state = {}) {
  const routeSummary = state?.routeSummary || {};
  const contractEvidence = routeSummary.executionContract?.completionEvidence;
  if (Array.isArray(contractEvidence) && contractEvidence.length > 0) {
    return [...new Set(contractEvidence)];
  }
  return [...new Set(routeSummary.completionState?.missingEvidence || [])];
}

function evidenceSatisfied(evidence, ledger = {}, routeSummary = {}) {
  if (evidence === 'write-evidence') return ledger.writeSucceeded === true;
  if (evidence === 'verification-evidence') {
    // WS-C: when the route names concrete verification commands, only a receipt that ran
    // one of them counts — an unrelated `yarn test` no longer satisfies the gate.
    const routedCommands = routedVerificationCommands(routeSummary);
    if (routedCommands.length > 0) {
      return ledger.targetedVerificationSucceeded === true;
    }
    return ledger.verificationSucceeded === true;
  }
  if (evidence === 'impact-evidence') {
    // WS-C: when the route names expected source files, a read must cover one of them —
    // ANY read (e.g. docs) no longer satisfies the impact-evidence gate.
    const expectedFiles = Array.isArray(routeSummary?.expectedSourceFiles)
      ? routeSummary.expectedSourceFiles
      : [];
    if (expectedFiles.length > 0) {
      const readFiles = Array.isArray(ledger.sourceFiles) ? ledger.sourceFiles : [];
      return readFiles.some((file) => expectedFiles.some((expected) => fileMatchesExpected(file, expected)));
    }
    return ledger.sourceSucceeded === true;
  }
  return false;
}

function recoveryInstruction(missingEvidence, ledger = {}, routeSummary = {}) {
  let instruction = null;
  if (missingEvidence.includes('write-evidence')) {
    if (!ledger.sourceSucceeded) {
      instruction = 'Pull one bounded indexed source slice, then make the requested Edit/Write in this continuation.';
    } else if (ledger.writeAttempted && !ledger.writeSucceeded) {
      instruction = 'Recover from the failed mutation using the current error, then retry the smallest correct Edit/Write.';
    } else {
      instruction = 'Make the smallest correct Edit/Write now; do not end after more read-only analysis.';
    }
  } else if (missingEvidence.includes('verification-evidence')) {
    if (ledger.verificationFailed) {
      instruction = 'Use the latest failed verification output, fix the failure, and rerun targeted verification.';
    } else {
      const routedCommands = routedVerificationCommands(routeSummary);
      if (routedCommands.length > 0 && ledger.verificationSucceeded && !ledger.targetedVerificationSucceeded) {
        instruction = `Verification ran but did not match the routed plan (${routedCommands.slice(0, 3).join('; ')}). Run one of those and inspect its result before stopping.`;
      } else {
        instruction = 'Run the routed targeted verification now and inspect its result before stopping.';
      }
    }
  }
  // WS-C: the target hint travels with the reason whenever impact evidence is missing and
  // the route names expected files — it must survive branch precedence above.
  if (missingEvidence.includes('impact-evidence')) {
    const expectedFiles = Array.isArray(routeSummary?.expectedSourceFiles) ? routeSummary.expectedSourceFiles : [];
    if (expectedFiles.length > 0 && !expectedFiles.some(
      (expected) => (ledger.sourceFiles || []).some((file) => fileMatchesExpected(file, expected))
    )) {
      const hint = `Read the routed target files (${expectedFiles.slice(0, 3).join(', ')}) — reads of unrelated files do not count as impact evidence.`;
      instruction = instruction ? `${instruction} ${hint}` : hint;
    }
  }
  return instruction ?? 'Complete the current routed milestone before stopping.';
}

export function evaluateCompletion({ state = {}, ledger = {} } = {}) {
  const routeSummary = state?.routeSummary || {};
  // Explicit vibecode autonomy: the user asked UKit to run one prompt to a finished result,
  // so the completion gate keeps pushing instead of releasing at the continuation cap.
  const vibecode = routeSummary.autonomyLevel === 'vibecode';
  const mode = routeSummary.executionMode || routeSummary.approachSelector?.executionMode || null;
  const evidence = requiredEvidence(state);
  if (ledger?.blocker) {
    return { continue: false, notify: false, missingEvidence: [] };
  }
  if (evidence.length === 0) {
    return { continue: false, notify: false, missingEvidence: [] };
  }

  const sameRequest = !ledger?.requestKey || !state?.requestKey || ledger.requestKey === state.requestKey;
  const effectiveLedger = sameRequest ? ledger : {};
  const missingEvidence = evidence.filter((item) => !evidenceSatisfied(item, effectiveLedger, routeSummary));
  if (missingEvidence.length === 0) {
    return { continue: false, notify: false, missingEvidence: [] };
  }

  // `find-cause` can validly end clean: an investigation may establish that no actionable
  // defect exists. Its contract says a FIX cannot be claimed without write + verification;
  // it does not make a mutation mandatory. Treating missing evidence as an unconditional
  // command to edit made a clean audit self-block forever (Stop -> "make an Edit" -> no
  // honest edit exists -> Stop again). Once a mutation was attempted, retain the normal
  // recovery gate — only a no-mutation, recommend-only investigation that has not already
  // observed a failed verification gets this release valve. A route that named an actionable
  // command, or a failing check, has concrete unfinished work and must keep recovering.
  if (
    mode === 'find-cause'
    && routeSummary.policyMode === 'recommend-only'
    && !effectiveLedger.writeAttempted
    && !effectiveLedger.verificationFailed
  ) {
    return {
      continue: false,
      notify: true,
      missingEvidence,
      reason: 'UKit investigation ended without a mutation. A clean audit is valid; report whether no actionable defect was found or a concrete blocker remains. Do not claim a bug was fixed without write and verification evidence.',
    };
  }

  const gated = IMPLEMENT_MODES.has(mode);
  if (!gated) {
    return {
      continue: false,
      notify: true,
      missingEvidence,
      reason: `UKit completion gate: missing ${missingEvidence.join(', ')}. This mode does not auto-continue; tell the user what is unfinished.`,
    };
  }

  // Continuation attempts only make sense within the request that minted them: a new
  // routed request in the same session must start with a fresh budget, otherwise a cap
  // exhausted on task A suppresses recovery for task B.
  const staleContinuations = effectiveLedger?.continuationRequestKey
    && state?.requestKey
    && effectiveLedger.continuationRequestKey !== state.requestKey;
  const continuationCount = staleContinuations
    ? 0
    : Number(effectiveLedger?.continuationCount || 0);
  if (!vibecode && continuationCount >= MAX_CONTINUATIONS) {
    if (effectiveLedger?.notified === true) {
      return {
        continue: false,
        capped: true,
        notify: true,
        missingEvidence,
        reason: `UKit continuation cap reached with missing evidence: ${missingEvidence.join(', ')}.`,
      };
    }
    return {
      continue: true,
      finalNotice: true,
      notify: true,
      capped: true,
      missingEvidence,
      reason: `UKit stopping with unfinished work: ${missingEvidence.join(', ')}. Tell the user what is unfinished and stop; do not continue further.`,
    };
  }

  const finalAttempt = !vibecode && continuationCount === MAX_CONTINUATIONS - 1;
  const instruction = recoveryInstruction(missingEvidence, effectiveLedger, routeSummary);
  return {
    continue: true,
    missingEvidence,
    reason: [
      `UKit completion gate: missing ${missingEvidence.join(', ')}.`,
      instruction,
      finalAttempt ? 'Final automatic recovery attempt: finish now or report a concrete blocker with its evidence.' : null,
      vibecode ? 'Continuous (vibecode) execution is active: keep working until the requested result is complete; UKit stops only on completion evidence, a genuine blocker, or a dangerous-command decision.' : null,
    ].filter(Boolean).join(' '),
  };
}

export async function incrementContinuation(projectRoot, payload = {}, ledger = null, requestKey = null) {
  const target = ledgerPath(projectRoot, payload);
  // Locked re-read: parallel subagents firing Stop hooks share one ledger file, and a
  // stale-snapshot rewrite would reset each other's continuationCount — the budget would
  // never advance and the gate would keep issuing continuations.
  return withFileLock(target, async () => {
    const current = await readExecutionLedger(projectRoot, payload) || ledger || freshLedger(payload, null, 'unknown');
    // Mirror evaluateCompletion's staleness rule: a count minted by an earlier request must
    // not be carried into the new request's budget, or the cap fires early (evaluate says 0,
    // persist says 7) and the next request inherits a nearly exhausted budget.
    const stale = requestKey
      && current?.continuationRequestKey
      && current.continuationRequestKey !== requestKey;
    const next = {
      ...current,
      continuationCount: (stale ? 0 : Number(current.continuationCount || 0)) + 1,
      ...(requestKey ? { continuationRequestKey: requestKey } : {}),
      lastContinuationAt: Date.now(),
      updatedAt: Date.now(),
    };
    await writeJsonAtomic(target, next);
    return next;
  });
}

export async function markNotified(projectRoot, payload = {}, ledger = null) {
  const target = ledgerPath(projectRoot, payload);
  return withFileLock(target, async () => {
    const current = await readExecutionLedger(projectRoot, payload) || ledger || freshLedger(payload, null, 'unknown');
    const next = { ...current, notified: true, updatedAt: Date.now() };
    await writeJsonAtomic(target, next);
    return next;
  });
}

async function readStdin() {
  if (process.stdin.isTTY) return '';
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(String(chunk));
  return chunks.join('');
}

async function main() {
  const payload = JSON.parse((await readStdin()) || '{}');
  const projectRoot = process.env.CLAUDE_PROJECT_DIR || payload.cwd || process.cwd();
  if (process.argv.includes('--record')) {
    await recordExecutionReceipt({
      projectRoot,
      payload,
      toolName: payload.tool_name,
      harness: process.env.UKIT_HARNESS || 'claude-code',
    });
    return;
  }
  if (process.argv.includes('--evaluate-stop')) {
    const state = await readRouteState(projectRoot, payload);
    const ledger = await readExecutionLedger(projectRoot, payload) || {};
    const result = evaluateCompletion({ state, ledger });

    // A session ledger with activity proves this session was routed and accumulating
    // evidence. If the route state is now missing or unreadable (router crashed/timed out
    // before persisting it, or the session stamp was lost), the gate cannot evaluate
    // completion — and ending silently there is indistinguishable from a mid-run stall.
    // Surface the loss so the user sees WHY the run released. Sessions that were never
    // routed (no ledger activity at all) stay silent: there is nothing to report.
    if (!state && (ledger.sourceSucceeded || ledger.writeAttempted
      || ledger.verificationAttempted || (ledger.receipts || []).length > 0)) {
      process.stdout.write(`${JSON.stringify({
        systemMessage: 'UKit completion gate: route state for this session was lost before the stop was evaluated (router did not persist it), so unfinished work could not be verified. Send the task again in a new message to re-route and finish it.',
      })}\n`);
      return;
    }

    // Claude Code invokes Stop again after a Stop hook blocks the first stop. Re-blocking
    // that recovery turn creates a self-sustaining loop, so let it end normally instead.
    // If work still lacks evidence, surface the recovery reason to the user rather than
    // silently ending after the automatic continuation.
    // Vibecode autonomy keeps pushing through the reentrant Stop as well: the recovery turn
    // after a block is another chance to finish the work, not a release valve. Block again
    // with the reason; the loop still ends the moment evidence lands or a blocker appears.
    if (payload.stop_hook_active === true && state?.routeSummary?.autonomyLevel !== 'vibecode') {
      if (result.continue || result.capped || result.notify) {
        const recoveryReason = result.reason
          || 'UKit completion gate reached its continuation limit; unfinished work was not retried again.';
        process.stdout.write(`${JSON.stringify({
          systemMessage: `UKit stopped automatic recovery after one continuation: ${recoveryReason}`,
        })}\n`);
      }
      return;
    }

    if (result.continue) {
      if (result.finalNotice) await markNotified(projectRoot, payload, ledger);
      else await incrementContinuation(projectRoot, payload, ledger, state?.requestKey || null);
      process.stdout.write(`${JSON.stringify({ decision: 'block', reason: result.reason })}\n`);
    } else if (result.capped || result.notify) {
      // Non-blocking endings (non-gated modes, or cap reached after the final notice) must
      // still tell the user what is unfinished — a silent end is indistinguishable from a stall.
      process.stderr.write(`[ukit-completion] ${result.reason}\n`);
      process.stdout.write(`${JSON.stringify({ systemMessage: result.reason })}\n`);
    }
  }
}

// Compare real paths: a project under a symlinked root (macOS /tmp -> /private/tmp, or a
// symlinked work directory) makes import.meta.url resolve to the real path while argv[1]
// keeps the symlinked spelling. Without realpath the guard silently never runs the CLI.
function isDirectRun() {
  const argvPath = process.argv[1];
  if (!argvPath) return false;
  const selfPath = fileURLToPath(import.meta.url);
  const resolved = path.resolve(argvPath);
  if (selfPath === resolved) return true;
  try {
    return fsSync.realpathSync(selfPath) === fsSync.realpathSync(resolved);
  } catch {
    return false;
  }
}

if (isDirectRun()) {
  main().catch((error) => {
    process.stderr.write(`[ukit-execution-ledger] ${error?.message || error}\n`);
    process.exitCode = 1;
  });
}
