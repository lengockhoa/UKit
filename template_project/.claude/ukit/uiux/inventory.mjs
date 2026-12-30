// inventory.mjs — component inventory: cached per-file facts (incremental) + live usage counts + duplicate/pattern detection.
import fs from 'node:fs';
import path from 'node:path';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.nuxt', '.output', '.svelte-kit', 'coverage', 'vendor', '.ukit', '.claude', '.omp', '.codex', '.cache', '.turbo', 'target', 'Pods']);
export const MAX_SCAN = 4000; const MAX_READ = 65536;
const COMP_EXT = /\.(vue|svelte|tsx|jsx|astro)$/;
const SRC_EXT = /\.(vue|svelte|tsx|jsx|ts|js|mjs|astro|html|mdx?)$/;
const NATIVE_TAGS = new Set('address article aside audio button canvas code data details dialog embed footer form header image img input label legend link main map menu meter nav object option output progress search section select slot source summary table template textarea time title video'.split(' '));
const PATTERN_RE = /(AppShell|Layout|Sidebar|PageHeader|Breadcrumb|ResourceList|DataTable|FilterBar|Toolbar|MasterDetail|Wizard|Timeline|EmptyState|ConfirmDialog|SettingsSection|FormPage|SearchBar|ChatWorkspace|DocumentWorkspace)/;
const VARIANT_PROPS = new Set(['variant', 'size', 'color', 'intent', 'tone']);
// Bump when the facts read from a file change: cached entries are reused while the file is unchanged.
const CACHE_VERSION = 2;
export const invCachePath = (root) => path.join(root, '.ukit', 'storage', 'uiux', 'inventory.json');

const readBounded = (f) => { try { const fd = fs.openSync(f, 'r'); const b = Buffer.alloc(MAX_READ); const n = fs.readSync(fd, b, 0, MAX_READ, 0); fs.closeSync(fd); return b.toString('utf8', 0, n); } catch { return ''; } };
const fp = (f) => { try { const s = fs.statSync(f); return `${Math.round(s.mtimeMs)}:${s.size}`; } catch { return null; } };
const uniq = (a) => [...new Set(a)];
const norm = (n) => n.replace(/[-_]/g, '').toLowerCase();
const pascal = (n) => n.replace(/(^|[-_ ]+)([a-z0-9])/g, (_, __, c) => c.toUpperCase());
// Drop comments (strings and regex literals are kept) so a documented entry still starts with its key.
// A regex class is read up to 200 characters: unbounded, every unclosed `=/[` scans to the end of the line.
const LITERALS = /(\\.|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`|\/(?![*/])(?<=(?:[=(,:[!&|?]|=>|\breturn)\s*\/)(?:\\.|\[(?:\\.|[^\]\\\n]){0,200}\]|[^/\\\n[])+\/[a-z]*)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const stripComments = (s) => s.replace(LITERALS, (_, str) => str ?? ' ');
// Strings are emptied too where brackets are counted: a `')'` literal type is not one.
const blankLiterals = (s) => s.replace(LITERALS, (_, str) => (!str ? ' ' : str[0] === '\\' ? str : "''"));
// Same length as the input, so positions line up: brackets inside strings, comments and escapes disappear.
const maskLiterals = (s) => s.replace(LITERALS, (m, str) => (!str ? ' '.repeat(m.length) : str[0] === '\\' ? '  ' : str[0] + ' '.repeat(m.length - 2) + str[0]));
// A prop name is any JavaScript identifier, `tên` and `đơnGiá` included.
const IDENT = '[\\p{ID_Start}$_][\\p{ID_Continue}$]*';
const KEY_NAME = new RegExp(`^\\s*['"]?(${IDENT})['"]?\\s*[?:=,}]?`, 'u');
const MEMBER_NAME = new RegExp(`(?:^|[;,\\n{])\\s*(?:readonly\\s+)?(${IDENT})\\??\\s*[:(]`, 'gu');
const keysOfObj = (body) => { const out = []; let depth = 0; let cur = ''; const text = stripComments(body); const code = maskLiterals(text); for (let k = 0; k < text.length; k++) { if ('{[('.includes(code[k])) depth++; else if ('}])'.includes(code[k])) depth--; if (depth === 0 && code[k] === ',') { out.push(cur); cur = ''; } else cur += text[k]; } out.push(cur); return out.map((x) => KEY_NAME.exec(x)?.[1]).filter(Boolean); };
const closingAt = (s, open, close) => { let d = 0; for (let j = 0; j < s.length; j++) { if (s[j] === open) d++; else if (s[j] === close && --d === 0) return j; } return -1; };
// Text between the bracket at `i` and its partner. The raw scan is the fallback for a lone quote that masks the partner.
const balanced = (src, i, open = '{', close = '}') => { const rest = src.slice(i); let end = closingAt(maskLiterals(rest), open, close); if (end < 0) end = closingAt(rest, open, close); return end < 0 ? '' : rest.slice(1, end); };
// Only the body's own members: whatever sits inside a nested type or a parameter list is emptied first.
const ownLevel = (s) => { let d = 0; let out = ''; for (const ch of blankLiterals(s)) { if ('}])'.includes(ch)) d--; if (d === 0) out += ch; if ('{[('.includes(ch)) d++; } return out; };
const membersOf = (body) => uniq([...ownLevel(body).matchAll(MEMBER_NAME)].map((m) => m[1]));
const unionValues = (src, prop) => { const m = new RegExp(`\\b${prop}\\??\\s*:\\s*((?:\\|?\\s*['"][\\w-]+['"]\\s*)+)`).exec(src); return m ? [...m[1].matchAll(/['"]([\w-]+)['"]/g)].map((x) => x[1]) : []; };

// `forwardRef<Ref, Props>(` reads like `forwardRef(`: type arguments may nest and hold `=>`.
function dropTypeArguments(src) {
  const code = maskLiterals(src);
  const opens = [...code.matchAll(/\b(?:forwardRef|memo)\s*</g)].map((m) => m.index + m[0].length - 1);
  if (!opens.length) return src;
  // One pass pairs every bracket; searching for the end of each one in turn is quadratic.
  const close = new Map(); const stack = [];
  for (let k = opens[0]; k < code.length; k++) {
    if (code[k] === '<') stack.push(k);
    else if (code[k] === '>' && code[k - 1] !== '=' && stack.length) close.set(stack.pop(), k);
  }
  let out = ''; let from = 0;
  for (const open of opens) {
    if (open < from || !close.has(open)) continue;
    out += src.slice(from, open); from = close.get(open) + 1;
  }
  return out + src.slice(from);
}

function extractProps(src, framework, name) {
  let props = [];
  if (framework === 'vue') {
    let i = src.indexOf('defineProps<');
    if (i >= 0) { const j = src.indexOf('{', i); props = membersOf(balanced(src, j)); if (!props.length) { const nm = new RegExp(`(?:interface|type)\\s+Props\\b[^{]*\\{`).exec(src); if (nm) props = membersOf(balanced(src, nm.index + nm[0].length - 1)); } }
    else if ((i = src.indexOf('defineProps(')) >= 0) { const rest = src.slice(i + 12).trimStart(); if (rest[0] === '{') props = keysOfObj(balanced(rest, 0)); else if (rest[0] === '[') props = [...balanced(rest, 0, '[', ']').matchAll(/['"]([\w-]+)['"]/g)].map((m) => m[1]); }
    else if ((i = src.search(/\bprops\s*:\s*[{[]/)) >= 0) { const j = src.slice(i).search(/[{[]/) + i; props = src[j] === '{' ? keysOfObj(balanced(src, j)) : [...balanced(src, j, '[', ']').matchAll(/['"]([\w-]+)['"]/g)].map((m) => m[1]); }
  } else if (framework === 'svelte') {
    props = [...src.matchAll(new RegExp(`export\\s+let\\s+(${IDENT})`, 'gu'))].map((m) => m[1]);
    for (const m of src.matchAll(/let\s*\{/g)) {
      const at = m.index + m[0].length - 1;
      const body = balanced(src, at);
      if (/^\s*(?::[^=]+)?=\s*\$props\(\)/.test(src.slice(at + body.length + 2))) { props.push(...keysOfObj(body)); break; }
    }
  } else {
    const iface = new RegExp(`(?:interface|type)\\s+(?:${name}Props|Props)\\b[^{=]*=?\\s*\\{`).exec(src);
    if (iface) props = membersOf(balanced(src, iface.index + iface[0].length - 1));
    if (!props.length) { const code = dropTypeArguments(src); const d = /(?:function\s+[A-Z]\w*|const\s+[A-Z]\w*\s*=\s*(?:(?:(?:React\.)?(?:memo|forwardRef)\(\s*)+|\())\s*(?:<[^>]*>)?\(?\s*\{/.exec(code); if (d) props = keysOfObj(balanced(code, d.index + d[0].length - 1)); }
  }
  return uniq(props);
}

export function analyzeFile(src, framework, name) {
  const props = extractProps(src, framework, name);
  const variants = {};
  for (const p of props) if (VARIANT_PROPS.has(p)) variants[p] = unionValues(src, p);
  const slots = [];
  if (framework === 'vue') {
    for (const m of src.matchAll(/<slot\b([^>]*)>/g)) slots.push(/name=["']([^"']+)["']/.exec(m[1])?.[1] ?? 'default');
    const ds = src.indexOf('defineSlots<'); if (ds >= 0) slots.push(...membersOf(balanced(src, src.indexOf('{', ds))));
    for (const m of src.matchAll(/\$slots\.([\w-]+)/g)) slots.push(m[1]);
  } else if (framework === 'svelte') for (const m of src.matchAll(/<slot\b([^>]*)>/g)) slots.push(/name=["']([^"']+)["']/.exec(m[1])?.[1] ?? 'default');
  else {
    if (/\bchildren\b/.test(src)) slots.push('children');
    for (const m of src.matchAll(/\b(render[A-Z]\w*)\s*[?:]/g)) slots.push(m[1]);
  }
  const emits = [];
  const de = src.indexOf('defineEmits'); if (de >= 0) { const seg = src.slice(de, de + 600); emits.push(...[...seg.matchAll(/['"]([\w:-]+)['"]/g)].map((m) => m[1]), ...[...seg.matchAll(/\(\s*e\s*:\s*['"]([\w:-]+)['"]/g)].map((m) => m[1])); }
  for (const m of src.matchAll(/\bemit\(\s*['"]([\w:-]+)['"]/g)) emits.push(m[1]);
  for (const m of src.matchAll(/dispatch\(\s*['"]([\w:-]+)['"]/g)) emits.push(m[1]);
  const lim = /@limitation\s+(.+)|Known limitations?:?\s*(.+)/i.exec(src);
  return {
    props, variants, slots: uniq(slots), emits: uniq(emits),
    tokenDeps: {
      cssVars: uniq([...src.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1])).length,
      themeClasses: (src.match(/\b(?:bg|text|border|ring|fill|stroke|from|to|via)-(?:primary|secondary|accent|muted|background|foreground|surface|destructive|success|warning|danger|card|popover|border|input)\b/g) ?? []).length,
      rawHex: (src.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []).length,
    },
    a11y: uniq([...(/\brole=/.test(src) ? ['role'] : []), ...(/\baria-[a-z]+/.test(src) ? ['aria'] : []), ...(/<button\b/.test(src) ? ['button'] : []), ...(/<dialog\b/.test(src) ? ['dialog'] : []), ...(/from\s+['"](?:@radix-ui\/|@headlessui\/|reka-ui|react-aria|@ark-ui\/)/.test(src) ? ['headless'] : [])]),
    limitations: lim ? (lim[1] ?? lim[2]).trim().slice(0, 160) : null,
  };
}

const frameworkOf = (f) => (f.endsWith('.vue') ? 'vue' : f.endsWith('.svelte') ? 'svelte' : f.endsWith('.astro') ? 'astro' : 'react');

function listFiles(root, rel) {
  const out = []; const rec = (d) => { let ents; try { ents = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch { return; } for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) { const r = `${d}/${e.name}`; if (e.isDirectory()) { if (!SKIP.has(e.name) && out.length < 2000) rec(r); } else out.push(r); } };
  rec(rel); return out;
}

function kindOf(rel, name, dirKind) {
  if (dirKind) return dirKind;
  if (/(^|\/)layouts?\//.test(rel) || /Layout$/.test(name)) return 'layout';
  if (PATTERN_RE.test(name) || PATTERN_RE.test(rel)) return 'pattern';
  return 'component';
}

/** Build/refresh the cached per-file inventory. Usage counts are NOT cached — see computeUsage. */
export function buildInventory(root, ctx = {}, { refresh = false } = {}) {
  const cp = invCachePath(root);
  let cache = null; if (!refresh) try { cache = JSON.parse(fs.readFileSync(cp, 'utf8')); } catch { /* none */ }
  if (cache?.version !== CACHE_VERSION) cache = null;
  const old = new Map((cache?.components ?? []).map((c) => [c.path, c]));
  const dirs = (ctx.componentDirs ?? []).map((d) => [d.path, null]);
  const extra = ['layouts', 'composables', 'hooks'];
  for (const base of ['', 'src/', 'app/']) for (const e of extra) if (fs.existsSync(path.join(root, base + e)) && !dirs.some(([p]) => p === base + e)) dirs.push([base + e, e === 'layouts' ? 'layout' : e === 'hooks' ? 'hook' : 'composable']);
  const components = []; const seen = new Set(); let reused = 0; let parsed = 0;
  for (const [dir, dirKind] of dirs) {
    for (const rel of listFiles(root, dir)) {
      if (seen.has(rel) || /\.(stories|test|spec)\./.test(rel)) continue;
      const isCode = dirKind === 'hook' || dirKind === 'composable' ? /\.(ts|js|tsx|jsx|mjs)$/.test(rel) : COMP_EXT.test(rel);
      if (!isCode) continue;
      seen.add(rel);
      const base = path.posix.basename(rel); const stem = base.replace(/\.[^.]+$/, '');
      const name = dirKind === 'hook' || dirKind === 'composable' ? stem : /^(index|\+page|page)$/i.test(stem) ? pascal(path.posix.basename(path.posix.dirname(rel))) : pascal(stem);
      const docs = listDocs(root, rel, stem);
      const key = `${fp(path.join(root, rel))}|${docs.map((d) => `${d}=${fp(path.join(root, d))}`).join(',')}`;
      const o = old.get(rel);
      if (o && o.fingerprint === key) { components.push(o); reused++; continue; }
      parsed++;
      const framework = dirKind === 'hook' || dirKind === 'composable' ? (ctx.framework ?? 'unknown') : frameworkOf(rel);
      const info = dirKind === 'hook' || dirKind === 'composable' ? analyzeFile(readBounded(path.join(root, rel)), 'react', name) : analyzeFile(readBounded(path.join(root, rel)), framework, name);
      const kind = kindOf(rel, name, dirKind);
      components.push({ name, path: rel, kind, framework, pattern: kind === 'pattern' || (kind !== 'hook' && kind !== 'composable' && (PATTERN_RE.test(name) || PATTERN_RE.test(rel))), ...info, docs, fingerprint: key });
    }
  }
  const inv = { components, indexed: components.length, cache: cache && !refresh ? (parsed ? 'partial' : 'hit') : refresh ? 'refresh' : 'miss', reused, parsed };
  try { fs.mkdirSync(path.dirname(cp), { recursive: true }); fs.writeFileSync(cp, `${JSON.stringify({ version: CACHE_VERSION, at: new Date().toISOString(), components }, null, 1)}\n`); } catch { /* best-effort */ }
  return inv;
}

function listDocs(root, rel, stem) {
  const d = path.posix.dirname(rel); let ents = []; try { ents = fs.readdirSync(path.join(root, d)); } catch { /* ignore */ }
  const re = new RegExp(`^${stem.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.stories\\.[a-z]+|\\.mdx?)$`);
  return ents.filter((e) => re.test(e)).sort().map((e) => `${d}/${e}`);
}

/** Live, uncached usage scan: bounded by MAX_SCAN files and 64 KB each. Returns Map path -> count and a truncated flag. */
export function computeUsage(root, components) {
  const counts = new Map(components.map((c) => [c.path, 0])); let truncated = false; let n = 0;
  const byName = new Map(); for (const c of components) { if (c.kind === 'hook' || c.kind === 'composable') continue; (byName.get(c.name) ?? byName.set(c.name, []).get(c.name)).push(c); }
  const hooks = components.filter((c) => c.kind === 'hook' || c.kind === 'composable');
  const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const esc = (s) => s.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&'); // route files give names such as [userId]
  const rec = (d) => {
    if (truncated) return; let ents; try { ents = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch { return; }
    for (const e of ents.sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory()) { if (!SKIP.has(e.name)) rec(d ? `${d}/${e.name}` : e.name); continue; }
      const rel = d ? `${d}/${e.name}` : e.name;
      if (!SRC_EXT.test(e.name) || /\.(stories|test|spec)\./.test(e.name)) continue;
      if (n >= MAX_SCAN) { truncated = true; return; } n++;
      const src = readBounded(path.join(root, rel));
      for (const [raw, list] of byName) {
        const name = esc(raw); const k = kebab(raw); const tag = NATIVE_TAGS.has(k) ? '' : `|<${esc(k)}[\\s/>]`; // `<button>` is the HTML element, not Button
        const used = new RegExp(`import\\s+(?:[\\w$]+\\s*,\\s*)?(?:[\\w$]+|\\{[^}]*\\b${name}\\b[^}]*\\})\\s+from\\s+['"][^'"]*\\/${name}(?:\\.\\w+)?['"]|import\\s+${name}\\b|\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*['"][^'"]+['"]|<${name}[\\s/>]${tag}|components\\/${name}\\b`).test(src);
        if (!used) continue;
        for (const c of list) if (c.path !== rel) counts.set(c.path, counts.get(c.path) + 1);
      }
      for (const h of hooks) if (h.path !== rel && new RegExp(`\\b${esc(h.name)}\\s*\\(`).test(src)) counts.set(h.path, counts.get(h.path) + 1);
    }
  };
  rec('');
  return { counts, truncated };
}

const singular = (n) => n.replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[\s_-]+/).map((w) => w.toLowerCase().replace(/(?<=[a-z]{3})s$/, '')).join('');
const sim = (a, b) => { const x = norm(a); const y = norm(b); if (x === y) return true; if (singular(a) === singular(b)) return true; const short = x.length < y.length ? x : y; const long = short === x ? y : x; if (short.length >= 3 && long.startsWith(short) && long.length - short.length <= 4) return true; const strip = (s) => s.replace(/[aeiou]/g, ''); return strip(x) === strip(y) && x.length >= 3; };
const same = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

export function findDuplicates(components) {
  const list = components.filter((c) => c.kind === 'component' || c.kind === 'pattern'); const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = list[i]; const b = list[j]; if (a.path === b.path) continue;
    if (norm(a.name) === norm(b.name)) out.push({ names: [a.name, b.name], paths: [a.path, b.path], reason: 'same name in different paths' });
    else if (sim(a.name, b.name) && a.props.length && same(a.props, b.props)) out.push({ names: [a.name, b.name], paths: [a.path, b.path], reason: 'similar name and identical props' });
  }
  return out.slice(0, 40);
}

/** Full query result: cached inventory + live usage + duplicates, optionally filtered. */
export function queryInventory(inv, q = '', usage = null) {
  const s = String(q ?? '').toLowerCase();
  const comps = inv.components.map((c) => ({ ...c, used: usage ? usage.counts.get(c.path) ?? 0 : null }));
  const match = !s ? comps : comps.filter((c) => c.name.toLowerCase().includes(s) || c.kind === s || c.props.some((p) => p.toLowerCase().includes(s)));
  const dups = findDuplicates(inv.components).filter((d) => !s || d.names.some((n) => n.toLowerCase().includes(s)));
  return { components: match, duplicates: dups, indexed: inv.components.length, usageTruncated: Boolean(usage?.truncated) };
}
