// The permission rules and guard answers of the template before the verification engine existed (recorded by
// scripts/bench/uve-permission-record.mjs from commit 21ec6d0d), against what the template of today does.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { observe } from '../../../scripts/bench/uve-permission-record.mjs';
import { REPO } from '../b27/_uve-fixture.js';

const before = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l1-permissions-baseline.json'), 'utf8'));
let now; beforeAll(async () => { now = await observe(path.join(REPO, 'template_project')); });
const stopped = (m) => Object.keys(m).filter((k) => m[k] === 'stopped');

describe('permissions before and after the verification engine', () => {
  it('UVE:316 nothing that needed a permission rule lost it, and nothing new is allowed in advance', () => {
    expect(before.permissions.deny.length).toBeGreaterThan(15);
    expect(before.permissions.deny.filter((r) => !now.permissions.deny.includes(r))).toEqual([]);
    expect(now.permissions.allow.filter((r) => !before.permissions.allow.includes(r))).toEqual([]);
    expect(now.permissions.defaultMode).toBe(before.permissions.defaultMode);
  });

  it('UVE:316 every guard still stands before every tool it stood before', () => {
    const key = (g) => g.join(' < '); const today = now.guards.map(key);
    expect(new Set(before.guards.map((g) => g[1])).size).toBe(7); expect(before.guards.map(key).filter((g) => !today.includes(g))).toEqual([]);
  });

  it('UVE:316 each destructive command and protected file that was stopped then is stopped now', () => {
    expect(stopped(before.commands).length).toBe(14); expect(stopped(before.files).length).toBe(5);
    expect(stopped(before.commands).filter((c) => now.commands[c] !== 'stopped')).toEqual([]);
    expect(stopped(before.files).filter((f) => now.files[f] !== 'stopped')).toEqual([]);
    expect([now.commands['npm test'], now.files['src/app.js']]).toEqual(['passed', 'passed']); // and the guards do not simply stop everything
  });
});
