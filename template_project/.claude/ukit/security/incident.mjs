// incident.mjs — read-only incident assessment. Never modifies/deletes inputs; the ONLY write is the evidence
// manifest (sha256 per referenced file, no content copy) under .ukit/storage/security/incidents/<id>.json.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { redactText } from '../runtime/mission/redact.mjs';
import { providerById } from './providers.mjs';

export const INCIDENT_STATEMENT = 'A clean scan does not prove the incident is resolved.';
const cl = (s, n = 200) => redactText(String(s ?? '')).text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, n);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const LOG_CAP = 8 * 1024 * 1024;
const SEVRANK = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

const WEBSHELL = /eval\s*\(\s*base64_decode|<\?php\s*@eval|\$_(?:GET|POST|REQUEST)\s*\[[^\]]+\]\s*\)\s*;?\s*(?:\/\/)?.*(?:system|passthru|shell_exec)|cmd\.exe\s*\/c|assert\s*\(\s*\$_(?:POST|GET|REQUEST)/i;
const OBFUSCATED = /(?:_0x[0-9a-f]{4,}\s*[=(,]){4,}|\\x[0-9a-f]{2}(?:\\x[0-9a-f]{2}){20,}/i;
const PROBE_PATH = /(?:\/wp-admin|\/wp-login\.php|\/\.env|\/\.git\/|\/phpmyadmin|\/xmlrpc\.php|\/admin\.php|\/cgi-bin\/)/i;
const SCANNER_UA = /sqlmap|nikto|masscan|nmap|acunetix|nessus|wpscan|dirbuster|gobuster/i;
const SUCCESS_PATH = /(?:\/\.env|\.git\/config|\/shell\.php|\/c99\.php|\/wso\.php|\/cmd\.php|\/(?:uploads?|images?)\/[^\s"]*\.php)\b/i;
const LOGIN_OK = /(?:admin|login)[^\n]*(?:success|logged in|authenticated)/i;
const LOGIN_NEG = /unsuccess|fail|denied|invalid|incorrect|not (?:logged|authenticated|success)|\bno success|error|reject/i;
const EXPLOIT = /\.\.\/\.\.\/|%2e%2e%2f|\$\{jndi:|<\?php|union(?:\s|\+|%20)+select|;\s*wget\b|;\s*curl\b|\/etc\/passwd/i;
const UID0 = /\buid=0\(root\)|\buid=0\b/;
const EXEC_EXT = /\.(?:sh|exe|bat|ps1|elf|so|dll|php|jsp|aspx?)$/i;
const SENSITIVE_HIST = /(?:package-lock\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|\.npmrc|\.github\/workflows\/|\.husky\/|\.git\/hooks\/|Dockerfile|\.gitlab-ci\.yml)/;

/** Newlines in the first `end` bytes of a file, counted in 1 MiB chunks (never holds the head in memory). */
function countNewlinesBefore(file, end) {
  const fd = fs.openSync(file, 'r'); const chunk = Buffer.alloc(1 << 20); let n = 0; let pos = 0;
  try { while (pos < end) { const got = fs.readSync(fd, chunk, 0, Math.min(chunk.length, end - pos), pos); if (got <= 0) break; for (let j = 0; j < got; j++) if (chunk[j] === 10) n++; pos += got; } } finally { fs.closeSync(fd); }
  return n;
}
const git = (root, args, maxBuffer = 8 * 1024 * 1024) => spawnSync('git', ['-c', 'core.quotepath=off', ...args], { cwd: root, encoding: 'utf8', timeout: 15000, maxBuffer, shell: false });
function inside(root, p) { const r = path.resolve(root, p); const rel = path.relative(root, r); if (/^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel)) return null; try { const rr = fs.realpathSync(root); const ra = fs.realpathSync(r); const rl = path.relative(rr, ra); return !/^\.\.(?=$|[\\/])/.test(rl) && !path.isAbsolute(rl) && fs.statSync(ra).isFile() ? r : null; } catch { return null; } }

/**
 * assessIncident(root, {logs:[], allowedLogRoots:[], since, discovery, id, write=true}) -> report {kind:'incident', ...}
 * logs must be inside the project or under allowedLogRoots (user-allowlisted). Read-only on inputs.
 */
export async function assessIncident(root, { findings = [], logs = [], allowedLogRoots = [], since = null, discovery = null, id = null, write = true, listingCap = 8 * 1024 * 1024 } = {}) {
  root = path.resolve(root);
  const evidence = []; const exposed = new Set(); const referenced = new Map(); const limitations = [];
  const ref = (rel, abs) => { if (!referenced.has(rel)) { try { const st = fs.statSync(abs); if (!st.isFile() || st.size > LOG_CAP) { referenced.set(rel, null); limitations.push(`not hashed (over cap or not a file): ${cl(rel)}`); } else referenced.set(rel, sha(fs.readFileSync(abs))); } catch { referenced.set(rel, null); } } };
  const ev = (kind, severity, file, line, text, abs) => { evidence.push({ kind, severity, file, line, detail: cl(text) }); if (file) ref(file, abs || path.join(root, file)); };
  const startedAt = new Date().toISOString();

  // git history anomalies
  const g = git(root, ['rev-parse', '--is-inside-work-tree', '--show-prefix']);
  if (g.status === 0) {
    // git names files from the repository root, which can be above the assessed folder
    const prefix = g.stdout.split(/\r?\n/)[1] || '';
    const fromRoot = (f) => (prefix ? path.posix.relative(prefix, f) : f);
    const args = ['log', '--name-only', '--pretty=format:%x01%h %an %ad', '--date=short', '-n', '200', ...(since && /^[\w:.+-]+$/.test(since) ? [`--since=${since}`] : [])];
    const lg = git(root, args);
    if (lg.status === 0) {
      let head = '';
      for (const l of lg.stdout.split('\n')) { if (l.startsWith('\u0001')) { head = l.slice(1); continue; } if (l && SENSITIVE_HIST.test(l)) { ev('history-sensitive-file', 'low', fromRoot(l), 1, `commit ${head} touched ${l}`); } }
    }
    // -uall: a new folder is otherwise one "?? dir/" entry that hides the workflow or script inside it
    let st = git(root, ['status', '--porcelain', '-z', '-uall'], listingCap);
    if (st.status !== 0 || st.error) {
      // too many new files for the full listing: the folder-level one still names tracked changes
      st = git(root, ['status', '--porcelain', '-z']);
      limitations.push(st.status !== 0 || st.error ? 'uncommitted changes could not be listed' : 'too many new files to list one by one: files inside new folders were not checked');
    }
    const ents = (st.stdout || '').split('\0'); // rename/copy entries are followed by a second NUL-separated path (the origin)
    // installed packages are not project changes: an un-ignored venv would read as thousands of new executables
    const installed = new Set(); let skipped = 0;
    for (let k = 0; k < ents.length; k++) {
      const l = ents[k]; if (!l) continue;
      const xy = l.slice(0, 2); const f = l.slice(3);
      if (/[RC]/.test(xy)) k++; // skip the origin path; f is the new path
      const dep = xy === '??' && /^(?:.*?\/)?(?:node_modules|site-packages|\.?venv|__pycache__)\//.exec(f)?.[0];
      if (!(EXEC_EXT.test(f) || SENSITIVE_HIST.test(f) || /\.(?:service|timer)$|(?:^|\/)crontab$/.test(f))) continue;
      if (dep) { installed.add(dep); skipped++; continue; }
      ev('uncommitted-sensitive-change', xy === '??' ? 'medium' : 'low', fromRoot(f), 1, `${xy.trim()} ${f}`);
    }
    if (skipped) limitations.push(`${skipped} new executable or sensitive file(s) under installed-package folders were not listed as evidence: ${cl([...installed].slice(0, 5).join(' '))}`);
    limitations.push('force-push and remote history changes are not visible from a local clone');
  } else limitations.push('not a git work tree: history checks skipped');

  // working-tree artifacts
  const files = discovery?.files || walk(root);
  const secrets = providerById('builtin-secrets');
  for (const rel of files) {
    const abs = inside(root, rel); if (!abs) continue;
    let st; try { st = fs.lstatSync(abs); } catch { continue; }
    if (!st.isFile() || st.size > 1024 * 1024) continue;
    if (/(?:^|\/)(?:cron\.d|crontab)$|\.(?:service|timer)$/.test(rel)) ev('persistence-unit', 'medium', rel, 1, 'cron/systemd unit present in repository');
    if (/^src\//.test(rel) && (st.mode & 0o111) && EXEC_EXT.test(rel) === false && !/\.(?:js|mjs|ts|py|rb|sh)$/.test(rel) && /\.(?:elf|bin|out)$/.test(rel)) ev('unexpected-executable', 'medium', rel, 1, 'executable binary under src');
    if (!/\.(?:php|phtml|jsp|aspx?|js|mjs|cjs|py|sh|html?)$/i.test(rel)) continue;
    let text; try { text = fs.readFileSync(abs, 'utf8'); } catch { continue; }
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i]; if (l.length > 4000) { if (/\.(?:js|php)$/.test(rel) && OBFUSCATED.test(l.slice(0, 4000))) ev('obfuscated-code', 'medium', rel, i + 1, 'long obfuscated line'); continue; }
      if (WEBSHELL.test(l)) ev('webshell-marker', 'critical', rel, i + 1, l.trim());
      else if (OBFUSCATED.test(l)) ev('obfuscated-code', 'medium', rel, i + 1, 'obfuscated identifiers/escapes');
    }
  }
  for (const rel of files.filter((f) => /(?:^|\/)package\.json$/.test(f))) {
    try { const pj = inside(root, rel); if (!pj || fs.statSync(pj).size > 1024 * 1024) continue; const j = JSON.parse(fs.readFileSync(pj, 'utf8').replace(/^\uFEFF/, '')); for (const k of ['preinstall', 'install', 'postinstall']) { const s = j.scripts?.[k]; if (typeof s === 'string') ev('lifecycle-script', /curl|wget|http|node\s+-e|base64/i.test(s) ? 'high' : 'low', rel, 1, `${k}: ${s}`); } } catch { /* ignore */ }
  }
  // exposed credentials (labels only)
  try {
    const sf = await secrets.run({ root, files, discovery, warn: (w) => limitations.push(w) });
    for (const f of sf) { exposed.add(`${f.ruleId} @ ${f.file}`); ev('exposed-credential', f.severity === 'high' ? 'high' : 'medium', f.file, f.line, `${f.ruleId} (value redacted)`); }
  } catch { limitations.push('secrets scan failed'); }

  // logs
  const roots = [root, ...allowedLogRoots.map((r) => path.resolve(r))];
  let probing = 0; let success = 0; let strong = 0; let attempts = 0; let logsRead = 0;
  for (const lp of logs) {
    const abs = path.resolve(root, String(lp));
    let real; try { real = fs.realpathSync(abs); } catch { limitations.push(`log not readable: ${cl(lp, 80)}`); continue; }
    if (!roots.some((r) => { let rr = r; try { rr = fs.realpathSync(r); } catch { /* keep */ } const rel = path.relative(rr, real); return !/^\.\.(?=$|[\\/])/.test(rel) && !path.isAbsolute(rel); })) { limitations.push(`log outside allowed roots skipped: ${cl(lp, 80)}`); continue; }
    let buf; let lineBase = 0; try { if (!fs.statSync(real).isFile()) { limitations.push(`log not a regular file: ${cl(lp, 80)}`); continue; } const fd = fs.openSync(real, 'r'); const full = fs.fstatSync(fd).size; const sz = Math.min(full, LOG_CAP); buf = Buffer.alloc(sz); fs.readSync(fd, buf, 0, sz, full - sz); fs.closeSync(fd); if (full > sz) { limitations.push(`log over cap: only the last ${sz} bytes analysed: ${cl(lp, 80)}`); lineBase = countNewlinesBefore(real, full - sz); const nl = buf.indexOf(10); if (nl >= 0) { buf = buf.subarray(nl + 1); lineBase++; } } } catch { continue; }
    logsRead++;
    const relName = /^\.\.(?=$|[\\/])/.test(path.relative(root, real)) ? `external:${sha(real).slice(0, 12)}` : path.relative(root, real).split(path.sep).join('/');
    if (!relName.startsWith('external:')) ref(relName, real); else referenced.set(relName, sha(buf));
    buf.toString('utf8').split('\n').forEach((l, i0) => {
      const i = i0 + lineBase;
      if (l.length > 4000) return;
      const status = /"\s+(\d{3})(?:\s|$)/.exec(l)?.[1] ?? / (\d{3}) /.exec(l)?.[1];
      if (UID0.test(l)) { success++; strong++; ev('log-indicator', 'critical', relName, i + 1, `uid=0 in output: ${l.trim()}`, real); evidence[evidence.length - 1].strong = true; }
      else if (SUCCESS_PATH.test(l) && status === '200') { success++; strong++; ev('log-indicator', 'high', relName, i + 1, l.trim(), real); evidence[evidence.length - 1].strong = true; }
      else if (LOGIN_OK.test(l) && !LOGIN_NEG.test(l) && /admin/i.test(l)) { success++; ev('log-indicator', 'medium', relName, i + 1, `admin login success: ${l.trim()}`, real); }
      else if (EXPLOIT.test(l) && !/"\s+(?:2\d\d)\s/.test(l)) { attempts++; if (attempts <= 20) ev('log-exploit-attempt', 'low', relName, i + 1, l.trim(), real); }
      else if ((PROBE_PATH.test(l) && /^[^"]*"(?:GET|POST|HEAD)[^"]*"\s+(?:404|403|401|400)/.test(l)) || SCANNER_UA.test(l)) { probing++; if (probing <= 20) ev('log-probing', 'info', relName, i + 1, l.trim(), real); }
    });
  }
  if (!logs.length) limitations.push('no logs supplied: access/exploitation evidence from traffic is unknown');

  const crit = evidence.some((e) => e.severity === 'critical' || e.kind === 'log-indicator' && e.severity === 'high');
  const sus = evidence.some((e) => ['high', 'medium'].includes(e.severity) && !['log-probing'].includes(e.kind));
  // ladder: automated-probing < detected-vulnerability < attempted-exploitation < suspected-compromise < confirmed-compromise
  const webshell = evidence.some((e) => e.kind === 'webshell-marker');
  let classification; let confidence;
  const shells = evidence.filter((e) => e.kind === 'webshell-marker').map((e) => e.file);
  const reqPath = (d) => /"(?:GET|POST|PUT|HEAD|PATCH|DELETE|OPTIONS) (\/[^\s"?]*)/.exec(d)?.[1] ?? null;
  // linked = a successful request whose path is a suffix of the webshell's repo path (same file, not a same-named one)
  const linked = evidence.some((e) => e.kind === 'log-indicator' && e.strong && e.severity === 'high' && reqPath(e.detail) && shells.some((s) => `/${s}`.endsWith(reqPath(e.detail)) && reqPath(e.detail).split('/').length > 2));
  if (webshell && linked) { classification = 'confirmed-compromise'; confidence = 'high'; }
  else if (crit || success > 0) { classification = 'suspected-compromise'; confidence = crit && success ? 'high' : 'medium'; }
  else if (sus) { classification = 'suspected-compromise'; confidence = 'low'; }
  else if (attempts > 0) { classification = 'attempted-exploitation'; confidence = 'medium'; }
  else if (Array.isArray(findings) && findings.length) { classification = 'detected-vulnerability'; confidence = 'medium'; }
  else if (probing > 0) { classification = 'automated-probing'; confidence = logsRead ? 'medium' : 'low'; }
  else { classification = 'no-evidence'; confidence = logsRead ? 'medium' : 'low'; }
  const iocs = classification === 'confirmed-compromise' || classification === 'suspected-compromise' && confidence !== 'low';
  const recommendations = {
    containment: iocs || classification === 'suspected-compromise' ? ['isolate the affected host/service from the network', 'preserve disk and logs before any cleanup (snapshot)'] : ['keep monitoring; consider rate limiting / WAF for the probed paths'],
    rotation: exposed.size || iocs ? ['rotate every credential listed under exposedCredentials and any secret reachable from the host (rotation is not verifiable by UKit)'] : [],
    recovery: iocs ? ['rebuild from a known-good commit/image rather than cleaning in place', 'review commits, CI and deploy keys for unauthorized changes'] : [],
    verification: ['re-scan after remediation', 'compare against the evidence manifest hashes', INCIDENT_STATEMENT],
  };
  const incidentId = (typeof id === 'string' && /^[A-Za-z0-9][\w.-]{0,80}$/.test(id) && !id.includes('..') ? id : null) || `inc-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${crypto.randomBytes(3).toString('hex')}`;
  const report = {
    kind: 'incident', id: incidentId, startedAt, finishedAt: new Date().toISOString(), classification, confidence,
    evidence: [...evidence].sort((a, b) => (SEVRANK[a.severity] ?? 9) - (SEVRANK[b.severity] ?? 9)).slice(0, 300), exposedCredentials: [...exposed].slice(0, 100), counts: { probing, attempts, success, evidence: evidence.length },
    recommendations, statement: INCIDENT_STATEMENT, limitations, manifestPath: null,
  };
  if (write) {
    const dir = path.join(root, '.ukit', 'storage', 'security', 'incidents');
    try {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `${incidentId}.json`); const tmp = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ id: incidentId, createdAt: report.finishedAt, files: [...referenced].map(([p, h]) => ({ path: p, sha256: h })) }, null, 1), { mode: 0o600 });
      fs.renameSync(tmp, file); report.manifestPath = path.relative(root, file).split(path.sep).join('/');
    } catch { limitations.push('evidence manifest could not be written'); }
  }
  return report;
}

function walk(root) {
  const out = []; const skip = new Set(['node_modules', '.git', '.ukit', 'dist', 'build', 'vendor', '.cache', 'coverage']);
  const rec = (rel, d) => { if (out.length > 20000 || d > 12) return; let es; try { es = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return; } for (const e of es) { if (e.isSymbolicLink()) continue; const r = rel ? `${rel}/${e.name}` : e.name; if (e.isDirectory()) { if (!skip.has(e.name)) rec(r, d + 1); } else if (e.isFile()) out.push(r); } };
  rec('', 0); return out;
}
