// protect.mjs — Protected Core Registry + change boundaries (enforced by batch.mjs, not advisory).
// classifyPath(rel, registry, opts) -> 'protected' | 'business-logic' | 'unprotected' | 'uncertain'.
// Writes are allowed only for 'unprotected' (explicit owner glob); 'uncertain' fails closed; reads are never gated.
// extractSignatures() is REGEX-LEVEL (no parser): it catches renamed/removed/re-parameterised public symbols in
// common declaration styles, not every language construct (decorators, overload sets, macro-generated exports,
// methods of nested/indented classes in Python, constructors in Java are not tracked). Treat it as a tripwire.
import fs from 'node:fs';
import path from 'node:path';

export const REGISTRY_REL = '.ukit/security/protected-core.json';
export const CLASSES = Object.freeze(['protected', 'business-logic', 'unprotected', 'uncertain']);

const arr = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()) : []);

/** Load the owner-confirmed registry; missing/corrupt/unknown version -> null (everything 'uncertain'). */
export function loadRegistry(root) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(root, REGISTRY_REL), 'utf8'));
    if (!j || j.version !== 1) return null;
    return {
      version: 1, protected: arr(j.protected), unprotected: arr(j.unprotected), businessLogic: arr(j.businessLogic),
      confirmedBy: j.confirmedBy || null, confirmedAt: j.confirmedAt || null,
    };
  } catch { return null; }
}

// ── glob: ** (any depth) * (within a segment) ? (one char). Slash-less pattern matches a basename anywhere.
export function globToRegExp(glob) {
  let g = String(glob).replace(/\\/g, '/').replace(/^\.\//, '');
  if (g.endsWith('/')) g += '**';
  const anywhere = !g.includes('/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') {
      if (g[i + 1] === '*') { i++; if (g[i + 1] === '/') { i++; re += '(?:.*/)?'; } else re += '.*'; } else re += '[^/]*';
    } else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`${anywhere ? '(?:^|/)' : '^'}${re}$`);
}
/** True when rel (or any ancestor directory of it) matches the glob — so `src/core` covers its whole tree. */
export function matchGlob(glob, rel) {
  const re = globToRegExp(glob);
  const parts = rel.split('/');
  for (let i = 1; i <= parts.length; i++) if (re.test(parts.slice(0, i).join('/'))) return true;
  return false;
}
const anyMatch = (globs, rel) => (globs || []).some((g) => matchGlob(g, rel));

export function normalizeRel(rel) {
  let n = String(rel ?? '').replace(/\\/g, '/');
  if (!n || path.isAbsolute(n) || /^[A-Za-z]:/.test(n)) return null;
  n = path.posix.normalize(n).replace(/^\.\//, '');
  if (!n || n === '.' || n === '..' || n.startsWith('../')) return null;
  return n;
}

// ── always-protected rules (independent of the registry)
const LOCK = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|composer\.lock|poetry\.lock|Pipfile\.lock|uv\.lock|go\.sum|Cargo\.lock|Gemfile\.lock|packages\.lock\.json|gradle\.lockfile)$/;
const MANIFEST = /(^|\/)(package\.json|composer\.json|pyproject\.toml|requirements[\w.-]*\.txt|Pipfile|go\.mod|Cargo\.toml|Gemfile|pom\.xml|build\.gradle(\.kts)?|[\w.-]+\.csproj)$/;
const TESTLIKE = /(^|\/)(tests?|__tests__|specs?|e2e)\/|\.(test|spec)\.[\w]+$|(^|\/)test_[^/]+\.py$|_test\.(go|py)$|Tests?\.(php|java)$/;
const RULES = [
  ['tool-or-vcs-state', /(^|\/)(\.git|\.ukit|\.claude|\.omp|\.codex)(\/|$)/],
  ['schema-migration', /(^|\/)(migrations?|alembic|db\/migrate)\/|\.sql$|(^|\/)(schema\.prisma|schema\.rb)$/],
  ['ci-config', /(^|\/)(\.github\/workflows|\.circleci)\/|(^|\/)(\.gitlab-ci\.yml|Jenkinsfile|azure-pipelines\.yml|\.travis\.yml|bitbucket-pipelines\.yml|\.drone\.yml)$/],
  ['security-ignore-file', /(^|\/)(\.gitleaksignore|\.trivyignore|\.semgrepignore|osv-scanner\.toml|\.snyk|\.betterleaksignore)$/],
  ['vendor-or-generated', /(^|\/)(vendor|node_modules|dist|build|generated|__generated__|\.next|coverage)\/|\.min\.(js|css)$|\.generated\.|\.pb\.go$|_pb2\.py$/],
];
export const isLockfile = (rel) => LOCK.test(rel);
export const isManifest = (rel) => MANIFEST.test(rel);
export const isTestLike = (rel) => TESTLIKE.test(rel);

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
  if ((LOCK.test(n) || MANIFEST.test(n))) {
    // an owner-protected manifest stays protected even under a declared dep op
    if (registry && anyMatch(registry.protected, n)) return { class: 'protected', reason: 'registry-protected' };
    if (opts.depOps && opts.depOps.length) explicit = 'dependency-operation';
    else return { class: 'protected', reason: LOCK.test(n) ? 'lockfile' : 'manifest' };
  }
  if (TESTLIKE.test(n)) {
    const isNew = (opts.createTests || []).includes(n) && !(opts.root && fs.existsSync(path.join(opts.root, n)));
    if (isNew) explicit = 'new-test-file';
    else return { class: 'protected', reason: 'existing-test-file' };
  }
  if (explicit) return { class: 'unprotected', reason: explicit };
  if (!registry) return { class: 'uncertain', reason: 'no-registry' };
  if (anyMatch(registry.protected, n)) return { class: 'protected', reason: 'registry-protected' };
  if (anyMatch(registry.businessLogic, n)) return { class: 'business-logic', reason: 'registry-business-logic' };
  if (anyMatch(registry.unprotected, n)) return { class: 'unprotected', reason: 'registry-unprotected' };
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
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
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
