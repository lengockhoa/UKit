// verify.mjs — objective browser verification over CDP. Never starts/stops dev servers (the agent starts the
// project's dev server); only the Chromium it launched is killed. Evidence is written under .ukit/storage/uiux/.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { discoverBrowserCapabilities } from './browser.mjs';
import { launchChrome } from './cdp.mjs';
import { auditInPage, paletteInPage, perfObserverSource } from './audit-script.mjs';
import { evidenceDir, writeEvidence, compareRuns } from './evidence.mjs';

export const LIMITS = { maxViewports: 6, maxSteps: 20, pageTimeoutMs: 30000, totalDeadlineMs: 120000, maxTabs: 40 };
export const DEFAULT_VIEWPORTS = [{ name: 'desktop', width: 1440, height: 900 }, { name: 'tablet', width: 834, height: 1112 }, { name: 'mobile', width: 390, height: 844 }];
const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 60) || 'page';

export function parseViewports(spec) {
  if (!spec) return DEFAULT_VIEWPORTS;
  const out = [];
  for (const part of String(spec).split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^(?:([A-Za-z][\w-]*):)?(\d{2,5})x(\d{2,5})$/.exec(part);
    if (!m) return { error: `invalid viewport "${part}" (use WxH or name:WxH)` };
    out.push({ name: m[1] ?? `${m[2]}x${m[3]}`, width: +m[2], height: +m[3] });
  }
  if (!out.length) return DEFAULT_VIEWPORTS;
  if (out.length > LIMITS.maxViewports) return { error: `at most ${LIMITS.maxViewports} viewports` };
  return out;
}

/** Authorization: localhost, 127.0.0.1, [::1], file:// inside the project root, or an explicitly allowed host. */
export function authorizeTarget(url, { root, allowHosts = [] } = {}) {
  let u; try { u = new URL(url); } catch { return { ok: false, reason: `invalid URL: ${String(url).slice(0, 80)}` }; }
  if (u.protocol === 'file:') {
    try {
      const real = fs.realpathSync(fileURLToPath(u)); const rr = fs.realpathSync(root);
      return real === rr || real.startsWith(rr + path.sep) ? { ok: true } : { ok: false, reason: 'file:// target is outside the project root' };
    } catch { return { ok: false, reason: 'file:// target does not exist' }; }
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: `protocol ${u.protocol} is not allowed` };
  const host = u.hostname.toLowerCase();
  const allowed = new Set([...LOCAL, ...allowHosts.map((h) => String(h).toLowerCase())]);
  return allowed.has(host) || allowed.has(u.host.toLowerCase()) ? { ok: true } : { ok: false, reason: `host "${host}" is not allowed (localhost, 127.0.0.1, [::1], project file://, or --allow-host)` };
}

const KEYS = { Tab: 9, Enter: 13, Escape: 27, ' ': 32, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Backspace: 8 };
const q = (s) => JSON.stringify(String(s));
const TYPE_MAP = { Document: 'document', Script: 'script', Stylesheet: 'stylesheet', Image: 'image', Font: 'font' };

/** Lab perf facts for the current navigation; anything not measurable is null + listed in `unmeasured`. */
async function collectPerf(page) {
  const unmeasured = []; const n = page.net;
  const inPage = await page.eval('(() => { const P = window.__ukitPerf || {}; const nav = performance.getEntriesByType("navigation")[0]; return { lcp: P.lcp ?? null, cls: P.cls ?? null, longTasks: P.longTasks ?? null, inp: P.inp ?? null, supported: P.supported || {}, observers: !!window.__ukitPerf, dcl: nav && nav.domContentLoadedEventEnd > 0 ? nav.domContentLoadedEventEnd : null }; })()').catch(() => null);
  let heap = null; try { const m = await page.send('Performance.getMetrics'); heap = (m.metrics ?? []).find((x) => x.name === 'JSHeapUsedSize')?.value ?? null; } catch { /* reported below */ }
  const miss = (name, reason) => { unmeasured.push({ name, reason }); return null; };
  const inpOf = (ip) => ip?.inp != null ? Math.round(ip.inp) : null; // null is expected without a driven interaction (not an 'unmeasured' failure)
  const perf = { lab: true, requests: n.requests, transferBytes: n.transferBytes, bytesByType: { ...n.bytesByType },
    lcpMs: inPage?.lcp != null ? Math.round(inPage.lcp) : miss('lcpMs', inPage ? 'no largest-contentful-paint entry observed (unsupported or nothing painted)' : 'page evaluation failed'),
    cls: inPage?.cls != null ? Math.round(inPage.cls * 10000) / 10000 : miss('cls', inPage?.observers ? 'layout-shift observer unsupported' : 'observer not installed'),
    domContentLoadedMs: inPage?.dcl != null ? Math.round(inPage.dcl) : miss('domContentLoadedMs', 'navigation timing entry unavailable'),
    longTasks: inPage?.longTasks != null ? inPage.longTasks : miss('longTasks', 'longtask observer unsupported'),
    inpMs: inpOf(inPage),
    inpNote: 'lab interaction latency (max event duration, INP proxy) — not field INP; null = no qualifying event entry (duration >= 16ms with an interaction) was captured, e.g. no interaction driven or all handlers were fast',
    jsHeapUsedBytes: heap != null ? Math.round(heap) : miss('jsHeapUsedBytes', 'Performance.getMetrics returned no JSHeapUsedSize') };
  return { perf, unmeasured };
}

/** Re-read the INP proxy after interactions (steps/keyboard) have run. */
async function refreshInp(page, perf) {
  const v = await page.eval('new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => { const P = window.__ukitPerf; res(P && P.inp != null ? P.inp : null); }, 200))))').catch(() => null);
  perf.inpMs = v != null ? Math.round(v) : null;
}

class Page {
  constructor(cdp, sid, deadline) { this.cdp = cdp; this.sid = sid; this.deadline = deadline; this.console = []; this.inflight = 0; this.violation = null; this.loaded = null; this.resetNet(); }
  resetNet() { this.net = { ids: new Map(), requests: 0, transferBytes: 0, bytesByType: { script: 0, stylesheet: 0, image: 0, font: 0, document: 0, other: 0 } }; }
  send(m, p, t = LIMITS.pageTimeoutMs) { return this.cdp.send(m, p, this.sid, Math.max(1000, Math.min(t, this.deadline - Date.now()))); }
  async eval(expr) {
    const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(`page script error: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`.slice(0, 200));
    return r.result.value;
  }
  async waitQuiet(ms = 500, max = 10000) { const t0 = Date.now(); let quietSince = Date.now(); while (Date.now() - t0 < max && Date.now() < this.deadline) { if (this.inflight > 0) quietSince = Date.now(); else if (Date.now() - quietSince >= ms) return true; await sleep(50); } return false; }
  async screenshot(file, full) { const r = await this.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: Boolean(full), fromSurface: true }); const buf = Buffer.from(r.data, 'base64'); fs.writeFileSync(file, buf); return buf; }
}

async function setup(cdp, deadline, authz) {
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const page = new Page(cdp, sessionId, deadline);
  cdp.on((m, p) => {
    if (m === 'Runtime.consoleAPICalled' && p.type === 'error') page.console.push({ source: 'console', text: (p.args ?? []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 300) });
    else if (m === 'Runtime.exceptionThrown') page.console.push({ source: 'exception', text: (p.exceptionDetails?.exception?.description ?? p.exceptionDetails?.text ?? '').split('\n')[0].slice(0, 300) });
    else if (m === 'Log.entryAdded' && p.entry?.level === 'error') page.console.push({ source: p.entry.source ?? 'log', text: String(p.entry.text ?? '').slice(0, 200), url: p.entry.url });
    else if (m === 'Network.requestWillBeSent') {
      if (!p.redirectResponse) page.inflight++; // a redirect repeats the event for the same request, which still finishes once
      if (/^(https?|file):/.test(p.request?.url ?? '') && !/\/favicon\.ico(\?|$)/.test(p.request.url) && !page.net.ids.has(p.requestId)) { page.net.requests++; page.net.ids.set(p.requestId, TYPE_MAP[p.type] ?? 'other'); }
    }
    else if (m === 'Network.loadingFinished' || m === 'Network.loadingFailed') {
      page.inflight = Math.max(0, page.inflight - 1);
      if (m === 'Network.loadingFinished' && page.net.ids.has(p.requestId)) { const b = p.encodedDataLength ?? 0; page.net.transferBytes += b; page.net.bytesByType[page.net.ids.get(p.requestId)] += b; }
    }
    else if (m === 'Page.loadEventFired') page.loaded?.();
    else if (m === 'Page.frameNavigated' && !p.frame?.parentId && p.frame?.url && !/^(about:|data:|chrome-error:)/.test(p.frame.url) && !authz(p.frame.url).ok) { page.violation = p.frame.url; page.send('Page.stopLoading').catch(() => {}); page.send('Page.navigate', { url: 'about:blank' }).catch(() => {}); }
    else if (m === 'Fetch.requestPaused') {
      if (!authz(p.request.url).ok) { page.violation = p.request.url; page.send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }).catch(() => {}); } else page.send('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    }
  }, sessionId);
  for (const d of ['Page', 'Runtime', 'Log', 'Network', 'Performance']) await page.send(`${d}.enable`).catch((e) => { if (d !== 'Performance') throw e; });
  await page.send('Network.setCacheDisabled', { cacheDisabled: true }); // every viewport measures a cold load
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: perfObserverSource() });
  await page.send('Fetch.enable', { patterns: [{ resourceType: 'Document' }] }); // blocks redirects to non-allowed origins before they are sent
  return page;
}

async function navigate(page, url) {
  const loaded = new Promise((r) => { page.loaded = r; });
  const nav = await page.send('Page.navigate', { url });
  if (nav.errorText && !page.violation) throw new Error(`navigation failed: ${nav.errorText}`);
  let timer; await Promise.race([loaded, new Promise((r) => { timer = setTimeout(r, LIMITS.pageTimeoutMs); })]); clearTimeout(timer);
  await page.waitQuiet();
}

async function rectCenter(page, selector) {
  return page.eval(`(() => { const e = document.querySelector(${q(selector)}); if (!e) return null; e.scrollIntoView({block:'center'}); const r = e.getBoundingClientRect(); return {x: r.x + r.width/2, y: r.y + r.height/2, w: r.width, h: r.height}; })()`);
}
async function pressKey(page, key) {
  const code = KEYS[key] ?? (key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0); const text = key === 'Enter' ? '\r' : key.length === 1 ? key : undefined;
  await page.send('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', key, windowsVirtualKeyCode: code, text });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code });
}

/** Non-destructive scripted interactions; returns step results. */
async function runSteps(page, steps, dir, label, vpName) {
  const out = []; const findings = []; const shots = [];
  for (const [i, s] of steps.entries()) {
    const rec = { index: i, action: s.action, selector: s.selector ?? null, ok: true };
    try {
      if (s.action === 'click') { const c = await rectCenter(page, s.selector); if (!c) throw new Error('selector not found'); for (const [t, b] of [['mouseMoved'], ['mousePressed', 'left'], ['mouseReleased', 'left']]) await page.send('Input.dispatchMouseEvent', { type: t, x: c.x, y: c.y, button: b ?? 'none', clickCount: b ? 1 : 0 }); await page.waitQuiet(300, 3000); }
      else if (s.action === 'type') { const ok = await page.eval(`(() => { const e = document.querySelector(${q(s.selector)}); if (!e) return false; e.focus(); return true; })()`); if (!ok) throw new Error('selector not found'); await page.send('Input.insertText', { text: String(s.text ?? '') }); }
      else if (s.action === 'press') { if (s.selector) await page.eval(`document.querySelector(${q(s.selector)})?.focus()`); await pressKey(page, String(s.key ?? 'Enter')); await page.waitQuiet(300, 3000); }
      else if (s.action === 'waitFor') { const t0 = Date.now(); let ok = false; while (Date.now() - t0 < 5000 && Date.now() < page.deadline) { ok = await page.eval(`(() => { const e = document.querySelector(${q(s.selector)}); return !!e && (${s.text === undefined ? 'true' : `(e.textContent||'').includes(${q(s.text)})`}); })()`); if (ok) break; await sleep(100); } if (!ok) throw new Error('waitFor timed out'); }
      else if (s.action === 'expect') { const ok = await page.eval(`(() => { const e = document.querySelector(${q(s.selector)}); if (!e) return false; const r = e.getBoundingClientRect(); const v = r.width>0 && r.height>0 && getComputedStyle(e).visibility !== 'hidden'; return v && ${s.text === undefined ? 'true' : `(e.textContent||'').includes(${q(s.text)})`}; })()`); if (!ok) throw new Error(`expectation failed${s.text ? ` (text "${s.text}")` : ''}`); }
      else if (s.action === 'screenshot') { const name = `${safe(label)}-${safe(s.label ?? `step${i}`)}-${vpName}.png`; const buf = await page.screenshot(path.join(dir, name), false); shots.push({ file: name, buf }); }
      else throw new Error(`unknown action "${s.action}" (click|type|press|waitFor|expect|screenshot)`);
    } catch (e) { rec.ok = false; rec.error = String(e.message).slice(0, 200); findings.push({ rule: 'step-failed', severity: 'error', selector: s.selector ?? null, detail: `step ${i} ${s.action}: ${rec.error}` }); }
    rec.active = await page.eval('(document.activeElement && document.activeElement !== document.body) ? (document.activeElement.id ? "#" + document.activeElement.id : document.activeElement.tagName.toLowerCase()) : null').catch(() => null);
    out.push(rec);
  }
  return { out, findings, shots };
}

async function keyboardPass(page, n) {
  await page.eval(`(() => { window.__ukitBase = new WeakMap(); const sig = (e) => { const c = getComputedStyle(e); return [c.outlineStyle, c.outlineWidth, c.boxShadow, c.borderColor].join('|'); }; document.querySelectorAll('a[href],button,input,select,textarea,[tabindex],summary').forEach((e) => window.__ukitBase.set(e, sig(e))); window.__ukitSig = sig; document.activeElement && document.activeElement.blur(); })()`);
  const stops = []; const findings = []; const seen = new Set();
  for (let i = 0; i < Math.min(n, LIMITS.maxTabs); i++) {
    await pressKey(page, 'Tab');
    const info = await page.eval(`(() => { const e = document.activeElement; if (!e || e === document.body) return {body: true}; const r = e.getBoundingClientRect(); const c = getComputedStyle(e); const vis = r.width > 0 && r.height > 0 && c.visibility === 'visible' && c.display !== 'none';
      const base = window.__ukitBase.get(e); const ind = base === undefined ? (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) : base !== window.__ukitSig(e);
      const name = (e.getAttribute('aria-label') || e.labels?.[0]?.textContent || e.textContent || e.getAttribute('title') || e.value || e.getAttribute('placeholder') || '').replace(/\\s+/g,' ').trim().slice(0, 60);
      return {tag: e.tagName.toLowerCase(), id: e.id || null, name, visible: vis, focusIndicator: ind, rect: {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)}}; })()`);
    if (info.body) { stops.push({ index: i, element: 'document' }); break; }
    const key = `${info.tag}#${info.id}|${info.name}|${info.rect.x},${info.rect.y}`;
    if (seen.has(key)) break; seen.add(key); stops.push({ index: i, ...info });
    const selector = info.id ? `${info.tag}#${info.id}` : info.tag;
    if (!info.visible) findings.push({ rule: 'focus-hidden', severity: 'error', selector, detail: `keyboard focus landed on a hidden element ("${info.name}")` });
    else if (!info.focusIndicator) findings.push({ rule: 'focus-indicator', severity: 'warn', selector, detail: `no outline/box-shadow change on focus for "${info.name}" (heuristic)` });
  }
  return { steps: stops, findings };
}

export function validateSteps(steps) {
  if (!Array.isArray(steps)) return 'steps file must contain a JSON array';
  if (steps.length > LIMITS.maxSteps) return `at most ${LIMITS.maxSteps} steps`;
  return null;
}

/**
 * @param opts {url, viewports, theme, reducedMotion, keyboard, steps, baseline, allowHosts, label, full}
 * @returns {Promise<{code:number, runId:string|null, evidence:object|null, error?:string}>} code 0 ok | 2 limited | 4 refused
 */
export async function runVerify(root, opts = {}, env = process.env) {
  const authz = (u) => authorizeTarget(u, { root, allowHosts: opts.allowHosts ?? [] });
  const a = authz(opts.url);
  if (!a.ok) return { code: 4, runId: null, evidence: null, error: `refused target: ${a.reason}` };
  const vps = Array.isArray(opts.viewports) ? opts.viewports : parseViewports(opts.viewports);
  if (vps.error) return { code: 4, runId: null, evidence: null, error: vps.error };
  const stepsErr = opts.steps ? validateSteps(opts.steps) : null; if (stepsErr) return { code: 4, runId: null, evidence: null, error: stepsErr };

  const runId = `${new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)}-${crypto.randomBytes(2).toString('hex')}`;
  const label = safe(opts.label ?? 'page'); const dir = evidenceDir(root, runId);
  const ev = { runId, url: opts.url, viewports: vps, theme: opts.theme ?? null, reducedMotion: Boolean(opts.reducedMotion), screenshots: [], findings: [], console: [], keyboard: null, steps: [], perViewport: [], limitations: [], visualInspection: { status: 'pending-model', reviewedBy: null, reviewed: [] }, startedAt: new Date().toISOString() };
  const caps = discoverBrowserCapabilities(root, env);
  ev.limitations.push(...caps.limitations);
  const finish = (code) => { ev.finishedAt = new Date().toISOString(); if (opts.baseline) ev.baseline = compareRuns(root, opts.baseline, ev); writeEvidence(root, runId, ev); return { code, runId, evidence: ev }; };
  if (!caps.canRender) return finish(2);

  fs.mkdirSync(dir, { recursive: true });
  const deadline = Date.now() + LIMITS.totalDeadlineMs;
  let chrome = null; const onSig = () => { chrome?.kill().finally(() => process.exit(130)); };
  process.once('SIGINT', onSig); process.once('SIGTERM', onSig);
  let code = 0; const seenIds = {}; const nextId = (rule) => `${rule}-${(seenIds[rule] = (seenIds[rule] ?? 0) + 1)}`;
  try {
    try { chrome = await launchChrome(caps.chromium.path); } catch (e) { ev.limitations.push(`found executable but launch failed: ${caps.chromium.path} — ${e.message}`); return finish(2); }
    ev.browser = { path: caps.chromium.path, source: caps.chromium.source, pid: chrome.pid, profile: chrome.profile };
    const page = await setup(chrome.cdp, deadline, authz);
    for (const [vi, vp] of vps.entries()) {
      if (Date.now() >= deadline) { ev.limitations.push(`total deadline ${LIMITS.totalDeadlineMs}ms reached before viewport ${vp.name}`); code = 2; break; }
      const mobile = vp.name === 'mobile' || vp.width <= 600;
      await page.send('Emulation.setDeviceMetricsOverride', { width: vp.width, height: vp.height, deviceScaleFactor: 1, mobile });
      const feats = [{ name: 'prefers-color-scheme', value: opts.theme === 'dark' || opts.theme === 'light' ? opts.theme : '' }, { name: 'prefers-reduced-motion', value: opts.reducedMotion ? 'reduce' : '' }];
      await page.send('Emulation.setEmulatedMedia', { features: feats });
      page.console.length = 0; page.resetNet();
      try { await navigate(page, opts.url); } catch (e) { ev.limitations.push(`${vp.name}: ${e.message}`); code = 2; if (page.violation) break; continue; }
      if (page.violation) break;
      const audit = await page.eval(`(${auditInPage.toString()})(${JSON.stringify({ mobile, reducedMotion: Boolean(opts.reducedMotion) })})`);
      for (const f of audit.findings) ev.findings.push({ id: nextId(f.rule), kind: 'objective', severity: f.severity, rule: f.rule, selector: f.selector, rect: f.rect, viewport: vp.name, detail: f.detail });
      if (audit.unknownContrast) ev.limitations.push(`${vp.name}: contrast unknown for ${audit.unknownContrast} text element(s) (image/gradient background or unsupported colour format)`);
      for (const [r, n] of Object.entries(audit.suppressed ?? {})) ev.limitations.push(`${vp.name}: ${n} more "${r}" finding(s) not listed (cap per rule)`);
      const pf = await collectPerf(page);
      const lowContrast = audit.findings.filter((f) => f.rule === 'low-contrast').length + (audit.suppressed?.['low-contrast'] ?? 0);
      const addPalette = async () => { const palette = await page.eval(`(${paletteInPage.toString()})(${JSON.stringify({})})`).then((x) => ({ ...x, lowContrastPairs: lowContrast })).catch((e) => ({ error: String(e.message).slice(0, 160) })); ev.perViewport.push({ viewport: vp.name, perf: pf.perf, perfUnmeasured: pf.unmeasured, palette }); };
      const file = `${label}-${vp.name}.png`; const buf = await page.screenshot(path.join(dir, file), opts.full);
      ev.screenshots.push({ path: path.relative(root, path.join(dir, file)).split(path.sep).join('/'), viewport: vp.name, sha256: crypto.createHash('sha256').update(buf).digest('hex'), bytes: buf.length });
      if (vi === 0) {
        if (opts.keyboard) { const k = await keyboardPass(page, Number.isInteger(opts.keyboard) ? opts.keyboard : 25); ev.keyboard = { viewport: vp.name, steps: k.steps }; for (const f of k.findings) ev.findings.push({ id: nextId(f.rule), kind: 'objective', severity: f.severity, rule: f.rule, selector: f.selector, viewport: vp.name, detail: f.detail }); }
        await addPalette();
        if (opts.steps?.length) {
          const r = await runSteps(page, opts.steps, dir, label, vp.name); ev.steps = r.out;
          for (const f of r.findings) ev.findings.push({ id: nextId(f.rule), kind: 'objective', viewport: vp.name, ...f });
          for (const s of r.shots) ev.screenshots.push({ path: path.relative(root, path.join(dir, s.file)).split(path.sep).join('/'), viewport: vp.name, sha256: crypto.createHash('sha256').update(s.buf).digest('hex'), bytes: s.buf.length });
        }
        if (opts.keyboard || opts.steps?.length) await refreshInp(page, pf.perf); // perf object is shared with perViewport
      }
      if (vi !== 0) await addPalette();
      ev.console.push(...page.console.map((c) => ({ viewport: vp.name, ...c })));
    }
    if (page.violation) { ev.limitations.push(`aborted: navigation reached non-allowed origin ${page.violation}`); ev.aborted = 'redirect-to-disallowed-origin'; code = 4; }
  } catch (e) { ev.limitations.push(`verification interrupted: ${String(e.message).slice(0, 200)}`); code = 2; }
  finally { process.removeListener('SIGINT', onSig); process.removeListener('SIGTERM', onSig); await chrome?.kill(); }
  // informational notes (unknown contrast, capped findings) never downgrade; any other limitation does
  if (code === 0 && ev.limitations.some((l) => !/contrast unknown|more ".*" finding/.test(l))) code = 2;
  return finish(code);
}
