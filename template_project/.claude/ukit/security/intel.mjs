// intel.mjs — live vulnerability intelligence (OSV, NVD CPE match for runtimes/products, KEV, EPSS, runtime EOL feeds).
// Generic: no CVE is hardcoded; named vulns resolve through cached advisory aliases + user namedAliases. Only
// purl/CPE + version / advisory ids leave the machine. A failed or empty retrieval is never "safe": snapshot.complete=false. Never throws.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { parsePurl } from './inventory.mjs';

const SCHEMA = 1;
const MAX_BYTES = 50 * 1024 * 1024;
const RETRY_AFTER_CAP_MS = 10000;

// ---------- version comparators ----------
const cmpN = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cmpNumStr = (a, b) => { a = a.replace(/^0+(?=\d)/, ''); b = b.replace(/^0+(?=\d)/, ''); return a.length !== b.length ? cmpN(a.length, b.length) : cmpN(a, b); };

export function compareSemver(a, b) {
  const P = (s) => { const m = /^[v=\s]*(\d+(?:\.\d+)*)(?:[-~.]?([0-9A-Za-z][0-9A-Za-z.-]*))?(?:\+.*)?\s*$/.exec(String(s)); return m ? { n: m[1].split('.'), pre: m[2] ? m[2].split('.') : null } : { n: (String(s).match(/\d+/g) ?? ['0']), pre: null }; };
  const x = P(a); const y = P(b);
  for (let i = 0; i < Math.max(x.n.length, y.n.length); i++) { const c = cmpNumStr(x.n[i] ?? '0', y.n[i] ?? '0'); if (c) return c; }
  if (!x.pre && !y.pre) return 0; if (!x.pre) return 1; if (!y.pre) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]; const q = y.pre[i]; if (p === undefined) return -1; if (q === undefined) return 1;
    const pn = /^\d+$/.test(p); const qn = /^\d+$/.test(q);
    const c = pn && qn ? cmpNumStr(p, q) : pn ? -1 : qn ? 1 : cmpN(p, q); if (c) return c;
  }
  return 0;
}

export function comparePep440(a, b) {
  const K = (s) => {
    let v = String(s).toLowerCase().trim().replace(/^v/, '').replace(/\+.*$/, ''); let epoch = 0;
    const e = /^(\d+)!/.exec(v); if (e) { epoch = +e[1]; v = v.slice(e[0].length); }
    const r = /^\d+(?:\.\d+)*/.exec(v); const rel = r ? r[0].split('.').map(Number) : [0]; v = r ? v.slice(r[0].length) : v;
    let pre = null; let post = null; let dev = null; let m;
    if ((m = /^[-_.]?(alpha|a|beta|b|preview|pre|rc|c)[-_.]?(\d*)/.exec(v))) { pre = [{ a: 0, alpha: 0, b: 1, beta: 1, c: 2, rc: 2, pre: 2, preview: 2 }[m[1]], +(m[2] || 0)]; v = v.slice(m[0].length); }
    if ((m = /^(?:[-_.]?(?:post|rev|r)[-_.]?(\d*)|-(\d+))/.exec(v))) { post = +(m[1] || m[2] || 0); v = v.slice(m[0].length); }
    if ((m = /^[-_.]?dev[-_.]?(\d*)/.exec(v))) dev = +(m[1] || 0);
    return { epoch, rel, pre, post, dev };
  };
  const x = K(a); const y = K(b);
  if (x.epoch !== y.epoch) return cmpN(x.epoch, y.epoch);
  for (let i = 0; i < Math.max(x.rel.length, y.rel.length); i++) { const c = cmpN(x.rel[i] ?? 0, y.rel[i] ?? 0); if (c) return c; }
  const pk = (k) => (k.pre ? k.pre : k.post === null && k.dev !== null ? [-1, 0] : [Infinity, 0]);
  const px = pk(x); const py = pk(y);
  if (px[0] !== py[0]) return cmpN(px[0], py[0]); if (px[1] !== py[1]) return cmpN(px[1], py[1]);
  if ((x.post ?? -1) !== (y.post ?? -1)) return cmpN(x.post ?? -1, y.post ?? -1);
  return cmpN(x.dev ?? Infinity, y.dev ?? Infinity);
}

export function compareMaven(a, b) {
  const Q = ['alpha', 'beta', 'milestone', 'rc', 'snapshot', '', 'sp'];
  const T = (s) => String(s).toLowerCase().split(/[.-]|(?<=\d)(?=[a-z])|(?<=[a-z])(?=\d)/).filter((x) => x !== undefined).map((t) => ({ cr: 'rc', ga: '', final: '', release: '', a: 'alpha', b: 'beta', m: 'milestone' }[t] ?? t));
  const x = T(a); const y = T(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    let p = x[i]; let q = y[i];
    if (p === undefined) p = /^\d+$/.test(q ?? '') ? '0' : ''; if (q === undefined) q = /^\d+$/.test(p) ? '0' : '';
    const pn = /^\d+$/.test(p); const qn = /^\d+$/.test(q);
    if (pn && qn) { const c = cmpNumStr(p, q); if (c) return c; } else if (pn !== qn) { if (!(pn ? +p === 0 : +q === 0) || Q.indexOf(pn ? q : p) >= 0 || true) { const c = pn ? ((Q.indexOf(q) >= 0 && Q.indexOf(q) < 5) ? 1 : (+p === 0 && q === '' ? 0 : 1)) : ((Q.indexOf(p) >= 0 && Q.indexOf(p) < 5) ? -1 : (+q === 0 && p === '' ? 0 : -1)); if (c) return c; } }
    else { const ip = Q.indexOf(p); const iq = Q.indexOf(q); const c = ip >= 0 && iq >= 0 ? cmpN(ip, iq) : ip >= 0 ? -1 : iq >= 0 ? 1 : cmpN(p, q); if (c) return c; }
  }
  return 0;
}

function dpkgPart(a, b) {
  const ord = (c) => (c === undefined ? 0 : c === '~' ? -1 : /\d/.test(c) ? 0 : /[A-Za-z]/.test(c) ? c.charCodeAt(0) : c.charCodeAt(0) + 256);
  let i = 0; let j = 0;
  while (i < a.length || j < b.length) {
    let d = 0;
    while ((i < a.length && !/\d/.test(a[i])) || (j < b.length && !/\d/.test(b[j]))) { const x = ord(a[i]); const y = ord(b[j]); if (x !== y) return x < y ? -1 : 1; i++; j++; d++; }
    while (a[i] === '0') i++; while (b[j] === '0') j++;
    let fd = 0;
    while (/\d/.test(a[i] ?? '') && /\d/.test(b[j] ?? '')) { if (!fd) fd = a.charCodeAt(i) - b.charCodeAt(j); i++; j++; }
    if (/\d/.test(a[i] ?? '')) return 1; if (/\d/.test(b[j] ?? '')) return -1; if (fd) return fd < 0 ? -1 : 1;
  }
  return 0;
}
export function compareDpkg(a, b) {
  const S = (v) => { v = String(v).trim(); let e = 0; const c = v.indexOf(':'); if (c > 0 && /^\d+$/.test(v.slice(0, c))) { e = +v.slice(0, c); v = v.slice(c + 1); } const h = v.lastIndexOf('-'); return { e, u: h >= 0 ? v.slice(0, h) : v, r: h >= 0 ? v.slice(h + 1) : '' }; };
  const x = S(a); const y = S(b);
  return x.e !== y.e ? cmpN(x.e, y.e) : dpkgPart(x.u, y.u) || dpkgPart(x.r, y.r);
}

// rpmvercmp: `~` sorts before the end of the string, `^` after it but before anything else
function rpmvercmp(a, b) {
  const seg = (s) => s.match(/~|\^|\d+|[A-Za-z]+/g) ?? [];
  const x = seg(a); const y = seg(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const p = x[i]; const q = y[i];
    if (p === '~' || q === '~') { if (p !== q) return p === '~' ? -1 : 1; continue; }
    if (p === undefined) return -1; if (q === undefined) return 1;
    if (p === '^' || q === '^') { if (p !== q) return p === '^' ? -1 : 1; continue; }
    const pn = /^\d/.test(p); const qn = /^\d/.test(q);
    if (pn !== qn) return pn ? 1 : -1;
    const c = pn ? cmpNumStr(p, q) : cmpN(p, q); if (c) return c;
  }
  return 0;
}

export function compareRpm(a, b) {
  // as rpm does: a version that states no epoch has epoch 0
  const E = /^(\d+):/; const epoch = (v) => E.exec(String(v))?.[1] ?? '0';
  const c = cmpNumStr(epoch(a), epoch(b)); if (c) return c;
  // version and release compare separately, so a `^` in the version never meets the release
  const vr = (v) => { const s = String(v).replace(E, ''); const h = s.lastIndexOf('-'); return h < 0 ? [s, ''] : [s.slice(0, h), s.slice(h + 1)]; };
  const [va, ra] = vr(a); const [vb, rb] = vr(b);
  return rpmvercmp(va, vb) || rpmvercmp(ra, rb);
}

export function compareApk(a, b) {
  const R = /^(\d+(?:\.\d+)*)([a-z])?((?:_(?:alpha|beta|pre|rc|cvs|svn|git|hg|p)\d*)*)(?:-r(\d+))?$/;
  const x = R.exec(String(a).trim()); const y = R.exec(String(b).trim());
  if (!x || !y) return compareRpm(a, b);
  const nx = x[1].split('.'); const ny = y[1].split('.');
  for (let i = 0; i < Math.max(nx.length, ny.length); i++) { const c = cmpNumStr(nx[i] ?? '0', ny[i] ?? '0'); if (c) return c; }
  if ((x[2] ?? '') !== (y[2] ?? '')) return cmpN(x[2] ?? '', y[2] ?? '');
  const rank = { alpha: -4, beta: -3, pre: -2, rc: -1, cvs: 1, svn: 2, git: 3, hg: 4, p: 5 };
  const sx = [...(x[3] ?? '').matchAll(/_([a-z]+)(\d*)/g)]; const sy = [...(y[3] ?? '').matchAll(/_([a-z]+)(\d*)/g)];
  for (let i = 0; i < Math.max(sx.length, sy.length); i++) {
    const p = sx[i] ? [rank[sx[i][1]], +(sx[i][2] || 0)] : [0, 0]; const q = sy[i] ? [rank[sy[i][1]], +(sy[i][2] || 0)] : [0, 0];
    if (p[0] !== q[0]) return cmpN(p[0], q[0]); if (p[1] !== q[1]) return cmpN(p[1], q[1]);
  }
  return cmpN(+(x[4] ?? 0), +(y[4] ?? 0));
}

// composer: dev < alpha < beta < RC < release < patch (-p1), so a suffix is not always a pre-release
function compareComposer(a, b) {
  const R = /^v?(\d+(?:\.\d+)*)(?:[._-]?(stable|beta|b|rc|alpha|a|patch|pl|p)((?:[.-]?\d+(?:[.-]\d+)*)?))?([.-]?dev)?(?:\+.*)?$/i;
  const rank = { a: -3, alpha: -3, b: -2, beta: -2, rc: -1, stable: 0, patch: 1, pl: 1, p: 1 };
  const K = (s) => { const m = R.exec(String(s).trim()); return m && { n: m[1].split('.'), r: m[2] ? rank[m[2].toLowerCase()] : m[4] ? -4 : 0, m: m[3]?.match(/\d+/g) ?? [], d: m[4] ? 0 : 1 }; };
  const x = K(a); const y = K(b);
  if (!x || !y) return compareSemver(a, b);
  const list = (p, q) => { for (let i = 0; i < Math.max(p.length, q.length); i++) { const c = cmpNumStr(p[i] ?? '0', q[i] ?? '0'); if (c) return c; } return 0; };
  return list(x.n, y.n) || cmpN(x.r, y.r) || list(x.m, y.m) || cmpN(x.d, y.d);
}

const distroBase = (e) => String(e ?? '').split(':')[0];
export function compareVersions(ecosystem, a, b) {
  try {
    switch (distroBase(ecosystem)) {
      case 'Ubuntu': case 'Debian': return compareDpkg(a, b);
      case 'Alpine': return compareApk(a, b);
      case 'Maven': return compareMaven(a, b);
      case 'PyPI': return comparePep440(a, b);
      case 'Packagist': return compareComposer(a, b);
      case 'Red Hat': case 'Rocky Linux': case 'AlmaLinux': case 'SUSE': case 'openSUSE': case 'RPM': return compareRpm(a, b);
      default: return compareSemver(a, b);
    }
  } catch { return 0; }
}

// ---------- OSV advisory model ----------
const arr = (x) => (Array.isArray(x) ? x : []);
const str = (x) => (typeof x === 'string' ? x : '');
const uniq = (a) => [...new Set(a)];
const CVE_RE = /^CVE-\d{4}-\d+$/i; const GHSA_RE = /^GHSA-[a-z0-9-]+$/i;

/** CVSS v3.x base score from a vector string -> severity bucket (null if unparsable). */
export function cvss3Severity(vec) {
  const m = /^CVSS:3\.[01]\/(.+)$/.exec(String(vec ?? '')); if (!m) return null;
  const k = Object.fromEntries(m[1].split('/').map((p) => p.split(':')));
  const AV = { N: 0.85, A: 0.62, L: 0.55, P: 0.2 }[k.AV]; const AC = { L: 0.77, H: 0.44 }[k.AC]; const UI = { N: 0.85, R: 0.62 }[k.UI];
  const ch = k.S === 'C'; const PR = ({ N: 0.85, L: ch ? 0.68 : 0.62, H: ch ? 0.5 : 0.27 })[k.PR];
  const cia = (x) => ({ H: 0.56, L: 0.22, N: 0 })[x];
  if ([AV, AC, UI, PR, cia(k.C), cia(k.I), cia(k.A), k.S].some((x) => x === undefined) || !['U', 'C'].includes(k.S)) return null;
  const iss = 1 - (1 - cia(k.C)) * (1 - cia(k.I)) * (1 - cia(k.A));
  const imp = ch ? 7.52 * (iss - 0.029) - 3.25 * (iss - 0.02) ** 15 : 6.42 * iss;
  const ru = (x) => Math.ceil(x * 10 - 1e-9) / 10;
  const score = imp <= 0 ? 0 : ch ? ru(Math.min(1.08 * (imp + 8.22 * AV * AC * PR * UI), 10)) : ru(Math.min(imp + 8.22 * AV * AC * PR * UI, 10));
  return score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : score > 0 ? 'low' : null;
}

export function normalizeVuln(v, kind = 'vuln') {
  if (!v || typeof v !== 'object' || !str(v.id)) return null;
  const ids = uniq([v.id, ...arr(v.aliases)].filter((x) => typeof x === 'string'));
  const text = `${str(v.summary)} ${str(v.details)}`;
  const ds = v.database_specific && typeof v.database_specific === 'object' ? v.database_specific : {};
  const sev = String(ds.severity ?? '').toLowerCase();
  return {
    id: v.id, ids, aliases: ids.filter((x) => x !== v.id), cve: ids.filter((x) => CVE_RE.test(x)), ghsa: ids.filter((x) => GHSA_RE.test(x)),
    summary: str(v.summary).slice(0, 500), details: str(v.details).slice(0, 2000), modified: str(v.modified), published: str(v.published),
    withdrawn: !!v.withdrawn, disputed: ds.disputed === true || /\*\*\s*DISPUTED\s*\*\*|\bDISPUTED\b/.test(text) || arr(ds.tags).includes('disputed'),
    severity: ({ critical: 'critical', high: 'high', moderate: 'medium', medium: 'medium', low: 'low' })[sev] ?? arr(v.severity).map((s) => (/CVSS_V3|CVSS_V4/.test(str(s?.type)) ? cvss3Severity(s.score) : null)).find(Boolean) ?? null, kind,
    affected: arr(v.affected).filter((a) => a && typeof a === 'object'),
  };
}

/** Alias-graph merge: advisories sharing any id/alias become one advisory. */
export function mergeAdvisories(list) {
  const parent = new Map(); const find = (x) => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const adv = arr(list).filter(Boolean);
  for (const a of adv) for (const id of a.ids) if (!parent.has(id)) parent.set(id, id);
  for (const a of adv) for (const id of a.ids) parent.set(find(id), find(a.ids[0]));
  const groups = new Map();
  for (const a of adv) { const k = find(a.ids[0]); (groups.get(k) ?? groups.set(k, []).get(k)).push(a); }
  return [...groups.values()].map((g) => {
    const ids = uniq(g.flatMap((a) => a.ids));
    const primary = ids.find((i) => GHSA_RE.test(i)) ?? ids.find((i) => CVE_RE.test(i)) ?? g[0].id;
    const ts = (x) => { const t = Date.parse(x); return Number.isFinite(t) ? t : -Infinity; }; const latest = g.reduce((m, a) => (ts(a.modified) > ts(m.modified) ? a : m), g[0]);
    return {
      ...latest, id: primary, ids, aliases: ids.filter((i) => i !== primary), cve: ids.filter((i) => CVE_RE.test(i)), ghsa: ids.filter((i) => GHSA_RE.test(i)),
      modified: latest.modified, published: g.map((a) => a.published).filter(Boolean).sort()[0] ?? '', withdrawn: g.every((a) => a.withdrawn), disputed: g.some((a) => a.disputed),
      severity: g.map((a) => a.severity).find(Boolean) ?? null, affected: g.flatMap((a) => (a.withdrawn && !g.every((x) => x.withdrawn) ? [] : a.affected)),
      summary: g.map((a) => a.summary).find(Boolean) ?? '', kind: g[0].kind,
    };
  }).sort((a, b) => cmpN(a.id, b.id));
}

const normName = (eco, n) => { n = String(n ?? ''); const b = distroBase(eco); return b === 'PyPI' ? n.toLowerCase().replace(/[-_.]+/g, '-') : b === 'npm' || b === 'Packagist' || b === 'NuGet' ? n.toLowerCase() : n; };
const ecoOf = (e) => (distroBase(e) === 'GIT' ? 'GIT' : distroBase(e));

const RPM_ECOSYSTEMS = new Set(['Red Hat', 'Rocky Linux', 'AlmaLinux', 'SUSE', 'openSUSE', 'RPM']);

/**
 * Does `version` fall in an OSV `affected` entry? -> {affected:bool, fixed:[...]}; null = cannot evaluate.
 * `affected: null` with `check: 'epoch'`: the rpm version states no epoch and the answer depends on it.
 */
export function evalAffected(version, aff, ecosystem) {
  const eco = ecosystem ?? aff?.package?.ecosystem;
  const stated = evalStated(version, aff, eco);
  if (!stated || !RPM_ECOSYSTEMS.has(distroBase(eco)) || /^\d+:/.test(String(version))) return stated;
  const bounds = [...arr(aff?.versions), ...arr(aff?.ranges).flatMap((r) => arr(r?.events).flatMap((e) => Object.values(e ?? {})))];
  const epochs = uniq(bounds.map((x) => /^([1-9]\d*):/.exec(String(x))?.[1]).filter(Boolean));
  if (epochs.every((e) => evalStated(`${e}:${version}`, aff, eco)?.affected === stated.affected)) return stated;
  // `likely`: the numbers alone, epochs set aside, still put the version in range
  const bare = (x) => (typeof x === 'string' ? x.replace(/^\d+:/, '') : x);
  const numbersOnly = {
    ...aff,
    versions: arr(aff?.versions).map(bare),
    ranges: arr(aff?.ranges).map((r) => ({ ...r, events: arr(r?.events).map((e) => Object.fromEntries(Object.entries(e ?? {}).map(([k, x]) => [k, bare(x)]))) })),
  };
  return { affected: null, check: 'epoch', likely: evalStated(version, numbersOnly, eco)?.affected !== false, fixed: fixedOf(aff) };
}

function evalStated(version, aff, eco) {
  if (arr(aff?.versions).some((x) => x === version || compareVersions(eco, x, version) === 0)) return { affected: true, fixed: fixedOf(aff) };
  if (!/\d/.test(String(version))) return null; // non-numeric ('latest', branch) cannot be range-evaluated
  let evaluable = false;
  for (const r of arr(aff?.ranges)) {
    if (r?.type === 'GIT') continue; evaluable = true;
    const evs = arr(r.events).filter((e) => e && typeof e === 'object');
    const key = (e) => e.introduced ?? e.fixed ?? e.last_affected ?? e.limit ?? '0';
    const sorted = [...evs].sort((a, b) => (key(a) === '0' ? (key(b) === '0' ? 0 : -1) : key(b) === '0' ? 1 : compareVersions(eco, key(a), key(b)) || ('introduced' in a ? -1 : 1)));
    let on = false;
    for (const e of sorted) {
      if ('introduced' in e) { if (e.introduced === '0' || compareVersions(eco, version, e.introduced) >= 0) on = true; }
      else if ('fixed' in e) { if (compareVersions(eco, version, e.fixed) >= 0) on = false; }
      else if ('last_affected' in e) { if (compareVersions(eco, version, e.last_affected) > 0) on = false; }
      else if ('limit' in e) { if (compareVersions(eco, version, e.limit) >= 0) on = false; }
    }
    if (on) { const nf = evs.map((e) => e.fixed).filter((f) => typeof f === 'string' && compareVersions(eco, f, version) > 0).sort((p, q) => compareVersions(eco, p, q))[0]; return { affected: true, fixed: nf ? [nf] : [] }; }
  }
  return evaluable || arr(aff?.versions).length ? { affected: false, fixed: [] } : null;
}
const fixedOf = (aff) => uniq(arr(aff?.ranges).filter((r) => r?.type !== 'GIT').flatMap((r) => arr(r.events).map((e) => e?.fixed).filter((x) => typeof x === 'string')));

function smallestFixed(eco, cur, fixed) {
  const higher = fixed.filter((f) => compareVersions(eco, f, cur) > 0).sort((a, b) => compareVersions(eco, a, b));
  if (!higher.length) return { smallestFixedVersion: null, majorUpgradeRequired: false };
  const major = (v) => (/^[v=]*(\d+)/.exec(String(v).replace(/^\d+:/, '')) ?? [])[1];
  if (['Ubuntu', 'Debian', 'Alpine'].includes(distroBase(eco))) return { smallestFixedVersion: higher[0], majorUpgradeRequired: false };
  const same = higher.find((f) => major(f) === major(cur));
  return same ? { smallestFixedVersion: same, majorUpgradeRequired: false } : { smallestFixedVersion: higher[0], majorUpgradeRequired: true };
}

function affectedMatchesComponent(c, aff) {
  const p = aff?.package; if (!p || typeof p !== 'object') return false;
  const ae = ecoOf(p.ecosystem);
  if (str(p.purl)) { const pp = parsePurl(p.purl); if (pp && pp.type === parsePurl(c.purl)?.type && normName(c.ecosystem, pp.name) === normName(c.ecosystem, c.name)) return distroOk(c, p.ecosystem); }
  const ce = c.ecosystem === 'runtime' ? 'runtime' : c.ecosystem;
  if (ae.toLowerCase() !== ce.toLowerCase() && !(ce === 'runtime' && ae.toLowerCase() === 'generic')) return false;
  return normName(c.ecosystem, p.name) === normName(c.ecosystem, c.name) && distroOk(c, p.ecosystem);
}
// Releases that are not named by their number: openSUSE `Leap 15.5`, SUSE `Linux Enterprise Module for Basesystem 15 SP5`,
// Ubuntu `Pro:18.04:LTS`. This only adds matches to the number comparison below. 'check': the service pack decides it.
function namedRelease(f, distro) {
  const d = distro.toLowerCase();
  if (f[0] === 'Ubuntu') return f[1] === 'Pro' && /^\d/.test(f[2] ?? '') && `${d.replace(/^ubuntu-/, '')}.`.startsWith(`${f[2]}.`);
  if (f[0] === 'openSUSE') {
    const leap = /^Leap (\d+\.\d+)$/.exec(f[1]);
    return Boolean(leap) && d.replace(/^(?:opensuse-)?(?:leap-)?/, '') === leap[1];
  }
  if (f[0] !== 'SUSE') return false;
  const named = /^Linux Enterprise (.+?) (\d+)(?: SP(\d+))?(-(?:LTSS|ESPOS)\b.*)?$/.exec(f[1]);
  const at = /^(?:(?:sles_sap|sles|sled|sle|suse)-)?(\d+)(?:(?:\.|-?sp)(\d+))?$/.exec(d);
  if (!named || !at || named[2] !== at[1]) return false;
  const module = named[3] === undefined && named[1].startsWith('Module ');
  if (at[2] === undefined) return named[3] === undefined && !named[4] ? true : 'check';
  if ((module && named[2] === '12') || (named[3] ?? '0') === at[2]) return true;
  // a module named without a service pack may mean the first release only (SLE 15)
  return module ? 'check' : false;
}
function distroOk(c, advEco) {
  const f = String(advEco ?? '').split(':'); if (!f[1] || !c.distro) return true;
  const named = namedRelease(f, String(c.distro)); if (named) return named;
  // `Red Hat:enterprise_linux:9::baseos` names a product before the release. Only the RHEL ones are an OS release;
  // an extended-support stream (`rhel_eus:9.2`) counts only for a system that states that minor release.
  const redHat = f[0] === 'Red Hat'; const stream = redHat && /^rhel_(?:eus|aus|tus|e4s)$/.test(f[1]);
  const rel = redHat && (stream || f[1] === 'enterprise_linux') ? String(f[2] ?? '') : f[1];
  const cr = String(c.distro).replace(/^[a-z]+-/i, '').replace(/^v/, ''); const A = cr.split('.'); const B = rel.replace(/^v/, '').split('.'); const n = Math.min(A.length, B.length); return (!stream || A.length >= B.length) && A.slice(0, n).every((s, i) => s === B[i]);
}

/** Match inventory components against advisories -> RawFinding-like objects. */
export function matchInventory(inventory, advisories, opts = {}) {
  const out = []; const enrich = opts.enrichment ?? {};
  try {
    const merged = advisories?.some?.((a) => a && a.kind === 'merged') ? advisories : mergeAdvisories(advisories);
    for (const c of arr(inventory?.components)) {
      if (!c?.version || c.range || !c.purl) continue;
      const comp = { ...c, distro: c.distro ?? parsePurl(c.purl)?.distro };
      for (const a of merged) {
        let hit = null; let unsure = null; let likely = false; let pack = false; const fixed = []; const maybeFixed = [];
        for (const aff of arr(a.affected)) {
          const fit = affectedMatchesComponent(comp, aff); if (!fit) continue;
          const ev = evalAffected(comp.version, aff, c.ecosystem === 'runtime' ? 'runtime' : aff.package?.ecosystem ?? c.ecosystem);
          if (fit === 'check') { if (ev?.affected || ev?.check) { unsure = aff; pack = true; maybeFixed.push(...ev.fixed); } }
          else if (ev?.affected) { hit = aff; fixed.push(...ev.fixed); } else if (ev?.check) { unsure = aff; likely ||= ev.likely; maybeFixed.push(...ev.fixed); }
        }
        if (!hit && !unsure) continue;
        const fixedIn = uniq(hit ? fixed : maybeFixed); const eco = (hit ?? unsure).package?.ecosystem ?? c.ecosystem;
        const kevInfo = a.cve.map((x) => enrich.kev?.[x.toUpperCase()]).find(Boolean);
        const epss = a.cve.map((x) => enrich.epss?.[x.toUpperCase()]).filter(Boolean).sort((p, q) => q.score - p.score)[0] ?? null;
        const kevKnown = enrich.kev ? (kevInfo ? true : false) : null;
        let sev = a.severity ?? 'medium'; if (kevKnown && (sev === 'low' || sev === 'medium')) sev = 'high';
        out.push({
          providerId: 'intel', ruleId: a.id, category: a.kind === 'eol' ? 'SUP-EOL' : kevKnown ? 'SUP-KEV' : 'SUP-VULN-DEPS',
          title: `${hit ? '' : pack ? 'Check the service pack: ' : 'Check the rpm epoch: '}${a.summary || `${a.id} affects ${c.name}`}`.slice(0, 200), severity: a.withdrawn ? 'info' : hit || likely || (pack && kevKnown) ? sev : 'low', confidence: !hit ? 'low' : c.versionKind === 'declared' ? 'medium' : 'high',
          file: c.source, cwe: [], cve: a.cve, ghsa: a.ghsa, aliases: a.aliases, kev: kevKnown, kevDateAdded: kevInfo ?? null, epss,
          package: { ecosystem: c.ecosystem, name: c.name, version: c.version, fixedIn }, component: c.component, purl: c.purl, versionKind: c.versionKind, ...(c.priorVersion ? { fingerprintVersion: c.priorVersion } : {}),
          withdrawn: a.withdrawn, disputed: a.disputed, advisoryModified: a.modified, advisoryKind: a.kind, advisoryEcosystem: eco,
          ...smallestFixed(c.ecosystem === 'runtime' ? 'runtime' : eco, c.version, fixedIn),
          message: `${c.name}@${c.version} ${hit ? 'is within an affected range of' : pack ? 'may or may not, depending on the service pack, be affected by' : 'states no rpm epoch, so it may or may not be affected by'} ${a.id}${fixedIn.length ? `; fixed in ${fixedIn.join(', ')}` : ''}`.slice(0, 400),
        });
      }
    }
  } catch { /* never throw */ }
  return out;
}

// ---------- cache + network ----------
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const defaultCache = () => path.join(os.homedir(), '.ukit', 'cache', 'security-intel');
const cfile = (dir, src, key) => path.join(dir, src, `${sha(key).slice(0, 32)}.json`);
function readCache(dir, src, key) { try { const e = JSON.parse(fs.readFileSync(cfile(dir, src, key), 'utf8')); return e && e.schemaVersion === SCHEMA ? e : null; } catch { return null; } }
function writeCache(dir, src, key, entry) {
  try {
    const f = cfile(dir, src, key); fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
    const tmp = `${f}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ ...entry, key, schemaVersion: SCHEMA }), { mode: 0o600 }); fs.renameSync(tmp, f);
  } catch { /* cache is best-effort */ }
}

function endpoints() {
  const b = process.env.UKIT_SECURITY_INTEL_BASEURL;
  if (b) { try { const u = new URL(b); if (['127.0.0.1', 'localhost', '[::1]', '::1'].includes(u.hostname) && u.protocol === 'http:') { const o = b.replace(/\/$/, ''); return { osv: `${o}/osv`, kev: `${o}/kev.json`, epss: `${o}/epss`, nvd: `${o}/nvd`, eol: `${o}/eol` }; } } catch { /* ignore */ } }
  return { osv: 'https://api.osv.dev', kev: 'https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', epss: 'https://api.first.org/data/v1/epss', nvd: 'https://services.nvd.nist.gov/rest/json/cves/2.0', eol: 'https://endoflife.date/api' };
}
const sleep = (ms, signal) => new Promise((resolve) => {
  if (signal?.aborted) return resolve();
  const done = () => { clearTimeout(t); signal?.removeEventListener?.('abort', done); resolve(); };
  const t = setTimeout(done, ms); signal?.addEventListener?.('abort', done, { once: true });
});

async function readCapped(res) {
  const len = +(res.headers?.get?.('content-length') ?? 0); if (len > MAX_BYTES) throw new Error('response-too-large');
  if (res.body?.getReader) {
    const rd = res.body.getReader(); const chunks = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.byteLength; if (n > MAX_BYTES) { try { await rd.cancel(); } catch { /* */ } throw new Error('response-too-large'); } chunks.push(value); }
    return Buffer.concat(chunks).toString('utf8');
  }
  const t = await res.text(); if (Buffer.byteLength(t) > MAX_BYTES) throw new Error('response-too-large'); return t;
}

async function httpJson(url, init, o) {
  let err = 'unknown';
  for (let a = 0; a <= 2; a++) {
    if (o.signal?.aborted) return { error: 'aborted' };
    const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), o.timeoutMs);
    const onAbort = () => ac.abort(); o.signal?.addEventListener?.('abort', onAbort, { once: true });
    let wait = 250 * (a + 1) * (o.backoffMs ?? 1);
    try {
      let res; let cur = url;
      for (let hop = 0; ; hop++) {
        res = await o.fetchImpl(cur, { ...init, redirect: 'manual', signal: ac.signal });
        if (!(res.status >= 300 && res.status < 400)) break;
        const loc = res.headers?.get?.('location'); try { await res.body?.cancel?.(); } catch { /* */ }
        let nx = null; try { nx = loc ? new URL(loc, cur) : null; } catch { /* */ }
        // credentials/headers must never follow a redirect to another origin (or downgrade scheme)
        if (!nx || hop >= 3 || nx.origin !== new URL(cur).origin) return { error: 'redirect-refused' };
        cur = nx.toString();
      }
      if (res.status === 429 || res.status >= 500) {
        err = `http-${res.status}`; const h = res.headers?.get?.('retry-after'); const ra = h ? Number(h) : NaN; if (res.status === 429 && Number.isFinite(ra)) wait = Math.min(ra * 1000, RETRY_AFTER_CAP_MS);
        try { await res.text?.(); } catch { /* */ }
      } else if (!res.ok) { return { error: `http-${res.status}` };
      } else {
        const text = await readCapped(res);
        try { return { data: JSON.parse(text), etag: res.headers?.get?.('etag') ?? null, sha256: sha(text) }; } catch { return { error: 'bad-json' }; }
      }
    } catch (e) { err = ac.signal.aborted ? (o.signal?.aborted ? 'aborted' : 'timeout') : String(e?.message ?? e).slice(0, 120); if (err === 'response-too-large') return { error: err }; }
    finally { clearTimeout(timer); o.signal?.removeEventListener?.('abort', onAbort); }
    if (a < 2) await sleep(wait, o.signal);
  }
  return { error: err };
}

const isoNow = (ctx) => new Date(ctx.now()).toISOString();
function track(ctx, name, r) {
  const s = ctx.sources.get(name) ?? { name, ok: true, fresh: true, retrievedAt: null, error: null };
  if (r.error) { s.ok = false; s.error ??= r.error; }
  if (r.stale) s.fresh = false;
  if (r.retrievedAt && (!s.retrievedAt || r.retrievedAt < s.retrievedAt)) s.retrievedAt = r.retrievedAt;
  ctx.sources.set(name, s);
}

/** cache-first JSON load. fn validates/reduces. Returns {data, error, stale, retrievedAt}. */
async function load(ctx, source, key, url, init, { reduce = (x) => x, isFresh } = {}) {
  const e = readCache(ctx.cacheDir, source, key);
  const age = e ? ctx.now() - Date.parse(e.retrievedAt) : Infinity;
  if (e && !ctx.force && age < ctx.maxAgeMs && (!isFresh || isFresh(e))) return { data: e.data, retrievedAt: e.retrievedAt, cached: true };
  if (ctx.network === 'off') return e ? { data: e.data, retrievedAt: e.retrievedAt, stale: age >= ctx.maxAgeMs, error: age >= ctx.maxAgeMs ? null : null, cached: true } : { data: null, error: 'network-off' };
  const r = await httpJson(url, init, ctx);
  if (r.error || r.data === undefined) return e ? { data: e.data, retrievedAt: e.retrievedAt, stale: true, error: r.error, cached: true } : { data: null, error: r.error ?? 'empty-response' };
  let data; try { data = reduce(r.data); } catch { data = null; }
  if (data === null || data === undefined) return e ? { data: e.data, retrievedAt: e.retrievedAt, stale: true, error: 'bad-shape', cached: true } : { data: null, error: 'bad-shape' };
  const retrievedAt = isoNow(ctx);
  writeCache(ctx.cacheDir, source, key, { source, url: url.split('?')[0], retrievedAt, upstreamModified: data?.modified ?? null, etag: r.etag, sha256: r.sha256, data });
  return { data, retrievedAt, fresh: true };
}

const PRODUCT = { node: 'nodejs', nodejs: 'nodejs', python: 'python', php: 'php', go: 'go', golang: 'go', ruby: 'ruby', ubuntu: 'ubuntu', debian: 'debian', alpine: 'alpine-linux', nginx: 'nginx', postgres: 'postgresql', mysql: 'mysql', redis: 'redis', mongo: 'mongodb', openjdk: 'java', java: 'java' };
const verOf = (s) => (/^v?(\d+(?:\.\d+)*)/.exec(String(s)) ?? [])[1] ?? null;
// runtime/product -> NVD CPE vendor:product (application CPEs only; OS packages come from OSV distro advisories)
const CPE = { node: ['nodejs:node.js'], nodejs: ['nodejs:node.js'], php: ['php:php'], python: ['python:python'], go: ['golang:go'], golang: ['golang:go'], ruby: ['ruby-lang:ruby'], nginx: ['f5:nginx', 'nginx:nginx'], postgres: ['postgresql:postgresql'], mysql: ['oracle:mysql'], redis: ['redis:redis'], mongo: ['mongodb:mongodb'], openjdk: ['oracle:openjdk'] };
/** NVD CVE API page -> compact CVE list with the affected ranges of the queried product(s). null = bad shape. */
function nvdCpe(d, prods) {
  if (!Array.isArray(d?.vulnerabilities)) return null;
  const mine = (cm) => prods.some((p) => str(cm?.criteria).startsWith(`cpe:2.3:a:${p}:`));
  const items = d.vulnerabilities.map((x) => x?.cve).filter((c) => c && CVE_RE.test(str(c.id))).map((c) => {
    const m = c.metrics ?? {}; const ranges = []; const platforms = [];
    const severity = str([...arr(m.cvssMetricV40), ...arr(m.cvssMetricV31), ...arr(m.cvssMetricV30), ...arr(m.cvssMetricV2)].map((x) => x?.cvssData?.baseSeverity ?? x?.baseSeverity).find(Boolean)).toLowerCase();
    for (const cfg of arr(c.configurations)) {
      const cms = arr(cfg?.nodes).flatMap((n) => arr(n?.cpeMatch)); if (!cms.some((cm) => cm?.vulnerable && mine(cm))) continue;
      if (str(cfg.operator) === 'AND') for (const cm of cms) if (!cm?.vulnerable) platforms.push(str(cm.criteria).split(':').slice(3, 5).join(' '));
      for (const cm of cms) {
        if (!cm?.vulnerable || !mine(cm)) continue; const ver = str(cm.criteria).split(':')[5];
        if (ver && ver !== '*' && ver !== '-') { ranges.push({ type: 'SEMVER', events: [{ introduced: ver }, { last_affected: ver }] }); continue; }
        const ev = [{ introduced: str(cm.versionStartIncluding) || str(cm.versionStartExcluding) || '0' }];
        if (cm.versionEndExcluding) ev.push({ fixed: str(cm.versionEndExcluding) }); else if (cm.versionEndIncluding) ev.push({ last_affected: str(cm.versionEndIncluding) });
        ranges.push({ type: 'SEMVER', events: ev });
      }
    }
    return { id: c.id.toUpperCase(), status: str(c.vulnStatus), published: str(c.published), modified: str(c.lastModified), summary: str(arr(c.descriptions).find((x) => x?.lang === 'en')?.value).slice(0, 400), severity, ranges, platforms: uniq(platforms), disputed: arr(c.cveTags).some((t) => arr(t?.tags).includes('disputed')) };
  });
  return { total: Number(d.totalResults) || items.length, count: d.vulnerabilities.length, items };
}

/** Refresh intelligence for an inventory -> snapshot. */
// querybatch pages per query (next_page_token): follow every token, or report the lookup as incomplete
async function osvQueryBatch(ep, purls, ctx) {
  const results = purls.map(() => ({ vulns: [] }));
  let pending = purls.map((p, k) => [k, { package: { purl: p } }]);
  for (let page = 0; pending.length; page++) {
    if (page >= 50) return { results: null, error: 'pagination-limit' };
    const r = await httpJson(`${ep.osv}/v1/querybatch`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ queries: pending.map(([, q]) => q) }) }, ctx);
    if (r.error) return { results: null, error: r.error };
    if (!Array.isArray(r.data?.results) || r.data.results.length !== pending.length) return { results: null, error: 'empty-response' };
    pending = pending.flatMap(([k, q], i) => { const x = r.data.results[i]; results[k].vulns.push(...arr(x?.vulns)); return x?.next_page_token ? [[k, { ...q, page_token: x.next_page_token }]] : []; });
  }
  return { results };
}

export async function refreshIntel(inventory, opts = {}) {
  const ctx = {
    cacheDir: opts.cacheDir ?? defaultCache(), maxAgeMs: (opts.maxAgeHours ?? 24) * 3600e3, force: !!opts.force, network: opts.network === 'off' ? 'off' : 'auto',
    fetchImpl: opts.fetchImpl ?? globalThis.fetch?.bind(globalThis), signal: opts.signal, timeoutMs: opts.timeoutMs ?? 20000, backoffMs: opts.backoffMs ?? 1,
    now: typeof opts.now === 'function' ? opts.now : () => (opts.now instanceof Date ? opts.now.getTime() : typeof opts.now === 'number' ? opts.now : Date.now()), sources: new Map(),
  };
  if (!ctx.fetchImpl) ctx.network = 'off';
  const ep = endpoints(); const changed = []; const raw = []; const enrichment = { kev: undefined, epss: {} };
  const comps = arr(inventory?.components).filter((c) => c?.purl && c.version && !c.range);
  try {
    // 1. OSV: per-component id lists, then full advisories
    const idsByPurl = new Map(); const need = [];
    for (const c of comps) {
      if (idsByPurl.has(c.purl)) continue; idsByPurl.set(c.purl, null);
      const e = readCache(ctx.cacheDir, 'osv-query', c.purl);
      if (e && !ctx.force && ctx.now() - Date.parse(e.retrievedAt) < ctx.maxAgeMs) { idsByPurl.set(c.purl, e.data); track(ctx, 'osv', { retrievedAt: e.retrievedAt }); } else need.push(c.purl);
    }
    for (let i = 0; i < need.length; i += 500) {
      const chunk = need.slice(i, i + 500); const key = `batch:${chunk[0]}`;
      let results = null; let err = null;
      if (ctx.network === 'off') err = 'network-off';
      else ({ results, error: err = null } = await osvQueryBatch(ep, chunk, ctx));
      if (!results) { track(ctx, 'osv', { error: err }); for (const p of chunk) { const e = readCache(ctx.cacheDir, 'osv-query', p); if (e) { idsByPurl.set(p, e.data); track(ctx, 'osv', { stale: true, retrievedAt: e.retrievedAt }); } } continue; }
      const at = isoNow(ctx);
      chunk.forEach((p, k) => { const ids = arr(results[k]?.vulns).map((v) => ({ id: str(v?.id), modified: str(v?.modified) })).filter((v) => v.id); idsByPurl.set(p, ids); writeCache(ctx.cacheDir, 'osv-query', p, { source: 'osv-query', retrievedAt: at, data: ids }); });
      track(ctx, 'osv', { retrievedAt: at }); void key;
    }
    if (comps.length && !ctx.sources.has('osv')) track(ctx, 'osv', {});
    const wanted = new Map();
    for (const ids of idsByPurl.values()) for (const v of arr(ids)) if (!wanted.has(v.id) || wanted.get(v.id) < v.modified) wanted.set(v.id, v.modified);
    for (const [id, modified] of wanted) {
      const prev = readCache(ctx.cacheDir, 'osv-vuln', id);
      const r = await load(ctx, 'osv-vuln', id, `${ep.osv}/v1/vulns/${encodeURIComponent(id)}`, {}, { reduce: (d) => (d && typeof d === 'object' && str(d.id) ? d : null), isFresh: (e) => !modified || str(e.data?.modified) >= modified });
      track(ctx, 'osv', { error: r.error, stale: r.stale });
      if (prev && r.data && str(prev.data?.modified) !== str(r.data.modified)) changed.push(id);
      if (r.data) raw.push(normalizeVuln(r.data));
    }
    // 2. runtime feeds (EOL / security / patch level)
    const rt = comps.filter((c) => c.ecosystem === 'runtime' || c.ecosystem === 'Docker');
    const eolCache = new Map();
    for (const c of rt) {
      const nm = c.ecosystem === 'Docker' ? c.name.split('/').pop() : c.name; const product = PRODUCT[nm]; const v = c.ecosystem === 'Docker' ? verOf(c.version) : c.version.replace(/^v/, '');
      if (!product || !v || !/^\d/.test(v)) continue;
      if (!eolCache.has(product)) { const r = await load(ctx, 'eol', product, `${ep.eol}/${product}.json`, {}, { reduce: (d) => (Array.isArray(d) ? d : null) }); track(ctx, 'endoflife.date', r); eolCache.set(product, arr(r.data)); }
      const entry = eolCache.get(product).filter((e) => e && (v === String(e.cycle) || v.startsWith(`${e.cycle}.`))).sort((a, b) => String(b.cycle).length - String(a.cycle).length)[0];
      if (entry && (entry.eol === true || (typeof entry.eol === 'string' && Date.parse(entry.eol) <= ctx.now()))) {
        const id = `EOL:${product}:${entry.cycle}`;
        raw.push({ id, ids: [id], aliases: [], cve: [], ghsa: [], summary: `${product} ${entry.cycle} reached end of life${typeof entry.eol === 'string' ? ` on ${entry.eol}` : ''}; no further security fixes`, details: '', modified: typeof entry.eol === 'string' ? entry.eol : '', published: '', withdrawn: false, disputed: false, severity: 'medium', kind: 'eol', affected: [{ package: { ecosystem: c.ecosystem === 'Docker' ? 'Docker' : 'runtime', name: c.name }, versions: [c.version] }] });
      }
    }
    // 2b. runtime/product CVEs: one generic NVD CPE match on the exact version (no per-runtime branch).
    const nvdKey = opts.nvdApiKey ?? process.env.NVD_API_KEY; const nvdInit = nvdKey ? { headers: { apiKey: nvdKey } } : {};
    const nvdDelay = opts.nvdDelayMs ?? (nvdKey ? 700 : 6500); let pace = false;
    const fresh = (src, key) => { const e = readCache(ctx.cacheDir, src, key); return !!e && !ctx.force && ctx.now() - Date.parse(e.retrievedAt) < ctx.maxAgeMs; };
    for (const c of rt) {
      const nm = c.ecosystem === 'Docker' ? c.name.split('/').pop() : c.name; const prods = CPE[nm];
      const v = c.ecosystem === 'Docker' ? verOf(c.version) : c.version.replace(/^v/, '');
      if (!prods || !/^\d+\.\d+\.\d+$/.test(v ?? '')) continue;
      for (const p of prods) {
        const cpe = `cpe:2.3:a:${p}:${v}`;
        for (let start = 0, page = 0; page < 5; page++) {
          const key = `${cpe}|${start}`;
          if (ctx.signal?.aborted) break;
          if (pace && ctx.network !== 'off' && !fresh('nvd-cpe', key)) { await sleep(nvdDelay, ctx.signal); if (ctx.signal?.aborted) break; }
          const r = await load(ctx, 'nvd-cpe', key, `${ep.nvd}?virtualMatchString=${encodeURIComponent(cpe)}&resultsPerPage=2000&startIndex=${start}`, nvdInit, { reduce: (d) => nvdCpe(d, prods) });
          track(ctx, 'nvd', r); if (!r.cached && r.error !== 'aborted') pace = true;
          const items = arr(r.data?.items);
          for (const it of items) raw.push({ id: it.id, ids: [it.id], aliases: [], cve: [it.id], ghsa: [], summary: `${it.summary}${it.platforms.length ? ` (only with: ${it.platforms.join(', ')})` : ''}`.slice(0, 500), details: '', modified: it.modified, published: it.published, withdrawn: /rejected/i.test(it.status), disputed: it.disputed, severity: ({ critical: 'critical', high: 'high', medium: 'medium', low: 'low' })[it.severity] ?? null, kind: 'vuln', affected: [{ package: { ecosystem: c.ecosystem, name: c.name }, versions: [c.version], ranges: it.ranges }] });
          const pageSize = Number(r.data?.count) || items.length; start += pageSize; if (!pageSize || start >= (r.data?.total ?? 0)) break;
        }
      }
    }
    // 3. enrichment: KEV, EPSS, NVD (only when there are CVEs)
    const merged = mergeAdvisories(raw.filter(Boolean)); const cves = uniq(merged.flatMap((a) => a.cve)).map((x) => x.toUpperCase());
    if (cves.length) {
      const r = await load(ctx, 'kev', 'catalog', ep.kev, {}, { reduce: (d) => (Array.isArray(d?.vulnerabilities) ? Object.fromEntries(d.vulnerabilities.filter((x) => x?.cveID).map((x) => [String(x.cveID).toUpperCase(), str(x.dateAdded) || true])) : null) });
      track(ctx, 'cisa-kev', r); enrichment.kev = r.data ?? undefined;
      const miss = [];
      for (const cv of cves) { const e = readCache(ctx.cacheDir, 'epss', cv); if (e && !ctx.force && ctx.now() - Date.parse(e.retrievedAt) < ctx.maxAgeMs) { if (e.data) enrichment.epss[cv] = e.data; } else miss.push(cv); }
      for (let i = 0; i < miss.length; i += 50) {
        const chunk = miss.slice(i, i + 50);
        if (ctx.network === 'off') { track(ctx, 'first-epss', { error: 'network-off' }); break; }
        const rr = await httpJson(`${ep.epss}?cve=${chunk.join(',')}`, {}, ctx);
        if (rr.error || !Array.isArray(rr.data?.data)) { track(ctx, 'first-epss', { error: rr.error ?? 'bad-shape' }); continue; }
        const at = isoNow(ctx); track(ctx, 'first-epss', { retrievedAt: at });
        for (const cv of chunk) { const d = rr.data.data.find((x) => String(x?.cve).toUpperCase() === cv); const val = d ? { score: Number(d.epss), percentile: Number(d.percentile), date: str(d.date) } : null; writeCache(ctx.cacheDir, 'epss', cv, { source: 'epss', retrievedAt: at, data: val }); if (val) enrichment.epss[cv] = val; }
      }
      const key = opts.nvdApiKey ?? process.env.NVD_API_KEY;
      if (opts.nvd || key) {
        for (const cv of cves.slice(0, opts.nvdMax ?? 25)) {
          const rr = await load(ctx, 'nvd', cv, `${ep.nvd}?cveId=${encodeURIComponent(cv)}`, key ? { headers: { apiKey: key } } : {}, { reduce: (d) => { const c = d?.vulnerabilities?.[0]?.cve; return c ? { status: str(c.vulnStatus), disputed: /disputed/i.test(str(c.vulnStatus)) || arr(c.cveTags).some((t) => arr(t?.tags).includes('disputed')) } : null; } });
          track(ctx, 'nvd', rr); if (rr.data?.disputed) for (const a of merged) if (a.cve.some((x) => x.toUpperCase() === cv)) a.disputed = true;
          if (ctx.signal?.aborted) break;
          if (!rr.cached && ctx.network !== 'off') { await sleep(opts.nvdDelayMs ?? (key ? 700 : 6500), ctx.signal); if (ctx.signal?.aborted) break; }
        }
      }
    }
    const advisories = merged.map((a) => ({ ...a, kind: a.kind }));
    const sources = [...ctx.sources.values()];
    const stale = sources.some((s) => !s.fresh); const complete = sources.every((s) => s.ok) && !(comps.length && !ctx.sources.has('osv'));
    const matches = matchInventory(inventory, advisories, { enrichment });
    const takenAt = isoNow(ctx);
    return { id: sha(JSON.stringify([takenAt, advisories.map((a) => [a.id, a.modified])])).slice(0, 16), takenAt, sources, complete, basis: comps.length ? 'matched' : 'no-resolved-components', stale, changed, advisories, matches, enrichment: { kev: !!enrichment.kev, epss: Object.keys(enrichment.epss).length } };
  } catch (e) {
    return { id: sha(String(e?.message)).slice(0, 16), takenAt: isoNow(ctx), sources: [...ctx.sources.values(), { name: 'intel', ok: false, fresh: false, retrievedAt: null, error: String(e?.message ?? e).slice(0, 200) }], complete: false, stale: true, changed, advisories: [], matches: [], enrichment: { kev: false, epss: 0 } };
  }
}

/** Resolve a named vuln (e.g. a media nickname) via cached advisory aliases/summaries + user-provided alias map. */
export function lookupNamed(name, { cacheDir = defaultCache(), namedAliases = {} } = {}) {
  const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '');
  const want = norm(name); const res = { name: String(name ?? ''), ids: [], advisories: [] };
  if (!want) return res;
  try {
    const mapped = Object.entries(namedAliases ?? {}).filter(([k]) => norm(k) === want).flatMap(([, v]) => arr(Array.isArray(v) ? v : [v])).map(String);
    const all = [];
    const dir = path.join(cacheDir, 'osv-vuln');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) { if (!f.endsWith('.json')) continue; try { const e = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); const a = normalizeVuln(e.data); if (a) all.push(a); } catch { /* skip */ } }
    const idSet = new Set(mapped.map((x) => x.toUpperCase()));
    const hit = all.filter((a) => a.ids.some((i) => idSet.has(i.toUpperCase()) || norm(i) === want) || norm(`${a.summary} ${a.details}`).includes(want));
    const advisories = mergeAdvisories(hit);
    res.advisories = advisories; res.ids = uniq([...mapped, ...advisories.flatMap((a) => a.ids)]);
  } catch { /* never throw */ }
  return res;
}
