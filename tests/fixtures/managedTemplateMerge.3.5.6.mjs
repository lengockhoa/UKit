// FIXTURE: byte-for-byte copy of src/core/managedTemplateMerge.js as shipped in v3.5.6
// (commit 5874cc2d20a241f141a1691d47a6c11a14f5da07, `git show v3.5.6:src/core/managedTemplateMerge.js`).
// Test-only; never edit. Used to prove the current record format is safe for a downgraded UKit.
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
      const base = line.trimEnd();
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

export function mergeManagedTemplate({ existing, template, recorded = null, markdown = true }) {
  sectioned = markdown;
  const bom = existing.startsWith('﻿');
  const eol = existing.includes('\r\n') ? '\r\n' : '\n';
  const existingLf = normalizeEol(existing.replace(/^﻿/, ''));
  const templateSections = parseSections(normalizeEol(template.replace(/^﻿/, '')));
  const tplByKey = new Map(templateSections.map((s) => [s.key, s]));
  const sections = Object.fromEntries(templateSections.map((s) => [s.key, hashOf(s.raw)]));
  const notices = [];

  const parts = [];
  const existingSections = parseSections(existingLf);
  let removedTail = null;
  for (const [idx, e] of existingSections.entries()) {
    const t = tplByKey.get(e.key);
    const base = recorded?.[e.key];
    if (e.suspect) {
      parts.push({ key: e.key, raw: e.raw });
    } else if (t) {
      const eh = hashOf(e.raw);
      const th = sections[e.key];
      if (eh === th) {
        parts.push({ key: e.key, raw: e.raw });
      } else if (typeof base === 'string' && eh === base) {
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

  const have = new Set(parts.map((p) => p.key));
  // Idempotence guard: a template section whose exact heading line already appears as ANY line
  // of the existing text (fenced or not) is never appended again. Fence pairing in an
  // owner-edited file is ambiguous: an owner's unclosed opener pairs with the first fence of a
  // template-added section's own code block, shifting every later pairing, so headings that sit
  // "inside closed fences" cannot be trusted to be quoted text. Fenced lines must therefore
  // count, otherwise the file grows on every run. Limit: a heading the owner merely quoted in a
  // code block blocks the real template section of that name.
  const existingLines = new Set(existingLf.split('\n').map((l) => l.trimEnd()));
  templateSections.forEach((t, i) => {
    if (have.has(t.key)) return;
    if (t.key !== '' && existingLines.has(t.key.replace(/#\d+$/, ''))) return;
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

  const mergedLf = parts.map((p) => p.raw).join('');
  if (mergedLf === existingLf) return { content: existing, changed: false, notices, sections };
  const body = eol === '\r\n' ? mergedLf.replace(/\n/g, '\r\n') : mergedLf;
  return { content: (bom ? '﻿' : '') + body, changed: true, notices, sections };
}
