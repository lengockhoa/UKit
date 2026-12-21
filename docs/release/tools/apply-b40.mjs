// usage: node apply-b40.mjs <worktree> "<auditedBy text>" [--published-version <ver>] [--audit-file <path>]
// Closes batch-40 items whose test an independent read-only audit ACCEPTED. 8 lanes × 20 rows
// (lane1 V5-16 report · lane2 V5-17 report · lane3 V5-14+V5-15 report mixed · lane4 V5-01 report
// · lane5 V5-13 measure · lane6 V5-12 measure · lane7 V5-18 measure (native prebuilds/bench) ·
// lane8 V5-11+V5-19 installed-consumer/live-registry rows closed against the REAL published
// build). Audit shape (audit-b40.json): {lanes:{<lane>:{accepted,acceptedItems,rejected,keepPartialNotes,fixVerdict}}}
// — keepPartialNotes keyed {item,agree,note}. Verdict gate: /^APPROVED\b/ or 'accepted'. Every row
// textSha is checked against the ledger row's textSha (verify-plan-b40.mjs already validated it at
// build time; re-checked here before flipping). Accepted refs are validated (file exists + parsed
// it() title present in that file); helper-built refs (`…:it(title('NNN', …) [helper-built, SENTENCES
// byte-checked…]` / `…:it(rowTitle('V5-XX:NNN', …) [helper-built, SENTENCES byte-checked…]`) are
// validated by exactly-one it(title('NNN', / it(rowTitle('V5-XX:NNN', call in that file (the
// helper SENTENCES byte-equality was enforced by the pool build at build time); refs authored as
// `tests/...test.js:<title>` are normalized mechanically to `test:<file>#<title>`, bare repo
// paths that exist become `file:` refs. Per-lane accepted-set membership equality
// (map-resolved === auditor-listed). B40-specific: the LIVE rows are exactly lane 8 (V5-11 + V5-19
// — dynamic rule, enforced at apply: no other lane may hold V5-11/V5-19 rows and lane 8 may hold
// nothing else): they assert against the real published candidate and may only be accepted with
// --published-version <ver>; the version is stamped into those entries' basis (the recorded live
// registry candidate — npm latest, currently ≥ 5.2.81).
// Writes docs/release/evidence/v5-batch40-closures.json and flips the ledger: accepted → status
// done + evidence refs; keep-partial/rejected → updated gap text + doc ref.
// Port of apply-b39.mjs (same structural fixes: bare-array-safe rows, per-lane membership
// equality, serializeRow ledger writes; added live-lane workstream guard).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
const wt = process.argv[2];
const auditedBy = process.argv[3];
if (!auditedBy || !wt) { console.error('usage: node apply-b40.mjs <worktree> "<auditedBy text>" [--published-version <ver>] [--audit-file <path>]'); process.exit(2); }
const B = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b40/';
const flags = { publishedVersion: null, auditFile: null };
for (let i = 4; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === '--published-version') flags.publishedVersion = process.argv[++i];
  else if (a === '--audit-file') flags.auditFile = process.argv[++i];
  else { console.error(`apply-b40: unknown argument ${a}`); process.exit(2); }
}
const J = (f) => JSON.parse(readFileSync(f, 'utf8'));
const LANE_MAPS = [['lane1', 'lane1-rows.json'], ['lane2', 'lane2-rows.json'], ['lane3', 'lane3-rows.json'], ['lane4', 'lane4-rows.json'], ['lane5', 'lane5-rows.json'], ['lane6', 'lane6-rows.json'], ['lane7', 'lane7-rows.json'], ['lane8', 'lane8-rows.json']];
// b40 POST-PUBLISH family: the LIVE lane — every lane-8 row asserts the real published candidate
const isPubGated = (lane) => lane === 'lane8';
const LIVE_ROWS = new Set(['V5-11', 'V5-19']);
const EVC = 'docs/release/evidence/v5-batch40-closures.json';
const EXPECTED = 160; // 8 lanes × 20 (b40 pool total)
const problems = [];
const srcCache = new Map();
const escapeRe = (s) => s.replace(/[.*+?${}()|[\]\\]/g, '\\$&');
const itInfoOf = (tf) => {
  if (!srcCache.has(tf)) {
    const src = readFileSync(`${wt}/${tf}`, 'utf8');
    srcCache.set(tf, {
      literals: [...src.matchAll(/\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs)].map((m) => m[2].replace(/\\(['"`])/g, '$1')),
      templates: [...src.matchAll(/\bit\(`((?:\\.|[^`\\])*?)`/gs)].map((m) => m[1].replace(/\\`/g, '`').replace(/\\\$/g, '$')),
      dynamicIt: /\bit\(\s*(?!['"`])[A-Za-z_$]/.test(src),
      src,
    });
  }
  return srcCache.get(tf);
};
const titleMatches = (tf, name) => {
  const { literals, templates, dynamicIt, src } = itInfoOf(tf);
  if (literals.some((t) => t.includes(name))) return true;
  for (const tpl of templates) {
    const re = new RegExp('^' + tpl.split(/\$\{[^}]*\}/).map(escapeRe).join('(.*?)') + '$');
    if (re.test(name)) return true;
  }
  if (dynamicIt) {
    const litRe = new RegExp(`(['"\`])${escapeRe(name).replace(/'/g, "\\\\?'")}\\1`);
    if (litRe.test(src)) return true;
  }
  return false;
};
const HELPER_REF = / \[helper-built, SENTENCES byte-checked/; // suffix continues: " — table keyed 'NNN', single workstream V5-XX]" / " — table keyed full item id, mixed lane]"
const countTitleNnn = (src, nnn) => [...src.matchAll(/\bit\(title\((['"])(\d{3})\1,\s*/g)].filter((m) => m[2] === nnn).length;
const countRowTitleItem = (src, item) => [...src.matchAll(/\bit\(\w+\(\s*(['"])(V5-\d+:\d{3})\1\s*,/g)].filter((m) => m[2] === item).length;
const countRowWrapper = (src, nnn) => [...src.matchAll(/\brow\((['"])(\d{3})\1,/g)].filter((m) => m[2] === nnn).length; // b40 lane2 composer: row('NNN', …, fn) === it(title('NNN', SENTENCES['NNN'], …), fn) (helpers-lane2.js:148, byte-guard :142)
// helper-built refs are descriptive (they name a runtime-built title, no literal in the test file);
// the LEDGER evidence must carry a resolvable ref (trace-master makeResolver: substring-in-source),
// so rewrite them to the real source substring `test:<file>#it(title('<NNN>'` or
// `test:<file>#it(rowTitle('<V5-XX:NNN>'` — the closures JSON keeps the descriptive form.
const toResolvableRef = (ref) => {
  let m = String(ref ?? '').match(/^test:\s*([^#]+)#(?:it\()?title\((['"])(\d{3})\2,/);
  if (m) return `test:${m[1].trim()}#it(title('${m[3]}'`;
  m = String(ref ?? '').match(/^test:\s*([^#]+)#(?:it\()?rowTitle\((['"])(V5-\d+:\d{3})\2,/);
  if (m) return `test:${m[1].trim()}#it(rowTitle('${m[3]}'`;
  m = String(ref ?? '').match(/^test:\s*([^#]+)#row\((['"])(\d{3})\2,/);
  if (m) return `test:${m[1].trim()}#row('${m[3]}'`;
  return ref;
};
const normRef = (ref) => {
  const s = String(ref ?? '').trim();
  if (!s || /^(test|doc):/.test(s)) return s;
  const m = s.match(/^(tests?\/[^#]+\.test\.js):(.+)$/s);
  if (m) return `test:${m[1]}#${m[2]}`;
  if (!/^(commit|file):/.test(s) && existsSync(`${wt}/${s}`)) return `file:${s}`;
  return s;
};
const auditPath = flags.auditFile ?? `${B}audit-b40.json`;
if (!existsSync(auditPath)) { console.error(`apply-b40: audit file missing: ${auditPath} — build it from the 8 auditor reports first`); process.exit(2); }
const laneAudit = new Map();
const auditRecords = [];
{
  const a = J(auditPath);
  const lanes = a.lanes ? Object.entries(a.lanes) : [[a.lane, a]];
  for (const [lane, la] of lanes) {
    const acc = new Set((la.accepted ?? []).map((x) => (x && typeof x === 'object' ? (x.item ?? x.id) : x)));
    const listed = (la.acceptedItems ?? (la.accepted ?? []).map((x) => (x && typeof x === 'object' ? (x.item ?? x.id) : x)));
    const rej = new Map((la.rejected ?? []).map((r) => [(r && typeof r === 'object' ? (r.item ?? r.id ?? r) : r), (r && typeof r === 'object' ? (r.reason ?? r.evidence) : undefined) ?? 'rejected']));
    const kpAgree = new Map((la.keepPartialNotes ?? []).map((n) => [n && (n.item ?? n.id), n]));
    const verdict = la.fixVerdict ?? la.productVerdict ?? null;
    const verdictOk = /^APPROVED\b/.test(String(verdict)) || verdict === 'accepted';
    if (!verdictOk) problems.push(`audit ${lane} verdict ${JSON.stringify(verdict)}`);
    if (listed.length !== acc.size) problems.push(`audit ${lane} accepted list has ${listed.length} entries but ${acc.size} unique items (duplicate accepted entries)`);
    laneAudit.set(lane, { acc, listed, rej, kpAgree, verdict });
    auditRecords.push({ file: auditPath.split('/').pop(), lane, accepted: acc.size, acceptedItems: [...acc], rejected: rej.size, fixVerdict: verdict });
  }
  const unAudited = LANE_MAPS.map(([l]) => l).filter((l) => !laneAudit.has(l));
  if (unAudited.length) problems.push(`no audit for lane(s) ${unAudited.join(', ')} — full-batch apply refused`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
const missingRows = LANE_MAPS.filter(([, f]) => !existsSync(B + f)).map(([l, f]) => `${l}(${f})`);
if (missingRows.length) { console.error(`apply-b40: missing lane rows files: ${missingRows.join(', ')} — refusing (partial-batch apply not allowed)`); process.exit(2); }
const seen = new Set(); const closures = []; const evMap = new Map();
for (const [lane, f] of LANE_MAPS) {
  const A = laneAudit.get(lane);
  const arr = J(B + f);
  for (const m0 of arr) {
    const id = m0.item ?? m0.id;
    const m = { ...m0, item: id, lane };
    if (seen.has(m.item)) { problems.push(`duplicate ${m.item}`); continue; } seen.add(m.item);
    const isKp = m.outcome === 'keep-partial' || m.status === 'keep-partial' || String(m.basis ?? '').startsWith('Keep-partial');
    const verdict = A.acc.has(m.item) ? 'accepted' : A.kpAgree.has(m.item) ? 'keep-partial' : isKp ? 'keep-partial' : A.rej.has(m.item) ? 'rejected' : 'not-audited';
    if (verdict === 'not-audited') problems.push(`not audited ${m.item}`);
    const kpN = A.kpAgree.get(m.item);
    const kpAgreed = !!kpN && (kpN.agree === true || /AGREE/i.test(String(kpN.note ?? kpN.reason ?? '')));
    if (verdict === 'keep-partial' && !kpAgreed) problems.push(`keep-partial without agreeing audit note ${m.item}`);
    const refs = [...new Set([normRef(m.ref), ...(m.refs ?? []).map(normRef)].filter(Boolean))];
    if (verdict === 'accepted') for (const ref of refs) {
      const mTest = (ref || '').match(/^test:\s*([^#]+)#(.*)$/s);
      if (!mTest) continue;
      const tf = mTest[1].trim();
      const name = mTest[2];
      if (HELPER_REF.test(name)) {
        const nnn = (name.match(/\b(?:it\(title|row)\((['"])(\d{3})\1,/) ?? [])[2];
        const item = (name.match(/\browTitle\((['"])(V5-\d+:\d{3})\1,/) ?? [])[2];
        if ((!nnn && !item) || !existsSync(`${wt}/${tf}`)) { problems.push(`missing test file/bad helper ref ${m.item} ${ref}`); continue; }
        const src = readFileSync(`${wt}/${tf}`, 'utf8');
        const n = nnn ? (countTitleNnn(src, nnn) + countRowWrapper(src, nnn)) : countRowTitleItem(src, item);
        if (n !== 1) problems.push(`helper ref ${m.item}: ${n} helper-built it() calls in ${tf} (need exactly 1)`);
        continue;
      }
      if (!existsSync(`${wt}/${tf}`) || !titleMatches(tf, name)) problems.push(`missing test file/title ${m.item} ${ref}`);
    }
    const kpReason = m.reason ?? (String(m.basis ?? '').replace(/^Keep-partial[^.]*\.\s*/i, '') || m.basis);
    evMap.set(m.item, [...new Set(refs.map(toResolvableRef))]);
    closures.push({ item: m.item, lane: m.lane, textSha: m.textSha, ref: refs[0], ...(refs.length > 1 ? { refs } : {}), basis: m.basis ?? m.reason, outcome: verdict, ...(verdict === 'keep-partial' ? { reason: kpReason, ...(kpN ? { auditNote: kpN.note ?? kpN.reason, auditAgrees: kpAgreed } : {}) } : {}), ...(verdict === 'rejected' ? { reason: A.rej.get(m.item) } : {}) });
  }
}
if (seen.size !== EXPECTED) problems.push(`expected ${EXPECTED} unique items, got ${seen.size}`);
// live-lane workstream guard (b40): lane8 holds ONLY V5-11/V5-19 rows and no other lane holds any
for (const c of closures) {
  const row = c.item.split(':')[0];
  if (isPubGated(c.lane) && !LIVE_ROWS.has(row)) problems.push(`pub-gated ${c.lane} holds non-live row ${c.item}`);
  if (!isPubGated(c.lane) && LIVE_ROWS.has(row)) problems.push(`live row ${c.item} outside pub-gated lane (in ${c.lane})`);
}
for (const [lane] of LANE_MAPS) {
  const A = laneAudit.get(lane);
  if (!A) continue;
  const resolved = new Set(closures.filter((c) => c.lane === lane && c.outcome === 'accepted').map((c) => c.item));
  const listed = new Set(A.listed);
  const onlyMap = [...resolved].filter((x) => !listed.has(x));
  const onlyAudit = [...listed].filter((x) => !resolved.has(x));
  if (onlyMap.length || onlyAudit.length) problems.push(`lane ${lane} accepted-set mismatch: map-only [${onlyMap}] audit-only [${onlyAudit}]`);
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

// ---- publish-gated families guard: the LIVE rows are tied to the PUBLISHED candidate
const pubAccepted = closures.filter((c) => c.outcome === 'accepted' && isPubGated(c.lane));
if (pubAccepted.length && !flags.publishedVersion) {
  problems.push(`LIVE row(s) accepted (${pubAccepted.map((c) => c.item).join(', ')}) but --published-version <ver> missing — the live registry determination must name the real published candidate; re-run apply-b40 with --published-version`);
} else if (pubAccepted.length && !/^\d+\.\d+\.\d+(?:[-+][\w.]+)?$/.test(String(flags.publishedVersion))) {
  problems.push(`--published-version "${flags.publishedVersion}" does not look like a semver version — refusing to stamp it into determination records`);
} else if (pubAccepted.length) {
  for (const c of pubAccepted) { c.publishedVersion = flags.publishedVersion; c.basis = `${c.basis ?? ''} Published candidate: ${flags.publishedVersion}.`.trim(); }
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

// textSha identity: every closure row (accepted, keep-partial, rejected) must match the ledger
const textShaCheck = (c) => {
  const rowFile = `${wt}/docs/release/v5-trace/${c.item.split(':')[0]}.json`;
  let j;
  try { j = JSON.parse(readFileSync(rowFile, 'utf8')); }
  catch { problems.push(`missing ledger row file ${rowFile} for ${c.item}`); return; }
  const q = j.requirements.find((r) => r.id === c.item.split(':')[1]);
  if (!q) problems.push(`missing ledger id ${c.item}`);
  else if (q.textSha && c.textSha && q.textSha !== c.textSha) problems.push(`textSha mismatch ${c.item}: ledger ${q.textSha} vs map ${c.textSha}`);
};
for (const c of closures) textShaCheck(c);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }

const laneStats = Object.fromEntries(LANE_MAPS.map(([lane]) => [lane, {
  items: closures.filter((c) => c.lane === lane).length,
  accepted: closures.filter((c) => c.lane === lane && c.outcome === 'accepted').length,
  rejected: closures.filter((c) => c.lane === lane && c.outcome === 'rejected').length,
  keepPartial: closures.filter((c) => c.lane === lane && c.outcome === 'keep-partial').length,
}]));
const { serializeRow } = await import(wt + '/scripts/release/trace-master.mjs');
writeFileSync(`${wt}/${EVC}`, JSON.stringify({ kind: 'ukit-v5-batch-closures', batch: '40', auditedBy,
  rule: 'An item closes only when its cited test drives the real entry point, asserts every clause of the exact master sentence, and an independent read-only audit ACCEPTs it; otherwise it stays partial with the precise remaining gap.',
  stats: { items: closures.length, accepted: closures.filter((c) => c.outcome === 'accepted').length, rejected: closures.filter((c) => c.outcome === 'rejected').length, keepPartial: closures.filter((c) => c.outcome === 'keep-partial').length, lanes: laneStats },
  audits: auditRecords, entries: closures }, null, 2) + '\n');

const byRow = new Map();
for (const c of closures) { const row = c.item.split(':')[0]; if (!byRow.has(row)) byRow.set(row, []); byRow.get(row).push(c); }
let closed = 0, kept = 0;
const one = (s) => String(s).replace(/\s+/g, ' ').slice(0, 300).replace(/"/g, "'");
for (const [row, list] of byRow) {
  const f = `${wt}/docs/release/v5-trace/${row}.json`; const j = JSON.parse(readFileSync(f, 'utf8'));
  const keyFor = (ref) => { const k = Object.keys(j.refs).find((x) => j.refs[x] === ref); if (k) return k; const n = `r${Math.max(0, ...Object.keys(j.refs).map((x) => +x.slice(1))) + 1}`; j.refs[n] = ref; return n; };
  for (const e of list) {
    const id = e.item.split(':')[1];
    const q = j.requirements.find((r) => r.id === id);
    if (!q) throw new Error('missing ' + e.item);
    if (q.status === 'done' || q.status === 'na') continue;
    if (e.outcome === 'accepted') { q.status = 'done'; q.evidence = [...new Set([...(q.evidence ?? []), ...(evMap.get(e.item) ?? (e.refs ?? [e.ref])).map(keyFor), keyFor(`doc:${EVC}`)])]; q.gap = ''; closed++; }
    else { q.evidence = [...new Set([...(q.evidence ?? []), keyFor(`doc:${EVC}`)])]; q.gap = `Batch 40 kept partial — remaining gap: "${one(e.reason)}"`; kept++; }
  }
  writeFileSync(f, serializeRow(j));
}
console.log(JSON.stringify({ closed, kept, rows: byRow.size, items: closures.length, publishedVersion: pubAccepted.length ? flags.publishedVersion : null, stats: laneStats, audits: auditRecords.map((a) => ({ lane: a.lane, accepted: a.accepted, fixVerdict: a.fixVerdict })) }));
