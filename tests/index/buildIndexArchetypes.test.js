import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { INDEX_ARTIFACTS } from '../../src/index/paths.js';

let tmpDir;

const FILE_A = 'src/misc/PageA.js';
const FILE_B = 'src/misc/toolB.js';

const FIXTURE_FILES = {
  // `export default { name: 'UserPage' }` yields both a 'component-name' symbol
  // and the 'default' export, so classifyArchetypes must label it 'component'
  // only via the guarded s.name/s.type reads (no ARCHETYPE_RULE matches the path).
  [FILE_A]: `export default { name: 'UserPage' };\n`,
  [FILE_B]: `export function toolB() { return 1; }\n`,
};

async function loadClassifyArchetypes() {
  const mod = await import('../../src/index/buildIndex.js');
  return mod.classifyArchetypes;
}

function fileRecord(filePath) {
  return { filePath, domain: 'src', ext: '.js', mtimeMs: 1, size: 10 };
}

async function readArtifact(rootDir, artifactName) {
  const fullPath = path.join(rootDir, '.cache', 'index', artifactName);
  return JSON.parse(await fs.readFile(fullPath, 'utf8'));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-archetypes-'));
  for (const [rel, content] of Object.entries(FIXTURE_FILES)) {
    const fullPath = path.join(tmpDir, rel);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, content);
  }
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('classifyArchetypes symbol-name guard', () => {
  it('classifies string-named symbol rows unchanged (component signal via name)', async () => {
    const classifyArchetypes = await loadClassifyArchetypes();

    const archetypes = classifyArchetypes(
      [fileRecord(FILE_A), fileRecord(FILE_B)],
      [
        { filePath: FILE_A, name: 'UserPage', type: 'component-name' },
        { filePath: FILE_A, name: 'default', type: 'default-export' },
        { filePath: FILE_B, name: 'toolB', type: 'function' },
      ],
    );

    expect(archetypes).toEqual([
      { filePath: FILE_A, archetype: 'component' },
      { filePath: FILE_B, archetype: 'other' },
    ]);
  });

  it('treats a reused {name:null} symbol row as non-matching instead of throwing', async () => {
    const classifyArchetypes = await loadClassifyArchetypes();

    const archetypes = classifyArchetypes(
      [fileRecord(FILE_B)],
      [{ filePath: FILE_B, type: 'function', name: null }],
    );

    expect(archetypes).toEqual([{ filePath: FILE_B, archetype: 'other' }]);
  });

  it('skips a null symbol row instead of throwing', async () => {
    const classifyArchetypes = await loadClassifyArchetypes();

    const archetypes = classifyArchetypes(
      [fileRecord(FILE_B)],
      [null, { filePath: FILE_B, name: 'toolB', type: 'function' }],
    );

    expect(archetypes).toEqual([{ filePath: FILE_B, archetype: 'other' }]);
  });
});

describe('index build with corrupt reused symbols.json', () => {
  it('completes when prior symbols.json carries null and name:null rows', async () => {
    const first = await buildCodeIndex({ rootDir: tmpDir });
    expect(first.fileCount).toBeGreaterThan(0);

    // Corrupt the reused parsed artifact: a schema-current symbols.json whose
    // items array carries a null entry and a nameless row for a tracked file.
    // Deleting archetypes.json forces the rebuild to run classifyArchetypes on
    // the poisoned symbols instead of reusing the cached classification.
    const symbolsPath = path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.symbols);
    const symbolsArtifact = JSON.parse(await fs.readFile(symbolsPath, 'utf8'));
    symbolsArtifact.items.push(null);
    symbolsArtifact.items.push({ filePath: FILE_A, type: 'named-export', name: null });
    await fs.writeFile(symbolsPath, JSON.stringify(symbolsArtifact));
    await fs.rm(path.join(tmpDir, '.cache', 'index', INDEX_ARTIFACTS.archetypes), { force: true });

    const second = await buildCodeIndex({ rootDir: tmpDir });
    expect(second.fileCount).toBeGreaterThan(0);

    const archetypes = await readArtifact(tmpDir, INDEX_ARTIFACTS.archetypes);
    const pageA = archetypes.items.find((item) => item.filePath === FILE_A);
    const toolB = archetypes.items.find((item) => item.filePath === FILE_B);
    expect(pageA?.archetype).toBe('component');
    expect(toolB?.archetype).toBe('other');
  });
});
