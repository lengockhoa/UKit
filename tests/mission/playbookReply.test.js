// V5-06: Reply contract parser, checker, audit (pure functions).
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseReplyContract, checkReply, auditPlaybook, lastAssistantText } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_user/playbooks');
const read = (f) => fs.readFileSync(path.join(DIR, f), 'utf8');

describe('parseReplyContract', () => {
  it('extracts bug-fix fields', () => {
    const c = parseReplyContract(read('bug-fix.md'));
    expect(c.fields.map((x) => x.label.split(' —')[0])).toEqual(['what was broken', 'root cause', 'fix', 'every same-cause path fixed', 'how verified']);
  });
  it('splits labelled alternatives (session-pickup)', () => {
    const c = parseReplyContract(read('session-pickup.md'));
    expect(c.alternatives.map((a) => a.label)).toEqual(['for resume', 'for suspend']);
  });
  it('is not confused by commas inside parentheses or backticks', () => {
    const c = parseReplyContract('---\nid: x\n---\n1. a\nReply: the removal (and why, when), `a,b` list, the rest.\n');
    expect(c.fields).toHaveLength(3);
  });
  it('reports no-reply / no-fields', () => {
    expect(parseReplyContract('1. step').reason).toBe('no-reply');
    expect(parseReplyContract('Reply: .\n').ok).toBe(false);
  });
  it('handles CRLF and a Reply on the last line without trailing newline', () => {
    expect(parseReplyContract('---\r\nid: x\r\n---\r\n1. a\r\nReply: what moved, the proof').fields).toHaveLength(2);
  });
});

describe('checkReply', () => {
  const c = parseReplyContract(read('bug-fix.md'));
  it('passes a reply covering every section', () => {
    expect(checkReply(c, 'Broken: X crashed. Root cause: stale cache. Fix: clear it. Verified: repro now passes.').ok).toBe(true);
  });
  it('lists the missing sections', () => {
    const r = checkReply(c, 'The root cause was a stale cache and the fix clears it.');
    expect(r.ok).toBe(false);
    expect(r.missing.join(' ')).toMatch(/broken/);
    expect(r.missing.join(' ')).toMatch(/verified/);
  });
  it('accepts either alternative and reports the closer one', () => {
    const p = parseReplyContract(read('session-pickup.md'));
    expect(checkReply(p, 'The cursor I verified, and evidence the worktree agrees with it.').ok).toBe(true);
    expect(checkReply(p, 'unrelated words').ok).toBe(false);
  });
  it('is a no-op for an unparsed contract', () => {
    expect(checkReply({ ok: false }, 'x')).toEqual({ ok: true, missing: [], checked: false });
  });
});

describe('auditPlaybook', () => {
  it('flags id/filename mismatch, step gaps and missing Reply', () => {
    expect(auditPlaybook('---\nid: a\n---\n1. x\n3. y\n', 'b.md').issues).toEqual(['id-filename-mismatch', 'steps-not-consecutive', 'no-reply']);
  });
  it('flags a Reply section no step can produce', () => {
    const r = auditPlaybook('---\nid: a\n---\n1. build it\nReply: the zebra census, build result.\n', 'a.md');
    expect(r.issues.some((i) => i.startsWith('reply-not-in-steps') && i.includes('zebra'))).toBe(true);
  });
});

describe('lastAssistantText', () => {
  it('returns the last assistant text block from a JSONL tail', () => {
    const f = path.join(fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'pbr-')), 't.jsonl');
    fs.writeFileSync(f, [
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'first' }] } }),
      JSON.stringify({ type: 'user', message: { content: 'q' } }),
      JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use' }, { type: 'text', text: 'final answer' }] } }),
      'not json',
    ].join('\n'));
    try { expect(lastAssistantText(f)).toBe('final answer'); } finally { fs.rmSync(path.dirname(f), { recursive: true, force: true }); }
    expect(lastAssistantText('/nonexistent/x')).toBe('');
  });
  it('reads omp and Codex rollout transcript shapes', () => {
    const d = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'pbr-'));
    try {
      const omp = path.join(d, 'omp.jsonl');
      fs.writeFileSync(omp, [JSON.stringify({ type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'omp final' }] } }), JSON.stringify({ type: 'custom', customType: 'session_exit' })].join('\n'));
      expect(lastAssistantText(omp)).toBe('omp final');
      const codex = path.join(d, 'codex.jsonl');
      fs.writeFileSync(codex, JSON.stringify({ type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'codex final' }] } }));
      expect(lastAssistantText(codex)).toBe('codex final');
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});
