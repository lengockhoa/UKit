import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-005 / FR-005: docs/AI_REPORT/AI_FREEZE_AUDIT.md is the failure-surface
// audit deliverable. Doc-contract checks only — the audit itself is evidence
// prose. Three contracts:
//   1. every required surface row exists with a verdict,
//   2. every verdict uses one of the four allowed labels,
//   3. `fixed` rows cite the TASK-00x that fixed them (traceability).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REPORT = path.join(root, 'docs', 'AI_REPORT', 'archive', '2026-09-20-AI_FREEZE_AUDIT.md');
const content = fs.readFileSync(REPORT, 'utf8');

const ALLOWED = [
  'fixed',
  'healthy-verified',
  "host-side-can't-fix",
  'needs_breakdown',
];

// Required surfaces from the task file (minimum row set).
const REQUIRED_SURFACES = [
  'completion-gate.sh',
  'stop-coordinator.mjs',
  'execution-ledger.mjs',
  'truncated',
  'bypassPermissions',
  'auto-allow-bash',
  'verification-guard',
  'stale-spec-guard',
  'handoff-model-guard',
  'skill-router',
  'task-watchdog',
  'vision-router',
  'context-window-guard',
  'project-important',
  'auto-prune-bash',
  'reset-compact-pressure',
  'handoff-resume',
  'session-episode',
  'reinject-context',
  'ukit-bridge.js',
  '.omp/config.yml',
  'opencode.json',
  'tool-call-serialization',
  'API',
];

describe('c33 — AI freeze audit report contract', () => {
  it('report exists and covers every required surface', () => {
    expect(fs.existsSync(REPORT), 'AI_FREEZE_AUDIT.md missing').toBe(true);
    for (const surface of REQUIRED_SURFACES) {
      expect(content, `missing required surface: ${surface}`).toContain(
        surface
      );
    }
  });

  it('every verdict is one of the four allowed labels', () => {
    // Collect the verdict cell of every markdown table row (2nd column).
    const rows = content
      .split('\n')
      .filter((l) => l.startsWith('|') && !/^\|[-\s|]+$/.test(l) && !/^\|\s*Surface/.test(l));
    expect(rows.length, 'no verdict rows found').toBeGreaterThan(10);
    for (const row of rows) {
      const cells = row.split('|').map((c) => c.trim());
      const verdict = cells[2] || '';
      const ok = ALLOWED.some((label) => verdict.includes(label));
      expect(ok, `unverdicted row: ${row.slice(0, 80)}`).toBe(true);
    }
  });

  it('fixed rows cite the TASK-00x that fixed them', () => {
    const rows = content
      .split('\n')
      .filter((l) => l.startsWith('|') && /\|\s*fixed\b/.test(l));
    expect(rows.length, 'no fixed rows found').toBeGreaterThan(3);
    for (const row of rows) {
      expect(row, `fixed row lacks TASK citation: ${row.slice(0, 80)}`).toMatch(
        /TASK-\d+/
      );
    }
  });

  it('needs_breakdown rows, if any, name a follow-up; none silently dropped', () => {
    const nb = content
      .split('\n')
      .filter((l) => l.startsWith('|') && l.includes('needs_breakdown'));
    for (const row of nb) {
      expect(row, 'needs_breakdown row without follow-up').toMatch(
        /TASK-|follow-up|next/i
      );
    }
  });

  it('proves the bypassPermissions deny row with test evidence', () => {
    const row = content
      .split('\n')
      .find((l) => l.startsWith('|') && l.includes('bypassPermissions'));
    expect(row, 'bypassPermissions row missing').toBeTruthy();
    expect(row).toContain('deny');
    expect(row).toMatch(/tests\//);
  });

  it('distinguishes hook-side fixes from host-side items', () => {
    expect(content).toContain("host-side-can't-fix");
    expect(content).toContain('healthy-verified');
    expect(content).toContain('fixed');
  });
});
