// block-dangerous.mjs — C40 TASK-003 port of block-dangerous.sh into a
// dual-mode module (SPEC §FR-006, §8):
//
//   * `runHook(ctx)` — in-proc chain step. ctx = { payload, payloadText,
//     projectRoot, env, deadlineMs, signal } -> { code, stdout, stderr }.
//     Byte-identical verdicts to the .sh: dangerous pattern / unsafe rm verdict
//     -> identical permissionDecision JSON + `BLOCKED: <reason>` stderr; safe
//     command -> code 0 empty. Under the chain marker (UKIT_HOOK_CHAIN_RUNNER)
//     decisions are `ask` + code 2; on the direct host they are `deny` + code 0
//     (bypassPermissions auto-approves `ask` — TASK-223/probe verdict).
//   * `isDirectRun()` CLI mode — the .sh thin wrapper execs
//     `node block-dangerous.mjs` with the exact env contract the bash glue
//     produced (INPUT_FILE PROJECT_ROOT UKIT_HOOK_DEADLINE_MS
//     UKIT_SALVAGE_ACTIVE UKIT_SALVAGED_COMMAND).
//
// FAIL-CLOSED gate. The raw command and matched pattern are NEVER echoed —
// arguments and comments can carry secrets, and the pattern text itself
// restates the dangerous command. Truncated/degraded input salvages only a
// provably-complete tool_input.command via ukit/runtime/hook-field-salvage.mjs;
// anything else refuses `deny` — a partial command is never evaluated.

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { salvageField } from '../ukit/runtime/hook-field-salvage.mjs';
import { isTempGarbage, shellPath } from '../ukit/runtime/tmp-clean.mjs';

export const hookFailClosed = true;

// POSIX [[:space:]] exactly (grep -E semantics; JS \s also matches unicode).
const SP = '[\\t\\n\\v\\f\\r ]';

// --- byte-pinned verdicts ----------------------------------------------------
const REASON_DANGEROUS =
  'Dangerous command pattern detected; it could cause irreversible damage. UKit defers this to a human decision.';
const REASON_UNSAFE_TARGET =
  'Unsafe delete target detected; recursive force-delete could cause irreversible damage. UKit defers this to a human decision.';
const REASON_GENERIC_RM =
  'Recursive force-delete outside safe cleanup targets (dist/build/coverage/.next/.nuxt/.turbo/tmp/.cache/node_modules) is destructive. UKit defers this to a human decision.';
// Clearing the temp folder is wanted: say what works instead of only refusing.
const TEMP_HINT =
  ' Temp files: name one literal path inside the temp folder, or run `node .claude/ukit/runtime/tmp-clean.mjs rm <path>...` / `clean`.';
const REASON_SALVAGE_REFUSAL =
  'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound) and the command could not be recovered, so dangerous-command gate cannot prove it safe.';

const TIMEOUT_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit dangerous-command gate timed out before finishing its scan; blocked fail-closed rather than pass an uninspected payload."}\n',
  stderr:
    'BLOCKED: dangerous-command gate timed out; blocked fail-closed rather than pass an uninspected payload.\n',
};
const CRASH_REFUSAL = {
  code: 2,
  stdout:
    '{"systemMessage":"UKit dangerous-command gate crashed before finishing its scan; blocked fail-closed rather than pass an uninspected payload. Run `ukit install` if this repeats."}\n',
  stderr: 'BLOCKED: dangerous-command gate crashed; payload never inspected (fail-closed).\n',
};

// ukit_emit_permission_decision parity (hook-input.sh): the JSON shape is
// harness-agnostic, the exit code is not — direct host exits 0 (non-zero
// discards stdout), chain exits 2 (bridge parses stdout only on code 2).
// stderr always carries the BLOCKED line.
function emitDecision(decision, reason, env) {
  const inChain = Boolean(env.UKIT_HOOK_CHAIN_RUNNER);
  return {
    code: inChain ? 2 : 0,
    stdout:
      `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"${decision}",` +
      `"permissionDecisionReason":"${reason}"}}\n`,
    stderr: `BLOCKED: ${reason}\n`,
  };
}
const emitDangerous = (reason, env) =>
  emitDecision(env.UKIT_HOOK_CHAIN_RUNNER ? 'ask' : 'deny', reason, env);
const emitRefusal = (env) => emitDecision('deny', REASON_SALVAGE_REFUSAL, env);

// --- command extraction ------------------------------------------------------
// jq/node heredoc parity: tool_input.command string, else ''.
function extractCommand({ rawInput, env }) {
  if (env.UKIT_SALVAGE_ACTIVE === '1') {
    // TASK-003 degraded path: the wrapper already recovered a COMPLETE command —
    // skip normal extraction (the staged prefix would not parse anyway).
    return { command: env.UKIT_SALVAGED_COMMAND ?? '' };
  }
  try {
    const payload = JSON.parse(rawInput || '{}');
    const command = payload?.tool_input?.command;
    return { command: typeof command === 'string' ? command : '' };
  } catch {
    return { unparseable: true };
  }
}

// --- verbatim ports of the .sh scan semantics ---------------------------------
// CMD_HEAD=$(echo "$COMMAND" | sed -E 's/^[[:space:]]*//' | awk '{print $1}' | basename)
const SAFE_TEXT_HEADS = new Set(['grep', 'egrep', 'fgrep', 'rg', 'ag', 'awk', 'sed', 'echo', 'printf', 'cat']);
// `| $S` may be a shell as well: the name is not known.
const PIPE_TO_SHELL_RE = new RegExp(`\\|${SP}*(bash|sh|zsh|eval|xargs)(${SP}|$)|(?<!\\|)\\|&?${SP}*["']?\\$\\{?\\w`, 'm');

// `git -C dir <cmd>`, `git -c k=v <cmd>`, `git --no-pager <cmd>` run the same <cmd>.
const GIT_GLOBAL_OPTS_RE = /\bgit(?: (?:-[Cc] (?:"[^"]*"|'[^']*'|[^\s;&|]+)|--(?:git-dir|work-tree|namespace)[= ][^\s;&|]+|--no-pager|--no-optional-locks|--literal-pathspecs|--bare|-P))+(?= )/g;

// Backslash-newline joins two lines into one command before the shell reads words, but not inside a
// comment. When a `#` is around, the command is judged in each reading, so none can hide a line.
const CONTINUATION_RE = /(?<!\\)((?:\\\\)*)\\\n/g;

// Private-use character standing for a command opener that is only text.
const TEXT_OPENER = '\uE000';

// A substitution that only builds a path ($(pwd), $(dirname "$x")) reads nothing from the heredoc and hides no quote.
// So does plain arithmetic.
const ARITHMETIC = /\$\(\((?:[\w+*/%<>=. -]|\([\w+*/%<>=. -]*\))*\)\)/g;
const plainSubs = (text) => text.replace(ARITHMETIC, 'x').replace(/\$\((?:pwd|dirname|basename|date)(?![\w./-])(?:[\w./ -]|\$\w+(?!\w)|"\$\w+")*\)/g, 'x');

// Quoted-delimiter heredocs, found line by line: the opener is text[open..openEnd], the body starts at
// `from` and `end` is after the closing delimiter. The body starts after the whole line the shell reads:
// a backslash at its end adds the next one, which can hold the pipe that runs the body. Where that end
// is not certain (an open quote or bracket, a comment), nothing from there on counts as a body.
// An unquoted one is followed to its end as well, so nothing in its body is taken for an opener, but it is not listed.
const HEREDOC_OPEN = /(?<!<)<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1/g;
function closerLines(text) {
  const lines = new Map(); // delimiter -> starts of the lines that hold only it
  for (const m of text.matchAll(/^[ \t]*([A-Za-z_]\w*)[ \t]*$/gm)) {
    if (!lines.has(m[1])) lines.set(m[1], []);
    lines.get(m[1]).push([m.index, m.index + m[0].length]);
  }
  const next = new Map();
  return (word, from) => { // callers move forward only
    const list = lines.get(word) ?? [];
    let n = next.get(word) ?? 0;
    while (n < list.length && list[n][0] < from) n += 1;
    next.set(word, n);
    return list[n];
  };
}
// Read once from the left, as the shell does: a backslash means nothing inside single quotes. A substitution
// inside double quotes can hold quotes of its own, so that counts as open.
const CLOSED_PART = /\$'(?:\\[^]|[^'\\])*'|'[^']*'|"(?:\\[^]|[^"\\])*"|\\[^]|(?<=^|[ \t])#[^\n]*/g;
const SIMPLE_VAR = /\$\{(?:[^\s{}'"`$()\\]| (?!#))*\}/g;
const holdsMore = (part) => part[0] === '"' && (/\$\(|`/.test(plainSubs(part)) || part.lastIndexOf('${') > part.lastIndexOf('}'));
const endsOpen = (part) => /['"`(]|\$\{/.test(plainSubs(part).replace(CLOSED_PART, (m) => (holdsMore(m) ? '`' : ''))
  .replace(SIMPLE_VAR, '').replace(/\([^()]*\)/g, ''));
const continues = (text, eol) => {
  let k = eol;
  while (k > 0 && text[k - 1] === '\\') k -= 1;
  return (eol - k) % 2 === 1;
};
function quotedHeredocs(text) {
  const out = [];
  if (!text.includes('<<')) return out;
  const closer = closerLines(text);
  let carried = false; // a line left a quote open, so what looks quoted further on may not be
  for (let at = 0; at < text.length;) {
    let eol = text.indexOf('\n', at);
    if (eol < 0) break;
    const first = eol;
    while (eol >= 0 && continues(text, eol)) eol = text.indexOf('\n', eol + 1);
    if (eol < 0) break;
    const line = text.slice(at, eol);
    let found = null;
    let after = eol;
    carried ||= line.includes('${') && line.replace(SIMPLE_VAR, '').includes('${'); // quotes and `#` in it follow other rules
    if (line.includes('<<')) {
      if (eol > first && /(?:^|[\s;&|(])#/.test(line)) return out; // a comment does not go on in the next line
      const parts = line.matchAll(CLOSED_PART);
      let part = parts.next().value;
      let from = 0; // where the next body starts; 0 until the first real opener
      for (const m of line.matchAll(HEREDOC_OPEN)) {
        while (part && part.index + part[0].length <= m.index) part = parts.next().value;
        if (part && part.index <= m.index) { // only quoted, escaped or commented out
          if (carried || holdsMore(part[0])) return out;
          continue;
        }
        if (!from) { // once per line: what follows the first opener holds the others too
          const rest = line.slice(m.index + m[0].length);
          if (line.slice(0, m.index).replace(/(?<!\()\(\((?:[^()]|\([^()]*\))*\)\)/g, '').includes('((')) return out; // `$((1<<n))` shifts
          if (endsOpen(rest) || (rest.includes('#') && endsOpen(line.slice(0, m.index)))) return out;
          from = eol + 1;
        }
        const close = closer(m[2], from);
        if (!close) continue;
        if (m[1] && !found) found = { lineStart: at, open: at + m.index, openEnd: at + m.index + m[0].length, from, end: close[1] };
        from = close[1] + 1;
        after = close[1];
      }
    }
    carried ||= /['"]/.test(line) && /['"]/.test(line.replace(CLOSED_PART, ''));
    if (found) out.push(found);
    const nl = text.indexOf('\n', after);
    if (nl < 0) break;
    at = nl + 1;
  }
  return out;
}

// Quote-aware walk: split on unquoted command separators; optionally drop `#` comments.
function walkShell(text, { dropComments = false } = {}) {
  const parts = [];
  let part = { text: '', spans: [] };
  let quote = '';
  let open = 0;
  const confusing = text.search(/\$[('"]|`/);
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '\\' && quote !== "'") {
      part.text += c + (text[i + 1] ?? '');
      i += 1;
      continue;
    }
    if (quote) {
      part.text += c;
      if (c === quote.at(-1)) {
        part.spans.push([open, part.text.length]);
        quote = '';
      }
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c === "'" && text[i - 1] === '$' ? "$'" : c; // `$'…'` takes backslash escapes
      open = part.text.length;
    } else if (c === '#' && (i === 0 || /[ \t\n;&|(]/.test(text[i - 1]))) {
      // A quote or separator inside a comment is not one. It is only dropped when nothing before
      // it can have confused the quote tracking.
      const eol = text.indexOf('\n', i);
      const end = eol < 0 ? text.length : eol;
      if (!dropComments || (confusing >= 0 && confusing < i)) part.text += text.slice(i, end);
      i = end - 1;
      continue;
    } else if (';&|\n'.includes(c)) {
      parts.push(part, { text: c, spans: [], separator: true });
      part = { text: '', spans: [] };
      continue;
    }
    part.text += c;
  }
  parts.push(part);
  return parts;
}

// Which text can run what it is given. A text tool that can start a command is not a pure one.
const SHELL_WORDS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'eval', 'xargs', 'parallel', 'ssh']);
const INPUT_RUNNERS = new Set([...SHELL_WORDS, 'source', '.', 'at', 'batch', 'crontab', 'su', 'doas']);
const TEXT_SINKS = new Set([...SAFE_TEXT_HEADS, 'tee', 'head', 'tail', 'wc', 'sort', 'uniq', 'less', 'cut', 'tr', 'jq']);
const INTERPRETER_RE = /^(?:python[\d.]*|node|perl|ruby|php|deno|bun)$/;
const ANY_SHELL_RE = /(?:^|[^\w.-])(?:bash|sh|zsh|dash|ksh|fish|eval|xargs|parallel|ssh|source)(?![\w.-])/;
const REDIRECT_TARGET = /'[^']*'|"[^"]*"|\\[^]|>>?[ \t]*[^\s;&|()<>'"]+/g; // or a quoted part, which is kept
const VARIABLE_WORD_RE = /^["']*\$\{?\w+\}?["']*$/; // `$S`, `"${SHELL}"`: any command, so also a shell
function toolStartsCommands(head, seg) {
  if (seg.includes('>(') && ANY_SHELL_RE.test(seg)) return true;
  if (head === 'awk') return /\bsystem[\s\\]*\(|@ ?\w+ ?\(|\bgetline\b|\| ?&? ?"|" ?\|/.test(seg);
  if (head === 'sed') return /['";{}\d$/!,] ?e +\S|\/[gpiImM\d]*e[gpiImM\d]*(?:['"\s;}]|$)/.test(seg.replace(REDIRECT_TARGET, (m) => (m[0] === '>' ? '' : m)));
  if (head === 'sort') return / ['"]?--co/.test(seg);
  if (head === 'rg' || head === 'ag') return / --(?:pre|hostname-bin|pager)[= ]/.test(seg);
  return false;
}
// What stands before the command itself: a condition word, or another user's name with its options.
const LEAD_RE = /^\s*(?:(?:if|elif|while|until)\s+|(?:sudo|doas)(?:\s+-[a-zA-Z]*[ugCDhpRrTtU]\s+(?!-)\S+|\s+-\S+)*\s+(?=[\w./])|env\s+(?:-u\s+(?!-)\S+\s+)+)+/;
// Does a command at the receiving end of a pipe run what it reads?
function runsItsInput(seg, wholeHasShell) {
  if (/^\s*(?:[({]|(?:while|until|for|if|case)\s)/.test(seg)) return wholeHasShell;
  const words = unwrapCommand(seg.replace(LEAD_RE, ''));
  const head = normalizeExecWord(words[0] || '');
  if (INPUT_RUNNERS.has(head) || VARIABLE_WORD_RE.test(words[0] || '')) return true;
  if (INTERPRETER_RE.test(head)) return !words.slice(1).some((w) => !w.startsWith('-') || /^-[ce]/.test(w));
  if (toolStartsCommands(head, seg)) return true;
  if (head === 'sed') return words.slice(1).some((w) => /^['"]?\d*e['"]?$/.test(w));
  return !TEXT_SINKS.has(head) && words.some((w) => SHELL_WORDS.has(normalizeExecWord(w)));
}
// Follows a command from heredoc to heredoc and tells whether the opener sits in a substitution whose text a shell is
// given to run: `bash -c "$(cd x && cat <<'EOF'`. Positions must be asked in rising order; bodies are skipped.
const PLAIN_SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish']);
// The git commands that run a text they are given. Read word by word: one pattern for it all can take minutes.
const RUNS_TEXT_HINT_RE = /\b(?:foreach|rebase|bisect|filter-branch|difftool|su|doas)\b/;
function gitRunsText(words) {
  let i = 1;
  const pass = () => { // one word of the shell, which may hold blanks in quotes
    let quote = '';
    do {
      for (const c of words[i] ?? '') if (c === quote) quote = ''; else if (!quote && (c === '"' || c === "'")) quote = c;
      i += 1;
    } while (quote && i < words.length);
  };
  while (words[i]?.startsWith('-')) {
    if (/^(?:-[Cc]|--(?:git-dir|work-tree|namespace|config-env))$/.test(words[i])) i += 1;
    pass();
  }
  const rest = words.slice(i + 1);
  switch (words[i]) {
    case 'filter-branch': return true;
    case 'bisect': return rest[0] === 'run' && (/^["']?$/.test(rest.slice(1).join(' ')) || runsSubstitution(rest.slice(1).join(' '), '$('));
    case 'submodule': return rest.includes('foreach');
    case 'rebase': return rest.some((w) => /^(?:-[a-zA-Z]*x|--exec(?![\w-]))/.test(w));
    case 'difftool': return rest.some((w) => /^(?:-[a-zA-Z]*x|--extcmd(?![\w-]))/.test(w));
    default: return false;
  }
}
// A shell with `-c` as one of its own options, whatever letters stand around the c.
function shellTakesText(seg) {
  let own = false; // among the options right after a shell's name
  let value = false; // the word after `-o` names a setting
  return seg.trim().split(/\s+/).some((w) => {
    if (own && /^-[a-zA-Z]+(?=['"]|$)/.exec(w)?.[0].includes('c')) return true;
    own = PLAIN_SHELLS.has(normalizeExecWord(w)) || (own && (value || /^[-+]/.test(w)));
    value = own && !value && /^[-+][a-zA-Z]*[oO]$/.test(w);
    return false;
  });
}
function runsSubstitution(seg, opener) {
  const words = unwrapCommand(seg.replace(LEAD_RE, ''));
  const head = normalizeExecWord(words[0] || '');
  if (head === 'git') return gitRunsText(words);
  if (TEXT_SINKS.has(head) || head === 'gh' || head === 'glab') return false;
  if (VARIABLE_WORD_RE.test(words[0] || '')) return true;
  const runner = INPUT_RUNNERS.has(head) ? head : words.map(normalizeExecWord).find((w) => SHELL_WORDS.has(w));
  if (!runner) return false;
  return !PLAIN_SHELLS.has(runner) || opener === '<(' || /<<<|\s['"]?-[a-zA-Z]*c[BCEHPTefilmopsuvx]*(?=['"\s]|$)/.test(seg) || shellTakesText(seg); // `bash x.sh "$(…)"` only passes it on
}
const onlyTakesText = (seg) => {
  const head = normalizeExecWord(unwrapCommand(seg.replace(LEAD_RE, ''))[0] || '');
  return TEXT_SINKS.has(head) || ['git', 'gh', 'glab'].includes(head);
};
function substitutionFollower(text, trackCases) {
  const stack = [{ close: '', runs: false, dq: false, from: 0, cases: 0 }];
  const caseWord = /case\s+(?:"[^"\n]*"|'[^'\n]*'|\$\([^()\n]*\)|[^\s;&|()]+)\s+in(?=\s)|esac(?![\w-])/y;
  // Only a word that starts a command opens or ends a case; in `echo case a in b` it is text.
  const startsCommand = (f, at) => at - f.from <= 200
    && /^\s*(?:(?:then|do|else|elif|if|while|until|!|[{}]|fi|done|[\w-]+\s*\(\))\s+)*$/.test(text.slice(f.from, at));
  let i = 0;
  // Past the first words of a command the last answer stands until a shell or its option appears, so many substitutions
  // in one command stay cheap. Of a very long command the first words (what it is) and the last ones are looked at.
  const handedToShell = (f, opener) => {
    const since = f.asked === f.from + opener ? text.slice(f.askedAt, i) : null;
    if (since === null || i - f.from <= 500 || ANY_SHELL_RE.test(since) || /\s(?:foreach|run|filter-branch|--exec|-[a-zA-Z]*x|--extcmd)[\s=]|<<<|\s['"]?-[a-zA-Z]*c/.test(since)) {
      const long = i - f.from > 3000;
      const seg = long ? `${text.slice(f.from, f.from + 2000)} ${text.slice(i - 1000, i)}` : text.slice(f.from, i);
      f.answer = runsSubstitution(seg, opener);
      if (long && !f.answer) { // a shell named in the part left out, unless the command only takes text
        f.middle ||= ANY_SHELL_RE.test(text.slice(Math.max(f.from + 1900, f.looked ?? 0), i - 900));
        f.looked = i - 1000;
        f.answer = f.middle && !onlyTakesText(seg);
      }
      f.asked = f.from + opener;
    }
    f.askedAt = i;
    return f.answer;
  };
  return (open, bodyEnd) => {
    while (i < open) {
      const f = stack.at(-1);
      const c = text[i];
      const two = c + (text[i + 1] ?? '');
      if (c === '\\') i += 1;
      else if (c === '"') f.dq = !f.dq;
      else if (c === '`' && f.close === '`') stack.pop();
      else if (c === '`' || two === '$(' || (!f.dq && (c === '(' || two === '<('))) {
        const opener = c === '`' || c === '(' ? c : two;
        // A plain group belongs to what is around it; a substitution is handed to the command it stands in.
        stack.push({ close: c === '`' ? '`' : ')', runs: f.runs || (c !== '(' && handedToShell(f, opener)), dq: false, from: i + opener.length, cases: 0, group: c === '(' });
        i += opener.length - 1;
      } else if (f.dq) { /* text of the word */ }
      else if (c === ')' && (f.close === ')' || f.cases)) {
        if (!f.cases) stack.pop(); // in `case x in a)` it ends a pattern, and `(a)` is one too
        if ((f.cases || f.group) && stack.at(-1).cases) stack.at(-1).from = i + 1;
      }
      else if (trackCases && (two === 'ca' || two === 'es') && (i === 0 || /[\s;&|()]/.test(text[i - 1])) && startsCommand(f, i)) {
        caseWord.lastIndex = i;
        const word = caseWord.exec(text)?.[0];
        if (word === 'esac') f.cases = Math.max(0, f.cases - 1);
        else if (word) { f.cases += 1; i += word.length - 1; f.from = i + 1; }
      }
      else if (c === "'") { const end = text.indexOf("'", i + 1); i = end < 0 || end > open ? i : end; }
      else if (c === '#' && (i === 0 || /[\s;&|(]/.test(text[i - 1]))) { const eol = text.indexOf('\n', i); i = eol < 0 ? open : eol - 1; }
      else if (';&|\n'.includes(c) && !(c === '&' && (/[<>]/.test(text[i - 1] ?? '') || text[i + 1] === '>'))) f.from = i + 1; // `2>&1` and `&>` end no command
      i += 1;
    }
    i = Math.max(i, bodyEnd);
    return stack.at(-1).runs;
  };
}
// A `case` without its `esac` (or in a text) would keep a substitution open, so the text is also read without looking
// at cases, and either answer counts: following cases can only add refusals.
function handedToRunner(text) {
  const readings = [substitutionFollower(text, true), substitutionFollower(text, false)];
  return (open, bodyEnd) => readings.map((follow) => follow(open, bodyEnd)).includes(true); // both must move on
}
// For parts split at separators: does the output of part i reach something that runs it?
function reachesRunner(parts, wholeHasShell) {
  const out = new Array(parts.length).fill(false);
  let later = false; // a runner further down the current pipeline
  let sep = '';
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const { text, separator } = parts[i];
    if (separator) { sep = text + sep; continue; }
    if (!text.trim() && sep) continue; // `||`, `|&` and a line break after `|` come as two separators
    if (!/^\|(?!\|)/.test(sep)) later = false;
    out[i] = later;
    later ||= runsItsInput(text, wholeHasShell);
    sep = '';
  }
  return out;
}

// Quoted words handed to a pure text tool are data. Only that tool's own segment is scrubbed, and a
// double-quoted word holding a substitution still runs, so it stays.
const cutOff = (span) => span[0] === '"' && span.includes('$(') && span.replace(/\([^()]*\)/g, '').includes('(');
const pipelineFrom = (parts, i) => {
  let out = parts[i].text;
  for (let k = i + 1; parts[k]?.text === '|' && parts[k + 1] && !parts[k + 1].separator; k += 2) out += `|${parts[k + 1].text}`;
  return out;
};
function scrubTextQuotes(text, run = null) {
  const parts = walkShell(text);
  const toRunner = reachesRunner(parts, ANY_SHELL_RE.test(text));
  let tick = false; // a backtick, or a substitution cut off by a quote inside it: a later quote over several lines may be none
  return parts.map((part, i) => {
    let ticked = tick;
    tick ||= part.text.includes('`') || part.spans.some(([a, b]) => cutOff(part.text.slice(a, b)));
    if (part.separator || !part.spans.length || toRunner[i] || (run && feedsRun(run, pipelineFrom(parts, i)))) return part.text;
    const head = normalizeExecWord(/\S*/.exec(part.text.trimStart())[0]);
    if (!(SAFE_TEXT_HEADS.has(head) || takesMessage(part.text)) || toolStartsCommands(head, part.text)) return part.text;
    let out = '';
    let last = 0;
    for (const [from, to] of part.spans) {
      const span = part.text.slice(from, to);
      const sure = !ticked;
      ticked ||= cutOff(span);
      if ((span[0] === '"' && /\$\(|`/.test(span.replace(/\\[^]/g, ''))) || (span.includes('\n') && (!sure || part.text.lastIndexOf('`', from) >= 0))) continue;
      out += `${part.text.slice(last, from)}${span[0]}Q${span[0]}`;
      last = to;
    }
    return out + part.text.slice(last);
  }).join('');
}

// Commands whose quoted arguments and heredoc input are only text. `git`/`gh` can run text too
// (aliases, --exec, submodule foreach), so just the message and search commands count.
const TEXT_GIT_RE = /^git(?: -C (?:"[^"]*"|'[^']*'|\S+)| --no-pager)*(?: (?:commit|tag|log|notes|stash|merge|show|shortlog|diff)(?!\S)| grep(?!\S)(?!.* (?:-O|--open-files)))/;
const TEXT_GH_RE = /^(?:gh|glab) (?!alias|codespace|cs |extension|ext )/;
// The text with each whole quote replaced, or '' when anything in it could run: a substitution, a backtick,
// a quote this simple reading cannot close, `$'…'`, a comment.
const inertWords = (text) => {
  const bare = text.replace(/\\[^]|'[^']*'|"(?:[^"\\`$]|\\[^]|\$(?!\())*"/g, '\0');
  return /["'`#]|\$[(\0]|[<>]\(/.test(bare) ? '' : bare;
};
// `git commit -m …` and `gh pr create --body …`: their quoted words are a message. Commands that print a text
// back (`git tag -l --format`, `gh pr list --template`, `--dry-run`) are not in the list: that output can be run.
// A variable or `-c` setting may stand before it when it cannot name a program (an editor would open the message).
const PLAIN_NAME = '(?!GIT_(?!AUTHOR_|COMMITTER_)|PS\\d|IFS|\\w*(?:EDITOR|PAGER|VISUAL|PATH|HOME|SHELL|ENV|CONFIG|XDG|LD_|EXEC|ASKPASS|SSH|CMD|COMMAND|BROWSER|BASH))[A-Za-z_]\\w*';
const MESSAGE_RE = new RegExp(`^\\s*(?:${PLAIN_NAME}=[^\\s$]*\\s+)*(?:git(?:\\s+-C\\s+\\S+|\\s+--no-pager|\\s+-c\\s+(?:user|color|advice|i18n)\\.\\w+=[^\\s$]*|\\s+-c\\s+(?:commit|tag)\\.gpgsign=\\w+)*\\s+(?:commit|merge|(tag)|stash\\s+(?:push|save)|notes\\s+(?:add|append))(?!\\S)|(gh|glab)\\s+(?:pr|mr|issue|release)\\s+(?:create|new|comment|note|edit|update|review|merge|close|reopen)\\s)`, 's');
// The words of a command as it receives them, without their quotes.
const shellWords = (text) => (text.match(/(?:\\[^]|'[^']*'|"(?:[^"\\]|\\[^])*"|[^\s\\'"]+|['"\\])+/g) ?? [])
  .map((w) => w.replace(/\\([^])|'([^']*)'|"((?:[^"\\]|\\[^])*)"/g, (m, a, b, c) => a ?? b ?? c));
const takesMessage = (seg) => {
  const m = MESSAGE_RE.exec(inertWords(seg));
  if (!m) return false;
  const prints = m[1] ? /^(?:-[a-z]*l|--(?:l|fo(?!rce$)))/ : m[2] ? /^--dry-run/ : null;
  return !prints || !shellWords(seg).some((w) => prints.test(w));
};
const sudoless = (seg) => seg.replace(/^\s*(?:sudo|doas)(?: -n| -u [\w-]+)* (?=\w)/, '');

// Files the command writes and then runs: `cat > f.sh … ; bash f.sh`. What is written there is not only text.
const WRITES_RE = /(?:>[>|]?|&>>?) ?("[^"\n]*"|'[^'\n]*'|[^\s;&|()<>"']+)|\btee((?: +[^\s;&|()<>]+)+)/g;
const fileNames = (text) => text.split(/[\s"'\\()<>`{}=]+/).filter(Boolean).map((w) => basename(w)).filter(Boolean);
const writtenNames = (text) => [...text.matchAll(WRITES_RE)].flatMap((m) => fileNames(m[1] ?? m[2])).filter((n) => !/^(?:-.*|null|\d)$/.test(n));
function filesRun(text) { // null when nothing written is run
  const written = new Set(writtenNames(text));
  if (!written.size) return null;
  let all = false; // which one is not known
  const names = new Set();
  const segs = text.replace(/<<-? ?["']?\w+["']?/g, '').split(/[;&|\n]+/); // a delimiter is no file
  for (let k = segs.length - 1; k >= 0; k -= 1) {
    const words = unwrapCommand(segs[k].replace(LEAD_RE, ''));
    const raw = words[0] ?? '';
    const head = normalizeExecWord(raw);
    const mentioned = fileNames(segs[k]);
    if (VARIABLE_WORD_RE.test(raw)) all = true;
    else if (INPUT_RUNNERS.has(head)) {
      const script = shellTakesText(segs[k]); // its variables are not the names of files to run
      for (const n of mentioned) if (!/[$*?[]/.test(n)) names.add(n); else all ||= !script && n !== '$';
    } else if (written.has(head) && !TEXT_SINKS.has(head)) names.add(head);
    else if ((/^(?:cp|mv|ln|install|rsync)$/.test(head) || segs[k].includes('>')) && mentioned.some((n) => names.has(n))) {
      for (const n of mentioned) names.add(n); // a copy that is run is the file itself
    }
  }
  all ||= names.size > 0 && [...written].some((n) => /[$*?[]/.test(n));
  if (!all && ![...written].some((n) => names.has(n))) return null;
  return { all, names, grouped: /(?:[)}]|\b(?:done|fi|esac)) ?\d?(?:>|&>|\|)|\b(?:eval|(?:ba|z)?sh) [^\n;&|]*>|\bexec\b/.test(text) };
}
const feedsRun = (run, line) => {
  if (!run) return false;
  const names = writtenNames(line);
  return names.length ? run.all || names.some((n) => run.names.has(n)) : run.grouped;
};
function textRole(seg, wholeHasShell) {
  const flat = unwrapCommand(seg.replace(/[^\S\n]+/g, ' ')).join(' ');
  if (/^[A-Za-z_]\w*=/.test(flat)) return wholeHasShell ? '' : 'code';
  const head = normalizeExecWord(/^\S*/.exec(flat)[0]);
  if (head === 'tee' || SAFE_TEXT_HEADS.has(head)) return toolStartsCommands(head, seg) ? '' : 'text';
  if (TEXT_GIT_RE.test(flat) || TEXT_GH_RE.test(flat)) return seg.includes('>(') ? '' : 'text';
  return INTERPRETER_RE.test(head) ? 'code' : '';
}

/**
 * Tell text apart from what the shell runs: single quotes, quoted heredocs, escaped characters and
 * plain double-quoted text are inert; a substitution in double quotes or in an unquoted heredoc is not.
 * Returns null when the text cannot be followed for sure, and then nothing counts as inert.
 * mark: 0 runs, 1 inert, 2 comment, 3 a line break joined by a backslash; owner: the command it belongs to.
 */
function lexShell(text) {
  const mark = new Uint8Array(text.length);
  const owner = new Int32Array(text.length);
  const cmds = [];
  const startedShell = ANY_SHELL_RE.test(text);
  let sawCase = false;
  const begin = (start, parent, piped) => {
    if (/^\s*(?:(?:do|then|else|elif|if|while|until|!|\{)\s+)*case\s/.test(text.slice(start, start + 60))) sawCase = true;
    cmds.push({ start, end: text.length, parent, piped });
    return cmds.length - 1;
  };
  const code = (close, start, parent) => ({ mode: 'code', close, cmd: begin(start, parent, false), parent, heres: [] });
  const stack = [code('', 0, -1)];
  const closer = text.includes('<<') ? closerLines(text) : null;
  let ticks = 0;
  let pending = 0; // heredocs whose body has not started yet
  const pop = (i) => { const f = stack.pop(); cmds[f.cmd].end = i; if (f.close === '`') ticks -= 1; };
  // Take the heredoc bodies that start after the line break at i; returns the line break to go on from.
  const takeHeres = (f, i) => {
    while (f.heres.length) {
      const h = f.heres.shift();
      pending -= 1;
      const close = closer(h.word, i + 1);
      if (!close || close[1] - close[0] !== h.word.length) return -1; // open, or an indented delimiter
      if (!h.quoted) { stack.push({ mode: 'here', cmd: h.cmd, to: close[0], end: close[1] }); return i; }
      for (let k = i + 1; k < close[0] - 1; k += 1) { mark[k] = 1; owner[k] = h.cmd; }
      i = close[1];
    }
    return i;
  };
  // `a |& b` and a line break (or comment) after `|` still pipe into the next command
  const stillPiped = (f, i) => cmds[f.cmd].piped && /^\s*(?:#.*)?$/.test(text.slice(cmds[f.cmd].start, i));
  const newLine = (f, i, piped) => {
    const at = takeHeres(f, i);
    if (at < 0) return null;
    if (stack.at(-1) === f) f.cmd = begin(at + 1, f.parent, piped);
    else f.piped = piped;
    return at;
  };
  const startsWord = (i) => { // joined lines are no gap, an escaped blank is part of a word
    let k = i - 1;
    while (k >= 0 && mark[k] === 3) k -= 1;
    return k < 0 || (mark[k] !== 1 && /[ \t\n;&|(]/.test(text[k]));
  };
  for (let i = 0; i < text.length; i += 1) {
    if (stack.length > 40) return null;
    const f = stack.at(-1);
    if (f.mode === 'here' && i >= f.to) {
      if (i > f.to) return null;
      stack.pop();
      i = newLine(stack.at(-1), f.end, stack.at(-1).piped);
      if (i === null) return null;
      continue;
    }
    const c = text[i];
    owner[i] = f.cmd;
    if (c === '\n' && pending > (f.heres?.length ?? 0)) return null;
    if (c === '\\') {
      if (i + 1 >= text.length) break;
      if (ticks && '`$\\'.includes(text[i + 1])) return null; // read twice inside backticks
      owner[i + 1] = f.cmd;
      if (text[i + 1] === '\n') mark[i] = mark[i + 1] = 3;
      else { mark[i] = f.mode === 'code' ? 0 : 1; mark[i + 1] = 1; }
      i += 1;
    } else if (c === '$' && text[i + 1] === '{') {
      if (!/^\$\{[^\s"'`\\$(){}]*\}/.test(text.slice(i, i + 200))) return null; // quotes in it follow other rules
      if (f.mode !== 'code') mark[i] = 1;
    } else if (c === '$' && text[i + 1] === '(') {
      if (text[i + 2] === '(') return null; // arithmetic, where `<<` and `#` mean something else
      owner[i + 1] = f.cmd;
      stack.push(code(')', i + 2, f.cmd));
      i += 1;
    } else if (c === '`') {
      if (f.mode === 'code' && f.close === '`') { if (f.heres.length) return null; pop(i); }
      else if (ticks) return null;
      else { ticks += 1; stack.push(code('`', i + 1, f.cmd)); }
    } else if (f.mode === 'dq' && c === '"') stack.pop();
    else if (f.mode !== 'code') mark[i] = 1;
    else if (c === '"') stack.push({ mode: 'dq', cmd: f.cmd });
    else if (c === "'") {
      const ansi = text[i - 1] === '$' && mark[i - 1] !== 1;
      if (ansi && text[i - 2] === '$') return null;
      let k = i + 1;
      while (k < text.length && text[k] !== "'") {
        mark[k] = 1; owner[k] = f.cmd;
        if (ansi && text[k] === '\\' && k + 1 < text.length) { k += 1; mark[k] = 1; owner[k] = f.cmd; }
        k += 1;
      }
      if (k >= text.length || ((ticks || pending) && /[`\\\n]/.test(text.slice(i, k)))) return null;
      owner[k] = f.cmd;
      i = k;
    } else if (c === '#' && startsWord(i)) {
      const eol = text.indexOf('\n', i);
      const end = eol < 0 ? text.length : eol;
      if (ticks && text.slice(i, end).includes('`')) return null;
      mark.fill(2, i, end);
      i = end - 1;
    } else if (c === '<' && text[i + 1] === '<') {
      const m = text[i + 2] === '<' ? ['<<<'] : /^<<-?[ \t]*(?:(['"])([A-Za-z_]\w*)\1|\\?([A-Za-z_]\w*))/.exec(text.slice(i, i + 200));
      if (!m || (m.length > 1 && !/[\s;&|<>)]/.test(text[i + m[0].length] ?? ' '))) return null;
      if (m.length > 1) { f.heres.push({ word: m[2] ?? m[3], quoted: m[2] !== undefined || m[0].includes('\\'), cmd: f.cmd }); pending += 1; }
      i += m[0].length - 1;
    } else if (c === '(' && (text[i + 1] === '(' || (startedShell && /[<>]/.test(text[i - 1])))) return null; // `bash <(cat …)` runs what it is given
    else if (c === '(') stack.push(code(')', i + 1, f.parent));
    else if (c === ')') {
      if (f.close === ')') {
        // "case x in a)" would close it too early; a `#` right after it may start a comment
        if (sawCase || f.heres.length || text[i + 1] === '#') return null;
        pop(i);
      }
    } else if (';&|\n'.includes(c)) {
      cmds[f.cmd].end = i;
      const piped = c === '|' ? text[i - 1] !== '|' && text[i + 1] !== '|' : c !== ';' && stillPiped(f, i);
      if (c === '\n') { i = newLine(f, i, piped); if (i === null) return null; }
      else f.cmd = begin(i + 1, f.parent, piped);
    }
  }
  return stack.length > 1 ? null : { mark, owner, cmds };
}

// Indexes of a "(" (also of "$(") or backtick whose first word is the delete command, bare or with a path.
function deleteOpeners(text) {
  const out = [];
  let blank = text.length; // the first blank after i
  for (let i = text.length - 1; i >= 0; i -= 1) {
    const c = text[i];
    if ((c === '(' || c === '`') && text[blank] === ' ') {
      const from = i + 1;
      const to = blank === from ? wordEnd(text, from + 1) : blank;
      const word = to - from;
      if (text.slice(to - 2, to) === 'rm' && word >= 2) {
        const start = blank === from ? from + 1 : from;
        if (start === to - 2 || text[to - 3] === '/' || (start === to - 3 && text[start] === '\\')) out.push(i);
      }
    }
    if (c === ' ' || c === '\n') blank = i;
  }
  return out.reverse();
}
// Only for the one word after a blank; nested openers in it are capped by the blank before it.
function wordEnd(text, from) {
  const m = /[ \n]/g;
  m.lastIndex = from;
  const at = m.exec(text)?.index ?? -1;
  return at > 0 && text[at] === ' ' ? at : 0;
}

/**
 * Same-length views of the command. text: a bracket or backtick that is only text starts no delete, so
 * it is taken out of play. code: everything that is only text is blanked. joined: both, with exactly the
 * line breaks joined that the shell joins; null when that is unknown.
 */
function separateText(command, run = null) {
  const plain = { text: command, code: command, joined: null };
  if (!/[`'"#\\]|<</.test(command)) return plain;
  const lexed = lexShell(command);
  if (!lexed) return plain;
  const { mark, owner, cmds } = lexed;
  const segs = cmds.map((c) => command.slice(c.start, c.end));
  const hasRunner = segs.some((seg) => INPUT_RUNNERS.has(normalizeExecWord(unwrapCommand(seg.slice(0, 200))[0] || '')));
  // text written to a file that this command runs is no text either
  const piped = (run && segs.some((seg) => feedsRun(run, seg))) || segs.some((seg, i) => cmds[i].piped && runsItsInput(seg, hasRunner));
  const roles = [];
  cmds.forEach((c, i) => { // a parent always comes first
    const own = piped ? '' : textRole(segs[i], hasRunner);
    const up = c.parent < 0 ? 'text' : roles[c.parent];
    roles.push(!own || !up ? '' : own === 'text' && up === 'text' ? 'text' : 'code');
  });
  const text = command.split('');
  for (const at of deleteOpeners(command)) if (mark[at] === 2 || (mark[at] === 1 && roles[owner[at]])) text[at] = TEXT_OPENER;
  // nor does a `sudo rm` line in a message run as the delete it names
  for (const m of command.matchAll(/(?<=^|[;&|\n] ?)[^\s;&|](?=\S* [^;&|\n]*\brm )/g)) {
    if (mark[m.index] === 1 && roles[owner[m.index]] && !/^\S*\brm /.test(command.slice(m.index, m.index + 200))) text[m.index] = TEXT_OPENER;
  }
  const code = text.map((c, i) => (mark[i] === 2 || (mark[i] === 1 && roles[owner[i]] === 'text') ? 'Q' : c));
  const join = (chars) => chars.map((c, i) => (mark[i] === 3 ? '' : c === '\\' && command[i + 1] === '\n' ? ' ' : c)).join('');
  return { text: text.join(''), code: code.join(''), joined: { text: join(text), code: join(code) } };
}

// A `)` (or the closing backtick) the segment did not open ends a subshell or substitution: the
// words after it are not arguments of the command inside, but may still run.
function splitAtCloser(segment, opener) {
  const out = [];
  let from = 0;
  let depth = 0;
  let quote = '';
  let tick = opener === '`';
  for (let i = 0; i < segment.length; i += 1) {
    const c = segment[i];
    if (c === '\\' && quote !== "'") { i += 1; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (tick && c === '`') { out.push(segment.slice(from, i), segment.slice(i + 1)); return out; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth += 1;
    else if (c === ')') {
      if (depth) depth -= 1;
      else { out.push(segment.slice(from, i)); from = i + 1; tick = false; }
    }
  }
  out.push(segment.slice(from));
  return out;
}

// Words that run the command that follows them.
const PREFIX_WORDS = new Set(['then', 'do', 'else', '!', '{', 'sudo', 'nohup', 'time', 'command', 'builtin', 'exec', 'env', 'nice', 'timeout']);
function unwrapCommand(segment) {
  const words = segment.trim().split(/\s+/).filter(Boolean);
  let wrapped = false;
  let n = 0;
  for (; n < words.length; n += 1) {
    words[n] = words[n].replace(/^(?:\$?\(|`)+/, '');
    const w = words[n];
    if (!w || /^[A-Za-z_]\w*=[^$`(]*$/.test(w)) continue;
    if (PREFIX_WORDS.has(w)) wrapped = true;
    else if (!(wrapped && /^(?:-\S*|\d+[smhd]?)$/.test(w))) break;
  }
  return words.slice(n);
}

// DANGEROUS_PATTERNS — grep -E semantics preserved. Verified against BSD/GNU
// grep: the fork-bomb entry's `{` is an invalid interval, so it (and every
// other entry) is a literal substring except the three that carry real ERE.
const DANGEROUS_LITERALS = [
  'rm -rf /',
  'rm -rf ~',
  'git push --force',
  'git push -f',
  'git reset --hard',
  // `-fdn` is a dry run in a combined flag: the segment checks decide it (preview or not).
  /git clean -fd(?![dfiqxX]*n)(?! -)/,
  '> /dev/sda',
  'mkfs.',
  ':(){ :|:& };:',
  'dd if=/dev/',
];
// The rest of a command segment from the first `lead` on. One start per segment keeps every check linear.
const after = (seg, lead) => { const at = seg.search(lead); return at < 0 ? '' : seg.slice(at).replace(lead, ''); };
const FORCE_WORD = '-(?=[a-zA-Z]*f)[a-zA-Z]+';
const WORD_ENDS = '(?:[\\s;&|)`]|$)'; // `$(… -f)` and `… -f; ls` end the switch too
const CODE_WORD_ENDS = '(?:[\\s;&|)`"\'<>]|$)'; // where text is blanked, so does the quote of `sh -c '… -f'`
// `clean -n -ffdx` and `push --dry-run` only list. The switch comes first and plain words follow, so it is no other option's value
// and nothing else can run in the segment.
const PREVIEW_RE = /^(?: -[dfiqxX]+)* (?:-[dfiqxX]*n[a-zA-Z]*|--dry-run)(?= |$|[;&|\n])(?!.* --no-d)(?: [\w@%+:.,~/=-]+)* ?[;&|\n]?$/;
const acts = (rest) => (PREVIEW_RE.test(rest) ? '' : rest);
// Checked everywhere, also inside quoted text. Input: one segment with its separator, blank runs collapsed.
function dangerousAnywhere(seg, ends = WORD_ENDS) {
  // "rm -rf \.?\.([[:space:]]|$)" — rm -rf . / rm -rf .. (+ trailing ws/EOL)
  if (/rm -rf \.?\.(?:\s|$)/.test(seg)) return true;
  // every other check below needs `git `; a command can have very many segments
  if (!seg.includes('git ')) return false;
  // git clean with any flag cluster/order containing f (-df, -xdf, -f -d, --force)
  if (new RegExp(`^.* (?:${FORCE_WORD}|--force)${ends}`).test(acts(after(seg, /git clean(?=\s)/)))) return true;
  // git reset with --hard after the commit (`git reset HEAD~1 --hard`): the literal list only knows the adjacent order
  if (new RegExp(`^.* --hard${ends}`).test(after(seg, /git reset(?=\s)/))) return true;
  // git push with -f/--force/+refspec anywhere: in a cluster (`-uf`), after the remote/branch, a quoted `"+main"`
  if (new RegExp(`^.* (?:(?:${FORCE_WORD}|--force[a-z-]*)${ends}|["']?\\+\\S)`).test(acts(after(seg, /git push(?=\s)/)))) return true;
  return /git (?:checkout(?: --)?|restore) \.(?:\*|\/\*?)?(?=$|[\s;&|)"'`])/.test(seg);
}

// The whole tree, or a folder above it: `.`, `./`, `../..`, `./*`, `:/`. A path that merely starts
// with a dot (`.gitignore`, `../b/x.js`) is one file.
function isWholeTree(raw) {
  const word = raw.replace(/["'\\]/g, '');
  if (/^(?::\/\.?\*?|:\(top\)\.?|\.\.?\*)$/.test(word)) return true;
  if (!word || word.startsWith('/') || !/^[^\s*]*\*{0,2}$/.test(word)) return false;
  const plain = word.replace(/(?<=\/)\*{1,2}$/, '');
  return Boolean(plain) && /^(?:\.\.?\/?)+$/.test(path.posix.normalize(plain));
}
function discardsTree(rest, restore) {
  const words = rest.trim().split(/\s+/);
  let whole = false;
  let staged = false;
  let worktree = false;
  for (let i = 0; i < words.length; i += 1) {
    const w = words[i];
    if (w.startsWith('#')) break;
    if (restore && (w === '-s' || w === '--source')) i += 1;
    else if (/^-[a-zA-Z]/.test(w)) {
      const flags = w.split('s')[0];
      staged ||= flags.includes('S');
      worktree ||= flags.includes('W');
    } else if (w === '--staged') staged = true;
    else if (w === '--worktree') worktree = true;
    else whole ||= isWholeTree(w);
  }
  // --staged alone only unstages; with --worktree (or without --staged) the files are overwritten
  return whole && !(restore && staged && !worktree);
}
// `git checkout -f [branch]` / `git switch --discard-changes|-f <branch>` throw away every uncommitted change, like
// `git reset --hard`. Named files after `--` are only those files (`git checkout -f -- a.js` = `git checkout -- a.js`).
function forcedSwitch(rest) {
  let forced = false;
  for (const word of rest.trim().split(/\s+/)) {
    if (word === '--') return false;
    if (word.startsWith('#') || /^[;&|]/.test(word)) break;
    const w = word.replace(/[;&|)]+$/, '');
    if (w === '--force' || w === '--discard-changes' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(w)) forced = true;
  }
  return forced;
}
// Disk / root / home wipers beyond `rm -rf /`: find -delete, chown/chmod -R, shred/truncate on a device, and the
// cmd.exe / PowerShell delete forms. Only a target that is the root, a home or a drive counts; `find . -delete`
// and `rd /s /q build` stay allowed.
const CMD_WORD = '(?:^|[\\s(`{"\'])'; // a quote too: `bash -c "find / -delete"`
const argWords = (seg, re) => { const rest = after(seg, re); return rest ? (rest.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((w) => w.replace(/^["']|["']$/g, '')) : []; };
const UNIX_ROOTISH_RE = /^(?:\/+\*?|~\/*\*?|\$\{?HOME\}?\/*\*?|\/(?:home|Users|etc|usr|bin|sbin|lib|lib64|boot|var|System|Library|opt|root)\/*\*?)$/;
const WIN_ROOTISH_RE = /^(?:[a-z]:[\\/]*\*?(?:\.\*)?|[a-z]:[\\/]+(?:Users|Windows|Program Files(?: \(x86\))?|ProgramData)(?:[\\/]+[^\\/*\s]+)?[\\/]*\*?(?:\.\*)?|%(?:USERPROFILE|HOMEPATH|HOMEDRIVE|SystemDrive|SystemRoot|windir)%[\\/]*\*?|\$env:(?:USERPROFILE|HOMEPATH|SystemDrive|SystemRoot|windir)[\\/]*\*?|~[\\/]*\*?|\$HOME[\\/]*\*?)$/i;
const unixRoot = (w) => UNIX_ROOTISH_RE.test(w);
const winRoot = (w) => WIN_ROOTISH_RE.test(w);
const DEVICE_RE = /^\/dev\/(?:sd|hd|vd|xvd|nvme|r?disk|mmcblk)/;
const cmdAt = (name, flags = '') => new RegExp(`${CMD_WORD}(?:${name})(?=\\s)`, flags);
function wipesDiskOrHome(seg) {
  // find <root|home> ... -delete | -exec rm
  const find = argWords(seg, cmdAt('find'));
  if (find.length) {
    let n = 0;
    while (n < find.length && !/^[-!(]/.test(find[n])) n += 1;
    if (find.slice(0, n).some(unixRoot) && find.some((w, i) => w === '-delete' || (/^-exec(?:dir)?$/.test(w) && /(?:^|\/)rm$/.test(find[i + 1] ?? '')))) return true;
  }
  // shred / truncate / wipefs / blkdiscard on a block device
  if (argWords(seg, cmdAt('shred|truncate|blkdiscard')).some((w) => DEVICE_RE.test(w))) return true;
  // wipefs only lists signatures unless it erases: -a/--all, -o/--offset (also with the offset attached, -o0x200)
  // or a cluster containing a/o
  const wipe = argWords(seg, cmdAt('wipefs'));
  if (wipe.some((w) => /^(?:--all|--offset(?:=.*)?|-[a-zA-Z]*a[a-zA-Z]*|-[a-zA-Z]*o.*)$/.test(w)) && wipe.some((w) => DEVICE_RE.test(w))) return true;
  // chown / chmod / chgrp -R on the root, a home or a top-level system folder
  const own = argWords(seg, cmdAt('chown|chmod|chgrp'));
  if (own.some((w) => /^--recursive$|^-[a-zA-Z]*R[a-zA-Z]*$/.test(w)) && own.some(unixRoot)) return true;
  // cmd.exe: rd / rmdir / del / erase with /s
  const cmdDel = argWords(seg, cmdAt('rd|rmdir|del|erase', 'i'));
  if (cmdDel.some((w) => /^\/s$/i.test(w)) && cmdDel.some(winRoot)) return true;
  // PowerShell: Remove-Item / ri / del / rd -Recurse
  const ps = argWords(seg, cmdAt('Remove-Item|ri|del|erase|rd|rmdir', 'i'));
  if (ps.some((w) => /^-r(?:e(?:c(?:u(?:r(?:se?)?)?)?)?)?:?(?:\$true)?$/i.test(w)) && ps.some((w) => winRoot(w.replace(/^-(?:Literal)?Path:?/i, '')) || unixRoot(w))) return true;
  return false;
}
// Checked where the text can run: quoted data of a text command and comments are already blanked.
function dangerousCommand(seg) {
  if (wipesDiskOrHome(seg)) return true;
  for (const part of /[()`]/.test(seg) ? [seg, ...seg.split(/[()`]/)] : [seg]) {
    const checkout = after(part, /git checkout(?=\s)/);
    if (checkout && discardsTree(checkout, false)) return true;
    const restore = after(part, /git restore(?=\s)/);
    if (restore && discardsTree(restore, true)) return true;
    if (forcedSwitch(checkout) || forcedSwitch(after(part, /git switch(?=\s)/))) return true;
  }
  // writing a block device, however spelled
  return / of=\/dev\/(?:sd|hd|vd|nvme|r?disk|mmcblk)/.test(after(seg, /\bdd\b/))
    || />[ \t]*\/dev\/(?:sd[a-z]|nvme\d|r?disk\d)/.test(seg)
    || /\bmkfs[ \t]+(?:-(?!-(?:help|version)[ \t]*$)|(?:\S+[ \t]+)*\/dev\/)/.test(seg)
    // macOS: the diskutil verbs that erase or repartition a disk/volume, and newfs_* (its mkfs)
    || /\bdiskutil[ \t]+(?:(?:apfs|cs|appleRAID|ar)[ \t]+)?(?:erase\w*|zeroDisk|randomDisk|secureErase|partitionDisk|reformat|splitPartition|mergePartitions|delete\w*)(?=[ \t;&|)]|$)/i.test(seg)
    || /\bnewfs_\w+[ \t]+(?:\S+[ \t]+)*\/dev\//.test(seg);
}

// rm segment analysis — byte-identical port of the .sh per-segment allowlist.
const SAFE_NAMES = '(?:dist|build|coverage|\\.next|\\.nuxt|\\.turbo|tmp|temp|\\.cache|node_modules)';
const SAFE_ONE_TARGET_RE = new RegExp(`^(?:\\./)?${SAFE_NAMES}(?:/.*)?$`);
const UNSAFE_ONE_TARGET_RE = /^(\/.*|~|~\/.*|\.\.|\.\.\/.*|\.)$/;
const RM_WORD_RE = new RegExp(`(^|[;&|(\`${SP.slice(1, -1)}"'])rm([${SP.slice(1, -1)}"']|$)`, 'm');
const UNSAFE_TARGET_RE = new RegExp(`(^|${SP})(\\/|~|\\.\\.?($|\\/)|\\.($|\\/))`, 'm');
const SAFE_DELETE_RE = new RegExp(`(^|${SP})(\\./)?${SAFE_NAMES}(\\/|${SP}|$)`, 'm');
const HAS_RECURSIVE_RE = new RegExp(`(^|${SP})--recursive|(^|${SP})-[a-zA-Z]*[rR]`, 'm');
const HAS_FORCE_RE = new RegExp(`(^|${SP})--force|(^|${SP})-[a-zA-Z]*f`, 'm');

const basename = (token) => token.split('/').pop();

// BUG-C90-04 (FR-001): a shell word is formed AFTER quote removal and
// backslash escapes, so `r''m`, `r""m`, `r'm'`, `\rm` are all the single word
// `rm`. Whitespace-splitting the raw text leaves those splices inside token[0]
// and the literal 'rm' comparison below would silently pass them. Minimal
// normalization only (strip ' " \, then basename) — this is not a shell
// parser; every other token keeps its raw bytes.
const normalizeExecWord = (token) => basename(token.replace(/['"\\]/g, ''));

// ukit_canonical_path parity: realpath -m semantics — resolve the deepest
// existing ancestor, append the lexical remainder; unresolvable -> '' (the
// caller fails closed, never silently allows). UKIT_REALPATH_MISSING=1 (set by
// the wrapper when no system realpath exists) forces the same fail-closed —
// the pre-port gate could not prove containment without realpath.
//
// TASK-007 (C79-09): every fs probe below is ASYNC (libuv) and raced against
// the remaining scan budget — never realpathSync/lstatSync. A sync probe on a
// stalled mount pins the event loop, so runHook's Promise.race deadline timer
// can never fire and the gate freezes instead of refusing. A timed-out or
// erroring probe degrades to the lexical ancestor walk; a timed-out final
// realpath returns '' => downstream fail-closed.
const FS_OP_BUDGET_MS = 3000;

function timedFs(op, deadlineMs, signal) {
  if (signal && signal.aborted) return Promise.reject(new Error('aborted'));
  const budget = Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS;
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('fs probe timed out')), Math.max(0, budget));
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  return Promise.race([op(), timeout]).finally(() => clearTimeout(timer));
}

// Windows: Node returns C:\\… paths while the gate's containment checks and the
// project-relative joins use '/'; compare in one separator form.
const toSlash = (s) => (process.platform === 'win32' ? s.replace(/\\/g, '/') : s);

async function canonicalPath(p, env, deadlineMs, signal) {
  const raw = await canonicalPathRaw(typeof p === 'string' ? toSlash(p) : p, env, deadlineMs, signal);
  return raw ? toSlash(raw) : raw;
}

async function canonicalPathRaw(p, env, deadlineMs, signal) {
  if (env && env.UKIT_REALPATH_MISSING === '1') return '';
  const deadlineAt = Date.now() + (Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS);
  const remaining = () => deadlineAt - Date.now();
  try {
    const out = await timedFs(() => fsp.realpath(p), remaining(), signal);
    if (out) return out;
  } catch {}
  let rest = '';
  let cur = p;
  const existsOrLink = async (q) => {
    try {
      await timedFs(() => fsp.lstat(q), remaining(), signal);
      return true;
    } catch {
      return false;
    }
  };
  while (cur && cur !== '/' && !(await existsOrLink(cur))) {
    rest = `/${path.basename(cur)}${rest}`;
    const parent = cur.slice(0, cur.lastIndexOf('/')) || (cur.startsWith('/') ? '/' : cur);
    if (parent === cur) break;
    cur = parent;
  }
  if (!cur) cur = '/';
  try {
    const out = await timedFs(() => fsp.realpath(cur), remaining(), signal);
    return `${out}${rest}`;
  } catch {
    return '';
  }
}

async function evaluate({ command, projectRoot, env, deadlineMs, signal }) {
  if (!command) return { code: 0, stdout: '', stderr: '' };
  if (signal && signal.aborted) return TIMEOUT_REFUSAL;
  const deadlineAt = Date.now() + (Number.isFinite(deadlineMs) ? deadlineMs : FS_OP_BUDGET_MS);
  const remaining = () => deadlineAt - Date.now();

  // Blank runs between words are one separator to the shell: `git  reset  --hard` and
  // `git<TAB>push -f` run exactly like the single-space spelling. Line breaks separate commands, so
  // they stay (a long run of empty lines is cut to one).
  const source = command.replace(/\r\n/g, '\n').replace(/[ \t\v\f\r]+/g, ' ').replace(/\n ?\n(?: ?\n)+/g, '\n\n');

  // Quoted text is scrubbed only for a pure text tool whose output cannot reach a shell —
  // `echo "rm -rf /" | bash` executes the quoted text, so it must never be scrubbed.
  // A quoted-delimiter heredoc body is inert literal text (no expansion, no execution) when the
  // command that RECEIVES it is a pure text tool — wherever it sits in a compound command
  // (`cd x && cat > f <<'EOF'`). An interpreter (`python3 - <<'EOF'`, `bash <<'EOF'`) executes its
  // body, and a pipe on the heredoc line can forward it to one, so those stay scanned. Unquoted
  // delimiters expand $(...) and stay scanned too. Only the body is dropped.
  // A pipe written inside an inert heredoc body is data too; only a real one forwards anything, also
  // when a backslash carries the line on between the pipe and the shell.
  const withoutBodies = (text, keep) => {
    let out = '';
    let last = 0;
    const inRunner = keep && (ANY_SHELL_RE.test(text) || RUNS_TEXT_HINT_RE.test(text) || /(?:^|[\s;&|(])\. +<\(|(?:^|[\s;&|({])["']?\$\{?\w+\}?["']?(?: +[-+][^\s;&|]*)* *(?:["']?\$\(|["']?`|<)/.test(text)) ? handedToRunner(text) : null;
    for (const h of quotedHeredocs(text)) {
      if (inRunner?.(h.open, h.end)) continue;
      if (keep && !keep(text.slice(h.lineStart, h.open), text.slice(h.openEnd, h.from), text.slice(h.end, h.end + 2000))) continue;
      out += `${text.slice(last, h.from)}${keep ? 'Q' : ''}`;
      last = h.end;
    }
    return out + text.slice(last);
  };
  const live = withoutBodies(source);
  const pipesToShell = [live, live.replace(CONTINUATION_RE, '$1')].some((text) => PIPE_TO_SHELL_RE.test(text));
  const dryRun = /\s--dry-run/.test(live.replace(/["'\\]/g, '')); // `gh pr create --dry-run` prints the body back
  const run = filesRun(live);
  const liveSegs = live.split(/[;&|\n]+/);
  const headOf = (seg) => unwrapCommand(seg.replace(LEAD_RE, ''))[0] || '';
  const mayBeShell = (word) => INPUT_RUNNERS.has(normalizeExecWord(word)) || VARIABLE_WORD_RE.test(word);
  // A shell given the output of another command may read the message back: `eval "$(git log -1 --format=%B)"`.
  // So may one that runs git's own message file or a file git or gh printed into.
  const replays = liveSegs.some((seg) => /\$\(|`|<\(/.test(seg) && mayBeShell(headOf(seg)))
    || live.includes('COMMIT_EDITMSG')
    || (Boolean(run) || liveSegs.some((seg) => mayBeShell(headOf(seg)))) && (live.includes('.git/') || liveSegs.some((seg, i) => /^(?:git|gh|glab)$/.test(normalizeExecWord(headOf(seg)))
      && !/^\s*git (?:diff|status|push|pull|fetch|ls-files|rev-parse)\b/.test(seg)
      && (/>|\s--output\b|\s-o\b/.test(seg) || liveSegs.slice(i + 1).some((s) => normalizeExecWord(headOf(s)) === 'tee'))));
  // Nothing in the command starts a shell, uses another command's output or runs a file it wrote.
  const calm = !run && !pipesToShell && !liveSegs.some((seg) => mayBeShell(headOf(seg)))
    && !/\$\(|`|[<>]\(|\$\{!/.test(plainSubs(live).replace(/\$\( ?cat ?<<-? ?["']?\w+["']?\s*\)/g, ''))
    && !walkShell(live).some((p, i, all) => all[i - 1]?.text === '|' && p.text.trim() && !p.separator && !TEXT_SINKS.has(normalizeExecWord(headOf(p.text))));
  // `x="$(cat <<'EOF' …)"`: only text while `$x` is given to nothing but text commands.
  // Only the plain `$x` or `${x}` counts: arithmetic, `${x@P}` and an index run what the text holds.
  // The bare word is read as a variable only where the command holds such a place, not in `--body` or "msg: …".
  let keptNames = 0;
  const evaluates = /\(\(|\$\[|\$\{(?:(?!\$\{)[^}])*(?:[!@[]|:(?![-=+?]))|\[\[|\w\[|\s-(?:eq|ne|lt|le|gt|ge|v)\s|(?:^|[\s;&|(])(?:let|declare|typeset|local|integer|readonly|eval)\s/.test(live);
  const onlyPrinted = (name) => {
    if ((keptNames += 1) > 100 || !new RegExp(`^${PLAIN_NAME}$`).test(name)) return false;
    const word = new RegExp(`\\b${name}\\b`);
    const plain = new RegExp(`\\$(?:${name}\\b|\\{${name}\\})`, 'g');
    const assigned = new RegExp(`^\\s*${name}=`);
    return liveSegs.every((seg) => {
      if (!word.test(seg)) return true;
      const left = seg.replace(assigned, '').replace(plain, '\u00a7');
      if (!left.includes('\u00a7') && (!evaluates || !word.test(left))) return true;
      if (evaluates && (word.test(left) || /\$\[|\$\{(?:(?!\$\{)[^}])*\u00a7|\w\[(?:(?!\w\[)[^\]])*\u00a7|\s-(?:eq|ne|lt|le|gt|ge|v)\s/.test(left))) return false;
      return /^(?:echo|printf|\[|test)$/.test(normalizeExecWord(headOf(seg))) || takesMessage(seg);
    });
  };
  const joinedLines = (text) => text.replace(/\\\n/g, ' ');
  const lastCommand = (text) => text.split(/[;&|]/).pop();
  const ENDS_HERE = '(?:$|[\\n;&])';
  const isTextHeredoc = (lead, tail, next) => {
    if (feedsRun(run, lead + tail)) return false;
    if (calm && !tail.trim()) {
      const kept = /^(?:[^"'`#]*[;&])? ?([A-Za-z_]\w*)=("?)\$\( ?cat $/.exec(lead);
      if (kept && new RegExp(`^\\s*\\)${kept[2]} ?${ENDS_HERE}`).test(next) && onlyPrinted(kept[1])) return true;
      const group = /^ ?([({]) ?cat $/.exec(lead);
      if (group && new RegExp(`^\\s*\\${group[1] === '(' ? ')' : '}'} ?(?:>{1,2} ?[\\w./"-]+ ?)?${ENDS_HERE}`).test(next)) return true;
    }
    // `git commit -F - <<'EOF'`, `gh pr create --body-file -`: the message is the heredoc itself.
    if (!replays && !dryRun) {
      const line = inertWords(joinedLines(lead));
      const more = joinedLines(tail).split(/[;&|]/)[0];
      const command = line && (!more.trim() || inertWords(more)) ? `${lastCommand(line)} ${more && inertWords(more)}` : '';
      if (command && !/[(){}]/.test(line) && / (?:-F|--(?:file|body-file|notes-file))[ =]?-(?!\S)/.test(command) && takesMessage(command)) return true;
    }
    // `git commit -m "$(cat <<'EOF'`: the body is the message, when nothing before it can run text.
    // Whole quotes are taken out first, so a separator inside an open one never starts a command.
    const opened = inertWords(/^([^]*)"\$\( ?cat $/.exec(lead)?.[1] || '');
    const command = opened.split(/[;&]/).pop();
    if (opened && !tail.trim() && !opened.includes('|') && !replays && !(dryRun && !/^\s*(?:\w+=\S* )*git\s/.test(command)) && takesMessage(command)) return true;
    if (opened && calm && !tail.trim() && /^(?:echo|printf|[ef]?grep) /.test(sudoless(command).trimStart())) return true;
    const before = plainSubs(lead);
    const [rest, ...pipes] = plainSubs(tail).split(/\|(?!\|)/);
    if (pipes.some((p) => !TEXT_SINKS.has(normalizeExecWord(/\S*/.exec(p.trimStart())[0])) || /[;&]/.test(p) || runsItsInput(p, false))) return false;
    if (/[|`]|\$\(/.test(before) && !/[;&]/.test(before.split(/[|`]/).pop() || '')) return false;
    if (/[|`]|\$\(/.test(rest + pipes.join(' '))) return false;
    const receiver = sudoless(before.split(/&&|\|\||[;&]/).pop().trim());
    const word = normalizeExecWord(receiver.split(/\s+/)[0] || '');
    if (/>\([^)]*\$/.test(receiver + rest)) return false;
    return SAFE_TEXT_HEADS.has(word) && !runsItsInput(`${receiver} ${rest}`, false);
  };
  const dropText = (text) => (pipesToShell ? text : withoutBodies(text, isTextHeredoc));
  const scrub = (text) => (pipesToShell ? text : scrubTextQuotes(text, run));

  const views = pipesToShell ? { text: source, code: source, joined: null } : separateText(source, run);
  const asWritten = dropText(views.text);
  const continued = (text) => {
    const joined = text.replace(CONTINUATION_RE, '$1');
    return joined !== text && /(?:^|[ \t;&|(])#/m.test(text) ? [joined, text.replace(CONTINUATION_RE, '$1\n')] : [joined];
  };
  const textReadings = continued(asWritten);
  const codeReadings = continued(dropText(views.code));
  if (textReadings.length > 1 && views.joined) {
    textReadings.push(dropText(views.joined.text));
    codeReadings.push(dropText(views.joined.code));
  }
  const unique = (list) => [...new Set(list.map((text) => scrub(text).replace(/ {2,}/g, ' ')))]; // a joined line leaves two blanks
  const scans = unique(textReadings);
  const allText = scans.join('\n');

  // Garbage in the OS temp folder may go. Not when this command could still move the target: a new link or another TMPDIR.
  const hint = /\/tmp\b|\/var\/folders\/|\bTMPDIR\b|[\\/]Temp[\\/]/.test(allText) ? TEMP_HINT : '';
  const tempStable = !/\bln\b|\bmklink\b|TMPDIR/.test(allText.replace(/\$TMPDIR\b|\$\{TMPDIR\}/g, ''));
  // Something else may have changed or emptied the variable: `$TMPDIR/usr` would then be `/usr`.
  const varStable = !/\b(?:unset|source|eval|read|env|sudo|su|doas)\b|(?:^|[;&|({\n]) ?\.\s/.test(allText);
  const SHELL_ROOT = process.platform === 'win32' ? [...'abcdefghijklmnopqrstuvwxyz', 'usr', 'bin', 'var', 'opt', 'clangarm64', 'clang64', 'ucrt64', 'mingw32', 'etc', 'dev', 'proc', 'tmp', 'home', 'cmd', 'mingw64', 'Users', 'Windows'] : []; // what `/` is in Git Bash
  const atRoot = (top) => { const lit = top.split(/[*?[]/)[0]; try { return [...fs.readdirSync('/'), ...SHELL_ROOT].some((n) => (lit === top ? n.toLowerCase() === top.toLowerCase() : n.toLowerCase().startsWith(lit.toLowerCase()))); } catch { return true; } };
  const tempSeen = new Map();
  const isTempTarget = (word) => {
    if (!tempSeen.has(word)) tempSeen.set(word, judgeTempTarget(word));
    return tempSeen.get(word);
  };
  const judgeTempTarget = (word) => {
    if (!tempStable) return false;
    // "$TMPDIR/x", "$TMPDIR"/x and $TMPDIR/x are the same word (single quotes would keep the name literal).
    const v = /^(?:"(\$TMPDIR|\$\{TMPDIR\})(\/[^"'$`\\\s]+)"|"(\$TMPDIR|\$\{TMPDIR\})"(\/[^"'$`\\\s]+)|(\$TMPDIR|\$\{TMPDIR\})(\/[^"'$`\\\s]+))$/.exec(word);
    const q = /^(["'])([^"'$`\s]+)\1$/.exec(word);
    if (v && (!varStable || atRoot((v[2] ?? v[4] ?? v[6]).split('/').find(Boolean) ?? ''))) return false;
    let t = v ? (v[1] ?? v[3] ?? v[5]) + (v[2] ?? v[4] ?? v[6]) : q ? q[2] : word;
    if (t.length > 1) t = t.replace(/(?<!\/)\/+$/, '');
    if (!v && t.includes('$')) return false;
    try { return isTempGarbage(shellPath(t, env), { env, projectRoot }); } catch { return false; }
  };
  // A plain delete of nothing but such paths is settled here, so the literal patterns below never see it.
  // Without the letters "rm" no segment can change, and splitting a long run of separators is slow.
  const settleTemp = (text) => (!text.includes('rm') ? text : text.split(/([;&|\n])/).map((segment) => {
    const words = segment.trim().split(/\s+/).filter((w) => !/^2?>{1,2}\/dev\/null$/.test(w));
    if (/^(?:then|do|else)$/.test(words[0])) words.shift();
    if (words[0] !== 'rm') return segment;
    const rest = words.slice(1); let n = 0;
    while (/^-[a-zA-Z]+$|^--(?:recursive|force|verbose)$/.test(rest[n] ?? '')) n += 1;
    if (rest[n] === '--') n += 1;
    const targets = rest.slice(n);
    return targets.length && targets.every(isTempTarget) ? ' true ' : segment;
  }).join(''));

  // The known patterns count everywhere, also in quoted text. The ones that need the words of a real
  // command (whole-tree discards, global git options, devices) skip text that nothing runs.
  const scan = (text, segmentCheck) => {
    for (const literal of DANGEROUS_LITERALS) {
      if (typeof literal === 'string' ? text.includes(literal) : literal.test(text)) return REASON_DANGEROUS + (typeof literal === 'string' && literal.startsWith('rm ') ? hint : '');
    }
    return text.match(/[^;&|\n]*(?:[;&|\n]|$)/g).some(segmentCheck) ? REASON_DANGEROUS : '';
  };
  for (const text of unique([asWritten])) {
    const reason = scan(settleTemp(text), (seg) => dangerousAnywhere(seg));
    if (reason) return emitDangerous(reason, env);
  }
  for (const text of unique(codeReadings)) {
    const reason = scan(settleTemp(text).replace(GIT_GLOBAL_OPTS_RE, 'git'), (seg) => dangerousAnywhere(seg, CODE_WORD_ENDS) || dangerousCommand(seg.replace(/[;&|\n]$/, '')));
    if (reason) return emitDangerous(reason, env);
  }

  // rm handling: allow safe cleanup targets only; everything else defers.
  const projectRootCanon = await canonicalPath(projectRoot, env, remaining(), signal);
  const contained = new Map();
  const isContained = async (target) => {
    if (!contained.has(target)) {
      if (contained.size >= 1000) return false; // each one reads the disk: past this, ask
      const abs = target.startsWith('/') ? target : `${projectRootCanon}/${target}`;
      const canon = await canonicalPath(abs, env, remaining(), signal);
      contained.set(target, Boolean(projectRootCanon && canon && canon.startsWith(`${projectRootCanon}/`)));
    }
    return contained.get(target);
  };
  let unsafe = false;
  let generic = false;
  for (const text of scans) {
    const verdict = await judgeDeletes(settleTemp(text), { isTempTarget, isContained });
    unsafe ||= verdict.unsafe;
    generic ||= verdict.generic;
  }
  if (unsafe) return emitDangerous(REASON_UNSAFE_TARGET + hint, env);
  if (generic) return emitDangerous(REASON_GENERIC_RM + hint, env);
  return { code: 0, stdout: '', stderr: '' };
}

// Every recursive force-delete of one reading of the command: { unsafe, generic }.
async function judgeDeletes(scan, { isTempTarget, isContained }) {
  let verdictUnsafe = false;
  let verdictGeneric = false;
  // Every verdict below needs a switch (`-…`) and the word rm, at most split by quotes or backslashes (`r''m`).
  // Saying so here keeps a long run of plain commands from being taken apart for nothing.
  if (!scan.includes('-') || !/r['"\\]*m/.test(scan)) return { unsafe: false, generic: false };

  // R6-4: a quoted `"$P"` target is a directory this same command just created with
  // `P=$(mktemp -d …)` — safe to remove. Only when that assignment is the ONLY place the
  // name appears unexpanded. Builtins can assign through COMPUTED names (read/getopts/
  // printf -v/eval/((…))/wait -p …), so enumerating them is unsound: instead EVERY other
  // segment must start with a literal allow-listed command that cannot assign shell
  // variables, and the command may hold no other substitution/arithmetic/grouping syntax.
  // Redirections and comments are not delete targets. A command substitution or subshell that
  // starts with rm is its own segment.
  const uncommented = scan.includes('<<') ? scan : walkShell(scan, { dropComments: true }).map((p) => p.text).join('');
  const rmScan = uncommented.replace(/(?<=^|[ \t])(?:\d{0,3}|&)>>?(?:&\d+|[ \t]*"[^"$`\n]*"|[ \t]*'[^'\n]*'|[ \t]*[^\s;&|()<>"'`]+)/gm, ' ');
  const { segments, pipelines } = splitCommands(rmScan);
  const mktempVars = new Map(); // name -> index of the segment that assigned it
  const MKTEMP_ASSIGN = /^\s*([A-Za-z_]\w*)=\$\(\s*mktemp((?:\s+[-\w.\/]+)*)\s*\)\s*$/;
  const SAFE_HEAD = new Set(['cd', 'echo', 'ls', 'cat', 'cp', 'mv', 'mkdir', 'touch', 'git', 'node', 'npm', 'npx', 'yarn', 'pnpm', 'tar', 'unzip', 'grep', 'find', 'true', 'pwd', 'rm', 'sed', 'head', 'tail', 'wc', 'diff', 'cmp']);
  const otherSegmentsSafe = segments.every((seg) => {
    if (!seg.trim() || MKTEMP_ASSIGN.test(seg)) return true;
    const head = seg.trim().split(/\s+/)[0];
    return SAFE_HEAD.has(head);
  });
  const scanWithoutAssigns = scan.split('\n').join(';').split(/(?=[;&|])/).map((s) => s.replace(/^([;&|]+\s*)?[A-Za-z_]\w*=\$\(\s*mktemp[^)]*\)/, '$1')).join('');
  const plainBraces = scanWithoutAssigns.replace(/\$\{[A-Za-z_]\w*\}/g, '$V');
  const exoticSyntax = /\$\(|`|\uE000|\$'|\$"|\(\(|[(){}]|\beval\b|\bprintf\b/.test(plainBraces);
  // How often each name stands in the text without a `$`.
  const bareNames = new Map();
  for (const m of scan.matchAll(/(?<![$\w{])[A-Za-z_]\w*/g)) bareNames.set(m[0], (bareNames.get(m[0]) ?? 0) + 1);
  if (otherSegmentsSafe && !exoticSyntax) segments.forEach((seg, idx) => {
    const m = MKTEMP_ASSIGN.exec(seg);
    if (!m || !/(^|\s)-[a-zA-Z]*d/.test(m[2]) || /(^|\s)-[a-zA-Z]*u/.test(m[2])) return;
    if (bareNames.get(m[1]) === 1 && !mktempVars.has(m[1])) mktempVars.set(m[1], idx);
  });
  const isFreshTempTarget = (target, idx) => {
    const v = /^"\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))"$/.exec(target);
    const name = v && (v[1] || v[2]);
    return Boolean(name) && mktempVars.has(name) && mktempVars.get(name) < idx;
  };

  // `for d in dist build; do rm -rf "$d"; done`: the variable holds one of the listed cleanup folders,
  // as long as the loop headers are the only places that name it and nothing assigns by another way.
  const loopVars = new Map(); // name -> { at, words, headers }
  if (!/\b(?:read|eval|source|declare|typeset|local|export|printf|getopts|mapfile|readarray|let|unset)\b|\(\(|(?:^|[;&|({\n]) ?\. |\$\{\w+:?=/.test(scan)) segments.forEach((seg, at) => {
    const m = /^\s*(?:(?:do|then|else|\{) )?for ([A-Za-z_]\w*) in (\S.*)$/.exec(seg);
    if (!m) return;
    const v = loopVars.get(m[1]) ?? { at, words: new Set(), headers: 0 };
    for (const word of m[2].trim().split(/\s+/)) v.words.add(unquoteWord(word));
    v.headers += 1;
    loopVars.set(m[1], v);
  });
  const flagNames = new Map();
  if (loopVars.size) for (const m of scan.matchAll(/(?<=(?:^|\s)-)[A-Za-z_]\w*/g)) flagNames.set(m[0], (flagNames.get(m[0]) ?? 0) + 1);
  const loopWords = (target, idx) => {
    const m = /^("?)\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))\1$/.exec(target);
    const v = m && loopVars.get(m[2] ?? m[3]);
    if (!v || v.at >= idx || (bareNames.get(m[2] ?? m[3]) ?? 0) - (flagNames.get(m[2] ?? m[3]) ?? 0) !== v.headers) return null;
    // long lists are not worth following (the bound keeps many deletes in one loop cheap)
    return v.words.size <= 20 && [...v.words].every((w) => SAFE_ONE_TARGET_RE.test(w) && !/[$`"'\\{(]/.test(w)) ? [...v.words] : null;
  };

  for (const [segIdx, segment] of segments.entries()) {
    if (!segment) continue;
    const tokens = unwrapCommand(segment);
    if (normalizeExecWord(tokens[0] || '') !== 'rm') {
      // Wrapped or quoted rm (find -exec, xargs, sh -c, ssh): judged inside its own segment —
      // unsafe wins over the allowlist, a safe word elsewhere never legitimises an
      // absolute/home/parent target we can also see. xargs without a target of its own takes it from
      // the other side of the pipe, so there the whole pipeline is judged.
      if (RM_WORD_RE.test(segment) && HAS_RECURSIVE_RE.test(segment) && HAS_FORCE_RE.test(segment)) {
        const fed = /\brm\b/.test(after(segment, /\bxargs\b/));
        const { own, fromElsewhere } = wrappedTargets(segment);
        for (const target of own) {
          if (UNSAFE_ONE_TARGET_RE.test(target)) verdictUnsafe = true;
          else if (!SAFE_ONE_TARGET_RE.test(target) || target.includes('..')) verdictGeneric = true;
        }
        // names that find or the pipe put in: a cleanup folder must stand there
        if (fromElsewhere || !own.length || (fed && !/ (?:-I|-J|-i|--replace)/.test(segment))) {
          const judged = fed ? pipelines[segIdx] : {};
          judged.source ??= fed ? judged.texts.filter((t) => !/\brm\b/.test(after(t, /\bxargs\b/))).join(' | ') : segment;
          judged.unsafe ??= UNSAFE_TARGET_RE.test(judged.source);
          judged.safe ??= SAFE_DELETE_RE.test(judged.source);
          if (judged.unsafe) verdictUnsafe = true;
          else if (!judged.safe) verdictGeneric = true;
        }
      }
      continue;
    }

    // flags: leading -x tokens until `--` or the first non-flag word.
    let hasR = false;
    let hasF = false;
    let i = 1;
    for (; i < tokens.length; i += 1) {
      const t = tokens[i];
      if (t === '--') break;
      if (!t.startsWith('-')) break;
      if (t === '--recursive') hasR = true;
      else if (t === '--force') hasF = true;
      else if (t.startsWith('--')) { /* other long flag: ignore */ }
      else {
        if (/[rR]/.test(t)) hasR = true;
        if (t.includes('f')) hasF = true;
      }
    }
    if (!(hasR && hasF)) continue;

    // targets: the first non-flag word and every later non-dash word.
    const targets = [];
    {
      let saw = false;
      for (let j = 1; j < tokens.length; j += 1) {
        const t = tokens[j];
        if (!saw) {
          if (t === '--') {
            saw = true;
            continue;
          }
          if (t.startsWith('-')) continue;
          saw = true;
          targets.push(t);
        } else if (!t.startsWith('-')) {
          targets.push(t);
        }
      }
    }

    let allSafe = true;
    let anyUnsafe = false;
    // the closer of a surrounding subshell or substitution
    const words = targets.map((t) => (t.includes('(') ? t : t.replace(/(?<=[^)`])[)`]+$/, '')));
    // `bash -c "cd app && rm -rf dist"`: the last word also holds the quote that ends the script
    if (/^[\w./-]+["']$/.test(words.at(-1) ?? '')) words[words.length - 1] = words.at(-1).slice(0, -1);
    for (let target of words.flatMap((t) => loopWords(t, segIdx) ?? [t])) {
      // Strip ONE trailing slash (never shrink a bare `/` or `~` to '').
      // A fully-quoted literal word is the same word after shell quote removal.
      target = unquoteWord(target);
      if (target.length > 1 && target.endsWith('/')) target = target.slice(0, -1);
      if (isFreshTempTarget(target, segIdx)) {
        // created by this command's own `mktemp -d`: always inside the OS temp area
      } else if (isTempTarget(target)) {
        // leftovers of finished work
      } else if (UNSAFE_ONE_TARGET_RE.test(target)) {
        anyUnsafe = true;
        allSafe = false;
      } else if (SAFE_ONE_TARGET_RE.test(target)) {
        // TASK-013 containment gate: the allowlisted NAME is not enough — the
        // canonical target must live inside the canonical project root.
        if (target.includes('..') || !(await isContained(target))) allSafe = false;
      } else {
        allSafe = false;
      }
    }
    if (anyUnsafe) verdictUnsafe = true;
    else if (!allSafe) verdictGeneric = true;
  }

  // xargs takes its arguments from the other side of the pipe, so judge the whole command.
  if (rmScan.split(/[;&|\n]/).some((seg) => /\brm\b/.test(after(seg, /\bxargs\b/))) && HAS_RECURSIVE_RE.test(rmScan) && HAS_FORCE_RE.test(rmScan)) {
    if (UNSAFE_TARGET_RE.test(rmScan)) verdictUnsafe = true;
    else if (!SAFE_DELETE_RE.test(rmScan)) verdictGeneric = true;
  }

  return { unsafe: verdictUnsafe, generic: verdictGeneric };
}

// What a wrapped delete (`sh -c 'rm -rf a b'`, `find -exec rm -rf {} +`) names itself, up to the end of the quote it stands in.
function wrappedTargets(segment) {
  const own = [];
  let fromElsewhere = false;
  let quote = '';
  let at = 0;
  for (const m of segment.matchAll(/(?<=^|[\s"'`(/\\])rm(?=["'\s]|$)/g)) {
    for (; at < m.index; at += 1) {
      const c = segment[at];
      if (c === '\\' && quote !== "'") at += 1;
      else if (quote) { if (c === quote) quote = ''; }
      else if (c === '"' || c === "'") quote = c;
    }
    let inside = quote;
    let from = m.index + 2;
    if (inside && segment[from] === inside) { from += 1; inside = ''; }
    const ends = inside && new RegExp(`^[^'"\\\\]*${inside}[)\\],}]*$`);
    for (const { 0: w } of segment.slice(from).matchAll(/\S+/g)) {
      const word = w.replace(/^["'\\]+/, '').replace(/(?<!["'\\)\],}`])["'\\)\],}`]+$/, '');
      if (/^["'\\]*\{\}["'\\]*$/.test(w)) fromElsewhere = true;
      else if (word && word !== '+' && !word.startsWith('-') && !/^\d?[<>]/.test(word) && !/^["'\\]+$/.test(w)) own.push(word);
      if (own.length > 1000) { own.push('?'); break; } // too many to follow: ask
      if (ends && ends.test(w)) break;
    }
  }
  return { own, fromElsewhere };
}

const unquoteWord = (word) => /^(["'])([^"'$`\\\s]+)\1$/.exec(word)?.[2] ?? word;

// Command segments, each with the pipeline it stands in. An opener right before a delete starts its own.
function splitCommands(text) {
  const pieces = [];
  let last = 0;
  const openers = new Set(deleteOpeners(text));
  for (const m of text.matchAll(/[;&|\n]|\$\(|\(|`/g)) {
    const { index: at, 0: sep } = m;
    if (!/[;&|\n]/.test(sep) && !openers.has(at + sep.length - 1)) continue;
    pieces.push(text.slice(last, at), sep);
    last = at + sep.length;
  }
  pieces.push(text.slice(last));
  const segments = [];
  const pipelines = [];
  let pipeline = { texts: [] };
  for (let i = 0; i < pieces.length; i += 2) {
    const sep = pieces[i - 1] ?? '';
    // `a |⏎ b` and `a |& b` are one pipeline, `a || b` is two
    const joinsOn = i > 2 && pieces[i - 3] === '|' && !pieces[i - 2].trim();
    if (sep && (joinsOn ? sep === '|' : sep !== '|')) pipeline = { texts: [] };
    pipeline.texts.push(pieces[i]);
    for (const seg of splitAtCloser(pieces[i], sep)) { segments.push(seg); pipelines.push(pipeline); }
  }
  for (const p of new Set(pipelines)) p.text = p.texts.join(' | ');
  return { segments, pipelines };
}

// --- SPEC §8 chain-step entry --------------------------------------------------
export async function runHook(ctx) {
  const env = (ctx && ctx.env) || {};
  const projectRoot =
    env.CLAUDE_PROJECT_DIR || (ctx && ctx.projectRoot) || env.PROJECT_ROOT || process.cwd();
  const deadlineMs =
    Number.parseInt((ctx && ctx.deadlineMs) ?? env.UKIT_HOOK_DEADLINE_MS ?? '', 10) || 3000;

  const rawInput =
    typeof (ctx && ctx.payloadText) === 'string' && ctx.payloadText.length > 0
      ? ctx.payloadText
      : (() => {
          try {
            return JSON.stringify((ctx && ctx.payload) ?? {});
          } catch {
            return '';
          }
        })();

  // an encoded, computed or disk-level PowerShell command (shell-tools.mjs)
  if (ctx?.payload?.ukit_shell_defer) return emitDangerous(REASON_DANGEROUS, env);

  let extracted = extractCommand({ rawInput, env });
  if (extracted.unparseable) {
    // The .sh only salvages on a staging-degraded flag; in-proc there is no flag
    // — an unparseable payloadText IS the degradation. `{"…`-prefixed text that
    // fails to parse is a truncated payload: salvage tool_input.command only
    // when provably complete, else refuse deny (a partial command is never
    // evaluated). Non-JSON garbage is nothing to scan -> pass, same as jq
    // failing on the .sh path.
    if (rawInput.trimStart().startsWith('{')) {
      const salvaged = salvageField(rawInput, 'tool_input.command');
      if (!salvaged.complete || salvaged.value === null) return emitRefusal(env);
      extracted = { command: salvaged.value };
    } else {
      extracted = { command: '' };
    }
  }

  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT_REFUSAL), Math.max(1, deadlineMs));
    if (timer && typeof timer.unref === 'function') timer.unref();
  });
  const startedAt = Date.now();
  try {
    const run = (async () => {
      if (ctx && ctx.signal && ctx.signal.aborted) return TIMEOUT_REFUSAL;
      return evaluate({
        command: extracted.command,
        projectRoot,
        env,
        deadlineMs,
        signal: ctx && ctx.signal,
      });
    })();
    const verdict = await Promise.race([run, timeout]);
    // The timer cannot interrupt a synchronous scan: an allow that came too late is not one.
    return Date.now() - startedAt > deadlineMs && !verdict.stdout ? TIMEOUT_REFUSAL : verdict;
  } catch {
    return CRASH_REFUSAL;
  } finally {
    clearTimeout(timer);
  }
}

// --- direct-run CLI mode (the .sh thin wrapper's target) -----------------------
export function isDirectRun() {
  try {
    const invoked = process.argv[1] ? fs.realpathSync(process.argv[1]) : '';
    const self = fs.realpathSync(fileURLToPath(import.meta.url));
    return invoked === self;
  } catch {
    return false;
  }
}

async function main() {
  const env = process.env;
  const HOOK_DEADLINE_MS = Number.parseInt(env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
  // Fail-closed (BUG-C21-03 parity): the deadline bounds the WHOLE scan —
  // extraction plus evaluation. A wedged scan (stalled realpath, dead mount)
  // must refuse exactly like runHook's TIMEOUT_REFUSAL, never silently pass an
  // uninspected payload: the pre-port .sh had no scan deadline, so a hang ended
  // as a non-zero hook error = blocked; a silent exit 0 would pass it.
  const timer = setTimeout(() => {
    try { process.stdout.write(TIMEOUT_REFUSAL.stdout); } catch {}
    try { process.stderr.write(TIMEOUT_REFUSAL.stderr); } catch {}
    process.exit(TIMEOUT_REFUSAL.code);
  }, HOOK_DEADLINE_MS);
  if (timer && typeof timer.unref === 'function') timer.unref();

  let rawInput = '';
  try {
    rawInput = await fsp.readFile(env.INPUT_FILE || '', 'utf8');
  } catch {}
  const projectRoot = env.PROJECT_ROOT || env.CLAUDE_PROJECT_DIR || process.cwd();

  try {
    const extracted = extractCommand({ rawInput, env });
    const command = extracted.unparseable ? '' : extracted.command;
    const startedAt = Date.now();
    let verdict = await evaluate({ command, projectRoot, env, deadlineMs: HOOK_DEADLINE_MS });
    if (Date.now() - startedAt > HOOK_DEADLINE_MS && !verdict.stdout) verdict = TIMEOUT_REFUSAL;
    if (verdict.stdout) process.stdout.write(verdict.stdout);
    if (verdict.stderr) process.stderr.write(verdict.stderr);
    process.exit(verdict.code);
  } catch {
    // Fail-closed (guard parity): a crash means the payload was never
    // inspected — refuse, never a silent non-blocking hook error.
    if (CRASH_REFUSAL.stdout) process.stdout.write(CRASH_REFUSAL.stdout);
    if (CRASH_REFUSAL.stderr) process.stderr.write(CRASH_REFUSAL.stderr);
    process.exit(CRASH_REFUSAL.code);
  }
}

if (isDirectRun()) {
  main();
}
