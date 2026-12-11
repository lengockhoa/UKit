// @test-size medium
// Independent review is bound to the exact requirement and candidate: findings reopen when either changes.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { load } from './w62SolHarness.js';

const adv = await load('sol-advisor.mjs');
const item = { kind: 'concern', title: 'Export drops the trailing newline in the csv writer' };
const resolved = (binding) => [{ id: adv.findingId(item), kind: 'concern', title: item.title, status: 'resolved', binding }];
const sh = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();

function repo() {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w132-sol-')));
  sh(d, 'init', '-q'); sh(d, 'config', 'user.email', 'w@example.invalid'); sh(d, 'config', 'user.name', 'w');
  fs.writeFileSync(path.join(d, 'a.js'), 'export const a = 1;\n'); sh(d, 'add', '.'); sh(d, 'commit', '-qm', 'init');
  return d;
}
const session = (ids) => ({ promptScope: 'session', prompts: ids.map((promptId) => ({ promptId })) });
const bindAt = (d, ids, fullHash) => adv.candidateBinding(d, session(ids), { fullHash });

describe('candidate and requirement binding of review findings', () => {
  // V5-01 #419 #418
  it('binds a bundle to head, dirty diff hash and prompt revisions of the exact candidate', () => {
    const d = repo();
    const h = 'f'.repeat(64);
    const b = bindAt(d, ['P-1', 'P-2'], h);
    expect(b.head).toBe(sh(d, 'rev-parse', 'HEAD'));
    expect(b.diffSha256).toBe(h);
    expect(b.promptRevs).toEqual(['P-1', 'P-2']);
    expect(b.worktree).toBe(d);
    expect(b.rev).toBe(`${b.head.slice(0, 8)}+${h.slice(0, 12)}`);
    fs.writeFileSync(path.join(d, 'a.js'), 'export const a = 2;\n'); sh(d, 'commit', '-qam', 'next');
    const b2 = bindAt(d, ['P-1', 'P-2'], h);
    expect(b2.rev).not.toBe(b.rev);
    expect(bindAt(d, ['P-1'], 'e'.repeat(64)).rev).not.toBe(b2.rev);
  });

  // V5-01 #419
  it('does not carry prompts of a non session scope into the binding', () => {
    const d = repo();
    const b = adv.candidateBinding(d, { promptScope: 'unverified-session', prompts: [{ promptId: 'P-9' }] }, { fullHash: 'a'.repeat(64) });
    expect(b.promptRevs).toEqual([]);
  });

  // V5-01 #418 #419
  it('keeps a resolved finding resolved when the same finding returns on the same candidate and requirements', () => {
    const led = resolved({ rev: 'r1', promptRevs: ['P-1'] });
    const r = adv.guardItems([item], led, { rev: 'r1', promptRevs: ['P-1'] });
    expect(r.items).toEqual([]);
    expect(r.dropped[0].reason).toBe('already-resolved');
  });

  // V5-01 #419
  it('reopens a resolved finding as candidate-changed when the candidate revision differs', () => {
    const r = adv.guardItems([item], resolved({ rev: 'r1', promptRevs: ['P-1'] }), { rev: 'r2', promptRevs: ['P-1'] });
    expect(r.items).toHaveLength(1);
    expect(r.items[0].reopenCause).toBe('candidate-changed');
    expect(r.items[0].escalated).toBe(true);
  });

  // V5-01 #419 #418
  it('reopens a resolved finding as requirement-changed when only the prompt revisions differ', () => {
    const r = adv.guardItems([item], resolved({ rev: 'r1', promptRevs: ['P-1'] }), { rev: 'r1', promptRevs: ['P-1', 'P-2'] });
    expect(r.items[0].reopenCause).toBe('requirement-changed');
  });

  // V5-01 #419
  it('reopens a resolved finding with no recorded binding as unbound instead of carrying it', () => {
    const r = adv.guardItems([item], resolved(undefined), { rev: 'r1', promptRevs: ['P-1'] });
    expect(r.items[0].reopenCause).toBe('unbound');
  });

  // V5-01 #419
  it('never reopens an open finding on a candidate change and drops the repeat as already raised', () => {
    const led = [{ ...resolved({ rev: 'r1' })[0], status: 'open' }];
    const r = adv.guardItems([item], led, { rev: 'r2', promptRevs: ['P-1'] });
    expect(r.items).toEqual([]);
    expect(r.dropped[0].reason).toBe('already-raised');
  });

  // V5-01 #419
  it('treats a rewording of a resolved finding as the same finding for reopening', () => {
    const reworded = { kind: 'concern', title: 'Export drops trailing newline in csv writer' };
    const r = adv.guardItems([reworded], resolved({ rev: 'r1', promptRevs: ['P-1'] }), { rev: 'r2', promptRevs: ['P-1'] });
    expect(r.items[0].id).toBe(adv.findingId(item));
    expect(r.items[0].reopenCause).toBe('candidate-changed');
  });
});
