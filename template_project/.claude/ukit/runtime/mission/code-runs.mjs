// The commands a piece of JavaScript or Python would run: `execSync('git push')`, `subprocess.run(['npm', 'publish'])`.
// Read as tokens, so a call named in a string or a comment is only a mention, and a quote inside `/'/` or `fr'…'` opens
// nothing. Pure.
//   codeRuns(code, python) -> ['git push', ...]

const RUNS = /^(?:execSync|execFile|execFileSync|spawn|spawnSync|check_call|check_output|Popen|getoutput|getstatusoutput|system)$/;
// `exec`, `run` and `call` are everyday method names: they count only on these
const OWNERS = /^(?:child_process|childProcess|cp|subprocess|os)$/;
const PY = /(#[^\n]*)|([rRbBuUfF]{0,2})('''|"""|'|")|([A-Za-z_]\w*)|(\s+)|([\s\S])/y;
const JS = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|()(['"`])|([A-Za-z_$][\w$]*)|(\s+)|([\s\S])/y;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
// after these a `/` begins a regular expression, not a division
const BEFORE_REGEX = /^(?:[=(,:;!&|?{}[+\-*%<>~^/]|return|typeof|case|of|in)$/;
const BODY = { "'": /(?:\\[\s\S]|[^'\\\n])*/y, '"': /(?:\\[\s\S]|[^"\\\n])*/y, '`': /(?:\\[\s\S]|[^`\\])*/y, "'''": /(?:\\[\s\S]|(?!''')[^\\])*/y, '"""': /(?:\\[\s\S]|(?!""")[^\\])*/y };
const ESCAPED = { n: '\n', t: '\t', r: '\r', '\n': '' };

/** Tokens: `{s}` a string's value, `{w}` a name, `{p}` any other character. Comments are left out. */
function tokens(code, python) {
  const out = [];
  const lexeme = python ? PY : JS;
  for (let at = 0; at < code.length;) {
    const last = out[out.length - 1];
    if (!python && code[at] === '/' && code[at + 1] !== '/' && code[at + 1] !== '*' && (!last || BEFORE_REGEX.test(last.p ?? last.w ?? ''))) {
      REGEX.lastIndex = 0; // a bounded look: a long run of `/[` must not be read again from every slash
      if (REGEX.test(code.slice(at, at + 400))) { out.push({ p: 'regex' }); at += REGEX.lastIndex; continue; }
    }
    lexeme.lastIndex = at;
    const [, comment, prefix, quote, name, space, other] = lexeme.exec(code);
    at = lexeme.lastIndex;
    if (comment || space) continue;
    if (quote) {
      const body = BODY[quote];
      body.lastIndex = at;
      const raw = body.exec(code)[0];
      at = body.lastIndex + (code.startsWith(quote, body.lastIndex) ? quote.length : 0);
      out.push({ s: /r/i.test(prefix) ? raw : raw.replace(/\\([\s\S])/g, (_, c) => ESCAPED[c] ?? c) });
    } else out.push(name ? { w: name } : { p: other });
  }
  return out;
}

/** The strings a call is given: `('git push')`, `(['git', 'push'])`, `('git', ['push'])`, `(args=['ls'])`. */
function argumentsAt(list, from) {
  const words = [];
  for (let i = from; i < list.length && words.length < 30; i += 1) {
    const { s, w, p } = list[i];
    if (s !== undefined) words.push(s);
    else if (w === 'args' && list[i + 1]?.p === '=') i += 1;
    else if (!/^[,[\]]$/.test(p ?? '') || (words.length === 1 && /\s/.test(words[0]))) break;
  }
  return words;
}

const quoted = (word) => (/^[\w./:=@%+,~-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

export function codeRuns(code, python, depth = 0) {
  const list = tokens(String(code ?? ''), python);
  const imported = python && /\bsubprocess\s+(?:as|import)\b/.test(code);
  const commands = [];
  for (let i = 0; i < list.length && commands.length < 20; i += 1) {
    const name = list[i].w;
    if (name === undefined || list[i + 1]?.p !== '(') continue;
    const dotted = list[i - 1]?.p === '.';
    // the object before the dot: `os.system`, `require('child_process').exec`
    const owner = dotted ? (list[i - 2]?.w ?? (list[i - 2]?.p === ')' ? list[i - 3]?.s : undefined)) ?? '' : null;
    if ((name === 'eval' || (python && name === 'exec')) && !dotted) {
      // `eval("…")` runs its string as code
      if (depth < 3 && list[i + 2]?.s !== undefined) commands.push(...codeRuns(list[i + 2].s, python, depth + 1));
      continue;
    }
    const runs = RUNS.test(name) ? !(name === 'system' && dotted && owner !== 'os')
      : name === 'exec' ? !dotted || OWNERS.test(owner)
        : name === 'popen' ? owner === 'os'
          : /^(?:run|call)$/.test(name) && (owner === 'subprocess' || imported);
    if (!runs) continue;
    const words = argumentsAt(list, i + 2);
    if (words.length) commands.push(words.length === 1 ? words[0] : words.map(quoted).join(' '));
  }
  return commands;
}
