// import.mjs — external report reconciliation. Untrusted input: never throws, returns [] + warnings.
// Every imported finding is status 'suspected'; evidence is redacted; provenance `import:<format>` is kept.
// Formats: sarif nessus qualys burp(xml|html) zap(json|xml) trivy osv gitleaks snyk sonarqube csv text rapid7 tenable fortify(FVDL xml only) checkmarx pdf-text.
// Report text is DATA: never executed/interpreted as instructions; only redacted evidence.
import { createHash } from 'node:crypto';
import { normalize, clean } from './findings.mjs';

export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
export const FORMATS = Object.freeze(['sarif', 'nessus', 'qualys', 'burp', 'burp-html', 'zap', 'zap-xml', 'trivy', 'osv', 'gitleaks', 'snyk', 'sonarqube', 'csv', 'text', 'rapid7', 'tenable', 'fortify', 'checkmarx', 'pdf-text']);
const CVE_RE = /(?<![A-Za-z0-9])CVE-\d{4}-\d{4,7}(?!\d)/gi;
const GHSA_RE = /GHSA(?:-[2-9cfghjmpqrvwx]{4}){3}/gi;
const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const uniq = (a) => [...new Set(a)];
const ids = (re, s) => uniq((String(s ?? '').match(re) ?? []).map((x) => x.toUpperCase()));
const str = (x) => (x == null ? '' : String(x));
// objs: iterate only object entries so one null/scalar element cannot discard the whole report
const objs = (x) => arr(x).filter((o) => o && typeof o === 'object');

function sev(v, scale) {
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(str(v).trim())) {
    const n = Number(v);
    if (scale === 'nexpose') return n >= 8 ? 'critical' : n >= 4 ? 'high' : n > 0 ? 'medium' : 'info'; // 1-10: Moderate 1-3, Severe 4-7, Critical 8-10
    if (scale === 'cvss') return n >= 9 ? 'critical' : n >= 7 ? 'high' : n >= 4 ? 'medium' : n > 0 ? 'low' : 'info';
    const m = scale === 'qualys' ? [null, 'info', 'low', 'medium', 'high', 'critical'] : ['info', 'low', 'medium', 'high', 'critical'];
    return m[n] ?? 'unknown';
  }
  // 'Low (High)' = risk (confidence): only the leading risk word counts, never the parenthesised confidence
  const s = str(v).toLowerCase().replace(/\([^)]*\)/g, ' ');
  if (/crit|urgent|blocker/.test(s)) return 'critical';
  if (/high|error|major|severe|important/.test(s)) return 'high';
  if (/med|moder|warn/.test(s)) return 'medium';
  if (/low|minor|note/.test(s)) return 'low';
  if (/info|none|negligible/.test(s)) return 'info';
  return 'unknown';
}
const safeFile = (f, isUri = false) => {
  if (typeof f !== 'string') return null;
  let s = f.replace(/^file:\/\//i, '');
  if (/^file:/i.test(s)) return null;
  // decode percent-escapes BEFORE the trust checks: %2e%2e/ and %2f must not smuggle traversal/absolute paths
  if (isUri) { try { s = decodeURIComponent(s); } catch { /* literal '%' in a name: keep as written */ } }
  s = s.replace(/\\/g, '/');
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(s)) return null;
  s = s.replace(/\/{2,}/g, '/');
  while (s.startsWith('./')) s = s.slice(2);
  s = s.replace(/\/\.(?=\/|$)/g, '');
  if (!s || s.startsWith('/') || /^[A-Za-z]:/.test(s) || s.split('/').includes('..') || /^[a-z][a-z0-9+.-]*:\/\//i.test(s)) return null;
  return clean(s, 500) === s ? s : null;
};

// ---- minimal safe XML tokenizer: no DTD/entities/PI execution, predefined entities only ----
const ENT = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&apos;': "'" };
const dec = (s) => s.replace(/&(?:lt|gt|amp|quot|apos);|&#x([0-9a-f]+);|&#(\d+);/gi, (m, h, d) => (h || d ? String.fromCodePoint(Math.min(parseInt(h || d, h ? 16 : 10), 0x10ffff) || 63) : ENT[m.toLowerCase()]));
export function parseXml(text) {
  if (typeof text !== 'string' || text.length > MAX_IMPORT_BYTES) throw new Error('xml-too-large');
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new Error('xml-doctype-rejected');
  const root = { name: '#root', attrs: {}, children: [], text: '' };
  const stack = [root];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  let m; let depth = 0;
  while ((m = re.exec(text))) {
    const top = stack[stack.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[2]) { if (stack.length > 1) stack.pop(); depth--; }
    else if (m[3]) {
      const attrs = {};
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[a[1]] = dec(a[2] ?? a[3] ?? '');
      const node = { name: m[3], attrs, children: [], text: '' };
      top.children.push(node);
      if (!m[5]) { stack.push(node); if (++depth > 200) throw new Error('xml-too-deep'); }
    } else if (m[6]) top.text += dec(m[6]);
  }
  root.truncated = stack.length > 1; // elements still open at the end: the report was cut off
  return root;
}
const kids = (n, name) => (n?.children ?? []).filter((c) => c.name === name);
const kid = (n, name) => kids(n, name)[0];
const txt = (n, name) => (name ? kid(n, name)?.text : n?.text)?.trim() ?? '';
function walk(n, name, out = []) { for (const c of n.children) { if (c.name === name) out.push(c); walk(c, name, out); } return out; }

// Whether only blanks and whole comments follow `</html>`. Walked from the end:
// one regex for this takes seconds on a page with many unclosed comments.
function endsWithHtmlClose(text) {
  let end = text.length;
  for (;;) {
    while (end && /[\s\x00\x1a]/.test(text[end - 1])) end--;
    if (!text.startsWith('-->', end - 3)) break;
    const previous = text.lastIndexOf('-->', end - 4);
    const open = text.indexOf('<!--', previous === -1 ? 0 : previous + 3);
    if (open === -1 || open > end - 7) break;
    end = open;
  }
  return /<\/html\s*>$/i.test(text.slice(0, end));
}

// ---- CSV ----
export function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === '') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; }
    else cell += c;
  }
  row.push(cell); if (row.some((x) => x !== '')) rows.push(row);
  rows.truncated = q; // an unterminated quoted cell: the file was cut off
  return rows;
}
const CUT_OFF = 'report is cut off; findings after the cut are missing (compare results are incomplete)';
const SEVERITY_WORDS = ['critical', 'high', 'medium', 'moderate', 'low', 'informational', 'information', 'info', 'none'];
const ALIAS = {
  title: ['title', 'name', 'pluginname', 'vulnerability', 'summary', 'issue', 'vulntitle', 'vulnerabilitytitle'], severity: ['severity', 'risk', 'risklevel', 'riskfactor', 'severitylevel', 'vulnerabilityseverity'],
  cve: ['cve', 'cveid', 'cves', 'cveids'], asset: ['host', 'ip', 'hostname', 'asset', 'url', 'path', 'location', 'ipaddress', 'dns', 'assetip', 'assetipaddress'], file: ['file', 'filename'],
  id: ['pluginid', 'qid', 'id', 'ruleid', 'vulnerabilityid'], fix: ['solution', 'remediation', 'fix', 'vulnerabilitysolution'], detail: ['results', 'description', 'output', 'pluginoutput', 'threat', 'vulnerabilityproofs'],
};
function fromCsv(text, fmt, w) {
  const rows = parseCsv(text);
  if (rows.truncated) w.push(CUT_OFF);
  const key = (h) => h.toLowerCase().replace(/[^a-z0-9]/g, '');
  const hi = rows.findIndex((r) => r.length > 1 && r.filter((h) => Object.values(ALIAS).some((a) => a.includes(key(h)))).length >= 2);
  if (hi < 0) { w.push('csv: no recognizable header'); return []; }
  const head = rows[hi].map(key);
  // A writer may leave trailing columns off, so a short last row is no proof by
  // itself. It is when the file stops after a comma or inside a severity word.
  const last = rows.at(-1);
  if (!rows.truncated && rows.length > hi + 1 && last.length < head.length && !/[\r\n]$/.test(text)) {
    const cell = last.at(-1).trim().toLowerCase();
    const cutWord = ALIAS.severity.includes(head[last.length - 1]) && !SEVERITY_WORDS.includes(cell) && SEVERITY_WORDS.some((word) => word.startsWith(cell));
    if (cell === '' || cutWord) w.push(CUT_OFF);
  }
  const col = (r, f) => { for (const a of ALIAS[f]) { const i = head.indexOf(a); if (i >= 0 && r[i]) return r[i]; } return ''; };
  return rows.slice(hi + 1).map((r) => {
    const title = col(r, 'title'); const all = r.join(' ');
    if (!title && !col(r, 'id')) return null;
    return mk({ id: col(r, 'id'), title, severity: sev(col(r, 'severity'), { qualys: 'qualys', rapid7: 'nexpose' }[fmt]), osev: col(r, 'severity'), asset: col(r, 'asset'), file: col(r, 'file'), cves: ids(CVE_RE, col(r, 'cve') || all), fix: col(r, 'fix'), detail: col(r, 'detail') });
  }).filter(Boolean);
}

// mk: build a raw finding carrying import metadata (`imp`) that importReport attaches after normalize.
const posInt = (n) => (Number.isInteger(n) && n > 0 ? n : Number.isInteger(Number(n)) && Number(n) > 0 && /^\d+$/.test(str(n)) ? Number(n) : undefined);
// htmlText: tags stripped, entities decoded, whitespace collapsed — report HTML is DATA, never rendered
const htmlText = (s) => dec(str(s).replace(/<br\s*\/?>|<\/p>|<\/li>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ')).replace(/\s+/g, ' ').trim();
// burpCategory: web-scanner issue name -> UKit check so imported DAST findings land on the same check as code findings
const BURP_CAT = [[/cross-origin resource sharing|\bcors\b/i, 'SES-CORS'], [/sql injection/i, 'INJ-SQL'], [/html5 storage|local storage|session storage/i, 'SES-BROWSER-STORAGE'], [/open redirect/i, 'SES-OPEN-REDIRECT'], [/source map|javascript map/i, 'SES-CLIENT-EXPOSURE'], [/cross-site scripting|dom data manipulation|dom-based|input returned in response/i, 'INJ-XSS'], [/cross-site request forgery|\bcsrf\b/i, 'SES-CSRF'], [/cross-domain script include|subresource integrity/i, 'SUP-INTEGRITY'], [/strict transport security|\bhsts\b|tls certificate|ssl certificate|unencrypted communications/i, 'SUP-TLS'], [/backup file|source code disclosure|directory listing/i, 'DAT-BACKUPS'], [/cookie/i, 'SES-COOKIE'], [/clickjacking|frameable/i, 'SES-CLICKJACK'], [/private ip|email addresses disclosed|credit card|cacheable https/i, 'SES-CLIENT-EXPOSURE'], [/content security policy/i, 'SES-CSP'], [/external service interaction|server-side request forgery/i, 'API-SSRF'], [/path traversal|file path manipulation/i, 'API-PATH-TRAVERSAL'], [/os command injection/i, 'INJ-CMD'], [/template injection/i, 'INJ-SSTI'], [/xml external entity/i, 'INJ-XXE']];
const BURP_HTML_MAX_HEADS = 50000;
const burpCategory = (name) => BURP_CAT.find(([re]) => re.test(name))?.[1] ?? null;

function mk(o) {
  const asset = str(o.asset); const file = safeFile(o.file ?? '', o.fileIsUri === true);
  const given = uniq(arr(o.cves).map((c) => str(c).trim().toUpperCase()).filter(Boolean));
  // prose in a title/description may cite OTHER CVEs; when the scanner gave explicit ids those alone identify the finding
  const cves = o.package && given.length ? given : uniq([...given, ...ids(CVE_RE, `${o.title ?? ''} ${o.detail ?? ''}`)]);
  const ghsa = uniq([...(o.ghsa ?? []), ...ids(GHSA_RE, o.title)]);
  const secret = o.secret === true;
  return {
    ruleId: str(o.id || o.title).slice(0, 120), title: str(o.title || o.id || 'imported finding'), severity: o.severity ?? 'unknown', confidence: o.confidence ?? 'low',
    category: o.category ?? (o.package ? 'SUP-VULN-DEPS' : secret ? 'DAT-HARDCODED-SECRET' : null), kind: secret ? 'secret' : undefined,
    file: file ?? undefined, line: posInt(o.line), endLine: posInt(o.endLine), package: o.package && { ...o.package, manifest: undefined }, manifest: file ?? (o.package ? clean(asset || o.file, 300) : undefined), cve: cves, ghsa, cwe: o.cwe ?? [],
    snippet: secret ? '[REDACTED]' : o.snippet || `${o.title ?? o.id}|${asset}|${o.port ?? ''}|${o.line ?? ''}`, snippetHash: secret && o.snippet ? createHash('sha256').update(file || !asset ? String(o.snippet) : `${asset}\u0000${o.snippet}`).digest('hex') : undefined, message: o.detail || o.title, remediation: o.fix,
    imp: { originalId: clean(str(o.id), 200), originalSeverity: clean(str(o.osev ?? o.severity), 100), asset: clean(asset, 200), remediation: clean(o.fix, 300), cves, version: clean(str(o.package?.version ?? o.version), 80), auth: typeof o.auth === 'boolean' ? o.auth : clean(str(o.auth), 80) || undefined, evidence: secret ? '[REDACTED]' : clean(o.detail ?? o.snippet, 500), raw: clean(JSON.stringify({ id: o.id, title: o.title, sev: o.osev ?? o.severity, asset, port: o.port, file: o.file, detail: secret ? undefined : o.detail }), 2048) },
  };
}

// ---- format parsers: (parsedInput, w) -> raw[] ----
const P = {
  sarif(d) {
    const out = [];
    for (const run of objs(d.runs)) {
      const scanner = run.tool?.driver?.name ?? 'sarif';
      const ruleList = arr(run.tool?.driver?.rules); // original array: SARIF ruleIndex addresses it, so never filter/compact it
      const ruleAt = (i) => { const r = Number.isInteger(i) ? ruleList[i] : undefined; return r && typeof r === 'object' && !Array.isArray(r) ? r : undefined; };
      const rules = new Map(ruleList.filter((r) => r && typeof r === 'object').map((r) => [r.id, r]));
      for (const r of objs(run.results)) {
        if (r.kind && r.kind !== 'fail') continue; // pass/open/review/informational are not defects
        if (r.baselineState === 'absent') continue; // scanner says it is already fixed
        const rid = r.ruleId ?? r.rule?.id ?? ruleAt(r.ruleIndex ?? r.rule?.index)?.id;
        const rule = rules.get(rid) ?? ruleAt(r.ruleIndex ?? r.rule?.index) ?? {};
        const loc = r.locations?.[0]?.physicalLocation;
        const ss = r.properties?.['security-severity'] ?? rule.properties?.['security-severity'];
        out.push({ ...mk({ id: rid, title: rule.shortDescription?.text ?? r.message?.text ?? rid, asset: loc?.artifactLocation?.uri, severity: ss !== undefined ? sev(ss, 'cvss') : sev(r.level ?? rule.defaultConfiguration?.level ?? 'warning'), osev: r.level, file: loc?.artifactLocation?.uri, fileIsUri: true, line: loc?.region?.startLine, endLine: loc?.region?.endLine, detail: r.message?.text, snippet: loc?.region?.snippet?.text, cwe: arr(rule.properties?.tags).filter((t) => typeof t === 'string' && /^external\/cwe\/cwe-/i.test(t)).map((t) => t.split('/').pop().toUpperCase()) }), scanner });
      }
    }
    return out;
  },
  nessus(x) {
    const out = [];
    for (const h of walk(x, 'ReportHost')) {
      for (const it of kids(h, 'ReportItem')) {
        out.push({ ...mk({ id: it.attrs.pluginID, title: it.attrs.pluginName, severity: sev(it.attrs.severity), osev: it.attrs.severity, asset: h.attrs.name, port: it.attrs.port, cves: kids(it, 'cve').map((c) => c.text.trim().toUpperCase()), fix: txt(it, 'solution'), detail: txt(it, 'description') || txt(it, 'plugin_output') }), scanner: 'nessus' });
      }
    }
    return out;
  },
  burp(x) { return walk(x, 'issue').map((i) => ({ ...mk({ id: txt(i, 'type'), title: txt(i, 'name'), severity: sev(txt(i, 'severity')), osev: txt(i, 'severity'), asset: txt(i, 'host') + txt(i, 'path'), detail: txt(i, 'issueDetail') || txt(i, 'issueBackground'), fix: txt(i, 'remediationBackground'), confidence: { certain: 'high', firm: 'medium' }[txt(i, 'confidence').toLowerCase()] ?? 'low' }), scanner: 'burp' })); },
  // Burp Scanner "HTML report": BODH0 = issue type, BODH1 = per-URL instance; each block carries a summary_table.
  'burp-html'(t) {
    const out = [];
    // Bounded heading label (no rescan to the end of an unclosed span) and a streamed heading budget:
    // collect one heading past the budget so the last kept block ends at the next heading, then flag truncation.
    const heads = [];
    for (const h of String(t).matchAll(/<span class="BODH([01])" id="([\d.]+)">([^<]{0,500}(?:<(?!\/span>)[^<]{0,500}){0,20})<\/span>/g)) { heads.push(h); if (heads.length > BURP_HTML_MAX_HEADS) break; }
    if (heads.length > BURP_HTML_MAX_HEADS) out.truncated = true;
    let issue = '';
    for (let k = 0; k < Math.min(heads.length, BURP_HTML_MAX_HEADS); k++) {
      const h = heads[k];
      const body = t.slice(h.index + h[0].length, Math.min(heads[k + 1]?.index ?? t.length, h.index + h[0].length + 262144));
      const label = htmlText(h[3]).replace(/^[\d.]+\s*/, '');
      if (h[1] === '0') issue = label;
      const cell = (name) => htmlText(new RegExp(`<td>${name}:(?:&nbsp;|\\s)*</td>\\s*<td>([\\s\\S]*?)</td>`, 'i').exec(body)?.[1] ?? '');
      const severity = cell('Severity');
      if (!severity) continue; // a type heading whose instances follow as BODH1 blocks
      const section = (name) => htmlText(new RegExp(`<h2>${name}</h2>\\s*<span class="TEXT">([\\s\\S]{0,65536}?)</span>\\s*(?:<h2>|<br>|<div|$)`, 'i').exec(body)?.[1] ?? '');
      const conf = cell('Confidence').toLowerCase();
      out.push({ ...mk({ id: issue, title: issue, severity: sev(severity), osev: severity, category: burpCategory(issue), asset: cell('Host') + cell('Path'), detail: section('Issue detail') || section('Issue background'), fix: section('Issue remediation') || section('Remediation background'), confidence: { certain: 'high', firm: 'medium' }[conf] ?? 'low' }), scanner: 'burp' });
    }
    return out;
  },
  'zap-xml'(x) { return walk(x, 'alertitem').map((a) => ({ ...mk({ id: txt(a, 'pluginid'), title: txt(a, 'alert') || txt(a, 'name'), severity: sev(txt(a, 'riskcode')), osev: txt(a, 'riskdesc') || txt(a, 'riskcode'), asset: txt(walk(a, 'instance')[0] ?? a, 'uri'), detail: txt(a, 'desc'), fix: txt(a, 'solution'), cwe: txt(a, 'cweid') ? [`CWE-${txt(a, 'cweid')}`] : [] }), scanner: 'zap' })); },
  zap(d) {
    const out = [];
    for (const s of objs(d.site)) for (const a of objs(s.alerts)) out.push({ ...mk({ id: a.pluginid ?? a.alertRef, title: a.alert ?? a.name, severity: sev(a.riskcode ?? a.riskdesc), osev: a.riskdesc ?? a.riskcode, asset: a.instances?.[0]?.uri ?? s['@name'], detail: a.desc, fix: a.solution, cwe: a.cweid ? [`CWE-${a.cweid}`] : [] }), scanner: 'zap' });
    return out;
  },
  trivy(d) {
    const out = [];
    for (const r of objs(d.Results)) {
      for (const v of objs(r.Vulnerabilities)) out.push({ ...mk({ id: v.VulnerabilityID, title: v.Title ?? v.VulnerabilityID, severity: sev(v.Severity), osev: v.Severity, file: r.Target, asset: r.Target, cves: ids(CVE_RE, v.VulnerabilityID), ghsa: ids(GHSA_RE, v.VulnerabilityID), detail: v.Description, fix: v.FixedVersion ? `Upgrade to ${v.FixedVersion}` : '', package: { ecosystem: r.Type ?? 'unknown', name: v.PkgName, version: v.InstalledVersion, fixedIn: v.FixedVersion ? str(v.FixedVersion).split(/,\s*/) : [] } }), scanner: 'trivy' });
      for (const m of objs(r.Misconfigurations)) out.push({ ...mk({ id: m.ID ?? m.AVDID, title: m.Title, severity: sev(m.Severity), osev: m.Severity, file: r.Target, line: m.CauseMetadata?.StartLine, detail: m.Message, fix: m.Resolution, category: null }), scanner: 'trivy' });
      for (const s of objs(r.Secrets)) out.push({ ...mk({ id: s.RuleID, title: s.Title, severity: sev(s.Severity), osev: s.Severity, file: r.Target, line: s.StartLine, snippet: s.Match, secret: true }), scanner: 'trivy' });
    }
    return out;
  },
  osv(d) {
    const out = [];
    for (const r of objs(d.results)) for (const p of objs(r.packages)) for (const v of objs(p.vulnerabilities)) {
      const al = [v.id, ...arr(v.aliases)];
      out.push({ ...mk({ id: v.id, title: v.summary ?? v.id, severity: sev(v.database_specific?.severity ?? 'unknown'), osev: v.database_specific?.severity, file: r.source?.path, asset: r.source?.path, cves: ids(CVE_RE, al.join(' ')), ghsa: ids(GHSA_RE, al.join(' ')), detail: v.details, package: { ecosystem: p.package?.ecosystem ?? 'unknown', name: p.package?.name, version: p.package?.version, fixedIn: [] } }), scanner: 'osv-scanner' });
    }
    return out;
  },
  gitleaks(d) { return objs(d).map((g) => ({ ...mk({ id: g.RuleID, title: g.Description || g.RuleID, severity: 'high', osev: 'n/a', file: g.File, asset: g.File, line: g.StartLine, endLine: g.EndLine, snippet: g.Match || g.Secret, secret: true, detail: g.Description, confidence: 'medium' }), scanner: 'gitleaks' })); },
  snyk(d) {
    const out = [];
    for (const proj of objs(d)) for (const v of objs(proj.vulnerabilities)) {
      out.push({ ...mk({ id: v.id, title: v.title, severity: sev(v.severity), osev: v.severity, asset: proj.displayTargetFile ?? proj.path, file: proj.displayTargetFile, cves: arr(v.identifiers?.CVE), cwe: arr(v.identifiers?.CWE), detail: v.description, fix: arr(v.fixedIn).length ? `Upgrade to ${arr(v.fixedIn).join(', ')}` : '', package: { ecosystem: v.packageManager ?? proj.packageManager ?? 'unknown', name: v.packageName ?? v.name, version: v.version, fixedIn: arr(v.fixedIn) } }), scanner: 'snyk' });
    }
    return out;
  },
  // fixed issues stay in the export; importing them would report them as still open. WONTFIX/FALSE-POSITIVE are kept: not fixes.
  sonarqube(d) { return objs(d.issues).filter((i) => ![i.status, i.resolution, i.issueStatus].some((s) => s === 'CLOSED' || s === 'FIXED')).map((i) => ({ ...mk({ id: i.rule, title: i.message, severity: sev(i.severity), osev: i.severity, file: str(i.component).split(':').slice(1).join(':') || i.component, line: i.line ?? i.textRange?.startLine, detail: i.message }), scanner: 'sonarqube' })); },
  rapid7(x) {
    const defs = new Map(walk(x, 'vulnerability').map((v) => [v.attrs.id, v])); const out = [];
    for (const n of walk(x, 'node')) for (const t of walk(n, 'test')) {
      if (!/^vulnerable/i.test(t.attrs.status ?? '')) continue;
      const d = defs.get(t.attrs.id); const cv = walk(d ?? t, 'reference').filter((r) => /cve/i.test(r.attrs.source)).map((r) => r.text.trim().toUpperCase());
      out.push({ ...mk({ id: t.attrs.id, title: d?.attrs.title ?? t.attrs.id, severity: sev(d?.attrs.severity, 'nexpose'), osev: d?.attrs.severity, asset: n.attrs.address, cves: cv, detail: txt(walk(t, 'Paragraph')[0]), fix: txt(walk(d ?? t, 'solution')[0]) }), scanner: 'rapid7' });
    }
    return out;
  },
  tenable(d) {
    return objs(Array.isArray(d) ? d : d?.vulnerabilities ?? d?.response?.results ?? d?.findings).map((v) => { const p = v.plugin ?? v; const s = v.severity?.name ?? v.severity ?? p.risk_factor; return { ...mk({ id: p.id ?? v.pluginID ?? v.plugin_id, title: p.name ?? v.pluginName ?? v.plugin_name, severity: sev(s), osev: s, asset: v.asset?.ipv4 ?? v.asset?.hostname ?? v.ip ?? v.host, port: v.port?.port ?? v.port, cves: arr(p.cve ?? v.cve).map((c) => str(c).toUpperCase()), fix: p.solution ?? v.solution, detail: v.output ?? p.description ?? v.description }), scanner: 'tenable' }; });
  },
  fortify(x) { return walk(x, 'Vulnerability').map((v) => { const c = kid(v, 'ClassInfo'); const fp = kid(kid(v, 'AnalysisInfo'), 'Unified')?.children?.find((n) => n.name === 'Context')?.children?.find((n) => n.name === 'FunctionDeclarationSourceLocation')?.attrs; const sev0 = txt(c, 'DefaultSeverity'); return { ...mk({ id: txt(c, 'ClassID') || txt(c, 'Type'), title: [txt(c, 'Type'), txt(c, 'Subtype')].filter(Boolean).join(': '), severity: sev(+sev0 >= 4 ? 'high' : +sev0 >= 3 ? 'medium' : +sev0 > 0 ? 'low' : sev0), osev: sev0, file: fp?.path, line: Number(fp?.line) || undefined, asset: fp?.path, detail: txt(c, 'Kingdom') }), scanner: 'fortify' }; }); },
  checkmarx(d) {
    if (d && typeof d === 'object' && !Array.isArray(d.children)) { const rs = arr(d.scanResults ?? d.results ?? d.vulnerabilities); return rs.map((r) => ({ ...mk({ id: r.id ?? r.queryName ?? r.ruleId, title: r.queryName ?? r.name ?? r.description ?? r.id, severity: sev(r.severity), osev: r.severity, file: r.fileName ?? r.filename ?? r.nodes?.[0]?.fileName, line: Number(r.line ?? r.nodes?.[0]?.line) || undefined, asset: r.fileName ?? r.filename, cwe: r.cweId ? [`CWE-${r.cweId}`] : [], detail: r.description }), scanner: 'checkmarx' })); }
    return walk(d, 'Result').map((r) => ({ ...mk({ id: r.attrs.NodeId ?? r.attrs.DeepLink, title: r.attrs.Query ?? r.attrs.QueryName ?? r.attrs.name, severity: sev(r.attrs.Severity), osev: r.attrs.Severity, file: r.attrs.FileName, line: Number(r.attrs.Line) || undefined, asset: r.attrs.FileName }), scanner: 'checkmarx' }));
  },
  'pdf-text'(t) {
    const out = [];
    for (const l of String(t).split(/\r?\n/).slice(0, 20000)) {
      const cs = ids(CVE_RE, l); const sv = /\b(critical|high|medium|moderate|low|info(?:rmational)?)\b/i.exec(l)?.[1]; const hp = /\b((?:\d{1,3}\.){3}\d{1,3}|[a-z0-9.-]+\.[a-z]{2,})(?::|\s+port\s+)(\d{1,5})\b/i.exec(l);
      if (!cs.length && !(sv && hp)) continue;
      out.push({ ...mk({ id: cs[0], title: cs[0] ?? l.trim().slice(0, 120), severity: sev(sv ?? ''), osev: sv ?? '', cves: cs, asset: hp?.[1], port: hp?.[2], detail: l.trim().slice(0, 500), confidence: 'low' }), scanner: 'pdf-text' });
    }
    return out;
  },
  text(t) { return ids(CVE_RE, t).map((c) => ({ ...mk({ id: c, title: c, severity: 'unknown', cves: [c], asset: '' }), scanner: 'text' })); },
};

/** detectFormat(text) -> format id | null */
export function detectFormat(text) {
  const t = str(text).trimStart();
  if (!t) return null;
  if (t[0] === '<') {
    if (/<title>\s*Burp Scanner Report/i.test(t.slice(0, 4000))) return 'burp-html';
    const root = /<([A-Za-z_][\w.-]*)/.exec(t.replace(/^<\?[\s\S]*?\?>/, '').replace(/<!--[\s\S]*?-->/g, ''))?.[1];
    if (/^(NexposeReport|NexposeReport2)$/.test(root)) return 'rapid7';
    if (root === 'FVDL') return 'fortify';
    if (root === 'CxXMLResults') return 'checkmarx';
    return root === 'NessusClientData_v2' ? 'nessus' : root === 'issues' ? 'burp' : root === 'OWASPZAPReport' ? 'zap-xml' : null;
  }
  if (t[0] === '{' || t[0] === '[') {
    let d; try { d = JSON.parse(t); } catch { return null; }
    const o = Array.isArray(d) ? d[0] : d;
    if (Array.isArray(d) && !d.length) return null;
    if (o && typeof o === 'object') {
      if (arr(o.runs).length && o.version) return 'sarif';
      if ('Results' in o) return 'trivy';
      if (Array.isArray(o.results) && o.results.some((r) => 'packages' in r)) return 'osv';
      if ('RuleID' in o) return 'gitleaks';
      if (Array.isArray(o.issues) && (o.issues[0]?.rule !== undefined || o.paging)) return 'sonarqube';
      if (Array.isArray(o.vulnerabilities) && o.vulnerabilities.some((x) => x && (x.plugin_id != null || x.pluginID != null || x.plugin?.id != null))) return 'tenable';
      if ('vulnerabilities' in o && !('Results' in o)) return 'snyk';
      if (Array.isArray(o.site)) return 'zap';
    }
    return null;
  }
  const first = t.split(/\r?\n/).find((l) => l.includes(',')) ?? '';
  if (/(^|,|")QID("|,)/i.test(t.slice(0, 4000))) return 'qualys';
  if (first && /title|severity|cve|plugin|host/i.test(first)) return 'csv';
  return CVE_RE.test(t) ? (CVE_RE.lastIndex = 0, 'text') : null;
}

/**
 * importReport(text, {format='auto', root, now}) -> {format, reportId, findings, warnings}
 * Findings are normalized (status always 'suspected'), carry `imported:{scanner,format,reportId,originalId,
 * originalSeverity,asset,remediation,cves}`; evidence is redacted.
 */
export function importReport(text, { format = 'auto', now } = {}) {
  const warnings = [];
  try {
    if (typeof text !== 'string') return { format: null, reportId: null, findings: [], warnings: ['input is not text'] };
    if (Buffer.byteLength(text) > MAX_IMPORT_BYTES) return { format: null, reportId: null, findings: [], warnings: ['report exceeds 20 MiB cap'] };
    text = text.replace(/^﻿/, '');
    if (text.trimStart().startsWith('%PDF')) return { format: null, reportId: null, findings: [], warnings: ['extract text first (pdftotext) — binary PDF not parsed'] };
    const reportId = createHash('sha256').update(text).digest('hex');
    const fmt = format === 'auto' ? detectFormat(text) : format;
    if (!fmt || !FORMATS.includes(fmt)) return { format: null, reportId, findings: [], warnings: [`unrecognized or unsupported format${fmt ? `: ${clean(fmt, 40)}` : ''}`] };
    let raws;
    if (['qualys', 'csv', 'rapid7', 'tenable'].includes(fmt) && !/^\s*[<{[]/.test(text)) raws = fromCsv(text, fmt, warnings).map((r) => ({ ...r, scanner: fmt }));
    else if (fmt === 'pdf-text') raws = P['pdf-text'](text);
    else if (fmt === 'qualys' || fmt === 'csv') raws = fromCsv(text, fmt, warnings).map((r) => ({ ...r, scanner: fmt }));
    else if (fmt === 'text') raws = P.text(text);
    else if (fmt === 'burp-html') { raws = P['burp-html'](text); if (!endsWithHtmlClose(text)) warnings.push(CUT_OFF); if (raws.truncated) warnings.push(`report has more than ${BURP_HTML_MAX_HEADS} issue headings; only the first ${BURP_HTML_MAX_HEADS} were read (compare results are incomplete)`); }
    else if (['nessus', 'burp', 'zap-xml', 'rapid7', 'fortify'].includes(fmt) || (fmt === 'checkmarx' && text.trimStart()[0] === '<')) {
      const xml = parseXml(text); if (xml.truncated) warnings.push(CUT_OFF); raws = P[fmt](xml);
    }
    else raws = P[fmt](JSON.parse(text));
    if (raws.length > 50000) warnings.push(`report has ${raws.length} findings; only the first 50000 were imported (compare results are incomplete)`);
    raws = raws.slice(0, 50000).filter((r) => r && (r.title || r.ruleId));
    const providerId = `import:${fmt}`;
    const fs = normalize(raws.map((r) => ({ ...r, providerId, ruleset: r.scanner })), { imported: true, now });
    const findings = fs.map((f, i) => {
      const { imp, scanner } = raws[i];
      const { auth, version, raw: rw, evidence, ...rest } = imp;
      // external{} preserves the scanner's original verdict; correlate()/dedup never overwrite it
      return { ...f, status: 'suspected', origin: 'import', imported: { scanner, format: fmt, reportId, ...rest, version, auth }, external: { scanner, originalId: rest.originalId, originalSeverity: rest.originalSeverity, asset: rest.asset, cves: rest.cves, evidence, remediation: rest.remediation, raw: rw } };
    });
    return { format: fmt, reportId, findings, warnings };
  } catch (e) {
    return { format: null, reportId: null, findings: [], warnings: [`parse error: ${clean(e?.message, 120)}`] };
  }
}

const aliasSet = (f) => new Set([...arr(f.refs?.cve), ...arr(f.refs?.ghsa), ...arr(f.imported?.cves)].map((x) => str(x).toUpperCase()));
function related(a, b) {
  const x = aliasSet(a); const shared = [...aliasSet(b)].some((i) => x.has(i));
  if (shared) return !a.package || !b.package || a.package.name === b.package.name;
  const fa = a.location?.file;
  return !!fa && fa === b.location?.file && ((a.checkId && a.checkId === b.checkId) || (a.provenance?.[0]?.ruleId && a.provenance[0].ruleId === b.provenance?.[0]?.ruleId));
}
/** correlate(imported, internal) -> {imported, internal, links:[{imported, internal}]}; relatedFindings set on both sides. */
export function correlate(imported, internal) {
  const links = [];
  const im = arr(imported).map((a) => ({ ...a, relatedFindings: [...arr(a.relatedFindings)] }));
  const int = arr(internal).map((b) => ({ ...b, relatedFindings: [...arr(b.relatedFindings)] }));
  for (const a of im) for (const b of int) {
    if (!related(a, b)) continue;
    links.push({ imported: a.id, internal: b.id });
    if (!a.relatedFindings.includes(b.id)) a.relatedFindings.push(b.id);
    if (!b.relatedFindings.includes(a.id)) b.relatedFindings.push(a.id);
  }
  return { imported: im, internal: int, links };
}

/** compareImports(before, after, internal=[]) -> {closed, stillOpen, new, discrepancies}; stillOpen/new entries get discrepancy:true when UKit already fixed/verified the related internal finding. */
export function compareImports(before, after, internal = []) {
  const b = new Map(arr(before).map((f) => [f.fingerprint, f]));
  const a = new Map(arr(after).map((f) => [f.fingerprint, f]));
  const state = new Map(arr(internal).map((f) => [f.id, f.status]));
  const { imported } = correlate([...a.values()], internal);
  const prior = new Map([...b.values()].map((f) => [f.fingerprint, f]));
  const flag = (f) => {
    const hit = f.relatedFindings.find((id) => ['fixed', 'verified'].includes(state.get(id)));
    if (!hit) return f;
    const o = prior.get(f.fingerprint)?.imported ?? {}; const n = f.imported ?? {};
    const reason = !o.asset && !n.asset ? 'unknown' : o.asset && n.asset && o.asset !== n.asset ? 'scope-differs' : o.version && n.version && o.version !== n.version ? 'version-differs' : o.auth !== n.auth && (o.auth || n.auth) ? 'auth-differs' : o.originalSeverity && n.originalSeverity && o.originalSeverity !== n.originalSeverity ? 'policy-differs' : 'unknown';
    return { ...f, discrepancy: true, discrepancyWith: hit, discrepancyReason: reason };
  };
  const flagged = imported.map(flag);
  const stillOpen = flagged.filter((f) => b.has(f.fingerprint));
  const added = flagged.filter((f) => !b.has(f.fingerprint));
  return { closed: [...b.values()].filter((f) => !a.has(f.fingerprint)), stillOpen, new: added, discrepancies: [...stillOpen, ...added].filter((f) => f.discrepancy) };
}
