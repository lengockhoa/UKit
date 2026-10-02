import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const LEGACY_INVENTORY_PREFIX = 'docs/AI_HANDOFF/inventory/';
const ARCHIVED_INVENTORY_PREFIX = 'docs/AI_HANDOFF/archive/cycle-91/inventory/';
const VERDICT_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/g0-verdict.md';
const MANIFEST_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/operation-capabilities.yaml';

// The 4 blueprint decision records adjudicated at G0 (SPEC §5 FR-007).
const DR_IDS = ['DR-03', 'DR-04', 'DR-06', 'DR-09'];
const VERDICTS = ['supported_path_found', 'deferred_capability'];
// Capabilities that must be covered (tested/observed) on ≥1 host before any
// `supported_path_found` verdict is legal (FR-007).
const REQUIRED_CAPS = ['operation-handle', 'completion-event', 'resume-continuation'];
const SUPPORT_STATES = ['tested', 'observed'];

function git(args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

// Files produced this cycle = added since the recorded baseline sha, plus
// untracked working-tree files (the executor's own uncommitted artifacts).
// Modified pre-existing files do NOT count as produced-this-cycle evidence.
function cycleProducedFiles(baselineSha) {
  const produced = new Set();
  const added = git(['diff', '--name-only', '--diff-filter=A', `${baselineSha}`, 'HEAD']);
  for (const line of added.split('\n')) if (line) produced.add(line);
  const untracked = git(['ls-files', '--others', '--exclude-standard']);
  for (const line of untracked.split('\n')) if (line) produced.add(line);
  return produced;
}

// True when ≥1 host has tested/observed cells covering handle+event+resume
// (the FR-007 precondition for any supported_path_found verdict).
function hostCoversHandleEventResume() {
  const manifest = yaml.parse(fs.readFileSync(abs(MANIFEST_PATH), 'utf8'));
  for (const host of Object.values(manifest.hosts || {})) {
    const caps = (host && host.capabilities) || {};
    if (REQUIRED_CAPS.every((c) => caps[c] && SUPPORT_STATES.includes(caps[c].state))) {
      return true;
    }
  }
  return false;
}

// Validate the g0-verdict doc text; returns problem strings (empty = valid).
// Doc contract (TASK-005 / FR-007): header with cycle C56 + date + baseline
// sha; one table row per DR-03/04/06/09 carrying
// {verdict, evidence: [refs], rationale}; every evidence ref resolves to a
// file produced this cycle; supported_path_found requires the FR-003
// capability precondition.
function validateVerdict(text) {
  const problems = [];
  if (typeof text !== 'string' || text.trim() === '') return ['verdict doc is empty'];

  // Header: cycle, date, baseline sha.
  if (!/\bC56\b/.test(text)) problems.push('header missing cycle id C56');
  if (!/\b\d{4}-\d{2}-\d{2}\b/.test(text)) problems.push('header missing date');
  const shaMatch = text.match(/\b[0-9a-f]{40}\b/);
  if (!shaMatch) {
    problems.push('header missing baseline sha (40-hex)');
  } else {
    try {
      git(['rev-parse', '--verify', `${shaMatch[0]}^{commit}`]);
    } catch {
      problems.push(`baseline sha ${shaMatch[0]} does not resolve to a real commit`);
    }
  }

  // Parse DR table rows: | DR-xx | verdict | evidence | rationale |
  const rows = {};
  for (const line of text.split('\n')) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    const id = cells[0] && cells[0].replace(/`/g, '');
    if (/^DR-\d+$/.test(id)) rows[id] = cells;
  }
  for (const id of DR_IDS) {
    if (!rows[id]) problems.push(`missing DR row: ${id}`);
  }

  // Cycle-produced file set (only when the baseline sha is usable).
  let produced = null;
  if (shaMatch) {
    try {
      git(['rev-parse', '--verify', `${shaMatch[0]}^{commit}`]);
      produced = cycleProducedFiles(shaMatch[0]);
    } catch {
      produced = null; // sha problem already reported above
    }
  }

  let anySupported = false;
  for (const id of DR_IDS) {
    const cells = rows[id];
    if (!cells) continue;
    const verdict = (cells[1] || '').replace(/`/g, '');
    if (!VERDICTS.includes(verdict)) {
      problems.push(`${id}: invalid verdict '${verdict || '(empty)'}'`);
    }
    if (verdict === 'supported_path_found') anySupported = true;

    const evidenceCell = cells[2] || '';
    const refs = [...evidenceCell.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    if (refs.length === 0) {
      problems.push(`${id}: no evidence refs`);
    }
    for (const rawRef of refs) {
      // The cycle's inventory was archived (cycle-91 close-out); the frozen verdict still cites
      // the pre-archive location, so resolve that prefix to where the files live now.
      const ref = rawRef.replace(LEGACY_INVENTORY_PREFIX, ARCHIVED_INVENTORY_PREFIX);
      if (path.isAbsolute(ref) || ref.includes('..')) {
        problems.push(`${id}: evidence ref is not a repo-relative path: ${ref}`);
        continue;
      }
      if (!fs.existsSync(abs(ref))) {
        problems.push(`${id}: evidence ref does not resolve: ${ref}`);
        continue;
      }
      if (produced && !produced.has(ref)) {
        problems.push(`${id}: evidence ref not produced this cycle: ${ref}`);
      }
    }

    if (!(cells[3] || '').trim()) {
      problems.push(`${id}: missing rationale`);
    }
  }

  // FR-007: supported_path_found requires a tested/observed cell covering
  // handle+event+resume for at least one host in the capability manifest.
  if (anySupported && !hostCoversHandleEventResume()) {
    problems.push(
      'supported_path_found claimed but no host has tested/observed ' +
        'operation-handle + completion-event + resume-continuation',
    );
  }

  return problems;
}

describe('g0 verdict doc (C56 / FR-007, FR-008)', () => {
  it('real g0-verdict doc validates: 4 DR rows, verdict vocabulary, every evidence ref resolves to a cycle-produced file', () => {
    const text = fs.readFileSync(abs(VERDICT_PATH), 'utf8');
    expect(validateVerdict(text)).toEqual([]);
  });

  it('edge: supported_path_found row whose evidence ref does not resolve is rejected, naming the DR id and bad ref', () => {
    const real = fs.readFileSync(abs(VERDICT_PATH), 'utf8');
    const broken = real.replace(
      /`docs\/AI_HANDOFF\/inventory\/operation-capability-matrix\.md`/,
      '`docs/AI_HANDOFF/inventory/NOPE.md`',
    );
    const problems = validateVerdict(broken);
    expect(problems.some((p) => p.includes('DR-03') && p.includes('inventory/NOPE.md'))).toBe(true);
  });

  it('edge: doc missing a DR row is rejected, naming the missing DR id', () => {
    const real = fs.readFileSync(abs(VERDICT_PATH), 'utf8');
    const broken = real
      .split('\n')
      .filter((l) => !/^\|\s*DR-09\s*\|/.test(l))
      .join('\n');
    const problems = validateVerdict(broken);
    expect(problems.some((p) => p.includes('missing DR row: DR-09'))).toBe(true);
  });

  it('edge: verdict outside the vocabulary is rejected, naming the DR id', () => {
    const real = fs.readFileSync(abs(VERDICT_PATH), 'utf8');
    const broken = real.replace(/\| DR-04 \| supported_path_found \|/, '| DR-04 | maybe_supported |');
    const problems = validateVerdict(broken);
    expect(problems.some((p) => p.includes('DR-04') && p.includes('maybe_supported'))).toBe(true);
  });
});
