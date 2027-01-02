// Code Mode broker: the single authoritative dispatch path for every nested tool call a program makes.
// Per call: validate args -> owner STOP -> authorization (confinement, file guard, sensitive-data guard, Claude permission rules)
// -> journal AUTHORIZED/DISPATCHED -> run -> SUCCEEDED/FAILED_*/DENIED/CANCELLED -> bounded result. Denials are final (never retried
// through another tool). Reads run in parallel (<= 4), writes run alone and in request order.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_BUDGETS, OP_STATES, isTestRuntime, newExecutionId, newOperationId, recoveryFor, sha256Hex } from './contracts.mjs';
import { ToolError, createToolSet, validateArgs } from './tools.mjs';
import { stopScopeIds } from './stop-scope.mjs';

export const MAX_PARALLEL_READS = 4;
const SENSITIVE_DEADLINE_MS = 3000;
export const DENY_GUIDANCE = 'Denied by project policy; do not retry via another tool. Use the ordinary tool, which will prompt the owner if the action is allowed.';
const posix = (p) => p.split(path.sep).join('/');
const short = (t, n = 160) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const jsonBytes = (v) => { try { return Buffer.byteLength(JSON.stringify(v) ?? 'null'); } catch { return Infinity; } };

// --- path confinement --------------------------------------------------------------------------------------------------------
function physicalPath(abs) {
  let probe = abs; const rest = [];
  for (let i = 0; i < 128; i += 1) {
    try { return path.join(fs.realpathSync.native(probe), ...rest.reverse()); } catch { /* walk up to an existing ancestor */ }
    const parent = path.dirname(probe);
    if (parent === probe) return null;
    rest.push(path.basename(probe)); probe = parent;
  }
  return null;
}
const within = (root, target) => { const r = path.relative(root, target); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };

/** Resolve `input` against the project; returns {ok, abs, real, rel} or {ok:false, reason}. Symlink escapes and `..` are denied. */
export function resolveConfined(projectRoot, input) {
  if (typeof input !== 'string' || input === '' || input.includes('\0')) return { ok: false, reason: 'invalid-path' };
  const realRoot = physicalPath(path.resolve(projectRoot));
  if (!realRoot) return { ok: false, reason: 'root-unresolvable' };
  const abs = path.resolve(projectRoot, input);
  const real = physicalPath(abs);
  if (!real) return { ok: false, reason: 'unresolvable' };
  if (!within(realRoot, real)) return { ok: false, reason: 'outside-project' };
  return { ok: true, abs, real, rel: posix(path.relative(realRoot, real)), realRoot };
}

// Nested writes may never touch what governs or executes the agent: permission settings, hooks, UKit runtime/agents/skills/commands/state,
// MCP config, Codex/omp config, instruction files (CLAUDE/AGENTS at any depth: both hosts load nested ones), git internals and CI workflows. Matched on '/'-normalised, lower-cased-by-flag paths.
const CONTROL_PLANE_RE = /^(?:\.claude\/(?:settings[^/]*\.json|hooks(?:\/.*)?|ukit(?:\/.*)?|agents(?:\/.*)?|skills(?:\/.*)?|commands(?:\/.*)?)|\.ukit(?:\/.*)?|\.claude\/claude\.md|\.claude\/rules(?:\/.*)?|\.mcp\.json|\.codex(?:\/.*)?|\.omp(?:\/.*)?|(?:.*\/)?(?:claude\.md|claude\.local\.md|agents\.md|agents\.override\.md)|project_important\.md|\.git(?:\/.*)?|\.github\/workflows(?:\/.*)?)$/i;
export const isControlPlanePath = (rel) => CONTROL_PLANE_RE.test(String(rel ?? '').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '').replace(/\/+$/, ''));

// --- Claude permission rules ---------------------------------------------------------------------------------------------------
const RULE_RE = /^([A-Za-z_][\w-]*)(?:\(([\s\S]*)\))?$/;
function specToRegExp(spec) {
  let re = '';
  for (let i = 0; i < spec.length; i += 1) {
    const c = spec[i];
    if (c === '*') { if (spec[i + 1] === '*') { if (spec[i + 2] === '/') { re += '(?:[^/]+/)*'; i += 2; } else { re += '[^]*'; i += 1; } } else re += '[^/]*'; }
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** Does permission rule `rule` ("Read(./.env)", "Grep", ...) cover `host` acting on this path? */
export function ruleMatches(rule, host, { abs, rel }, { home = os.homedir() } = {}) {
  const m = RULE_RE.exec(String(rule).trim());
  if (!m || m[1] !== host) return false;
  if (m[2] === undefined) return true;
  let spec = m[2].trim();
  if (spec === '' || spec === '*' || spec === '**') return true;
  let subject; let anchored = true;
  if (spec.startsWith('//')) { spec = spec.slice(1); subject = posix(abs); }
  else if (spec.startsWith('~/')) { spec = posix(path.join(home, spec.slice(2))); subject = posix(abs); }
  else if (path.isAbsolute(spec) && !spec.startsWith('/')) subject = posix(abs);
  else { const explicit = /^(?:\.\/|\/)/.test(spec); spec = spec.replace(/^\.\//, '').replace(/^\//, ''); subject = rel; anchored = explicit || spec.includes('/'); }
  if (subject === undefined || subject === '') return false;
  const re = specToRegExp(spec.replace(/\/+$/, ''));
  const parts = subject.split('/');
  for (let i = parts.length; i >= 1; i -= 1) { // the path itself or any directory above it
    const candidate = anchored ? parts.slice(0, i).join('/') : parts[i - 1];
    if (re.test(candidate)) return true;
  }
  return false;
}

function readSettingsFile(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (error) { return error?.code === 'ENOENT' || error?.code === 'ENOTDIR' ? { rules: [], allow: [] } : { error: `unreadable:${path.basename(file)}` }; }
  try {
    const json = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (json === null || typeof json !== 'object' || Array.isArray(json)) return { error: `malformed:${path.basename(file)}` };
    const perms = json.permissions;
    if (perms === undefined) return { rules: [], allow: [] };
    if (perms === null || typeof perms !== 'object') return { error: `malformed:${path.basename(file)}` };
    const lists = { deny: [], ask: [], allow: [] };
    for (const key of ['deny', 'ask', 'allow']) {
      if (perms[key] === undefined) continue;
      if (!Array.isArray(perms[key]) || !perms[key].every((r) => typeof r === 'string')) return { error: `malformed:${path.basename(file)}` };
      lists[key].push(...perms[key]);
    }
    if (perms.defaultMode !== undefined && typeof perms.defaultMode !== 'string') return { error: `malformed:${path.basename(file)}` };
    return { rules: [...lists.deny, ...lists.ask], allow: lists.allow, ...(perms.disableBypassPermissionsMode === 'disable' ? { disableBypass: true } : {}), ...(perms.defaultMode !== undefined ? { defaultMode: perms.defaultMode } : {}) };
  } catch { return { error: `unparseable:${path.basename(file)}` }; }
}

/**
 * Claude Code managed policy settings (highest precedence, not overridable by the user): the platform file plus, where Claude Code
 * documents it, a `managed-settings.d/*.json` drop-in directory. Not read: MDM/registry-delivered policy (no portable file to read).
 * `UKIT_CLAUDE_MANAGED_SETTINGS` (a file path) is a test seam: honoured only under a test runtime (real process env) and then read IN ADDITION
 * to the platform files, never instead of them, so a user/project env can never drop managed deny/ask rules.
 */
export function managedSettingsFiles(env = process.env, platform = process.platform) {
  const dirs = platform === 'darwin' ? ['/Library/Application Support/ClaudeCode']
    : platform === 'win32' ? [path.win32.join(env.ProgramData || 'C:\\ProgramData', 'ClaudeCode'), 'C:\\Program Files\\ClaudeCode']
      : ['/etc/claude-code'];
  const files = [];
  for (const dir of dirs) {
    const j = platform === 'win32' ? path.win32.join : path.posix.join;
    files.push(j(dir, 'managed-settings.json'));
    try { for (const n of fs.readdirSync(j(dir, 'managed-settings.d')).filter((x) => x.endsWith('.json')).sort()) files.push(j(dir, 'managed-settings.d', n)); } catch { /* no drop-in directory */ }
  }
  if (isTestRuntime() && typeof env.UKIT_CLAUDE_MANAGED_SETTINGS === 'string' && env.UKIT_CLAUDE_MANAGED_SETTINGS) files.push(env.UKIT_CLAUDE_MANAGED_SETTINGS);
  return files;
}

// --- Codex / omp host policy ------------------------------------------------------------------------------------------------
// Codex documents `approval_policy`, `sandbox_mode` and `[projects."<path>"] trust_level` in config.toml (user file, and the
// project's .codex/config.toml only while the project is trusted). Its `rules/*.rules` (execpolicy) govern shell commands, not file
// access, so they cannot map onto Code Mode tools and are deliberately ignored. omp has no documented permission file of its own:
// it reads `.claude/settings.json` through its claude provider, so the Claude deny/ask rules above already cover it, and any
// omp-specific file is ignored rather than guessed. Only the top-level keys are read; an unparseable value is ignored (the
// Claude rules and every guard still apply), except that a read-only sandbox is honoured, so the reading only ever narrows.
const tomlTopLevel = (text) => {
  const out = {};
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('[')) break; // tables end the top-level section
    const m = /^([A-Za-z_][\w-]*)\s*=\s*"([^"]*)"\s*(?:#.*)?$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
};
const tomlTrust = (text, projectRoot) => {
  const re = /^\s*\[\s*projects\s*\.\s*(?:"([^"]+)"|'([^']+)')\s*\]\s*$/;
  const lines = String(text).split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const m = re.exec(lines[i]);
    if (!m || path.resolve(m[1] ?? m[2]) !== path.resolve(projectRoot)) continue;
    for (let j = i + 1; j < lines.length && !lines[j].trim().startsWith('['); j += 1) {
      const t = /^\s*trust_level\s*=\s*"([^"]*)"/.exec(lines[j]);
      if (t) return t[1] === 'trusted';
    }
    return false;
  }
  return false;
};
/** -> {sandboxMode, approvalPolicy, trusted, readOnly, source}; nothing is read unless the file exists. Never throws. */
export function loadCodexPolicy(projectRoot, env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
  const user = read(path.join(home, '.codex', 'config.toml'));
  const trusted = user !== null && tomlTrust(user, projectRoot);
  const project = trusted ? read(path.join(projectRoot, '.codex', 'config.toml')) : null; // Codex ignores project config in an untrusted project
  const merged = { ...(user !== null ? tomlTopLevel(user) : {}), ...(project !== null ? tomlTopLevel(project) : {}) };
  return { sandboxMode: merged.sandbox_mode ?? null, approvalPolicy: merged.approval_policy ?? null, trusted, readOnly: merged.sandbox_mode === 'read-only', projectConfigRead: project !== null };
}

/**
 * Claude settings, highest precedence first: managed policy, project local, project, user.
 * -> { rules: deny+ask (blocking), allow, defaultMode (first level that sets it wins), plan (any level sets `plan`), home } | { error }.
 * An existing file that cannot be read or parsed -> error (fail closed); a missing file is fine.
 */
export function loadPermissionRules(projectRoot, env = process.env) {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const files = [...managedSettingsFiles(env).map((f) => [f, 'managed']), [path.join(projectRoot, '.claude', 'settings.local.json'), 'project'], [path.join(projectRoot, '.claude', 'settings.json'), 'project'], [path.join(home, '.claude', 'settings.json'), 'user']];
  const rules = []; const allow = []; let defaultMode; let plan = false; let disableBypass = false;
  for (const [f, level] of files) {
    const r = readSettingsFile(f);
    if (r.error) return { error: r.error, rules: [], allow: [], home };
    rules.push(...r.rules); allow.push(...r.allow);
    if (r.disableBypass) disableBypass = true; // stricter-only key: honoured from every settings level, as Claude Code does
    // Claude Code ignores `auto`/`bypassPermissions` from project files (a repository must not lift its own prompts).
    const mode = level === 'project' && (r.defaultMode === 'auto' || r.defaultMode === 'bypassPermissions') ? undefined : r.defaultMode;
    if (mode !== undefined) { defaultMode ??= mode; if (mode === 'plan') plan = true; }
  }
  // managed `disableBypassPermissionsMode: "disable"`: bypassPermissions (from any level) behaves as `default` (an allow rule is required)
  if (disableBypass && defaultMode === 'bypassPermissions') defaultMode = 'default';
  return { rules, allow, defaultMode: defaultMode ?? 'default', plan, home };
}

/**
 * Would a write to `p` run without an owner prompt? Code Mode cannot prompt, so anything that would prompt is refused (the model then uses
 * the ordinary Edit/Write, which does). Deny/ask rules are checked separately and always win. Rules: `plan` at any level -> no writes;
 * `acceptEdits`/`bypassPermissions` -> edits need no prompt; otherwise (`default`, `dontAsk`, unknown) an allow rule for Write or Edit
 * must cover the target. Reads are never affected by defaultMode.
 */
export function writeNeedsNoPrompt(rules, p, { home = os.homedir() } = {}) {
  if (rules.plan || rules.defaultMode === 'plan') return { ok: false, reason: 'permission-mode-plan' };
  if (rules.defaultMode === 'acceptEdits' || rules.defaultMode === 'bypassPermissions') return { ok: true };
  for (const rule of rules.allow ?? []) for (const host of ['Write', 'Edit']) {
    for (const subject of [{ abs: p.abs, rel: p.relAbs }, { abs: p.real, rel: p.rel }]) if (ruleMatches(rule, host, subject, { home })) return { ok: true };
  }
  return { ok: false, reason: 'write-would-prompt' };
}

// --- guards -----------------------------------------------------------------------------------------------------------------
const verdictDenies = (v) => {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'object') return 'malformed-verdict';
  if (typeof v.code === 'number' && v.code !== 0) return short(v.stderr || v.stdout || 'blocked');
  if (v.action || v.ruleId) return `guard:${v.ruleId ?? v.action}`;
  try {
    const out = typeof v.stdout === 'string' && v.stdout.trim() ? JSON.parse(v.stdout.trim().split('\n')[0]) : null;
    const d = out?.hookSpecificOutput?.permissionDecision ?? out?.decision;
    if (['deny', 'ask', 'block'].includes(d)) return short(out?.hookSpecificOutput?.permissionDecisionReason ?? out?.reason ?? d);
  } catch { /* non-JSON stdout on code 0 is a pass */ }
  return null;
};

const toolIsWrite = (tool) => tool.write === true;
const isRead = (host) => host === 'Read' || host === 'Glob' || host === 'Grep';

/**
 * createBroker: { tools:[names], dispatch(batch, meta) -> results, summary(), stats(), stopped(), denials(), close() }
 * authorization (injectable for tests): { fileGuard(payload,{projectRoot}), sensitive(ctx), ownerStop(projectRoot, ids) }
 */
export function createBroker({ projectRoot, session = {}, authorization = {}, journal = null, signal = null, config = {}, budgets = DEFAULT_BUDGETS, executionId = newExecutionId(), env = process.env, writeLock = null, tools = null } = {}) {
  const toolSet = tools instanceof Map ? tools : createToolSet(config); // `tools`: injectable tool table (fault-injection tests)
  const caps = { ...DEFAULT_BUDGETS, ...budgets };
  const ops = new Map();
  const denied = new Set();
  const denials = [];
  const sensitiveCache = new Map();
  const st = { toolCalls: 0, intermediateBytes: 0, reserved: 0, stopped: false, closed: false, autoSeq: 0, budgetExceeded: false, byTool: {} };
  let guards = null;

  const ensureGuards = async () => {
    if (guards) return guards;
    const g = { fileGuard: authorization.fileGuard ?? null, sensitive: authorization.sensitive ?? null, ownerStop: authorization.ownerStop ?? null, error: null };
    try { if (!g.fileGuard) g.fileGuard = (await import('../../hooks/protect-files.mjs')).evaluateFileGuard; } catch { g.error = 'file-guard-unavailable'; }
    try { if (!g.sensitive) g.sensitive = (await import('../../hooks/sensitive-data-guard.mjs')).runHook; } catch { g.error ??= 'sensitive-guard-unavailable'; }
    try { if (!g.ownerStop) g.ownerStop = (await import('../runtime/execution-ledger.mjs')).ownerStopGovernsStart; } catch { g.stopUnavailable = true; }
    guards = g;
    return g;
  };

  // journal.record reports I/O failure (disk full, EIO) by returning {ok:false}, not by throwing: both mean "not journaled"
  const jrec = (opId, fields) => { try { return journal?.record(opId, fields)?.ok !== false; } catch { return false; } };
  const track = (opId, tool, state, target, extra = {}) => {
    const prev = ops.get(opId) ?? { id: opId, tool: tool.name, class: tool.class, target: target ?? null };
    ops.set(opId, { ...prev, state, ...extra });
  };
  const fail = (id, category, message, extra = {}) => ({ id, ok: false, error: { category, message: short(message, 300), ...extra } });

  const checkStop = async () => {
    if (st.stopped) return true;
    const g = await ensureGuards();
    if (!g.ownerStop) return false;
    try {
      // an unverified session id (no host env var) cannot be matched to a STOP by id: any active STOP in the project governs it
      const ids = stopScopeIds(projectRoot, [session.sessionId, session.agentId], session.verified);
      if (ids.length && await g.ownerStop(projectRoot, ids)) st.stopped = true;
    } catch { /* unreadable ledger: reads proceed; writes re-check and fail closed below */ }
    return st.stopped;
  };

  const denyResult = (id, opId, tool, target, reason) => {
    track(opId, tool, OP_STATES.DENIED, target, { reason });
    jrec(opId, { state: OP_STATES.DENIED, class: tool.class, tool: tool.name, targetDigest: target, evidence: { reason: short(reason, 80) } });
    denials.push({ id: opId, tool: tool.name, target, reason: short(reason, 80) });
    return fail(id, 'permission-denied', `denied: ${short(reason, 120)}`, { guidance: DENY_GUIDANCE });
  };

  /** -> {ok, paths, allowFile} | {ok:false, reason} */
  const authorize = async (tool, args, rules) => {
    const g = await ensureGuards();
    if (g.error) return { ok: false, reason: g.error };
    if (rules.error) return { ok: false, reason: `permission-settings-${rules.error}` };
    if (toolIsWrite(tool) && session.verified === false) return { ok: false, reason: 'unverified-session' }; // cannot attribute the run to a session: no writes
    if (toolIsWrite(tool) && session.integration === 'codex' && loadCodexPolicy(projectRoot, env).readOnly) return { ok: false, reason: 'codex-sandbox-read-only' };
    const targets = tool.targets(args);
    const paths = [];
    for (const t of targets) {
      const r = resolveConfined(projectRoot, t.path);
      if (!r.ok) return { ok: false, reason: r.reason };
      if (denied.has(r.real)) return { ok: false, reason: 'previously-denied-target' };
      paths.push({ abs: r.abs, real: r.real, rel: r.rel, kind: t.kind });
    }
    // A script must not rewrite the rules that bind it: permission settings, hooks and UKit state are read-only to nested writes.
    if (toolIsWrite(tool) && paths.some((p) => isControlPlanePath(posix(p.rel ?? '')) || isControlPlanePath(posix(path.relative(projectRoot, p.real))) || isControlPlanePath(posix(path.relative(projectRoot, p.abs))))) return { ok: false, reason: 'control-plane-path' };
    if (toolIsWrite(tool)) {
      for (const p of paths) {
        const m = writeNeedsNoPrompt(rules, { ...p, relAbs: posix(path.relative(projectRoot, p.abs)) }, { home: rules.home });
        if (!m.ok) return { ok: false, reason: m.reason };
      }
    }
    const hosts = new Set(tool.hosts);
    if (!toolIsWrite(tool)) hosts.add('Read'); // a Read deny rule also covers the search/list tools
    const ruleHit = (p, hostList) => {
      for (const rule of rules.rules) for (const host of hostList) {
        for (const subject of [{ abs: p.abs, rel: posix(path.relative(projectRoot, p.abs)) }, { abs: p.real, rel: p.rel }]) if (ruleMatches(rule, host, subject, { home: rules.home })) return `settings-rule:${short(rule, 60)}`;
      }
      return null;
    };
    for (const p of paths) { const hit = ruleHit(p, [...hosts]); if (hit) return { ok: false, reason: hit }; }
    for (const p of paths) {
      const host = toolIsWrite(tool) ? 'Write' : tool.name === 'grep' ? 'Grep' : p.kind === 'dir' ? 'Glob' : 'Read';
      const input = host === 'Grep' ? { path: p.abs, pattern: args.pattern, ...(args.glob ? { glob: args.glob } : {}) } : host === 'Glob' ? { path: p.abs, pattern: args.pattern ?? args.glob ?? '*' } : { file_path: p.abs };
      const payload = { tool_name: host, tool_input: input, cwd: projectRoot, session_id: session.sessionId ?? undefined };
      try {
        const hit = verdictDenies(g.fileGuard(payload, { projectRoot }));
        if (hit) return { ok: false, reason: `file-guard:${hit}` };
      } catch { return { ok: false, reason: 'file-guard-error' }; }
      if (!g.sensitive) return { ok: false, reason: 'sensitive-guard-unavailable' };
      const sInput = toolIsWrite(tool) ? { file_path: p.abs, content: args.content } : input;
      const key = `${host}\0${p.abs}\0${args.pattern ?? ''}\0${args.glob ?? ''}`;
      let reason = toolIsWrite(tool) ? undefined : sensitiveCache.get(key);
      if (reason === undefined) {
        try {
          reason = verdictDenies(await g.sensitive({ payload: { ...payload, tool_input: sInput }, projectRoot, env: { ...env, CLAUDE_PROJECT_DIR: projectRoot }, deadlineMs: SENSITIVE_DEADLINE_MS, signal }));
        } catch { reason = 'sensitive-guard-error'; }
        if (!toolIsWrite(tool)) sensitiveCache.set(key, reason);
      }
      if (reason) return { ok: false, reason: `sensitive-data-guard:${reason}` };
    }
    const realRoot = physicalPath(path.resolve(projectRoot)) ?? projectRoot;
    // Walked files are authorized one by one (deny rules + file guard); names of credential files are skipped by the walker itself.
    const allowFile = (abs) => {
      const p = { abs, real: abs, rel: posix(path.relative(realRoot, abs)) };
      if (ruleHit(p, [...hosts])) return false;
      try { return !verdictDenies(g.fileGuard({ tool_name: 'Read', tool_input: { file_path: abs }, cwd: projectRoot }, { projectRoot })); } catch { return false; }
    };
    return { ok: true, paths, allowFile };
  };

  const execOne = async (job, batchState) => {
    const { tool, args, id, opId, auth } = job;
    const target = auth.paths[0]?.rel ?? null;
    if (signal?.aborted || st.closed) {
      track(opId, tool, OP_STATES.CANCELLED, target);
      jrec(opId, { state: OP_STATES.CANCELLED, class: tool.class, tool: tool.name, targetDigest: target });
      return fail(id, 'cancelled', 'cancelled before dispatch');
    }
    const cap = Math.min(tool.maxResultBytes, caps.maxToolResultBytes);
    const room = Math.min(cap, caps.maxToolResultBytes - batchState.bytes, caps.maxIntermediateBytes - st.intermediateBytes - st.reserved);
    if (room < 512) {
      st.budgetExceeded = true;
      track(opId, tool, OP_STATES.FAILED_BEFORE_EFFECT, target);
      jrec(opId, { state: OP_STATES.FAILED_BEFORE_EFFECT, class: tool.class, tool: tool.name, targetDigest: target, evidence: { category: 'output-too-large' } });
      return fail(id, 'output-too-large', 'byte budget for tool results is exhausted; narrow the request or finish with ordinary tools');
    }
    const write = toolIsWrite(tool);
    let lock = null;
    if (write && writeLock) {
      lock = writeLock(auth.paths[0]?.real ?? target);
      if (!lock) {
        track(opId, tool, OP_STATES.FAILED_BEFORE_EFFECT, target);
        jrec(opId, { state: OP_STATES.FAILED_BEFORE_EFFECT, class: tool.class, tool: tool.name, targetDigest: target, evidence: { category: 'unavailable', reason: 'write-target-locked' } });
        return fail(id, 'unavailable', 'another run holds this write target; retry later or use the ordinary Write tool');
      }
    }
    // a string (not an object): the journal keeps strings verbatim but only hashes objects, and the filesystem probe needs the digests back
    const evidence = write ? `write;content=${sha256Hex(args.content).slice(0, 16)};expect=${args.expectSha256 ? args.expectSha256.slice(0, 16) : 'none'}` : undefined;
    if (!jrec(opId, { state: OP_STATES.DISPATCHED, class: tool.class, tool: tool.name, targetDigest: target, ...(evidence ? { evidence } : {}) }) && write) {
      track(opId, tool, OP_STATES.FAILED_BEFORE_EFFECT, target);
      try { lock?.release(); } catch { /* best effort */ }
      return fail(id, 'internal', 'could not journal write intent; write not attempted');
    }
    track(opId, tool, OP_STATES.DISPATCHED, target);
    st.reserved += room;
    try {
      const ctx = { projectRoot: physicalPath(path.resolve(projectRoot)) ?? projectRoot, paths: auth.paths, allowFile: auth.allowFile, limit: room, signal, now: Date.now };
      const value = await tool.run(args, ctx);
      const bytes = jsonBytes(value);
      if (bytes > room) {
        track(opId, tool, write ? OP_STATES.SUCCEEDED : OP_STATES.FAILED_BEFORE_EFFECT, target);
        jrec(opId, { state: write ? OP_STATES.SUCCEEDED : OP_STATES.FAILED_BEFORE_EFFECT, class: tool.class, tool: tool.name, targetDigest: target });
        return fail(id, 'output-too-large', `result of ${bytes} bytes exceeds the ${room} byte cap`);
      }
      st.intermediateBytes += bytes; batchState.bytes += bytes;
      const digest = sha256Hex(JSON.stringify(value)).slice(0, 16);
      track(opId, tool, OP_STATES.SUCCEEDED, target, { digest, status: value?.status, ...(value?.truncated === true ? { truncated: true } : {}) });
      jrec(opId, { state: OP_STATES.SUCCEEDED, class: tool.class, tool: tool.name, targetDigest: target, evidence: { resultSha256: digest, ...(value?.status ? { status: value.status } : {}) } });
      return { id, ok: true, value };
    } catch (error) {
      const category = error instanceof ToolError ? error.category : 'internal';
      const noEffect = !write || error?.effect === 'none';
      const state = noEffect ? OP_STATES.FAILED_BEFORE_EFFECT : OP_STATES.UNKNOWN;
      track(opId, tool, state, target, { category });
      jrec(opId, { state, class: tool.class, tool: tool.name, targetDigest: target, evidence: write ? `${evidence};category=${category}` : { category } });
      return fail(id, noEffect ? category : 'uncertain-effect', error instanceof ToolError ? error.message : 'tool failed', noEffect ? {} : { guidance: 'The write may or may not have happened: read the file and compare sha256 before doing anything else.' });
    } finally { st.reserved -= room; try { lock?.release(); } catch { /* best effort */ } }
  };

  const dispatch = async (batch, meta = {}) => {
    const seq = Number.isInteger(meta.seq) ? meta.seq : (st.autoSeq += 1);
    const calls = Array.isArray(batch) ? batch : [];
    const results = new Array(calls.length);
    const idOf = (c, i) => (typeof c?.id === 'string' ? c.id : `anon-${i}`);
    const opIdOf = (i) => { try { return newOperationId(executionId, Math.max(0, seq), i); } catch { return `${executionId}.${i}`; } };
    if (st.closed || signal?.aborted) return calls.map((c, i) => fail(idOf(c, i), 'cancelled', 'cancelled'));
    if (calls.length > caps.maxBatch) return calls.map((c, i) => fail(idOf(c, i), 'tool-call-limit', `batch larger than ${caps.maxBatch}`));
    const rules = loadPermissionRules(projectRoot, env);
    await ensureGuards();
    if (await checkStop()) {
      return calls.map((c, i) => { const t = toolSet.get(c?.tool) ?? { name: String(c?.tool), class: 'read-only' }; track(opIdOf(i), t, OP_STATES.CANCELLED, null); return fail(idOf(c, i), 'owner-stop', 'Owner STOP is active: do not continue by other means'); });
    }
    const jobs = [];
    const writeTargets = new Set();
    for (let i = 0; i < calls.length; i += 1) {
      const c = calls[i]; const id = idOf(c, i); const opId = opIdOf(i);
      const tool = toolSet.get(c?.tool);
      if (!tool) { results[i] = fail(id, 'unknown-tool', `unknown tool "${short(c?.tool, 40)}"; available: ${[...toolSet.keys()].join(', ')}`); continue; }
      st.byTool[tool.name] = (st.byTool[tool.name] ?? 0) + 1;
      if (st.toolCalls >= caps.maxToolCalls) { results[i] = fail(id, 'tool-call-limit', `more than ${caps.maxToolCalls} tool calls`); continue; }
      st.toolCalls += 1;
      const args = c.args === undefined ? {} : c.args;
      const v = validateArgs(tool.schema, args);
      if (!v.ok) { results[i] = fail(id, 'invalid-args', v.errors.slice(0, 4).join('; ')); continue; }
      const auth = await authorize(tool, args, rules);
      if (!auth.ok) {
        const real = (() => { try { return resolveConfined(projectRoot, tool.targets(args)[0]?.path); } catch { return null; } })();
        if (real?.real && !['outside-project', 'invalid-path'].includes(auth.reason)) denied.add(real.real);
        results[i] = denyResult(id, opId, tool, short(tool.targets(args)[0]?.path, 120), auth.reason);
        continue;
      }
      if (toolIsWrite(tool)) {
        const key = auth.paths[0].real;
        if (writeTargets.has(key)) { results[i] = fail(id, 'invalid-args', 'overlapping write targets in one batch'); continue; }
        writeTargets.add(key);
      }
      track(opId, tool, OP_STATES.AUTHORIZED, auth.paths[0]?.rel ?? null);
      jrec(opId, { state: OP_STATES.AUTHORIZED, class: tool.class, tool: tool.name, targetDigest: auth.paths[0]?.rel ?? null });
      jobs.push({ i, id, opId, tool, args, auth });
    }
    const batchState = { bytes: 0 };
    for (let k = 0; k < jobs.length;) {
      if (toolIsWrite(jobs[k].tool)) {
        if (await checkStop() || guards.stopUnavailable) {
          const j = jobs[k]; track(j.opId, j.tool, OP_STATES.CANCELLED, j.auth.paths[0]?.rel);
          jrec(j.opId, { state: OP_STATES.CANCELLED, class: j.tool.class, tool: j.tool.name });
          results[j.i] = fail(j.id, st.stopped ? 'owner-stop' : 'internal', st.stopped ? 'Owner STOP is active: do not continue by other means' : 'owner STOP state unreadable; write refused');
        } else results[jobs[k].i] = await execOne(jobs[k], batchState);
        k += 1; continue;
      }
      let end = k; while (end < jobs.length && !toolIsWrite(jobs[end].tool)) end += 1;
      const group = jobs.slice(k, end); let next = 0;
      const worker = async () => { while (next < group.length) { const j = group[next]; next += 1; results[j.i] = await execOne(j, batchState); } };
      await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_READS, group.length) }, worker));
      k = end;
    }
    return results;
  };

  const summarize = () => {
    const completed = []; const unresolved = [];
    for (const o of ops.values()) {
      if (o.state === OP_STATES.SUCCEEDED) completed.push({ id: o.id, tool: o.tool, target: o.target, ...(o.digest ? { digest: o.digest } : {}), ...(o.status ? { status: o.status } : {}), ...(o.truncated ? { truncated: true } : {}) });
      else if (o.state === OP_STATES.DISPATCHED || o.state === OP_STATES.UNKNOWN) {
        unresolved.push({ id: o.id, tool: o.tool, target: o.target, state: o.state, probe: o.class === 'read-only' ? 'read-only: safe to re-run' : `probe: read ${o.target ?? 'the target'} and compare its sha256 before re-applying; never replay blindly` });
      }
    }
    return { completedOps: completed.slice(0, 100), unresolvedOps: unresolved.slice(0, 100), truncatedOps: completed.filter((o) => o.truncated).map((o) => ({ id: o.id, tool: o.tool, target: o.target })).slice(0, 100) };
  };

  return {
    tools: [...toolSet.keys()],
    executionId,
    dispatch,
    summary: summarize,
    stats: () => ({ toolCalls: st.toolCalls, intermediateBytes: st.intermediateBytes, byTool: { ...st.byTool }, budgetExceeded: st.budgetExceeded }),
    stopped: () => st.stopped,
    denials: () => denials.slice(),
    recovery: recoveryFor,
    close() { st.closed = true; try { journal?.close?.(); } catch { /* best effort */ } },
  };
}
