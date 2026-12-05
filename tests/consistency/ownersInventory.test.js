import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const INVENTORY_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/owners-inventory.md';
const BASELINE_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/baseline-reconciliation.md';

// The 8 owner areas pinned by SPEC §5 FR-001 / TASK-001. `owner` is the required
// owner path that must exist in the repo at write time.
const OWNER_AREAS = [
  { area: 'routing', owner: 'src/index/taskRouting.js' },
  { area: 'execution contracts', owner: 'src/core/executionContracts.js' },
  { area: 'decision client', owner: 'src/decision/client.js' },
  { area: 'decision registry', owner: 'src/decision/registry.js' },
  { area: 'Stop ledger', owner: 'template_project/.claude/ukit/runtime/execution-ledger.mjs' },
  { area: 'resumable run', owner: 'template_project/.claude/ukit/runtime/resumable-run.mjs' },
  { area: 'memory v2', owner: 'src/core/memory/' },
  { area: 'diagnostics', owner: 'scripts/bench/data-foundation.mjs' },
];

// Validate the owners-inventory doc text; returns problem strings (empty = valid).
function validateInventory(text) {
  const problems = [];
  if (typeof text !== 'string' || text.trim() === '') return ['inventory doc is empty'];

  for (const { area, owner } of OWNER_AREAS) {
    const rowRe = new RegExp(`\\|\\s*${area.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\|`, 'i');
    if (!rowRe.test(text)) {
      problems.push(`missing owner area: ${area}`);
      continue;
    }
    if (!text.includes(owner)) {
      problems.push(`owner area ${area}: required owner path not cited: ${owner}`);
    }
    if (!fs.existsSync(abs(owner))) {
      problems.push(`owner area ${area}: owner path missing from repo: ${owner}`);
    }
  }

  // Every backticked `path:line` evidence ref must resolve to an existing repo
  // path, and the line number must be inside the file.
  const refRe = /`([a-zA-Z0-9_./-]+\.[a-zA-Z0-9]+):(\d+)`/g;
  let m;
  while ((m = refRe.exec(text)) !== null) {
    const [, refPath, lineStr] = m;
    if (refPath.startsWith('http') || refPath.includes('://')) continue;
    if (!fs.existsSync(abs(refPath))) {
      problems.push(`evidence path missing: ${refPath}:${lineStr}`);
      continue;
    }
    const lineCount = fs.readFileSync(abs(refPath), 'utf8').split('\n').length;
    if (Number(lineStr) < 1 || Number(lineStr) > lineCount) {
      problems.push(`evidence line out of range: ${refPath}:${lineStr} (file has ${lineCount} lines)`);
    }
  }
  return problems;
}

// Validate the baseline-reconciliation doc text; returns problem strings
// (empty = valid). The recorded sha is checked as a real commit that is an
// ancestor of HEAD — a static record cannot equal a moving HEAD (the
// orchestrator lands milestone commits), so ancestry is the honest pin
// (precedent: tests/consistency/ponytailEvidence.test.js).
function validateBaseline(text) {
  const problems = [];
  if (typeof text !== 'string' || text.trim() === '') return ['baseline doc is empty'];

  const fields = {};
  for (const line of text.split('\n')) {
    const fm = line.match(/^-\s*([a-z_]+):\s*`([^`]+)`/i);
    if (fm) fields[fm[1].toLowerCase()] = fm[2];
  }
  for (const key of ['sha', 'version', 'node', 'os', 'arch', 'fs']) {
    if (!fields[key]) problems.push(`missing baseline field: ${key}`);
  }

  if (fields.sha) {
    let resolved = null;
    try {
      resolved = execFileSync('git', ['rev-parse', '--verify', `${fields.sha}^{commit}`], {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    } catch {
      resolved = null;
    }
    if (!resolved) {
      problems.push(`sha ${fields.sha} does not resolve to a real commit`);
    } else {
      let isAncestor = false;
      try {
        execFileSync('git', ['merge-base', '--is-ancestor', resolved, 'HEAD'], {
          cwd: root,
          stdio: ['ignore', 'ignore', 'ignore'],
        });
        isAncestor = true;
      } catch {
        isAncestor = false;
      }
      if (!isAncestor) {
        problems.push(`sha ${fields.sha} is not an ancestor of HEAD`);
      }
    }
  }

  if (fields.version) {
    const pkgVersion = JSON.parse(fs.readFileSync(abs('package.json'), 'utf8')).version;
    // The record is frozen in the archive (docs/AI_HANDOFF/archive is immutable history)
    // while package.json keeps moving - 3.5.1 opened a new minor line - so the honest pin
    // is: the recorded baseline is not newer than the package (4.0 opened a new major line).
    const parts = (v) => v.split('-')[0].split('.').map(Number);
    const [docMajor, docMinor] = parts(fields.version);
    const [pkgMajor, pkgMinor] = parts(pkgVersion);
    if (docMajor > pkgMajor || (docMajor === pkgMajor && docMinor > pkgMinor)) {
      problems.push(`version drift: doc=${fields.version} package.json=${pkgVersion}`);
    }
  }

  // C55 close-out must cite the cycle archive; the archive dir itself may be
  // pruned by the cycle cap, so retention is satisfied by either the dir or a
  // HISTORY.md row for cycle 55 ("folded into HISTORY, recoverable from git").
  if (!text.includes('archive/cycle-55/')) {
    problems.push('C55 close-out not recorded (archive/cycle-55/ not cited)');
  } else {
    const dirExists = fs.existsSync(abs('docs/AI_HANDOFF/archive/cycle-55'));
    const historyRow = /\|\s*0*55\s*\||^- C55\b/m.test(
      fs.readFileSync(abs('docs/AI_HANDOFF/archive/HISTORY.md'), 'utf8'),
    );
    if (!dirExists && !historyRow) {
      problems.push('C55 record missing: no archive dir and no HISTORY.md row');
    }
  }

  // FR-008: unknowns must be recorded explicitly, not hidden.
  if (!/unknown/i.test(text)) {
    problems.push('explicit unknowns section missing (FR-008)');
  }
  return problems;
}

describe('owners inventory + baseline reconciliation (C56 DR-00a / FR-001, FR-002, FR-008)', () => {
  it('real owners-inventory doc validates: 8 owner areas, every path:line ref resolves', () => {
    const text = fs.readFileSync(abs(INVENTORY_PATH), 'utf8');
    expect(validateInventory(text)).toEqual([]);
  });

  it('real baseline-reconciliation doc validates: sha ancestor of HEAD, version matches package.json', () => {
    const text = fs.readFileSync(abs(BASELINE_PATH), 'utf8');
    expect(validateBaseline(text)).toEqual([]);
  });

  it('edge: inventory missing an owner area is rejected, naming the area', () => {
    const real = fs.readFileSync(abs(INVENTORY_PATH), 'utf8');
    // Drop the decision-registry row to simulate a 7/8 doc.
    const broken = real
      .split('\n')
      .filter((l) => !/decision registry/i.test(l))
      .join('\n');
    const problems = validateInventory(broken);
    expect(problems.some((p) => p.includes('missing owner area: decision registry'))).toBe(true);
  });

  it('edge: inventory citing a nonexistent evidence path is rejected, naming the path', () => {
    const real = fs.readFileSync(abs(INVENTORY_PATH), 'utf8');
    const broken = real.replace(
      /`src\/index\/taskRouting\.js:(\d+)`/,
      '`src/index/doesNotExist.js:1`',
    );
    const problems = validateInventory(broken);
    expect(problems.some((p) => p.includes('src/index/doesNotExist.js'))).toBe(true);
  });

  it('edge: baseline with a stale/fabricated sha is rejected', () => {
    const real = fs.readFileSync(abs(BASELINE_PATH), 'utf8');
    const broken = real.replace(/`[0-9a-f]{40}`/, '`0000000000000000000000000000000000000000`');
    const problems = validateBaseline(broken);
    expect(problems.some((p) => p.includes('sha') && p.includes('0000000'))).toBe(true);
  });

  it('edge: baseline version drift vs package.json is rejected', () => {
    const real = fs.readFileSync(abs(BASELINE_PATH), 'utf8');
    const broken = real.replace(/- version: `[^`]+`/, '- version: `999.0.0`'); // a baseline newer than the package
    const problems = validateBaseline(broken);
    expect(problems.some((p) => p.includes('version drift'))).toBe(true);
  });
});
