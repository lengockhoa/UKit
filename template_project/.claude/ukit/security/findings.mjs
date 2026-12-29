// findings.mjs — canonical finding schema `ukit.security.finding.v1`: fingerprints, normalize, dedupe,
// state merge, guarded triage, verify flow, priority, SARIF 2.1.0 and owner-friendly Markdown.
// Zero deps. All text leaving this module is redacted, control-stripped and length-capped.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { checkById } from './registry.mjs';
import { fixFor } from './fixes.mjs';
import { redactText } from '../runtime/mission/redact.mjs';

export const SCHEMA = 'ukit.security.finding.v1';
export const STATUSES = Object.freeze(['confirmed', 'suspected', 'false-positive', 'fixed', 'verified', 'accepted-risk', 'mitigated', 'not-tested', 'not-applicable', 'blocked', 'unknown']);
export const SEVERITIES = Object.freeze(['critical', 'high', 'medium', 'low', 'info', 'unknown']);
export const OPEN_STATUSES = Object.freeze(['confirmed', 'suspected', 'mitigated']);
export const CLASS_TITLES = Object.freeze({
  A: 'Class A — safe security-only fixes', B: 'Class B — compatibility-sensitive fixes',
  C: 'Class C — protected core / business logic (not patched; needs owner design)',
  D: 'Class D — non-security defects', E: 'Class E — unverified or unavailable coverage',
});
const REF_KEYS = ['cwe', 'cve', 'ghsa', 'owasp', 'asvs', 'wstg', 'api', 'llm'];
const SEV_W = { critical: 10, high: 7, medium: 4, low: 2, info: 1, unknown: 1 };
const CONF_W = { high: 1, medium: 0.7, low: 0.4 };

export const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
// eslint-disable-next-line no-control-regex
export const clean = (s, n = 300) => redactText(String(s ?? '')).text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '').slice(0, n);
const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const uniq = (a) => [...new Set(a)];
const nowIso = (ctx) => ctx?.now ?? new Date().toISOString();
const MAXR = { low: 1, medium: 2, high: 3 };

function kindOf(raw) {
  if (raw.package) return 'dependency';
  if (raw.kind === 'secret' || raw.category === 'DAT-HARDCODED-SECRET' || raw.category === 'DAT-GIT-HISTORY-LEAK') return 'secret';
  if (raw.kind === 'config') return 'config';
  return 'code';
}

/** Fingerprint without occurrence index context: caller supplies occ (index among identical snippets in file). */
export function fingerprint(raw, occ = 0) {
  const k = kindOf(raw);
  const fam = raw.category || raw.ruleId || '';
  const file = raw.file || '';
  const snip = norm(raw.snippet);
  if (k === 'dependency') {
    const p = raw.package;
    const pick = (x) => arr(x).map(String).sort()[0];
    const id = pick(raw.ghsa) || pick(raw.cve) || pick(raw.osv);
    return sha(['dep', p.ecosystem, p.name, raw.fingerprintVersion ?? p.version, id || raw.ruleId || '', raw.manifest || file].join('|'));
  }
  if (k === 'secret') return sha(['secret', fam, file, raw.snippetHash || (raw.secret ? sha(raw.secret) : clean(snip)), occ].join('|'));
  if (k === 'config') return sha(['cfg', raw.ruleId || fam, file, snip, occ].join('|'));
  return sha([fam, file, snip, occ].join('|'));
}

const refsOf = (raw) => {
  const c = raw.category ? checkById(raw.category) : null;
  const o = {};
  for (const k of REF_KEYS) o[k] = uniq([...arr(c?.refs?.[k]), ...arr(raw[k])].map((x) => clean(x, 120)));
  return o;
};

/** normalize(raw[], ctx) -> Finding[]; ctx {now, providerVersions:{id:ver}, imported, aiOrigin, component, root} */
export function normalize(raws, ctx = {}) {
  const seen = new Map();
  const out = [];
  for (const raw of arr(raws)) {
    if (!raw || typeof raw !== 'object') continue;
    const key = [raw.providerId || '', kindOf(raw), raw.category || raw.ruleId || '', raw.file || '', norm(raw.snippet), raw.snippetHash || ''].join('\u0000');
    const occ = seen.get(key) ?? 0;
    seen.set(key, occ + 1);
    const fp = fingerprint(raw, occ);
    const sev = SEVERITIES.includes(raw.severity) ? raw.severity : 'unknown';
    const conf = Object.hasOwn(CONF_W, raw.confidence) ? raw.confidence : 'low';
    const k = kindOf(raw);
    const origin = ctx.imported ? 'import' : ctx.aiOrigin || ['ai-review', 'semantic-review'].includes(raw.providerId) ? 'ai' : 'scanner';
    const exact = k === 'dependency' && raw.package?.version && conf === 'high';
    const status = origin === 'scanner' && ((k === 'secret' && conf === 'high') || exact) ? 'confirmed' : 'suspected';
    const at = nowIso(ctx);
    const chk = raw.category ? checkById(raw.category) : null;
    out.push({
      schema: SCHEMA, id: `SEC-${fp.slice(0, 12)}`, fingerprint: fp, kind: raw.nonSecurity ? 'non-security' : 'security', origin,
      category: chk?.domain ?? raw.category ?? null, checkId: raw.category ?? null, title: norm(clean(raw.title || chk?.title || raw.ruleId || 'finding', 200)),
      severity: sev, confidence: conf, status, refs: refsOf(raw), component: raw.component ?? ctx.component ? clean(raw.component ?? ctx.component, 200) : null,
      location: raw.file ? { file: String(raw.file), line: raw.line ?? null, endLine: raw.endLine ?? null } : null,
      package: raw.package ? { ecosystem: clean(raw.package.ecosystem, 40), name: clean(raw.package.name, 200), version: clean(raw.package.version, 80), fixedIn: arr(raw.package.fixedIn).map((x) => clean(x, 80)) } : null,
      provenance: [{ providerId: raw.providerId, providerVersion: ctx.providerVersions?.[raw.providerId] ?? null, ruleId: raw.ruleId != null ? clean(raw.ruleId, 200) : null, ruleset: raw.ruleset != null ? clean(raw.ruleset, 200) : null }],
      evidence: { snippet: clean(raw.snippet, 300), message: clean(raw.message, 500), snippetHash: raw.snippetHash || (raw.snippet ? sha(norm(raw.snippet)) : null) },
      affectedVersions: raw.affectedVersions != null ? clean(typeof raw.affectedVersions === 'string' ? raw.affectedVersions : JSON.stringify(raw.affectedVersions), 500) : null, exposure: raw.exposure ?? 'unknown', reachability: raw.reachability ?? 'unknown',
      kev: typeof raw.kev === 'boolean' ? raw.kev : null, ...(raw.cvss ? { cvss: clean(typeof raw.cvss === 'string' ? raw.cvss : JSON.stringify(raw.cvss), 200) } : {}),
      businessImpact: raw.businessImpact ? clean(raw.businessImpact, 500) : null, rootCause: raw.rootCause ? clean(raw.rootCause, 500) : null,
      // imported scanner text stays in imported/external.remediation; the UKit source-level recipe wins when one exists
      remediation: clean((origin === 'import' ? fixFor(raw.ruleId, raw.category) || raw.remediation : raw.remediation || fixFor(raw.ruleId, raw.category)) || (k === 'secret' ? 'Remove from source and rotate/revoke the credential.' : ''), 500),
      verification: arr(raw.verification).map((v) => clean(typeof v === 'string' ? v : JSON.stringify(v), 300)), firstSeen: at, lastSeen: at, relatedFindings: [], triage: null,
      originalClassification: { severity: sev, confidence: conf, status },
      history: [{ at, status, by: origin }],
    });
  }
  return out;
}

const mergeProv = (a, b) => {
  const m = new Map();
  for (const p of [...arr(a), ...arr(b)]) m.set(`${p.providerId}|${p.ruleId}`, p);
  return [...m.values()];
};

/** Merge findings with the same fingerprint: provenance union, confidence max (2 engines => >= medium). */
export function dedupe(findings) {
  const m = new Map();
  for (const f of arr(findings)) {
    const p = m.get(f.fingerprint);
    if (!p) { m.set(f.fingerprint, { ...f, provenance: [...f.provenance] }); continue; }
    const provenance = mergeProv(p.provenance, f.provenance);
    const engines = new Set(provenance.map((x) => x.providerId)).size;
    let confidence = (MAXR[f.confidence] ?? 0) > (MAXR[p.confidence] ?? 0) ? f.confidence : p.confidence;
    if (engines >= 2 && (MAXR[confidence] ?? 0) < MAXR.medium) confidence = 'medium';
    const sev = SEV_W[f.severity] > SEV_W[p.severity] ? f.severity : p.severity;
    m.set(f.fingerprint, { ...p, provenance, confidence, severity: sev, relatedFindings: uniq([...p.relatedFindings, ...f.relatedFindings]), refs: Object.fromEntries(REF_KEYS.map((k) => [k, uniq([...p.refs[k], ...f.refs[k]])])) });
  }
  return [...m.values()];
}

/** mergeState(prev, current, {scanScope:'full'|'changed', scannedFiles}) — keeps triage; unobserved open => fixed (never verified). */
export function mergeState(prev = [], current = [], { scanScope = 'full', scannedFiles = null, now, completedProviders = null } = {}) {
  const at = now ?? new Date().toISOString();
  const scanned = scannedFiles ? new Set(scannedFiles) : null;
  const pm = new Map(arr(prev).map((f) => [f.fingerprint, f]));
  const seen = new Set();
  const out = [];
  for (const c of arr(current)) {
    seen.add(c.fingerprint);
    const p = pm.get(c.fingerprint);
    if (!p) { out.push(c); continue; }
    const reopen = p.status === 'fixed' || p.status === 'verified';
    const status = reopen ? c.status : p.status;
    out.push({
      ...c, status, triage: p.triage, firstSeen: p.firstSeen, lastSeen: c.lastSeen, kind: p.kind, remediationClass: p.remediationClass,
      originalClassification: p.originalClassification ?? c.originalClassification, notAffected: p.notAffected,
      provenance: mergeProv(p.provenance, c.provenance), relatedFindings: uniq([...p.relatedFindings, ...c.relatedFindings]),
      history: reopen ? [...p.history, { at, status, by: 'rescan', note: 'reopened: observed again' }] : p.history,
    });
  }
  for (const p of pm.values()) {
    if (seen.has(p.fingerprint)) continue;
    const file = p.location?.file;
    const covered = scanScope === 'full' ? !scanned || !file || scanned.has(file) : !!(file && scanned?.has(file));
    const produced = !completedProviders || arr(p.provenance).some((x) => completedProviders.has(x.providerId));
    if (OPEN_STATUSES.includes(p.status) && covered && produced) out.push({ ...p, status: 'fixed', history: [...p.history, { at, status: 'fixed', by: 'rescan', note: 'not observed in scan' }] });
    else out.push(p);
  }
  return out;
}

const inside = (root, rel) => {
  if (!root || !rel || typeof rel !== 'string') return null;
  const abs = path.resolve(root, rel);
  const r = path.resolve(root);
  if (!(abs === r || abs.startsWith(r + path.sep))) return null;
  try { const rr = fs.realpathSync(r); const ra = fs.realpathSync(abs); return (ra === rr || ra.startsWith(rr + path.sep)) && fs.statSync(ra).isFile() ? abs : null; } catch { return null; }
};
// triage evidence is stored as a fixed, cleaned shape (never an arbitrary object that may carry secrets)
const safeEv = (e) => Object.fromEntries(['kind', 'path', 'source', 'detail', 'ref'].filter((k) => e[k] != null).map((k) => [k, clean(typeof e[k] === 'string' ? e[k] : JSON.stringify(e[k]), 300)]));
const CAP = 8 * 1024 * 1024;
const fail = (error) => ({ ok: false, error, findings: null, finding: null });
const ROT = /rotat|revok/i;
const NOT_CRED = /not (a |an )?(real |live |valid )?(credential|secret|key|token|password)|placeholder|example|dummy|fixture|sample|fake/i;

function evidenceOk(f, ev, root) {
  if (!ev || typeof ev !== 'object') return 'evidence-required';
  const aiOrImport = f.origin === 'ai' || f.origin === 'import';
  if (ev.kind === 'repro-test') {
    const abs = inside(root, ev.path);
    if (!abs) return 'repro-test-missing';
    // the receipt must be about this finding: the test names its id, fingerprint or check id
    try { const st = fs.statSync(abs); const t = st.size <= CAP ? fs.readFileSync(abs, 'utf8') : ''; return [f.id, f.fingerprint?.slice(0, 12), f.checkId].some((k) => k && t.includes(k)) ? null : 'repro-test-unrelated'; } catch { return 'repro-test-missing'; }
  }
  if (ev.kind === 'location' && !aiOrImport) {
    const abs = inside(root, f.location?.file);
    if (!abs || !f.location.line || !f.evidence.snippetHash) return 'location-unverifiable';
    try {
      if (fs.statSync(abs).size > CAP) return 'location-unverifiable';
      const line = fs.readFileSync(abs, 'utf8').split(/\r?\n/)[f.location.line - 1];
      return line != null && (sha(norm(line)) === f.evidence.snippetHash || line.split(/[\s"'=:,;]+/).some((t) => sha(t) === f.evidence.snippetHash)) ? null : 'location-snippet-mismatch';
    } catch { return 'location-unverifiable'; }
  }
  return aiOrImport ? 'repro-test-required' : 'evidence-kind-invalid';
}

/** triage(findings, id, toStatus, {by, note, evidence, root, at}) -> {ok, error?, findings, finding} (pure; never mutates). */
export function triage(findings, id, toStatus, { by = 'agent', note = '', evidence = null, root = null, at } = {}) {
  const list = arr(findings);
  const f = list.find((x) => x.id === id || x.fingerprint === id);
  if (!f) return fail('not-found');
  if (!STATUSES.includes(toStatus)) return fail('invalid-status');
  if (toStatus === 'verified') return fail('verified-only-via-verify-flow');
  const n = norm(note);
  const secret = f.checkId === 'DAT-HARDCODED-SECRET' || f.checkId === 'DAT-GIT-HISTORY-LEAK';
  let extra = {};
  if (toStatus === 'confirmed') { const e = evidenceOk(f, evidence, root); if (e) return fail(e); }
  if (['false-positive', 'accepted-risk', 'mitigated'].includes(toStatus)) {
    if (!n) return fail('note-required');
    if (toStatus === 'false-positive' && secret && !NOT_CRED.test(n)) return fail('secret-false-positive-needs-not-a-credential-reason');
    // strict closure needs checkable evidence: a repro test that exists, never an arbitrary JSON object
    if (toStatus === 'false-positive' && evidence) { if (evidence.kind !== 'repro-test') return fail('false-positive-evidence-must-be-repro-test'); const e = evidenceOk(f, evidence, root); if (e) return fail(e); }
    if (toStatus === 'accepted-risk' && f.severity === 'critical' && by !== 'owner') return fail('critical-accepted-risk-requires-owner');
  }
  if (toStatus === 'not-applicable') {
    if (!evidence || typeof evidence !== 'object' || !n) return fail('evidence-and-note-required');
    extra = { notAffected: { source: clean(evidence.source ?? 'triage', 80), justification: clean(n, 300), evidence: evidence.detail != null ? clean(typeof evidence.detail === 'string' ? evidence.detail : JSON.stringify(evidence.detail), 300) : safeEv(evidence) } };
  }
  if (toStatus === 'fixed' && secret && !ROT.test(f.remediation)) extra.remediation = `${f.remediation} Rotation/revocation required (not verifiable by UKit).`.trim();
  const t = at ?? new Date().toISOString();
  const next = { ...f, ...extra, status: toStatus, triage: { by, note: clean(n, 500), at: t, ...(evidence ? { evidence: { ...safeEv(evidence), ...(evidence.kind === 'repro-test' ? { ref: f.id } : {}) } } : {}) }, history: [...f.history, { at: t, status: toStatus, by, ...(n ? { note: clean(n, 200) } : {}) }] };
  return { ok: true, findings: list.map((x) => (x === f ? next : x)), finding: next };
}

/**
 * verify(findings, id, {rescanFingerprints:Set|array, providerCovers:bool, testExit?:number, by}) — the ONLY path to 'verified'.
 * absent + covering provider + (test exit 0 if run) => verified; present => confirmed; otherwise stays 'fixed' with reason.
 */
export function verify(findings, id, { rescanFingerprints = [], providerCovers = false, testExit, by = 'verify', at } = {}) {
  const list = arr(findings);
  const f = list.find((x) => x.id === id || x.fingerprint === id);
  if (!f) return fail('not-found');
  // never overwrite an owner/triage decision; open findings (confirmed/suspected) remain verifiable after a batch fix
  if (['false-positive', 'accepted-risk', 'not-applicable', 'mitigated'].includes(f.status)) return fail('not-fixed');
  const present = new Set(rescanFingerprints).has(f.fingerprint);
  let status; let reason;
  if (present) { status = 'confirmed'; reason = 'still present after fix'; }
  else if (f.origin === 'import') { status = 'fixed'; reason = 'external finding: needs independent reassessment (import compare with an after-report)'; }
  else if (!providerCovers) { status = 'fixed'; reason = 'no covering provider completed; not verified'; }
  else if (testExit !== undefined && testExit !== 0) { status = 'fixed'; reason = 'regression test failed'; }
  else { status = 'verified'; reason = 'absent on re-scan'; }
  const next = { ...f, status, history: [...f.history, { at: at ?? new Date().toISOString(), status, by, note: reason }] };
  return { ok: status === 'verified', reason, findings: list.map((x) => (x === f ? next : x)), finding: next };
}

/** priority 0-100. Prioritization aid only — never a CVSS (cvss is copied verbatim when a provider supplied it). */
export function priority(f) {
  const s = (SEV_W[f.severity] ?? 1) * (CONF_W[f.confidence] ?? 0.4) * (f.kev === true ? 2 : 1) * (f.exposure === 'internet' ? 1.5 : 1) * (f.reachability === 'unreachable' ? 0.5 : 1);
  return Math.min(100, Math.round((s / 30) * 100));
}

const LEVEL = { critical: 'error', high: 'error', medium: 'warning', low: 'note', info: 'note', unknown: 'warning' };
export function toSarif(findings, { tool = 'ukit-security', version } = {}) {
  const runs = new Map();
  for (const f of arr(findings)) {
    const pid = f.provenance?.[0]?.providerId || tool;
    if (!runs.has(pid)) runs.set(pid, { rules: new Map(), results: [], ver: f.provenance?.[0]?.providerVersion });
    const r = runs.get(pid);
    const ruleId = f.provenance?.[0]?.ruleId || f.checkId || 'ukit.finding';
    if (!r.rules.has(ruleId)) r.rules.set(ruleId, { id: ruleId, shortDescription: { text: f.title } });
    const safe = f.location?.file && !path.isAbsolute(f.location.file) && !f.location.file.split(/[\\/]/).includes('..');
    r.results.push({
      ruleId, level: LEVEL[f.severity] ?? 'warning', message: { text: clean(f.evidence?.message || f.title, 500) },
      ...(safe ? { locations: [{ physicalLocation: { artifactLocation: { uri: f.location.file.replace(/\\/g, '/') }, ...(f.location.line ? { region: { startLine: f.location.line, ...(f.location.endLine ? { endLine: f.location.endLine } : {}) } } : {}) } }] } : {}),
      partialFingerprints: { 'ukitFingerprint/v1': f.fingerprint },
      properties: { ukitId: f.id, status: f.status, severity: f.severity, confidence: f.confidence, priority: priority(f) },
    });
  }
  if (!runs.size) runs.set(tool, { rules: new Map(), results: [], ver: version });
  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json', version: '2.1.0',
    runs: [...runs].map(([name, r]) => ({ tool: { driver: { name, ...((r.ver || version) ? { version: r.ver || version } : {}), rules: [...r.rules.values()] } }, results: r.results })),
  };
}

const codeSpan = (v) => `\`${String(v ?? '').replace(/`/g, "'").replace(/[\r\n]+/g, ' ')}\``;
const row = (f) => {
  const loc = f.location ? ` ${codeSpan(`${norm(f.location.file)}${f.location.line ? `:${f.location.line}` : ''}`)}` : f.package ? ` ${codeSpan(`${norm(f.package.name)}@${norm(f.package.version)}`)}` : '';
  const rot = f.status === 'fixed' && /secret|DAT-/.test(f.checkId ?? '') ? ' — rotation required (not verifiable by UKit)' : '';
  return `- **${f.severity}** [${f.status}] ${norm(clean(f.title, 160))}${loc} (${f.id}, priority ${priority(f)})${f.evidence?.message ? `\n  - ${norm(clean(f.evidence.message, 200))}` : ''}${f.remediation ? `\n  - Fix: ${norm(clean(f.remediation, 500))}` : ''}${rot}`;
};

/** toMarkdown({findings, coverage?, title?, limitations?}|Finding[]) — owner-language report. */
export function toMarkdown(report) {
  const rep = Array.isArray(report) ? { findings: report } : report ?? {};
  const all = arr(rep.findings);
  const sec = all.filter((f) => f.kind !== 'non-security');
  const non = all.filter((f) => f.kind === 'non-security');
  const open = sec.filter((f) => OPEN_STATUSES.includes(f.status));
  const L = [`# ${clean(rep.title || 'Security assessment', 120)}`, '', '## What this means', '',
    open.length ? `${open.length} open security finding(s) need attention (${sec.filter((f) => f.status === 'confirmed').length} confirmed, ${sec.filter((f) => f.status === 'suspected').length} suspected). Suspected means a tool or reviewer flagged it but it is not yet proven.` : 'No open confirmed or suspected security findings in the recorded state. This is not proof the system is secure.'];
  if (sec.some((f) => f.remediationClass)) {
    for (const c of ['A', 'B', 'C', 'D', 'E']) {
      const g = sec.filter((f) => f.remediationClass === c);
      if (g.length) L.push('', `## ${CLASS_TITLES[c]}`, '', ...g.map(row));
    }
    const rest = sec.filter((f) => !f.remediationClass);
    if (rest.length) L.push('', '## Unclassified', '', ...rest.map(row));
  } else if (sec.length) {
    L.push('', '## Findings', '', ...[...sec].sort((a, b) => priority(b) - priority(a)).map(row));
  }
  if (non.length) L.push('', '## NON_SECURITY_FINDINGS — NOT MODIFIED', '', 'Reported for the owner; UKit security work does not change these.', '', ...non.map(row));
  const gaps = arr(rep.coverage).filter((c) => ['not-tested', 'blocked', 'pending-ai-review'].includes(c.status));
  if (gaps.length) L.push('', '## Coverage gaps', '', ...gaps.map((c) => `- ${c.id}: ${c.status}${c.reason ? ` (${clean(c.reason, 120)})` : ''}`));
  L.push('', '## Limits', '', ...(arr(rep.limitations).map((x) => `- ${clean(x, 200)}`)), '- Mapping to OWASP/CWE is coverage guidance, not a compliance claim. A clean scan does not prove absence of vulnerabilities.');
  return L.join('\n');
}

const SEM = (f) => f.origin === 'ai' && arr(f.provenance).some((p) => p.providerId === 'semantic-review' || p.providerId === 'ai-review');
/** Scanner vs semantic review -> {list, count}. Pure; never changes status (corroboration is not confirmation, neither side auto-wins). */
export function annotateAgreement(findings, reviewed = []) {
  const list = arr(findings); const rv = new Set(arr(reviewed)); const tag = new Map();
  const sec = list.filter((f) => f.kind !== 'non-security' && f.location?.file);
  const scan = sec.filter((f) => f.origin === 'scanner'); const sem = sec.filter(SEM);
  const near = (a, b) => a.location.file === b.location.file && ((a.checkId && a.checkId === b.checkId) || (a.location.line != null && b.location.line != null && Math.abs(a.location.line - b.location.line) <= 3));
  const hit = new Set();
  for (const s of sem) {
    const m = scan.filter((c) => near(s, c));
    if (m.length) { tag.set(s, { agreement: 'corroborated', corroboratedBy: m.map((c) => c.id) }); for (const c of m) { hit.add(c); tag.set(c, { agreement: 'corroborated' }); } } else tag.set(s, { disagreement: 'semantic-only' });
  }
  for (const c of scan) if (!hit.has(c) && c.checkId && rv.has(c.checkId)) tag.set(c, { disagreement: 'scanner-only' });
  return { list: list.map((f) => (tag.has(f) ? { ...f, ...tag.get(f) } : f)), count: [...tag.values()].filter((t) => t.disagreement).length };
}
