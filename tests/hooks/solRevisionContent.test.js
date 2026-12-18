// V5-07: candidate revision is content-based (no untracked-file mtime) and pre-existing findings are re-checked.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const RT = path.resolve('template_project/.claude/ukit/runtime');
const adv = await import(pathToFileURL(path.join(RT, 'sol-advisor.mjs')).href);

let tmp;
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solrev-')));
  fs.writeFileSync(path.join(tmp, 'a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

const ctx = (ledger) => adv.buildAdvisorContext({ projectRoot: tmp, sessionId: 'sess-rev', stage: 'implementation', question: 'ok?', ledger, verified: true });

describe('V5-07 content-based revision', () => {
  it('touching an untracked file without changing it keeps the revision', async () => {
    const f = path.join(tmp, 'new.js');
    fs.writeFileSync(f, 'x\n');
    const r1 = (await ctx()).binding.rev;
    const t = new Date(Date.now() + 60000);
    fs.utimesSync(f, t, t);
    expect((await ctx()).binding.rev).toBe(r1);
  });

  it('changing untracked content with the same size changes the revision', async () => {
    const f = path.join(tmp, 'new.js');
    fs.writeFileSync(f, 'x\n');
    const r1 = (await ctx()).binding.rev;
    fs.writeFileSync(f, 'y\n');
    expect((await ctx()).binding.rev).not.toBe(r1);
  });
});

describe('V5-07 pre-existing findings are bound', () => {
  it('an unbound finding is shown as re-check in the prompt', async () => {
    const c = await ctx({ findings: [{ id: 'F-old', kind: 'major', status: 'open', title: 'Old point' }], calls: [] });
    expect(c.text).toMatch(/F-old[^\n]*raised before revision binding[^\n]*re-check/);
  });

  it('an unbound resolved finding reopens when re-raised', () => {
    const ledger = [{ id: 'F-x', kind: 'major', status: 'resolved', title: 'Race in the writer' }];
    const { items } = adv.guardItems([{ kind: 'major', title: 'Race in the writer' }], ledger, { rev: 'abc+123' });
    expect(items).toHaveLength(1);
  });

  it('a resolved finding bound to the same revision stays resolved', () => {
    const ledger = [{ id: 'F-x', kind: 'major', status: 'resolved', title: 'Race in the writer', binding: { rev: 'abc+123' } }];
    const { items, dropped } = adv.guardItems([{ kind: 'major', title: 'Race in the writer' }], ledger, { rev: 'abc+123' });
    expect(items).toHaveLength(0);
    expect(dropped[0].reason).toBe('already-resolved');
  });
});
