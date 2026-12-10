// @test-size medium
// V5-06 wave 10: playbooks resolve by precedence from the owning source, shipped playbooks audit clean, and the reply
// contract is checked against what the reply actually says (not just that a reply exists).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadRegistry } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { parseReplyContract, checkReply, auditPlaybook } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';

const BUILTIN = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const tmps = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w105pb-'))); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const put = (root, id, extra = '') => {
  const d = path.join(root, '.ukit', 'playbooks'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${id}.md`), `---\nid: ${id}\nlanes: [find-cause]\n---\n1. step ${extra}\nReply: what changed.\n`);
};

describe('V5-06 playbook ownership and precedence', () => {
  // V5-06 #109 #140
  it('a project playbook shadows the user and packaged one with the same id and reports its source', async () => {
    const proj = tmp(); const home = tmp();
    put(proj, 'bug-fix', 'project'); put(home, 'bug-fix', 'user');
    const rec = (await loadRegistry({ projectRoot: proj, homeDir: home, builtinDir: BUILTIN })).filter((r) => r.playbookId === 'bug-fix');
    expect(rec).toHaveLength(1);
    expect(rec[0].source).toBe('project');
    expect(rec[0].file).toBe(path.join(proj, '.ukit', 'playbooks', 'bug-fix.md'));
  });

  // V5-06 #109 #140
  it('the user playbook shadows the packaged one when no project copy exists', async () => {
    const home = tmp(); put(home, 'bug-fix', 'user');
    const rec = (await loadRegistry({ projectRoot: tmp(), homeDir: home, builtinDir: BUILTIN })).find((r) => r.playbookId === 'bug-fix');
    expect(rec.source).toBe('user');
  });

  // V5-06 #225
  it('the packaged playbook is used when neither a project nor a user copy exists', async () => {
    const rec = (await loadRegistry({ projectRoot: tmp(), homeDir: tmp(), builtinDir: BUILTIN })).find((r) => r.playbookId === 'bug-fix');
    expect(rec.source).toBe('builtin');
    expect(rec.file).toBe(path.join(BUILTIN, 'bug-fix.md'));
  });

  // V5-06 #225 #229
  it('a malformed override is reported as invalid and does not hide or replace the packaged playbook', async () => {
    const proj = tmp(); const d = path.join(proj, '.ukit', 'playbooks'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'bug-fix.md'), 'no frontmatter here\n');
    const recs = await loadRegistry({ projectRoot: proj, homeDir: null, builtinDir: BUILTIN });
    expect(recs.some((r) => r.frontmatterValid === false && r.reason === 'malformed-frontmatter' && r.source === 'project')).toBe(true);
    expect(recs.find((r) => r.playbookId === 'bug-fix').source).toBe('builtin');
  });

  // V5-06 #123
  it('every packaged playbook audits clean with canonical id, consecutive steps and a producible reply', () => {
    const files = fs.readdirSync(BUILTIN).filter((f) => f.endsWith('.md'));
    expect(files.length).toBeGreaterThan(15);
    for (const f of files) expect(auditPlaybook(fs.readFileSync(path.join(BUILTIN, f), 'utf8'), f), f).toEqual({ id: f.replace(/\.md$/, ''), issues: [] });
  });

  // V5-06 #123
  it('the audit flags an id that does not match its file name and non consecutive steps', () => {
    const raw = '---\nid: other\nlanes: [x]\n---\n1. a\n3. b\nReply: what changed.\n';
    const a = auditPlaybook(raw, 'bug-fix.md');
    expect(a.issues).toEqual(expect.arrayContaining(['id-filename-mismatch', 'steps-not-consecutive']));
  });
});

describe('V5-06 playbook reply contract', () => {
  const contract = (fields) => parseReplyContract(`---\nid: x\n---\n1. a\nReply: ${fields}.\n`);

  // V5-06 #121
  it('a reply that omits a contracted field is reported with that field named as missing', () => {
    const c = contract('root cause, the fix, verification result');
    expect(c.ok).toBe(true);
    const r = checkReply(c, 'The root cause was a null deref. The fix guards it.');
    expect(r.ok).toBe(false);
    expect(r.missing.length).toBe(1);
    expect(r.missing[0]).toMatch(/verification/i);
  });

  // V5-06 #121
  it('a reply covering every contracted field passes', () => {
    const c = contract('root cause, the fix, verification result');
    expect(checkReply(c, 'Root cause: null deref. Fix: guard added. Verification: repro passes.')).toEqual({ ok: true, missing: [], checked: true });
  });

  // V5-06 #121
  it('an anchor must start a word so unverified does not satisfy verification', () => {
    const c = contract('verification result');
    expect(checkReply(c, 'The change is unverified.').ok).toBe(false);
  });

  // V5-06 #121
  it('a playbook without a reply section yields an unchecked contract that never blocks', () => {
    const c = parseReplyContract('---\nid: x\n---\n1. a\n');
    expect(c.ok).toBe(false);
    expect(checkReply(c, 'anything')).toEqual({ ok: true, missing: [], checked: false });
  });

  // V5-06 #123
  it('every packaged playbook declares a parseable reply contract', () => {
    for (const f of fs.readdirSync(BUILTIN).filter((x) => x.endsWith('.md'))) {
      expect(parseReplyContract(fs.readFileSync(path.join(BUILTIN, f), 'utf8')).ok, f).toBe(true);
    }
  });
});
