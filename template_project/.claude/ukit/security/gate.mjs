// gate.mjs — STRICT security gate. Evaluates recorded evidence; never claims absolute security.
// Closure statuses only: FIXED_AND_VERIFIED, NOT_AFFECTED_WITH_EVIDENCE, FALSE_POSITIVE_WITH_EVIDENCE.
// accepted-risk / mitigated / deferred / exception stay OPEN in strict. FAIL wins over INCOMPLETE.
export const OUTCOMES = Object.freeze(['ASSESSMENT_COMPLETE', 'REMEDIATION_BATCH_COMPLETE', 'SECURITY_PASS', 'SECURITY_FAIL', 'SECURITY_INCOMPLETE', 'WAITING_FOR_OWNER_AUTHORIZATION', 'PRODUCTION_VERIFICATION_PENDING']);
export const DIMENSIONS = Object.freeze(['intel-freshness', 'inventory', 'source', 'deps', 'runtime', 'native', 'os', 'container', 'infra', 'external-reconciliation', 'protected-core-integrity', 'business-logic-preservation', 'feature-integrity', 'api-contract-compatibility', 'integration-compatibility', 'functional-regression', 'security-regression', 'deployment']);
// Product Integrity dimensions (CORE_INTEGRITY ... SECURITY_REGRESSION); 'n/a' (no batch) is not a failure.
const INTEGRITY = Object.freeze({ CORE_INTEGRITY: 'protected-core-integrity', BUSINESS_LOGIC_PRESERVATION: 'business-logic-preservation', FEATURE_INTEGRITY: 'feature-integrity', API_CONTRACT_COMPATIBILITY: 'api-contract-compatibility', INTEGRATION_COMPATIBILITY: 'integration-compatibility', FUNCTIONAL_REGRESSION: 'functional-regression', SECURITY_REGRESSION: 'security-regression' });
const BIND_KEYS = ['projectId', 'taskId', 'artifactId', 'gitHead', 'dirtyHash', 'scope', 'providerVersions', 'intelSnapshotId', 'registryVersion'];
const RANK = { critical: 5, high: 4, medium: 3, low: 2, info: 1, unknown: 0 };
const arr = (x) => (Array.isArray(x) ? x : x == null ? [] : [x]);
const has = (o) => o && typeof o === 'object' && Object.keys(o).length > 0;
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Closure class of a finding, or null when it is still open for the profile. */
export function closureOf(f, profile = 'strict') {
  if (f.status === 'verified') return 'FIXED_AND_VERIFIED';
  if (f.status === 'not-applicable' && has(f.notAffected?.evidence ?? f.notAffected) && f.notAffected?.justification) return 'NOT_AFFECTED_WITH_EVIDENCE';
  if (f.status === 'false-positive' && f.triage?.evidence?.kind === 'repro-test' && f.triage.evidence.path && f.triage.evidence.ref === f.id && f.triage?.note) return 'FALSE_POSITIVE_WITH_EVIDENCE';
  if (profile === 'standard' && (f.status === 'false-positive' || f.status === 'accepted-risk') && f.triage?.note) return f.status === 'accepted-risk' ? 'ACCEPTED_RISK' : 'FALSE_POSITIVE_WITH_EVIDENCE';
  return null;
}

function layerOf(f) {
  const c = f.checkId ?? '';
  if (f.package) return /^(deb|apk|rpm|alpine|debian|ubuntu)/i.test(f.package.ecosystem ?? '') ? 'os' : 'deps';
  if (/^SUP-(VULN|KEV|EOL|INTEGRITY|LIFECYCLE)/.test(c) || c === 'AI-SUPPLY-CHAIN') return 'deps';
  if (c === 'SUP-DOCKERFILE') return 'container';
  if (/^SUP-/.test(c)) return 'infra';
  return 'source';
}

/**
 * evaluateGate({findings, coverage, intelSnapshot, inventory, batches, providers, profile, evidenceBinding, current, mode})
 * -> {outcome, profile, dimensions{name:'pass'|'fail'|'incomplete'|'pending'|'n/a'}, reasons[], openFindings[], closure{...counts}, stale}
 */
export function evaluateGate({ findings = [], coverage = [], intelSnapshot = null, inventory = null, batches = [], providers = [], profile = 'strict', evidenceBinding = null, current = null, mode = 'gate' } = {}) {
  const strict = profile !== 'standard';
  const fail = []; const inc = [];
  const dim = Object.fromEntries(DIMENSIONS.map((d) => [d, 'pass']));
  if (!arr(batches).length) for (const d of Object.values(INTEGRITY)) dim[d] = 'n/a';
  const mark = (d, v) => { if (dim[d] !== 'fail') dim[d] = v; };
  const closure = { FIXED_AND_VERIFIED: 0, NOT_AFFECTED_WITH_EVIDENCE: 0, FALSE_POSITIVE_WITH_EVIDENCE: 0, ACCEPTED_RISK: 0, open: 0, unverifiedFixes: 0, nonSecurity: 0 };
  const open = [];

  for (const f of arr(findings)) {
    if (f.kind === 'non-security') { closure.nonSecurity++; continue; }
    // an imported (corporate) finding closes only through independent reassessment, never internal triage alone
    const c = f.imported && !f.reassessed && f.status !== 'verified' ? null : closureOf(f, profile);
    const layer = f.imported ? 'external-reconciliation' : layerOf(f);
    // anti-artificial-PASS: severity downgraded without evidence
    const o = f.originalClassification?.severity;
    if (o && (RANK[f.severity] ?? 0) < (RANK[o] ?? 0) && !has(f.triage?.evidence)) {
      fail.push(`severity-downgrade-without-evidence: ${f.id} ${o}->${f.severity}`); mark('source', 'fail');
    }
    if (c) { closure[c]++; continue; }
    if (f.status === 'fixed') { closure.unverifiedFixes++; inc.push(`fix-not-verified: ${f.id}`); mark(layer, 'incomplete'); continue; }
    if (['not-tested', 'blocked', 'unknown'].includes(f.status)) { inc.push(`${f.status}: ${f.id}`); mark(layer, 'incomplete'); continue; }
    if (f.status === 'not-applicable') { inc.push(`not-applicable-without-evidence: ${f.id}`); mark(layer, 'incomplete'); continue; }
    const blocking = strict || f.status === 'confirmed' || (RANK[f.severity] ?? 0) >= RANK.medium || f.severity === 'unknown';
    if (!blocking) continue; // standard: low/info suspected do not block
    closure.open++; open.push(f); mark(layer, 'fail');
    if (f.discrepancy) mark('external-reconciliation', 'fail');
    fail.push(`open-${f.status}: ${f.id} (${f.severity})${f.status === 'accepted-risk' ? ' accepted-risk is not closure' : f.status === 'mitigated' ? ' TEMPORARY_MITIGATION' : ''}`);
  }

  // strict gate requires the evidence itself, not just the absence of bad news (direct callers too)
  if (mode === 'gate' && strict) {
    if (!arr(coverage).length) { inc.push('coverage-missing'); mark('source', 'incomplete'); }
    if (!arr(providers).length) { inc.push('providers-missing'); mark('source', 'incomplete'); }
  }
  for (const c of arr(coverage)) {
    if (c.status === 'not-applicable' || c.status === 'tested' || c.status === 'ai-reviewed' || c.status === 'planned' && c.done) continue;
    if (c.required === false) continue;
    inc.push(`coverage-${c.status}: ${c.id}${c.reason ? ` (${c.reason})` : ''}`);
    mark(/^SUP-DOCKER/.test(c.id) ? 'container' : /^SUP-/.test(c.id) ? (c.by?.includes('deps') ? 'deps' : 'infra') : c.by?.includes('runtime') && !c.by?.includes('sast') ? 'runtime' : 'source', 'incomplete');
  }
  for (const p of arr(providers)) {
    if (!['ok', 'completed', 'cache-hit'].includes(p.status)) { inc.push(`provider-failed: ${p.id} (${p.status})`); mark(p.layer && dim[p.layer] ? p.layer : 'source', 'incomplete'); }
  }

  if (!intelSnapshot) { inc.push('intel-missing'); mark('intel-freshness', 'incomplete'); }
  else {
    const bad = arr(intelSnapshot.sources).filter((s) => !s.ok || s.fresh === false);
    if (intelSnapshot.complete !== true || bad.length) { inc.push(`intel-stale-or-incomplete${bad.length ? `: ${bad.map((s) => s.name).join(',')}` : ''}`); mark('intel-freshness', 'incomplete'); }
  }

  if (!inventory) { inc.push('inventory-missing'); mark('inventory', 'incomplete'); }
  else for (const g of arr(inventory.gaps)) {
    if (g.required === false) continue;
    inc.push(`inventory-gap: ${g.id ?? g.kind ?? 'unknown'}`);
    mark('inventory', 'incomplete');
    if (g.layer && dim[g.layer]) mark(g.layer, 'incomplete');
    if (/deployed-unknown/.test(g.id ?? '')) dim.deployment = 'pending';
  }

  let waiting = false;
  for (const b of arr(batches)) {
    const v = b.validation;
    if (v && v.ok === false) {
      const t = arr(v.violations).map((x) => (typeof x === 'string' ? x : x.kind ?? x.type ?? '')).join(' ');
      if (/protect|schema|migration|lock|signature|outside/.test(t) || !t) mark('protected-core-integrity', 'fail');
      if (/business|signature/.test(t)) mark('business-logic-preservation', 'fail');
      if (/feature-removed|endpoint-removed|feature-disabled/.test(t)) mark('feature-integrity', 'fail');
      if (/signature|endpoint-removed/.test(t)) mark('api-contract-compatibility', 'fail');
      if (/integration-removed|undeclared-dep/.test(t)) mark('integration-compatibility', 'fail');
      if (/suppress|ignore|nosec|(?<!feature-)disable/.test(t)) fail.push(`rule-suppression-added: ${b.id}`);
      if (/test/.test(t)) fail.push(`tests-removed: ${b.id}`);
      fail.push(`batch-validation-failed: ${b.id}`);
    }
    if (b.regression?.functional === false) { mark('functional-regression', 'fail'); fail.push(`functional-regression: ${b.id}`); }
    if (b.regression?.security === false) { mark('security-regression', 'fail'); fail.push(`security-regression: ${b.id}`); }
    if (b.verify && b.verify.ok === false) inc.push(`batch-verify-failed: ${b.id}`);
    if (b.verify?.functionalOk === false) { mark('functional-regression', 'fail'); fail.push(`functional-regression: ${b.id}`); }
    else if (b.verify && b.verify.functionalOk == null) { mark('functional-regression', 'incomplete'); inc.push(`functional-evidence-missing: ${b.id}`); }
    if (b.status === 'awaiting-approval') waiting = true;
  }

  // evidence binding + anti-artificial-PASS counters
  let stale = false;
  if (!evidenceBinding || !current) { inc.push('evidence-binding-missing'); stale = true; }
  else {
    const absent = ['gitHead', 'dirtyHash', 'scope', 'providerVersions', 'intelSnapshotId', 'registryVersion'].filter((k) => evidenceBinding[k] == null);
    if (absent.length) { stale = true; inc.push(`evidence-binding-incomplete: ${absent.join(',')}`); }
    const diff = BIND_KEYS.filter((k) => !same(evidenceBinding[k], current[k]));
    if (diff.length) { stale = true; inc.push(`evidence-stale: ${diff.join(',')} changed`); }
    const base = evidenceBinding.baseline ?? {};
    if (Number.isFinite(base.ignoreRuleCount) && Number.isFinite(current.ignoreRuleCount) && current.ignoreRuleCount > base.ignoreRuleCount) { fail.push('ignore-or-rule-disable-growth since baseline'); mark('source', 'fail'); }
    if (Number.isFinite(base.testCount) && Number.isFinite(current.testCount) && current.testCount < base.testCount) { fail.push('tests-removed since baseline'); mark('functional-regression', 'fail'); }
  }

  if (dim.deployment === 'pass' && !current?.deployedVerified) dim.deployment = 'pending'; // repo PASS never equals production PASS
  const reasons = [...fail, ...inc];
  let outcome;
  if (fail.length) outcome = 'SECURITY_FAIL';
  else if (inc.length) outcome = 'SECURITY_INCOMPLETE';
  else if (waiting) outcome = 'WAITING_FOR_OWNER_AUTHORIZATION';
  else if (mode === 'assessment') outcome = 'ASSESSMENT_COMPLETE';
  else if (mode === 'batch') outcome = 'REMEDIATION_BATCH_COMPLETE';
  else if (dim.deployment === 'pending' && current?.requireProduction) outcome = 'PRODUCTION_VERIFICATION_PENDING';
  else outcome = 'SECURITY_PASS';
  if (outcome === 'SECURITY_PASS') reasons.push('repository evidence only; not a claim of absolute security or production state');
  const imp = arr(findings).filter((f) => f.imported);
  // corporate closure needs an independent after-report (`import compare`); a UKit rescan or triage never closes a corporate finding
  const corporate = !imp.length ? 'not-evaluated' : imp.every((f) => f.reassessed?.by === 'after-report') ? 'reconciled' : 'pending';
  const integrity = Object.fromEntries(Object.entries(INTEGRITY).map(([k, d]) => [`${k}_PASS`, dim[d] === 'pass' || dim[d] === 'n/a']));
  return { outcome, profile: strict ? 'strict' : 'standard', dimensions: dim, integrity, corporate, reasons, openFindings: open, closure, stale };
}
