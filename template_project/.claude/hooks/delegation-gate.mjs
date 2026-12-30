// delegation-gate.mjs — PreToolUse chain step (in-proc `runHook(ctx)`).
//
// UKit v4: the tier/playbook source-edit veto is RETIRED. Writing source because a Playbook
// "requires" Tier 2 delegation, a reviewer is inconclusive or a worker receipt is absent is no
// longer refused — delegation is guidance inside the active task (route line / playbook), never a
// completion-derived refusal, counter or sticky blocker. The former main-thread refusal, its
// `delegation-violation` receipts and the DELEGATION_VIOLATION_LIMIT blocker are gone from this hook.
//
// What remains is a concrete, run-owned operation boundary: an explicit `Worktree-Policy:
// existing-only` (docs/AI_HANDOFF/RUN.md or UKIT_WORKTREE_POLICY) refuses `git worktree
// add|remove|prune|move` and Agent/Task `isolation` dispatches. Nothing else is refused.
//
// `isSourceTarget` / `scanBashMutations` stay exported: they classify identifiable writes for
// ledger attribution and diagnostics.
//
// Fail-open on any internal error. Deadline: the evaluation is synchronous, bounded fs/regex work with
// no awaited I/O; the chain runner enforces the per-step `deadlineMs` budget around runHook(ctx).

import fs from 'node:fs';
import path from 'node:path';

export const hookFailClosed = false;

const PASS = { code: 0, stdout: '', stderr: '' };

// First path segment under which a write is never "source/test" (tooling, build output, docs, scratch).
const EXEMPT_ROOTS = new Set([
  '.git', '.claude', '.ukit', '.omp', '.codex', '.cache', 'node_modules', 'dist', 'build', 'coverage',
  '.next', '.nuxt', '.turbo', 'tmp', 'docs',
]);
const EXEMPT_EXT = /\.(md|mdx|txt|log|tmp|lock)$/i;

const INTERPRETERS = /^(node|nodejs|deno|bun|python|python2|python3|ruby|perl|php)$/;
const WRAPPERS = new Set(['sudo', 'doas', 'env', 'command', 'time', 'nice', 'nohup', 'exec', 'builtin', 'timeout', 'setsid', 'stdbuf', 'ionice', 'caffeinate']);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
// File-writing APIs of the interpreters above. `process.stdout.write` / `sys.stdout.write` are not file writes.
const WRITE_API = /\b(writeFile(?:Sync)?|appendFile(?:Sync)?|createWriteStream|copyFile(?:Sync)?|rename(?:Sync)?|writeFileSync|write_text|write_bytes|File\.write|file_put_contents)\b|\bopen\s*\([^)]*,\s*['"][wax][+b]*['"]/;

// ─── Path classification ────────────────────────────────────────────────────

/** True when `raw` names a project source/test file (i.e. a path this gate protects). */
export function isSourceTarget(raw, { projectRoot, cwd } = {}) {
  let text = String(raw ?? '').trim();
  if (!text) return false;
  if (/[$`]/.test(text) || text.startsWith('~')) return false; // not statically resolvable
  if (text.startsWith('/dev/')) return false;
  const root = path.resolve(projectRoot || '.');
  const abs = path.isAbsolute(text) ? path.resolve(text) : path.resolve(cwd || root, text);
  const rel = path.relative(root, abs);
  if (!rel || /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel)) return false; // outside the project
  const parts = rel.split(path.sep);
  if (EXEMPT_ROOTS.has(parts[0])) return false;
  if (EXEMPT_EXT.test(parts[parts.length - 1])) return false;
  return true;
}

// ─── Bash scan ──────────────────────────────────────────────────────────────

// Splits `command` into heredoc-free text plus the heredoc bodies (bodies may contain `>` etc.). `openers` names,
// for each body, the line and the place in it where the heredoc is opened.
export function extractHeredocs(command) {
  const lines = String(command).split('\n');
  const kept = [];
  const bodies = [];
  const openers = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    kept.push(line);
    const re = /<<(-?)\s*(['"]?)([A-Za-z_][\w-]*)\2/g;
    const delimiters = [];
    for (let m = re.exec(line); m; m = re.exec(line)) {
      if (line[m.index - 1] === '<') continue; // here-string `<<<`
      delimiters.push({ strip: m[1] === '-', tag: m[3], at: m.index });
    }
    for (const { strip, tag, at } of delimiters) {
      const body = [];
      let closed = false;
      while (i + 1 < lines.length) {
        i += 1;
        const candidate = strip ? lines[i].replace(/^\t+/, '') : lines[i];
        if (candidate.trim() === tag) { closed = true; break; }
        body.push(lines[i]);
      }
      bodies.push(body.join('\n'));
      openers.push({ line, at });
      if (!closed) break;
    }
  }
  return { text: kept.join('\n'), bodies, openers };
}

// Quote-aware pass: returns segments (arrays of words) and file-redirect targets, plus what feeds a segment's
// input: `piped` holds the segments behind a `|`, `hereStrings` the text of a `<<<`.
export function tokenize(text) {
  const segments = [[]];
  const redirects = [];
  const piped = new Set();
  const hereStrings = new Map();
  let word = null;
  const pushWord = () => { if (word !== null) { segments[segments.length - 1].push(word); word = null; } };
  const newSegment = () => { pushWord(); if (segments[segments.length - 1].length) segments.push([]); };
  const n = text.length;
  let i = 0;
  const readQuoted = (quote) => {
    let out = '';
    i += 1;
    while (i < n && text[i] !== quote) {
      if (quote === '"' && text[i] === '\\' && i + 1 < n) { out += text[i + 1]; i += 2; continue; }
      out += text[i]; i += 1;
    }
    i += 1;
    return out;
  };
  while (i < n) {
    const ch = text[i];
    if (ch === "'" || ch === '"') { word = (word ?? '') + readQuoted(ch); continue; }
    if (ch === '\\' && i + 1 < n) { word = (word ?? '') + text[i + 1]; i += 2; continue; }
    if (ch === '#' && word === null) { while (i < n && text[i] !== '\n') i += 1; continue; }
    if (/\s/.test(ch)) { if (ch === '\n') newSegment(); else pushWord(); i += 1; continue; }
    if (ch === ';' || ch === '|' || ch === '(' || ch === ')' || ch === '`') { newSegment(); i += 1; if (ch === '|') { if (text[i] === '|') i += 1; else piped.add(segments[segments.length - 1]); } continue; }
    if (ch === '&' && text[i + 1] === '&') { newSegment(); i += 2; continue; }
    if (ch === '&' && text[i + 1] !== '>') { newSegment(); i += 1; continue; }
    if (ch === '&' && text[i + 1] === '>') {
      pushWord(); i += 2; if (text[i] === '>') i += 1;
      const target = readRedirectTarget();
      if (target !== null) redirects.push(target);
      continue;
    }
    if (ch === '<') {
      // Input redirect / heredoc / here-string: the operator and its operand are never write targets.
      if (word !== null && /^\d$/.test(word)) word = null; else pushWord();
      i += 1;
      if (text[i] === '(') continue; // process substitution
      const from = i;
      while (text[i] === '<' || text[i] === '-') i += 1;
      const isHereString = text.slice(from, i) === '<<';
      const operand = readRedirectTarget();
      if (isHereString && operand !== null) hereStrings.set(segments[segments.length - 1], operand);
      continue;
    }
    if (ch === '>' ) {
      // `2>file` : the fd digit already landed in `word`; drop it when it is a bare fd number.
      if (word !== null && /^\d$/.test(word)) word = null; else pushWord();
      i += 1;
      if (text[i] === '(') continue; // process substitution
      if (text[i] === '&') {
        // `>&2`, `>&-` duplicate or close a descriptor; `>&file` sends both streams to the file.
        i += 1;
        const dup = /^[ \t]*(?:\d+-?|-)(?![^\s;|&<>()])/.exec(text.slice(i, i + 24));
        if (dup) { i += dup[0].length; continue; }
        const target = readRedirectTarget();
        if (target !== null) redirects.push(target);
        continue;
      }
      if (text[i] === '>' || text[i] === '|') i += 1;
      const target = readRedirectTarget();
      if (target !== null) redirects.push(target);
      continue;
    }
    word = (word ?? '') + ch; i += 1;
  }
  pushWord();
  function readRedirectTarget() {
    while (i < n && (text[i] === ' ' || text[i] === '\t')) i += 1;
    if (i >= n) return null;
    if (text[i] === "'" || text[i] === '"') return readQuoted(text[i]);
    let out = '';
    while (i < n && !/[\s;|&<>()]/.test(text[i])) {
      // `src/a\ b.js`: a backslash escapes the next char (space included) — same word.
      if (text[i] === '\\' && i + 1 < n && text[i + 1] !== '\n') { out += text[i + 1]; i += 2; continue; }
      out += text[i]; i += 1;
    }
    return out || null;
  }
  return { segments: segments.filter((s) => s.length), redirects, piped, hereStrings };
}

function isFlag(word) { return /^-/.test(word); }

export function stripLeading(words) { return words.slice(leadingEnd(words)); }

/** Index of the first word at or after `k` that is neither an assignment nor a wrapper with its options. */
export function leadingEnd(words, k = 0) {
  // Wrapper options that consume the NEXT word (`sudo -u bob tee f`, `env -u X cmd`, `nice -n 5 cmd`).
  const OPTION_ARG = { sudo: /^-[ughpCDRTU]$/, doas: /^-[uC]$/, env: /^-[uCS]$/, nice: /^-n$/, timeout: /^-[sk]$/, stdbuf: /^-[ioe]$/, ionice: /^-[cnp]$/, caffeinate: /^-[tw]$/ };
  while (k < words.length) {
    if (/^[A-Za-z_]\w*=/.test(words[k])) { k += 1; continue; }
    if (!WRAPPERS.has(words[k])) break;
    const wrapper = words[k++];
    while (k < words.length && isFlag(words[k]) && words[k] !== '--') {
      const flag = words[k++];
      if (OPTION_ARG[wrapper]?.test(flag)) k += 1;
    }
    if (wrapper === 'timeout' && k < words.length && words[k] !== '--') k += 1; // its DURATION word
  }
  return k;
}

function scriptWrites(script, ctx) {
  if (!WRITE_API.test(script)) return null;
  const literals = [...script.matchAll(/['"`]([^'"`\n]{1,200})['"`]/g)].map((m) => m[1])
    .filter((value) => /[\\/]/.test(value) || /\.[A-Za-z0-9]{1,6}$/.test(value));
  if (literals.length === 0) return { kind: 'script-write', target: null };
  const hit = literals.find((value) => isSourceTarget(value, ctx));
  return hit ? { kind: 'script-write', target: hit } : null;
}

/**
 * Returns the reliably identifiable source/test file mutations in a Bash command:
 * [{ kind: 'redirect'|'heredoc'|'tee'|'sed-inplace'|'copy'|'patch'|'script-write', target }].
 * Reads, test runs and writes to exempt paths yield []. Script FILES are not identifiable (see header).
 */
export function scanBashMutations(command, ctx = {}, depth = 0) {
  const raw = String(command ?? '');
  if (!raw.trim()) return [];
  const hits = [];
  const { text, bodies } = extractHeredocs(raw);
  const hasHeredoc = bodies.length > 0;
  const { segments, redirects } = tokenize(text);
  for (const target of redirects) {
    if (isSourceTarget(target, ctx)) hits.push({ kind: hasHeredoc ? 'heredoc' : 'redirect', target });
  }
  for (const rawWords of segments) {
    const words = stripLeading(rawWords);
    if (!words.length) continue;
    const cmd = path.basename(words[0]);
    const args = words.slice(1);
    const plain = args.filter((a) => !isFlag(a));
    if (cmd === 'tee') {
      for (const target of plain) if (isSourceTarget(target, ctx)) hits.push({ kind: 'tee', target });
    } else if (cmd === 'sed' || cmd === 'perl' || cmd === 'ruby') {
      const inPlace = args.some((a) => (cmd === 'sed' ? /^-[A-Za-z]*i|^--in-place/ : /^-[A-Za-z]*i/).test(a));
      if (inPlace) {
        const eIndex = args.findIndex((a) => a === '-e' || a === '-f');
        const files = args.filter((a, idx) => a !== '' && !isFlag(a) && !(eIndex >= 0 && idx === eIndex + 1)); // '' = BSD `sed -i ''` suffix
        const candidates = cmd === 'sed' && eIndex < 0 ? files.slice(1) : files;
        for (const target of candidates) if (isSourceTarget(target, ctx)) hits.push({ kind: 'sed-inplace', target });
      }
    } else if (cmd === 'cp' || cmd === 'mv' || cmd === 'install') {
      // `cp -t DIR a b` / `--target-directory=DIR`: the destination is the option's value, not the last word.
      const tIdx = args.findIndex((a) => a === '-t' || a.startsWith('--target-directory'));
      let dest = null;
      if (tIdx >= 0) dest = args[tIdx].includes('=') ? args[tIdx].split('=').slice(1).join('=') : args[tIdx + 1];
      if (dest) { if (isSourceTarget(dest, ctx)) hits.push({ kind: 'copy', target: dest }); }
      else if (plain.length >= 2 && isSourceTarget(plain[plain.length - 1], ctx)) hits.push({ kind: 'copy', target: plain[plain.length - 1] });
    } else if (cmd === 'patch' || (cmd === 'git' && /^(apply|am)$/.test(plain[0] || '') && !args.includes('--check') && !args.includes('--stat'))) {
      hits.push({ kind: 'patch', target: null });
    } else if (cmd === 'dd') {
      const of = args.find((a) => a.startsWith('of='));
      if (of && isSourceTarget(of.slice(3), ctx)) hits.push({ kind: 'copy', target: of.slice(3) });
    } else if (INTERPRETERS.test(cmd)) {
      const inline = [];
      args.forEach((a, idx) => { if (/^-(e|c|p)$/.test(a) && args[idx + 1] !== undefined) inline.push(args[idx + 1]); });
      const scripts = [...inline, ...(hasHeredoc && (plain.length === 0 || args.includes('-') || args.some((a) => /^-[A-Za-z]*$/.test(a))) ? bodies : [])];
      for (const script of scripts) {
        const found = scriptWrites(script, ctx);
        if (found) hits.push(found);
      }
    } else if (SHELLS.has(cmd) && depth < 2) {
      const cIndex = args.indexOf('-c');
      if (cIndex >= 0 && args[cIndex + 1] !== undefined) hits.push(...scanBashMutations(args[cIndex + 1], ctx, depth + 1));
    } else if (cmd === 'eval' && depth < 2) {
      hits.push(...scanBashMutations(args.join(' '), ctx, depth + 1));
    }
  }
  return hits;
}

// ─── Gate ───────────────────────────────────────────────────────────────────

async function evaluate(ctx) {
  const env = ctx.env || {};
  const payload = ctx.payload || {};
  const toolName = payload.tool_name;
  if (toolName !== 'Agent' && toolName !== 'Task' && toolName !== 'Bash') return PASS;
  // An explicit run-owned existing-only policy applies to ALL dispatches, including read-only
  // investigators. A runner may only add this restriction, never override a run-owned one;
  // planning-only sessions need it before a RUN cursor exists.
  const root = env.CLAUDE_PROJECT_DIR || ctx.projectRoot || process.cwd();
  let cursor = '';
  try { cursor = fs.readFileSync(path.join(root, 'docs/AI_HANDOFF/RUN.md'), 'utf8'); } catch (e) {
    if (e.code !== 'ENOENT') return { code: 2, stdout: '', stderr: 'Worktree dispatch policy unreadable; refusing all Agent/Task dispatches.\n' };
  }
  if (env.UKIT_WORKTREE_POLICY === 'existing-only' || /^Worktree-Policy:[ \t]*existing-only\b/m.test(cursor)) {
    const input = payload.tool_input || {};
    if (toolName === 'Bash' && /\bworktree\s+(?:add|remove|prune|move)\b/i.test(String(input.command || ''))) {
      return { code: 2, stdout: '', stderr: 'Worktree-Policy: existing-only — direct worktree mutation refused; task exceptions require allocate-task-worktree.mjs with a run-owned authorization and exclusive intent. Removal is not authorized.\n' };
    }
    const branches = [input, ...(Array.isArray(input.tasks) ? input.tasks : [])];
    if (branches.some((entry) => entry && Object.hasOwn(entry, 'isolation'))) {
      return { code: 2, stdout: '', stderr: 'Worktree-Policy: existing-only — isolation is forbidden before dispatch; omit isolation and use retained worktrees only.\n' };
    }
  }
  return PASS;
}

export async function runHook(ctx) {
  try {
    return await evaluate(ctx || {});
  } catch {
    return PASS; // an internal fault never wedges the session
  }
}
