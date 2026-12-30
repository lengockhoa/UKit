// codeProposals.js — self-improve code lane (SELF_IMPROVE_CODE_LANE plan):
// mined recurring failure patterns → docs/AI_HANDOFF/tasks/AUTO-<seq>.md
// proposals for the normal executor+reviewer+tests chain (never direct code
// writes/commits). Contracts: never throws (failures → partial result);
// eligible = count >= minCount(3) AND sessions >= 2; whitelist fix classes
// (timeout/hang, missing-fallback, empty-output, stale-doc) else 'skipped';
// denylist src/decision/, src/core/agentRuntime/, runtimeConfig,
// auth/security/secret/credential/token targets; signature already in any
// tasks//archive/ .md → 'duplicate'; cap maxTasks(3)/pass; writes confined to
// AUTO-<seq>.md via `wx`; dryRun writes nothing.

import fs from 'node:fs/promises';
import path from 'node:path';
import { withFileLock, writeFileAtomic } from '../core/fileOps.js';
import { activeFreeze } from '../../scripts/release/freeze.mjs';

const TASKS_DIR_REL = path.join('docs', 'AI_HANDOFF', 'tasks');
// `ARCHIVE/` is the canonical handoff root, `archive/` the older spelling; both exist in projects,
// and only a case-insensitive filesystem treats them as one directory.
const ARCHIVE_DIR_RELS = ['ARCHIVE', 'archive'].map((name) => path.join('docs', 'AI_HANDOFF', name));
const ARTIFACT_REL = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');
const DEFERRED_REL = path.join('.ukit', 'storage', 'cache', 'deferred-auto-tasks.json');
const PLAN_REL = 'docs/plans/SELF_IMPROVE_CODE_LANE.md';
const SIGNATURE_FIELD_RE = /signature["']?\s*:\s*(?:`([^`\n]*)`|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)')/gi;
const MIN_SESSIONS = 2;
const AUTO_NAME_RE = /^AUTO-(\d+)\.md$/;

// Protected lanes (same areas keepMainModelFor guards) — never proposed.
const DENIED_TARGET_RES = [
  /^src\/decision\//,
  /^src\/core\/agentRuntime\//,
  /^src\/core\/runtimeConfig\.js$/,
  /^src\/security\//,
  /(^|\/)auth/i,
  /secret|credential|token/i,
];

// Whitelist — bounded deterministic mapping only. Classification needs evidence,
// not a word that happens to occur in a command's text: the ledger records no
// timed-out/killed/signal marker, only `exitCode` (mined onto pattern.exitCodes),
// so timeout-hang keys on a host timed-out marker (`pattern.timedOut`, from the receipt's `timedOut`) or exit 124 (GNU timeout(1)); 137/143 alone are not evidence (137 is also OOM-kill). Text markers are a fallback:
// whole words only, matched against the command's invocation lines — never
// heredoc bodies, comments, env-var names or file names.
const TIMEOUT_EXIT_CODES = new Set([124]);

const FIX_CLASSES = [
  {
    id: 'timeout-hang',
    matches: (text, pattern) => pattern.timedOut === true || (Array.isArray(pattern.exitCodes)
      && pattern.exitCodes.some((code) => TIMEOUT_EXIT_CODES.has(code)))
      || /\b(?:timed out|timeout (?:exceeded|expired)|hangs|hanging|hung)\b/.test(text.commands),
    change: 'Increase the timeout, add an explicit deadline, and retry once before giving up.',
  },
  {
    id: 'missing-fallback',
    matches: (text) => /\bmissing-fallback\b/.test(text.all)
      || (/\bfallback\b/.test(text.all) && /\b(?:decision|decisionruntime)\b/.test(text.all)),
    change: 'Add a `fallbackCode` path plus a deterministic default so the caller never blocks on the decision call.',
  },
  {
    id: 'empty-output',
    matches: (text) => /\bempty[-_ ]?output\b|\bno output\b|\bempty stdout\b/.test(text.all),
    change: 'Keep the chain alive on empty output (`|| true` or equivalent) and log stderr for diagnosis.',
  },
  {
    id: 'stale-doc',
    matches: (text) => /\bstale[-_ ]?doc\b|\bdoc drift\b|\bdocs?\s+drift\b|\bout[- ]?of[- ]?date\s+doc\b/.test(text.all),
    change: 'Re-render or refresh the flagged documentation file to match current source.',
  },
];

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Invocation text of a shell command: drop comment lines and everything from the
// line that opens a heredoc (body = prose/data, not the command).
function invocationText(command) {
  const kept = [];
  for (const line of String(command).split('\n')) {
    if (/^\s*#/.test(line)) continue;
    kept.push(line);
    if (/<<-?\s*['"]?\w+/.test(line)) break;
  }
  return kept.join(' ');
}

// Evidence text, lowercased: `commands` = invocation text only; `all` adds signature + files.
function evidenceText(pattern) {
  const commands = (Array.isArray(pattern.commands) ? pattern.commands : [])
    .filter((c) => typeof c === 'string').map(invocationText).join(' ').toLowerCase();
  const all = [pattern.signature, commands, ...(Array.isArray(pattern.files) ? pattern.files : [])]
    .join(' ').toLowerCase();
  return { commands, all };
}

/** Map a mined pattern to a whitelisted fix class; null = none. */
export function mapPatternToFixTarget(pattern) {
  if (!isObject(pattern)) return null;
  const text = evidenceText(pattern);
  for (const fixClass of FIX_CLASSES) {
    if (fixClass.matches(text, pattern)) return { id: fixClass.id, change: fixClass.change };
  }
  return null;
}

// W3-F4: resolve ./ and ../ so variants can't slip past the denylist; on
// case-insensitive filesystems (win32/darwin) case-fold the patterns (a case
// variant names the same denied file); Linux stays case-sensitive.
const DENY_TARGET_RES = (process.platform === 'win32' || process.platform === 'darwin')
  ? DENIED_TARGET_RES.map((re) => (re.ignoreCase ? re : new RegExp(re.source, `${re.flags}i`)))
  : DENIED_TARGET_RES;

function normalizeTargets(pattern) {
  const files = Array.isArray(pattern?.files)
    ? pattern.files.filter((f) => typeof f === 'string' && f.trim()).map((f) => f.trim())
    : [];
  return files.map((f) => path.posix.normalize(f.replace(/\\/g, '/')));
}

async function loadPatterns(projectRoot, { write = true } = {}) {
  try {
    const raw = await fs.readFile(path.join(projectRoot, ARTIFACT_REL), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.patterns)) return parsed.patterns;
  } catch {
    // Artifact absent/corrupt → lazy re-mine below.
  }
  try {
    const mod = await import('../diagnostics/failurePatterns.js');
    if (typeof mod?.mineFailurePatterns !== 'function') return [];
    const mined = await mod.mineFailurePatterns(projectRoot, { minCount: 1, write });
    return Array.isArray(mined?.patterns) ? mined.patterns : [];
  } catch {
    return [];
  }
}

// Bounded recursive .md listing; missing dirs → [].
async function listMarkdownFiles(dir, depth = 0) {
  if (depth > 4) return [];
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await listMarkdownFiles(full, depth + 1));
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      files.push(full);
    }
  }
  return files;
}

// Claimed signatures (tasks+archive .md) + highest AUTO seq.
async function scanHandoffDirs(projectRoot) {
  const signatures = new Set();
  let maxSeq = 0;
  for (const rel of [TASKS_DIR_REL, ...ARCHIVE_DIR_RELS]) {
    const dir = path.join(projectRoot, rel);
    for (const file of await listMarkdownFiles(dir)) {
      const seqMatch = AUTO_NAME_RE.exec(path.basename(file));
      if (seqMatch) maxSeq = Math.max(maxSeq, Number(seqMatch[1]));
      let text;
      try {
        text = await fs.readFile(file, 'utf8');
      } catch {
        continue;
      }
      SIGNATURE_FIELD_RE.lastIndex = 0;
      for (const match of text.matchAll(SIGNATURE_FIELD_RE)) {
        const raw = (match[1] ?? match[2] ?? match[3] ?? '').trim();
        if (!raw) continue;
        // decode JSON escapes so scanned signature == evidence-block pattern.signature
        let sig = raw;
        if (match[2] !== undefined) {
          try {
            sig = JSON.parse(`"${match[2]}"`);
          } catch {
            // keep raw
          }
        }
        signatures.add(sig);
      }
    }
  }
  return { signatures, maxSeq };
}

// Deferred AUTO queue — freeze-pushed-back signatures, each with the full
// vetted pattern snapshot so a thaw replays the deferral even if the original
// pattern vanished. Merged, never overwritten: first provenance wins; entries
// whose task now exists drain (no duplicate AUTOs); corrupt file preserved
// untouched, surfaced via result.error.
function corruptQueueMessage(reason) {
  return `deferred queue corrupt; preserved without overwrite: ${DEFERRED_REL}${reason ? ` (${reason})` : ''}`;
}

// Returns the RAW array — consumers validate; malformed content survives intact.
async function loadDeferredQueue(projectRoot) {
  let raw;
  try {
    raw = await fs.readFile(path.join(projectRoot, DEFERRED_REL), 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return { queue: [] };
    // EACCES/EISDIR/...: corrupt, not empty.
    return { queue: [], corrupt: true, reason: err?.code ?? String(err) };
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && Array.isArray(parsed.deferred)) return { queue: parsed.deferred };
  } catch {
    // corrupt — reported, never rewritten.
  }
  return { queue: [], corrupt: true, reason: 'malformed content' };
}

async function saveDeferredQueue(projectRoot, queue) {
  const file = path.join(projectRoot, DEFERRED_REL);
  if (queue.length === 0) {
    await fs.rm(file, { force: true });
    return;
  }
  await writeFileAtomic(file, `${JSON.stringify({ deferred: queue }, null, 2)}\n`);
}

function renderTaskFile({ seq, pattern, fixClass, targets, now }) {
  const id = `AUTO-${String(seq).padStart(3, '0')}`;
  const signature = pattern.signature;
  const files = targets.length > 0 ? targets : ['(determine from evidence block)'];
  const evidence = JSON.stringify(pattern, null, 2);
  return `# ${id} — self-improve: ${fixClass.id} fix for "${signature}"

- Status: \`ready\`
- Size: \`S\`
- Owner: \`-\`
- Reviewer: \`-\`
- Parent plan: \`${PLAN_REL}\`
- Spec references: \`docs/AI_HANDOFF/SPEC.md\` §self-improve
- Supersedes: \`(none)\`
- Superseded by: \`(none)\`

## Goal

Recurring verification failure pattern \`"${signature}"\` — signature: \`${signature}\` —
seen ${pattern.count}× across ${pattern.sessions} sessions. Apply the whitelisted
**${fixClass.id}** fix: ${fixClass.change}

## Target Files

${files.map((f) => `- \`${f}\` — apply the ${fixClass.id} fix`).join('\n')}

## Evidence (frozen — do not re-derive)

\`\`\`json
${evidence}
\`\`\`

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | pattern signature "${signature}" repro | failing path exercised | fixture from Evidence block |
| 2 | regression | fix holds | GREEN after patch | same fixture |

## Test Files

- (executor picks the closest existing test file for the target)

## Verification Commands

\`\`\`bash
yarn test <targeted test file>
\`\`\`

## Acceptance Criteria

- [ ] Targeted test green (RED → GREEN evidence in Executor Report).
- [ ] No regression in the related suite.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: (none)
- Produces: (none)

---

## Discussion

### ${new Date(now).toISOString()} · planner · ukit self-improve
Auto-generated by \`ukit self-improve\` at ${new Date(now).toISOString()} from mined failure-patterns artifact.

<!-- auto-proposal: do-not-approve-without-human-review -->
`;
}

/**
 * Propose AUTO handoff task files from mined failure patterns.
 * @returns {Promise<{generatedAt: string, dryRun: boolean, patternsScanned:
 *   number, eligible: number, created: number, deferred?: number, error?: string,
 *   results: Array<{signature: string, fixClass: string|null, status: string,
 *   reason?: string, taskFile: string|null, written: boolean}>}>}
 */
export async function proposeCodeFixTasks(projectRoot, {
  minCount = 3,
  maxTasks = 3,
  dryRun = true,
  now = Date.now(),
} = {}) {
  const result = {
    generatedAt: new Date(now).toISOString(),
    dryRun,
    patternsScanned: 0,
    eligible: 0,
    created: 0,
    results: [],
  };

  // One serialized pass — read → scan → replay → task writes → queue merge —
  // under the shared token-owned file lock: independent processes can neither
  // lose queue entries nor double-create AUTO tasks. Fail-closed: expired
  // wait skips the whole pass (journaled by fileOps) and surfaces an error.
  const runPass = async () => {
    const live = await loadPatterns(projectRoot, { write: !dryRun });
    result.patternsScanned = live.length;
    const known = await scanHandoffDirs(projectRoot);
    const queueRead = await loadDeferredQueue(projectRoot);
    if (queueRead.corrupt) {
      result.error = corruptQueueMessage(queueRead.reason);
    }
    // Replay queued snapshots (original provenance) first, then unqueued live patterns.
    const candidates = [];
    if (!queueRead.corrupt) {
      for (const entry of queueRead.queue) {
        if (isObject(entry) && isObject(entry.pattern) && typeof entry.pattern.signature === 'string') {
          candidates.push({ pattern: entry.pattern, origin: entry });
        }
      }
    }
    const replaySignatures = new Set(candidates.map((candidate) => candidate.pattern.signature));
    for (const pattern of live) {
      const signature = typeof pattern?.signature === 'string' ? pattern.signature : null;
      if (!signature || replaySignatures.has(signature)) continue;
      candidates.push({ pattern, origin: null });
    }
    let seq = known.maxSeq;
    let emitted = 0;
    const deferred = [];

    for (const { pattern, origin } of candidates) {
      const signature = typeof pattern?.signature === 'string' ? pattern.signature : null;
      if (!signature) continue;
      const entry = {
        signature, fixClass: null, status: 'skipped', taskFile: null, written: false,
      };
      result.results.push(entry);

      const count = Number(pattern?.count) || 0;
      const sessions = Number(pattern?.sessions) || 0;
      if (count < minCount || sessions < MIN_SESSIONS) {
        entry.reason = 'ineligible';
        continue;
      }
      result.eligible += 1;

      const fixClass = mapPatternToFixTarget(pattern);
      if (!fixClass) {
        entry.reason = 'no-fix-class';
        continue;
      }
      entry.fixClass = fixClass.id;

      const targets = normalizeTargets(pattern);
      if (targets.some((f) => DENY_TARGET_RES.some((re) => re.test(f)))) {
        entry.reason = 'denied-target';
        continue;
      }

      if (known.signatures.has(signature)) {
        entry.status = 'duplicate';
        continue;
      }

      if (emitted >= maxTasks) {
        entry.reason = 'cap';
        continue;
      }

      seq += 1;
      const fileName = `AUTO-${String(seq).padStart(3, '0')}.md`;
      entry.taskFile = path.join(TASKS_DIR_REL, fileName);
      entry.status = 'proposed';
      emitted += 1;
      result.created += 1;
      known.signatures.add(signature);

      if (dryRun) continue;

      // A release verifier owns the candidate bytes — writing now would
      // invalidate its fingerprint. Record (never drop); regenerate after thaw.
      const recordDeferral = (frozenBy) => {
        entry.status = 'skipped';
        entry.reason = 'release-frozen';
        entry.taskFile = null;
        result.created -= 1;
        emitted -= 1;
        seq -= 1;
        known.signatures.delete(signature);
        // replayed entries are already queued — push/count only new deferrals.
        if (!origin) {
          deferred.push({
            signature,
            fixClass: fixClass.id,
            targets,
            pattern,
            deferredAt: origin?.deferredAt ?? result.generatedAt,
            frozenBy,
          });
        }
      };

      // A verifier may already be engaged — defer before touching the tree.
      const freezeBefore = activeFreeze(projectRoot);
      if (freezeBefore) {
        recordDeferral(origin?.frozenBy ?? freezeBefore.pid);
        continue;
      }

      try {
        await fs.mkdir(path.join(projectRoot, TASKS_DIR_REL), { recursive: true });
        // Recheck after the awaited mkdir — a verifier may engage mid-pass.
        const freezeNow = activeFreeze(projectRoot);
        if (freezeNow) {
          recordDeferral(origin?.frozenBy ?? freezeNow.pid);
          continue;
        }
        await fs.writeFile(
          path.join(projectRoot, TASKS_DIR_REL, fileName),
          renderTaskFile({ seq, pattern, fixClass, targets, now }),
          { flag: 'wx' },
        );
        entry.written = true;
      } catch (err) {
        entry.status = 'skipped';
        entry.reason = `write-failed: ${err?.message ?? String(err)}`;
        entry.written = false;
        result.created -= 1;
        emitted -= 1;
        // undo the propose-time claim: nothing landed, so the queued entry survives.
        known.signatures.delete(signature);
      }
    }
    if (!dryRun && !queueRead.corrupt) {
      // Merge, never overwrite: keep earlier deferrals (first provenance
      // wins), drain entries whose task exists, preserve malformed in place.
      try {
        const fresh = await loadDeferredQueue(projectRoot);
        if (fresh.corrupt) {
          result.error = corruptQueueMessage(fresh.reason);
        } else {
          const merged = new Map(); // first wins — earlier provenance is preserved
          for (const item of fresh.queue) {
            if (isObject(item) && typeof item.signature === 'string' && !merged.has(item.signature)) {
              merged.set(item.signature, item);
            }
          }
          for (const item of deferred) {
            if (!merged.has(item.signature)) merged.set(item.signature, item);
          }
          for (const signature of merged.keys()) {
            if (known.signatures.has(signature)) merged.delete(signature);
          }
          // Rebuild: merged versions (drained dropped, on-disk dups once),
          // malformed in place, then append deferrals not yet on disk.
          const out = [];
          const emittedSignatures = new Set();
          for (const item of fresh.queue) {
            if (isObject(item) && typeof item.signature === 'string') {
              if (emittedSignatures.has(item.signature)) continue;
              emittedSignatures.add(item.signature);
              const kept = merged.get(item.signature);
              if (kept) out.push(kept);
            } else {
              out.push(item);
            }
          }
          for (const [signature, item] of merged) {
            if (!emittedSignatures.has(signature)) out.push(item);
          }
          await saveDeferredQueue(projectRoot, out);
          if (deferred.length) result.deferred = deferred.length;
        }
      } catch (err) {
        result.error = `deferred queue save failed: ${err?.message ?? String(err)}`;
      }
    }
    return true; // sentinel: "ran" vs withFileLock skip-undefined
  };

  try {
    if (dryRun) {
      // dryRun writes nothing — read-only, no lock (acquiring it writes state).
      await runPass();
    } else {
      const ran = await withFileLock(path.join(projectRoot, DEFERRED_REL), runPass);
      if (!ran) result.error = `deferred-queue lock busy; pass skipped: ${DEFERRED_REL}`;
    }
  } catch (err) {
    result.error = err?.message ?? String(err);
  }

  return result;
}
