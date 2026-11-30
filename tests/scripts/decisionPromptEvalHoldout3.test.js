import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const dataFile = path.join(root, 'scripts/bench/data/decision-holdout3.json');
const ALLOWED = ['Dismissed', 'Noted', 'Consider', 'Act on'];

describe('decision eval holdout3 (frozen real findings)', () => {
  const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));

  it('loads and is marked reviewed (or draft)', () => {
    expect(data.labels).toMatch(/^(reviewed: |draft-auto-from-sol-status)/);
    expect(data.cases.length).toBeGreaterThanOrEqual(30);
  });
  it('every case has an allowed label, bounded claim, unique id', () => {
    const ids = data.cases.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of data.cases) {
      expect(ALLOWED).toContain(c.expect);
      expect(ALLOWED).toContain(c.draftExpect);
      expect(c.claim.length).toBeGreaterThan(0);
      expect(c.claim.length).toBeLessThanOrEqual(300);
    }
  });
  it('--build-holdout3 refuses to overwrite a reviewed file without --force', () => {
    const before = fs.readFileSync(dataFile, 'utf8');
    let err;
    try { execFileSync('node', ['scripts/bench/decision-prompt-eval.mjs', '--build-holdout3'], { cwd: root, encoding: 'utf8', stdio: 'pipe' }); } catch (e) { err = e; }
    expect(err?.status).toBe(1);
    expect(String(err?.stderr)).toMatch(/refusing to overwrite reviewed/);
    expect(fs.readFileSync(dataFile, 'utf8')).toBe(before);
  });
  it('split holdout3 and all select the holdout3 cases (no network)', () => {
    const run = (split) => JSON.parse(execFileSync('node', ['scripts/bench/decision-prompt-eval.mjs', '--split', split, '--list-cases'], { cwd: root, encoding: 'utf8' }));
    expect(run('holdout3').cases).toBe(data.cases.length);
    expect(run('all').casesBySet.holdout3).toBe(data.cases.length);
  });
});
