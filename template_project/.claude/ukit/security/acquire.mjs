// acquire.mjs — pinned, checksum-verified on-demand tool acquisition. Never runs downloaded code except
// a `--version` probe of an installed binary; never touches PATH/rc files/system dirs; failure leaves no executable.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const GL = `https://github.com/gitleaks/gitleaks/releases/download/v${'8.30.1'}`;
const OSV = `https://github.com/google/osv-scanner/releases/download/v${'2.7.1'}`;
const TV = `https://github.com/aquasecurity/trivy/releases/download/v${'0.77.0'}`;
export const PINS = Object.freeze({
  gitleaks: { version: '8.30.1', binary: 'gitleaks', assets: {
    'darwin-arm64': ['gitleaks_8.30.1_darwin_arm64.tar.gz', 'b40ab0ae55c505963e365f271a8d3846efbc170aa17f2607f13df610a9aeb6a5'],
    'darwin-x64': ['gitleaks_8.30.1_darwin_x64.tar.gz', 'dfe101a4db2255fc85120ac7f3d25e4342c3c20cf749f2c20a18081af1952709'],
    'linux-arm64': ['gitleaks_8.30.1_linux_arm64.tar.gz', 'e4a487ee7ccd7d3a7f7ec08657610aa3606637dab924210b3aee62570fb4b080'],
    'linux-x64': ['gitleaks_8.30.1_linux_x64.tar.gz', '551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb'],
    'win32-arm64': ['gitleaks_8.30.1_windows_arm64.zip', 'b95f5e4f5c425cedca7ee203d9afd29597e692c4924a12ed42f970537c72cc0f'],
    'win32-x64': ['gitleaks_8.30.1_windows_x64.zip', 'd29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e'] }, base: GL },
  'osv-scanner': { version: '2.7.1', binary: 'osv-scanner', raw: true, assets: {
    'darwin-x64': ['osv-scanner_darwin_amd64', 'b8420d5485ba792626315f1bf9a5a2046e971d38eea75bf9090c38852dbc3b1b'],
    'darwin-arm64': ['osv-scanner_darwin_arm64', 'b22c02877a811c8f78956e8643efa554932b7378f590d13f8e97d4e9448a29f3'],
    'linux-x64': ['osv-scanner_linux_amd64', 'fb7dab19a8bd9bbe5c3189f09d4b7ee1820c9553a23bac202648a56efd2f6ee8'],
    'linux-arm64': ['osv-scanner_linux_arm64', '983d22fbad9724514e3fcc6acc83b5fa64c5ffa6b0d9f510028f22c1b223ff81'],
    'win32-x64': ['osv-scanner_windows_amd64.exe', '7121dcf420aefbbf89a7f0050c4d3094e079ff93afd334dfc96f16b02ec85800'],
    'win32-arm64': ['osv-scanner_windows_arm64.exe', '5f3998b55c9268f8468502bbcb60645038fd5b145ee5e685e6ae2a32e923afc7'] }, base: OSV },
  trivy: { version: '0.77.0', binary: 'trivy', assets: {
    'darwin-arm64': ['trivy_0.77.0_macOS-ARM64.tar.gz', '83a0ed9b360e31c07b9bdfed3dadea01136f83fbe3b7f6f57112b2aa033783c5'],
    'darwin-x64': ['trivy_0.77.0_macOS-64bit.tar.gz', '80418b41b3371b2013a28d438f6051e0d430ba6619a71efb4bcb423b367fdfd7'],
    'linux-x64': ['trivy_0.77.0_Linux-64bit.tar.gz', 'c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6'],
    'linux-arm64': ['trivy_0.77.0_Linux-ARM64.tar.gz', 'fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595'],
    'win32-x64': ['trivy_0.77.0_windows-64bit.zip', 'a9edb7f1fa8cc1617368dc9012a949448f37e0649f3995028bf15d0915115ceb'] }, base: TV },
});
export const NOT_ACQUIRABLE = Object.freeze({ semgrep: 'pip install semgrep (or brew install semgrep)', 'zap-baseline': 'install OWASP ZAP or the zaproxy docker image', codeql: 'install the CodeQL CLI bundle from GitHub' });
const MIB = 1024 * 1024;
const fail = (code, message) => ({ ok: false, code, message });
const sha256File = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
export const defaultToolsDir = (home = os.homedir()) => {
  try { const c = JSON.parse(fs.readFileSync(path.join(home, '.ukit', 'config.json'), 'utf8').replace(/^\uFEFF/, '')); if (typeof c?.security?.toolsDir === 'string' && path.isAbsolute(c.security.toolsDir)) return c.security.toolsDir; } catch { /* default */ }
  return path.join(home, '.ukit', 'tools');
};
const isLoopbackUrl = (u) => { try { const x = new URL(u); return x.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(x.hostname); } catch { return false; } };
const allowedHost = (u) => { try { const x = new URL(u); return x.protocol === 'https:' && (x.hostname === 'github.com' || x.hostname.endsWith('.githubusercontent.com')); } catch { return false; } };

async function download(url, dest, { fetchImpl, signal, maxBytes, timeoutMs, loopback }) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  const onAbort = () => ctl.abort(); signal?.addEventListener?.('abort', onAbort);
  try {
    let cur = url;
    for (let hop = 0; hop < 5; hop++) {
      if (!(allowedHost(cur) || (loopback && isLoopbackUrl(cur)))) return fail('download-failed', 'url not allowed');
      const res = await fetchImpl(cur, { redirect: 'manual', signal: ctl.signal });
      if (res.status >= 300 && res.status < 400) { const loc = res.headers.get('location'); if (!loc) return fail('download-failed', 'redirect without location'); cur = new URL(loc, cur).toString(); continue; }
      if (res.status === 404) return fail('asset-missing', 'release asset not found');
      if (!res.ok || !res.body) return fail('download-failed', `http ${res.status}`);
      const len = Number(res.headers.get('content-length') || 0);
      if (len > maxBytes) return fail('too-large', 'asset exceeds size cap');
      let n = 0;
      const cap = new (await import('node:stream')).Transform({ transform(chunk, _e, cb) { n += chunk.length; cb(n > maxBytes ? new Error('too-large') : null, chunk); } });
      await pipeline(Readable.fromWeb(res.body), cap, fs.createWriteStream(dest, { mode: 0o600 }));
      return { ok: true };
    }
    return fail('download-failed', 'too many redirects');
  } catch (e) {
    return e?.message === 'too-large' ? fail('too-large', 'asset exceeds size cap') : fail(signal?.aborted ? 'cancelled' : 'download-failed', String(e?.name === 'AbortError' ? 'timeout/aborted' : e?.message || e).slice(0, 200));
  } finally { clearTimeout(timer); signal?.removeEventListener?.('abort', onAbort); }
}

const memberOk = (m) => m && !path.isAbsolute(m) && !/^[A-Za-z]:/.test(m) && !m.split(/[\\/]/).includes('..');

/** acquireTool(id, {toolsDir, platform, arch, fetchImpl, allowNetwork, signal, maxBytes, timeoutMs}) -> {ok, path?, version?, code?, message?} */
export async function acquireTool(id, { toolsDir = defaultToolsDir(), platform = process.platform, arch = process.arch, fetchImpl = globalThis.fetch, allowNetwork = true, signal, maxBytes = 200 * MIB, timeoutMs = 120000, pins = PINS } = {}) {
  if (Object.hasOwn(NOT_ACQUIRABLE, id)) return fail('not-acquirable', `install manually: ${NOT_ACQUIRABLE[id]}`);
  const testBase = process.env.UKIT_SECURITY_TEST_BASEURL;
  const loopback = Boolean(testBase) && isLoopbackUrl(testBase);
  const pinTable = loopback ? pins : PINS; // pin override exists for loopback tests only
  const pin = Object.hasOwn(pinTable, id) ? pinTable[id] : undefined;
  if (!pin) return fail('unknown-tool', `no pinned release for ${id}`);
  if (!allowNetwork) return fail('network-disabled', 'acquisition needs network (--allow-network / not --no-acquire)');
  if (typeof fetchImpl !== 'function') return fail('download-failed', 'fetch unavailable');
  if (signal?.aborted) return fail('cancelled', 'aborted before download');
  const asset = pin.assets[`${platform}-${arch}`];
  if (!asset) return fail('unsupported-platform', `${id} has no pinned build for ${platform}-${arch}`);
  const [name, sha] = asset;
  const url = loopback ? `${testBase.replace(/\/$/, '')}/${name}` : `${pin.base}/${name}`;
  const finalDir = path.join(toolsDir, id, pin.version);
  const binName = pin.binary + (platform === 'win32' ? '.exe' : '');
  fs.mkdirSync(toolsDir, { recursive: true, mode: 0o700 });
  const work = fs.mkdtempSync(path.join(toolsDir, '.acq-'));
  const cleanup = () => { try { fs.rmSync(work, { recursive: true, force: true }); } catch { /* ignore */ } };
  try {
    const archive = path.join(work, 'dl.bin');
    const d = await download(url, archive, { fetchImpl, signal, maxBytes, timeoutMs, loopback });
    if (!d.ok) return d;
    if (sha256File(archive) !== sha) { fs.rmSync(archive, { force: true }); return fail('integrity-mismatch', 'sha256 does not match the pinned value'); }
    const stage = path.join(work, 'stage'); fs.mkdirSync(stage, { mode: 0o700 });
    if (pin.raw) fs.copyFileSync(archive, path.join(stage, binName));
    else {
      const isZip = name.endsWith('.zip');
      const tarList = isZip && platform !== 'win32' ? null : spawnSync('tar', [isZip ? '-tf' : '-tzf', archive], { encoding: 'utf8', timeout: 30000, shell: false });
      let members;
      if (isZip && platform !== 'win32') { const l = spawnSync('unzip', ['-Z1', archive], { encoding: 'utf8', timeout: 30000, shell: false }); if (l.error || l.status !== 0) return fail('extract-unavailable', 'unzip not available'); members = l.stdout.split('\n').filter(Boolean); }
      else { if (tarList.error || tarList.status !== 0) return fail('extract-failed', 'cannot list archive'); members = tarList.stdout.split('\n').filter(Boolean); }
      if (!members.every(memberOk)) return fail('unsafe-archive', 'archive contains absolute or parent-relative members');
      if (!members.includes(binName)) return fail('extract-failed', `archive lacks ${binName}`);
      const x = isZip && platform !== 'win32' ? spawnSync('unzip', ['-o', '-q', archive, binName, '-d', stage], { timeout: 60000, shell: false }) : spawnSync('tar', [isZip ? '-xf' : '-xzf', archive, '-C', stage, binName], { timeout: 60000, shell: false });
      if (x.error || x.status !== 0) return fail('extract-failed', 'extraction failed');
    }
    const exe = path.join(stage, binName);
    if (!fs.existsSync(exe) || !fs.lstatSync(exe).isFile()) return fail('extract-failed', 'binary missing after extract');
    fs.chmodSync(exe, 0o755);
    fs.writeFileSync(path.join(stage, '.ukit-tool.json'), JSON.stringify({ id, version: pin.version, sha256: sha, exeSha256: sha256File(exe), source: url, platform: `${platform}-${arch}`, installedAt: new Date().toISOString() }), { mode: 0o600 });
    fs.mkdirSync(path.dirname(finalDir), { recursive: true });
    // another run may install the same version at the same time: a verified install already in place is as good as ours
    const place = () => { try { fs.renameSync(stage, finalDir); return true; } catch (e) { if (installed(finalDir, binName, pin.version, sha)) return true; if (e.code === 'ENOENT') throw e; return false; } };
    // a damaged install is renamed into our work folder: removing it in place fails while another run is replacing it too
    let placed = place();
    for (let n = 0; !placed && n < 5; n++) { try { fs.renameSync(finalDir, path.join(work, `old-${n}`)); } catch { /* another run moved it first */ } placed = place(); }
    if (!placed) return fail('acquire-failed', `cannot replace ${finalDir}`);
    return { ok: true, path: path.join(finalDir, binName), version: pin.version };
  } catch (e) { return fail('acquire-failed', String(e?.message || e).slice(0, 200)); }
  finally { cleanup(); }
}

function probeVersion(file, args = ['--version']) {
  const r = spawnSync(file, args, { encoding: 'utf8', timeout: 5000, shell: false });
  if (r.error || r.status !== 0) return null;
  return /\d+\.\d+(?:\.\d+)?/.exec(`${r.stdout}\n${r.stderr}`)?.[0] ?? null;
}

// the executable itself is re-hashed before every use: a swapped binary is never run
function installed(dir, binName, version, want) {
  try {
    const rec = JSON.parse(fs.readFileSync(path.join(dir, '.ukit-tool.json'), 'utf8')); const exe = path.join(dir, binName);
    return Boolean(rec.version === version && want && rec.sha256 === want && fs.lstatSync(exe).isFile() && rec.exeSha256 && sha256File(exe) === rec.exeSha256);
  } catch { return false; }
}

/** findTool(id, {toolsDir, env, platform, arch}) -> {path, version, source:'managed'|'path'} | null */
export function findTool(id, { toolsDir = defaultToolsDir(), env = process.env, platform = process.platform, arch = process.arch, pins = PINS } = {}) {
  const pin = pins[id]; const binBase = pin?.binary ?? id;
  const binName = binBase + (platform === 'win32' ? '.exe' : '');
  if (pin) {
    const dir = path.join(toolsDir, id, pin.version);
    if (installed(dir, binName, pin.version, pin.assets[`${platform}-${arch}`]?.[1])) return { path: path.join(dir, binName), version: pin.version, source: 'managed' };
  }
  for (const d of String(env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!d || !path.isAbsolute(d)) continue;
    const exe = path.join(d, binName);
    try { fs.accessSync(exe, fs.constants.X_OK); if (!fs.statSync(exe).isFile()) continue; } catch { continue; }
    const v = probeVersion(exe, id === 'gitleaks' || id === 'betterleaks' ? ['version'] : ['--version']);
    if (v) return { path: exe, version: v, source: 'path' };
  }
  return null;
}
