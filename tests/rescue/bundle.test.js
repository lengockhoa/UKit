import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { RESCUE, tmpProject, rm } from './wpR3Helpers.js';

const bd = await import(pathToFileURL(path.join(RESCUE, 'bundle.mjs')).href);
const roots = [];
afterEach(() => { while (roots.length) rm(roots.pop()); });

const git = { ok: true, head: 'a'.repeat(40), branch: 'main', dirty: 0, dirtyPaths: [] };
const prompt = (n, text) => ({ kind: 'prompt', id: `T${n}`, text, class: 'RECOVERED_FROM_SOURCE', supersedes: false });
const recon = (items, extra = {}) => ({ projectRoot: '/x/proj', sessionId: 'sess1', git, identityMismatch: [], ownerStop: false, items, ...extra });

describe('buildBundle / writeBundle (WP-R3)', () => {
  it('has the authoritative header, verify-HEAD instruction and respects L1/L2 budgets', () => {
    const items = Array.from({ length: 40 }, (_, i) => prompt(i + 1, `requirement ${i} ${'z'.repeat(900)}`));
    const b = bd.buildBundle(recon(items));
    expect(b.text.startsWith(bd.HEADER)).toBe(true);
    expect(b.text).toContain('before mutating');
    expect(b.layers.L1.length).toBeLessThanOrEqual(1500);
    expect(b.layers.L2.length).toBeLessThanOrEqual(4500);
    expect(b.text.length).toBeLessThanOrEqual(6000);
    expect((b.layers.L2.match(/^- \[T\d+\]/gm) || []).length).toBeLessThanOrEqual(12);
    expect(b.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('case 21: a bundle larger than the session budget is clamped to maxChars and keeps the latest prompt id', () => {
    const items = Array.from({ length: 30 }, (_, i) => prompt(i + 1, `req ${'q'.repeat(800)}`));
    const b = bd.buildBundle(recon(items), { maxChars: 2000 });
    expect(b.text.length).toBeLessThanOrEqual(2000);
    expect(b.text).toContain('T30');
    expect(b.text).toContain(bd.HEADER);
  });

  it('is deterministic', () => {
    const items = [prompt(1, 'do the thing')];
    expect(bd.buildBundle(recon(items)).sha256).toBe(bd.buildBundle(recon(items)).sha256);
  });

  it('case 22: a superseding prompt is surfaced as a decision', () => {
    const items = [prompt(1, 'use postgres'), { ...prompt(2, 'actually use sqlite instead'), supersedes: true }];
    const b = bd.buildBundle(recon(items));
    expect(b.layers.L2).toContain('supersede');
    expect(b.layers.L2).toContain('[T2]');
  });

  it('identity mismatch produces RECONCILE BEFORE MUTATING in L1', () => {
    const b = bd.buildBundle(recon([prompt(1, 'go')], { identityMismatch: ['branch feat -> main'] }));
    expect(b.text).toContain('RECONCILE BEFORE MUTATING');
    expect(b.layers.L1).toContain('RECONCILE BEFORE MUTATING');
    expect(b.reconcile).toBe(true);
    expect(bd.buildBundle(recon([prompt(1, 'go')])).text).not.toContain('RECONCILE BEFORE MUTATING');
  });

  it('case 27: with no prompts the bundle says UNKNOWN and does not invent a goal', () => {
    const b = bd.buildBundle(recon([]));
    expect(b.layers.L1).toContain('UNKNOWN');
    expect(b.layers.L1).toContain('Do not invent');
  });

  it('STOP and blockers land in L1; completed todos are not presented as verified', () => {
    const items = [prompt(1, 'x'), { kind: 'denied', text: 'git push', class: 'BLOCKED' }, { kind: 'todo', text: 'ship it', status: 'completed', class: 'INFERRED_UNVERIFIED' }];
    const b = bd.buildBundle(recon(items, { ownerStop: true }));
    expect(b.layers.L1).toContain('STOP:');
    expect(b.layers.L1).toContain('BLOCKED: git push');
    expect(b.layers.L2).toContain('NOT verified');
  });

  it('writeBundle writes bundle-<sha8>.md and latest.json with the WP-R4 contract', async () => {
    const root = tmpProject({ git: false });
    roots.push(root);
    const b = bd.buildBundle(recon([prompt(1, 'hello')]));
    const w = await bd.writeBundle(root, b);
    expect(path.basename(w.bundlePath)).toBe(`bundle-${b.sha256.slice(0, 8)}.md`);
    expect(fs.readFileSync(w.bundlePath, 'utf8')).toBe(b.text);
    const latest = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/rescue/latest.json'), 'utf8'));
    expect(Object.keys(latest).sort()).toEqual(['bundlePath', 'createdAt', 'sessionId', 'sha256']);
    expect(latest).toMatchObject({ bundlePath: w.bundlePath, sha256: b.sha256, sessionId: 'sess1' });
  });
});
