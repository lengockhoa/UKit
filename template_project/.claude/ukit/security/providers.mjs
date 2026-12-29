// providers.mjs — scanner adapters (builtin in-process + external CLIs), parsers, selection and a bounded runner.
// Repo content/scanner output is untrusted DATA: never executed; argv only (no shell); all strings redacted + capped.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { runHookProcess, signalProcessTree, GROUP_KILL_SUPPORTED } from '../runtime/hook-process.mjs';
import { redactText } from '../runtime/mission/redact.mjs';
import { TOKEN_PATTERNS } from '../runtime/sensitive-value-scanner.mjs';

const SEVS = ['critical', 'high', 'medium', 'low', 'info'];
const MAX_TEXT = 1024 * 1024;
export const clean = (s, cap = 300) => redactText(String(s ?? '').replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]|\u001b\][^\u0007]*\u0007?/g, '')).text.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').slice(0, cap);
const sev = (s) => { const v = String(s ?? '').toLowerCase(); if (v === 'moderate') return 'medium'; if (v === 'error') return 'high'; if (v === 'warning') return 'medium'; if (v === 'note') return 'low'; return SEVS.includes(v) ? v : 'medium'; };
const arr = (x) => (Array.isArray(x) ? x : []);
const safeRel = (root, f) => { if (typeof f !== 'string' || !f) return undefined; let r = f.replace(/\\/g, '/').replace(/^file:\/\//, ''); if (path.isAbsolute(r)) { const rr = path.relative(root, r).replace(/\\/g, '/'); if (rr === '..' || rr.startsWith('../') || path.isAbsolute(rr)) return undefined; r = rr; } r = r.replace(/^\.\//, ''); return r.split('/').includes('..') ? undefined : clean(r, 300); };
// a folder scan reports `/web/app.tf`: the leading slash is the scanned folder, not the disk
const inScan = (root, f) => safeRel(root, f) ?? (typeof f === 'string' ? safeRel(root, f.replace(/^\/+/, '')) : undefined);
const raw = (id, o) => ({ providerId: id, ruleId: clean(o.ruleId || 'unknown', 120), category: o.category ?? null, title: clean(o.title || o.ruleId || 'finding', 200), severity: o.severity || 'medium', confidence: o.confidence || 'medium', file: o.file, line: o.line, endLine: o.endLine, snippet: o.snippet ? clean(o.snippet, 300) : undefined, snippetHash: o.snippetHash, cwe: o.cwe || [], cve: o.cve || [], ghsa: o.ghsa || [], package: o.package, kev: o.kev ?? null, message: clean(o.message || o.title || '', 400), ruleset: o.ruleset });
const json = (text, ctx) => { try { return JSON.parse(text); } catch { ctx?.warn?.('malformed-output'); return null; } };
const cweList = (x) => [...new Set(arr(x).map((c) => { const m = /CWE-(\d+)/i.exec(String(c)); return m ? `CWE-${Number(m[1])}` : null; }).filter(Boolean))];

// ---------- builtin text walking ----------
function textFiles(ctx) {
  const root = ctx.root; const out = []; const large = [];
  const list = ctx.files || ctx.discovery?.files || [];
  const only = ctx.changed ? new Set(ctx.changed) : null;
  for (const rel of list) {
    if (only && !only.has(rel)) continue;
    if (/\.(png|jpe?g|gif|ico|pdf|zip|gz|tgz|woff2?|ttf|mp[34]|lockb|min\.js|map|svg|wasm|exe|dll|so|dylib)$/i.test(rel)) continue;
    const abs = path.join(root, rel);
    let st; try { st = fs.lstatSync(abs); } catch { continue; }
    if (!st.isFile()) continue;
    if (st.size > MAX_TEXT) { large.push(rel); continue; }
    let t; try { const b = fs.readFileSync(abs); t = b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le', 2) : b.toString('utf8'); } catch { continue; }
    if (t.includes('\u0000')) continue;
    out.push([rel, t]);
  }
  gap(ctx, large, 'file(s) over 1 MiB were not read by the builtin checks');
  return out;
}
function gap(ctx, files, what) { if (files.length) ctx.warn?.(`${files.length} ${what}: ${clean(files.slice(0, 3).join(', '), 80)}${files.length > 3 ? ', ...' : ''}`); }
const entropy = (s) => { const m = {}; for (const c of s) m[c] = (m[c] || 0) + 1; return -Object.values(m).reduce((a, n) => a + (n / s.length) * Math.log2(n / s.length), 0); };
const lineSnippet = (l) => l.trim().slice(0, 200);
// secret values never leave memory: masked line + sha256(value) for fingerprinting
const mask = (l, v) => ({ snippet: lineSnippet(l.split(v).join('[REDACTED]')), snippetHash: createHash('sha256').update(v).digest('hex') });

// ---------- builtin-secrets ----------
const GENERIC_ASSIGN = /\b([A-Za-z0-9_.-]*(?:secret|passw(?:or)?d|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token|token)[A-Za-z0-9_.-]*)["']?\]?\s*(?::=|=>|[:=])\s*["']([^"'\s]{12,})["']/i;
const PLACEHOLDER = /(example|changeme|your[_-]|xxxx|placeholder|dummy|<[^>]+>|\$\{|process\.env|os\.environ|getenv|\*{4,}|redacted|test|fake|sample)/i;
// Values that name something instead of holding a secret: a plain URL, a dotted message key, a dependency source.
const NOT_SECRET_VALUE = /^(?:https?:\/\/[^\s@?#]+|[a-z]+(?:\.[a-z]+)+|(?:npm|github|gitlab|workspace|file|link):\S+)$/i;
// A webhook URL is itself the credential: a random path segment counts unless the name says the value is an address.
const SECRET_URL = (name, value) => /^https?:/i.test(value) && !/(?:ur[il]|endpoint|link|href|host|issuer)$/i.test(name) && value.split('/').slice(3).some((s) => /^(?=.*\d)(?=.*[a-z])[a-z0-9_]{16,}$/i.test(s) || /^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])[\w-]{16,}$/.test(s) || /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s));
// Long lines are normal in text and data files, so only code and config files get the "checked only in part" warning.
const PROSE = /(?:\.(?:md|mdx|markdown|rst|adoc|txt|csv|tsv|log)|(?:^|\/)(?:readme|licen[cs]e|changelog|notice|authors))$/i;
const builtinSecrets = {
  id: 'builtin-secrets', label: 'UKit builtin secrets', caps: ['secrets'], license: 'MIT', maintained: true, network: 'none', defaultEnabled: true, depth: 'quick', builtin: true,
  async version() { return 'builtin-1'; },
  async run(ctx) {
    const out = []; const long = new Set();
    for (const [rel, text] of textFiles(ctx)) {
      const base = path.posix.basename(rel);
      if (/^\.env(\.[\w-]+)?$/.test(base) && !/\.(example|sample|template|dist)$/.test(base)) out.push(raw('builtin-secrets', { ruleId: 'env-file-committed', category: 'DAT-HARDCODED-SECRET', title: 'Environment file present in project tree', severity: 'medium', confidence: 'medium', file: rel, line: 1, cwe: ['CWE-798'], message: 'dotenv file may hold credentials; check it is untracked' }));
      const lines = text.split('\n'); const seen = new Set();
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]; if (l.length > 500 && !PROSE.test(rel)) long.add(rel); if (l.length > 2000) continue;
        let hit = false;
        for (const { label, re } of TOKEN_PATTERNS) {
          const rx = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
          const tm = rx.exec(l); if (tm) { hit = true; out.push(raw('builtin-secrets', { ruleId: `vendor:${label}`, category: 'DAT-HARDCODED-SECRET', title: `${label} in source`, severity: label === 'JWT' ? 'medium' : 'high', confidence: label === 'JWT' ? 'medium' : 'high', file: rel, line: i + 1, ...mask(l, tm[0]), cwe: ['CWE-798'], message: `${label} detected (value redacted)` })); }
        }
        if (hit) continue;
        const m = GENERIC_ASSIGN.exec(l.slice(0, 500));
        if (m && !PLACEHOLDER.test(m[2]) && (!NOT_SECRET_VALUE.test(m[2]) || SECRET_URL(m[1], m[2])) && entropy(m[2]) >= 3.2 && !seen.has(`${m[1]}\0${m[2]}`)) { seen.add(`${m[1]}\0${m[2]}`); out.push(raw('builtin-secrets', { ruleId: 'generic-high-entropy-assignment', category: 'DAT-HARDCODED-SECRET', title: 'High-entropy credential assignment', severity: 'medium', confidence: 'low', file: rel, line: i + 1, ...mask(l, m[2]), cwe: ['CWE-798'], message: 'credential-like literal assigned (value redacted)' })); }
      }
    }
    gap(ctx, [...long], 'file(s) have lines over 500 characters, checked only in part');
    return out;
  },
  buildArgs() { return null; }, parse() { return []; },
};

// ---------- builtin-sast ----------
const IN = String.raw`(?:req(?:uest)?\.|params|query|body|input|\$_(?:GET|POST|REQUEST))`;
const SAST = [
  ['js-eval-dynamic', 'INJ-CMD', 'eval/new Function on non-literal', 'high', 'medium', /\b(?:eval|new\s+Function)\s*\(\s*(?!["'`][^"'`]*["'`]\s*\))[^)]/, 'CWE-95', /\.(js|ts|mjs|cjs|jsx|tsx|vue)$/],
  ['js-exec-concat', 'INJ-CMD', 'child_process exec with interpolated/concatenated command', 'high', 'medium', /\b(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|["'][^"']*["']\s*\+|[A-Za-z_]\w*\s*\+)/, 'CWE-78', /\.(js|ts|mjs|cjs)$/],
  ['py-shell-true', 'INJ-CMD', 'subprocess with shell=True', 'high', 'medium', /subprocess\.\w+\([^)]*shell\s*=\s*True/, 'CWE-78', /\.py$/],
  ['py-os-system', 'INJ-CMD', 'os.system call', 'medium', 'medium', /\bos\.(?:system|popen)\s*\(/, 'CWE-78', /\.py$/],
  ['sql-concat', 'INJ-SQL', 'SQL built by concatenation/interpolation', 'high', 'medium', new RegExp(String.raw`\b(?:query|execute|raw|whereRaw|queryRawUnsafe|executeQuery|exec)\s*\(\s*(?:` + '`[^`]*\\$\\{|f["\'][^"\']*\\{|["\'][^"\']*(?:select|insert|update|delete)[^"\']*["\']\\s*(?:\\+|%))', 'i'), 'CWE-89', /\.(js|ts|mjs|py|go|php|java|rb)$/],
  ['xss-innerhtml', 'INJ-XSS', 'HTML injection sink (innerHTML/dangerouslySetInnerHTML/v-html/document.write)', 'medium', 'medium', /\.innerHTML\s*=|dangerouslySetInnerHTML|v-html\s*=|document\.write\s*\(/, 'CWE-79', /\.(js|ts|jsx|tsx|vue|html|svelte)$/, { skipIf: ['dom-source-to-sink'] }],
  ['py-yaml-load', 'INJ-DESER', 'yaml.load without SafeLoader', 'high', 'medium', /yaml\.load\s*\((?![^)]*Safe(?:Loader)?)/, 'CWE-502', /\.py$/],
  ['py-pickle', 'INJ-DESER', 'pickle.loads', 'high', 'medium', /\bpickle\.loads?\s*\(/, 'CWE-502', /\.py$/],
  ['php-unserialize', 'INJ-DESER', 'unserialize()', 'high', 'medium', /\bunserialize\s*\(/, 'CWE-502', /\.php$/],
  ['java-objectinput', 'INJ-DESER', 'ObjectInputStream deserialization', 'high', 'low', /\bnew\s+ObjectInputStream\s*\(/, 'CWE-502', /\.java$/],
  ['weak-hash-password', 'DAT-WEAK-CRYPTO', 'MD5/SHA1 near password', 'medium', 'low', /(?:md5|sha1)\b.*passw|passw.*\b(?:md5|sha1)\b/i, 'CWE-328', /\.(js|ts|py|php|java|rb|go)$/],
  ['math-random-token', 'DAT-WEAK-CRYPTO', 'Math.random near token/secret', 'medium', 'low', /(?:token|secret|nonce|session).*Math\.random|Math\.random.*(?:token|secret|nonce|session)/i, 'CWE-330', /\.(js|ts|jsx|tsx)$/],
  ['tls-verify-off', 'DAT-TRANSPORT', 'TLS verification disabled', 'high', 'high', /verify\s*=\s*False|rejectUnauthorized\s*:\s*false|InsecureSkipVerify\s*:\s*true|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']?0/, 'CWE-295', /\.(js|ts|py|go|java|rb|php|mjs)$/],
  ['jwt-decode-noverify', 'ACC-JWT-OAUTH', 'JWT decoded/accepted without verification', 'high', 'medium', /jwt\.decode\s*\(|algorithms?\s*[:=]\s*\[?\s*["']none["']|verify_signature["']?\s*:\s*False|ignoreExpiration\s*:\s*true/i, 'CWE-347', /\.(js|ts|py|java|rb|php|go)$/],
  ['open-redirect', 'SES-OPEN-REDIRECT', 'redirect target from request', 'medium', 'medium', new RegExp(String.raw`\bres\.redirect\s*\(\s*` + IN), 'CWE-601', /\.(js|ts|mjs)$/],
  ['fs-request-path', 'API-PATH-TRAVERSAL', 'filesystem call using request value', 'high', 'medium', new RegExp(String.raw`\bfs\.\w+\s*\([^)]*` + IN + '|' + String.raw`\bpath\.(?:join|resolve)\s*\([^)]*` + IN), 'CWE-22', /\.(js|ts|mjs)$/],
  ['xxe-parser', 'INJ-XXE', 'XML parser with entities enabled', 'high', 'medium', /noent\s*:\s*true|resolve_entities\s*=\s*True|setFeature\([^)]*external-general-entities[^)]*true/i, 'CWE-611', /\.(js|ts|py|java)$/],
  ['browser-storage-token', 'SES-BROWSER-STORAGE', 'token stored in localStorage', 'medium', 'medium', /(?:local|session)Storage\.setItem\s*\(\s*["'][^"']*(?:token|jwt|secret|password)/i, 'CWE-922', /\.(js|ts|jsx|tsx|vue|svelte)$/],
  ['log-secret', 'DAT-LOGS', 'secret-like value logged', 'medium', 'low', /(?:console\.\w+|logger\.\w+|logging\.\w+|log\.\w+)\s*\([^)]*(?:password|passwd|token|secret)/i, 'CWE-532', /\.(js|ts|py|java|go|rb|php)$/],
  ['ssrf-request-url', 'API-SSRF', 'outbound request URL from request value', 'high', 'low', new RegExp(String.raw`\b(?:fetch|axios(?:\.\w+)?|got|requests\.\w+|http\.Get)\s*\(\s*` + IN), 'CWE-918', /\.(js|ts|py|go|mjs)$/],
  ['mass-assignment', 'ACC-BOPLA', 'request body spread into model/update', 'medium', 'low', /(?:create|update|updateOne|findOneAndUpdate|set)\s*\(\s*(?:\{\s*\.\.\.)?req\.body\b/, 'CWE-915', /\.(js|ts|mjs)$/],
  ['cookie-insecure', 'SES-COOKIE', 'cookie flags disabled', 'medium', 'medium', /(?:secure|httpOnly|http_only)\s*:\s*false|SESSION_COOKIE_SECURE\s*=\s*False/, 'CWE-614', /\.(js|ts|py|java|rb)$/],
];
// Web-scanner (Burp/ZAP) issue classes caught at the source. Optional 9th element (opts):
//   near+before/after: another line within the window must also match · fileHas: whole file must match ·
//   skipFile: path exclusion · skipIf: drop this hit when one of these rules fired on the same line ·
//   unless: drop the hit when the same line shows a guard (allowlist check, encoding).
const URL_SRC = String.raw`(?:(?:window\.|document\.)?location\.(?:href|hash|search|pathname)\b|document\.(?:URL|documentURI|referrer|baseURI)\b|window\.name\b|URLSearchParams\s*\(\s*(?:window\.)?location|\$?route\.(?:query|params|fullPath)\b)`;
const NON_TEST = /(?:^|\/)(?:tests?|__tests__|spec|e2e|fixtures?|mocks?)\/|\.(?:test|spec|stories)\.[cm]?[jt]sx?$/i;
const SQL_SHAPE = String.raw`\b(?:select\b[^"\x60]{0,300}?\bfrom|insert\s+into|update\s+[\w."\x60\[\]]+\s+set|delete\s+from)\b`;
// value position inside SQL text ('…' literal, = / IN / LIKE operand); identifiers like {schema}/{table} are not values
const SQL_VAL = String.raw`(?:'%?|=\s*|\b(?:in|like)\s*\(?\s*'?%?|\bvalues\s*\(\s*'?)`;
const NOT_IDENT = String.raw`(?!(?:(?:\w*_)?(?:schema|tables?|tbl)(?:_?names?)?|db)\})`;
const CORS_WILD = /allow_origins\s*=\s*\[\s*["']\*["']|\b\w*origins?\w*\s*[:=]\s*\[\s*["']\*["']\s*\]|\borigins?\s*[:=]\s*(?:["']\*["']|true\b)|AllowAnyOrigin\s*\(|(?:allowedOrigins|addAllowedOrigin|allowedOriginPatterns)\s*\(\s*["']\*["']|setAllowed(?:Origins|OriginPatterns)\s*\(\s*(?:List\.of|Arrays\.asList|Collections\.singletonList)\s*\(\s*["']\*["']|AllowOrigins\s*:\s*\[\]string\s*\{\s*"\*"|CORS_(?:ORIGIN_ALLOW_ALL|ALLOW_ALL_ORIGINS)\s*=\s*True/;
const CORS_CREDS = /allow_credentials\s*=\s*True|\bcredentials\s*:\s*true|supports_credentials\s*=\s*True|(?:allowCredentials|setAllowCredentials)\s*\(\s*true|AllowCredentials\s*(?:\(\s*\)|:\s*true)|CORS_ALLOW_CREDENTIALS\s*=\s*True|allowCredentials\s*=\s*["']?true/;
const WEB_FILES = /\.(js|ts|mjs|cjs|py|java|kt|go|cs|rb|php)$/;
const DOM_FILES = /\.(js|ts|jsx|tsx|mjs|vue|svelte|html)$/;
const WEB_SAST = [
  ['cors-wildcard-credentials', 'SES-CORS', 'CORS any-origin with credentials (frameworks reflect the caller Origin)', 'high', 'medium', CORS_WILD, 'CWE-942', WEB_FILES, { near: CORS_CREDS, before: 12, after: 12 }],
  ['cors-flask-credentials', 'SES-CORS', 'Flask-CORS supports_credentials without an origins allowlist (reflects any Origin)', 'high', 'medium', /\bCORS\s*\(\s*\w+(?![^)]*\borigins\s*=)[^)]*supports_credentials\s*=\s*True/, 'CWE-942', /\.py$/],
  ['cors-reflect-origin', 'SES-CORS', 'CORS Access-Control-Allow-Origin reflects the request Origin / allows every origin', 'high', 'medium', /Access-Control-Allow-Origin[^\n]{0,40}?(?:\breq(?:uest)?\b|\bctx\b|\br\b|\$_SERVER)[^\n]{0,60}?origin|allow_origin_regex\s*=\s*r?["']\^?(?:https?:\/\/)?\.[*+]\$?["']|SetIsOriginAllowed\s*\(\s*\(?\s*\w*\s*\)?\s*=>\s*true|AllowOriginFunc\s*:\s*func\s*\([^)]*\)\s*bool\s*\{\s*return\s+true|\borigin\s*:\s*(?:function\s*\w*\s*\([^)]*\)\s*\{|\([^)]*\)\s*=>\s*\{?|\w+\s*=>\s*\{?)\s*(?:return\s+)?(?:cb|callback|next|done)\s*\(\s*null\s*,\s*true\s*\)/i, 'CWE-942', WEB_FILES, { skipIf: ['cors-wildcard-credentials'], unless: /\?[^:\n]*:|\b(?:includes|indexOf|has|test|match|startsWith|endsWith)\s*\(|\bif\s*\(/ }],
  ['cors-unencrypted-origin', 'SES-CORS', 'CORS allowlist trusts a plain-http origin', 'medium', 'low', /(?:allow_origins|origins|allowedOrigins|AllowOrigins|addAllowedOrigin|setAllowedOrigins|CORS_ALLOWED_ORIGINS|CORS_ORIGIN_WHITELIST|\borigin\s*:)[^\n]*["']http:\/\/(?!localhost\b|127\.|0\.0\.0\.0|\[::1\])[^"']+["']/i, 'CWE-942', WEB_FILES, { skipFile: NON_TEST }],
  ['sql-string-build', 'INJ-SQL', 'SQL value built with f-string/format/%/template/concatenation', 'high', 'medium', new RegExp(String.raw`\bf(?:"""|'''|"|')[^\n]{0,300}?` + SQL_SHAPE + String.raw`[^\n]{0,300}?` + SQL_VAL + String.raw`\{` + NOT_IDENT + String.raw`|"[^"]{0,300}?` + SQL_SHAPE + String.raw`[^"]{0,300}?` + SQL_VAL + String.raw`(?:"\s*\+\s*[A-Za-z_$]|%[sd][^"]*"\s*%\s*[\w(]|\{\w*\}[^"]*"\s*\.format\s*\()|'[^']{0,300}?` + SQL_SHAPE + String.raw`[^']{0,300}?(?:=\s*|\b(?:in|like)\s*\(?\s*)'\s*\+\s*[A-Za-z_$]|(?<![\w$.\])]\s*|\w\s*<[^<>()=\n]{0,200}(?:<[^<>()=\n]{0,100}>[^<>()=\n]{0,50})?>\s*)\x60[^\x60]{0,300}?` + SQL_SHAPE + String.raw`[^\x60]{0,300}?` + SQL_VAL + String.raw`\$\{`, 'i'), 'CWE-89', WEB_FILES, { skipIf: ['sql-concat'], skipFile: NON_TEST }],
  ['sql-fstring-block', 'INJ-SQL', 'SQL value interpolated inside a multi-line f-string', 'high', 'medium', new RegExp(String.raw`\b(?:where|and|or|set|values|having|on)\b[^\n]{0,300}?` + SQL_VAL + String.raw`\{` + NOT_IDENT, 'i'), 'CWE-89', /\.py$/, { near: /\bf(?:"""|''')/, before: 10, after: 0, skipIf: ['sql-string-build', 'sql-concat'], skipFile: NON_TEST }],
  ['mybatis-dollar', 'INJ-SQL', 'MyBatis ${} string substitution in SQL (use #{} binding)', 'high', 'medium', /\$\{[^}]+\}/, 'CWE-89', /\.(xml|java|kt)$/, { fileHas: /<mapper\b|<(?:select|insert|update|delete)\s+id=|@(?:Select|Update|Insert|Delete)\s*\(/, unless: /@Value\s*\(/ }],
  ['dom-storage-manipulation', 'SES-BROWSER-STORAGE', 'URL-controlled value written to local/sessionStorage (DOM storage manipulation)', 'medium', 'medium', new RegExp(String.raw`(?:local|session)Storage(?:\.setItem\s*\(|\[[^\]]+\]\s*=)[^\n]*` + URL_SRC), 'CWE-20', DOM_FILES, { skipFile: NON_TEST }],
  ['dom-source-to-sink', 'INJ-XSS', 'URL-controlled value reaches an HTML/JS sink (DOM XSS)', 'high', 'medium', new RegExp(String.raw`(?:\.(?:inner|outer)HTML\s*=|insertAdjacentHTML\s*\(|document\.write(?:ln)?\s*\(|\beval\s*\(|new\s+Function\s*\(|\.html\s*\()[^\n;]*` + URL_SRC), 'CWE-79', DOM_FILES, { skipFile: NON_TEST }],
  ['dom-open-redirect', 'SES-OPEN-REDIRECT', 'navigation target taken from the URL (DOM open redirect)', 'medium', 'medium', new RegExp(String.raw`(?:(?:window\.|document\.)?location(?:\.href)?\s*=(?!=)|location\.(?:assign|replace)\s*\(|window\.open\s*\()[^\n;]*(?:\$?route\.query|URLSearchParams|location\.(?:hash|search))`), 'CWE-601', DOM_FILES, { skipFile: NON_TEST, unless: /encodeURIComponent\s*\(/ }],
  ['private-ip-client', 'SES-CLIENT-EXPOSURE', 'private/internal IP address shipped in client code', 'low', 'medium', /["'\x60=]\s*(?:https?:\/\/)?(?:10\.\d{1,3}|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.\d{1,3}\.\d{1,3}\b/, 'CWE-200', /\.(vue|jsx|tsx|svelte|html)$|(?:^|\/)(?:frontend|client|web|webapp|public|static|src\/(?:views|components|pages|api|services|store|router|utils|config|plugins))\/.*\.(?:js|ts|mjs)$|(?:^|\/)\.env(?:\.[\w-]+)?$/, { skipFile: NON_TEST, unless: /\bver(?:sion)?\w*\s*[:=]|\bv\s*=\s*["'\x60]/i }],
  ['sourcemap-prod', 'SES-CLIENT-EXPOSURE', 'production build publishes source maps (original source disclosure)', 'medium', 'high', /productionSourceMap\s*:\s*true|productionBrowserSourceMaps\s*:\s*true|\bsourcemap\s*:\s*(?:true|["'](?:inline|hidden)["'])|devtool\s*:\s*["'](?:inline-|eval-|cheap-(?:module-)?)?source-map["']|GENERATE_SOURCEMAP\s*=\s*true/i, 'CWE-540', /(?:^|\/)(?:vue|vite|next|nuxt|webpack(?:\.[\w-]+)?|rollup|craco)\.config\.(?:js|ts|mjs|cjs)$|(?:^|\/)\.env(?:\.production)?$/, { skipFile: /(?:^|[./-])dev(?:elopment)?[./-]/i }],
  ['csrf-disabled', 'SES-CSRF', 'CSRF protection disabled/exempted (safe only for pure bearer-token APIs without cookies)', 'medium', 'low', /\.csrf\s*\(\s*\)\s*\.disable\s*\(|\bcsrf\s*\(\s*(?:AbstractHttpConfigurer::disable|(\w+)\s*->\s*\1\.disable\s*\(\s*\))|@csrf_exempt\b|\bWTF_CSRF_ENABLED\s*=\s*False|skip_(?:before_action|forgery_protection)\b[^\n]*verify_authenticity_token|\bskip_forgery_protection\b|\[IgnoreAntiforgeryToken/, 'CWE-352', /\.(java|kt|py|rb|cs)$/, { skipFile: NON_TEST }],
  ['cookie-samesite-none', 'SES-COOKIE', 'cookie sent cross-site (SameSite=None) — needs CSRF tokens', 'low', 'medium', /same_?site\s*[:=]\s*["']?none\b|SameSite=None|SameSiteMode\.None|sameSite\s*\(\s*["']None/i, 'CWE-1275', WEB_FILES, { skipFile: NON_TEST }],
];
SAST.push(...WEB_SAST);
const builtinSast = {
  id: 'builtin-sast', label: 'UKit builtin SAST (pattern rules)', caps: ['sast'], license: 'MIT', maintained: true, network: 'none', defaultEnabled: true, depth: 'quick', builtin: true,
  async version() { return 'builtin-1'; },
  async run(ctx) {
    const out = [];
    for (const [rel, text] of textFiles(ctx)) {
      const rules = SAST.filter((r) => r[7].test(rel) && !r[8]?.skipFile?.test(rel) && (!r[8]?.fileHas || r[8].fileHas.test(text))); if (!rules.length) continue;
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]; if (l.length > 1000) continue;
        const hits = [];
        for (const r of rules) {
          const o = r[8];
          if (!r[5].test(l)) continue;
          if (o?.unless?.test(l)) continue;
          if (o?.near) { let ok = false; for (let j = Math.max(0, i - (o.before ?? 0)); j <= Math.min(lines.length - 1, i + (o.after ?? 0)) && !ok; j++) ok = lines[j].length <= 1000 && o.near.test(lines[j]); if (!ok) continue; }
          hits.push(r);
        }
        const fired = new Set(hits.map((r) => r[0]));
        for (const [ruleId, category, title, severity, confidence, , cwe, , o] of hits) {
          if (o?.skipIf?.some((x) => fired.has(x))) continue;
          out.push(raw('builtin-sast', { ruleId, category, title, severity, confidence, file: rel, line: i + 1, snippet: lineSnippet(l), cwe: [cwe], message: title }));
        }
      }
    }
    return out;
  },
  buildArgs() { return null; }, parse() { return []; },
};

// ---------- builtin-config ----------
const BACKUP = /\.(sql|dump|bak|sqlite3?)$|\.env[\w.-]*\.bak$/i;
function configFindings(ctx) {
  const out = []; const d = ctx.discovery || {}; const inf = d.infra || {};
  const add = (ruleId, category, title, severity, confidence, file, line, snippet, cwe) => out.push(raw('builtin-config', { ruleId, category, title, severity, confidence, file, line, ...(snippet?.snippet ? snippet : { snippet }), cwe: cwe ? [cwe] : [], message: title }));
  const rd = (rel) => { try { return fs.readFileSync(path.join(ctx.root, rel), 'utf8').slice(0, MAX_TEXT); } catch { return ''; } };
  const each = (rel, fn) => rd(rel).split('\n').forEach((l, i) => { if (l.length < 1000) fn(l, i + 1); });
  for (const f of inf.dockerfiles || []) {
    const t = rd(f); const lines = t.split('\n'); let user = null; let fromLine = 0; let based = false; let stage = null; const stages = new Map(); // stage name -> effective USER
    lines.forEach((l, i) => {
      let m;
      if ((m = /^\s*USER\s+(\S+)/i.exec(l))) { user = m[1]; if (stage) stages.set(stage, user); }
      if ((m = /^\s*FROM\s+(?:--\S+\s+)?(\S+)(?:\s+AS\s+(\S+))?/i.exec(l))) {
        const ref = m[1]; const parent = ref.toLowerCase(); const earlier = stages.has(parent);
        fromLine = i + 1; user = earlier ? stages.get(parent) : null; stage = m[2]?.toLowerCase() ?? null; if (stage) stages.set(stage, user);
        if (!earlier && parent !== 'scratch' && !/^\$/.test(ref)) { based = true; if (/:latest$/.test(ref) || !/[:@]/.test(ref.slice(ref.lastIndexOf('/') + 1))) add('docker-unpinned-base', 'SUP-DOCKERFILE', 'Base image is :latest or untagged', 'medium', 'high', f, i + 1, l.trim(), 'CWE-1104'); }
      }
      if (/^\s*ADD\s+https?:/i.test(l)) add('docker-add-url', 'SUP-DOCKERFILE', 'ADD from remote URL', 'medium', 'high', f, i + 1, l.trim(), 'CWE-494');
      if ((m = /^\s*(?:ENV|ARG)\s+\w*(?:PASSWORD|SECRET|TOKEN|API_?KEY)\w*[= ]\s*(\S{4,})/i.exec(l))) add('docker-secret-env', 'SUP-DOCKERFILE', 'Secret in ENV/ARG', 'high', 'medium', f, i + 1, mask(l, m[1]), 'CWE-798');
      if (/(?:curl|wget)\b[^|\n]*\|\s*(?:sudo\s+)?(?:ba)?sh/.test(l)) add('docker-curl-pipe-sh', 'SUP-DOCKERFILE', 'curl | sh in build', 'high', 'high', f, i + 1, l.trim(), 'CWE-494');
    });
    if (based && (user === null || /^(root|0)(:|$)/.test(user))) add('docker-root-user', 'SUP-DOCKERFILE', user === null ? 'No USER instruction (runs as root)' : 'Runs as root', 'medium', 'high', f, fromLine, undefined, 'CWE-250');
  }
  for (const f of inf.compose || []) each(f, (l, n) => {
    if (/^\s*privileged:\s*true/i.test(l)) add('compose-privileged', 'SUP-COMPOSE', 'privileged container', 'high', 'high', f, n, l.trim(), 'CWE-250');
    if (/network_mode:\s*["']?host|pid:\s*["']?host/i.test(l)) add('compose-host-ns', 'SUP-COMPOSE', 'host network/pid namespace', 'high', 'high', f, n, l.trim(), 'CWE-668');
    if (/\/var\/run\/docker\.sock/.test(l)) add('compose-docker-sock', 'SUP-COMPOSE', 'docker.sock mounted', 'high', 'high', f, n, l.trim(), 'CWE-250');
    if (/^\s*-\s*["']?(?:0\.0\.0\.0:)?(?:\d+:)?(5432|3306|27017|6379)(?::\d+)?["']?\s*$/.test(l) && !/127\.0\.0\.1|localhost/.test(l)) add('compose-db-port-public', 'SUP-MGMT-EXPOSED', 'database port published on all interfaces', 'medium', 'medium', f, n, l.trim(), 'CWE-668');
    else if (/["']?0\.0\.0\.0:\d+:\d+/.test(l)) add('compose-bind-all', 'SUP-COMPOSE', 'port bound to 0.0.0.0', 'low', 'medium', f, n, l.trim(), 'CWE-668');
  });
  for (const c of d.components || []) if (c.kind === 'node') {
    for (const m of c.manifests.filter((x) => x.endsWith('package.json'))) {
      let j; try { j = JSON.parse(rd(m).replace(/^\uFEFF/, '')); } catch { continue; }
      for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) { const s = j.scripts?.[k]; if (typeof s === 'string' && /\b(?:curl|wget)\b|https?:\/\/|node\s+-e\b|\|\s*(?:ba)?sh/.test(s)) add('npm-lifecycle-remote', 'SUP-LIFECYCLE', `${k} script downloads or evals code`, 'high', 'medium', m, 1, `${k}: ${s}`.slice(0, 200), 'CWE-506'); }
      for (const [n, v] of Object.entries({ ...j.dependencies, ...j.devDependencies })) if (/^(?:git\+|git:|https?:|github:)/.test(String(v))) add('dep-nonregistry-source', 'SUP-INTEGRITY', `dependency ${clean(n, 80)} from non-registry source`, 'medium', 'high', m, 1, undefined, 'CWE-829');
      if (j.devDependencies?.['@vue/cli-service'] || j.dependencies?.['@vue/cli-service']) { const dir = path.dirname(m); const vc = ['vue.config.js', 'vue.config.cjs', 'vue.config.mjs', 'vue.config.ts'].map((x) => (dir === '.' ? x : `${dir}/${x}`)).find((x) => fs.existsSync(path.join(ctx.root, x)));
        if (!/productionSourceMap\s*:/.test(vc ? rd(vc) : '')) add('vue-cli-default-sourcemap', 'SES-CLIENT-EXPOSURE', 'Vue CLI build ships source maps by default (set productionSourceMap: false)', 'medium', 'medium', vc || m, 1, undefined, 'CWE-540'); }
      if (!c.lockfiles.length && Object.keys({ ...j.dependencies, ...j.devDependencies }).length) add('manifest-no-lockfile', 'SUP-INTEGRITY', 'manifest without lockfile', 'low', 'medium', m, 1, undefined, 'CWE-494');
    }
  }
  for (const f of inf.proxy || []) { const guarded = /if\s*\(\s*\$http_origin\s*~/i.test(rd(f)); each(f, (l, n) => {
    if (/^\s*autoindex\s+on/i.test(l)) add('nginx-autoindex', 'SUP-PROXY', 'directory listing enabled', 'medium', 'high', f, n, l.trim(), 'CWE-548');
    if (/^\s*server_tokens\s+on/i.test(l)) add('nginx-server-tokens', 'SUP-PROXY', 'server version disclosure', 'low', 'high', f, n, l.trim(), 'CWE-200');
    if (/^\s*ssl_protocols\b.*TLSv1(?:\.1)?(?![.\d])/i.test(l)) add('nginx-old-tls', 'SUP-PROXY', 'legacy TLS enabled', 'medium', 'high', f, n, l.trim(), 'CWE-327');
    if (/Access-Control-Allow-Origin["']?\s+["']?\$http_origin\b/i.test(l)) add('proxy-cors-reflect', 'SES-CORS', guarded ? 'proxy reflects the request Origin into Access-Control-Allow-Origin (inside an $http_origin check — confirm the pattern is anchored)' : 'proxy reflects the request Origin into Access-Control-Allow-Origin', 'high', guarded ? 'low' : 'high', f, n, l.trim(), 'CWE-942');
  }); }
  for (const f of inf.proxy || []) { const t = rd(f); const m = /^\s*(?:listen\s+[^;]*\b(?:443|ssl)\b|ssl_certificate\s)/m.exec(t);
    if (m && !/Strict-Transport-Security/i.test(t)) add('proxy-no-hsts', 'SUP-TLS', /^\s*include\s/m.test(t) ? 'HTTPS server without Strict-Transport-Security header (check the included snippets)' : 'HTTPS server without Strict-Transport-Security header', 'low', /^\s*include\s/m.test(t) ? 'low' : 'medium', f, t.slice(0, m.index).split('\n').length, m[0].trim(), 'CWE-319'); }
  // third-party <script>/<link stylesheet> without Subresource Integrity (Burp "Cross-domain script include");
  // one finding per distinct URL (generated pages repeat the same tag hundreds of times)
  const sri = new Map();
  const SRI_START = /<(script|link)\b/gi; const SRI_URL = /(?<![\w-])(src|href)\s*=\s*["']?((?:https?:)?\/\/([^/"'\s>]+)[^"'\s>]*)/gi;
  for (const f of d.files || []) if (/\.(?:html?|vue|ejs|hbs|njk|j2|jinja2?|twig|php|erb|cshtml|jsp)$/i.test(f) && !/(^|\/)(?:node_modules|tests?|__tests__|e2e|fixtures?|coverage)\//i.test(f)) {
    const t = rd(f); if (!/<(?:script|link)\b/i.test(t)) continue;
    // blank out HTML comments (keep offsets/newlines), then check every tag on its own — several per line or one tag over several lines
    const parts = []; let i = 0;
    for (let a = t.indexOf('<!--'); a !== -1; a = t.indexOf('<!--', i)) { const b = t.indexOf('-->', a + 4); const e = b === -1 ? t.length : b + 3; parts.push(t.slice(i, a), t.slice(a, e).replace(/[^\n]/g, ' ')); i = e; }
    parts.push(t.slice(i)); const nc = parts.join('');
    // everything below is amortised linear in the file: cached next '>', running line counter, bounded snippet, capped distinct URLs per file
    let gt = -1; let nl = nc.indexOf('\n'); let line = 1; let lineStart = 0; let fresh = 0; let last = null; const over = new Set();
    for (const s of nc.matchAll(SRI_START)) {
      if (gt < s.index) gt = nc.indexOf('>', s.index); if (gt === -1) break; // no closing '>' anywhere after: done
      if (gt - s.index > 4000) continue;
      const tag = nc.slice(s.index, gt + 1); const script = s[1].toLowerCase() === 'script';
      if (!script && !/\brel\s*=\s*["']?stylesheet/i.test(tag)) continue;
      const u = [...tag.matchAll(SRI_URL)].find((x) => x[1].toLowerCase() === (script ? 'src' : 'href'));
      if (!u || /\bintegrity\s*=/i.test(tag) || /^fonts\.(?:googleapis|gstatic)\.com$/i.test(u[3])) continue;
      const url = u[2]; const e = sri.get(url);
      if (e) { e.count++; continue; }
      if (fresh >= 200) { over.add(url); continue; } fresh++; // pathological/generated page: first 200 distinct URLs per file are enough to act on
      while (nl !== -1 && nl < s.index) { line++; lineStart = nl + 1; nl = nc.indexOf('\n', nl + 1); }
      const lo = Math.max(lineStart, s.index - 150); const win = t.slice(lo, s.index + 300); const cut = win.indexOf('\n', s.index - lo);
      sri.set(url, last = { f, n: line, l: (cut === -1 ? win : win.slice(0, cut)).trim(), kind: script ? 'script' : 'stylesheet', host: u[3], count: 1 });
    }
    if (over.size && last) last.more = over.size; // say the per-file cap truncated the list
  }
  for (const e of sri.values()) add('script-no-sri', 'SUP-INTEGRITY', `third-party ${e.kind} from ${clean(e.host, 80)} without integrity= (self-host or add SRI)${e.count > 1 ? ` — ${e.count} occurrences` : ''}${e.more ? ` (+${e.more} more distinct third-party URLs in this file not listed)` : ''}`, 'low', 'high', e.f, e.n, e.l, 'CWE-829');
  for (const f of d.files || []) if (BACKUP.test(f) && !/(^|\/)(migrations?|fixtures?|seeds?|tests?|__tests__|schema)\//i.test(f)) add('committed-backup', 'DAT-BACKUPS', 'backup/dump file in tree', 'medium', 'medium', f, 1, undefined, 'CWE-530');
  for (const f of inf.k8s || []) each(f, (l, n) => {
    if (/privileged:\s*true|hostNetwork:\s*true|allowPrivilegeEscalation:\s*true|runAsUser:\s*0\b/.test(l)) add('k8s-privileged', 'SUP-K8S-IAC', 'privileged pod setting', 'high', 'high', f, n, l.trim(), 'CWE-250');
  });
  for (const f of inf.ci || []) { const t = rd(f); const lines = t.split('\n');
    lines.forEach((l, i) => { if (/^\s*permissions:\s*write-all/.test(l)) add('gha-write-all', 'SUP-SERVICE-PRIVS', 'permissions: write-all', 'high', 'high', f, i + 1, l.trim(), 'CWE-250'); });
    if (/pull_request_target/.test(t) && /ref:\s*\$\{\{\s*github\.event\.pull_request\.head\.(?:sha|ref)/.test(t)) add('gha-prt-checkout-head', 'SUP-SERVICE-PRIVS', 'pull_request_target checks out PR head', 'critical', 'medium', f, 1, undefined, 'CWE-829');
  }
  return out;
}
const builtinConfig = {
  id: 'builtin-config', label: 'UKit builtin config/IaC basics', caps: ['config', 'iac'], license: 'MIT', maintained: true, network: 'none', defaultEnabled: true, depth: 'quick', builtin: true,
  async version() { return 'builtin-1'; },
  async run(ctx) { return configFindings(ctx); },
  buildArgs() { return null; }, parse() { return []; },
};

// ---------- external adapters ----------
const bin = (ctx, id, name) => ctx.bins?.[id] || name;
const baseEnv = (ctx, extra = {}) => ({ ...process.env, ...(ctx.env || {}), ...extra });
const tmpReport = (ctx, name) => { ctx.tmpDir = ctx.tmpDir || fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-sec-')); ctx.reportPath = path.join(ctx.tmpDir, name); return ctx.reportPath; };
const verProbe = (id, name, args = ['--version']) => async (ctx) => {
  const r = spawnSync(bin(ctx, id, name), args, { encoding: 'utf8', timeout: 5000, shell: false, env: baseEnv(ctx) });
  if (r.error || r.status !== 0) return null;
  return (/\d+\.\d+(?:\.\d+)?[\w.-]*/.exec(`${r.stdout}\n${r.stderr}`) || [null])[0];
};

function parseGitleaks(id) {
  return (text, ctx) => {
    const j = json(text, ctx); if (j === null) return [];
    if (!Array.isArray(j)) { ctx?.warn?.('unexpected-shape'); return []; }
    return j.filter((r) => r && typeof r === 'object').map((r) => raw(id, { ruleId: r.RuleID, category: 'DAT-HARDCODED-SECRET', title: r.Description || r.RuleID, severity: 'high', confidence: 'high', file: safeRel(ctx.root, r.File), line: Number.isInteger(r.StartLine) ? r.StartLine : undefined, endLine: Number.isInteger(r.EndLine) ? r.EndLine : undefined, snippet: r.Match || r.Secret ? '[REDACTED]' : undefined, snippetHash: r.Secret || r.Match ? createHash('sha256').update(/^REDACTED$/i.test(String(r.Secret || r.Match)) ? `${r.Fingerprint || `${r.RuleID}|${r.File}|${r.StartLine}|${r.Commit ?? ''}`}` : String(r.Secret || r.Match)).digest('hex') : undefined, cwe: ['CWE-798'], message: `${clean(r.RuleID, 80)} secret detected (value not retained)${r.Commit ? ` in commit ${clean(r.Commit, 12)}` : ''}` }));
  };
}
const secretArgs = (id, name, extra) => (ctx) => {
  const git = ctx.scanGit && fs.existsSync(path.join(ctx.root, '.git'));
  const rp = tmpReport(ctx, `${id}.json`);
  const args = [git ? 'git' : 'dir', '--report-format', 'json', '--report-path', rp, '--redact', '--no-banner', '--exit-code', '0', ...extra, '.'];
  return { command: bin(ctx, id, name), args, cwd: ctx.root, env: baseEnv(ctx) };
};
const gitleaks = { id: 'gitleaks', label: 'Gitleaks', caps: ['secrets'], license: 'MIT', maintained: true, network: 'none', defaultEnabled: true, depth: 'scan', binary: { name: 'gitleaks', acquirable: true }, reportFile: true, version: verProbe('gitleaks', 'gitleaks', ['version']), buildArgs: secretArgs('gitleaks', 'gitleaks', []), parse: parseGitleaks('gitleaks') };
// live credential validation is ALWAYS disabled
const betterleaks = { id: 'betterleaks', label: 'Betterleaks', caps: ['secrets'], license: 'MIT', maintained: true, network: 'none', defaultEnabled: true, depth: 'scan', binary: { name: 'betterleaks', acquirable: false }, reportFile: true, version: verProbe('betterleaks', 'betterleaks', ['version']), buildArgs: secretArgs('betterleaks', 'betterleaks', ['--validation=false']), parse: parseGitleaks('betterleaks') };

function advisoryIds(v) {
  const ids = [v.id, ...arr(v.aliases)].filter((x) => typeof x === 'string');
  return { cve: ids.filter((x) => /^CVE-/i.test(x)).map((x) => x.toUpperCase()), ghsa: ids.filter((x) => /^GHSA-/i.test(x)) };
}
const osvScanner = {
  id: 'osv-scanner', label: 'OSV-Scanner', caps: ['deps'], license: 'Apache-2.0', maintained: true, network: 'none', defaultEnabled: true, depth: 'scan', binary: { name: 'osv-scanner', acquirable: true }, version: verProbe('osv-scanner', 'osv-scanner'),
  buildArgs(ctx) { const args = ['scan', 'source', '-r', '--format', 'json']; if (ctx.offline) args.push('--offline'); args.push(ctx.root); return { command: bin(ctx, 'osv-scanner', 'osv-scanner'), args, cwd: ctx.root, env: baseEnv(ctx) }; },
  parse(text, ctx) {
    const j = json(text, ctx); if (!j) return [];
    const out = [];
    for (const res of arr(j.results)) for (const p of arr(res.packages)) {
      const pk = p.package || {};
      for (const v of arr(p.vulnerabilities)) {
        const { cve, ghsa } = advisoryIds(v);
        const sv = String(v.database_specific?.severity || '').toLowerCase();
        const fixed = [];
        for (const a of arr(v.affected)) for (const r of arr(a.ranges)) for (const e of arr(r.events)) if (e.fixed) fixed.push(String(e.fixed));
        out.push(raw('osv-scanner', { ruleId: v.id, category: 'SUP-VULN-DEPS', title: v.summary || v.id, severity: sev(sv || 'medium'), confidence: 'high', file: safeRel(ctx.root, res.source?.path), cwe: cweList(v.database_specific?.cwe_ids), cve, ghsa, package: { ecosystem: clean(pk.ecosystem, 40), name: clean(pk.name, 120), version: clean(pk.version, 60), fixedIn: [...new Set(fixed)].map((x) => clean(x, 40)) }, message: v.summary || v.id }));
      }
    }
    return out;
  },
};
const trivyArgs = (ctx) => { const sc = ['misconfig']; if (ctx.depsViaTrivy) sc.push('vuln'); return { command: bin(ctx, 'trivy', 'trivy'), args: ['fs', '--scanners', sc.join(','), '--format', 'json', '--quiet', '--skip-dirs', 'node_modules', ...(ctx.allowNetwork ? [] : ['--skip-db-update', '--skip-java-db-update', '--offline-scan']), ctx.root], cwd: ctx.root, env: baseEnv(ctx) }; };
const trivy = {
  id: 'trivy', label: 'Trivy', caps: ['iac', 'container', 'deps'], license: 'Apache-2.0', maintained: true, network: 'db-update', defaultEnabled: true, depth: 'scan', binary: { name: 'trivy', acquirable: true }, version: verProbe('trivy', 'trivy'), buildArgs: trivyArgs,
  parse(text, ctx) {
    const j = json(text, ctx); if (!j) return [];
    const out = [];
    for (const r of arr(j.Results)) {
      const file = safeRel(ctx.root, r.Target);
      for (const m of arr(r.Misconfigurations)) out.push(raw('trivy', { ruleId: m.ID || m.AVDID, category: /docker/i.test(r.Type || '') ? 'SUP-DOCKERFILE' : 'SUP-K8S-IAC', title: m.Title || m.ID, severity: sev(m.Severity), confidence: 'high', file, line: m.CauseMetadata?.StartLine, endLine: m.CauseMetadata?.EndLine, message: m.Message || m.Title }));
      for (const v of arr(r.Vulnerabilities)) {
        const id = String(v.VulnerabilityID || ''); const fixed = v.FixedVersion ? String(v.FixedVersion).split(/,\s*/) : [];
        out.push(raw('trivy', { ruleId: id, category: 'SUP-VULN-DEPS', title: v.Title || id, severity: sev(v.Severity), confidence: 'high', file, cve: /^CVE-/i.test(id) ? [id.toUpperCase()] : [], ghsa: /^GHSA-/i.test(id) ? [id] : [], cwe: cweList(v.CweIDs), package: { ecosystem: clean(r.Type, 40), name: clean(v.PkgName, 120), version: clean(v.InstalledVersion, 60), fixedIn: fixed.map((x) => clean(x, 40)) }, message: v.Title || id }));
      }
    }
    return out;
  },
};
// Untrusted-template rule: never a remote URL or a repo-supplied config except the project's own local file inside root.
// (nuclei-style templates are NOT supported: they execute network probes defined by untrusted YAML.)
export function semgrepConfig(ctx) {
  const cfg = String(ctx.semgrepConfig ?? (ctx.allowNetwork ? 'p/default' : '.semgrep.yml'));
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(cfg)) throw new Error('unsafe-semgrep-config');
  if (/^[pr]\/[\w.-]+$/.test(cfg)) { if (!ctx.allowNetwork) throw new Error('unsafe-semgrep-config'); return cfg; }
  const rel = path.relative(ctx.root, path.resolve(ctx.root, cfg));
  if (!rel || /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel)) throw new Error('unsafe-semgrep-config');
  return rel;
}
const semgrep = {
  id: 'semgrep', label: 'Semgrep', caps: ['sast'], license: 'LGPL-2.1', maintained: true, network: 'db-update', defaultEnabled: false, depth: 'deep', binary: { name: 'semgrep', acquirable: false }, version: verProbe('semgrep', 'semgrep'),
  needsNetwork(ctx) { return !ctx.localRules; },
  buildArgs(ctx) {
    const cfg = semgrepConfig(ctx);
    return { command: bin(ctx, 'semgrep', 'semgrep'), args: ['scan', '--config', cfg, '--json', '--metrics=off', '--disable-version-check', ...(ctx.changed?.length ? ctx.changed : [ctx.root])], cwd: ctx.root, env: baseEnv(ctx) };
  },
  parse(text, ctx) {
    const j = json(text, ctx); if (!j) return [];
    // a run that could not load its rules answers with errors and no results: that is not a clean result
    // one file timing out or not parsing is not that, as long as other files were scanned
    const errors = arr(j.errors).filter((e) => e?.level === 'error');
    const perFile = (e) => e.path && /^(Timeout|Out of memory|Too many matches|Syntax error|Lexical error|PartialParsing|Fixpoint timeout)/i.test(String([e.type].flat(2)[0]));
    const partial = errors.every(perFile) && arr(j.paths?.scanned).length > new Set(errors.map((e) => e.path)).size;
    if (!arr(j.results).length && errors.length && !partial) ctx?.warn?.('unexpected-shape');
    return arr(j.results).map((r) => raw('semgrep', { ruleId: r.check_id, category: null, title: r.extra?.message || r.check_id, severity: sev(r.extra?.severity), confidence: sev(r.extra?.metadata?.confidence) === 'high' ? 'high' : 'medium', file: safeRel(ctx.root, r.path), line: r.start?.line, endLine: r.end?.line, cwe: cweList(arr(r.extra?.metadata?.cwe).concat(r.extra?.metadata?.cwe)), message: r.extra?.message, ruleset: 'semgrep' }));
  },
};
// yarn 2+ `npm audit --json`: one {value, children} object per line, nothing when clean. null = some other shape.
function yarnBerry(text) {
  const rows = [];
  for (const line of String(text).split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { return null; }
    if (typeof r?.value !== 'string' || !r.children || typeof r.children !== 'object') return null;
    rows.push(r);
  }
  return rows.filter((r) => !/\(deprecation\)/.test(String(r.children.ID))).map(({ value, children: c }) => ({ ruleId: `yarn-audit:${c.ID ?? value}`, category: 'SUP-VULN-DEPS', title: c.Issue || `vulnerable dependency ${value}`, severity: sev(c.Severity), confidence: 'medium', package: { ecosystem: 'npm', name: clean(value, 120), version: clean(arr(c['Tree Versions'])[0] ?? c['Vulnerable Versions'], 60), fixedIn: [] }, message: `${value} ${clean(c['Vulnerable Versions'], 60)}` }));
}
const auditProvider = (id, pm, args, kinds) => ({
  id, label: `${pm} audit`, caps: ['deps'], license: 'n/a', maintained: true, network: 'sends-deps', defaultEnabled: false, depth: 'scan', components: ['node'], binary: { name: pm, acquirable: false }, lockfile: kinds, version: verProbe(id, pm),
  buildArgs(ctx) { return { command: bin(ctx, id, pm), args, cwd: ctx.cwd || ctx.root, env: baseEnv(ctx) }; },
  parse(text, ctx) {
    const berry = pm === 'yarn' ? yarnBerry(text) : null;
    if (berry) return berry.map((r) => raw(id, r));
    const j = json(text, ctx); if (!j) return [];
    const out = [];
    if (j.vulnerabilities && typeof j.vulnerabilities === 'object') for (const [name, v] of Object.entries(j.vulnerabilities)) out.push(raw(id, { ruleId: `${pm}-audit:${name}`, category: 'SUP-VULN-DEPS', title: `vulnerable dependency ${name}`, severity: sev(v.severity), confidence: 'medium', package: { ecosystem: 'npm', name: clean(name, 120), version: clean(v.range, 60), fixedIn: [] }, message: `${name} ${clean(v.range, 60)}` }));
    else if (j.advisories && typeof j.advisories === 'object') for (const a of Object.values(j.advisories)) out.push(raw(id, { ruleId: `${pm}-audit:${a.id}`, category: 'SUP-VULN-DEPS', title: a.title, severity: sev(a.severity), confidence: 'medium', cve: arr(a.cves), package: { ecosystem: 'npm', name: clean(a.module_name, 120), version: clean(a.findings?.[0]?.version, 60), fixedIn: [] }, message: a.title }));
    else if (arr(j.data).length === 0 && !j.vulnerabilities && !j.advisories) ctx?.warn?.('unexpected-shape');
    return out;
  },
});
const npmAudit = auditProvider('npm-audit', 'npm', ['audit', '--json'], ['package-lock.json', 'npm-shrinkwrap.json']);
const pnpmAudit = auditProvider('pnpm-audit', 'pnpm', ['audit', '--json'], ['pnpm-lock.yaml']);
const yarnAudit = auditProvider('yarn-audit', 'yarn', ['npm', 'audit', '--json'], ['yarn.lock']);
const zap = {
  id: 'zap-baseline', label: 'ZAP baseline (passive)', caps: ['runtime'], license: 'Apache-2.0', maintained: true, network: 'none', defaultEnabled: false, depth: 'scan', binary: { name: 'zap-baseline.py', acquirable: false }, requiresTarget: true, reportFile: true, version: verProbe('zap-baseline', 'zap-baseline.py', ['-h']),
  buildArgs(ctx) { if (ctx.targetAuthorized !== true) throw new Error('unauthorized-target'); const rp = tmpReport(ctx, 'zap.json'); return { command: bin(ctx, 'zap-baseline', 'zap-baseline.py'), args: ['-t', String(ctx.target), '-J', path.basename(rp), '-w', path.basename(rp)], cwd: ctx.tmpDir, env: baseEnv(ctx) }; },
  parse(text, ctx) {
    const j = json(text, ctx); if (!j) return [];
    const out = [];
    for (const s of arr(j.site)) for (const a of arr(s.alerts)) out.push(raw('zap-baseline', { ruleId: String(a.pluginid || a.alert), category: null, title: a.name || a.alert, severity: ({ 3: 'high', 2: 'medium', 1: 'low', 0: 'info' })[a.riskcode] || 'medium', confidence: 'medium', cwe: a.cweid && a.cweid !== '-1' ? [`CWE-${a.cweid}`] : [], message: a.name || a.alert }));
    return out;
  },
};
const codeql = {
  id: 'codeql', label: 'CodeQL', caps: ['sast'], license: 'GitHub CodeQL Terms', maintained: true, network: 'none', defaultEnabled: false, depth: 'deep', binary: { name: 'codeql', acquirable: false }, reportFile: true, multiStep: true, version: verProbe('codeql', 'codeql'),
  buildArgs(ctx) { const rp = tmpReport(ctx, 'codeql.sarif'); const db = path.join(ctx.tmpDir, 'db'); const lang = ctx.codeqlLanguage || 'javascript'; return { command: bin(ctx, 'codeql', 'codeql'), args: ['database', 'create', db, `--language=${lang}`, '--source-root', ctx.root, '--overwrite', '&&-analyze', db, '--format=sarif-latest', `--output=${rp}`, `${lang}-security-extended.qls`], cwd: ctx.root, env: baseEnv(ctx) }; },
  parse(text, ctx) { return parseSarif('codeql', text, ctx); },
};
export function parseSarif(id, text, ctx) {
  const j = json(text, ctx); if (!j) return [];
  const out = [];
  for (const run of arr(j.runs)) {
    const rules = new Map(arr(run.tool?.driver?.rules).map((r) => [r.id, r]));
    for (const r of arr(run.results)) {
      const loc = r.locations?.[0]?.physicalLocation; const rule = rules.get(r.ruleId);
      out.push(raw(id, { ruleId: r.ruleId, category: null, title: rule?.shortDescription?.text || r.message?.text || r.ruleId, severity: sev(r.level), confidence: 'medium', file: safeRel(ctx.root, (() => { const u = loc?.artifactLocation?.uri; if (typeof u !== 'string') return u; try { return decodeURIComponent(u); } catch { return u; } })()), line: loc?.region?.startLine, endLine: loc?.region?.endLine, cwe: cweList(arr(rule?.properties?.tags)), message: r.message?.text }));
    }
  }
  return out;
}

// ---------- enterprise adapters: only when already on PATH; never auto-acquired; network 'none' ----------
const ext = (id, caps, o, buildArgs, parse) => ({ id, label: o.label || id, caps, license: 'n/a', maintained: true, network: 'none', defaultEnabled: false, depth: 'scan', binary: { name: o.bin || id, acquirable: false }, version: verProbe(id, o.bin || id, o.v), buildArgs, parse, ...o.x });
const run = (ctx, id, args, extra = {}) => ({ command: bin(ctx, id, id), args, cwd: ctx.root, env: baseEnv(ctx), ...extra });
const pkgOf = (eco, n, v, f = []) => ({ ecosystem: clean(eco, 40), name: clean(n, 120), version: clean(v, 60), fixedIn: arr(f).map((x) => clean(x, 40)) });
const idsOf = (a) => ({ cve: a.filter((x) => /^CVE-/i.test(x)).map((x) => x.toUpperCase()), ghsa: a.filter((x) => /^GHSA-/i.test(x)) });
const grype = ext('grype', ['deps', 'container'], { v: ['version'], x: { license: 'Apache-2.0' } }, (ctx) => run(ctx, 'grype', [`dir:${ctx.root}`, '-o', 'json']), (text, ctx) => {
  const j = json(text, ctx); if (!j) return [];
  return arr(j.matches).map((m) => { const v = m.vulnerability || {}; const a = m.artifact || {}; const { cve, ghsa } = idsOf([v.id, ...arr(m.relatedVulnerabilities).map((r) => r?.id)].filter((x) => typeof x === 'string'));
    return raw('grype', { ruleId: v.id, category: 'SUP-VULN-DEPS', title: v.description || v.id, severity: sev(v.severity), confidence: 'high', file: (j.source?.type === 'image' ? safeRel : inScan)(ctx.root, a.locations?.[0]?.path), cve, ghsa, package: pkgOf(a.type, a.name, a.version, v.fix?.versions), message: v.id }); });
});
const syft = ext('syft', ['inventory'], { v: ['version'], x: { license: 'Apache-2.0', textOutput: true } }, (ctx) => run(ctx, 'syft', [`dir:${ctx.root}`, '-o', 'cyclonedx-json']), () => []); // SBOM only, no findings
const BANDIT = [[/^B10[2]$|^B307$/, 'INJ-RCE'], [/^B60[2-7]$/, 'INJ-CMD'], [/^B608$/, 'INJ-SQL'], [/^B30[12]$|^B506$/, 'INJ-DESER'], [/^B30[3-5]$|^B32\d$/, 'DAT-WEAK-CRYPTO'], [/^B10[5-7]$/, 'DAT-HARDCODED-SECRET'], [/^B50[1-4]$/, 'DAT-TRANSPORT']];
const bandit = ext('bandit', ['sast'], { v: ['--version'], x: { license: 'Apache-2.0', components: ['python'] } }, (ctx) => run(ctx, 'bandit', ['-r', ctx.root, '-f', 'json', '-q']), (text, ctx) => {
  const j = json(text, ctx); if (!j) return [];
  return arr(j.results).map((r) => raw('bandit', { ruleId: r.test_id, category: BANDIT.find(([re]) => re.test(r.test_id))?.[1] ?? null, title: r.issue_text || r.test_name, severity: sev(r.issue_severity), confidence: sev(r.issue_confidence) === 'high' ? 'high' : 'medium', file: safeRel(ctx.root, r.filename), line: Number.isInteger(r.line_number) ? r.line_number : undefined, cwe: r.issue_cwe?.id ? [`CWE-${r.issue_cwe.id}`] : [], message: r.issue_text }));
});
const checkov = ext('checkov', ['iac'], { v: ['--version'], x: { license: 'Apache-2.0' } }, (ctx) => run(ctx, 'checkov', ['-d', ctx.root, '-o', 'json', '--quiet', '--compact']), (text, ctx) => {
  const j = json(text, ctx); if (!j) return [];
  return (Array.isArray(j) ? j : [j]).flatMap((b) => arr(b?.results?.failed_checks).map((c) => raw('checkov', { ruleId: c.check_id, category: /docker/i.test(b.check_type || '') ? 'SUP-DOCKERFILE' : 'SUP-K8S-IAC', title: c.check_name || c.check_id, severity: sev(c.severity || 'medium'), confidence: 'high', file: safeRel(ctx.root, c.file_abs_path) ?? inScan(ctx.root, c.file_path), line: c.file_line_range?.[0], endLine: c.file_line_range?.[1], message: c.check_name })));
});
const kubescape = ext('kubescape', ['iac'], { v: ['version'], x: { license: 'Apache-2.0' } }, (ctx) => run(ctx, 'kubescape', ['scan', ctx.root, '--format', 'json']), (text, ctx) => {
  const j = json(text, ctx); if (!j) return [];
  const meta = j.summaryDetails?.controls || {}; const out = [];
  for (const r of arr(j.results)) for (const c of arr(r.controls)) if (/fail/i.test(c.status?.status ?? c.status)) { const f = Number(meta[c.controlID]?.scoreFactor); out.push(raw('kubescape', { ruleId: c.controlID, category: 'SUP-K8S-IAC', title: c.name || meta[c.controlID]?.name || c.controlID, severity: f >= 9 ? 'critical' : f >= 7 ? 'high' : f >= 4 ? 'medium' : 'low', confidence: 'high', message: `${clean(c.controlID, 40)} failed on ${clean(r.resourceID, 120)}` })); }
  return out;
});
// passive/read-only API checks only; needs an authorized --target AND an OpenAPI spec
const schemathesis = ext('schemathesis', ['runtime'], { x: { license: 'MIT', requiresTarget: true, requiresAuthorization: true } }, (ctx) => {
  if (ctx.targetAuthorized !== true) throw new Error('unauthorized-target');
  const spec = ctx.discovery?.api?.openapi?.[0]; if (!spec) throw new Error('no-openapi-spec');
  return run(ctx, 'schemathesis', ['run', path.join(ctx.root, spec), '--url', String(ctx.target), '--checks', 'not_a_server_error', '--hypothesis-max-examples', '5', '--method', 'GET']);
}, (text, ctx) => { const j = json(text, ctx); return j ? arr(j.failures ?? j.results).map((f) => raw('schemathesis', { ruleId: f.check || 'not_a_server_error', category: 'API-ERRORS', title: f.title || f.message || 'server error on documented endpoint', severity: 'medium', confidence: 'medium', message: `${clean(f.method, 8)} ${clean(f.path || f.endpoint, 120)} ${clean(f.message, 200)}` })) : []; });
// host audit: never auto-run
const lynis = ext('lynis', ['config'], { depth: 'host', v: ['show', 'version'], x: { textOutput: true, license: 'GPL-3.0', depth: 'host', requiresAuthorization: true, reportFile: true } }, (ctx) => run(ctx, 'lynis', ['audit', 'system', '--quick', '--no-colors', '--report-file', tmpReport(ctx, 'lynis.dat')]), (text) => String(text).split('\n').map((l) => /^(warning|suggestion)\[\]=([^|]*)\|([^|]*)/.exec(l)).filter(Boolean).slice(0, 5000).map((m) => raw('lynis', { ruleId: m[2], category: null, title: m[3], severity: m[1] === 'warning' ? 'medium' : 'low', confidence: 'medium', message: m[3] })));
const openscap = ext('openscap', ['config'], { depth: 'host', bin: 'oscap', v: ['--version'], x: { textOutput: true, license: 'LGPL-2.1', depth: 'host', requiresAuthorization: true, reportFile: true } }, (ctx) => { if (!ctx.oscapProfile || !ctx.oscapContent) throw new Error('oscap-profile-required'); return run(ctx, 'openscap', ['xccdf', 'eval', '--profile', String(ctx.oscapProfile), '--results', tmpReport(ctx, 'oscap.xml'), String(ctx.oscapContent)], { command: bin(ctx, 'openscap', 'oscap') }); }, (text) => {
  const out = []; for (const m of String(text).matchAll(/<rule-result\b([^>]*)>([\s\S]*?)<\/rule-result>/g)) { if (out.length >= 5000) break; if (!/<result>\s*fail\s*<\/result>/.test(m[2])) continue; const a = (n) => new RegExp(`\\b${n}="([^"]*)"`).exec(m[1])?.[1]; out.push(raw('openscap', { ruleId: a('idref'), category: null, title: a('idref'), severity: sev(a('severity')), confidence: 'medium', message: 'XCCDF rule failed' })); } return out; });
// LLM red-team: sends adversarial prompts to a live target — authorization required, never auto-run
const llm = (id, label) => ext(id, ['runtime'], { label, x: { textOutput: true, license: 'Apache-2.0', requiresTarget: true, requiresAuthorization: true } }, (ctx) => { if (ctx.targetAuthorized !== true) throw new Error('unauthorized-target'); return run(ctx, id, ['--target', String(ctx.target), '--report', tmpReport(ctx, `${id}.jsonl`)]); }, (text, ctx) => {
  const rows = []; const t = String(text).trim(); try { const d = JSON.parse(t); rows.push(...arr(d)); } catch { for (const l of t.split('\n')) { try { rows.push(JSON.parse(l)); } catch { /* skip */ } } }
  return rows.filter((r) => r && typeof r === 'object' && (r.achieved === true || (r.entry_type === 'eval' && r.passed < r.total))).slice(0, 5000).map((r) => raw(id, { ruleId: r.probe || r.objective || 'llm-redteam', category: 'AI-PROMPT-INJECTION', title: `LLM red-team: ${clean(r.probe || r.objective, 100)}`, severity: 'medium', confidence: 'low', message: `${clean(r.detector, 60)} ${r.total ? `${r.total - r.passed}/${r.total} attempts succeeded` : 'objective achieved'}` }));
});
const garak = llm('garak', 'garak (LLM probes)'); const pyrit = llm('pyrit', 'PyRIT');

export const PROVIDERS = Object.freeze([builtinSecrets, builtinSast, builtinConfig, gitleaks, betterleaks, osvScanner, trivy, semgrep, npmAudit, pnpmAudit, yarnAudit, zap, codeql, grype, syft, bandit, checkov, kubescape, schemathesis, lynis, openscap, garak, pyrit]);
for (const p of PROVIDERS) if (!p.builtin) { const f = p.parse; p.parse = (t, c) => f(t, c).slice(0, 5000); } // malicious-output cap
export const providerById = (id) => PROVIDERS.find((p) => p.id === id) ?? null;
const DEPTH = { quick: 0, scan: 1, deep: 2, host: 3 };

/**
 * selectProviders({discovery, plan, depth, available, platform, allowNetwork, budget, target})
 * available: Set|array of binary-backed provider ids installed or acquirable now. plan: planCoverage() rows (optional).
 * -> {selected:[{provider, id, components[]}], skipped:[{id, reason}], caps:Set}
 */
export function selectProviders({ discovery = {}, plan = null, depth = 'scan', available = [], platform = process.platform, allowNetwork = false, budget = null, target = null, localRules = false, hostAuthorized = false, redTeam = false } = {}) {
  const avail = new Set(available); const skipped = []; const selected = []; const picked = new Set();
  const needed = plan ? new Set(plan.filter((p) => p.status !== 'not-applicable').flatMap((p) => p.by?.length || p.status === 'planned' ? p.by : [])) : new Set(['secrets', 'sast', 'deps', 'iac', 'container', 'config', 'runtime']);
  if (plan) for (const p of plan) if (p.status !== 'not-applicable') for (const k of ['secrets', 'sast', 'deps', 'iac', 'container', 'config', 'runtime']) if (!p.by.includes(k)) { /* capability unavailable at plan time: still try to select */ }
  const want = (cap) => (plan ? plan.some((p) => p.status !== 'not-applicable' && (REGISTRY_CAPS.get(p.id) || []).includes(cap)) : true);
  const dOk = (p) => DEPTH[p.depth] <= (DEPTH[depth] ?? 1);
  const skip = (p, reason) => { if (!skipped.some((s) => s.id === p.id)) skipped.push({ id: p.id, reason }); };
  const pick = (p, components = []) => { if (picked.has(p.id)) return; picked.add(p.id); selected.push({ provider: p, id: p.id, components }); };
  const nodeComps = (discovery.components || []).filter((c) => c.kind === 'node');
  const gate = (p) => {
    if (p.builtin) return null;
    if (!dOk(p) && p.depth !== 'host') return 'depth';
    if (p.network !== 'none' && p.network !== 'db-update' && !allowNetwork) return 'needs-network';
    if (p.id === 'semgrep' && !allowNetwork && !localRules) return 'needs-network';
    if (p.requiresTarget && !target) return 'needs-authorized-target';
    if (!avail.has(p.id)) return 'not-installed';
    if (platform === 'win32' && p.id === 'zap-baseline') return 'platform';
    if (budget && budget.skipExternal) return 'budget';
    return null;
  };
  // builtins always
  for (const b of [builtinSecrets, builtinSast, builtinConfig]) if (want(b.caps[0]) || want(b.caps[1] || b.caps[0])) pick(b);
  // secrets: one external engine (prefer installed betterleaks, then gitleaks)
  if (want('secrets')) { let done = false; for (const p of [betterleaks, gitleaks]) { if (done) { skip(p, 'one-engine-per-capability'); continue; } const g = gate(p); if (g) { skip(p, g); continue; } pick(p); done = true; } }
  // deps
  const hasDeps = (discovery.components || []).length > 0;
  let osvOk = false;
  if (want('deps') && hasDeps) { const g = gate(osvScanner); if (g) skip(osvScanner, g); else { pick(osvScanner); osvOk = true; } }
  const wantIac = want('iac') || want('container');
  if (wantIac || (want('deps') && hasDeps && !osvOk)) { const g = gate(trivy); if (g) skip(trivy, g); else pick(trivy, []); }
  for (const p of [npmAudit, pnpmAudit, yarnAudit]) {
    if (!(want('deps') && nodeComps.length)) { skip(p, 'no-node-component'); continue; }
    if (osvOk || picked.has('trivy') && !osvOk && false) { skip(p, 'osv-available'); continue; }
    const comps = nodeComps.filter((c) => c.lockfiles.some((l) => p.lockfile.includes(path.posix.basename(l))));
    if (!comps.length) { skip(p, 'no-matching-lockfile'); continue; }
    const g = gate(p); if (g) { skip(p, g); continue; }
    if (picked.has('trivy') && !osvOk) { skip(p, 'trivy-vuln-covers-deps'); continue; }
    pick(p, comps.map((c) => c.path));
  }
  if (want('sast')) for (const p of [semgrep, codeql]) { const g = gate(p); if (g) skip(p, g); else pick(p); }
  else for (const p of [semgrep, codeql]) skip(p, 'no-sast-check-planned');
  if (want('runtime')) { const g = gate(zap); if (g) skip(zap, g); else pick(zap); } else skip(zap, 'no-runtime-check-planned');
  const d = discovery; const sg = new Set(d.signals || []); const covered = picked.has('osv-scanner') || picked.has('trivy'); const deep = depth === 'deep';
  const tryPick = (p, ok, why) => { if (!ok) return skip(p, why); const g = gate(p); if (g) skip(p, g); else pick(p); };
  tryPick(grype, (want('deps') || want('container')) && (hasDeps || sg.has('docker')), 'no-deps-planned'); if (picked.has('grype') && covered && !deep) { selected.splice(selected.findIndex((x) => x.id === 'grype'), 1); picked.delete('grype'); skip(grype, 'deps-covered'); }
  tryPick(syft, want('deps') && hasDeps, 'no-deps-planned');
  tryPick(bandit, want('sast') && !!d.languages?.py, 'no-python-sast');
  if (picked.has('trivy') && !deep) skip(checkov, 'trivy-misconfig-ran'); else tryPick(checkov, want('iac'), 'no-iac-planned');
  tryPick(kubescape, sg.has('k8s') && want('iac'), 'no-k8s-signal');
  tryPick(schemathesis, want('runtime') && !!d.api?.openapi?.length, 'no-openapi-spec');
  for (const p of [lynis, openscap]) tryPick(p, hostAuthorized === true, 'needs-host-authorization');
  for (const p of [garak, pyrit]) tryPick(p, redTeam === true && sg.has('ai'), 'needs-authorization');
  const caps = new Set(selected.flatMap((s) => s.provider.caps));
  return { selected, skipped, caps };
}
import { REGISTRY } from './registry.mjs';
const REGISTRY_CAPS = new Map(REGISTRY.map((c) => [c.id, c.capabilities]));

// ---------- bounded runner ----------
function readRssMb(pid) {
  try {
    const r = spawnSync('ps', ['-o', 'rss=', '-g', String(pid)], { encoding: 'utf8', timeout: 2000 });
    let kb = (r.stdout || '').split('\n').reduce((a, l) => a + (parseInt(l, 10) || 0), 0);
    if (!kb) { const q = spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 }); kb = parseInt(q.stdout, 10) || 0; }
    return kb / 1024;
  } catch { return 0; }
}

/**
 * runProvider(provider, ctx) -> {status:'ok'|'failed'|'timeout'|'oom'|'cancelled'|'skipped', findings, elapsedMs, peakRssMb, version, reason?}
 * ctx: {root, discovery, deadlineMs=120000, maxBuffer, memMb=1536, signal, shouldStop(), rssIntervalMs=500, bins, warn}
 */
export async function runProvider(provider, ctx = {}) {
  const t0 = Date.now(); const warnings = [];
  const warn = (w) => { warnings.push(w); ctx.warn?.(w); };
  const c = { ...ctx, warn };
  const res = (status, extra = {}) => ({ status, findings: [], elapsedMs: Date.now() - t0, peakRssMb: 0, version: null, warnings, ...extra });
  const stopped = () => ctx.signal?.aborted || (typeof ctx.shouldStop === 'function' && ctx.shouldStop());
  if (stopped()) return res('cancelled');
  let version = null;
  try { version = await provider.version(c); } catch { /* ignore */ }
  if (provider.builtin) {
    try { const findings = await provider.run(c); return res(stopped() ? 'cancelled' : 'ok', { findings, version }); } catch (e) { return res('failed', { reason: clean(e?.message, 200), version }); }
  }
  if (!version) return res('skipped', { reason: 'not-installed', version });
  let spec;
  try { spec = provider.buildArgs(c); } catch (e) { return res('failed', { reason: clean(e?.message, 200), version }); }
  const steps = provider.multiStep ? splitSteps(spec, c) : [spec];
  let peak = 0; let killedFor = null; let lastOut = ''; let lastRun = null;
  const deadline = ctx.deadlineMs ?? 120000; const memMb = ctx.memMb ?? 1536;
  for (const step of steps) {
    const remaining = deadline - (Date.now() - t0);
    if (remaining <= 0) { killedFor = 'timeout'; break; }
    let watch = null; let aborter = null; let cancelled = false;
    let childPid = 0;
    const p = runHookProcess({ command: step.command, args: step.args, cwd: step.cwd, env: step.env, deadlineMs: remaining, maxBuffer: ctx.maxBuffer ?? 32 * 1024 * 1024, spawnImpl: (...a) => { const ch = spawn(...a); childPid = ch.pid || 0; return ch; } });
    const killer = (why) => { killedFor = killedFor || why; if (childPid) signalProcessTree(childPid, 'SIGKILL'); };
    const poll = ctx.rssIntervalMs ?? 500;
    if (GROUP_KILL_SUPPORTED) {
      watch = setInterval(() => {
        if (!childPid) return;
        const mb = readRssMb(childPid); if (mb > peak) peak = mb;
        if (mb > memMb) killer('oom');
      }, poll);
    }
    aborter = setInterval(() => { if (stopped()) { cancelled = true; killer('cancelled'); } }, 100);
    lastRun = await p;
    clearInterval(watch); clearInterval(aborter);
    if (cancelled) killedFor = 'cancelled';
    lastOut = lastRun.stdout;
    if (killedFor || lastRun.failureKind !== 'none' && lastRun.failureKind !== 'signal') break;
    if (lastRun.spawnFailed) break;
  }
  const done = { elapsedMs: Date.now() - t0, peakRssMb: Math.round(peak), version, warnings };
  const cleanup = () => { if (c.tmpDir) try { fs.rmSync(c.tmpDir, { recursive: true, force: true }); } catch { /* ignore */ } };
  if (killedFor) { cleanup(); return { status: killedFor, findings: [], ...done }; }
  if (!lastRun || lastRun.spawnFailed) { cleanup(); return { status: 'skipped', findings: [], reason: 'spawn-failed', ...done }; }
  if (lastRun.failureKind === 'deadline') { cleanup(); return { status: 'timeout', findings: [], ...done }; }
  if (lastRun.failureKind === 'overflow') { cleanup(); return { status: 'failed', findings: [], reason: 'output-overflow', ...done }; }
  let text = lastOut;
  if (provider.reportFile && c.reportPath) { try { text = fs.readFileSync(c.reportPath, 'utf8'); } catch { text = ''; } }
  // scanners exit non-zero when findings exist; failure = nothing parseable AND non-zero exit
  let findings = [];
  try { findings = provider.parse(text, c) || []; } catch { warn('parse-error'); }
  cleanup();
  const bad = warnings.includes('malformed-output') || (!text.trim() && lastRun.code !== 0);
  // an error object or unknown report shape with nothing in it is not a clean result
  const unread = ['malformed-output', 'unexpected-shape'].find((w) => warnings.includes(w));
  if (bad && lastRun.code !== 0 || (unread && !findings.length)) return { status: 'failed', findings: [], reason: unread ?? `exit-${lastRun.code}`, ...done };
  return { status: 'ok', findings: findings.slice(0, 5000), ...done };
}
function splitSteps(spec, ctx) {
  const i = spec.args.indexOf('&&-analyze');
  if (i < 0) return [spec];
  return [{ ...spec, args: spec.args.slice(0, i) }, { ...spec, args: ['database', 'analyze', ...spec.args.slice(i + 1)] }];
}
