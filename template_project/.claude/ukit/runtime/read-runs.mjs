// read-runs.mjs - long runs of reads and commands in the main conversation: the one definition of a run (used by the
// compaction report too) and the line that suggests a subagent for the rest of it.
//
// A run is a row of requests of the main agent that only read files or run commands known to only read. Any other
// command, an edit, a delegation and a new owner message end it. Waiting, tests and builds neither end it nor count. It is
// worth a subagent from RUN_REQUESTS requests AND RUN_TOKENS added tokens on: many tiny commands are not.
//
// Advice only: every failure is silent and no result, permission or verdict changes. State is one file per session with
// a short line per call (a hash and a number, no text of the conversation). Lines are appended, never rewritten during a
// prompt, so parallel calls lose nothing, and each call can tell alone whether its own line was the deciding one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const RUN_REQUESTS = 8;
export const RUN_TOKENS = 8_000; // four times what a subagent hands back; eight tiny commands add about 1,600
export const HELPER_REPLY = 2_000; // tokens a subagent hands back
export const CHARACTERS_PER_TOKEN = 2.2; // command output in real sessions of 2026-12 (code and Vietnamese text)

const READS = new Set(['read', 'notebookread', 'view_image', 'read_file', 'grep', 'glob', 'find', 'search', 'ls', 'lsp', 'ast_grep', 'websearch', 'webfetch', 'web_search', 'browser']);
const COMMANDS = new Set(['bash', 'powershell', 'shell', 'local_shell', 'exec_command', 'unified_exec', 'eval']);
const ENDS = new Set(['edit', 'write', 'multiedit', 'notebookedit', 'apply_patch', 'ast_edit', 'multi_edit', 'notebook_edit', 'agent', 'task', 'spawn_agent', 'sendmessage', 'send_input', 'vibe_spawn']);

// Only commands known to read count. Everything else ends a run, except waiting, tests and builds: they do neither, a
// subagent is no better at them. A shell text is cut into its commands; quoted text is not looked at.
const PREFIX = /^(?:(?:if|then|else|elif|do|while|until|time|command|!|\w+=\S*|timeout\s+\S+|xargs(?:\s+-\w+(?:\s+(?:\d+|%))?)*)(?:\s+|$))+/;
const OPT = String.raw`(?:\s+-\S+(?:\s+(?![a-z-]+(?:\s|$))\S+)?)*`;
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
  String.raw`(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:test|build|lint|check|typecheck|verify)(?![a-z])`,
  String.raw`(?:(?:npx|yarn|pnpm|bunx)\s+)?(?:\S*node_modules\/\.bin\/)?(?:vitest|jest|mocha|tsc|eslint|playwright\s+test)(?![\w-])`,
  String.raw`(?:python3?\s+-m\s+)?(?:pytest|unittest)(?![\w-])`,
  String.raw`(?:cargo|go|dotnet)\s+(?:test|build|check|clippy|vet)(?![\w-])`,
  String.raw`make(?:\s+(?:all|test|build|check))?\s*$`,
].join('|')})`, 'i');
const HARMLESS_REDIRECT = /(?:\d|&)?>{1,2}\s*(?:&\d|\/dev\/null|\/(?:private\/)?tmp\/[^\s;|&)]*)/g;

function shellKind(command) {
  if (command.length > 8_000 || command.includes('<<')) return 'end'; // a script
  const bare = command.replace(/\\\r?\n/g, ' ').replace(/'[^']*'|"((?:[^"\\]|\\.)*)"/g, (_all, text) => (/\$\(|`/.test(text ?? '') ? text : 'Q')).replace(HARMLESS_REDIRECT, ' ');
  if (/\bawk\b/.test(command) && /system\s*\(|print[^}]*>/.test(command)) return 'end';
  if (bare.includes('>') || /\s--(?:fix|write)\b/.test(bare)) return 'end';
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

/** Follows runs. `add` returns true once per run, at the call that makes it worth a subagent; a `mute` call never is it. */
export function createRun() {
  let requests = new Set();
  let tokens = 0;
  let told = false;
  return {
    add(request, grew, mute = false) {
      requests.add(request);
      tokens += grew;
      if (told || mute || requests.size < RUN_REQUESTS || tokens < RUN_TOKENS) return false;
      told = true;
      return true;
    },
    /** Ends the run; the tokens a subagent would have kept out of the conversation. */
    end() {
      const saved = told ? Math.max(0, tokens - HELPER_REPLY) : 0;
      requests = new Set(); tokens = 0; told = false;
      return saved;
    },
  };
}

export const ADVICE = `UKit: ${RUN_REQUESTS} or more requests in a row only read files or command output, and all of it stays in this conversation. If more broad reading or command output is coming, give it to a read-only subagent and take back at most ${HELPER_REPLY.toLocaleString('en-US')} tokens with file:line; read the code you will edit yourself.`;

const MAX_STATE = 64 * 1024; // a state file this large stays silent until the next owner message
const RENEW_STATE = 32 * 1024;
const TAIL = 128 * 1024; // of the session file, to find the request a call belongs to
const SAME_REQUEST_MS = 2_000; // without that: calls that start this close together count as one request
const RUN_HOOKS = new Set(['PostToolUse', 'PostToolUseFailure']);

const AGENTS = String.raw`(?:(?:sub-?|helper )?agents?|workers?)(?![\p{L}\w])`;
const FILLER = String.raw`(?:\s+(?:use|using|spawn\w*|start|launch|open|call|any|an?|the|more|new|other|dùng|dung|cần|can|mở|mo|tạo|tao|gọi|goi|giao|việc|viec|cho|thêm|them|phụ|phu|được|duoc|sử|su|dụng))*`;
// "no agent field" is about code: after the word the sentence ends or goes on with one of these.
const SENTENCE_GOES_ON = String.raw`(?=\s*(?:$|\n|[.,;:!?)]+(?:\s|$))|\s+(?:-|(?:please|for|here|to|this|now|and|or|but|nhé|nhe|nào|nao|nữa|đâu|gì|cho|và|để|vì|mà|phụ|phu|con)(?![\p{L}\w])))`;
const NO_AGENTS = new RegExp(String.raw`(?<![\p{L}\w])(?:(?:no|without|never|avoid|don['’]?t|do\s+not|không|khong|đừng|cấm|ko)${FILLER}\s+(?:${AGENTS}${SENTENCE_GOES_ON}|delegat(?:e|ing|ion)(?![\p{L}\w]))|(?:không|khong|đừng|ko)\s+(?:giao|nhờ)\s+(?:việc\s+)?cho\s+ai(?![\p{L}\w]))`, 'iu');
const WANTS_AGENTS = new RegExp(String.raw`(?<![\p{L}\w])(?:use|spawn|start|launch|dùng|dung|mở|gọi|giao)${FILLER}\s+${AGENTS}|(?<![\p{L}\w])delegate(?![\p{L}\w])`, 'iu');

const hash = (text) => crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 12);
const stateFile = (projectRoot, sessionId) => path.join(projectRoot, '.ukit', 'storage', 'cache', 'read-runs', hash(sessionId));
const readState = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const isMain = (p) => Boolean(p?.session_id) && !p.agent_id && ![true, 'true'].includes(p.ukit_subagent_session);

/** Characters the call put into the conversation; pictures are not counted. */
function resultLength(payload) {
  const r = payload.tool_response ?? payload.tool_output ?? payload.tool_result ?? payload.error;
  if (typeof r === 'string') return r.length;
  if (!r || typeof r !== 'object') return 0;
  const text = (v) => (typeof v === 'string' ? v.length : 0);
  if (Array.isArray(r) || Array.isArray(r.content)) return (Array.isArray(r) ? r : r.content).reduce((n, part) => n + text(part?.text), 0);
  if (r.file) return text(r.file.content);
  const streams = text(r.stdout) + text(r.stderr);
  if (streams) return streams;
  if (text(r.content)) return text(r.content);
  return Array.isArray(r.filenames) ? r.filenames.reduce((n, name) => n + text(name) + 1, 0) : text(r.output) + text(r.error);
}

/** The model request that made this call, from the end of the host's session file; null when it is not there (yet). */
function requestOf(payload) {
  if (!payload.transcript_path || !payload.tool_use_id) return null;
  let fd;
  try {
    fd = fs.openSync(payload.transcript_path, 'r');
    const { size } = fs.fstatSync(fd);
    const tail = Buffer.allocUnsafe(Math.min(TAIL, size));
    const text = tail.toString('utf8', 0, fs.readSync(fd, tail, 0, tail.length, size - tail.length));
    const id = JSON.stringify(String(payload.tool_use_id));
    for (let at = text.lastIndexOf(id); at > 0; at = text.lastIndexOf(id, at - 1)) {
      const from = text.lastIndexOf('\n', at) + 1;
      const to = text.indexOf('\n', at);
      try {
        const record = JSON.parse(text.slice(from, to < 0 ? undefined : to));
        if (record.type === 'assistant' || record.message?.role === 'assistant') return record.message?.id ?? record.id ?? null;
      } catch { /* the cut first line, or one still being written */ }
    }
  } catch { /* no session file */ } finally { if (fd !== undefined) fs.closeSync(fd); }
  return null;
}

/** Whether the line `own` is the one that makes the current run worth a subagent. */
function decides(text, own) {
  const run = createRun();
  let request = '';
  let startedAt = -Infinity;
  let answer = false;
  for (const line of text.split('\n')) {
    const [kind, id, key, characters, started] = line.split(' ');
    if (kind === 'end') run.end();
    if (kind !== 'read' && kind !== 'failed') continue;
    const at = Number(started);
    if (key !== '-') request = key;
    else if (at - startedAt > SAME_REQUEST_MS) request = `at${started}`;
    startedAt = at;
    const now = run.add(request, Number(characters) / CHARACTERS_PER_TOKEN, kind === 'failed');
    if (now) answer = id === own;
  }
  return answer;
}

const tokenPipeline = (projectRoot) => {
  try { return JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, '')).tokenPipeline ?? {}; } catch { return {}; }
};

/** Counts one finished call of the main agent; the advice when this is the call that makes the run worth a subagent, else ''. */
export function delegationAdvice({ payload, projectRoot, now = Date.now() } = {}) {
  try {
    if (!projectRoot || !isMain(payload) || !RUN_HOOKS.has(payload.hook_event_name ?? 'PostToolUse')) return '';
    const kind = callKind(payload.tool_name, payload.tool_input);
    if (kind === 'skip') return '';
    const file = stateFile(projectRoot, payload.session_id);
    const before = readState(file);
    if (before.startsWith('quiet')) return '';
    if (kind === 'end') {
      if (before.length > RENEW_STATE) fs.writeFileSync(file, '');
      else if (before) fs.appendFileSync(file, 'end\n');
      return '';
    }
    if (before.length >= MAX_STATE) return '';
    const response = payload.tool_response;
    const failed = payload.hook_event_name === 'PostToolUseFailure' || response?.isError === true || response?.is_error === true;
    // UKit cuts longer command output (tokenPipeline.maxResultCharacters).
    const characters = COMMANDS.has(String(payload.tool_name).toLowerCase()) ? Math.min(8_000, resultLength(payload)) : resultLength(payload);
    const request = requestOf(payload);
    const own = hash(payload.tool_use_id ?? crypto.randomUUID());
    const line = `${failed ? 'failed' : 'read'} ${own} ${request ? hash(request) : '-'} ${characters} ${now - (Number(payload.duration_ms) || 0)}\n`;
    if (!before) fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line);
    if (failed || !decides(readState(file), own)) return '';
    return tokenPipeline(projectRoot).delegationAdvice === false ? '' : ADVICE;
  } catch { return ''; }
}

/** A new message of the owner starts over. One that wants no agents keeps the advice away until another asks for them. */
export function startOver({ payload, projectRoot } = {}) {
  try {
    if (!projectRoot || !isMain(payload)) return;
    const prompt = String(payload.prompt ?? '').normalize('NFC');
    if (payload.ukit_prompt_origin === 'system' || /^\s*<task-notification/.test(prompt)) return;
    const file = stateFile(projectRoot, payload.session_id);
    const before = readState(file);
    const quiet = NO_AGENTS.test(prompt) || (before.startsWith('quiet') && !WANTS_AGENTS.test(prompt));
    if (!before && !quiet) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, quiet ? 'quiet\n' : '');
    prune(path.dirname(file));
  } catch { /* advice only */ }
}

/** Over 64 session files: removes up to 32 that nobody used for 7 days. */
function prune(dir) {
  const names = fs.readdirSync(dir);
  if (names.length <= 64) return;
  let left = 32;
  for (const name of names.slice(0, 256)) {
    const file = path.join(dir, name);
    if (left > 0 && /^[0-9a-f]{12}$/.test(name) && Date.now() - fs.statSync(file).mtimeMs > 7 * 864e5) { fs.unlinkSync(file); left -= 1; }
  }
}
