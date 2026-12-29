// shell-tools.mjs - which host tools run a shell command, and how a PowerShell command is judged.
//
// Claude Code has two shell tools: `Bash` and, on Windows, `PowerShell`; both send `tool_input.command`.
// A PowerShell command is read HERE, as PowerShell, and described as the list of things it does
// (read, write, delete, copy, run a program) in the plain words the guards already understand.
// The description is only for judging and recording: the command the host runs is never changed,
// and nothing here allows anything.

export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
export const isShellTool = (name) => SHELL_TOOLS.has(name);

const words = (text) => text.trim().split(/\s+/);
const table = (groups) => new Map(Object.entries(groups).flatMap(([kind, names]) => words(names).map((n) => [n, kind])));
const CMDLETS = table({
  read: 'get-content gc type cat import-csv ipcsv import-clixml format-hex fhx get-filehash',
  search: 'select-string sls',
  write: 'set-content sc add-content ac out-file tee-object tee export-csv epcsv export-clixml',
  empty: 'clear-content clc',
  create: 'new-item ni',
  delete: 'remove-item rm del erase rd ri rmdir',
  copy: 'copy-item cp copy cpi',
  move: 'move-item mv move mi',
  rename: 'rename-item ren rni',
  cd: 'set-location cd sl chdir push-location pushd',
  web: 'invoke-webrequest iwr invoke-restmethod irm curl wget start-bitstransfer',
  eval: 'invoke-expression iex',
  start: 'start-process saps start',
  kill: 'stop-process spps kill',
});
// Cmdlets that destroy a machine or a disk: no path to look at.
const MACHINE = new Set(words('format-volume clear-disk remove-partition initialize-disk stop-computer restart-computer diskpart'));
const SWITCHES = words('recurse force append noclobber nonewline passthru confirm whatif raw wait quiet casesensitive simplematch notmatch allmatches usebasicparsing asbytestream hidden readonly system verbose debug nonewwindow');
const VALUES = words('path literalpath destination filepath value inputobject encoding filter include exclude pattern newname name itemtype argumentlist outfile command uri erroraction erroractionpreference errorvariable warningaction totalcount tail head first last delimiter stream workingdirectory method body headers source credential readcount context outvariable');
const KEYWORDS = new Set(words('if elseif else foreach for while do until try catch finally switch return function filter exit throw param begin process end break continue trap'));
const NATIVE_EXT = /\.(?:exe|cmd|bat|com)$/i;
const RISKY = /\b(?:remove-item|rm|ri|rd|del|erase|rmdir|format|clear-disk|push|publish|reset|clean|--force|mkfs)\b|\.env\b|\.git\b/i;

// ─── lexing ──────────────────────────────────────────────────────────────────

const straighten = (text) => String(text).replace(/[‘’‚‛]/g, "'").replace(/[“”„]/g, '"')
  .replace(/(^|[\s;|({])[–—―]/g, '$1-').replace(/\r\n?/g, '\n');
const OPEN = { '(': ')', '{': '}' };
const newWord = () => ({ value: '', items: [''], quoted: false, bare: false, vars: false, group: null });

/** True when the statement so far is an expression that can be assigned to, not a command with arguments. */
function assigning(stage, word) {
  const first = stage.words[0] ?? word;
  return Boolean(first?.bare && /^[$[]/.test(first.value)) && !stage.called && !stage.words.some((w) => !w.quoted && /^-[A-Za-z]/.test(w.value));
}

/** One pass over `src` from `i` up to `closer`: a list of statements, nested `()` `{}` `$()` read the same way. */
function lex(src, state, i = 0, closer = '') {
  const statements = [];
  let stage = { words: [], redirects: [] };
  let word = null;
  let redirect = null;
  let sep = '';
  const add = (text, literal = false) => {
    word ??= newWord();
    if (!literal) word.bare = true;
    word.value += text;
    word.items[word.items.length - 1] += text;
  };
  const endWord = () => {
    if (!word) return;
    if (redirect) { stage.redirects.push({ op: redirect, to: word }); redirect = null; } else stage.words.push(word);
    word = null;
  };
  const endStage = (next) => {
    endWord();
    if (stage.words.length || stage.redirects.length) { statements.push({ ...stage, sep }); sep = next; } else if (next !== ';') sep = next;
    stage = { words: [], redirects: [] };
  };
  const nested = (from, close) => {
    const inner = lex(src, state, from, close);
    state.nested.push(inner.statements);
    return inner;
  };
  const variable = (at) => {
    const m = /^\$(?:\{([^}]*)\}|((?:env|global|script|local|using):)?(\w+|[?^$_]))/i.exec(src.slice(at, at + 200));
    if (!m) return null;
    return { name: (m[1] ?? m[3]).replace(/^env:/i, ''), length: m[0].length };
  };
  while (i < src.length) {
    const c = src[i];
    if (c === closer) { endStage(';'); return { statements, end: i + 1 }; }
    if (c === '`') {
      const n = src[i + 1] ?? '';
      if (n === '\n') endWord(); else add('ntr'.includes(n) && n ? ' ' : n);
      i += 2;
    } else if (c === "'") {
      let j = i + 1; let text = '';
      while (j < src.length && !(src[j] === "'" && src[j + 1] !== "'")) { if (src[j] === "'") j += 1; text += src[j]; j += 1; }
      if (j >= src.length) state.unsure = true;
      add(text, true); word.quoted = true; i = j + 1;
    } else if (c === '"') {
      add('', true); word.quoted = true;
      let j = i + 1;
      while (j < src.length && !(src[j] === '"' && src[j + 1] !== '"')) {
        if (src[j] === '"') { add('"', true); j += 2; } else if (src[j] === '`') { add(src[j + 1] ?? '', true); j += 2; } else if (src[j] === '$' && src[j + 1] === '(') {
          const inner = nested(j + 2, ')'); add('$SUB', true); word.vars = true; j = inner.end;
        } else if (src[j] === '$' && variable(j)) {
          const v = variable(j); add(`$${v.name}`, true); word.vars = true; j += v.length;
        } else { add(src[j], true); j += 1; }
      }
      if (j >= src.length) state.unsure = true;
      i = j + 1;
    } else if (c === '@' && (src[i + 1] === "'" || src[i + 1] === '"') && src[i + 2] === '\n') {
      const end = src.indexOf(`\n${src[i + 1]}@`, i + 2);
      if (end < 0) { state.unsure = true; break; }
      add(src.slice(i + 3, end), true); word.quoted = true; i = end + 3;
    } else if (c === '<' && src[i + 1] === '#') {
      const end = src.indexOf('#>', i + 2); endWord(); i = end < 0 ? src.length : end + 2;
    } else if (c === '#' && !word) {
      const end = src.indexOf('\n', i); i = end < 0 ? src.length : end;
    } else if ((c === '$' && src[i + 1] === '(') || (c === '@' && OPEN[src[i + 1]])) {
      const inner = nested(i + 2, OPEN[src[i + 1]]);
      add(''); word.group = inner.statements; word.open = c === '$' ? '(' : '@'; word.vars = true; i = inner.end;
    } else if (OPEN[c]) {
      const inner = nested(i + 1, OPEN[c]);
      // `[IO.File]::Delete('x')`: the arguments belong to the method named right before them
      if (word && /::\w+$/.test(word.value)) word.group = inner.statements;
      else { endWord(); add(''); word.group = inner.statements; word.open = c; endWord(); }
      i = inner.end;
    } else if (c === ')' || c === '}') {
      state.unsure = true; i += 1;
    } else if (c === '$' && variable(i)) {
      const v = variable(i);
      add(`$${v.name}`); word.vars = true; i += v.length;
    } else if (c === '=' && src[i + 1] !== '=' && assigning(stage, word)) {
      // `$x = …`, `[int]$n = …`, `$a,$b = …`, `$h['r'] += …`: what runs is the right-hand side
      stage = { words: [], redirects: [] }; word = null; i += 1;
    } else if (c === ' ' || c === '\t') {
      endWord(); i += 1;
    } else if (c === '\n' || c === ';') {
      if (c === '\n' && !word && !stage.words.length && sep && sep !== ';') { i += 1; continue; }
      endStage(';'); i += 1;
    } else if (c === '|') {
      if (src[i + 1] === '|') { endStage('||'); i += 2; } else { endStage('|'); i += 1; }
    } else if (c === '&' && src[i + 1] === '&') {
      endStage('&&'); i += 2;
    } else if (c === '&') {
      if (!word && !stage.words.length) { stage.called = true; i += 1; } else { endStage(';'); i += 1; }
    } else if (c === '>') {
      let op = '>';
      if (word && !word.quoted && /^[1-6*]$/.test(word.value)) { op = `${word.value}>`; word = null; }
      endWord();
      if (src[i + 1] === '>') { op += '>'; i += 1; }
      if (src[i + 1] === '&') { i += 3; continue; }
      redirect = op; i += 1;
    } else if (c === ',') {
      add(','); word.items.push(''); word.items[word.items.length - 2] = word.items[word.items.length - 2].slice(0, -1);
      i += 1;
      while (src[i] === ' ' || src[i] === '\n') i += 1;
    } else {
      add(c); i += 1;
    }
  }
  if (closer) state.unsure = true;
  endStage(';');
  return { statements, end: i };
}

// ─── describing ──────────────────────────────────────────────────────────────

const PLAIN = /^[A-Za-z0-9_@%+=:,./-]+$/;
const slashed = (text) => text.replace(/\\/g, '/');
const envGlob = (path) => path.replace(/(^|\/)\.e(?:nv?)?[*?]+$/i, '$1.env'); // `.e*` reads .env
const looksPath = (text) => /^(?:[A-Za-z]:|\.{1,2}|~|\$\w+)?\\|^[\w.$-]+(?:\\[\w.*$ -]+)+\\?$/.test(text);
const quote = (text, vars = false) => {
  if (vars) return `"${text.replace(/["`\\]/g, '\\$&')}"`;
  return PLAIN.test(text) ? text : `'${text.replace(/'/g, "'\\''")}'`;
};
const native = (w) => quote(looksPath(w.value) ? slashed(w.value) : w.value, w.vars);

/** Literal words inside a group, for `Get-Content (Join-Path $root .env)`. */
const literals = (statements) => statements.flatMap((s) => s.words.flatMap((w, i) => {
  if (w.group) return literals(w.group);
  return (i === 0 && !w.quoted) || (!w.quoted && w.value.startsWith('-')) ? [] : w.items;
}));
const paths = (w) => {
  if (w.group) { const found = literals(w.group).filter(Boolean); return found.length ? found.map((v) => quote(slashed(v), v.includes('$'))) : ['"$SUB"']; }
  return w.items.filter(Boolean).map((v) => quote(envGlob(slashed(v)), w.vars && v.includes('$')));
};

function parameters(args) {
  const named = new Map();
  const flags = new Set();
  const positional = [];
  let splat = false;
  for (let i = 0; i < args.length; i += 1) {
    const w = args[i];
    const m = !w.quoted && !w.group && /^-([A-Za-z]+)(?::(.*))?$/.exec(w.value);
    if (!m) { if (!w.quoted && /^@\w+$/.test(w.value)) splat = true; else positional.push(w); continue; }
    const p = m[1].toLowerCase();
    const alias = { ea: 'erroraction', lp: 'literalpath', fo: 'force', r: 'recurse' }[p];
    const flag = alias && SWITCHES.includes(alias) ? alias : SWITCHES.includes(p) ? p : SWITCHES.find((s) => s.startsWith(p));
    const value = alias && VALUES.includes(alias) ? alias : VALUES.includes(p) ? p : VALUES.find((s) => s.startsWith(p));
    if (flag && !VALUES.includes(p)) { if (flag === 'whatif' ? m[2] === undefined || /^\$true$/i.test(m[2]) : m[2] !== '$false') flags.add(flag); continue; }
    if (!value) continue;
    const next = m[2] ? { ...newWord(), value: m[2], items: m[2].split(',') } : args[i += 1];
    if (next) named.set(value, next);
  }
  return { named, flags, positional, splat };
}

const commandName = (value) => slashed(value).split('/').pop().replace(NATIVE_EXT, '').toLowerCase();

// `robocopy src dest /MIR` removes from dest what src lacks: a delete only when dest is plainly the whole project,
// a drive, the home folder or `.git`. An ordinary mirror into a build or backup folder stays a copy.
function mirrorWipes(args) {
  const flags = args.filter((a) => /^\/[A-Za-z]+(?::.*)?$/.test(a)).map((a) => a.toLowerCase());
  if (!flags.some((f) => f === '/mir' || f === '/purge') || flags.includes('/l')) return '';
  const dest = slashed((args[1] ?? '').replace(/^"|"$/g, ''));
  const git = /^(?:\.\/)?\.git\/?$/i.test(dest);
  if (!git && (flags.includes('/xd') || !/^(?:\.{1,2}\/?|~\/?|[A-Za-z]:\/?)$/.test(dest))) return '';
  return `; rm -rf ${quote(dest)}`;
}

/** `cmd /c …`: the few built-ins that read, write or delete. */
function describeCmd(text) {
  return text.split(/&&|\|\||[&|]/).map((part) => {
    const [head = '', ...rest] = part.trim().split(/\s+/);
    const name = head.replace(/\^/g, '').toLowerCase(); // cmd drops the caret: `^rd` is `rd`
    const targets = rest.filter((a) => !/^\/[A-Za-z?](?::\w*)?$/.test(a)).map((a) => quote(slashed(a.replace(/^"|"$/g, ''))));
    if (/^(?:del|erase|rd|rmdir)$/.test(name)) return [rest.some((a) => /^\/s$/i.test(a)) ? 'rm -rf' : 'rm', ...targets].join(' ');
    if (name === 'type') return ['cat', ...targets].join(' ');
    if (/^(?:copy|xcopy|robocopy)$/.test(name)) return ['cp', ...targets].join(' ') + (name === 'robocopy' ? mirrorWipes(rest) : '');
    if (/^(?:move|ren|rename)$/.test(name)) return ['mv', ...targets].join(' ');
    return slashed(part.trim());
  }).join('; ');
}

function describeStage(stage, ctx) {
  const list = [...stage.words];
  let called = stage.called === true;
  if (list[0] && !list[0].quoted && list[0].value === '.' && list.length > 1) { list.shift(); called = true; }
  while (list[0] && !list[0].quoted && !list[0].group && KEYWORDS.has(list[0].value.toLowerCase()) && !(ctx.piped && list[0].value.toLowerCase() === 'foreach')) {
    const keyword = list.shift().value.toLowerCase();
    if (keyword === 'function' || keyword === 'filter') list.shift();
  }
  const redirects = stage.redirects.map(({ op, to }) => {
    const target = to.value === '$null' && !to.quoted ? '/dev/null' : paths(to)[0] ?? '"$SUB"';
    return `${op.startsWith('2') ? '2>' : '>'}${op.endsWith('>>') ? '>' : ''} ${target}`;
  });
  const done = (parts) => [...parts, ...redirects].filter(Boolean).join(' ');
  const head = list[0];
  if (!head) return redirects.length ? done([':']) : '';
  const method = /^\[(?:system\.)?io\.(file|directory)\]::(\w+)$/i.exec(head.value);
  if (method) {
    const targets = head.group ? literals(head.group).map((v) => quote(slashed(v), v.includes('$'))) : [];
    const call = method[2].toLowerCase();
    const verb = call === 'delete' ? (method[1].toLowerCase() === 'directory' ? 'rm -rf' : 'rm') : /^(?:read|openread|opentext)/.test(call) ? 'cat'
      : /^(?:write|append|create|open)/.test(call) ? 'tee' : call === 'move' ? 'mv' : call === 'copy' ? 'cp' : '';
    if (!verb) return done([]);
    return done([verb, ...(verb === 'cat' || verb === 'tee' ? targets.slice(0, 1) : targets.length ? targets : ['"$SUB"'])]);
  }
  // a script built from text, or a method that deletes an object nobody can name: a human decides
  if (list.some((w, i) => !w.quoted && (/\[(?:[\w.]+\.)?scriptblock\]::/i.test(w.value) || (/\.delete$/i.test(w.value) && list[i + 1]?.open === '(')))) ctx.state.opaque = true;
  if (called && head.group && head.open === '(') {
    // `& ('Remo' + 've-Item') x`: the name is computed
    ctx.state.dynamic = true;
    return done(list.slice(1).map((w) => (w.group ? '"$SUB"' : native(w))));
  }
  // A value, not a command: `$x.Name -like '*.env'`, `'text' > file`, `'.env' | Get-Content`
  if (!called && (head.group || head.quoted || /^(?:\$|\[|\d)/.test(head.value))) {
    ctx.input.push(...list.filter((w) => w.quoted).flatMap(paths));
    // kept even when nothing is written: the content guards read the command text for secrets
    const texts = list.filter((w) => w.quoted && !w.group).map(native);
    if (list.slice(1).some((w) => !w.quoted && !w.group && CMDLETS.has(commandName(w.value)))) ctx.state.unsure = true; // words, and no view of them
    return redirects.length || texts.length ? done(['echo', ...texts]) : '';
  }
  if (head.group) return redirects.length ? done([':']) : '';
  if (head.vars && !/[\\/]/.test(head.value)) {
    // `& $tool push --force`: what runs cannot be told
    ctx.state.dynamic = true;
    return done(list.map(native));
  }
  let name = commandName(head.value);
  const args = list.slice(1);
  const kind = NATIVE_EXT.test(head.value) ? undefined : CMDLETS.get(name);
  if (MACHINE.has(name) || (name === 'format' && args.some((a) => /^[A-Za-z]:\\?$/.test(a.value)))) { ctx.state.danger = true; return done(list.map(native)); }
  // an alias gives a later command another name
  if (/^(?:set-alias|new-alias|sal|nal)$/.test(name)) { ctx.state.opaque = true; return done(list.map(native)); }
  if (name === 'findstr') {
    const rest = args.filter((a) => !/^\/[A-Za-z]+(?::.*)?$/.test(a.value));
    return done(['grep', ...(args.some((a) => /^\/c:/i.test(a.value)) ? ['x'] : []), ...rest.map(native)]);
  }

  if (name === 'cmd') {
    const at = args.findIndex((a) => /^\/[ck]$/i.test(a.value));
    if (at >= 0) return done([describeCmd(args.slice(at + 1).map((a) => a.value).join(' '))]);
  }
  if (name === 'powershell' || name === 'pwsh') {
    for (let i = 0; i < args.length; i += 1) {
      const p = args[i].value.toLowerCase().replace(/^\//, '-');
      if (p === '-ec' || (p.length > 1 && '-encodedcommand'.startsWith(p))) { ctx.state.opaque = true; return done(list.map(native)); }
      if (p.length > 1 && '-command'.startsWith(p)) {
        const rest = args.slice(i + 1);
        if (ctx.depth >= 3) { ctx.state.opaque = true; return done(list.map(native)); }
        return done([rest[0]?.group ? '' : describe(rest.map((a) => a.value).join(' '), ctx.state, ctx.depth + 1)]);
      }
    }
  }

  // `Get-ChildItem .git | % { Remove-Item $_.FullName }` deletes what was listed
  if (ctx.listed.paths.length && /^(?:%|foreach|foreach-object)$/.test(name)) {
    const removal = args.flatMap((w) => w.group ?? []).find((s) => CMDLETS.get(commandName(s.words[0]?.value ?? '')) === 'delete'
      && s.words.some((w) => /^\$(?:_|psitem)(?:\.fullname)?$/i.test(w.value)));
    if (removal) return done(['rm', ctx.listed.recurse || parameters(removal.words.slice(1)).flags.has('recurse') ? '-rf' : '', ...ctx.listed.paths]);
  }

  const { named, flags, positional, splat } = parameters(args);
  const get = (...keys) => keys.map((k) => named.get(k)).find(Boolean);
  const main = get('literalpath', 'path', 'filepath');
  const targets = () => {
    const given = main ? [main, ...positional] : positional;
    const found = given.flatMap(paths);
    return found.length ? found : ctx.input.length ? [...ctx.input] : [];
  };
  if (flags.has('whatif') && kind) return done([]);
  // text given as a parameter travels through `echo`, so the content guards still see it
  const fed = (value, command) => (value && !value.group ? `echo ${value.items.map((v) => quote(v, value.vars)).join(' ')} | ${command}` : command);

  switch (kind) {
    case 'read': return done(['cat', ...targets()]);
    case 'search': {
      const rest = [...positional];
      const pattern = get('pattern') ?? rest.shift();
      return done(['grep', pattern ? native(pattern) : '', ...[main, ...rest].filter(Boolean).flatMap(paths), ...(main || rest.length ? [] : ctx.input)]);
    }
    case 'write': {
      // the second positional of Set-Content/Add-Content is the text, not a file
      const file = main ?? positional[0];
      const append = flags.has('append') || name === 'add-content' || name === 'ac';
      const value = get('value', 'inputobject') ?? (/^(?:set-content|sc|add-content|ac)$/.test(name) ? positional[main ? 0 : 1] : undefined);
      return fed(value, done(['tee', append ? '-a' : '', ...(file ? paths(file) : [])]));
    }
    case 'empty': return done(['truncate -s 0', ...targets()]);
    case 'create': {
      const base = main ?? positional[0];
      const leaf = get('name');
      const at = base ? slashed(base.value).replace(/\/$/, '') : '';
      const file = leaf ? [quote(at ? `${at}/${slashed(leaf.value)}` : slashed(leaf.value), leaf.vars || Boolean(base?.vars))] : base ? paths(base) : [];
      if (/^dir/i.test(get('itemtype')?.value ?? '')) return done(['mkdir -p', ...file]);
      return fed(get('value'), done([flags.has('force') || get('value') ? 'tee' : 'touch', ...file]));
    }
    case 'delete': {
      const found = [...targets(), ...[get('include')].filter(Boolean).flatMap(paths)];
      const recurse = flags.has('recurse') || splat;
      const option = recurse ? '-rf' : flags.has('force') ? '-f' : '';
      return done(['rm', option, ...(found.length ? found : ['"$INPUT"'])]);
    }
    case 'copy': case 'move': {
      const rest = [...positional];
      const from = main ?? rest.shift();
      const to = get('destination') ?? rest.shift();
      const sources = from ? paths(from) : ctx.input.length ? [...ctx.input] : ['"$INPUT"'];
      return done([kind === 'copy' ? (flags.has('recurse') ? 'cp -r' : 'cp') : 'mv', ...sources, ...(to ? paths(to) : [])]);
    }
    case 'rename': {
      const rest = [...positional];
      const from = main ?? rest.shift();
      const to = get('newname') ?? rest.shift();
      const source = from ? slashed(from.value) : '';
      const dir = source.includes('/') ? `${source.slice(0, source.lastIndexOf('/'))}/` : '';
      return done(['mv', ...(from ? paths(from) : ['"$INPUT"']), ...(to ? [quote(dir + slashed(to.value), to.vars || Boolean(from?.vars))] : [])]);
    }
    case 'cd': {
      const to = main ?? positional[0];
      return done([name === 'push-location' || name === 'pushd' ? 'pushd' : 'cd', ...(to ? paths(to) : [])]);
    }
    case 'web': {
      ctx.state.download = true;
      const out = get('outfile', 'destination');
      if (out) return done(['curl', ...positional.map(native), ...paths(out).map((p) => `> ${p}`)]);
      return done(['curl', ...args.map((w) => (/^-infile$/i.test(w.value) ? '-T' : native(w)))]);
    }
    case 'eval': {
      const text = get('command') ?? positional[0];
      if (text && !text.vars && !text.group && ctx.depth < 3) return done([describe(text.value, ctx.state, ctx.depth + 1)]);
      if (ctx.state.download || (text?.group && literals(text.group).length >= 0 && /\b(?:iwr|irm|invoke-webrequest|invoke-restmethod|curl|downloadstring)\b/i.test(ctx.state.source))) ctx.state.danger = true;
      else ctx.state.opaque = true;
      return done(['eval "$SUB"']);
    }
    case 'start': {
      const file = main ?? positional.shift();
      const list2 = get('argumentlist') ?? positional[0];
      if (!file || ctx.depth >= 3) return done(list.map(native));
      const rest = !list2 ? '' : list2.group ? literals(list2.group).join(' ') : list2.items.join(' ');
      return done([describe(`& '${file.value.replace(/'/g, "''")}' ${rest}`, ctx.state, ctx.depth + 1)]);
    }
    case 'kill': {
      const id = get('name') ?? positional[0];
      return done(['kill', ...(id ? paths(id) : ['"$INPUT"'])]);
    }
    default: {
      if (called || /[\\/]/.test(head.value)) name = commandName(head.value);
      const shown = called || NATIVE_EXT.test(head.value) ? name : native(head);
      const line = done([shown, ...args.map((w) => (w.group ? '"$SUB"' : w.items.length > 1 ? quote(w.items.join(','), w.vars) : native(w)))]);
      return commandName(head.value) === 'robocopy' ? line + mirrorWipes(args.map((w) => w.value)) : line;
    }
  }
}

// The `.env` and `.git` paths a listing at the head of a pipeline names. Only these: deleting other listed files is
// everyday cleanup, and `-Exclude .git` names what is kept.
function protectedListing(stage) {
  const [head, ...args] = stage.words;
  const none = { paths: [], recurse: false };
  if (!head || !/^(?:get-childitem|gci|ls|dir|get-item|gi)$/.test(commandName(head.value))) return none;
  if (args.some((w) => !w.quoted && /^-ex/i.test(w.value))) return none;
  const named = args.filter((w) => !w.group && !w.value.startsWith('-')).flatMap(paths);
  return { paths: named.filter((p) => /(?:^|[/'"])\.(?:env|git)(?=$|[/'".*])/i.test(p)), recurse: parameters(args).flags.has('recurse') };
}

function describeList(statements, state, depth) {
  const out = [];
  let input = [];
  let dropped = false;
  let listed;
  for (const stage of statements) {
    const piped = stage.sep === '|';
    if (!piped) input = [];
    if (!piped) listed = protectedListing(stage);
    const ctx = { state, depth, piped, input, listed };
    const before = input.length;
    const text = describeStage(stage, ctx);
    // the paths a stage names flow to the next one: `Get-Item .env | Remove-Item`
    if (!before) input.push(...stage.words.slice(1).filter((w) => !w.group && !w.value.startsWith('-')).flatMap(paths));
    if (!text) { dropped = true; continue; }
    if (out.length) out.push(piped && dropped ? ';' : stage.sep || ';');
    out.push(text);
    dropped = false;
  }
  return out.join(' ').replace(/ ; /g, '; ');
}

function describe(source, state, depth) {
  const own = { unsure: false, nested: [] };
  const { statements } = lex(straighten(source), own);
  if (own.unsure) state.unsure = true;
  const inner = own.nested.map((s) => describeList(s, state, depth)).filter(Boolean);
  return [...inner, describeList(statements, state, depth)].filter(Boolean).join('; ');
}

/**
 * Read one PowerShell command. `view` is what it does, for the guards; `defer` means a human has to decide:
 * an encoded or computed command, a disk or machine operation, or a risky word in text that cannot be read surely.
 */
export function readPowerShell(command) {
  const source = String(command ?? '');
  const state = { source, unsure: false, danger: false, opaque: false, dynamic: false, download: false };
  let view = '';
  try {
    view = source.length > 65536 ? '' : describe(source, state, 0);
    if (source.length > 65536) state.unsure = true;
  } catch { state.unsure = true; }
  const defer = state.danger || state.opaque || ((state.unsure || state.dynamic) && RISKY.test(source));
  return { view: view || (state.unsure ? source : ''), defer, unsure: state.unsure };
}

/**
 * The payload the shell guards and recorders work on. A Bash payload (and any other tool) is returned as is;
 * a PowerShell one becomes a Bash-shaped description of what it does, marked with `ukit_shell`.
 */
export function shellPayload(payload) {
  if (payload?.tool_name !== 'PowerShell') return payload;
  const command = payload.tool_input?.command;
  if (typeof command !== 'string') return { ...payload, tool_name: 'Bash', ukit_shell: 'PowerShell' };
  const read = readPowerShell(command);
  return { ...payload, tool_name: 'Bash', tool_input: { ...payload.tool_input, command: read.view }, ukit_shell: 'PowerShell', ukit_shell_source: command, ukit_shell_defer: read.defer };
}
