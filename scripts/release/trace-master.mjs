#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Per-requirement trace ledger for the owner masters (V5-01..V5-20 row masters + UVE #21 001-800).
//
//   build  --prompts-dir <dir> [--transcript <jsonl> --uve-lines <n,n> --uve-part2-line <n>] [--out <dir>]
//          Parses every captured master into one row file <out>/<row>.json: {row, id, text-sha, status,
//          evidence[], gap} per requirement. Raw master text is never written: only a sha256 prefix of the
//          normalised requirement text, plus the master's own short title. Evidence and status come from
//          <out>/seeds.json (range seeds), so regeneration is deterministic.
//          --master-file <md> --extract <ROW@a-b[,ROW@a-b]>   Adds rows cut from a line range of one master file
//          (V5-12/V5-20 live inside the owner's master-r2.md). Without --prompts-dir only those rows are rebuilt and
//          the other row files stay as they are. Rows are line-numbered; only the file name and range are recorded.
//   verify [--out <dir>] [--root <repo>]   Re-resolves every evidence ref mechanically; exit 1 on any failure.
//   reconcile [--row <R>] [--out <dir>] [--root <repo>]   Per row: partial/open counts, and `done` requirements whose refs no
//          longer resolve (or that lost their strong ref). Exit 1 when any done requirement is stale.
//   summary [--out <dir>] [--check]        Writes (or with --check compares) the generated summary md.
//   report --master <txt> --report <out.txt> [--commit <sha>] [--extra <notes.md>]   Owner report: the master copied
//          verbatim with a status line (ĐÃ XONG / MỘT PHẦN / CHƯA LÀM / KHÔNG ĐỐI CHIẾU ĐƯỢC) under every requirement.
//
// Status rules (conservative): `done` only if the requirement cites >=1 commit that exists in git or >=1
// test file + test name that exists in that file, and every cited ref resolves; otherwise a `done` seed is
// downgraded to `partial` with a gap note. `partial`/`open` always carry a gap.
// Ref syntax: `commit:<sha>` | `test:<path>#<test name substring>` | `file:<path>` | `doc:<path>`.
// Row files hold a `refs` table (key -> ref string); a requirement's `evidence` lists keys of that table.

// `na` = not applicable by scope/platform (the checklist's N/A); it always carries the reason in `gap`.
export const STATUSES = ['done', 'partial', 'open', 'na'];
export const TEXT_SHA_LEN = 16;
export const DEFAULT_OUT = 'docs/release/v5-trace';
export const SUMMARY_FILE = 'docs/release/v5-trace-summary.md';
// Rows with no capturable master input (none today: V5-12/V5-20 come from --master-file/--extract).
export const MISSING_ROWS = {};
const ROW_MISSING_TITLE = {};

const sha = (s) => createHash('sha256').update(s).digest('hex');
export const textSha = (text) => sha(text.replace(/\s+/g, ' ').trim()).slice(0, TEXT_SHA_LEN);
const REQ_LINE = /^\s*(?:<pasted_content[^>]*>\s*)?(\d{3})\.\s+(\S.*)$/;
const WRAPPER = /^\s*<\/?pasted_content[^>]*>\s*$/;
// Goal 22 checklist items: "- [ ] G22-001 · text" and "- [ ] G22-H001 · text" (ids 001-250, H001-H048).
const CHECK_LINE = /^\s*- \[[ xX]\] G22-(H?\d{3}) · (\S.*)$/;

function titleOf(text) {
  for (const raw of text.split('\n')) {
    const line = raw.replace(/<\/?pasted_content[^>]*>/g, '').trim();
    if (line) return line.replace(/^\/[\w:-]+\s*\/?\s*/, '').slice(0, 100);
  }
  return '';
}

/** Parse one master text into requirements. Numbered ("001. ...") when it has them, else line-numbered (L001). */
export function parseMaster(text) {
  const reqs = []; const warnings = []; const seen = new Set();
  const lines = text.split(/\r?\n/);
  const checks = [];
  for (const line of lines) { const c = CHECK_LINE.exec(line); if (c) checks.push({ id: c[1], text: c[2] }); }
  // Checklist wins at >=50 items, or for any checklist-only extract (no "001." lines to fall back to).
  if (checks.length >= 50 || (checks.length && !lines.some((l) => REQ_LINE.test(l)))) {
    const ids = new Set(checks.map((c) => c.id));
    return { kind: 'checklist', reqs: checks.filter((c, i) => checks.findIndex((x) => x.id === c.id) === i), warnings: ids.size < checks.length ? ['duplicate checklist id ignored'] : [] };
  }
  for (const line of lines) {
    const m = REQ_LINE.exec(line);
    if (!m) continue;
    if (seen.has(m[1])) { warnings.push(`duplicate id ${m[1]} ignored`); continue; }
    seen.add(m[1]); reqs.push({ id: m[1], text: m[2] });
  }
  if (reqs.length >= 50) return { kind: 'numbered', reqs, warnings };
  const plain = lines.filter((l) => l.trim() && !WRAPPER.test(l));
  return { kind: 'line', reqs: plain.map((l, i) => ({ id: `L${String(i + 1).padStart(3, '0')}`, text: l.replace(/<\/?pasted_content[^>]*>/g, '') })), warnings };
}

function rowOfText(text) {
  const head = text.slice(0, 600);
  const v = /V5-(\d{2})\b/.exec(head);
  if (v) return `V5-${v[1]}`;
  if (/Capability\s*#?\s*21/i.test(head)) return 'UVE';
  if (/Mục tiêu 22|Goal 22/.test(head)) return 'G22';
  if (/Capability\s*#?\s*23|Universal Code Mode/i.test(head)) return 'CAP23';
  return null;
}

// H-ids (Goal 22 hook appendix) sort after the 250 workbook ids: H001 -> 1001.
const ordinal = (id) => (id.startsWith('H') ? 1000 : 0) + parseInt(id.replace(/^[LH]/, ''), 10);

/** Apply range seeds in order (later seed wins on overlap). Returns the requirement records for a row. */
export function applySeeds(row, parsed, seeds, resolveRef, sourceRefs = null) {
  // A seed with `source` applies only when the row is built from that master capture: a revised master renumbers
  // requirements, and evidence mapped to the old text must never attach to whatever now carries the same id.
  const mine = seeds.filter((s) => s.row === row && (!s.source || !sourceRefs || sourceRefs.includes(s.source)));
  const refs = {}; const refKey = new Map();
  const keyFor = (r) => { if (!refKey.has(r)) { const k = `r${refKey.size + 1}`; refKey.set(r, k); refs[k] = r; } return refKey.get(r); };
  const requirements = parsed.reqs.map((q) => {
    let seed = null;
    for (const s of mine) if (ordinal(q.id) >= (s.from ?? 1) && ordinal(q.id) <= (s.to ?? Infinity)) seed = s;
    const base = { id: q.id, textSha: textSha(q.text) };
    if (!seed) return { ...base, status: 'open', evidence: [], gap: 'no per-requirement evidence recorded' };
    const evidence = (seed.refs ?? []).map(keyFor);
    let status = STATUSES.includes(seed.status) ? seed.status : 'open';
    let gap = seed.gap ?? '';
    if (status === 'done' && !doneEligible(seed.refs ?? [], resolveRef)) {
      status = 'partial'; gap = `done not accepted: no resolvable commit/test evidence${gap ? `; ${gap}` : ''}`;
    }
    if (status !== 'done' && !gap) gap = 'gap not described';
    return { ...base, status, evidence, gap: status === 'done' ? '' : gap };
  });
  return { requirements, refs };
}

function doneEligible(refList, resolveRef) {
  if (!refList.length) return false;
  let strong = false;
  for (const r of refList) {
    const res = resolveRef(r);
    if (!res.ok) return false;
    if (res.strong) strong = true;
  }
  return strong;
}

/** Mechanical ref resolution. strong = commit or named test (counts toward `done`). */
export function makeResolver(root) {
  const cache = new Map();
  const run = (ref) => {
    const i = ref.indexOf(':');
    const kind = ref.slice(0, i); const rest = ref.slice(i + 1);
    if (kind === 'commit') {
      if (!/^[0-9a-f]{7,40}$/.test(rest)) return { ok: false, reason: 'malformed sha' };
      try { execFileSync('git', ['cat-file', '-e', `${rest}^{commit}`], { cwd: root, stdio: 'ignore', timeout: 15000 }); return { ok: true, strong: true }; } catch { return { ok: false, reason: 'commit not in git' }; }
    }
    if (kind === 'test') {
      const [p, ...n] = rest.split('#'); const name = n.join('#');
      const abs = path.resolve(root, p);
      if (!name) return { ok: false, reason: 'test ref needs #name' };
      if (!abs.startsWith(path.resolve(root) + path.sep) || !existsSync(abs)) return { ok: false, reason: 'test file missing' };
      const src = readFileSync(abs, 'utf8');
      if (src.includes(name)) return { ok: true, strong: true };
      // Titles containing quotes are escaped inside string literals — match unescaped literal content too.
      if (!cache.has(`unesc:${p}`)) cache.set(`unesc:${p}`, [...src.matchAll(/(['"])(?:\\.|(?!\1)[^\\])*?\1/gs)].map((m) => m[0].slice(1, -1).replace(/\\(['"`\\])/g, '$1')));
      return cache.get(`unesc:${p}`).some((t) => t.includes(name)) ? { ok: true, strong: true } : { ok: false, reason: 'test name not in file' };
    }
    if (kind === 'ci') {
      // ci:<workflow path>#<substring>: the workflow exists and names the job/artifact it is cited for. A reference to a
      // CI run that has not happened is never written as ci: (it is a VERIFICATION_PENDING note instead).
      const [p, ...n] = rest.split('#'); const abs = path.resolve(root, p);
      if (!n.length || !abs.startsWith(path.resolve(root) + path.sep) || !existsSync(abs)) return { ok: false, reason: 'ci workflow missing' };
      return readFileSync(abs, 'utf8').includes(n.join('#')) ? { ok: true, strong: true } : { ok: false, reason: 'ci text not in workflow' };
    }
    if (kind === 'file' || kind === 'doc') {
      // doc:<path>#<fragment> also requires the fragment to appear in the document (a section title or anchor).
      const [p, ...frag] = rest.split('#');
      const abs = path.resolve(root, p);
      if (kind === 'doc' && frag.length && abs.startsWith(path.resolve(root) + path.sep) && existsSync(abs)) {
        return readFileSync(abs, 'utf8').includes(frag.join('#')) ? { ok: true, strong: false } : { ok: false, reason: 'doc fragment missing' };
      }
      return abs.startsWith(path.resolve(root) + path.sep) && existsSync(abs) ? { ok: true, strong: false } : { ok: false, reason: `${kind} missing` };
    }
    return { ok: false, reason: 'unknown ref kind' };
  };
  return (ref) => { if (!cache.has(ref)) cache.set(ref, run(ref)); return cache.get(ref); };
}

export function totalsOf(requirements) {
  const t = { total: requirements.length, done: 0, partial: 0, open: 0, na: 0 };
  for (const r of requirements) t[r.status] += 1;
  return t;
}

export function serializeRow(row) {
  const { requirements, refs, ...head } = row;
  const lines = requirements.map((r) => `    ${JSON.stringify(r)}`).join(',\n');
  return `${JSON.stringify({ ...head, refs }, null, 2).replace(/\n}$/, '')},\n  "requirements": [\n${lines}\n  ]\n}\n`;
}

export function readRows(out) {
  return readdirSync(out).filter((f) => /^(V5-\d\d|UVE[\w-]*|G22)\.json$/.test(f)).sort().map((f) => JSON.parse(readFileSync(path.join(out, f), 'utf8')));
}

// Capability 23 (Universal Code Mode) rows use their own status vocabulary. They are kept out of readRows (and so out of
// the legacy summary/classification totals); `verify` checks them through verifyCap23.
export const CAP23_STATUSES = ['PASS', 'FAIL', 'BLOCKED', 'NOT_APPLICABLE', 'VERIFICATION_PENDING'];
export const CAP23_FILE = 'CAP23.json';
export function readCap23(out) {
  const f = path.join(out, CAP23_FILE);
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null;
}

/** PASS needs a resolving named test, commit or ci ref (a doc alone proves only documentation requirements, cited together with a test); every other status carries a reason in `gap`. */
export function verifyCap23(row, root) {
  const resolve = makeResolver(root); const errors = []; const ids = new Set();
  for (const q of row.requirements) {
    const where = `${row.row}/${q.id}`;
    if (ids.has(q.id)) errors.push(`${where}: duplicate id`); ids.add(q.id);
    if (!/^[0-9a-f]{16}$/.test(q.textSha ?? '')) errors.push(`${where}: bad text-sha`);
    if (!CAP23_STATUSES.includes(q.status)) { errors.push(`${where}: bad status ${q.status}`); continue; }
    let strong = false;
    for (const k of q.evidence ?? []) {
      const ref = row.refs?.[k];
      if (!ref) { errors.push(`${where}: unknown evidence key ${k}`); continue; }
      const res = resolve(ref);
      if (!res.ok) errors.push(`${where}: ${ref} does not resolve (${res.reason})`); else if (res.strong) strong = true;
    }
    if (q.status === 'PASS' && !strong) errors.push(`${where}: PASS without a resolvable test, commit or ci reference`);
    if (q.status !== 'PASS' && !String(q.gap ?? '').trim()) errors.push(`${where}: ${q.status} without a reason`);
    if (q.status === 'PASS' && String(q.gap ?? '').trim()) errors.push(`${where}: PASS must not carry a gap`);
  }
  const totals = Object.fromEntries(CAP23_STATUSES.map((st) => [st, 0]));
  for (const q of row.requirements) if (q.status in totals) totals[q.status] += 1;
  return { errors, totals: { total: row.requirements.length, ...totals } };
}

function readTranscriptArgs(file, lineNo) {
  const line = readFileSync(file, 'utf8').split('\n')[lineNo - 1];
  const rec = JSON.parse(line);
  let c = rec?.message?.content;
  if (typeof c !== 'string') c = JSON.stringify(c);
  const m = /<command-args>([\s\S]*?)(<\/command-args>|$)/.exec(c);
  return m ? m[1] : c;
}

/** Collect master texts keyed by row: [{row, ref, text}] */
export function parseExtracts(spec) {
  return String(spec ?? '').split(',').filter(Boolean).map((x) => {
    const m = /^(V5-\d\d|G22)@(\d+)-(\d+)$/.exec(x.trim());
    if (!m || +m[2] > +m[3]) throw new Error(`bad --extract entry "${x}" (want V5-NN@from-to or G22@from-to)`);
    return { row: m[1], from: +m[2], to: +m[3] };
  });
}

export function collectMasters({ promptsDir, transcript, uveLines = [], uvePart2Line, masterFile, extracts = [] }) {
  const found = []; const warnings = [];
  if (masterFile && extracts.length) {
    const lines = readFileSync(masterFile, 'utf8').split(/\r?\n/);
    for (const e of extracts) {
      if (e.to > lines.length) throw new Error(`${e.row}: range ${e.from}-${e.to} is beyond the ${lines.length} lines of ${path.basename(masterFile)}`);
      found.push({ row: e.row, ref: `${path.basename(masterFile)}#L${e.from}-${e.to}`, text: lines.slice(e.from - 1, e.to).join('\n') });
    }
  }
  if (promptsDir) {
    for (const f of readdirSync(promptsDir).filter((x) => /^P-\d+\.txt$/.test(x)).sort()) {
      const text = readFileSync(path.join(promptsDir, f), 'utf8');
      const row = rowOfText(text);
      if (row) found.push({ row, ref: f.replace(/\.txt$/, ''), text });
    }
  }
  if (transcript) {
    for (const n of uveLines) found.push({ row: 'UVE', ref: `transcript-line-${n}`, text: readTranscriptArgs(transcript, n) });
    if (uvePart2Line) found.push({ row: 'UVE-P2', ref: `transcript-line-${uvePart2Line}`, text: readTranscriptArgs(transcript, uvePart2Line) });
  }
  const byRow = new Map();
  for (const m of found) {
    if (!byRow.has(m.row)) byRow.set(m.row, []);
    const list = byRow.get(m.row);
    const dup = list.find((x) => sha(x.text) === sha(m.text));
    if (dup) { dup.alsoCaptured = [...(dup.alsoCaptured ?? []), m.ref]; continue; }
    list.push(m);
  }
  return { byRow, warnings };
}

export function buildRows({ byRow, seeds, root, onlyFound = false }) {
  const resolve = makeResolver(root);
  const rows = [];
  for (const [row, list] of byRow) {
    const multi = row === 'UVE';
    const merged = { kind: 'numbered', reqs: [], warnings: [] }; const seen = new Set();
    const sources = [];
    for (const m of list) {
      const p = parseMaster(m.text);
      if (multi) p.kind = 'numbered';
      merged.kind = p.kind;
      for (const q of p.reqs) { if (seen.has(q.id)) { merged.warnings.push(`duplicate id ${q.id} across captures ignored`); continue; } seen.add(q.id); merged.reqs.push(q); }
      merged.warnings.push(...p.warnings);
      sources.push({ ref: m.ref, sha256: sha(m.text), bytes: Buffer.byteLength(m.text), requirements: p.reqs.length, ...(m.alsoCaptured ? { identicalCaptures: m.alsoCaptured } : {}) });
    }
    merged.reqs.sort((a, b) => a.id.localeCompare(b.id));
    const { requirements, refs } = applySeeds(row, merged, seeds, resolve, sources.map((x) => x.ref));
    const idScheme = { numbered: 'numbered (NNN)', checklist: 'checklist (G22-NNN, G22-HNNN)' }[merged.kind] ?? 'line-numbered (LNNN, non-blank line ordinal)';
    rows.push({ row, title: titleOf(list[0].text), idScheme, sources, warnings: [...new Set(merged.warnings)], missingInput: null, refs, requirements });
  }
  for (const [row, why] of onlyFound ? [] : Object.entries(MISSING_ROWS)) {
    if (!rows.some((r) => r.row === row)) rows.push({ row, title: ROW_MISSING_TITLE[row], idScheme: 'n/a', sources: [], warnings: [], missingInput: why, refs: {}, requirements: [] });
  }
  return rows.sort((a, b) => a.row.localeCompare(b.row));
}

/** Verify committed row files. Returns {errors[], totals}. */
export function verifyRows(rows, root) {
  const resolve = makeResolver(root); const errors = [];
  for (const row of rows) {
    if (row.missingInput && row.requirements.length) errors.push(`${row.row}: missingInput row must not carry requirements`);
    const ids = new Set();
    for (const q of row.requirements) {
      const where = `${row.row}/${q.id}`;
      if (ids.has(q.id)) errors.push(`${where}: duplicate id`); ids.add(q.id);
      if (!/^[0-9a-f]{16}$/.test(q.textSha ?? '')) errors.push(`${where}: bad text-sha`);
      if (!STATUSES.includes(q.status)) { errors.push(`${where}: bad status ${q.status}`); continue; }
      const list = [];
      for (const k of q.evidence ?? []) { if (!row.refs?.[k]) errors.push(`${where}: unknown evidence key ${k}`); else list.push(row.refs[k]); }
      let strong = false;
      for (const r of list) { const res = resolve(r); if (!res.ok) errors.push(`${where}: ${r} does not resolve (${res.reason})`); else if (res.strong) strong = true; }
      if (q.status === 'done' && !strong) errors.push(`${where}: done without a resolvable commit or named test`);
      if (q.status !== 'done' && !String(q.gap ?? '').trim()) errors.push(`${where}: ${q.status} without a gap note`);
    }
  }
  const all = rows.flatMap((r) => r.requirements);
  return { errors, totals: totalsOf(all) };
}

/** Ledger reconcile: per row {row, total, done, partial, open, stale:[{id, reason}]}. A done requirement is stale when any ref fails to resolve or none is strong. */
export function reconcileRows(rows, root) {
  const resolve = makeResolver(root);
  return rows.map((row) => {
    const stale = [];
    for (const q of row.requirements) {
      if (q.status !== 'done') continue;
      let strong = false; let bad = null;
      for (const k of q.evidence ?? []) {
        const ref = row.refs?.[k];
        const res = ref ? resolve(ref) : { ok: false, reason: 'unknown evidence key' };
        if (!res.ok) { bad = `${ref ?? k}: ${res.reason}`; break; }
        if (res.strong) strong = true;
      }
      if (bad) stale.push({ id: q.id, reason: bad }); else if (!strong) stale.push({ id: q.id, reason: 'no strong ref' });
    }
    return { row: row.row, ...totalsOf(row.requirements), stale };
  });
}

export function renderSummary(rows) {
  const L = ['# v5 per-requirement trace — summary', '',
    'Generated by `node scripts/release/trace-master.mjs summary` from `docs/release/v5-trace/*.json`; do not edit by hand.',
    'Every requirement has `{row, id, text-sha, status, evidence[], gap}` in its row file. `done` is only possible with a commit that exists in git',
    'or a named test that exists in its file; `node scripts/release/trace-master.mjs verify` re-resolves every ref. Raw master text is not stored in the repo',
    '(text-sha prefix + the master\'s own short title only). Theme-level judgements seeded from `docs/release/v5-acceptance-matrix.md` and the gap ledger stay `partial`/`open` until a requirement cites its own evidence.', '',
    '| Row | Master | Id scheme | Requirements | done | partial | open | n/a |', '|---|---|---|---:|---:|---:|---:|---:|'];
  const sum = { total: 0, done: 0, partial: 0, open: 0, na: 0 };
  for (const r of rows) {
    const t = totalsOf(r.requirements);
    for (const k of Object.keys(sum)) sum[k] += t[k];
    const src = r.missingInput ? '**MISSING INPUT**' : r.sources.map((s) => s.ref).join(', ');
    L.push(`| ${r.row} | ${src} | ${r.idScheme} | ${t.total} | ${t.done} | ${t.partial} | ${t.open} | ${t.na} |`);
  }
  L.push(`| **Total** | | | ${sum.total} | ${sum.done} | ${sum.partial} | ${sum.open} | ${sum.na} |`, '');
  const missing = rows.filter((r) => r.missingInput);
  if (missing.length) {
    L.push('## Missing input', '');
    for (const r of missing) L.push(`- **${r.row}** (${r.title}): ${r.missingInput}.`);
    L.push('');
  }
  const warn = rows.filter((r) => r.warnings?.length);
  if (warn.length) { L.push('## Parse warnings', ''); for (const r of warn) L.push(`- ${r.row}: ${r.warnings.join('; ')}`); L.push(''); }
  const lineIds = rows.filter((r) => /^line-numbered/.test(r.idScheme ?? ''));
  if (lineIds.length) L.push(`${lineIds.map((r) => r.row).join(', ')} carry no printed requirement numbers; their ids are non-blank line ordinals.`, '');
  const ext = rows.filter((r) => r.sources?.some((s) => /#L\d+-\d+$/.test(s.ref)));
  if (ext.length) L.push(`${ext.map((r) => r.row).join(', ')} are cut from a line range of one combined master file (see Master column for file and range), not a standalone prompt capture.`, '');
  return L.join('\n');
}

// Owner report: the combined master copied verbatim, with a status line under every numbered requirement. Status comes
// only from the ledger, matched by row + id AND text-sha, so reworded text is reported "KHÔNG ĐỐI CHIẾU ĐƯỢC" and never
// borrows a status.
const REPORT_LABEL = { done: 'ĐÃ XONG', partial: 'MỘT PHẦN', open: 'CHƯA LÀM', na: 'KHÔNG ÁP DỤNG', unmatched: 'KHÔNG ĐỐI CHIẾU ĐƯỢC' };
export function renderReport(master, rowList, { commit = 'UNKNOWN', extra = '', now = new Date().toISOString() } = {}) {
  const rows = new Map(rowList.map((r) => [r.row, r]));
  let row = null;
  const tally = new Map();
  const bump = (r, st) => { const t = tally.get(r) ?? { done: 0, partial: 0, open: 0, na: 0, unmatched: 0 }; t[st] += 1; tally.set(r, t); };
  const body = [];
  for (const line of master.split(/\r?\n/)) {
    const b = /BEGIN (V5-\d\d)/.exec(line); if (b) row = b[1];
    if (/END V5-20/.test(line)) row = null;
    if (/Capability #21: Universal Intelligent Verification Engine/.test(line)) row = 'UVE';
    if (/^# UKit V5 • Mục tiêu 22\b/.test(line)) row = 'G22';
    body.push(line);
    const m = row === 'G22' ? CHECK_LINE.exec(line) : row && /^(\d{3})\.\s+(\S.*)$/.exec(line);
    if (!m) continue;
    const led = rows.get(row);
    const id = row === 'UVE' || row === 'G22' || !led?.idScheme?.startsWith('line') ? m[1] : `L${m[1]}`;
    const q = led?.requirements.find((r) => r.id === id);
    if (!q || q.textSha !== textSha(m[2])) { bump(row, 'unmatched'); body.push(`     ↳ [${REPORT_LABEL.unmatched}] văn bản không khớp ledger (${row}/${id})`); continue; }
    bump(row, q.status);
    const ev = (q.evidence ?? []).map((k) => led.refs[k]).filter(Boolean);
    body.push(`     ↳ [${REPORT_LABEL[q.status]}]${ev.length ? ` Bằng chứng: ${ev.slice(0, 3).join(' ; ')}${ev.length > 3 ? ` (+${ev.length - 3})` : ''}` : ''}`);
    if (q.status !== 'done') body.push(`       ${q.status === 'na' ? 'Lý do' : 'Còn thiếu'}: ${q.gap}`);
  }
  const head = ['='.repeat(100), 'BÁO CÁO TRẠNG THÁI UKit v5 — đối chiếu từng yêu cầu của file này', `Sinh lúc ${now} bởi scripts/release/trace-master.mjs report từ docs/release/v5-trace (ledger), commit ${commit}.`,
    'Quy ước: [ĐÃ XONG] = có commit/test cụ thể chứng minh · [MỘT PHẦN] = có hành vi + bằng chứng theo chủ đề, còn thiếu ghi ở "Còn thiếu" · [CHƯA LÀM] = chưa có hành vi giao được · [KHÔNG ÁP DỤNG] = N/A theo phạm vi, lý do ghi ở "Lý do".',
    'Văn bản gốc của từng yêu cầu được giữ nguyên; dòng "↳" bên dưới là phần báo cáo.', '', 'TỔNG HỢP', '| Nhóm | Tổng | Đã xong | Một phần | Chưa làm | Không áp dụng | Không đối chiếu |', '|---|---:|---:|---:|---:|---:|---:|'];
  const sum = { done: 0, partial: 0, open: 0, na: 0, unmatched: 0 };
  const all = (t) => t.done + t.partial + t.open + t.na + t.unmatched;
  for (const [r, t] of tally) { for (const k of Object.keys(sum)) sum[k] += t[k]; head.push(`| ${r} | ${all(t)} | ${t.done} | ${t.partial} | ${t.open} | ${t.na} | ${t.unmatched} |`); }
  head.push(`| **Tổng** | ${all(sum)} | ${sum.done} | ${sum.partial} | ${sum.open} | ${sum.na} | ${sum.unmatched} |`, '');
  if (extra) head.push(extra.trimEnd(), '');
  head.push('='.repeat(100), '');
  return { text: `${[...head, ...body].join('\n')}\n`, totals: sum };
}

function parseArgs(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) { const k = argv[i].slice(2); const nxt = argv[i + 1]; if (nxt === undefined || nxt.startsWith('--')) a[k] = true; else { a[k] = nxt; i++; } } else a._.push(argv[i]);
  }
  return a;
}

export function main(argv, cwd = process.cwd()) {
  const a = parseArgs(argv); const cmd = a._[0];
  const root = path.resolve(a.root ?? cwd); const out = path.resolve(root, a.out ?? DEFAULT_OUT);
  const summaryPath = path.resolve(root, a.summary ?? SUMMARY_FILE);
  if (cmd === 'build') {
    if (!a['prompts-dir'] && !(a['master-file'] && a.extract)) { console.error('build needs --prompts-dir or --master-file with --extract'); return 2; }
    const partial = !a['prompts-dir'];
    const seeds = JSON.parse(readFileSync(path.join(out, 'seeds.json'), 'utf8')).seeds;
    const { byRow } = collectMasters({ promptsDir: a['prompts-dir'], masterFile: a['master-file'], extracts: a.extract ? parseExtracts(a.extract) : [], transcript: a.transcript, uveLines: a['uve-lines'] ? String(a['uve-lines']).split(',').map(Number) : [], uvePart2Line: a['uve-part2-line'] ? Number(a['uve-part2-line']) : undefined });
    const rows = buildRows({ byRow, seeds, root, onlyFound: partial });
    mkdirSync(out, { recursive: true });
    for (const r of rows) writeFileSync(path.join(out, `${r.row}.json`), serializeRow(r));
    writeFileSync(summaryPath, renderSummary(partial ? readRows(out) : rows));
    console.log(`built ${rows.length} rows, ${rows.reduce((n, r) => n + r.requirements.length, 0)} requirements`);
    return 0;
  }
  if (cmd === 'verify') {
    const rows = readRows(out); const { errors, totals } = verifyRows(rows, root);
    const stale = existsSync(summaryPath) ? readFileSync(summaryPath, 'utf8') !== renderSummary(rows) : true;
    if (stale) errors.push(`${path.relative(root, summaryPath)} is missing or stale (run summary)`);
    const cap23 = readCap23(out);
    if (cap23) { const c = verifyCap23(cap23, root); errors.push(...c.errors); console.log(`CAP23 ${JSON.stringify(c.totals)}`); }
    for (const e of errors.slice(0, 40)) console.error(`FAIL ${e}`);
    console.log(`${errors.length ? 'FAIL' : 'PASS'} trace: ${totals.total} requirements, done ${totals.done}, partial ${totals.partial}, open ${totals.open}, n/a ${totals.na}, ${errors.length} errors`);
    return errors.length ? 1 : 0;
  }
  if (cmd === 'reconcile') {
    const rows = readRows(out).filter((r) => !a.row || r.row === a.row);
    if (!rows.length) { console.error(`no such row: ${a.row}`); return 2; }
    const rep = reconcileRows(rows, root);
    for (const r of rep) {
      console.log(`${r.row}: total ${r.total}, done ${r.done}, partial ${r.partial}, open ${r.open}, stale-done ${r.stale.length}`);
      for (const x of r.stale.slice(0, 40)) console.error(`STALE ${r.row}/${x.id}: ${x.reason}`);
    }
    return rep.some((r) => r.stale.length) ? 1 : 0;
  }
  if (cmd === 'summary') {
    const text = renderSummary(readRows(out));
    if (a.check) return existsSync(summaryPath) && readFileSync(summaryPath, 'utf8') === text ? 0 : 1;
    mkdirSync(path.dirname(summaryPath), { recursive: true }); writeFileSync(summaryPath, text); return 0;
  }
  if (cmd === 'report') {
    if (!a.master || !a.report) { console.error('report needs --master <combined master.txt> --report <out.txt> [--commit <sha>] [--extra <notes.md>]'); return 2; }
    const { text, totals } = renderReport(readFileSync(path.resolve(root, a.master), 'utf8'), readRows(out), { commit: a.commit === true ? 'UNKNOWN' : (a.commit ?? 'UNKNOWN'), extra: a.extra ? readFileSync(path.resolve(root, a.extra), 'utf8') : '' });
    writeFileSync(path.resolve(root, a.report), text);
    console.log(JSON.stringify({ out: path.resolve(root, a.report), ...totals }));
    return 0;
  }
  console.error('usage: trace-master.mjs build|verify|reconcile|summary|report [options]');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
void fileURLToPath;
