// protect-files.mjs — in-proc chain step for the PreToolUse Edit|Write protected-file gate (no bash, no jq,
// no second node). FAIL-CLOSED. Byte-identical verdicts to protect-files.sh: a protected path under the chain
// marker (UKIT_HOOK_CHAIN_RUNNER) → `ask` + code 2; on the direct host → `deny` + code 0 (bypassPermissions
// auto-approves `ask` — TASK-223 probe verdict). The stdout reason never exposes the path or the pattern.
// A truncated `{…` payload salvages only a provably-complete tool_input.file_path; otherwise `deny`.
// protect-files.sh stays as the wrapper for direct-spawn hosts.
import { salvageField } from '../ukit/runtime/hook-field-salvage.mjs';

export const hookFailClosed = true;

const REASON_PROTECTED = 'UKit protected-file guard blocked this edit. Ask the user to modify the protected file manually.';
const REASON_SALVAGE_REFUSAL = 'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the file path could not be recovered, so protected-file gate cannot prove it safe.';
const CRASH_REFUSAL = {
  code: 2,
  stdout: '{"systemMessage":"UKit protected-file gate crashed before finishing its check; blocked fail-closed rather than pass an uninspected edit. Run `ukit install` if this repeats."}\n',
  stderr: 'BLOCKED: protected-file gate crashed; payload never inspected (fail-closed).\n',
};

// ukit_emit_permission_decision parity (hook-input.sh).
function emitDecision(decision, reason, env) {
  return {
    code: env.UKIT_HOOK_CHAIN_RUNNER ? 2 : 0,
    stdout: `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"${decision}","permissionDecisionReason":"${reason}"}}\n`,
    stderr: `BLOCKED: ${reason}\n`,
  };
}

// `tr '[:upper:]' '[:lower:]'` folds ASCII only (C locale) — never unicode-fold.
const asciiLower = (s) => s.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

// bash `basename`: strip trailing slashes, take the last component; "/" stays "/".
function shellBasename(p) {
  const trimmed = p.replace(/\/+$/, '');
  if (!trimmed) return p ? '/' : '';
  return trimmed.slice(trimmed.lastIndexOf('/') + 1);
}

// Returns the matched protected pattern, or '' — same rules as the .sh.
export function protectedMatch(filePath) {
  const matchPath = filePath.replace(/\\/g, '/'); // TASK-C97-008: lexical separator normalisation only
  const base = shellBasename(matchPath);
  const baseLc = asciiLower(base);
  if (baseLc === '.env.example') return '';
  switch (baseLc) {
    case '.env.sample': case '.env.template': case '.env.dist': case '.env.d.ts':
      break;
    default:
      if (baseLc === '.env' || baseLc.startsWith('.env.') || baseLc === 'package-lock.json' || baseLc === 'yarn.lock') return base;
  }
  const slashedLc = asciiLower(`/${matchPath.startsWith('/') ? matchPath.slice(1) : matchPath}`);
  if (slashedLc.includes('/.git/')) return '.git/';
  if (slashedLc.includes('/node_modules/')) return 'node_modules/';
  if (slashedLc.endsWith('/.claude/settings.local.json')) return '.claude/settings.local.json';
  if (slashedLc.includes('/.ukit/storage/security/')) return '.ukit/storage/security/';
  return '';
}

function extractFilePath(rawInput) {
  try {
    const fp = JSON.parse(rawInput || '{}')?.tool_input?.file_path;
    return { filePath: typeof fp === 'string' ? fp : '' };
  } catch {
    // Unparseable payload IS the degradation in-proc: a `{…` prefix salvages a provably-complete
    // file_path or refuses; non-JSON garbage has nothing to check (jq fails → empty on the .sh path).
    if (!rawInput.trimStart().startsWith('{')) return { filePath: '' };
    const salvaged = salvageField(rawInput, 'tool_input.file_path');
    if (!salvaged.complete || salvaged.value === null) return { refuse: true };
    return { filePath: String(salvaged.value) };
  }
}

export async function runHook(ctx = {}) {
  const env = ctx.env || {};
  // Deadline contract: the check is synchronous and does no I/O, so the runner's ctx.deadlineMs race bounds it;
  // an already-aborted step refuses fail-closed instead of evaluating.
  if (ctx.signal?.aborted) return CRASH_REFUSAL;
  try {
    const rawInput = typeof ctx.payloadText === 'string' ? ctx.payloadText : JSON.stringify(ctx.payload ?? {});
    const extracted = extractFilePath(rawInput);
    if (extracted.refuse) return emitDecision('deny', REASON_SALVAGE_REFUSAL, env);
    if (!extracted.filePath || !protectedMatch(extracted.filePath)) return { code: 0, stdout: '', stderr: '' };
    return emitDecision(env.UKIT_HOOK_CHAIN_RUNNER ? 'ask' : 'deny', REASON_PROTECTED, env);
  } catch {
    return CRASH_REFUSAL;
  }
}
