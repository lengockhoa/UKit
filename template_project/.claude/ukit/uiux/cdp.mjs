// cdp.mjs — minimal zero-dependency Chrome DevTools Protocol client over the global WebSocket.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); this.handlers = []; this.closed = false;
    ws.addEventListener('message', (ev) => this.#onMessage(ev.data));
    ws.addEventListener('close', () => this.#fail(new Error('CDP connection closed')));
    ws.addEventListener('error', () => this.#fail(new Error('CDP connection error')));
  }
  static connect(url, timeoutMs = 10000) {
    if (typeof globalThis.WebSocket !== 'function') return Promise.reject(new Error('global WebSocket unavailable'));
    return new Promise((resolve, reject) => {
      const ws = new globalThis.WebSocket(url); const t = setTimeout(() => { try { ws.close(); } catch { /* ignore */ } reject(new Error('CDP connect timeout')); }, timeoutMs);
      ws.addEventListener('open', () => { clearTimeout(t); resolve(new Cdp(ws)); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(t); reject(new Error('CDP connect failed')); }, { once: true });
    });
  }
  #fail(err) { this.closed = true; for (const p of this.pending.values()) p.reject(err); this.pending.clear(); }
  #onMessage(data) {
    let m; try { m = JSON.parse(String(data)); } catch { return; }
    if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(`${p.method}: ${m.error.message}`)) : p.resolve(m.result ?? {}); return; }
    if (m.method) for (const h of [...this.handlers]) if (!h.session || h.session === m.sessionId) h.fn(m.method, m.params ?? {}, m.sessionId);
  }
  send(method, params = {}, sessionId, timeoutMs = 30000) {
    if (this.closed) return Promise.reject(new Error('CDP connection closed'));
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error(`${method}: timeout`)); }, timeoutMs);
      this.pending.set(id, { method, resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  on(fn, session) { const h = { fn, session }; this.handlers.push(h); return () => { this.handlers = this.handlers.filter((x) => x !== h); }; }
  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

/** Launch Chromium with a fresh profile; resolves { cdp, proc, profile, kill }. Caller must `await kill()`. */
export async function launchChrome(exe, { timeoutMs = 20000, extraArgs = [] } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uiux-'));
  const args = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--hide-scrollbars', '--mute-audio', '--use-mock-keychain', '--password-store=basic', '--disable-background-networking', '--disable-component-update', '--disable-sync', '--disable-extensions', ...extraArgs, 'about:blank'];
  const proc = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = ''; proc.stderr.on('data', (d) => { if (stderr.length < 4000) stderr += d; });
  let exited = null; proc.once('exit', (code, sig) => { exited = { code, sig }; }); proc.once('error', (e) => { exited = { error: e.message }; });
  let cdp = null;
  const kill = async () => {
    try { cdp?.close(); } catch { /* ignore */ }
    if (exited === null) { try { proc.kill('SIGTERM'); } catch { /* ignore */ } for (let i = 0; i < 30 && exited === null; i++) await sleep(100); if (exited === null) { try { proc.kill('SIGKILL'); } catch { /* ignore */ } for (let i = 0; i < 20 && exited === null; i++) await sleep(100); } }
    // The browser's helper processes outlive it for a moment and still write into the profile, which makes the removal fail or
    // brings the directory back. Done only when it is still gone one step later.
    for (const until = Date.now() + 10000; Date.now() < until;) {
      try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* still in use */ }
      await sleep(100); if (!fs.existsSync(profile)) break;
    }
  };
  const fail = async (why) => { await kill(); throw Object.assign(new Error(`${why}${stderr ? `: ${stderr.trim().split('\n').slice(-2).join(' | ').slice(0, 300)}` : ''}`), { launchFailed: true }); };
  const portFile = path.join(profile, 'DevToolsActivePort'); const t0 = Date.now(); let lines = null;
  while (Date.now() - t0 < timeoutMs) {
    if (exited) return fail(`browser exited early (${exited.error ?? `code ${exited.code}`})`);
    try { const l = fs.readFileSync(portFile, 'utf8').split('\n'); if (l[0] && l[1]) { lines = l; break; } } catch { /* not yet */ }
    await sleep(100);
  }
  if (!lines) return fail('DevToolsActivePort not written in time');
  try { cdp = await Cdp.connect(`ws://127.0.0.1:${lines[0].trim()}${lines[1].trim()}`); } catch (e) { return fail(e.message); }
  return { cdp, proc, profile, kill, pid: proc.pid };
}
