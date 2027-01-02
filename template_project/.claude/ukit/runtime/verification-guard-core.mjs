// verification-guard core: PreToolUse verification-order advisory. Shared by the in-proc chain step
// (hooks/verification-guard.mjs) and the CLI entry used by verification-guard.sh. Returns the stdout string.
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const fs = fsSync.promises;
const STATE_FRESH_MS = 30 * 60 * 1000;
const NEW_SOURCE_FILE_RE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|css|scss|sass|less|html)$/i;
const readTextSafe = async (filePath) => { try { return await fs.readFile(filePath, 'utf8'); } catch { return ''; } };
async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  try {
    await fs.writeFile(tempPath, JSON.stringify(value, null, 2) + '\n');
    await fs.rename(tempPath, filePath);
  } catch (error) {
    try {
      await fs.rm(tempPath, { force: true });
    } catch {}
    throw error;
  }
}

function normalizeCommand(value) {
  return String(value || '').trim().replace(/\s+/g, ' ');
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

function formatCompactCommandList(values, {
  limit = 2,
  separator = ' | ',
  empty = 'none',
} = {}) {
  const normalized = unique((values || []).map(normalizeCommand).filter(Boolean));
  if (normalized.length === 0) {
    return empty;
  }

  const shown = normalized.slice(0, limit);
  const remaining = normalized.length - shown.length;
  return remaining > 0
    ? `${shown.join(separator)}${separator}+${remaining} more`
    : shown.join(separator);
}

function stripShellQuotes(value) {
  return String(value || '').replace(/^['"]|['"]$/g, '');
}

function compactHelperHint(command) {
  if (typeof command !== 'string' || !command.trim()) return '';

  const normalized = command.trim().replace(/\s+/g, ' ');
  const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
  if (!scriptMatch) return normalized.length > 96 ? normalized.slice(0, 93) + '...' : normalized;

  const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
  const rest = scriptMatch[2] || '';
  const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
  const typeMatch = rest.match(/--type\s+(\S+)/);
  const parts = [scriptName];
  if (targetMatch) parts.push('target=' + stripShellQuotes(targetMatch[1]));
  if (typeMatch) parts.push('type=' + typeMatch[1]);
  return parts.join(' ');
}

// Quote-aware split of a compound shell command on unquoted && || ; | & and newlines.
// Leading `cd <dir>` parts are dropped so `cd app && yarn test` is judged by `yarn test`.
function commandParts(command) {
  const parts = [];
  let cur = '';
  let quote = '';
  const text = String(command || '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\' && quote === '"' && i + 1 < text.length) cur += text[++i];
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") { quote = ch; cur += ch; }
    else if (ch === '\\' && i + 1 < text.length) { cur += ch + text[++i]; }
    else if (';&|\n'.includes(ch)) { parts.push(cur); cur = ''; }
    else cur += ch;
  }
  parts.push(cur);
  return parts.map((part) => part.trim().replace(/\s+/g, ' ')).filter((part) => part && !/^cd(?:\s|$)/.test(part));
}

function looksTargetedTestCommand(command) {
  return commandParts(command).some(looksTargetedPart);
}

function looksTargetedPart(command) {
  return (
    /\.(test|spec)\.[a-z0-9]+/i.test(command)
    || /(^|\s)(tests?|specs?)\//i.test(command)
    || /(--runTestsByPath|--testPathPattern|--grep|--filter)\b/i.test(command)
  );
}

export function isBroadTestCommand(command) {
  return commandParts(command).some(isBroadTestPart);
}

function isBroadTestPart(command) {
  if (!command) return false;
  if (looksTargetedPart(command)) return false;
  return [
    /^yarn test(?:\s|$)/i,
    /^pnpm test(?:\s|$)/i,
    /^bun test(?:\s|$)/i,
    /^bun run test(?:\s|$)/i,
    /^npm test(?:\s|$)/i,
    /^npm run test(?:\s|$)/i,
    /^vitest(?:\s|$)/i,
    /^npx vitest(?:\s|$)/i,
    /^jest(?:\s|$)/i,
    /^npx jest(?:\s|$)/i,
  ].some((pattern) => pattern.test(command));
}

export function isVerificationCommand(command) {
  return commandParts(command).some(isVerificationPart);
}

function isVerificationPart(command) {
  if (!command) return false;
  if (isBroadTestPart(command) || looksTargetedPart(command)) return true;
  return [
    /^yarn lint(?:\s|$)/i,
    /^pnpm lint(?:\s|$)/i,
    /^bun lint(?:\s|$)/i,
    /^bun run lint(?:\s|$)/i,
    /^npm run lint(?:\s|$)/i,
    /^yarn typecheck(?:\s|$)/i,
    /^pnpm typecheck(?:\s|$)/i,
    /^bun typecheck(?:\s|$)/i,
    /^bun run typecheck(?:\s|$)/i,
    /^npm run typecheck(?:\s|$)/i,
    /^tsc(?:\s|$)/i,
  ].some((pattern) => pattern.test(command));
}

// F-15: execution-ledger.mjs mirrors this list in its own
// isExplicitBroadVerificationRequest — the completion gate honors the same
// explicit-broad signal when classifying a scope='broad' receipt. Keep both in sync.
function isExplicitBroadVerificationRequest(promptText) {
  const text = String(promptText || '').toLowerCase();
  return [
    /run (the )?full test suite/,
    /run all tests/,
    /full verification/,
    /verify everything/,
    /run the whole suite/,
    /run broad verification/,
    /full suite/,
    /chạy (?:toàn bộ|full) test/,
    /chạy hết test/,
    /chạy full test suite/,
    /verify toàn bộ/,
    /kiểm tra toàn bộ/,
    // Plan-driven execution prompts often authorize the plan's final broad
    // verification without spelling it as "full test suite".
    /(?:run|execute|implement|do)\b.*\bfull\b.*\b(?:prd\s+)?plan\b/,
    /\bfull\b.*\b(?:prd\s+)?plan\b.*\b(?:verify|verification|test|tests)\b/,
    /(?:chạy|lam|làm|thực hiện|triển khai)\b.*\bfull\b.*\b(?:prd|plan|ke hoach|kế hoạch)\b/,
    /\bfull\b.*\b(?:prd|plan|ke hoach|kế hoạch)\b.*\b(?:verify|verification|test|tests|kiểm tra)\b/,
  ].some((pattern) => pattern.test(text));
}

function collectRecentPromptTexts(state, routeCache, maxAgeMs) {
  const prompts = [
    state?.routingContext?.lastExplicitUserPromptText,
    state?.routingContext?.promptText,
  ];
  const now = Date.now();

  for (const entry of routeCache?.entries ?? []) {
    const updatedAt = Number(entry?.updatedAt ?? entry?.ts ?? 0);
    if (Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt > maxAgeMs) {
      continue;
    }
    prompts.push(
      entry?.routingContext?.lastExplicitUserPromptText,
      entry?.routingContext?.promptText,
    );
  }

  return unique(prompts.map((prompt) => String(prompt || '').trim()).filter(Boolean));
}

function hasRecentExplicitBroadVerificationRequest(state, routeCache, maxAgeMs) {
  return collectRecentPromptTexts(state, routeCache, maxAgeMs)
    .some((promptText) => isExplicitBroadVerificationRequest(promptText));
}

function collectRecentRouteSummaries(routeCache, maxAgeMs) {
  const now = Date.now();
  const summaries = [];

  for (const entry of routeCache?.entries ?? []) {
    const updatedAt = Number(entry?.updatedAt ?? entry?.ts ?? 0);
    if (Number.isFinite(updatedAt) && updatedAt > 0 && now - updatedAt > maxAgeMs) {
      continue;
    }
    if (entry?.routeSummary && typeof entry.routeSummary === 'object') {
      summaries.push(entry.routeSummary);
    }
  }

  return summaries;
}

function collectAttemptedCommands(progress, {
  currentFingerprint = null,
  maxAgeMs,
} = {}) {
  const now = Date.now();
  const attempted = [];
  const progressUpdatedAt = Number(progress?.updatedAt ?? 0);
  const legacyProgressIsFresh = Number.isFinite(progressUpdatedAt)
    && progressUpdatedAt > 0
    && now - progressUpdatedAt <= maxAgeMs;

  if (progress?.fingerprint === currentFingerprint || legacyProgressIsFresh) {
    attempted.push(...(progress?.attemptedCommands ?? []));
  }

  for (const entry of progress?.recentAttempts ?? []) {
    const ts = Number(entry?.ts ?? 0);
    if (Number.isFinite(ts) && ts > 0 && now - ts <= maxAgeMs) {
      attempted.push(entry.command);
    }
  }

  return new Set(attempted.map(normalizeCommand).filter(Boolean));
}

function hasCompletedRecentTargetedLane({
  routeCache,
  attemptedCommands,
  command,
  maxAgeMs,
} = {}) {
  const normalizedCommand = normalizeCommand(command);
  // Classify the raw text (newlines separate commands); compare the normalized form below.
  if (!isBroadTestCommand(String(command || ''))) {
    return false;
  }

  return collectRecentRouteSummaries(routeCache, maxAgeMs).some((summary) => {
    const mode = summary?.policyMode;
    if (mode !== 'auto-run-targeted' && mode !== 'auto-run-targeted-then-fallback') {
      return false;
    }

    const recentPrimary = unique((summary?.primaryCommands ?? []).map(normalizeCommand));
    if (recentPrimary.length === 0 || !recentPrimary.every((item) => attemptedCommands.has(item))) {
      return false;
    }

    const recentFallbacks = unique((summary?.fallbackCommands ?? []).map(normalizeCommand));
    const recentPreferred = unique((summary?.preferredOrder ?? []).map(normalizeCommand));
    return recentFallbacks.includes(normalizedCommand)
      || recentPreferred.includes(normalizedCommand)
      || recentPrimary.includes(normalizedCommand);
  });
}

let lockModulePromise = null;
function loadLockModule(runtimeDir) {
  if (!lockModulePromise) {
    lockModulePromise = (async () => {
      const modulePath = runtimeDir ? path.join(runtimeDir, 'async-lock.mjs') : '';
      if (!modulePath) return null;
      try {
        await fs.access(modulePath);
        return await import(pathToFileURL(modulePath).href);
      } catch {
        return null;
      }
    })();
  }
  return lockModulePromise;
}

// Advisory only: a verification-order recommendation never refuses (exit-2 gates live elsewhere).
function advise(message) {
  return `${message.replace(/^BLOCKED:/, 'ADVISORY:')}\n`;
}

export async function evaluateVerificationGuard({ payload, projectRoot, runtimeDir = '', deadlineMs } = {}) {
  const HOOK_DEADLINE_MS = Number.isFinite(deadlineMs) && deadlineMs > 0 ? deadlineMs : 3000;
  const LOCK_STARTED_AT = Date.now();
  payload = payload && typeof payload === 'object' ? payload : {};
  projectRoot = projectRoot || process.cwd();
  try {
  const rawCommand = String(payload?.tool_input?.command || payload?.command || '');
  // Classify on the raw text: normalizing first turns `cd app\nyarn test` into one `cd` part.
  const command = normalizeCommand(rawCommand);
  if (!command) {
    return '';
  }
  
  const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  const progressPath = path.join(projectRoot, '.claude', 'ukit', 'verification-progress.json');
  let state = await readJson(statePath, null);
  // Advisory reader: a pending or unconfirmed route publication is an interrupted write, not a route.
  if (state && state.sessionId) {
    const owner = String(state.sessionId).trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
    const committed = await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${owner}.json`), {});
    if (state.routePublicationIncomplete || committed.routePublicationIncomplete
      || (state.routePersistenceRevision && committed.routePersistenceRevision !== state.routePersistenceRevision)) state = null;
  }
  const routeCache = await readJson(path.join(projectRoot, '.claude', 'ukit', 'route-cache.json'), null);
  const recommendation = state?.verificationRecommendation ?? null;
  const routeSummary = state?.routeSummary ?? null;
  const helpers = state?.helpers ?? null;
  const policy = recommendation?.executionPolicy ?? null;
  const policyMode = routeSummary?.policyMode ?? policy?.policyMode ?? null;
  const stateAgeMs = typeof state?.ts === 'number' ? Date.now() - state.ts : Infinity;
  
  if (!recommendation && !routeSummary) {
    return '';
  }
  
  // Stale state — do not enforce policy from old route context
  // Only apply when ts is explicitly present (current state format)
  if (typeof state?.ts === 'number' && stateAgeMs > STATE_FRESH_MS) {
    return '';
  }
  
  // --- BL-010 (TASK-008): small-feature done-criteria receipt classes ------------
  // On a `fastPathKind: small-feature` route the guard observes the two
  // done-criteria receipt classes (wired-into-usage, surface-check) and records
  // the latest status as an advisory `playbook-finding` receipt in the
  // exec-ledger. Findings never block (P2 GO gate `false-block = 0`) — docs-only
  // or non-feature routes skip the whole block.
  let ledgerModulePromise = null;
  function loadLedgerModule() {
    if (!ledgerModulePromise) {
      ledgerModulePromise = (async () => {
        const modulePath = runtimeDir ? path.join(runtimeDir, 'execution-ledger.mjs') : '';
        if (!modulePath) return null;
        try {
          await fs.access(modulePath);
          return await import(pathToFileURL(modulePath).href);
        } catch {
          return null;
        }
      })();
    }
    return ledgerModulePromise;
  }
  
  const NEW_SOURCE_FILE_RE = /\.(jsx?|tsx?|mjs|cjs|vue|svelte|css|scss|sass|less|html)$/i;
  
  // Git puts a name with a space or a non-English letter in quotes, bytes as octal: `?? "src/m\303\240u.vue"`.
  const plainPaths = (line) => line.replace(/"((?:\\.|[^"\\])*)"/g, (_, name) => name.replace(
    /((?:\\[0-7]{3})+)|\\(.)/g,
    (__, bytes, char) => (bytes
      ? Buffer.from(bytes.slice(1).split('\\').map((code) => Number.parseInt(code, 8))).toString('utf8')
      : { n: '\n', t: '\t' }[char] ?? char),
  ));

  // Lines are trimmed, so ` M path` arrives as `M path`: the status prefix is one or two characters.
  // `git status --porcelain` positions: untracked entries start '??', index-staged
  // adds start 'A'. Both are "component-create" candidates for the wiring check.
  // W2-D06: async execFile — a wedged git (slow index lock, network fs) must not
  // park the event loop inside the armed deadline block the way a synchronous exec did.
  // SIGKILL keeps the child bound hard even for a TERM-ignoring process.
  async function readGitChangedPaths(projectRoot) {
    return new Promise((resolve) => {
      try {
        execFile('git', ['status', '--porcelain', '--untracked-files=all'], {
          cwd: projectRoot,
          encoding: 'utf8',
          timeout: 1500,
          killSignal: 'SIGKILL',
          stdio: ['ignore', 'pipe', 'ignore'],
        }, (error, stdout) => {
          if (error) {
            resolve(null);
            return;
          }
          resolve(String(stdout).split('\n').map((line) => plainPaths(line.trim())).filter(Boolean));
        });
      } catch {
        resolve(null);
      }
    });
  }
  
  // Both observers below want the same answer: ask git once per call.
  let changedPaths = null;
  const changedPathsOnce = (projectRoot) => (changedPaths ??= readGitChangedPaths(projectRoot));

  async function readSessionLedger(projectRoot, payload, ledgerModule) {
    try {
      if (ledgerModule && typeof ledgerModule.readExecutionLedger === 'function') {
        return await ledgerModule.readExecutionLedger(projectRoot, payload);
      }
    } catch {}
    try {
      const sessionId = String(payload?.session_id || payload?.sessionId || 'default')
        .trim().replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
      return await readJson(path.join(
        projectRoot, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`,
      ), null);
    } catch {
      return null;
    }
  }
  
  async function observeSmallFeatureDoneCriteria({ projectRoot, payload, state }) {
    const route = state?.routeSummary;
    if (!route || (route.fastPathKind !== 'small-feature' && route.playbookId !== 'small-feature')) {
      return;
    }
    const ledgerModule = await loadLedgerModule();
    const ledger = await readSessionLedger(projectRoot, payload, ledgerModule);
    const gitLines = await changedPathsOnce(projectRoot);
    const newSourceFiles = gitLines === null ? [] : gitLines
      .filter((line) => (line.startsWith('??') || line.startsWith('A')) && NEW_SOURCE_FILE_RE.test(line))
      .map((line) => line.replace(/^\S{1,2}\s+/, ''))
      // Rename lines carry "old -> new"; keep the destination only.
      .map((entry) => entry.split(' -> ').pop());
    const existingFileChanges = gitLines === null ? [] : gitLines
      .filter((line) => !line.startsWith('??') && /^[MDRCTU]/.test(line));
    const hasBuildEvidence = ledger?.writeAttempted === true || newSourceFiles.length > 0;
    if (!hasBuildEvidence) return;
  
    const observations = [];
    // wired-into-usage: a created component with no change to any tracked file is
    // the named cheat — nothing reaches it. Only observed when git answers; an
    // absent repo yields no finding rather than a fabricated one.
    if (gitLines !== null) {
      if (newSourceFiles.length > 0 && existingFileChanges.length === 0) {
        observations.push({
          class: 'wired-into-usage',
          status: 'missing',
          detail: `new source file ${newSourceFiles[0]} with no tracked-file wiring edit`,
          file: newSourceFiles[0],
        });
      } else if (newSourceFiles.length > 0) {
        observations.push({
          class: 'wired-into-usage',
          status: 'satisfied',
          detail: `new source file ${newSourceFiles[0]} plus ${existingFileChanges.length} tracked change(s)`,
          file: newSourceFiles[0],
        });
      }
    }
    // surface-check: build-pass proves nothing — a verification receipt must land.
    observations.push({
      class: 'surface-check',
      status: ledger?.verificationAttempted === true ? 'satisfied' : 'missing',
      detail: ledger?.verificationAttempted === true
        ? 'verification attempted on this ledger'
        : 'no verification receipt recorded yet',
    });
  
    if (!ledgerModule || typeof ledgerModule.recordLedgerEvent !== 'function') return;
    for (const observation of observations) {
      try {
        await ledgerModule.recordLedgerEvent(
          {
            type: 'receipt',
            receipt: {
              ts: Date.now(),
              kind: 'playbook-finding',
              success: true,
              class: observation.class,
              status: observation.status,
              detail: observation.detail,
              file: observation.file || null,
            },
          },
          {
            projectRoot,
            payload,
            harness: process.env.UKIT_HARNESS || 'claude',
            routeState: state,
            deadlineMs: Math.min(800, Math.max(200, HOOK_DEADLINE_MS - 400)),
          },
        );
      } catch {
        // Advisory finding — a failed write must never affect the command path.
      }
    }
  }
  
  await observeSmallFeatureDoneCriteria({
    projectRoot: projectRoot,
    payload,
    state,
  });
  
  // --- BL-014 (TASK-C85-014): verification-map recipe findings ---------------
  // The guard consults the same verification-map the stop gate consumes: the
  // artifact class of the current change resolves a recipe whose
  // evidenceRequired[] classes become `recipe-evidence` playbook-finding
  // receipts (latest status banked per class). Unclassifiable diffs and
  // missing/malformed maps yield NO recipe → existing behavior unchanged.
  // Findings stay advisory — the guard never hard-blocks.
  const UKIT_INDEX_DIR = path.join(runtimeDir || '.', '..', 'index');
  let verificationMapModulePromise = null;
  function loadVerificationMapModule() {
    if (!verificationMapModulePromise) {
      verificationMapModulePromise = (async () => {
        const modulePath = path.join(UKIT_INDEX_DIR, 'verification-map.mjs');
        try {
          await fs.access(modulePath);
          return await import(pathToFileURL(modulePath).href);
        } catch {
          return null;
        }
      })();
    }
    return verificationMapModulePromise;
  }
  
  async function observeVerificationRecipe({ projectRoot, payload, state }) {
    const route = state?.routeSummary;
    const playbookId = route?.playbookId || null;
    if (!playbookId) return; // no playbook route → no recipe consult at all
    const mapModule = await loadVerificationMapModule();
    if (!mapModule) return;
  
    const gitLines = await changedPathsOnce(projectRoot);
    if (gitLines === null) return; // no git answer → no classification, no recipe
    const changedPaths = gitLines.map((line) => line.replace(/^\S{1,2}\s+/, ''));
    const artifactClass = mapModule.classifyArtifactClass(changedPaths);
    if (!artifactClass) return; // unknown class → pre-map behavior (case 5)
  
    const map = await mapModule.loadVerificationMap({ projectRoot });
    if (!map) return; // absent/malformed map → fail closed, no recipe
    const recipe = await mapModule.recipeForArtifact({ playbookId, artifactClass, map });
    if (!recipe || !Array.isArray(recipe.evidenceRequired) || recipe.evidenceRequired.length === 0) {
      return; // recipe resolved but demands nothing (e.g. docs)
    }
  
    const ledgerModule = await loadLedgerModule();
    const ledger = await readSessionLedger(projectRoot, payload, ledgerModule);
    if (!ledgerModule || typeof ledgerModule.recordLedgerEvent !== 'function') return;
  
    for (const requiredClass of recipe.evidenceRequired) {
      const satisfied = mapModule.receiptEvidenceSatisfied(requiredClass, ledger || {});
      try {
        await ledgerModule.recordLedgerEvent(
          {
            type: 'receipt',
            receipt: {
              ts: Date.now(),
              kind: 'playbook-finding',
              success: true,
              class: requiredClass,
              status: satisfied ? 'satisfied' : 'missing',
              detail: satisfied
                ? `recipe ${artifactClass}: receipt class ${requiredClass} satisfied`
                : `recipe ${artifactClass}: receipt class ${requiredClass} not yet evidenced — check: ${recipe.check || 'run the recipe check'}${recipe.fallback ? `; fallback: ${recipe.fallback}` : ''}`,
            },
          },
          {
            projectRoot,
            payload,
            harness: process.env.UKIT_HARNESS || 'claude',
            routeState: state,
            deadlineMs: Math.min(800, Math.max(200, HOOK_DEADLINE_MS - 400)),
          },
        );
      } catch {
        // Advisory finding — a failed write must never affect the command path.
      }
    }
  }
  
  await observeVerificationRecipe({
    projectRoot: projectRoot,
    payload,
    state,
  });
  
  const primaryCommands = unique((
    routeSummary?.primaryCommands?.length
      ? routeSummary.primaryCommands
      : recommendation?.commands ?? (
        routeSummary?.nextActionType === 'run-primary-verification'
          ? [routeSummary.nextActionCommand]
          : []
      )
  ).map(normalizeCommand));
  const fallbackCommands = unique((
    routeSummary?.fallbackCommands?.length
      ? routeSummary.fallbackCommands
      : recommendation?.fallbackCommands ?? (
        routeSummary?.nextActionType === 'run-fallback-verification'
          ? [routeSummary.nextActionCommand]
          : []
      )
  ).map(normalizeCommand));
  const preferredOrder = unique((
    routeSummary?.preferredOrder?.length
      ? routeSummary.preferredOrder
      : policy?.preferredOrder ?? [...primaryCommands, ...fallbackCommands]
  ).map(normalizeCommand));
  
  if (!policyMode && primaryCommands.length === 0 && fallbackCommands.length === 0) {
    return '';
  }
  
  const progress = await readJson(progressPath, {});
  const attemptedCommands = collectAttemptedCommands(progress, {
    currentFingerprint: state?.fingerprint || null,
    maxAgeMs: STATE_FRESH_MS,
  });
  
  async function persistAttempt(commandText) {
    const normalizedCommandText = normalizeCommand(commandText);
    attemptedCommands.add(normalizedCommandText);
    const now = Date.now();
    // Locked re-read + merge: parallel subagents record attempts concurrently, and a
    // stale-snapshot rewrite would silently drop their entries — the guard would then keep
    // advising instead of allowing, re-litigating verification order forever.
    const mutation = async () => {
      const current = await readJson(progressPath, {});
      const mergedAttempts = new Set(collectAttemptedCommands(current, {
        currentFingerprint: state?.fingerprint || null,
        maxAgeMs: STATE_FRESH_MS,
      }));
      for (const command of attemptedCommands) {
        mergedAttempts.add(command);
      }
      const recentAttempts = [
        ...(current?.recentAttempts ?? []),
        { command: normalizedCommandText, ts: now },
      ]
        .map((entry) => ({
          command: normalizeCommand(entry?.command),
          ts: Number(entry?.ts ?? now),
        }))
        .filter((entry) => entry.command && Number.isFinite(entry.ts) && now - entry.ts <= STATE_FRESH_MS)
        .filter((entry, index, list) => (
          list.findLastIndex((candidate) => candidate.command === entry.command) === index
        ));
      await writeJsonAtomic(progressPath, {
        fingerprint: state?.fingerprint || null,
        updatedAt: now,
        attemptedCommands: [...mergedAttempts],
        recentAttempts,
      });
    };
    const lockModule = await loadLockModule(runtimeDir);
    if (lockModule && typeof lockModule.withAsyncLock === 'function') {
      // TASK-028: the acquisition budget derives from the remaining hook deadline minus
      // a cleanup reserve, capped at a short slice — a contended lock can never hold
      // this hook near its own 3s deadline. On busy/abort the persist is SKIPPED, not
      // written unlocked: the progress file is advisory and the next uncontended run
      // re-records the attempt.
      const deadlineMs = lockModule.lockBudgetMs({
        hookDeadlineMs: HOOK_DEADLINE_MS,
        startedAt: LOCK_STARTED_AT,
      });
      const outcome = await lockModule.withAsyncLock(progressPath, { deadlineMs }, mutation);
      if (!outcome.ok) return;
      return;
    }
    // Degraded install (runtime module missing): advisory progress file — keep the
    // pre-utility unlocked persist so the advisory lane stays lively.
    await mutation();
  }
  
  const isPrimaryCommand = primaryCommands.includes(command);
  const explicitBroadRequested = hasRecentExplicitBroadVerificationRequest(state, routeCache, STATE_FRESH_MS);
  const isFallbackCommand = fallbackCommands.includes(command);
  const isTargetedVerification = looksTargetedTestCommand(rawCommand);
  if (!isPrimaryCommand && !isFallbackCommand && !isVerificationCommand(rawCommand)) {
    return '';
  }
  
  const helperSource = routeSummary?.helperHint
    || helpers?.verificationHelperHint
    || compactHelperHint(recommendation?.helperCommand || '')
    || '';
  const helperCommand = helperSource ? ` Helper: ${helperSource}` : '';
  const missingPrimary = primaryCommands.filter((item) => !attemptedCommands.has(item));
  const recentTargetedLaneCompleted = hasCompletedRecentTargetedLane({
    routeCache,
    attemptedCommands,
    command: rawCommand,
    maxAgeMs: STATE_FRESH_MS,
  });
  const preferredText = formatCompactCommandList(preferredOrder, { separator: ' -> ' });
  const missingPrimaryText = formatCompactCommandList(missingPrimary);
  
  if (isTargetedVerification && !isBroadTestCommand(rawCommand)) {
    await persistAttempt(command);
    return '';
  }
  
  if (policyMode === 'confirm-then-broad' && isBroadTestCommand(rawCommand) && !explicitBroadRequested && !recentTargetedLaneCompleted) {
    return advise(
      `BLOCKED: Ask the user before broad verification. Routed policy is confirm-then-broad because the index could not localize related tests confidently.${helperCommand}`,
    );
  }
  
  if ((policyMode === 'auto-run-targeted' || policyMode === 'auto-run-targeted-then-fallback') && !isPrimaryCommand && missingPrimary.length > 0) {
    return advise(
      `BLOCKED: Run targeted verification first. Routed policy is ${policyMode} and the preferred first command(s) are: ${missingPrimaryText}.${helperCommand}`,
    );
  }
  
  if (policyMode === 'auto-run-targeted' && !explicitBroadRequested && !isPrimaryCommand) {
    return advise(
      `BLOCKED: Broader verification is not the default for this routed context. Stay with targeted verification unless the user explicitly requests a full suite. Preferred order: ${preferredText}.${helperCommand}`,
    );
  }
  
  if (policyMode === 'auto-run-targeted-then-fallback' && !explicitBroadRequested && isVerificationCommand(rawCommand) && !isPrimaryCommand && !isFallbackCommand) {
    return advise(
      `BLOCKED: Follow the routed verification order. This command is outside the recommended fallback lane. Preferred order: ${preferredText}.${helperCommand}`,
    );
  }
  
  if (policyMode === 'docs-light' && !explicitBroadRequested && isBroadTestCommand(rawCommand)) {
    return advise(
      `BLOCKED: Docs-focused change detected. Broad test runs are not the default for docs-light verification. Ask first if a full suite is still required.${helperCommand}`,
    );
  }
  
  if (isPrimaryCommand) {
    await persistAttempt(command);
    return '';
  }
  
  if (isFallbackCommand || isVerificationCommand(rawCommand)) {
    await persistAttempt(command);
  }
  
  return '';
  } catch (err) {
    return JSON.stringify({
      systemMessage: `UKit verification-guard: unexpected error (${err?.message ?? err}); command allowed without verification tracking.`,
    }) + '\n';
  }
}

export const lateMessage = (ms) => JSON.stringify({
  systemMessage: `UKit verification-guard: evaluation exceeded its ${ms}ms deadline; this command was allowed without verification tracking.`,
}) + '\n';

// CLI (verification-guard.sh): INPUT_FILE staged payload, PROJECT_ROOT; deadline = SIGKILL after the announce flushes.
const isCli = (() => { try { return !!process.argv[1] && fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isCli) {
  const deadlineMs = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  setTimeout(() => {
    const kill = () => { try { process.kill(process.pid, 'SIGKILL'); } catch {} };
    try { process.stdout.write(lateMessage(deadlineMs), kill); } catch { kill(); }
  }, deadlineMs).unref();
  let payload = {};
  try { payload = JSON.parse(await readTextSafe(process.env.INPUT_FILE || '') || '{}'); } catch {}
  const out = await evaluateVerificationGuard({
    payload,
    projectRoot: process.env.PROJECT_ROOT || process.cwd(),
    runtimeDir: path.dirname(fileURLToPath(import.meta.url)),
    deadlineMs,
  });
  if (out) process.stdout.write(out);
  process.exit(0);
}
