// browser.mjs — finds a usable Chromium and reports capabilities honestly (never raises the engine floor).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };

function cacheRoots(env, platform, home) {
  const r = [];
  if (env.PLAYWRIGHT_BROWSERS_PATH && env.PLAYWRIGHT_BROWSERS_PATH !== '0') r.push(env.PLAYWRIGHT_BROWSERS_PATH);
  if (platform === 'darwin') r.push(path.join(home, 'Library', 'Caches', 'ms-playwright'));
  else if (platform === 'win32') r.push(path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'ms-playwright'));
  else r.push(path.join(home, '.cache', 'ms-playwright'));
  return r;
}

const EXE = {
  darwin: { shell: ['chrome-headless-shell-mac-arm64/chrome-headless-shell', 'chrome-headless-shell-mac-x64/chrome-headless-shell', 'chrome-mac/headless_shell'], full: ['chrome-mac/Chromium.app/Contents/MacOS/Chromium', 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing', 'chrome-mac-arm64/Chromium.app/Contents/MacOS/Chromium'] },
  linux: { shell: ['chrome-headless-shell-linux64/chrome-headless-shell', 'chrome-linux/headless_shell'], full: ['chrome-linux64/chrome', 'chrome-linux/chrome'] },
  win32: { shell: ['chrome-headless-shell-win64/chrome-headless-shell.exe', 'chrome-win/headless_shell.exe'], full: ['chrome-win64/chrome.exe', 'chrome-win/chrome.exe'] },
};

/** Executable inside Playwright browser caches; headless shell first, then full chromium; newest revision first. */
export function findPlaywrightChromium(roots, platform = process.platform) {
  const spec = EXE[platform] ?? EXE.linux;
  for (const kind of ['chromium_headless_shell', 'chromium']) {
    for (const root of roots) {
      let dirs = []; try { dirs = fs.readdirSync(root).filter((d) => d.startsWith(`${kind}-`)); } catch { continue; }
      dirs.sort((a, b) => (parseInt(b.split('-').pop(), 10) || 0) - (parseInt(a.split('-').pop(), 10) || 0));
      for (const d of dirs) for (const rel of (kind === 'chromium' ? spec.full : spec.shell)) { const p = path.join(root, d, ...rel.split('/')); if (isFile(p)) return p; }
    }
  }
  return null;
}

function systemCandidates(platform, env) {
  if (platform === 'darwin') return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'];
  if (platform === 'win32') {
    const bases = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return bases.flatMap((b) => [path.join(b, 'Google', 'Chrome', 'Application', 'chrome.exe'), path.join(b, 'Microsoft', 'Edge', 'Application', 'msedge.exe'), path.join(b, 'Chromium', 'Application', 'chrome.exe')]);
  }
  return ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/usr/bin/microsoft-edge'];
}

function onPath(env, platform) {
  const names = platform === 'win32' ? ['chrome.exe', 'msedge.exe', 'chromium.exe'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome', 'microsoft-edge'];
  for (const dir of String(env.PATH ?? '').split(path.delimiter).filter(Boolean)) for (const n of names) { const p = path.join(dir, n); if (isFile(p)) return p; }
  return null;
}

export function discoverBrowserCapabilities(root, env = process.env, { platform = process.platform, home = os.homedir() } = {}) {
  const limitations = [];
  const nm = path.join(root, 'node_modules');
  const pwPkgs = ['playwright', 'playwright-core', '@playwright/test'].filter((p) => isDir(path.join(nm, p)));
  const cfg = ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs'].find((f) => isFile(path.join(root, f))) ?? null;
  const playwright = { project: pwPkgs.length > 0, configPath: cfg, packages: pwPkgs };

  let chromium = { path: null, source: null };
  if (env.UKIT_UIUX_CHROME) {
    if (isFile(env.UKIT_UIUX_CHROME)) chromium = { path: env.UKIT_UIUX_CHROME, source: 'env' };
    else limitations.push(`UKIT_UIUX_CHROME points to a missing file: ${env.UKIT_UIUX_CHROME}`);
  }
  const envBroken = Boolean(env.UKIT_UIUX_CHROME) && !chromium.path; // explicit override is never silently replaced
  if (!chromium.path && !envBroken) {
    const roots = [path.join(nm, 'playwright-core', '.local-browsers'), path.join(nm, 'playwright', '.local-browsers'), ...cacheRoots(env, platform, home)];
    const p = findPlaywrightChromium(roots, platform);
    if (p) chromium = { path: p, source: 'playwright-cache' };
  }
  if (!chromium.path && !envBroken) {
    const p = systemCandidates(platform, env).find(isFile) ?? onPath(env, platform);
    if (p) chromium = { path: p, source: 'system' };
  }
  if (!chromium.path && !envBroken) limitations.push('no Chromium/Chrome/Edge executable found (set UKIT_UIUX_CHROME or install a browser); code-level checks still apply');
  const websocket = typeof globalThis.WebSocket === 'function';
  if (!websocket) limitations.push(`global WebSocket unavailable on Node ${process.versions.node} (needs Node 22+ or --experimental-websocket); browser verification cannot run`);
  const canRender = Boolean(chromium.path) && websocket;
  return { playwright, chromium, websocket, canRender, visionReviewer: 'host-model', limitations };
}

/** Quick launch probe used at verify time to separate "found" from "actually launches". */
export function probeLaunch(exe, timeoutMs = 10000) {
  const r = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: timeoutMs });
  return r.error ? { ok: false, error: String(r.error.message ?? r.error) } : { ok: r.status === 0, version: String(r.stdout ?? '').trim() || null, error: r.status === 0 ? null : `exit ${r.status}` };
}
