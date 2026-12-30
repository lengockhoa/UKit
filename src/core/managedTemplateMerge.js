import { createHash } from 'node:crypto';

// Section-level merge for `managed_template` files (replaces the old `.ukit-new` sidecar).
// A file is split by `## ` headings (outside code fences); the text before the first heading
// is the preamble (key ''). `recorded` is the per-section hash map UKit stored at the last
// install (the template's sections at that time), or null when none exists yet.

const sha256 = (text) => createHash('sha256').update(text, 'utf8').digest('hex');
const normalizeEol = (text) => text.replace(/\r\n/g, '\n');
const hashOf = (raw) => sha256(raw.trimEnd());

let sectioned = true; // set per call; non-markdown managed files are one whole-file section

// CommonMark fences: an opener is <=3 spaces + 3+ backticks/tildes (a backtick opener's info
// string may not contain a backtick); it closes only on the same character, at least the same
// length, with nothing but whitespace after. An UNCLOSED opener is treated as plain text, not a
// fence: CommonMark would run it to end of file, which would hide every later heading and make
// the merge re-append template sections on each run. Returns fenceAt[i] = line i is inside/on a fence.
function fenceMap(lines) {
  const fenceAt = new Array(lines.length).fill(false);
  for (let i = 0; i < lines.length; i += 1) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[i]);
    if (!open || (open[1][0] === '`' && open[2].includes('`'))) continue;
    const ch = open[1][0];
    const len = open[1].length;
    const closer = new RegExp(`^ {0,3}\\${ch}{${len},}\\s*$`);
    let end = -1;
    for (let j = i + 1; j < lines.length; j += 1) {
      if (closer.test(lines[j])) { end = j; break; }
    }
    if (end === -1) { // unclosed: not a fence, but everything after it is suspect (see mergeManagedTemplate)
      if (fenceAt.unclosedFrom === undefined) fenceAt.unclosedFrom = i;
      continue;
    }
    for (let k = i; k <= end; k += 1) fenceAt[k] = true;
    i = end;
  }
  return fenceAt;
}

function parseSections(lfText) {
  if (!sectioned) return [{ key: '', raw: lfText }];
  const lines = lfText.split('\n');
  const sections = [{ key: '', raw: '' }];
  const seen = new Map();
  const fenceAt = fenceMap(lines);
  lines.forEach((line, i) => {
    const text = i < lines.length - 1 ? `${line}\n` : line;
    if (!fenceAt[i] && /^## /.test(line)) {
      // The root instruction files carry the release in one heading ("## UKit v4.0.0 Shared
      // Runtime"): key it version-free so a release bump refreshes the section instead of
      // orphaning the old heading as an owner section and appending a duplicate.
      const base = line.trimEnd().replace(/^## UKit v\d[\w.+-]* Shared Runtime$/, '## UKit v<version> Shared Runtime');
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      // suspect: heading-shaped line after an unclosed fence opener — possibly inside the
      // owner's intended code block, so the merge never rewrites or removes it.
      sections.push({ key: n === 1 ? base : `${base}#${n}`, raw: '', suspect: fenceAt.unclosedFrom !== undefined && i > fenceAt.unclosedFrom });
    }
    sections[sections.length - 1].raw += text;
  });
  return sections;
}

export function sectionHashes(text, { markdown = true } = {}) {
  sectioned = markdown;
  const out = {};
  for (const s of parseSections(normalizeEol(text.replace(/^﻿/, '')))) out[s.key] = hashOf(s.raw);
  return out;
}

const trailingWs = (raw) => raw.slice(raw.trimEnd().length);

// Record to store when the whole template was placed verbatim (create / unchanged / whole-file
// update): every key was really offered and placed, so the record is trusted (`@format: 2`).
export function recordFor(text, opts) {
  return { ...sectionHashes(text, opts), '@format': '2' };
}

// Heading renames UKit ships, per managed file (matched by path suffix). Add an entry here in
// the same release that renames a heading in a managed template:
//   { file: 'docs/AI_HANDOFF/<x>.md', renames: [{ from: '## Old', to: '## New', fromHashes: [...] }] }
// `fromHashes` = section hashes of every body ever shipped under the old heading: an old section
// whose hash is listed (or equals the recorded baseline) was never edited by the owner and is
// safe to rewrite or drop. Empty today: no shipped template has renamed a heading yet (the old
// `queued/README.md` headings only ever existed in this repo's own docs copy, never in a
// shipped template).
export const MANAGED_RENAMES = [];

export function renamesFor(targetPath) {
  const p = String(targetPath).replace(/\\/g, '/');
  return MANAGED_RENAMES.find((m) => p.endsWith(`/${m.file}`) || p === m.file)?.renames ?? [];
}

// A record is usable only if it is a plain object of string hashes; anything else (lost or
// corrupt) is "no record". Ack and marker keys live in the same map: they can never equal a
// `## ` heading key, so older UKit versions ignore them.
// `@format: 2` marks a record written by this merge. A record WITHOUT it (3.5.6 or older) still
// serves for the edited-vs-untouched decision, but not for "this key was already offered and
// placed": 3.5.6 recorded every template key, including one it skipped because its heading sat
// in a fence. For append decisions a legacy record is treated like no record.
const FORMAT_KEY = '@format';
const FORMAT = '2';
const ACK = (heading) => `@renamed ${heading}`;
const HELD = (heading) => `@held ${heading}`;
const validRecord = (r) => (r && typeof r === 'object' && !Array.isArray(r) && Object.values(r).every((v) => typeof v === 'string') && Object.keys(r).length > 0 ? r : null);

export function mergeManagedTemplate({ existing, template, recorded: rawRecorded = null, markdown = true, renames = [], refreshUnbaselined = false }) {
  sectioned = markdown;
  const recorded = validRecord(rawRecorded);
  const trusted = recorded?.[FORMAT_KEY] === FORMAT; // written by this merge: key presence means "offered"
  const bom = existing.startsWith('﻿');
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const existingLf = normalizeEol(existing.replace(/^﻿/, ''));
  const templateSections = parseSections(normalizeEol(template.replace(/^﻿/, '')));
  const tplByKey = new Map(templateSections.map((s) => [s.key, s]));
  const sections = Object.fromEntries(templateSections.map((s) => [s.key, hashOf(s.raw)]));
  sections[FORMAT_KEY] = FORMAT;
  const notices = [];
  const skipAppend = new Set(); // template keys already represented by a renamed owner section
  const acks = new Set(); // old headings whose rename notice was already shown

  const parts = [];
  const existingSections = parseSections(existingLf);
  const existingKeys = new Set(existingSections.map((s) => s.key));
  let removedTail = null;
  for (const [idx, e] of existingSections.entries()) {
    const t = tplByKey.get(e.key);
    const base = recorded?.[e.key];
    const ren = !e.suspect && !t ? renames.find((r) => r.from === e.key && tplByKey.has(r.to) && !tplByKey.has(r.from)) : null;
    if (ren) {
      const eh = hashOf(e.raw);
      if (eh === base || (ren.fromHashes ?? []).includes(eh)) {
        // Never edited by the owner: drop it if the new heading is already there, else rename in place.
        if (existingKeys.has(ren.to)) {
          if (idx === existingSections.length - 1) removedTail = trailingWs(e.raw);
        } else {
          parts.push({ key: ren.to, raw: tplByKey.get(ren.to).raw.trimEnd() + trailingWs(e.raw) });
        }
      } else {
        // Owner-edited old section: keep it, never add the renamed one next to it, say so once.
        skipAppend.add(ren.to);
        acks.add(e.key);
        if (recorded?.[ACK(e.key)] === undefined) notices.push({ heading: e.key, renamedTo: ren.to });
        parts.push({ key: e.key, raw: e.raw });
      }
    } else if (e.suspect) {
      parts.push({ key: e.key, raw: e.raw, suspect: true });
    } else if (t) {
      const eh = hashOf(e.raw);
      const th = sections[e.key];
      if (eh === th) {
        parts.push({ key: e.key, raw: e.raw });
      } else if ((typeof base === 'string' && eh === base) || (refreshUnbaselined && !recorded && e.key !== '')) {
        // refreshUnbaselined (root CLAUDE.md/AGENTS.md coming from v3, which recorded no section
        // hashes): no baseline exists, so a UKit-keyed section is refreshed from the template;
        // the caller guarantees a backup of the replaced file. Owner-only sections stay verbatim.
        parts.push({ key: e.key, raw: t.raw.trimEnd() + trailingWs(e.raw) });
      } else {
        // Owner-changed (or no baseline): keep. Notice only when the template moved since the record.
        if (typeof base === 'string' && th !== base) notices.push({ heading: e.key || '(preamble)' });
        parts.push({ key: e.key, raw: e.raw });
      }
    } else if (typeof base === 'string' && hashOf(e.raw) === base) {
      // Upstream removed it and the owner never changed it.
      if (idx === existingSections.length - 1) removedTail = trailingWs(e.raw);
    } else {
      parts.push({ key: e.key, raw: e.raw });
    }
  }

  if (removedTail !== null && parts.length > 0) {
    const last = parts[parts.length - 1];
    last.raw = last.raw.trimEnd() + removedTail;
  }

  // A suspect section (heading-shaped line after an unclosed fence) is not proof the template
  // section is present: it is held below instead of counted.
  const have = new Set(parts.filter((p) => !p.suspect).map((p) => p.key));
  // Idempotence comes from RECORDED STATE, not from scanning the text: every template key that
  // was ever merged is in `recorded`, and a recorded key is never appended again. That makes the
  // result independent of how fences pair in an owner-edited file (unclosed fences cannot grow
  // the file) and keeps a deliberately deleted section deleted. A heading the owner merely quoted
  // in a code block therefore no longer blocks a new template section of that name.
  // A key that is not recorded (no record, a lost/corrupt record, or a section new in this
  // version) is appended, even if its heading is merely quoted in a CLOSED fence: the appended
  // section parses as a real section next run, and its balanced fences cannot shift pairing.
  // Only when the owner's file holds an UNCLOSED fence can an appended section's own fence pair
  // with it, close it, and shift every later pairing (F1 growth, and a held section flipping to
  // appended on run 2). So when such a section exists, NOTHING unrecorded is appended: each is
  // HELD: removed from the recorded section hashes (so it is not recorded as present), and
  // acked once under `@held <heading>` so the owner is told once and the notice is not repeated.
  // When the owner closes the fence the key is no longer held and the next run appends it once.
  const unclosed = fenceMap(existingLf.split('\n')).unclosedFrom !== undefined;
  const existingLines = unclosed ? new Set(existingLf.split('\n').map((l) => l.trimEnd())) : null;
  const offered = (key) => trusted && recorded[key] !== undefined;
  const pending = (t) => t.key !== '' && !have.has(t.key) && !skipAppend.has(t.key) && !offered(t.key);
  // If any pending section is held, hold every pending one: appending a sibling whose own fence
  // closes the owner's unclosed opener would change the pairing and release the held one on run 2.
  const holdAll = unclosed && templateSections.some((t) => pending(t) && existingLines.has(t.key.replace(/#\d+$/, '')));
  templateSections.forEach((t, i) => {
    if (have.has(t.key) || skipAppend.has(t.key)) return;
    if (t.key !== '') {
      if (offered(t.key)) return;
      if (holdAll) {
        if (recorded?.[HELD(t.key)] === undefined) notices.push({ heading: t.key, held: true });
        delete sections[t.key];
        sections[HELD(t.key)] = sha256(t.key);
        return;
      }
    }
    let at = parts.length;
    for (let j = i - 1; j >= 0; j -= 1) {
      const idx = parts.findIndex((p) => p.key === templateSections[j].key);
      if (idx !== -1) { at = idx + 1; break; }
    }
    parts.splice(at, 0, { key: t.key, raw: t.raw, added: true });
    have.add(t.key);
  });

  parts.forEach((p, i) => {
    if (!p.added) return;
    if (i < parts.length - 1 && !p.raw.endsWith('\n\n')) p.raw = `${p.raw.trimEnd()}\n\n`;
    const prev = parts[i - 1];
    if (prev && prev.raw !== '' && !prev.raw.endsWith('\n\n')) prev.raw = `${prev.raw.trimEnd()}\n\n`;
  });

  for (const h of acks) sections[ACK(h)] = sha256(h);
  for (const r of renames) {
    if (recorded?.[ACK(r.from)] !== undefined && have.has(r.from)) sections[ACK(r.from)] = sha256(r.from);
  }

  const mergedLf = parts.map((p) => p.raw).join('');
  if (mergedLf === existingLf) return { content: existing, changed: false, notices, sections };
  const body = eol === '\r\n' ? mergedLf.replace(/\n/g, '\r\n') : mergedLf;
  return { content: (bom ? '﻿' : '') + body, changed: true, notices, sections };
}

// Uninstall counterpart of the merge: takes out every section that still holds exactly the bytes UKit
// recorded at the last install, and keeps whatever the owner wrote or changed. `content` is null when
// nothing of the owner's is left. A record that is missing or unusable removes nothing.
export function removeUnchangedManagedSections({ existing, recorded: rawRecorded = null, markdown = true }) {
  const recorded = validRecord(rawRecorded);
  if (!recorded) return { content: existing, changed: false };
  sectioned = markdown;
  const bom = existing.startsWith('\uFEFF');
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const lf = normalizeEol(existing.replace(/^\uFEFF/, ''));
  const all = parseSections(lf);
  const kept = all.filter((sec) => sec.suspect || typeof recorded[sec.key] !== 'string' || hashOf(sec.raw) !== recorded[sec.key]);
  if (kept.length === all.length) return { content: existing, changed: false };
  const joined = kept.map((sec) => sec.raw).join('');
  if (joined.trim() === '') return { content: null, changed: true };
  const body = joined.trimEnd() + (lf.endsWith('\n') ? '\n' : '');
  return { content: (bom ? '\uFEFF' : '') + (eol === '\r\n' ? body.replace(/\n/g, '\r\n') : body), changed: true };
}
