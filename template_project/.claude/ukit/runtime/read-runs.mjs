// read-runs.mjs - long runs of reads and commands in the main conversation, for the compaction report: how much of the
// growth a subagent could have kept out.
//
// A run is a row of requests of the main agent that only read files or run commands known to only read. Any other
// command, an edit, a delegation and a new owner message end it. Waiting, tests and builds neither end it nor count. It is
// worth a subagent from RUN_REQUESTS requests AND RUN_TOKENS added tokens on: many tiny commands are not.
export const RUN_REQUESTS = 8;
export const RUN_TOKENS = 8_000; // four times what a subagent hands back; eight tiny commands add about 1,600
export const HELPER_REPLY = 2_000; // tokens a subagent hands back
export const CHARACTERS_PER_TOKEN = 2.2; // command output in real sessions of 2026-12 (code and Vietnamese text)

const READS = new Set(['read', 'notebookread', 'view_image', 'read_file', 'grep', 'glob', 'find', 'search', 'ls', 'lsp', 'ast_grep', 'websearch', 'webfetch', 'web_search', 'browser']);
const COMMANDS = new Set(['bash', 'powershell', 'shell', 'local_shell', 'exec_command', 'unified_exec', 'eval']);
const ENDS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'apply_patch', 'ast_edit', 'multi_edit', 'notebook_edit', 'agent', 'task', 'spawn_agent', 'sendmessage', 'send_input', 'vibe_spawn']);

// Only commands known to read count. Everything else ends a run, except waiting, tests and builds: they do neither, a
// subagent is no better at them. A shell text is cut into its commands; quoted text is not looked at, but for the files awk and sed write.
const PREFIX = /^(?:(?:if|then|else|elif|do|while|until|time|command|!|\w+=\S*|timeout\s+\S+|xargs(?:\s+-\w+(?:\s+(?:\d+|%))?)*)(?:\s+|$))+/;
// Global options of git. A value never starts with `-`, so a long row of options can be read in one way only.
const OPT = String.raw`(?:\s+(?:(?:-C|--git-dir|--work-tree)\s+(?!-)\S+|-\S+))*`;
const READ_COMMANDS = new RegExp(`^(?:${[
  String.raw`(?:cat|head|tail|less|nl|ls|tree|grep|egrep|fgrep|rg|ag|cut|uniq|wc|tr|diff|cmp|comm|column|file|stat|du|df|pwd|cd|echo|printf|jq|awk|od|xxd|strings|md5|shasum|sha256sum|which|type|basename|dirname|realpath|readlink|date|uptime|lsof|seq|read|test|true|false|set|export|for|done|fi|\[|get-content|get-childitem|select-string)(?![\w.-])`,
  String.raw`find(?!.*\s-(?:exec|ok|delete|fprint|fls))(?=\s|$)`,
  String.raw`sed(?!.*\s(?:-[a-z]*i|--in-place))\s`,
  String.raw`sort(?!.*\s(?:-[a-z]*o|--output))(?=\s|$)`,
  String.raw`git${OPT}\s+(?:log|diff|show|status|blame|grep|ls-files|ls-tree|rev-parse|rev-list|cat-file|check-ignore|describe|shortlog|merge-base|(?:stash|worktree)\s+list|stash\s+show|(?:branch|tag|remote)(?:\s+(?:-[avrl]+|--list|--show-current))*\s*$)(?![\w-])(?!.*\s--output)`,
  String.raw`gh\s+(?:pr|issue|release)\s+(?:view|list|diff|status)(?![\w-])`,
  String.raw`(?:npm|yarn|pnpm)\s+(?:view|ls|list|outdated)(?![\w-])`,
].join('|')})`, 'i');
const NEUTRAL = new RegExp(`^(?:${[
  String.raw`(?:sleep|wait|pgrep|ps|jobs|start-sleep|kill\s+-0)(?![\w.-])`,
  String.raw`gh\s+(?:run\s+(?:watch|view|list)|pr\s+checks)(?![\w-])`,
  String.raw`(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:test|build|lint|check|typecheck|verify)(?![a-z])(?!\S*(?:fix|write|update|format))(?!.*\s-u(?:\s|$))`,
  String.raw`(?:(?:npx|yarn|pnpm|bunx)\s+)?(?:\S*node_modules\/\.bin\/)?(?:vitest|jest|mocha|tsc|eslint|playwright\s+test)(?![\w-])(?!.*\s-u(?:\s|$))`,
  String.raw`(?:python3?\s+-m\s+)?(?:pytest|unittest)(?![\w-])`,
  String.raw`(?:cargo|go|dotnet)\s+(?:test|build|check|clippy|vet)(?![\w-])`,
  String.raw`make(?:\s+(?:all|test|build|check))?\s*$`,
].join('|')})`, 'i');
const HARMLESS_REDIRECT = /(?:\d|&)?>{1,2}\s*(?:&\d|\/dev\/null|\/(?:private\/)?tmp\/[^\s;|&)]*)/g;

function shellKind(command) {
  if (command.length > 8_000 || command.includes('<<')) return 'end'; // a script
  const bare = command.replace(/\\\r?\n/g, ' ').replace(/'[^']*'|"((?:[^"\\]|\\.)*)"/g, (_all, text) => (/\$\(|`/.test(text ?? '') ? text : 'Q')).replace(HARMLESS_REDIRECT, ' ');
  if (/\bawk\b/.test(command) && /system\s*\(|print[^}]*[>|]|\binplace\b/.test(command)) return 'end';
  if (/\bsed\b/.test(command) && /['"/\d$;{}!]\s{0,9}[gpim\d]{0,6}w(?:\s|\.{0,2}\/)/i.test(command)) return 'end'; // `w file` in the script
  if (bare.includes('>') || /\s--(?:fix|write|update)/.test(bare)) return 'end';
  let kind = /[\\/]tasks[\\/][\w-]+\.output\b/.test(command) ? 'skip' : 'read';
  for (const part of bare.split(/[;|&\n(){}`]+|\$(?=\()/)) {
    const one = part.trim().replace(PREFIX, '').trim();
    if (!one || one.startsWith('#') || READ_COMMANDS.test(one)) continue;
    if (!NEUTRAL.test(one)) return 'end';
    kind = 'skip';
  }
  return kind;
}

/** The shell text of a call: Claude Code and omp send an object, Codex a JSON string or an argument list. */
function commandOf(input) {
  let value = input;
  if (typeof value === 'string') { try { value = JSON.parse(value); } catch { return value; } }
  const command = value?.command ?? value?.cmd ?? value?.code ?? '';
  // Codex: ["bash", "-lc", "ls src"]
  return Array.isArray(command) ? (/^-\w*c$/.test(command[1]) ? String(command[2] ?? '') : command.join(' ')) : String(command);
}

/** 'read' counts, 'end' ends the run, 'skip' does neither (waiting, tests, builds, and tools this module does not know). */
export function callKind(name, input) {
  const tool = String(name ?? '').toLowerCase();
  if (ENDS.has(tool)) return 'end';
  if (READS.has(tool)) return /[\\/]tasks[\\/][\w-]+\.output$/.test(input?.file_path ?? '') ? 'skip' : 'read';
  if (!COMMANDS.has(tool)) return 'skip';
  if (input?.run_in_background === true || input?.async === true) return 'skip';
  return shellKind(commandOf(input).trim());
}

/** Adds up one run after another. */
export function createRun() {
  let requests = new Set();
  let tokens = 0;
  return {
    add(request, grew) {
      requests.add(request);
      tokens += grew;
    },
    /** Ends the run; the tokens a subagent would have kept out of the conversation. */
    end() {
      const saved = requests.size >= RUN_REQUESTS && tokens >= RUN_TOKENS ? tokens - HELPER_REPLY : 0;
      requests = new Set();
      tokens = 0;
      return saved;
    },
  };
}
