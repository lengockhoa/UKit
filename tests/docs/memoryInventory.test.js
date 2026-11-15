// TASK-001 (C55 W0): doc-test for docs/design/memory-io-inventory.md.
// The live inventory moved out of docs/AI_HANDOFF/archive/cycle-91/ in 3.5.1: that tree is
// frozen history (tests/consistency/ompDocsSync.test.js), so a new src/core/memory module
// could not be recorded there. The archived copy stays as the 3.0.8 baseline.
// Fails if the reader/writer inventory table drifts from the required path list,
// grows an orphan src/core/memory module, or ships TBD/empty cells.

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const INVENTORY_PATH = path.join(
  REPO_ROOT,
  'docs/design/memory-io-inventory.md',
);

const EXPECTED_COLUMNS = [
  'path', 'kind', 'owner', 'fallback', 'mirror', 'cache',
  'import/export', 'flags', 'test-path',
];

const REQUIRED_PATHS = [
  'src/core/memory/deltaOverlays.js',
  'src/core/memory/hygiene.js',
  'src/core/memory/learningCandidates.js',
  'src/core/memory/migrate.js',
  'src/core/memory/recordStore.js',
  'src/core/memory/records.js',
  'src/core/memory/retrieval.js',
  'src/core/memory/store.js',
  'src/core/memory/storeV2.js',
  'src/core/memory/storeV2Loader.js',
  'src/core/memory/userMemory.js',
  'src/cli/commands/memory.js',
  'template_project/.claude/ukit/index/route-task.mjs',
  'template_project/.claude/ukit/runtime/reinject-context.mjs',
  'template_project/.claude/hooks/session-episode.sh',
  'template_project/.claude/hooks/session-episode-start.mjs',
];

const VALID_KINDS = new Set(['reader', 'writer', 'both']);

function readInventoryRows() {
  const text = fs.readFileSync(INVENTORY_PATH, 'utf8');
  const lines = text.split('\n');
  const tableLines = lines.filter((line) => line.trim().startsWith('|'));
  if (tableLines.length < 3) {
    throw new Error('inventory doc has no markdown table with header + separator + rows');
  }
  const splitRow = (line) =>
    line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  const header = splitRow(tableLines[0]);
  const rows = tableLines.slice(2).map(splitRow);
  return { header, rows };
}

describe('memory-io-inventory.md', () => {
  it('has the exact required column set', () => {
    const { header } = readInventoryRows();
    expect(header).toEqual(EXPECTED_COLUMNS);
  });

  it('covers all required paths', () => {
    const { rows } = readInventoryRows();
    const paths = new Set(rows.map((row) => row[0]));
    for (const required of REQUIRED_PATHS) {
      expect(paths.has(required), `missing inventory row for ${required}`).toBe(true);
    }
  });

  it('no orphan memory module', () => {
    const { rows } = readInventoryRows();
    const tableMemoryModules = new Set(
      rows
        .map((row) => row[0])
        .filter((p) => p.startsWith('src/core/memory/')),
    );
    const diskMemoryModules = new Set(
      fs
        .readdirSync(path.join(REPO_ROOT, 'src/core/memory'))
        .filter((name) => name.endsWith('.js'))
        .map((name) => `src/core/memory/${name}`),
    );
    expect(tableMemoryModules).toEqual(diskMemoryModules);
  });

  it('no TBD cells, test-path populated', () => {
    const { rows } = readInventoryRows();
    for (const row of rows) {
      expect(row.length, `row ${row[0]} has wrong cell count`).toBe(EXPECTED_COLUMNS.length);
      for (const cell of row) {
        expect(cell === '', `empty cell in row ${row[0]}`).toBe(false);
        expect(cell === 'TBD', `TBD cell in row ${row[0]}`).toBe(false);
        expect(cell === '?', `? cell in row ${row[0]}`).toBe(false);
      }
      expect(
        VALID_KINDS.has(row[1]),
        `row ${row[0]} kind must be reader|writer|both, got "${row[1]}"`,
      ).toBe(true);
      const testPath = row[8];
      if (testPath === 'no-test') continue;
      expect(
        testPath.startsWith('tests/'),
        `row ${row[0]} test-path must be a tests/ path or no-test, got "${testPath}"`,
      ).toBe(true);
      expect(
        fs.existsSync(path.join(REPO_ROOT, testPath)),
        `row ${row[0]} test-path ${testPath} does not exist on disk`,
      ).toBe(true);
    }
  });
});
