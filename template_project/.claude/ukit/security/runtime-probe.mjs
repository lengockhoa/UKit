// runtime-probe.mjs — passive, bounded HTTP probe of an AUTHORIZED target. GET/HEAD only, no body, no cookies,
// no credentials, no form submission; every redirect hop is re-authorized; caps on requests/bytes/time.
import crypto from 'node:crypto';
import { authorizeTarget, CREDENTIAL_VALIDATION } from './scope.mjs';
import { redactText } from '../runtime/mission/redact.mjs';

if (CREDENTIAL_VALIDATION !== false) throw new Error('credential validation must stay disabled');
export { CREDENTIAL_VALIDATION };
const cl = (s, n = 200) => redactText(String(s ?? '')).text.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
const STACK = /(?:at\s+\S+\s+\([^)]*:\d+:\d+\)|Traceback \(most recent call last\)|java\.lang\.\w+Exception|Fatal error:.*on line \d+|goroutine \d+ \[|node_modules\/|SQLSTATE\[)/;

/**
 * probe(url, {projectRoot, discovery, homeDir, active, maxRequests=20, timeoutMs=5000, maxBytes=512KiB, maxRedirects=3, fetchImpl, lookup})
 * -> {ok, authorized, origin?, requests, findings[], notes[], error?}
 * findings: {ruleId, category, title, severity, confidence, message}
 */
export async function probe(url, opts = {}) {
  const { maxRequests = 20, timeoutMs = 5000, maxBytes = 512 * 1024, maxRedirects = 3, fetchImpl = globalThis.fetch } = opts;
  const authOpts = { projectRoot: opts.projectRoot, discovery: opts.discovery, homeDir: opts.homeDir, active: false, lookup: opts.lookup };
  const first = await authorizeTarget(url, authOpts);
  if (!first.ok) return { ok: false, authorized: false, code: first.code, error: first.reason, requests: 0, findings: [], notes: [] };
  const state = { requests: 0 }; const notes = []; const findings = [];
  const f = (ruleId, category, title, severity, confidence, message) => findings.push({ providerId: 'runtime-probe', ruleId, category, title, severity, confidence, cwe: [], cve: [], ghsa: [], message: cl(message), kev: null });

  async function get(target, headers = {}, method = 'GET') {
    let cur = target;
    for (let hop = 0; hop <= maxRedirects; hop++) {
      if (state.requests >= maxRequests) { notes.push('request-cap-reached'); return null; }
      if (hop > 0) { const a = await authorizeTarget(cur, authOpts); if (!a.ok) { notes.push('redirect-out-of-scope'); return null; } }
      state.requests++;
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        const res = await fetchImpl(cur, { method, redirect: 'manual', headers: { 'user-agent': 'ukit-security-probe', accept: '*/*', ...headers }, signal: ctl.signal });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { try { await res.body?.cancel?.(); } catch { /* ignore */ } cur = new URL(res.headers.get('location'), cur).toString(); continue; }
        let body = '';
        if (method === 'GET' && res.body) {
          const reader = res.body.getReader(); let n = 0; const parts = [];
          for (;;) { const { done, value } = await reader.read(); if (done) break; n += value.length; if (n > maxBytes) { try { await reader.cancel(); } catch { /* ignore */ } notes.push('body-truncated'); break; } parts.push(Buffer.from(value)); }
          body = Buffer.concat(parts).toString('utf8');
        }
        return { res, body, url: cur };
      } catch (e) { notes.push(`request-failed:${cl(e?.name || 'error', 40)}`); return null; } finally { clearTimeout(timer); }
    }
    notes.push('too-many-redirects'); return null;
  }

  const main = await get(first.url);
  if (!main) return { ok: false, authorized: true, origin: first.origin, requests: state.requests, findings, notes, error: notes.at(-1) || 'no-response' };
  const h = main.res.headers; const https = new URL(main.url).protocol === 'https:';
  const csp = h.get('content-security-policy');
  if (!csp) f('csp-missing', 'SES-CSP', 'Content-Security-Policy header missing', 'low', 'high', 'no CSP header on the main response');
  else if (/unsafe-inline|unsafe-eval|(?:script-src|default-src)[^;]*\s\*(?:\s|;|$)/.test(csp)) f('csp-unsafe', 'SES-CSP', 'CSP allows unsafe sources', 'medium', 'high', `CSP: ${cl(csp, 160)}`);
  if (!h.get('x-frame-options') && !/frame-ancestors/i.test(csp || '')) f('clickjacking', 'SES-CLICKJACK', 'No clickjacking protection', 'low', 'high', 'neither X-Frame-Options nor frame-ancestors present');
  if (https && !h.get('strict-transport-security')) f('hsts-missing', 'SES-CSP', 'HSTS missing on HTTPS response', 'low', 'high', 'no Strict-Transport-Security header');
  if ((h.get('x-content-type-options') || '').toLowerCase() !== 'nosniff') f('nosniff-missing', 'SES-CSP', 'X-Content-Type-Options: nosniff missing', 'low', 'high', 'header absent');
  const cookies = typeof h.getSetCookie === 'function' ? h.getSetCookie() : (h.get('set-cookie') ? [h.get('set-cookie')] : []);
  for (const c of cookies) {
    const name = cl(c.split('=')[0], 60); const miss = [];
    if (https && !/;\s*secure/i.test(c)) miss.push('Secure'); if (!/;\s*httponly/i.test(c)) miss.push('HttpOnly'); if (!/;\s*samesite=/i.test(c)) miss.push('SameSite');
    if (miss.length) f('cookie-flags', 'SES-COOKIE', `Cookie ${name} missing ${miss.join('/')}`, 'medium', 'high', `Set-Cookie ${name} lacks ${miss.join(', ')} (value not retained)`);
  }
  const srv = `${h.get('server') || ''} ${h.get('x-powered-by') || ''}`;
  if (/\d+\.\d+/.test(srv)) f('version-disclosure', 'SUP-PROXY', 'Server version disclosed', 'low', 'high', `Server/X-Powered-By: ${cl(srv.trim(), 100)}`);

  // CORS: arbitrary origin first; only when that is refused, try the subtler trusts Burp reports
  // (plain-http scheme of the same host, any subdomain, the opaque `null` origin). GET, like a browser.
  const host = new URL(first.url).hostname;
  const corsCheck = async (origin) => { const r = await get(first.url, { origin }); if (!r) return null; const rh = r.res.headers; return { ao: rh.get('access-control-allow-origin'), ac: (rh.get('access-control-allow-credentials') || '').toLowerCase() === 'true' }; };
  const cors = await corsCheck('https://ukit-probe.invalid');
  if (cors) {
    const { ao, ac } = cors;
    if (ao === 'https://ukit-probe.invalid') f('cors-reflect', 'SES-CORS', ac ? 'CORS reflects arbitrary origin with credentials' : 'CORS reflects arbitrary origin', ac ? 'high' : 'medium', 'high', 'Access-Control-Allow-Origin reflected the probe origin');
    else if (ao === '*' && ac) f('cors-wildcard-creds', 'SES-CORS', 'CORS wildcard with credentials', 'medium', 'medium', 'Allow-Origin * with Allow-Credentials true');
    else if (ao !== '*') {
      for (const [id, origin, title] of [['cors-subdomain-trusted', `https://ukit-probe.${host}`, 'CORS trusts every subdomain'], ['cors-unencrypted-origin', `http://${host}`, 'CORS trusts the plain-http origin'], ['cors-null-origin', 'null', 'CORS trusts the null origin']]) {
        if (id === 'cors-unencrypted-origin' && !https) continue;
        const r = await corsCheck(origin); if (!r) break;
        if (r.ao === origin) f(id, 'SES-CORS', r.ac ? `${title} with credentials` : title, r.ac ? 'high' : 'medium', 'high', `Access-Control-Allow-Origin echoed ${cl(origin, 80)}`);
      }
    }
  }
  // public source maps expose the original front-end source (Burp "Source code disclosure")
  // first same-origin bundle (a CDN script before it must not hide the app bundle); at most 20 tags examined
  let mapUrl = null; let k = 0;
  for (const m of String(main.body || '').matchAll(/<script\b[^>]{0,2000}?\bsrc\s*=\s*["']([^"'#?]+\.js)(?:\?[^"']*)?["']/gi)) {
    if (++k > 20) break;
    try { const u = new URL(m[1], main.url); if (u.origin === new URL(main.url).origin) { mapUrl = `${u.origin}${u.pathname}.map`; break; } } catch { /* ignore */ }
  }
  if (mapUrl) {
    const sm = await get(mapUrl, {}, 'HEAD');
    const ct = sm?.res.headers.get('content-type') || '';
    // HTML = SPA fallback (not a map); JSON/octet-stream = a real map; anything else (missing, text/plain) stays low confidence
    if (sm && sm.res.status === 200 && !/text\/html/i.test(ct)) f('sourcemap-exposed', 'SES-CLIENT-EXPOSURE', 'JavaScript source map publicly served', 'medium', /json|octet-stream/i.test(ct) ? 'high' : 'low', `source map reachable for ${cl(new URL(mapUrl).pathname, 120)}${/json|octet-stream/i.test(ct) ? '' : ` (content-type ${cl(ct || 'missing', 40)}; confirm with a GET)`}`);
  }
  const rnd = `/${crypto.randomBytes(8).toString('hex')}`;
  const nf = await get(new URL(rnd, first.url).toString());
  if (nf && STACK.test(nf.body)) f('verbose-errors', 'API-ERRORS', 'Verbose error page exposes internals', 'medium', 'medium', 'stack-trace markers on a random 404 path');
  return { ok: true, authorized: true, origin: first.origin, basis: first.basis, requests: state.requests, findings, notes };
}
