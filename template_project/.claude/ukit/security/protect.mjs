// protect.mjs — Protected Core Registry + change boundaries (enforced by batch.mjs, not advisory).
// classifyPath(rel, registry, opts) -> 'protected' | 'business-logic' | 'unprotected' | 'uncertain'.
// Writes are allowed only for 'unprotected' (explicit owner glob); 'uncertain' fails closed; reads are never gated.
// extractSignatures() is REGEX-LEVEL (no parser): it catches renamed/removed/re-parameterised public symbols in
// common declaration styles, not every language construct (decorators, overload sets, macro-generated exports,
// methods of nested/indented classes in Python, constructors in Java are not tracked). Treat it as a tripwire.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REGISTRY_REL = '.ukit/security/protected-core.json';
export const CLASSES = Object.freeze(['protected', 'business-logic', 'unprotected', 'uncertain']);

const arr = (v) => (typeof v === 'string' ? arr([v]) : Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);

/** Load the owner-confirmed registry; missing/corrupt/unknown version -> null (everything 'uncertain'). */
export function loadRegistry(root) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, REGISTRY_REL), 'utf8').replace(/^\uFEFF/, ''));
    if (!j || j.version !== 1) return null;
    return {
      version: 1, protected: arr(j.protected), unprotected: arr(j.unprotected), businessLogic: arr(j.businessLogic),
      confirmedBy: j.confirmedBy || null, confirmedAt: j.confirmedAt || null,
    };
  } catch { return null; }
}

// ── glob: ** (any depth) * (within a segment) ? (one char). Slash-less pattern matches a basename anywhere.
export function globToRegExp(glob, caseSensitive = false) {
  let g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  const rooted = g.startsWith('/'); // gitignore-style "/src/core" is anchored at the repo root
  g = g.replace(/^\/+/, '');
  if (g.endsWith('/')) g += '**';
  const anywhere = !rooted && !g.includes('/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${anywhere ? '(?:^|/)' : '^'}${re}$`, caseSensitive ? '' : 'i'); // restrictive rules match case-insensitively (macOS/Windows filesystems); unprotected never widens
}
/** True when rel (or any ancestor directory of it) matches the glob — so `src/core` covers its whole tree. */
export function matchGlob(glob, rel, caseSensitive = false) {
  const hit = (g, r) => {
    const re = globToRegExp(g, caseSensitive);
    const parts = r.split('/');
    return parts.some((_, i) => re.test(parts.slice(0, i + 1).join('/')));
  };
  // macOS lists accented names decomposed while owners type them composed: restrictive rules match as written or composed
  return hit(String(glob), String(rel)) || (!caseSensitive && hit(String(glob).normalize('NFC'), String(rel).normalize('NFC')));
}
const anyMatch = (globs, rel, cs = false) => (globs || []).some((g) => matchGlob(g, rel, cs));

export function normalizeRel(rel) {
  let n = String(rel ?? '').replace(/\\/g, '/');
  if (!n || path.isAbsolute(n) || /^[A-Za-z]:/.test(n)) return null;
  n = path.posix.normalize(n).replace(/^\.\//, '');
  if (!n || n === '.' || n === '..' || n.startsWith('../')) return null;
  return n;
}

// ── always-protected rules (independent of the registry)
const LOCK = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|poetry\.lock|Pipfile\.lock|uv\.lock|go\.sum|Cargo\.lock|Gemfile\.lock|packages\.lock\.json|gradle\.lockfile)$/i;
const MANIFEST = /(^|\/)(package\.json|composer\.json|pyproject\.toml|requirements[\w.-]*\.txt|requirements[^/]*\/[^/]+\.txt|Pipfile|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|[\w.-]+\.csproj)$/i;
const TESTLIKE = /(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[\w]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$/i;
// PascalCase test classes are case-sensitive: /i would also match latest.php, Contest.java, Attest.java
const TESTLIKE_CLASS = /Tests?\.(php|java)$/;
const RULES = [
  ['tool-or-vcs-state', /(^|\/)(\.git|\.ukit|\.claude|\.omp|\.codex)(\/|$)/i],
  ['schema-migration', /(^|\/)(migrations?|alembic|db\/migrate)\/|\.sql$|(^|\/)(schema\.prisma|schema\.rb)$/i],
  ['ci-config', /(^|\/)(\.github\/workflows|\.circleci)\/|(^|\/)(\.gitlab-ci\.yml|Jenkinsfile|azure-pipelines\.yml|\.travis\.yml|bitbucket-pipelines\.yml|\.drone\.yml)$/i],
  ['security-ignore-file', /(^|\/)(\.gitleaksignore|\.trivyignore|\.semgrepignore|osv-scanner\.toml|\.snyk|\.betterleaksignore)$/i],
  ['vendor-or-generated', /(^|\/)(vendor|node_modules|dist|build|generated|__generated__|\.next|coverage)\/|\.min\.(js|css)$|\.generated\.|\.pb\.go$|_pb2\.py$/i],
];
export const isLockfile = (rel) => LOCK.test(rel);
export const isManifest = (rel) => MANIFEST.test(rel);
const testLike = (p) => TESTLIKE.test(p) || TESTLIKE_CLASS.test(p);
export const isTestLike = (rel) => testLike(rel);

function realState(root, rel) {
  try {
    const rr = fs.realpathSync(root);
    const abs = path.resolve(rr, rel);
    let cur = abs; const rest = [];
    for (;;) {
      try { fs.lstatSync(cur); break; } catch { /* walk up to the nearest existing ancestor */ }
      rest.unshift(path.basename(cur)); const up = path.dirname(cur); if (up === cur) break; cur = up;
    }
    let real;
    try { real = path.join(fs.realpathSync(cur), ...rest); } catch { return { inside: false, linked: true }; } // dangling link
    const inside = real === rr || real.startsWith(rr + path.sep);
    return { inside, linked: real !== abs };
  } catch { return { inside: false, linked: true }; }
}

// Files pulled in by -r/-c/--requirement/--constraint from root requirements files are manifests too.
// The scan follows only the simple, unambiguous form of an include. Anything pip might read as an include that we
// cannot resolve exactly marks the scan truncated, and a truncated scan fails closed (see classifyDetail).
const INC_RE = /^(?:-r|-c|--requirement|--constraint)(?:\s+|=)?(?:"([^"]+)"|'([^']+)'|([^\s"']+))$/;
// any token pip could parse as -r/-c: attached (-rx), abbreviated long options (--req, --con), anywhere on the line
const prefixes = (w, min) => Array.from({ length: w.length - min + 1 }, (_, i) => w.slice(0, min + i)).join('|');
const INC_TOKEN = new RegExp(`(?:^|\\s)(?:-[a-zA-Z]*[rc]|--(?:${prefixes('requirement', 3)}|${prefixes('constraint', 3)})(?=[\\s=]|$))`);
const MAX_INCLUDES = 50;
const REQ_SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'vendor', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.ukit', '.cache', '.turbo', 'bower_components']);
const REQ_ROOT_FILE = /^requirements[\w.-]*\.txt$/i;
const REQ_ROOT_DIR = /^requirements[^/]*$/i;
/** pip's join_lines: a trailing backslash continues the line unless the line is a full-line comment. */
function pipLogicalLines(text) {
  const out = []; let cur = null;
  // Python str.splitlines() boundaries (pip): \r\n, \r, \n, \v, \f, \x1c-\x1e, \x85, \u2028, \u2029
  for (const line of text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/)) {
    const comment = /^\s*#/.test(line);
    if (!line.endsWith('\\') || comment) { if (cur !== null) { out.push(cur + (comment ? '' : line)); cur = null; } else out.push(comment ? '' : line); }
    else cur = (cur ?? '') + line.slice(0, -1);
  }
  if (cur !== null) out.push(cur);
  return out;
}
/** Files pulled in via -r/-c/--requirement/--constraint from any requirements*.txt or requirements*\/*.txt
 *  in the repo, resolved relative to the includer, inside root only. `.truncated` = the result is not provable. */
export function requirementIncludeTargets(root) {
  let rr; try { rr = fs.realpathSync(root); } catch { return new Set(); }
  const out = new Set();
  const roots = [];
  const ls = (d) => { try { return fs.readdirSync(path.join(rr, d), { withFileTypes: true }); } catch (e) { if (e?.code !== 'ENOENT') out.truncated = true; return []; } };
  const stack = [['', 0]]; let visited = 0;
  while (stack.length) {
    if (visited++ >= 20000) { out.truncated = true; break; }
    const [d, depth] = stack.pop();
    for (const e of ls(d)) {
      const rel = d ? `${d}/${e.name}` : e.name;
      // a symlinked requirements file/dir is read by pip but not followed here: fail closed
      if (e.isSymbolicLink() && (REQ_ROOT_FILE.test(e.name) || REQ_ROOT_DIR.test(e.name))) { out.truncated = true; continue; }
      if (e.isFile() && REQ_ROOT_FILE.test(e.name)) roots.push(rel);
      else if (e.isDirectory() && REQ_ROOT_DIR.test(e.name)) {
        for (const f of ls(rel)) {
          if (!/\.txt$/i.test(f.name)) continue;
          if (f.isSymbolicLink()) out.truncated = true; else if (f.isFile()) roots.push(`${rel}/${f.name}`);
        }
      }
      // no depth cap: the visited bound above is the only limit, and hitting it marks the scan truncated
      if (e.isDirectory() && !REQ_SKIP.has(e.name)) stack.push([rel, depth + 1]);
    }
  }
  const seen = new Set(roots); const queue = [...roots]; let n = 0;
  while (queue.length) {
    if (n++ >= MAX_INCLUDES * 4) { out.truncated = true; break; }
    const f = queue.shift(); let buf;
    try { buf = fs.readFileSync(path.join(rr, f)); } catch (e) { if (e?.code !== 'ENOENT') out.truncated = true; continue; }
    // pip honours BOMs and coding declarations; anything but clean UTF-8 cannot be parsed reliably here
    if ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff)) { out.truncated = true; continue; }
    const text = buf.toString('utf8').replace(/^\uFEFF/, '');
    if (text.includes('\uFFFD') || /^#.*coding[:=]\s*(?!utf-?8\b)[\w.-]+/im.test(text.split(/\r\n|[\n\r]/, 2).join('\n'))) { out.truncated = true; continue; }
    const dir = path.posix.dirname(f);
    for (const raw of pipLogicalLines(text)) {
      const line = raw.replace(/(^|\s)#.*$/, '').trim();
      if (!line) continue;
      // pip expands ${VAR} before parsing: a variable in any non-URL token could become an include
      if (line.split(/\s+/).some((tok) => tok.includes('${') && !tok.includes('://'))) { out.truncated = true; continue; }
      const m = INC_RE.exec(line);
      if (!m) { if (line.startsWith('-') && INC_TOKEN.test(line)) out.truncated = true; continue; }
      let target = m[1] ?? m[2] ?? m[3];
      if (target.includes('${')) { out.truncated = true; continue; }
      if (/^file:/i.test(target)) { try { target = fileURLToPath(target); } catch { out.truncated = true; continue; } }
      else if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target)) continue; // remote URL: not a repo file
      let t;
      if (path.isAbsolute(target)) {
        const abs = path.resolve(target);
        if (abs !== rr && !abs.startsWith(rr + path.sep)) continue; // outside the repo
        t = path.relative(rr, abs).split(path.sep).join('/');
      } else t = path.posix.normalize(dir === '.' ? target : `${dir}/${target}`);
      if (!t || t === '.' || t.startsWith('../') || seen.has(t)) continue;
      seen.add(t); out.add(t); queue.push(t);
      if (out.size > MAX_INCLUDES * 4) { out.truncated = true; return out; }
    }
  }
  return out;
}

// a cut-short include scan cannot prove ANY file is not an include target (pip reads -r/-c targets of any name,
// even constraints.py): fail closed for every path. Only pathological repos (>20000 dirs or >200 includes) truncate.
const includedRequirement = (set, n) => set.has(n) || set.truncated === true;

/** True for a pip requirements file: requirements*.txt, requirements*\/*.txt, or a -r/-c include target. */
export function isRequirementsFile(rel, root) {
  const n = normalizeRel(rel);
  if (!n) return false;
  if (/(^|\/)requirements[\w.-]*\.txt$/i.test(n) || /(^|\/)requirements[^/]*\/[^/]+\.txt$/i.test(n)) return true;
  return !!root && includedRequirement(requirementIncludeTargets(root), n);
}

/** {class, reason}. opts: {root, depOps[], createTests[]} — depOps unlock manifests/lockfiles, createTests unlock NEW test files. */
export function classifyDetail(rel, registry, opts = {}) {
  const n = normalizeRel(rel);
  if (!n) return { class: 'protected', reason: 'outside-root' };
  if (opts.root) {
    const s = realState(opts.root, n);
    if (!s.inside) return { class: 'protected', reason: 'symlink-escapes-root' };
    if (s.linked) return { class: 'protected', reason: 'reached-through-symlink' };
  }
  for (const [reason, re] of RULES) if (re.test(n)) return { class: 'protected', reason };
  let explicit = null;
  let included = false;
  if (opts.root && !LOCK.test(n) && !MANIFEST.test(n)) {
    const inc = requirementIncludeTargets(opts.root);
    // truncated scan: the path MIGHT be an include target but nothing proves it is one, so a declared dep op
    // must not unlock it (it would turn any file editable) — stay protected
    if (!inc.has(n) && inc.truncated === true) return { class: 'protected', reason: 'include-scan-truncated' };
    included = inc.has(n);
  }
  if (LOCK.test(n) || MANIFEST.test(n) || included) {
    // an owner-protected manifest stays protected even under a declared dep op
    if (registry && anyMatch(registry.protected, n)) return { class: 'protected', reason: 'registry-protected' };
    if (opts.depOps && opts.depOps.length) explicit = 'dependency-operation';
    else return { class: 'protected', reason: LOCK.test(n) ? 'lockfile' : 'manifest' };
  }
  if (testLike(n)) {
    const isNew = (opts.createTests || []).includes(n) && !(opts.root && fs.existsSync(path.join(opts.root, n)));
    if (isNew && registry && anyMatch(registry.protected, n)) return { class: 'protected', reason: 'registry-protected' };
    if (isNew) explicit = 'new-test-file';
    else return { class: 'protected', reason: 'existing-test-file' };
  }
  if (explicit) return { class: 'unprotected', reason: explicit };
  if (!registry) return { class: 'uncertain', reason: 'no-registry' };
  if (anyMatch(registry.protected, n)) return { class: 'protected', reason: 'registry-protected' };
  if (anyMatch(registry.businessLogic, n)) return { class: 'business-logic', reason: 'registry-business-logic' };
  if (anyMatch(registry.unprotected, n, true)) return { class: 'unprotected', reason: 'registry-unprotected' };
  return { class: 'uncertain', reason: 'not-classified' };
}
export const classifyPath = (rel, registry, opts) => classifyDetail(rel, registry, opts).class;

// ── read-only core candidates for the owner to confirm (NEVER applied automatically)
const CORE_DIRS = /^(core|engine|domain|kernel|models?|entities|billing|pricing|ledger|workflow|state|migrations|schema)$/i;
export function suggestCoreCandidates(root, { maxDepth = 4, maxEntries = 20000 } = {}) {
  const out = []; let seen = 0;
  const skip = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', '.ukit', '.cache', '.claude']);
  const walk = (dir, rel, depth) => {
    if (depth > maxDepth || seen > maxEntries) return;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      seen++;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink() || skip.has(e.name)) continue;
      if (e.isDirectory()) {
        const svc = /^services?$/i.test(path.basename(rel)) && /^(billing|pricing|ledger|payments?)$/i.test(e.name);
        if (CORE_DIRS.test(e.name) || svc) out.push({ path: r, glob: `${r}/**`, kind: 'dir', reason: `directory named ${e.name}` });
        walk(path.join(dir, e.name), r, depth + 1);
      } else if (/\.sql$/i.test(e.name) || /^schema\.prisma$/.test(e.name) || /^openapi[\w.-]*\.(ya?ml|json)$/i.test(e.name)) {
        out.push({ path: r, glob: r, kind: 'file', reason: 'schema/contract file' });
      }
    }
  };
  walk(root, '', 0);
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    const entries = new Set();
    if (typeof pkg.main === 'string') entries.add(pkg.main);
    const ex = (v) => { if (typeof v === 'string') entries.add(v); else if (v && typeof v === 'object') Object.values(v).forEach(ex); };
    ex(pkg.exports);
    for (const e of entries) { const n = normalizeRel(e); if (n) out.push({ path: n, glob: n, kind: 'file', reason: 'public API entry (package.json main/exports)' }); }
  } catch { /* no package.json */ }
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

// ── exported-signature extraction (see header limitation)
const sq = (s) => String(s ?? '').replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|#[^\n]*/g, '').replace(/\s+/g, ' ').replace(/\s*([,:=()<>|?{}\[\]])\s*/g, '$1').trim();
function each(re, text, fn) { re.lastIndex = 0; let m; while ((m = re.exec(text))) fn(m); }

export function extractSignatures(file, text) {
  const ext = path.extname(String(file)).toLowerCase();
  const out = new Set(); const t = String(text ?? '');
  if (/^\.(m?[jt]sx?|cjs)$/.test(ext)) {
    each(/^\s*export\s+(default\s+)?(?:async\s+)?function\s*\*?\s*([\w$]+)?\s*\(([^)]*)\)/gm, t, (m) => out.add(`fn ${m[2] || (m[1] ? 'default' : '')}(${sq(m[3])})`));
    each(/^\s*export\s+(?:default\s+)?(?:abstract\s+)?class\s+([\w$]+)(\s+extends\s+[\w$.]+)?/gm, t, (m) => out.add(`class ${m[1]}${sq(m[2])}`));
    each(/^\s*export\s+(?:declare\s+)?(?:interface|type|enum)\s+([\w$]+)/gm, t, (m) => out.add(`type ${m[1]}`));
    each(/^\s*export\s+(?:const|let|var)\s+([\w$]+)\s*(?::[^=\n]+)?=\s*(?:async\s*)?(?:\(([^)]*)\)|([\w$]+))\s*=>/gm, t, (m) => out.add(`fn ${m[1]}(${sq(m[2] ?? m[3])})`));
    each(/^\s*export\s+(?:const|let|var)\s+([\w$]+)/gm, t, (m) => { if (![...out].some((s) => s.startsWith(`fn ${m[1]}(`))) out.add(`var ${m[1]}`); });
    each(/^\s*export\s*\{([^}]*)\}(?:\s*from\s*['"]([^'"]+)['"])?/gm, t, (m) => m[1].split(',').map((s) => s.trim().replace(/^type\s+/, '')).filter(Boolean).forEach((s) => out.add(`export ${s.split(/\s+as\s+/).pop()}${m[2] ? ` from ${m[2]}` : ''}`)));
    each(/^\s*export\s*\*\s*(?:as\s+[\w$]+\s*)?from\s*['"]([^'"]+)['"]/gm, t, (m) => out.add(`reexport * from ${m[1]}`));
    each(/\bmodule\.exports\s*=\s*\{([^}]*)\}/g, t, (m) => m[1].split(',').map((s) => s.trim().split(/[:(\s]/)[0]).filter(Boolean).forEach((s) => out.add(`cjs ${s}`)));
    each(/\bmodule\.exports\s*=\s*(?:async\s+)?function\s*([\w$]*)\s*\(([^)]*)\)/g, t, (m) => out.add(`cjs default ${m[1]}(${sq(m[2])})`));
    each(/\b(?:module\.)?exports\.([\w$]+)\s*=\s*(?:async\s+)?(?:function\s*[\w$]*\s*\(([^)]*)\)|\(([^)]*)\)\s*=>)?/g, t, (m) => out.add(`cjs ${m[1]}${m[2] != null || m[3] != null ? `(${sq(m[2] ?? m[3])})` : ''}`));
  } else if (ext === '.py') {
    each(/^(?:async\s+)?def\s+([A-Za-z]\w*)\s*\(([^)]*)\)\s*(->\s*[^:\n]+)?:/gm, t, (m) => out.add(`def ${m[1]}(${sq(m[2])})${sq(m[3])}`));
    each(/^class\s+([A-Za-z]\w*)\s*(\([^)]*\))?:/gm, t, (m) => out.add(`class ${m[1]}${sq(m[2])}`));
  } else if (ext === '.php') {
    each(/(?:(public|protected|private)\s+)?(?:(?:static|final|abstract)\s+)*function\s+&?(\w+)\s*\(([^)]*)\)(\s*:\s*\??[\\\w|]+)?/g, t, (m) => { if (m[1] !== 'private') out.add(`function ${m[2]}(${sq(m[3])})${sq(m[4])}`); });
    each(/^\s*(?:(?:abstract|final)\s+)*(?:class|interface|trait|enum)\s+(\w+)(\s+extends\s+[\w\\]+)?/gm, t, (m) => out.add(`class ${m[1]}${sq(m[2])}`));
  } else if (ext === '.go') {
    each(/^func\s+(?:\(([^)]*)\)\s*)?([A-Z]\w*)\s*(?:\[[^\]]*\])?\(([^)]*)\)\s*([^{\n]*)/gm, t, (m) => out.add(`func ${m[1] ? `(${sq(m[1])})` : ''}${m[2]}(${sq(m[3])})${sq(m[4])}`));
    each(/^type\s+([A-Z]\w*)/gm, t, (m) => out.add(`type ${m[1]}`));
  } else if (ext === '.java') {
    each(/^\s*public\s+(?:(?:static|final|abstract|synchronized|default)\s+)*([\w<>\[\],.?]+(?:\s*<[^>]*>)?)\s+(\w+)\s*\(([^)]*)\)/gm, t, (m) => out.add(`method ${m[2]}(${sq(m[3])}):${sq(m[1])}`));
    each(/^\s*public\s+(?:(?:abstract|final|static)\s+)*(class|interface|enum|record)\s+(\w+)/gm, t, (m) => out.add(`${m[1]} ${m[2]}`));
  }
  return [...out].sort();
}

// ── suppression markers: scanner/linter silencing added to make a finding "go away"
export const SUPPRESSIONS = Object.freeze([
  ['nosemgrep', /\bnosemgrep\b/g], ['gitleaks:allow', /gitleaks:allow/g], ['betterleaks:allow', /betterleaks:allow/g],
  ['nosec', /\bnosec\b/gi], ['eslint-disable-security', /eslint-disable[\w-]*[^\n]*security/gi],
  ['SuppressWarnings-security', /@SuppressWarnings\s*\([^)]*(security|"all"|squid)/gi], ['NOSONAR', /\bNOSONAR\b/g],
  ['trivy:ignore', /trivy:ignore/g], ['osv-ignore', /IgnoredVulns|osv-scanner:\s*ignore/g],
  ['noqa-security', /noqa:\s*S\d+/gi], ['detect-secrets-allowlist', /pragma:\s*allowlist\s+secret/gi],
  ['codeql-suppress', /lgtm\[|codeql\[[^\]]*\]/gi], ['snyk-ignore', /snyk:ignore/g],
]);
export function countSuppressions(text) {
  const out = {}; const t = String(text ?? '');
  for (const [name, re] of SUPPRESSIONS) { re.lastIndex = 0; const n = (t.match(re) || []).length; if (n) out[name] = n; }
  return out;
}
export const detectSuppressions = (text) => Object.keys(countSuppressions(text));
/** Marker names whose count grew from before -> after. */
export function addedSuppressions(before, after) {
  const b = countSuppressions(before); const a = countSuppressions(after);
  return Object.keys(a).filter((k) => a[k] > (b[k] || 0));
}
