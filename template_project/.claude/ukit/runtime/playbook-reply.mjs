// playbook-reply.mjs — V5-06: a playbook's Reply contract as checkable evidence.
// Pure + deterministic, advisory only (UKit never blocks a turn from ending).
//   parseReplyContract(raw)        -> { ok, fields:[{label,anchors}], alternatives:[{label,fields}]|null, reason? }
//   checkReply(contract, text)     -> { ok, missing:[label], checked }
//   auditPlaybook(raw, fileName)   -> { id, issues:[code] }   catalog audit (steps vs Reply)
//   lastAssistantText(transcript)  -> string                  last assistant text from a host JSONL tail
// A field is "present" when ANY of its anchor stems (content words of the contract item, 5-char prefix)
// appears in the reply: a heuristic that flags clearly absent sections without demanding exact headings.
import fs from 'node:fs';

const STOP = new Set(('the and for with from that this into what how why was were are not but its their per any each every '
  + 'verbatim output paste then than only over under onto your you our out has have had can may all').split(' '));

export function stripFrontmatter(raw) {
  const text = String(raw ?? '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) return text;
  const i = text.indexOf('\n---', 3);
  return i === -1 ? text : text.slice(i + 4).replace(/^\n/, '');
}

function replyParagraph(body) {
  const m = body.match(/^Reply:[ \t]*([\s\S]*?)(?=\n[ \t]*\n|\nAsk the human\b|(?![\s\S]))/m);
  return m ? m[1].replace(/\s*\n\s*/g, ' ').trim() : null;
}

function topLevelSplit(s, sepRe) {
  const parts = [];
  let depth = 0; let tick = false; let cur = '';
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '`') tick = !tick;
    if (!tick) { if (c === '(') depth += 1; else if (c === ')') depth = Math.max(0, depth - 1); }
    if (!tick && depth === 0 && c === sepRe) { parts.push(cur); cur = ''; } else cur += c;
  }
  parts.push(cur);
  return parts.map((p) => p.trim()).filter(Boolean);
}

export const tokensOf = (s) => [...new Set(String(s).toLowerCase().replace(/`/g, ' ').split(/[^a-z]+/)
  .filter((t) => t.length >= 3 && !STOP.has(t)))];
const stem = (t) => t.slice(0, 5);

function toField(item) {
  const label = item.replace(/^(?:and|or)\s+/i, '').replace(/\.$/, '').replace(/^the\s+/i, '').trim();
  const anchors = [...new Set(tokensOf(label).map(stem))];
  return label && anchors.length ? { label: label.length > 80 ? `${label.slice(0, 79)}…` : label, anchors } : null;
}

// Comma list; an item carrying " — " swallows the rest (its tail is alternatives, not new sections).
function parseFlat(text) {
  const out = [];
  let dashed = false;
  let acc = '';
  for (const part of topLevelSplit(text.replace(/\.$/, ''), ',')) {
    if (dashed) { acc += `, ${part}`; continue; }
    if (part.includes(' — ')) { dashed = true; acc = part; continue; }
    const f = toField(part);
    if (f) out.push(f);
  }
  if (dashed) { const f = toField(acc); if (f) out.push(f); }
  return out;
}

export function parseReplyContract(raw) {
  try {
    const para = replyParagraph(stripFrontmatter(raw));
    if (para === null) return { ok: false, fields: [], alternatives: null, reason: 'no-reply' };
    const segs = topLevelSplit(para.replace(/\.$/, ''), ';');
    const labeled = segs.map((s) => s.match(/^((?:for\s+)?[A-Za-z]+(?: [A-Za-z]+)?) — ([\s\S]+)$/));
    if (segs.length >= 2 && labeled.every(Boolean)) {
      const alternatives = labeled.map((m) => ({ label: m[1], fields: parseFlat(m[2]) })).filter((a) => a.fields.length);
      if (alternatives.length >= 2) return { ok: true, fields: [], alternatives };
    }
    const fields = parseFlat(para);
    return fields.length ? { ok: true, fields, alternatives: null } : { ok: false, fields: [], alternatives: null, reason: 'no-fields' };
  } catch { return { ok: false, fields: [], alternatives: null, reason: 'parse-error' }; }
}

// An anchor stem must start a word: "verif" must not be satisfied by "unverified", nor "cause" by "because".
const hasAnchor = (low, a) => { for (let i = low.indexOf(a); i !== -1; i = low.indexOf(a, i + 1)) { if (i === 0 || !/\p{L}/u.test(low[i - 1])) return true; } return false; };
const missingOf = (fields, low) => fields.filter((f) => !f.anchors.some((a) => hasAnchor(low, a))).map((f) => f.label);

// The anchors are English words, so a reply written in Vietnamese, Chinese, ... cannot be judged by them.
// Quoted messages and code are someone else's words: only the reply's own prose says what language it is in.
// A single quote opens or closes only beside a non-letter, so "don't" and "it's" stay prose. Table rows and bold
// spans carry messages and file contents as often as the writer's own words.
const ownProse = (text) => text.replace(/(```|~~~)[\s\S]*?(?:\1|(?![\s\S]))|`[^`\n]*`|"[^"\n]{0,500}"|“[^”\n]{0,500}”|«[^»\n]{0,500}»|(?<![\p{L}\p{N}])['‘][^'’\n]{0,500}['’](?![\p{L}\p{N}])|^[ \t]*(?:>.*|\|.*\|[ \t]*)$|\*\*[^*\n]{0,500}\*\*/gmu, ' ');
const nonEnglish = (raw) => {
  const lettersOf = (s) => s.normalize('NFC').match(/\p{L}/gu) || [];
  let letters = lettersOf(ownProse(raw));
  if (!letters.length) letters = lettersOf(raw); // a reply that is only a table or one bold block is still its own words
  return letters.length > 0 && letters.filter((c) => c > '\x7f').length / letters.length > 0.08;
};
const verdictOf = (missing, text) => (missing.length && nonEnglish(text) ? { ok: true, missing: [], checked: false, reason: 'language' } : { ok: missing.length === 0, missing, checked: true });

export function checkReply(contract, text) {
  if (!contract?.ok) return { ok: true, missing: [], checked: false };
  const low = String(text ?? '').toLowerCase();
  if (contract.alternatives) {
    const scored = contract.alternatives.map((a) => ({ a, missing: missingOf(a.fields, low) }));
    const best = scored.reduce((x, y) => (y.missing.length < x.missing.length ? y : x));
    return verdictOf(best.missing, low);
  }
  return verdictOf(missingOf(contract.fields, low), low);
}

export function auditPlaybook(raw, fileName = '') {
  const issues = [];
  const text = String(raw ?? '').replace(/\r\n/g, '\n');
  const id = text.match(/^id:\s*(\S+)/m)?.[1] || null;
  const base = String(fileName).replace(/\.md$/, '');
  if (!id) issues.push('no-id');
  else if (base && id !== base) issues.push('id-filename-mismatch');
  const body = stripFrontmatter(text);
  const nums = [...body.matchAll(/^(\d+)\.\s/gm)].map((m) => Number(m[1]));
  if (!nums.length) issues.push('no-numbered-steps');
  else if (nums.some((n, i) => n !== i + 1)) issues.push('steps-not-consecutive');
  const c = parseReplyContract(text);
  if (!c.ok) issues.push(c.reason === 'no-reply' ? 'no-reply' : 'reply-unparseable');
  else if (nums.length) {
    // every Reply section should be producible from the steps/prose before it
    const before = body.slice(0, body.search(/^Reply:/m)).toLowerCase();
    const flat = c.alternatives ? c.alternatives.flatMap((a) => a.fields) : c.fields;
    const orphans = flat.filter((f) => !/^what /i.test(f.label) && !f.anchors.some((a) => before.includes(a))).map((f) => f.label);
    if (orphans.length) issues.push(`reply-not-in-steps:${orphans.join('|')}`);
  }
  return { id, issues };
}

// Host transcript JSONL tail -> text of the last assistant message that has text blocks.
export function lastAssistantText(transcriptPath, { maxBytes = 262144 } = {}) {
  try {
    const st = fs.statSync(transcriptPath);
    const fd = fs.openSync(transcriptPath, 'r');
    try {
      const len = Math.min(st.size, maxBytes);
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      const lines = buf.toString('utf8').split('\n').filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i -= 1) {
        let e; try { e = JSON.parse(lines[i]); } catch { continue; }
        // Claude Code {type:'assistant',message}, omp {type:'message',message:{role:'assistant'}}, Codex rollout
        // {type:'response_item',payload:{type:'message',role:'assistant'}}
        const msg = e?.type === 'assistant' ? e.message
          : (e?.type === 'message' && e.message?.role === 'assistant') ? e.message
            : (e?.type === 'response_item' && e.payload?.type === 'message' && e.payload.role === 'assistant') ? e.payload : null;
        if (!msg) continue;
        const c = msg.content;
        const t = typeof c === 'string' ? c : Array.isArray(c) ? c.filter((b) => b?.type === 'text' || b?.type === 'output_text').map((b) => b.text).join('\n') : '';
        if (t.trim()) return t;
      }
    } finally { fs.closeSync(fd); }
  } catch { /* unreadable transcript: no check */ }
  return '';
}
