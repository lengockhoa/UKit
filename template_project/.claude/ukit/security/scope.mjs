// scope.mjs — runtime target authorization. Project config can NEVER widen scope; only the user-level
// ~/.ukit/config.json allowlist or a project-declared loopback port (passive only) can authorize a target.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import dns from 'node:dns';
import net from 'node:net';

export const CREDENTIAL_VALIDATION = false;

const deny = (code, reason) => ({ ok: false, code, reason });
const stripBr = (h) => h.replace(/^\[|\]$/g, '').toLowerCase();
export function isLoopbackAddr(a) {
  const h = stripBr(a);
  if (h === 'localhost' || h === '::1' || h.endsWith('.localhost')) return true;
  const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h); const v4 = m ? m[1] : h;
  return net.isIPv4(v4) && v4.startsWith('127.');
}
export function isPrivateOrMeta(a) {
  const h = stripBr(a); const m = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(h); const v = m ? m[1] : h;
  if (net.isIPv4(v)) { const [x, y] = v.split('.').map(Number); return x === 10 || x === 0 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127); }
  if (net.isIPv6(v)) return /^(fc|fd|fe80|fe[89ab])/i.test(v) || v === '::';
  return false;
}
const isMetadata = (a) => { const h = stripBr(a); return h === '169.254.169.254' || h === 'metadata.google.internal' || h === 'fd00:ec2::254' || h.startsWith('169.254.'); };

export function loadUserTargets(homeDir = os.homedir()) {
  try {
    const c = JSON.parse(fs.readFileSync(path.join(homeDir, '.ukit', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    const list = c?.security?.runtimeTargets;
    if (!Array.isArray(list)) return [];
    return list.filter((e) => e && typeof e.origin === 'string').map((e) => { try { return { origin: new URL(e.origin).origin, active: e.active === true }; } catch { return null; } }).filter(Boolean);
  } catch { return []; }
}

/**
 * authorizeTarget(urlStr, {projectRoot, discovery, homeDir, active=false, lookup}) ->
 *   {ok:true, origin, url, host, port, basis:'user-allowlist'|'declared-loopback', active} | {ok:false, code:'unauthorized-target'|'invalid-target', reason}
 * Only the HOME config is read; projectRoot config is deliberately ignored.
 */
export async function authorizeTarget(urlStr, { projectRoot, discovery = {}, homeDir = os.homedir(), active = false, lookup = dns.promises.lookup } = {}) {
  let u;
  try { u = new URL(String(urlStr)); } catch { return deny('invalid-target', 'not a valid URL'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return deny('invalid-target', 'only http/https allowed');
  if (u.username || u.password) return deny('invalid-target', 'userinfo not allowed');
  const port = Number(u.port || (u.protocol === 'https:' ? 443 : 80));
  if (!(port >= 1 && port <= 65535)) return deny('invalid-target', 'bad port');
  const host = stripBr(u.hostname);
  const entry = loadUserTargets(homeDir).find((e) => e.origin === u.origin);
  const allowListed = Boolean(entry);
  if (active && !(entry && entry.active)) return deny('unauthorized-target', 'active testing needs a user-level allowlist entry with active:true');
  if (!allowListed) {
    if (!isLoopbackAddr(host)) return deny('unauthorized-target', 'target is not loopback and not in the user-level allowlist');
    const declared = Array.isArray(discovery?.ports) ? discovery.ports.map(Number) : [];
    if (!declared.includes(port)) return deny('unauthorized-target', `loopback port ${port} is not declared by the project`);
  }
  if (isMetadata(host) && !allowListed) return deny('unauthorized-target', 'cloud metadata address');
  // DNS: loopback-claimed names must stay loopback; private/link-local/metadata need explicit allowlist
  if (!net.isIP(host)) {
    let addrs = [];
    try { addrs = (await lookup(host, { all: true })).map((a) => a.address); } catch { if (!(host === 'localhost' || host.endsWith('.localhost'))) return deny('unauthorized-target', 'host does not resolve'); }
    if (!allowListed && isLoopbackAddr(host) && addrs.some((a) => !isLoopbackAddr(a))) return deny('unauthorized-target', 'loopback name resolves to a non-loopback address');
    if (!allowListed && addrs.some((a) => isPrivateOrMeta(a) || isMetadata(a))) return deny('unauthorized-target', 'host resolves to a private/metadata address');
  } else if (!allowListed && (isPrivateOrMeta(host) || isMetadata(host))) return deny('unauthorized-target', 'private or metadata address');
  return { ok: true, origin: u.origin, url: u.toString(), host, port, basis: allowListed ? 'user-allowlist' : 'declared-loopback', active: Boolean(active) };
}
