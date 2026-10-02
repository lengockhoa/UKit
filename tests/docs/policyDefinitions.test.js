// TASK-004 (C55 W0): doc-test for docs/AI_HANDOFF/archive/cycle-91/inventory/policy-definitions.md.
// Fails if any of the 7 locked policy keys is missing a definition/default/
// rationale/evidence field, if an evidence field is empty/TBD instead of the
// explicit `pending-W1`, or if an evidence pointer names a metric id that does
// not exist in baseline-report.json.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const POLICY_PATH = path.join(
  REPO_ROOT,
  'docs/AI_HANDOFF/archive/cycle-91/inventory/policy-definitions.md',
);
const BASELINE_PATH = path.join(
  REPO_ROOT,
  'docs/AI_HANDOFF/archive/cycle-91/inventory/baseline-report.json',
);

const REQUIRED_KEYS = [
  'current-recall',
  'missing-corrupt-fallback',
  'user-repo-precedence',
  'ttl',
  'episode-opt-in',
  'canary-cohort',
  'privacy-budget',
];

const REQUIRED_FIELDS = ['definition', 'default', 'rationale', 'evidence'];
const PENDING = 'pending-W1';

// Parse `## `<key>` sections, each a list of `- field: value` lines.
function readPolicyEntries() {
  const text = fs.readFileSync(POLICY_PATH, 'utf8');
  const entries = new Map();
  const sectionRe = /^##\s+`([^`]+)`\s*$/;
  const fieldRe = /^-\s+([a-z-]+):\s*(.*)$/;
  let current = null;
  for (const line of text.split('\n')) {
    const section = line.match(sectionRe);
    if (section) {
      current = section[1].trim();
      entries.set(current, {});
      continue;
    }
    if (line.startsWith('#')) {
      current = null;
      continue;
    }
    const field = line.match(fieldRe);
    if (current && field) {
      entries.get(current)[field[1]] = field[2].trim();
    }
  }
  return entries;
}

// Evidence value → list of tokens. Backtick-quoted ids are extracted; a bare
// value (e.g. pending-W1) is treated as a single token.
function evidenceTokens(value) {
  const quoted = [...value.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
  if (quoted.length > 0) return quoted;
  return value
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

// Valid evidence ids per TASK-004 §Test Cases: commands[].id ∪ latency keys ∪
// {writeBurst, corruptStore, pack}.
function readBaselineMetricIds() {
  const report = JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'));
  const ids = new Set();
  for (const cmd of report.commands ?? []) ids.add(cmd.id);
  for (const probe of Object.keys(report.latency ?? {})) ids.add(probe);
  for (const key of ['writeBurst', 'corruptStore', 'pack']) {
    if (report[key] !== undefined) ids.add(key);
  }
  return ids;
}

describe('policy-definitions.md', () => {
  it('all 7 policy keys defined', () => {
    const entries = readPolicyEntries();
    for (const key of REQUIRED_KEYS) {
      const entry = entries.get(key);
      expect(entry, `missing section for policy key ${key}`).toBeDefined();
      for (const field of REQUIRED_FIELDS) {
        expect(
          entry[field],
          `policy ${key} has empty/missing ${field}`,
        ).toBeTruthy();
      }
    }
  });

  it('missing evidence is explicit', () => {
    const entries = readPolicyEntries();
    for (const key of REQUIRED_KEYS) {
      const evidence = entries.get(key)?.evidence ?? '';
      expect(evidence === '', `policy ${key} evidence is empty`).toBe(false);
      expect(evidence === 'TBD', `policy ${key} evidence is TBD`).toBe(false);
      expect(evidence === '?', `policy ${key} evidence is ?`).toBe(false);
      const tokens = evidenceTokens(evidence);
      expect(
        tokens.length > 0,
        `policy ${key} evidence has no tokens`,
      ).toBe(true);
      for (const token of tokens) {
        expect(
          token === 'TBD' || token === '?',
          `policy ${key} evidence token "${token}" is a placeholder`,
        ).toBe(false);
      }
    }
  });

  it('evidence pointers resolve', () => {
    const entries = readPolicyEntries();
    const validIds = readBaselineMetricIds();
    for (const key of REQUIRED_KEYS) {
      const evidence = entries.get(key)?.evidence ?? '';
      for (const token of evidenceTokens(evidence)) {
        if (token === PENDING) continue;
        expect(
          validIds.has(token),
          `policy ${key} evidence "${token}" is not a baseline-report.json metric id`,
        ).toBe(true);
      }
    }
  });
});
