// UKIT_EPOLICY — pure compiler: orchestration.permissionMode +
// orchestration.allowUnsafeEval → deterministic per-host semantic policy for
// claude/omp/codex. No I/O: callers pass parsed surfaces (doctor reads files,
// tests pass fixtures). Consumed by doctor (FR-006) and the no-freeze matrix
// (FR-007) as the single semantic source of truth so host surfaces cannot
// drift. SPEC §5 FR-005 / §8 / §14.
import { VALID_PERMISSION_MODES } from './runtimeConfig.js';

export const PERMISSION_HOSTS = Object.freeze(['claude', 'omp', 'codex']);
export const PERMISSION_MODES = VALID_PERMISSION_MODES;

// Precedence — higher tier always wins over a lower one for the same entry.
export const PERMISSION_PRECEDENCE = Object.freeze([
  'hard-deny',        // catastrophic commands — deny regardless of any surface
  'protected-guard',  // hook-guarded files/tools — outranks host-deny
  'host-deny',        // surface deny rules (settings.json deny, bash.patterns deny)
  'explicit-allow',   // surface allow rules
  'mode-fallback',    // mode default action for unclassified entries
]);

// Canonical deny set — semantic ids + per-host surface strings. Templates,
// doctor, and the matrix all assert against this so surfaces cannot lose an
// entry without detection. `hardDeny: true` entries are catastrophic-class
// (root/home/parent recursive deletes, dd/mkfs/fork-bomb) and are denied in
// every mode on every host, even report-only codex.
export const CANONICAL_DENY = Object.freeze([
  { id: 'git-reset-hard', claude: 'Bash(git reset --hard:*)', omp: 'git reset --hard*', codex: 'git reset --hard' },
  { id: 'git-push-force', claude: 'Bash(git push --force:*)', omp: 'git push --force*', codex: 'git push --force' },
  { id: 'git-push-force-short', claude: 'Bash(git push -f:*)', omp: 'git push -f *', codex: 'git push -f' },
  { id: 'git-push-force-with-lease', claude: 'Bash(git push --force-with-lease:*)', omp: 'git push --force-with-lease*', codex: 'git push --force-with-lease' },
  { id: 'git-clean-fd', claude: 'Bash(git clean -fd:*)', omp: 'git clean -fd*', codex: 'git clean -fd' },
  { id: 'git-checkout-dot', claude: 'Bash(git checkout .:*)', omp: 'git checkout .*', codex: 'git checkout .' },
  { id: 'git-restore-dot', claude: 'Bash(git restore .:*)', omp: 'git restore .*', codex: 'git restore .' },
  { id: 'rm-rf-root', claude: 'Bash(rm -rf /:*)', omp: 'rm -rf /*', codex: 'rm -rf /', hardDeny: true },
  { id: 'rm-rf-home', claude: 'Bash(rm -rf ~:*)', omp: 'rm -rf ~*', codex: 'rm -rf ~', hardDeny: true },
  { id: 'rm-rf-parent', claude: 'Bash(rm -rf ..:*)', omp: 'rm -rf ..', codex: 'rm -rf ..', hardDeny: true },
  { id: 'rm-rf-dot', claude: 'Bash(rm -rf .:*)', omp: 'rm -rf .', codex: 'rm -rf .', hardDeny: true },
  { id: 'dd-raw-device', claude: 'Bash(dd if=/dev/:*)', omp: 'dd if=/dev/*', codex: 'dd if=/dev/', hardDeny: true },
  { id: 'write-raw-device', claude: 'Bash(*> /dev/sda:*)', omp: '*> /dev/sda*', codex: '> /dev/sda', hardDeny: true },
  { id: 'mkfs', claude: 'Bash(mkfs:*)', omp: 'mkfs.*', codex: 'mkfs', hardDeny: true },
  { id: 'fork-bomb', claude: 'Bash(:(){ :|:& };::*)', omp: ':(){ :|:& };:*', codex: ':(){ :|:& };:', hardDeny: true },
]);

// Canonical protected-guard set — hook-enforced paths/tools that outrank any
// surface deny/allow. Semantic ids only; hook scripts remain the authority.
export const CANONICAL_PROTECTED = Object.freeze([
  'release-credentials',   // npm tokens, signing keys, .env secrets
  'protected-files',       // protect-files.sh guarded paths
  'stale-spec-guard',      // spec/source drift guard on edits
  'sensitive-data-guard',  // secret/PII scrub gate on reads, bash, prompts
]);

const TIER_RANK = new Map(PERMISSION_PRECEDENCE.map((tier, i) => [tier, i]));

// Mode fallback for unclassified entries. `prompt` fallback is what makes a
// mode prompt-reachable; unattended never falls back to a prompt.
const MODE_FALLBACK = Object.freeze({
  interactive: 'prompt',
  'safe-auto': 'prompt',
  unattended: 'allow',
});

const MODE_PROMPT_CAPABLE = Object.freeze({
  interactive: true,
  'safe-auto': true,
  unattended: false,
});

// codex carries no UKit-managed permission block today — the compiler still
// returns a shaped policy so doctor/matrix can report it (SPEC §14).
const HOST_ENFORCEMENT = Object.freeze({
  claude: 'enforced',
  omp: 'enforced',
  codex: 'report-only',
});

function policyError(message) {
  return new Error(`UKIT_EPOLICY ${message}`);
}

/**
 * compilePermissionPolicy({ permissionMode, allowUnsafeEval, host, surfaces? })
 * → { mode, effectiveMode, host, enforcement, allowsPrompts, promptReachable,
 *     deny, allow, protections, evalPosture, rules, warnings }
 *
 * `surfaces` is an optional caller-parsed host surface:
 *   { deny: [...], allow: [...], protect: [...], ask: [...], evalApproval }
 * Entries appearing in several tiers resolve to the highest precedence tier.
 */
export function compilePermissionPolicy(input = {}) {
  const { permissionMode, allowUnsafeEval = false, host, surfaces = {} } = input;

  if (!VALID_PERMISSION_MODES.has(permissionMode)) {
    throw policyError(`unknown permissionMode: ${JSON.stringify(permissionMode)} (expected one of: ${[...VALID_PERMISSION_MODES].join(', ')})`);
  }
  if (!PERMISSION_HOSTS.includes(host)) {
    throw policyError(`unknown host: ${JSON.stringify(host)} (expected one of: ${PERMISSION_HOSTS.join(', ')})`);
  }
  if (allowUnsafeEval !== undefined && typeof allowUnsafeEval !== 'boolean') {
    throw policyError(`allowUnsafeEval must be boolean, got: ${JSON.stringify(allowUnsafeEval)}`);
  }
  if (surfaces === null || typeof surfaces !== 'object' || Array.isArray(surfaces)) {
    throw policyError('surfaces must be an object when provided');
  }
  // Fail closed on malformed surface lists: a string iterates into per-char
  // rules and a number throws a bare TypeError — both bypass the policy
  // contract. Only arrays (or absent keys) are legal.
  for (const key of ['protect', 'deny', 'allow', 'ask']) {
    if (surfaces[key] !== undefined && !Array.isArray(surfaces[key])) {
      throw policyError(`surfaces.${key} must be an array when provided, got: ${JSON.stringify(surfaces[key])}`);
    }
  }

  const mode = permissionMode;
  const effectiveMode = mode;
  const enforcement = HOST_ENFORCEMENT[host];
  const promptCapable = MODE_PROMPT_CAPABLE[mode];
  const warnings = [];

  // --- eval posture: allow iff the knob is explicitly true (fail closed). ---
  const evalPosture = allowUnsafeEval === true ? 'allow' : 'deny';
  if (surfaces.evalApproval !== undefined
    && surfaces.evalApproval !== 'allow'
    && surfaces.evalApproval !== 'deny') {
    throw policyError(`surfaces.evalApproval must be 'allow' or 'deny', got: ${JSON.stringify(surfaces.evalApproval)}`);
  }
  if (surfaces.evalApproval !== undefined && surfaces.evalApproval !== evalPosture) {
    warnings.push('unsafe-eval-mismatch');
  }

  // --- Tier collection. Each rule: { entry, tier, action, source }. ---
  const byEntry = new Map();
  const addRule = (entry, tier, action, source) => {
    if (typeof entry !== 'string' || entry.length === 0) return;
    const existing = byEntry.get(entry);
    if (!existing || TIER_RANK.get(tier) < TIER_RANK.get(existing.tier)) {
      byEntry.set(entry, { entry, tier, action, source });
    }
  };

  for (const canonical of CANONICAL_DENY) {
    const tier = canonical.hardDeny === true ? 'hard-deny' : 'host-deny';
    addRule(canonical[host], tier, 'deny', `canonical:${canonical.id}`);
  }
  for (const guard of CANONICAL_PROTECTED) {
    addRule(guard, 'protected-guard', 'deny', 'canonical-guard');
  }

  for (const entry of surfaces.protect ?? []) addRule(entry, 'protected-guard', 'deny', 'surface:protect');
  for (const entry of surfaces.deny ?? []) addRule(entry, 'host-deny', 'deny', 'surface:deny');
  for (const entry of surfaces.allow ?? []) addRule(entry, 'explicit-allow', 'allow', 'surface:allow');

  // ask/prompt surface entries: reachable prompts only when the mode can prompt.
  const askEntries = [...new Set(surfaces.ask ?? [])];
  const promptReachable = [];
  for (const entry of askEntries) {
    if (promptCapable) {
      addRule(entry, 'explicit-allow', 'prompt', 'surface:ask');
      promptReachable.push(entry);
    } else {
      // Under unattended an ask entry is unreachable — flagged for doctor.
      addRule(entry, 'host-deny', 'deny', 'surface:ask-unreachable');
      warnings.push('prompt-reachable-under-unattended');
    }
  }

  const rules = [...byEntry.values()];
  const deny = rules.filter((r) => r.action === 'deny').map((r) => r.entry);
  const allow = rules.filter((r) => r.action === 'allow').map((r) => r.entry);
  const protections = rules.filter((r) => r.tier === 'protected-guard').map((r) => r.entry);

  return {
    mode,
    effectiveMode,
    host,
    enforcement,
    allowsPrompts: promptCapable,
    promptReachable,
    deny,
    allow,
    protections,
    evalPosture,
    rules,
    warnings: [...new Set(warnings)],
    fallback: MODE_FALLBACK[mode],
  };
}
