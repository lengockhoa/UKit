// codeProposals.js — self-improve code lane (SELF_IMPROVE_CODE_LANE plan).
//
// Turns mined, recurring failure patterns into HANDOFF TASK FILES
// (`docs/AI_HANDOFF/tasks/AUTO-<seq>.md`) — proposals for the normal
// executor + reviewer + tests chain, never code writes or commits from
// self-improve itself. Whitelist-only fix classes; anything outside the
// deterministic mapping is `skipped`.
//
// Contracts:
//   * NEVER THROWS — missing dirs, unreadable files, write failures →
//     partial result, no exception escapes.
//   * Eligible: count >= minCount (default 3) AND sessions >= 2.
//   * Whitelist fix classes only (timeout/hang, missing-fallback,
//     empty-output, stale-doc); unknown shapes → status 'skipped'.
//   * Denylist: targets under src/decision/, src/core/agentRuntime/,
//     runtimeConfig, auth/security/secret/credential/token code are never
//     proposed.
//   * Dedupe: a signature already carried by any `.md` in
//     docs/AI_HANDOFF/tasks/ or docs/AI_HANDOFF/archive/ → 'duplicate'.
//   * Cap: at most maxTasks (default 3) AUTO files per pass.
//   * Writes are confined to docs/AI_HANDOFF/tasks/AUTO-<seq>.md via
//     exclusive-create (`wx`); `dryRun` writes nothing.

import fs from 'node:fs/promises';
import path from 'node:path';
import { activeFreeze } from '../../scripts/release/freeze.mjs';

const TASKS_DIR_REL = path.join('docs', 'AI_HANDOFF', 'tasks');
const ARCHIVE_DIR_REL = path.join('docs', 'AI_HANDOFF', 'archive');
const ARTIFACT_REL = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');
const DEFERRED_REL = path.join('.ukit', 'storage', 'cache', 'deferred-auto-tasks.json');
const PLAN_REL = 'docs/plans/SELF_IMPROVE_CODE_LANE.md';
const SIGNATURE_FIELD_RE = /signature["']?\s*:\s*(?:`([^`\n]*)`|"((?:[^"\\\n]|\\.)*)"|'([^'\n]*)')/gi;
const MIN_SESSIONS = 2;
const AUTO_NAME_RE = /^AUTO-(\d+)\.md$/;

// Protected lanes — the same areas keepMainModelFor guards. A mined pattern
// pointing here is skipped, never proposed.
const DENIED_TARGET_RES = [
  /^src\/decision\//,
  /^src\/core\/agentRuntime\//,
  /^src\/core\/runtimeConfig\.js$/,
  /^src\/security\//,
  /(^|\/)auth/i,
  /secret|credential|token/i,
];

// Whitelist fix classes — bounded deterministic mapping only.
const FIX_CLASSES = [
  {
    id: 'timeout-hang',
    matches: (hay) => /timeout|timed?\s*out|hang|hung/.test(hay),
    change: 'Increase the timeout, add an explicit deadline, and retry once before giving up.',
  },
  {
    id: 'missing-fallback',
    matches: (hay) => /missing-fallback/.test(hay)
      || (/fallback/.test(hay) && /decision|decisionruntime/.test(hay)),
    change: 'Add a `fallbackCode` path plus a deterministic default so the caller never blocks on the decision call.',
  },
  {
    id: 'empty-output',
    matches: (hay) => /empty[-_ ]?output|no output|empty stdout/.test(hay),
    change: 'Keep the chain alive on empty output (`|| true` or equivalent) and log stderr for diagnosis.',
  },
  {
    id: 'stale-doc',
    matches: (hay) => /stale[-_ ]?doc|doc drift|docs?\s+drift|out[- ]?of[- ]?date\s+doc/.test(hay),
    change: 'Re-render or refresh the flagged documentation file to match current source.',
  },
];

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Evidence haystack: signature + example commands + files, lowercased.
function haystack(pattern) {
  return [
    pattern.signature,
    ...(Array.isArray(pattern.commands) ? pattern.commands : []),
    ...(Array.isArray(pattern.files) ? pattern.files : []),
  ].join(' ').toLowerCase();
}

/**
 * Map a mined pattern to a whitelisted fix class.
 * @returns {{id: string, change: string}|null}
 */
export function mapPatternToFixTarget(pattern) {
  if (!isObject(pattern)) return null;
  const hay = haystack(pattern);
  for (const fixClass of FIX_CLASSES) {
    if (fixClass.matches(hay)) return { id: fixClass.id, change: fixClass.change };
  }
  return null;
}

// W3-F4: strip ./ and resolve ../ so syntactic variants can't slip past the
// denylist. On case-insensitive filesystems (win32/darwin) a case variant
// names the same denied file, so the patterns are folded there — Linux keeps
// case-sensitive matching (denylist semantics unchanged, planner note).
const DENY_TARGET_RES = (process.platform === 'win32' || process.platform === 'darwin')
  ? DENIED_TARGET_RES.map((re) => (re.ignoreCase ? re : new RegExp(re.source, `${re.flags}i`)))
  : DENIED_TARGET_RES;

function normalizeTargets(pattern) {
  const files = Array.isArray(pattern?.files)
    ? pattern.files.filter((f) => typeof f === 'string' && f.trim())
    : [];
  return files.map((f) => path.posix.normalize(f.replace(/\\/g, '/')));
}

async function loadPatterns(projectRoot) {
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
    const mined = await mod.mineFailurePatterns(projectRoot, { minCount: 1 });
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

// Signatures already claimed by a task/archived file + highest AUTO seq.
async function scanHandoffDirs(projectRoot) {
  const signatures = new Set();
  let maxSeq = 0;
  for (const rel of [TASKS_DIR_REL, ARCHIVE_DIR_REL]) {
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
        // JSON "…" captures may carry escapes; decode so the scanned signature
        // equals the raw pattern.signature stored in the evidence block.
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
 *
 * @param {string} projectRoot
 * @param {{ minCount?: number, maxTasks?: number, dryRun?: boolean,
 *   now?: number }} [options]
 * @returns {Promise<{generatedAt: string, dryRun: boolean,
 *   patternsScanned: number, eligible: number, created: number,
 *   results: Array<{signature: string, fixClass: string|null,
 *     status: 'proposed'|'duplicate'|'skipped', reason?: string,
 *     taskFile: string|null, written: boolean}>, error?: string}>}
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

  try {
    const patterns = await loadPatterns(projectRoot);
    result.patternsScanned = patterns.length;
    const known = await scanHandoffDirs(projectRoot);
    let seq = known.maxSeq;
    let emitted = 0;
    const frozen = dryRun ? null : activeFreeze(projectRoot);
    const deferred = [];

    for (const pattern of patterns) {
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

      // A release verifier owns the candidate bytes: writing a task now would invalidate its fingerprint.
      // Record the proposal (never drop it); the next pass after thaw regenerates it from the same pattern.
      if (frozen) {
        entry.status = 'skipped';
        entry.reason = 'release-frozen';
        entry.taskFile = null;
        result.created -= 1;
        emitted -= 1;
        seq -= 1;
        known.signatures.delete(signature);
        deferred.push({ signature, fixClass: fixClass.id, targets, deferredAt: result.generatedAt, frozenBy: frozen.pid });
        continue;
      }

      try {
        await fs.mkdir(path.join(projectRoot, TASKS_DIR_REL), { recursive: true });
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
      }
    }
    if (deferred.length) {
      result.deferred = deferred.length;
      try {
        const file = path.join(projectRoot, DEFERRED_REL);
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, `${JSON.stringify({ deferred }, null, 2)}\n`);
      } catch { /* result.deferred still reports them */ }
    }
  } catch (err) {
    result.error = err?.message ?? String(err);
  }

  return result;
}
