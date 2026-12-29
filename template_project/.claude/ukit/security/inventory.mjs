// inventory.mjs — full-stack dependency/runtime inventory + CycloneDX/SPDX. Dependency-free, never throws.
// Component {purl,name,version,versionKind,ecosystem,scope,direct,component,source}; gaps[] are explicit.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { matchGlob } from './protect.mjs';

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', 'coverage', 'vendor', '.next', '.nuxt', 'target', '__pycache__', '.venv', 'venv', '.ukit', '.cache', '.turbo', 'bower_components']);
const WANT = /^(package\.json|package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lock|bun\.lockb|composer\.json|composer\.lock|poetry\.lock|uv\.lock|Pipfile|Pipfile\.lock|pyproject\.toml|requirements[^/]*\.txt|go\.mod|go\.sum|Cargo\.toml|Cargo\.lock|Gemfile|Gemfile\.lock|packages\.lock\.json|gradle\.lockfile|build\.gradle(\.kts)?|pom\.xml|\.nvmrc|\.node-version|\.python-version|\.tool-versions|Dockerfile[^/]*|[^/]*\.Dockerfile|[^/]+\.csproj)$/;
const MAX_FILE = 8 * 1024 * 1024;
const NPM_LOCKS = ['package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'pnpm-lock.yaml', 'bun.lock'];
const LOCK_FOR = [
  ['package.json', NPM_LOCKS], ['composer.json', ['composer.lock']], ['Gemfile', ['Gemfile.lock']], ['Cargo.toml', ['Cargo.lock']],
  ['Pipfile', ['Pipfile.lock']], ['build.gradle', ['gradle.lockfile']], ['build.gradle.kts', ['gradle.lockfile']],
];

let ROOT_REAL = null; // set per buildInventory: reads never follow a symlink out of the scanned root
// Windows PowerShell 5 redirection (`pip freeze > requirements.txt`) writes UTF-16LE with a BOM
const decode = (b) => (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le', 2) : b.toString('utf8'));
const rd = (p) => { try { const real = fs.realpathSync(p); if (ROOT_REAL && real !== ROOT_REAL && !real.startsWith(ROOT_REAL + path.sep)) return ''; const st = fs.statSync(real); return !st.isFile() || st.size > MAX_FILE ? '' : decode(fs.readFileSync(real)); } catch { return ''; } };
const jp = (t) => { try { const v = JSON.parse(t.replace(/^﻿/, '')); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const rel = (root, p) => path.relative(root, p).split(path.sep).join('/') || '.';
const isReq = (r) => /^requirements[^/]*\.txt$/.test(r.slice(r.lastIndexOf('/') + 1)) || (/\.txt$/i.test(r) && /(^|\/)requirements[^/]*\/[^/]+$/i.test(r));
const dirOf = (r) => (r.includes('/') ? r.slice(0, r.lastIndexOf('/')) : '.');
const base = (r) => r.slice(r.lastIndexOf('/') + 1);
const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 300);

const ECO_TYPE = { npm: 'npm', PyPI: 'pypi', Packagist: 'composer', Go: 'golang', 'crates.io': 'cargo', RubyGems: 'gem', NuGet: 'nuget', Maven: 'maven' };

export function purlOf(eco, name, version, extra = {}) {
  const v = version ? '@' + encodeURIComponent(version).replace(/%3A/g, ':') : '';
  const seg = (s) => String(s).split('/').map((x) => encodeURIComponent(x)).join('/');
  if (eco === 'Maven') { const [g, a] = String(name).split(':'); return `pkg:maven/${seg(g)}/${seg(a ?? '')}${v}`; }
  if (eco === 'PyPI') return `pkg:pypi/${seg(String(name).toLowerCase().replace(/_/g, '-'))}${v}`;
  if (eco === 'Docker') return extra.digest ? `pkg:oci/${seg(name)}@${encodeURIComponent(extra.digest)}` : `pkg:docker/${seg(name)}${v}`;
  if (eco === 'Ubuntu' || eco === 'Debian') return `pkg:deb/${eco.toLowerCase()}/${seg(name)}${v}${extra.distro ? '?distro=' + encodeURIComponent(extra.distro) : ''}`;
  if (eco === 'Alpine') return `pkg:apk/alpine/${seg(name)}${v}${extra.distro ? '?distro=' + encodeURIComponent(extra.distro) : ''}`;
  if (eco === 'runtime') return `pkg:generic/${seg(name)}${v}`;
  return `pkg:${ECO_TYPE[eco] ?? 'generic'}/${seg(name)}${v}`;
}

export function parsePurl(purl) {
  try {
    const m = /^pkg:([^/]+)\/([^?#]*?)(?:\?([^#]*))?(?:#.*)?$/.exec(String(purl));
    if (!m) return null;
    let body = m[2]; let version = '';
    const at = body.lastIndexOf('@');
    if (at > 0) { version = decodeURIComponent(body.slice(at + 1)); body = body.slice(0, at); }
    const parts = body.split('/').map((x) => decodeURIComponent(x));
    const type = m[1].toLowerCase(); const q = new URLSearchParams(m[3] ?? '');
    let ecosystem = { npm: 'npm', pypi: 'PyPI', composer: 'Packagist', golang: 'Go', cargo: 'crates.io', gem: 'RubyGems', nuget: 'NuGet', maven: 'Maven', docker: 'Docker', oci: 'Docker', generic: 'runtime' }[type] ?? type;
    let name = parts.join('/');
    if (type === 'maven') name = parts.slice(0, -1).join('.') + ':' + parts[parts.length - 1];
    if (type === 'deb' || type === 'apk') { ecosystem = type === 'apk' ? 'Alpine' : parts[0] === 'ubuntu' ? 'Ubuntu' : 'Debian'; name = parts.slice(1).join('/'); }
    // rpm purls carry the epoch as a qualifier, not in the version
    const epoch = type === 'rpm' && version && !/^\d+:/.test(version) ? /^\d+$/.exec(q.get('epoch') ?? '')?.[0] : null;
    const statedVersion = epoch ? version : null;
    if (epoch) version = `${epoch}:${version}`;
    return { type, ecosystem, name, version, distro: q.get('distro') || null, ...(statedVersion ? { statedVersion } : {}) };
  } catch { return null; }
}

function mk(eco, name, version, o) {
  return {
    purl: purlOf(eco, name, version, o), name, version: clean(version), versionKind: o.kind ?? 'resolved', ecosystem: eco,
    scope: o.scope ?? 'prod', direct: !!o.direct, component: o.component, source: o.source, ...(o.digest ? { digest: o.digest } : {}),
  };
}

function* tomlPkgs(text) {
  for (const b of text.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const n = /^name\s*=\s*"([^"]+)"/m.exec(b); const v = /^version\s*=\s*"([^"]+)"/m.exec(b);
    if (n && v) yield { name: n[1], version: v[1], source: (/^source\s*=\s*(.+)$/m.exec(b) ?? [])[1] ?? '' };
  }
}

// Each parser: (text, ctx) -> [{name, version, scope?, direct?}]. ctx = {direct:Set, dev:Set}
const PARSERS = {
  'package-lock.json'(t, ctx) {
    const j = jp(t); const out = []; if (!j) return out;
    const rootPkg = j.packages?.[''] ?? {};
    const dset = new Set([...Object.keys(rootPkg.dependencies ?? {}), ...Object.keys(rootPkg.devDependencies ?? {}), ...Object.keys(rootPkg.optionalDependencies ?? {}), ...ctx.direct]);
    if (j.packages) {
      for (const [k, v] of Object.entries(j.packages)) {
        if (!k || v?.link || !v?.version) continue;
        const i = k.lastIndexOf('node_modules/'); if (i < 0) continue;
        const key = k.slice(i + 13); const name = v.name ?? key; // alias: node_modules/<alias> holds package `name`
        out.push({ name, key, version: v.version, scope: v.dev ? 'dev' : 'prod', direct: k === 'node_modules/' + key && dset.has(key) });
      }
    } else {
      const walk = (deps, top) => { for (const [n, v] of Object.entries(deps ?? {})) { if (v?.version) { const al = /^npm:((?:@[^/@]+\/)?[^@/]+)@(.+)$/.exec(v.version); out.push({ name: al ? al[1] : n, key: n, version: al ? al[2] : v.version, scope: v.dev ? 'dev' : 'prod', direct: top && ctx.direct.has(n) }); } walk(v?.dependencies, false); } };
      walk(j.dependencies, true);
    }
    return out;
  },
  'yarn.lock'(t, ctx) {
    const out = []; let name = null;
    for (const line of t.split(/\r?\n/)) {
      if (!line || line[0] === '#') continue;
      if (line[0] !== ' ') {
        name = null; if (!line.endsWith(':') || line.startsWith('__metadata')) continue;
        const first = line.slice(0, -1).split(',')[0].trim().replace(/^"|"$/g, '');
        const at = first.indexOf('@', 1); if (at <= 0) continue; // first '@' after a scope: ssh/git urls carry later '@'
        if (/@workspace:|@patch:/.test(first)) continue;
        name = first.slice(0, at);
        const rest = first.slice(at + 1);
        if (rest.startsWith('npm:')) { const r = rest.slice(4); const ai = r.indexOf('@', 1); if (ai > 0) name = r.slice(0, ai); } // alias@npm:real@range -> real
        continue;
      }
      const m = name && /^\s+version:?\s+"?([^"\s]+)"?/.exec(line);
      if (m) { out.push({ name, version: m[1], scope: ctx.dev.has(name) ? 'dev' : 'prod', direct: ctx.direct.has(name) }); name = null; }
    }
    return out.filter((p) => p.version !== '0.0.0-use.local'); // berry: a workspace reached by a plain range, not a registry package
  },
  'pnpm-lock.yaml'(t, ctx) {
    const out = []; let inPk = false;
    for (const line of t.split(/\r?\n/)) {
      if (/^\S/.test(line)) { inPk = /^packages:\s*$/.test(line); continue; }
      if (!inPk) continue;
      const m = /^ {2}['"]?([^\s'"?][^'"]*?)['"]?:\s*$/.exec(line) ?? /^ {2}\? ['"]?([^\s'"][^'"]*?)['"]?\s*$/.exec(line); if (!m) continue; // "? key": YAML form of a key over 1024 characters
      const leg = /^\/((?:@[^/]+\/)?[^/@]+)\/(\d[^/_(]*)/.exec(m[1]); // pnpm v5: /name/1.0.0_peer@1
      let k = m[1].replace(/^\//, '').replace(/\(.*$/, '');
      let name; let version; const at = k.lastIndexOf('@');
      if (leg) { name = leg[1]; version = leg[2]; } else if (at > 0) { name = k.slice(0, at); version = k.slice(at + 1); } else { const s = k.lastIndexOf('/'); if (s <= 0) continue; name = k.slice(0, s); version = k.slice(s + 1).replace(/_.*$/, ''); }
      if (/^[0-9]/.test(version)) out.push({ name, version, scope: ctx.dev.has(name) ? 'dev' : 'prod', direct: ctx.direct.has(name) });
    }
    return out;
  },
  'bun.lock'(t, ctx) {
    const out = []; const re = /^\s*"[^"]+":\s*\[\s*"((?:@[^/"]+\/)?[^@"]+)@([^"]+)"/gm; let m;
    while ((m = re.exec(t))) if (!/^(workspace|file|link|github|git)/.test(m[2])) out.push({ name: m[1], version: m[2], scope: ctx.dev.has(m[1]) ? 'dev' : 'prod', direct: ctx.direct.has(m[1]) });
    return out;
  },
  'composer.lock'(t, ctx) {
    const j = jp(t); const out = []; if (!j) return out;
    for (const [key, scope] of [['packages', 'prod'], ['packages-dev', 'dev']]) for (const p of j[key] ?? []) if (p?.name && p?.version) out.push({ name: p.name, version: String(p.version).replace(/^v/, ''), scope, direct: ctx.direct.has(p.name) });
    return out;
  },
  'poetry.lock'(t) { return [...tomlPkgs(t)].map((p) => ({ name: p.name, version: p.version })); },
  'uv.lock'(t) { return [...tomlPkgs(t)].filter((p) => !/^\{\s*(?:virtual|editable)\b/.test(p.source)).map((p) => ({ name: p.name, version: p.version })); },
  'Cargo.lock'(t) { return [...tomlPkgs(t)].filter((p) => p.source).map((p) => ({ name: p.name, version: p.version })); },
  'Pipfile.lock'(t) {
    const j = jp(t); const out = []; if (!j) return out;
    for (const [k, scope] of [['default', 'prod'], ['develop', 'dev']]) for (const [n, v] of Object.entries(j[k] ?? {})) { const ver = /^==\s*(.+)$/.exec(v?.version ?? ''); if (ver) out.push({ name: n, version: ver[1], scope, direct: true }); }
    return out;
  },
  'Gemfile.lock'(t) {
    const out = []; let inSpecs = false; let local = false;
    for (const line of t.split(/\r?\n/)) {
      if (/^\S/.test(line)) { inSpecs = false; local = line.trim() === 'PATH'; continue; } // PATH gems are the project's own code
      if (/^ {2}specs:/.test(line)) { inSpecs = !local; continue; }
      const m = inSpecs && /^ {4}([^\s(]+) \(([^)]+)\)\s*$/.exec(line);
      if (m) out.push({ name: m[1], version: m[2].split('-')[0] });
    }
    return out;
  },
  'packages.lock.json'(t) {
    const j = jp(t); const out = []; if (!j) return out;
    for (const fw of Object.values(j.dependencies ?? {})) for (const [n, v] of Object.entries(fw ?? {})) if (v?.resolved) out.push({ name: n, version: v.resolved, direct: v.type === 'Direct' });
    return out;
  },
  'gradle.lockfile'(t) {
    const out = [];
    for (const line of t.split(/\r?\n/)) { const m = /^([^#:\s]+):([^:\s]+):([^=\s]+)=/.exec(line); if (m) out.push({ name: `${m[1]}:${m[2]}`, version: m[3] }); }
    return out;
  },
  'go.mod'(t) {
    let out = []; let inReq = false; let inRep = false; const replaces = [];
    for (const raw of t.split(/\r?\n/)) {
      const line = raw.trim();
      if (/^replace\s*\($/.test(line)) { inRep = true; continue; }
      if (inRep && line === ')') { inRep = false; continue; }
      const r = /^(\S+)(?:\s+(v\S+))?\s+=>\s+(\S+)(?:\s+(v\S+))?/.exec(inRep ? line : (/^replace\s+(.*)$/.exec(line)?.[1] ?? ''));
      if (r) { replaces.push({ from: r[1], at: r[2], to: r[3], version: r[4] }); continue; }
      if (/^require\s*\($/.test(line)) { inReq = true; continue; }
      if (inReq && line === ')') { inReq = false; continue; }
      const m = inReq ? /^(\S+)\s+(v\S+)(.*)$/.exec(line) : /^require\s+(\S+)\s+(v\S+)(.*)$/.exec(line);
      if (m) out.push({ name: m[1], version: m[2], direct: !/\/\/\s*indirect/.test(m[3]) });
    }
    const listed = new Set(out.map((p) => p.name)); const local = [];
    out = out.flatMap((p) => {
      const r = replaces.find((x) => x.from === p.name && x.at === p.version) ?? replaces.find((x) => x.from === p.name && !x.at);
      if (!r) return [p];
      if (!r.version) { local.push(`${p.name} => ${r.to}`); return []; }
      listed.add(r.to);
      return [{ ...p, name: r.to, version: r.version }];
    });
    return Object.assign(out, { listed, local });
  },
  'go.sum'(t) {
    const out = [];
    for (const line of t.split(/\r?\n/)) { const m = /^(\S+)\s+(v[^\s/]+)\s+h1:/.exec(line); if (m) out.push({ name: m[1], version: m[2] }); }
    return out;
  },
  'pom.xml'(raw, ctx) {
    const t = raw.replace(/<!--[\s\S]*?-->/g, '');
    const props = {}; const pm = /<properties>([\s\S]*?)<\/properties>/.exec(t);
    if (pm) for (const x of pm[1].matchAll(/<([\w.-]+)>([^<]*)<\/\1>/g)) props[x[1]] = x[2].trim();
    const body = t.replace(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g, '');
    const out = [];
    for (const d of body.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
      const g = (k) => (new RegExp(`<${k}>\\s*([^<]*?)\\s*</${k}>`).exec(d[1]) ?? [])[1];
      const gid = g('groupId'); const aid = g('artifactId'); let ver = g('version');
      if (!gid || !aid) continue;
      ver = ver?.replace(/\$\{([^}]+)\}/g, (_, k) => props[k] ?? '${' + k + '}');
      if (ver === '${project.version}' || ver === '${pom.version}') ver = (/<project[^>]*>(?:(?!<dependenc|<parent|<build)[\s\S])*?<version>\s*([^<$]+?)\s*<\/version>/.exec(t.replace(/<parent>[\s\S]*?<\/parent>/, '')) ?? [])[1] ?? ver;
      if (ver && /^[[(].*[\],)]$/.test(ver)) { ctx.gaps.push({ kind: 'unresolved-declared', detail: `${gid}:${aid} version is a range (${clean(ver)}) in pom.xml`, path: `${ctx.source === '.' ? '' : ctx.source + '/'}pom.xml` }); continue; }
      if (!ver || ver.includes('${')) { ctx.gaps.push({ kind: 'unresolved-declared', detail: `${gid}:${aid} version not literal in pom.xml` }); continue; }
      out.push({ name: `${gid}:${aid}`, version: ver, scope: ['test', 'provided'].includes(g('scope')) ? 'dev' : 'prod', direct: true });
    }
    return out;
  },
};

const ECO = {
  'package-lock.json': 'npm', 'npm-shrinkwrap.json': 'npm', 'yarn.lock': 'npm', 'pnpm-lock.yaml': 'npm', 'bun.lock': 'npm', 'composer.lock': 'Packagist',
  'poetry.lock': 'PyPI', 'uv.lock': 'PyPI', 'Pipfile.lock': 'PyPI', 'Cargo.lock': 'crates.io', 'Gemfile.lock': 'RubyGems', 'packages.lock.json': 'NuGet',
  'gradle.lockfile': 'Maven', 'go.mod': 'Go', 'go.sum': 'Go', 'pom.xml': 'Maven',
};

function runtime(name, version, o) {
  const v = clean(version).replace(/^v/, '');
  const exact = /^\d+(\.\d+){0,2}(?:[-+][0-9A-Za-z.+-]*)?$/.test(v);
  if (!exact) o.gaps.push({ kind: 'unresolved-declared', detail: `${name} runtime declared as range/alias "${v}"`, path: o.source });
  return { purl: purlOf('runtime', name, v), name, version: v, versionKind: 'declared', ecosystem: 'runtime', scope: 'build', direct: true, component: o.component, source: o.source, ...(exact ? {} : { range: true }) };
}

const OS_BY = [[/alpine/i, 'Alpine'], [/ubuntu|focal|jammy|noble|bionic/i, 'Ubuntu'], [/debian|bookworm|bullseye|buster|slim/i, 'Debian']];

function parseDockerfile(text, o, comps, gaps) {
  // Docker drops comment lines before joining continuations
  const lines = text.replace(/^[ \t]*#.*(?:\r?\n|$)/gm, '').replace(/\\\r?\n/g, ' ').split(/\r?\n/); const stages = new Set(); let os = null; const unpinned = new Set(); let sawFrom = false;
  for (const raw of lines) {
    const line = raw.trim();
    const f = /^FROM\s+(?:--\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
    if (f) {
      sawFrom = true; const ref = f[1]; if (f[2]) stages.add(f[2].toLowerCase());
      if (ref.toLowerCase() === 'scratch' || stages.has(ref.toLowerCase())) continue;
      if (ref.includes('$')) { gaps.push({ kind: 'unresolved-declared', detail: `Dockerfile base image uses build arg: ${clean(ref)}`, path: o.source }); continue; }
      const dg = ref.includes('@') ? ref.slice(ref.indexOf('@') + 1) : ''; const nt = dg ? ref.slice(0, ref.indexOf('@')) : ref;
      const slash = nt.lastIndexOf('/'); const colon = nt.indexOf(':', slash + 1);
      const name = colon > 0 ? nt.slice(0, colon) : nt; const tag = colon > 0 ? nt.slice(colon + 1) : 'latest';
      const c = mk('Docker', name, tag, { ...o, kind: 'image', digest: dg || undefined, direct: true, scope: 'build' }); comps.push(c);
      os = OS_BY.find(([re]) => re.test(name + ':' + tag))?.[1] ?? os;
      continue;
    }
    const r = /^RUN\s+(.*)$/i.exec(line); if (!r) continue;
    for (const seg of r[1].split(/&&|;/)) {
      const a = /\b(apk\s+(?:--\S+\s+)*add|apt(?:-get)?\s+(?:-\S+\s+)*install)\s+(.*)$/.exec(seg.trim()); if (!a) continue;
      const apk = /apk/.test(a[1]);
      for (const tok of a[2].split(/\s+/)) {
        if (!tok || tok.startsWith('-') || tok.includes('$') || tok.startsWith('\\') || tok === '\\') continue;
        const [pn, pv] = tok.split('='); if (!/^[a-z0-9][a-z0-9+.-]*$/.test(pn)) continue;
        const eco = os ?? (apk ? 'Alpine' : null);
        if (pv && eco) comps.push(mk(eco, pn, pv, { ...o, kind: 'declared', scope: 'build', direct: true })); else unpinned.add(pn);
      }
    }
  }
  if (sawFrom) gaps.push({ kind: 'os-packages-unknown', detail: 'OS package versions inside the image are not resolved (needs image scan or imported SBOM)', path: o.source });
  if (unpinned.size) gaps.push({ kind: 'unresolved-declared', detail: `native/OS packages installed without a pinned version: ${[...unpinned].slice(0, 30).join(', ')}`, path: o.source });
}

function walk(root, { maxFiles, maxDepth, deadline }) {
  const files = []; const links = []; const stack = [[root, 0]]; let truncated = false; let seen = 0;
  while (stack.length) {
    const [dir, depth] = stack.pop();
    if (Date.now() > deadline || seen > maxFiles) { truncated = true; break; }
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      seen++;
      if (e.isSymbolicLink()) { if (WANT.test(e.name)) links.push(rel(root, path.join(dir, e.name))); continue; }
      if (e.isDirectory()) { if (!SKIP.has(e.name) && depth < maxDepth) stack.push([path.join(dir, e.name), depth + 1]); } else if (e.isFile() && (WANT.test(e.name) || (/\.txt$/i.test(e.name) && /^requirements/i.test(path.basename(dir))))) files.push(path.join(dir, e.name));
    }
  }
  return { files: files.map((f) => rel(root, f)).sort(), links: links.sort(), truncated };
}

export function buildInventory(root, opts = {}) {
  const { maxFiles = 50000, maxDepth = 12, deadlineMs = 10000 } = opts;
  const comps = []; const gaps = []; const sources = [];
  const inv = { root, generatedAt: new Date().toISOString(), components: comps, gaps, sources, truncated: false };
  try { ROOT_REAL = fs.realpathSync(root); } catch { ROOT_REAL = path.resolve(root); }
  try {
    const { files, links, truncated } = walk(root, { maxFiles, maxDepth, deadline: Date.now() + deadlineMs });
    for (const l of links) gaps.push({ kind: 'unreadable', detail: 'symlinked manifest not followed (may point outside the scanned root)', path: l });
    inv.truncated = truncated; if (truncated) gaps.push({ kind: 'truncated', detail: 'inventory walk hit file/time budget; results incomplete' });
    const filter = (opts.components ?? []).map((c) => (typeof c === 'string' ? c : c?.path)).filter(Boolean).map((c) => c.replace(/^\.\/?/, '').replace(/\/$/, '') || '.');
    const ok = (d) => !filter.length || filter.some((c) => c === '.' || d === '.' || d === c || d.startsWith(c + '/') || c.startsWith(d + '/'));
    const set = new Set(files);
    const hasLockUp = (dir, names) => { let d = dir; for (;;) { if (names.some((n) => set.has(d === '.' ? n : `${d}/${n}`))) return true; if (d === '.') return false; d = dirOf(d); } };
    // an ancestor lockfile covers a nested package only when that package is one of its workspaces
    const npmLocked = (dir) => {
      for (let d = dir; ; d = dirOf(d)) {
        const at = (n) => (d === '.' ? n : `${d}/${n}`);
        if (NPM_LOCKS.some((n) => set.has(at(n)))) {
          if (d === dir) return true;
          const rel = d === '.' ? dir : dir.slice(d.length + 1);
          const ws = jp(rd(path.join(root, d, 'package.json')))?.workspaces;
          const globs = [ws?.packages ?? ws ?? []].flat().filter((g) => typeof g === 'string').map((g) => `/${g.replace(/^\.?\/+/, '').replace(/\/+$/, '')}`);
          return set.has(at('pnpm-workspace.yaml')) || globs.some((g) => matchGlob(g, rel, true))
            || ['package-lock.json', 'npm-shrinkwrap.json'].some((n) => set.has(at(n)) && jp(rd(path.join(root, at(n))))?.packages?.[rel]);
        }
        if (d === '.') return false;
      }
    };
    const pkgCache = {};
    const dirCtx = (d) => {
      if (pkgCache[d]) return pkgCache[d];
      const ctx = { direct: new Set(), dev: new Set(), gaps, source: d };
      const pj = jp(rd(path.join(root, d, 'package.json'))); const cj = jp(rd(path.join(root, d, 'composer.json')));
      if (pj) { for (const k of ['dependencies', 'devDependencies', 'optionalDependencies']) for (const n of Object.keys(pj[k] ?? {})) ctx.direct.add(n); const dd = new Set(Object.keys(pj.dependencies ?? {})); for (const n of Object.keys(pj.devDependencies ?? {})) if (!dd.has(n)) ctx.dev.add(n); }
      if (cj) for (const k of ['require', 'require-dev']) for (const n of Object.keys(cj[k] ?? {})) ctx.direct.add(n);
      return (pkgCache[d] = ctx);
    };
    for (const f of files) {
      const d = dirOf(f); let b = base(f); if (!ok(d)) continue;
      const text = rd(path.join(root, f)); const o = { component: d, source: f };
      // an unreadable manifest/lockfile (over cap, symlink out of root, not a file) is a coverage gap, never silent
      if (!text && (PARSERS[b] || b === 'npm-shrinkwrap.json' || b === 'package.json' || isReq(f))) { try { if (fs.lstatSync(path.join(root, f)).size > 0 || fs.lstatSync(path.join(root, f)).isSymbolicLink()) gaps.push({ kind: 'unreadable', detail: `${b} not read (over ${MAX_FILE >> 20} MiB, symlink outside root, or not a regular file)`, path: f }); } catch { /* vanished */ } }
      try {
        if (PARSERS[b] || (b === 'npm-shrinkwrap.json' && (b = 'package-lock.json'))) {
          if (b === 'go.sum' && set.has(d === '.' ? 'go.mod' : `${d}/go.mod`)) { // go.mod holds the selected version of every module it names; go.sum keeps older ones too
            sources.push(f); const { listed } = PARSERS['go.mod'](rd(path.join(root, d, 'go.mod')));
            for (const p of PARSERS[b](text)) if (!listed.has(p.name)) comps.push(mk('Go', p.name, p.version, { ...o, direct: false }));
            continue;
          }
          if (text && b.endsWith('.json') && !jp(text)) gaps.push({ kind: 'parse-error', detail: `invalid ${b}: resolved versions unknown`, path: f });
          sources.push(f);
          const parsed = PARSERS[b](text, dirCtx(d));
          for (const p of parsed) comps.push(mk(ECO[b], p.name, p.version, { ...o, scope: p.scope, direct: p.direct }));
          if (b === 'package-lock.json' && text) { const have = new Set(parsed.flatMap((p) => [p.name, p.key ?? p.name])); const miss = [...dirCtx(d).direct].filter((n) => !have.has(n)); if (miss.length) gaps.push({ kind: 'unresolved-declared', detail: clean(`${miss.length} declared dependency(ies) missing from ${base(f)}: ${miss.slice(0, 5).join(', ')}`), path: f }); }
          if (b === 'go.mod' && parsed.local.length) gaps.push({ kind: 'unresolved-declared', detail: clean(`replaced by a local directory, version unknown: ${parsed.local.slice(0, 5).join(', ')}`), path: f });
          if (b === 'go.mod') { const g = /^go\s+(\d+(?:\.\d+)*)/m.exec(text); if (g) comps.push(runtime('go', g[1], { ...o, gaps })); }
        } else if (isReq(f)) {
          sources.push(f); let loose = 0; const seenReq = new Set([f]);
          const parseReq = (txt, src, depth) => {
            for (const raw of txt.split(/\r?\n/)) {
              const line = raw.replace(/\s+#.*$/, '').replace(/\s--hash\S*/g, '').replace(/\\$/, '').trim();
              if (!line || line[0] === '#') continue;
              const inc = /^(?:-r|--requirement)(?:\s+|=)(\S+)$/.exec(line);
              if (inc) { // -r other.txt: follow it (included files need not match the requirements*.txt name)
                const t = /^[a-z]+:\/\//i.test(inc[1]) ? null : path.posix.normalize(dirOf(src) === '.' ? inc[1] : `${dirOf(src)}/${inc[1]}`);
                if (!t || t.startsWith('../') || path.posix.isAbsolute(t) || depth > 5) { gaps.push({ kind: 'unreadable', detail: `requirements include not followed: ${clean(inc[1])}`, path: src }); continue; }
                if (seenReq.has(t) || set.has(t)) continue; // set.has: scanned as its own file
                seenReq.add(t); const it = rd(path.join(root, t));
                if (!it) { gaps.push({ kind: 'unreadable', detail: `requirements include not read: ${clean(t)}`, path: src }); continue; }
                sources.push(t); parseReq(it, t, depth + 1); continue;
              }
              if (line[0] === '-') continue;
              const m = /^([A-Za-z0-9._-]+)(?:\[[^\]]*\])?\s*==\s*([A-Za-z0-9.!+_*-]+)\s*(?:;.*)?$/.exec(line);
              if (m && !m[2].includes('*')) comps.push(mk('PyPI', m[1], m[2], { ...o, source: src, direct: true, scope: /dev|test/.test(base(src)) || /dev|test/.test(b) ? 'dev' : 'prod' })); else loose++;
            }
          };
          parseReq(text, f, 0);
          if (loose) gaps.push({ kind: 'unresolved-declared', detail: `${loose} requirement(s) not pinned with == (versions unresolved)`, path: f });
        } else if (b === 'package.json') {
          const pj = jp(text); if (!pj) { gaps.push({ kind: 'parse-error', detail: 'invalid package.json', path: f }); continue; }
          const eng = pj.engines?.node ?? pj.volta?.node; if (eng) comps.push(runtime('node', eng, { ...o, gaps }));
          if (!npmLocked(d)) {
            let loose = 0;
            for (const [k, scope] of [['dependencies', 'prod'], ['devDependencies', 'dev'], ['optionalDependencies', 'prod']]) for (const [n, v] of Object.entries(pj[k] ?? {})) { if (/^\d+\.\d+\.\d+([-+][\w.+-]*)?$/.test(v)) comps.push(mk('npm', n, v, { ...o, kind: 'declared', scope, direct: true })); else loose++; }
            if (loose) gaps.push({ kind: 'unresolved-declared', detail: `${loose} npm dependency range(s) without a lockfile`, path: f });
          }
        } else if (b === 'composer.json') {
          const cj = jp(text); const php = cj?.require?.php; if (php) comps.push(runtime('php', php, { ...o, gaps }));
        } else if (b === 'pyproject.toml') {
          const rp = /^requires-python\s*=\s*"([^"]+)"/m.exec(text); if (rp) comps.push(runtime('python', rp[1], { ...o, gaps }));
          if (!hasLockUp(d, ['poetry.lock', 'uv.lock', 'Pipfile.lock']) && !files.some((x) => dirOf(x) === d && isReq(x))) gaps.push({ kind: 'unresolved-declared', detail: 'pyproject.toml without lockfile or pinned requirements', path: f });
        } else if (b === '.nvmrc' || b === '.node-version') { const v = text.trim().split(/\s+/)[0]; if (v) comps.push(runtime('node', v, { ...o, gaps })); }
        else if (b === '.python-version') { const v = text.trim().split(/\s+/)[0]; if (v) comps.push(runtime('python', v, { ...o, gaps })); }
        else if (b === '.tool-versions') {
          const nm = { nodejs: 'node', node: 'node', python: 'python', golang: 'go', go: 'go', php: 'php', ruby: 'ruby', java: 'java', rust: 'rust' };
          for (const l of text.split(/\r?\n/)) { const m = /^(\w+)\s+(\S+)/.exec(l.trim()); if (m && nm[m[1]] && !l.trim().startsWith('#')) comps.push(runtime(nm[m[1]], m[2], { ...o, gaps })); }
        } else if (/^Dockerfile|\.Dockerfile$/.test(b)) parseDockerfile(text, o, comps, gaps);
        else if (b === 'bun.lockb') gaps.push({ kind: 'unsupported-manifest', detail: 'binary bun.lockb not parsed (use text bun.lock)', path: f });
        else if (b.endsWith('.csproj') && !hasLockUp(d, ['packages.lock.json'])) gaps.push({ kind: 'unsupported-manifest', detail: '.csproj without packages.lock.json: NuGet versions unresolved', path: f });
        const lf = LOCK_FOR.find(([m]) => m === b);
        if (lf && b !== 'package.json' && !hasLockUp(d, lf[1])) gaps.push({ kind: 'unresolved-declared', detail: `${b} without lockfile (${lf[1][0]})`, path: f });
        if (b === 'package.json' && !hasLockUp(d, NPM_LOCKS) && !jp(text)?.workspaces) { /* declared handled above */ }
      } catch (e) { gaps.push({ kind: 'parse-error', detail: clean(`${b}: ${e?.message}`), path: f }); }
    }
    // installed versions from node_modules (top-level only; presence is optional)
    for (const c of [...comps]) {
      if (c.ecosystem !== 'npm' || c.versionKind === 'installed') continue;
      const pj = jp(rd(path.join(root, c.component === '.' ? '' : c.component, 'node_modules', c.name, 'package.json')));
      if (!pj?.version) continue;
      comps.push({ ...c, purl: purlOf('npm', c.name, pj.version), version: String(pj.version), versionKind: 'installed', source: `${c.component === '.' ? '' : c.component + '/'}node_modules/${c.name}/package.json` });
    }
    // dedupe
    const seen = new Map();
    for (const c of comps.splice(0)) { const k = `${c.purl}|${c.component}|${c.versionKind}`; const p = seen.get(k); if (p) { p.direct = p.direct || c.direct; if (c.scope === 'prod') p.scope = 'prod'; } else seen.set(k, c); }
    comps.push(...seen.values());
    if (!gaps.some((g) => g.kind === 'os-packages-unknown') && !filter.length) { /* no containers: not applicable */ }
    gaps.push({ kind: 'deployed-unknown', detail: 'deployed versions unknown (PRODUCTION_VERIFICATION_PENDING) — import an SBOM or authorize a target' });
    const g2 = new Map(); for (const g of gaps.splice(0)) g2.set(`${g.kind}|${g.path ?? ''}|${g.detail}`, g); gaps.push(...g2.values());
  } catch (e) { gaps.push({ kind: 'parse-error', detail: clean(`inventory failed: ${e?.message}`) }); }
  return inv;
}

export function toCycloneDX(inv) {
  const seen = new Set(); const components = [];
  for (const c of inv?.components ?? []) {
    if (!c?.purl || seen.has(c.purl)) continue; seen.add(c.purl);
    components.push({
      type: c.ecosystem === 'runtime' ? 'platform' : c.ecosystem === 'Docker' ? 'container' : 'library', 'bom-ref': c.purl, name: c.name, version: c.version, purl: c.purl,
      scope: c.scope === 'prod' ? 'required' : 'optional',
      properties: [{ name: 'ukit:versionKind', value: c.versionKind }, { name: 'ukit:component', value: c.component }, { name: 'ukit:direct', value: String(!!c.direct) }, { name: 'ukit:source', value: c.source }],
    });
  }
  return {
    bomFormat: 'CycloneDX', specVersion: '1.6', serialNumber: `urn:uuid:${crypto.randomUUID()}`, version: 1,
    metadata: { timestamp: new Date().toISOString(), tools: { components: [{ type: 'application', name: 'ukit-security' }] } }, components,
    properties: (inv?.gaps ?? []).map((g) => ({ name: 'ukit:gap', value: `${g.kind}: ${g.detail}` })),
  };
}

export function importSbom(text, { deployed = false } = {}) {
  const res = { ok: false, format: null, components: [], gaps: [] };
  try {
    const j = JSON.parse(String(text).replace(/^﻿/, ''));
    let items = [];
    if (j?.bomFormat === 'CycloneDX') { res.format = 'cyclonedx'; items = (j.components ?? []).flatMap(function f(c) { return [c, ...(c?.components ?? []).flatMap(f)]; }).map((c) => ({ purl: c?.purl, name: c?.name, version: c?.version })); }
    else if (typeof j?.spdxVersion === 'string') { res.format = 'spdx'; items = (j.packages ?? []).map((p) => ({ purl: (p?.externalRefs ?? []).find((r) => r?.referenceType === 'purl')?.referenceLocator, name: p?.name, version: p?.versionInfo })); }
    else { res.gaps.push({ kind: 'parse-error', detail: 'unrecognized SBOM format' }); return res; }
    for (const it of items) {
      const p = it.purl ? parsePurl(it.purl) : null;
      if (!p) { if (it.purl || it.name) res.gaps.push({ kind: 'unresolved-declared', detail: clean(`SBOM component without usable purl: ${it.name ?? it.purl}`) }); continue; }
      // an SBOM version field may state the rpm epoch its purl leaves out
      const version = p.type === 'rpm' && /^\d+:/.test(it.version ?? '') && !/^\d+:/.test(p.version) ? it.version : p.version || it.version;
      // a finding keeps the identity it had before the epoch was added, so an earlier triage still matches it
      const prior = p.statedVersion ?? (p.version || it.version);
      res.components.push({ ...(prior !== version ? { priorVersion: clean(prior) } : {}), purl: it.purl, name: clean(p.name), version: clean(version), versionKind: deployed ? 'deployed' : 'sbom', ecosystem: p.ecosystem, scope: 'prod', direct: false, component: '.', source: 'sbom', ...(p.distro ? { distro: p.distro } : {}) });
    }
    res.ok = true;
  } catch (e) { res.gaps.push({ kind: 'parse-error', detail: clean(`invalid SBOM JSON: ${e?.message}`) }); }
  return res;
}
