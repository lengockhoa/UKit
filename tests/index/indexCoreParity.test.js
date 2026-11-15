import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

import {
  extractSymbols as srcExtractSymbols,
  extractScriptContent as srcExtractScriptContent,
  buildCodeIndex as srcBuildCodeIndex,
} from '../../src/index/buildIndex.js';
import { getFileOutline as srcGetFileOutline } from '../../src/index/queryIndex.js';
import { INDEX_SCHEMA_VERSION as srcIndexSchemaVersion } from '../../src/index/paths.js';

import {
  extractSymbols as runtimeExtractSymbols,
  extractScriptContent as runtimeExtractScriptContent,
  buildCodeIndex as runtimeBuildCodeIndex,
  getFileOutline as runtimeGetFileOutline,
  queryCodeIndex as runtimeQueryCodeIndex,
  queryAnalog as runtimeQueryAnalog,
  resolveContext as runtimeResolveContext,
  triageBug as runtimeTriageBug,
  clearIndexArtifactCache as runtimeClearIndexArtifactCache,
  INDEX_SCHEMA_VERSION as runtimeIndexSchemaVersion,
  INDEX_ARTIFACTS as runtimeIndexArtifacts,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-core-parity-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('index-core mirror parity: schema version', () => {
  it('runtime mirror INDEX_SCHEMA_VERSION matches source', () => {
    expect(runtimeIndexSchemaVersion).toBe(srcIndexSchemaVersion);
  });
});

describe('index-core mirror parity: extractSymbols line/signature', () => {
  it('computes identical line and signature for export function, export class, arrow-const, and named-export', () => {
    const content = [
      'export function alpha() {',
      '  return 1;',
      '}',
      '',
      'export class Beta {',
      '  constructor() {}',
      '}',
      '',
      'const gamma = () => {',
      '  return 3;',
      '};',
      '',
      'const delta = gamma;',
      'export { delta as exportedDelta };',
      '',
    ].join('\n');

    const srcSymbols = srcExtractSymbols('src/fixtures/sample.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/sample.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
  });

  it('applies the same paren-depth signature scan to destructured defaults', () => {
    const content = 'export async function build({ root = process.cwd(), depth = 2 } = {}) {\n  return null;\n}\n';

    const srcSymbols = srcExtractSymbols('src/fixtures/defaults.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/defaults.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'build').signature)
      .toBe('export async function build({ root = process.cwd(), depth = 2 } = {})');
  });

  it('collapses a multi-line parameter list identically in both', () => {
    const content = [
      'export async function resolveContext({',
      '  rootDir = process.cwd(),',
      '  intent = \'\',',
      '  taskType = null,',
      '} = {}) {',
      '  return null;',
      '}',
      '',
    ].join('\n');

    const srcSymbols = srcExtractSymbols('src/fixtures/multiline.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/multiline.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'resolveContext').signature).toBe(
      'export async function resolveContext({ rootDir = process.cwd(), intent = \'\', taskType = null, } = {})',
    );
  });

  it('swallows the same body text in both when an expression balances only after several lines', () => {
    const content = [
      'const parsedBatch = (await Promise.all(batch.map(async (filePath) => {',
      '  const absolutePath = path.join(absoluteRoot, filePath);',
      '  return absolutePath;',
      '})));',
      '',
    ].join('\n');

    const srcSymbols = srcExtractSymbols('src/fixtures/body.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/body.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    // Not a callable signature, so it must not end with the arrow marker getFileOutline
    // filters on — that is what keeps it out of the rendered outline.
    expect(runtimeSymbols.find((s) => s.name === 'parsedBatch').signature.endsWith('=>')).toBe(false);
  });

  it('keeps the trailing => on arrow callables in both', () => {
    const content = 'const rows = (someInput ?? []);\nconst handler = (req, res) => rows;\n';

    const srcSymbols = srcExtractSymbols('src/fixtures/noise.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/noise.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
    expect(runtimeSymbols.find((s) => s.name === 'handler').signature.endsWith('=>')).toBe(true);
  });

  it('gives the synthetic default-export symbol null line and signature in both', () => {
    const content = `const value = 1;\nexport default value;\n`;

    const srcSymbols = srcExtractSymbols('src/fixtures/def.js', content);
    const runtimeSymbols = runtimeExtractSymbols('src/fixtures/def.js', content);

    expect(runtimeSymbols).toEqual(srcSymbols);
  });
});

describe('index-core mirror parity: the .vue line-offset trap (S1a)', () => {
  it('reports the same true file line for a symbol in the second <script> block', () => {
    const templateLines = Array.from({ length: 22 }, (_, i) => `  <div>filler ${i}</div>`).join('\n');
    const content = [
      '<script>',
      'export const firstBlockHelper = () => 1;',
      '</script>',
      '<template>',
      templateLines,
      '</template>',
      '<script setup>',
      'export function secondBlockHelper() {',
      '  return 2;',
      '}',
      '</script>',
      '',
    ].join('\n');

    const srcScriptContent = srcExtractScriptContent('src/views/Sample.vue', content);
    const runtimeScriptContent = runtimeExtractScriptContent('src/views/Sample.vue', content);
    expect(runtimeScriptContent).toBe(srcScriptContent);

    const srcSymbols = srcExtractSymbols('src/views/Sample.vue', srcScriptContent);
    const runtimeSymbols = runtimeExtractSymbols('src/views/Sample.vue', runtimeScriptContent);
    expect(runtimeSymbols).toEqual(srcSymbols);

    const srcSecondBlockHelper = srcSymbols.find((s) => s.name === 'secondBlockHelper');
    const runtimeSecondBlockHelper = runtimeSymbols.find((s) => s.name === 'secondBlockHelper');
    expect(runtimeSecondBlockHelper.line).toBe(srcSecondBlockHelper.line);
  });
});

describe('index-core mirror parity: getFileOutline', () => {
  it('returns identical outline entries for the same built index', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/outlined.js'),
      [
        'export function second() {',
        '  return 2;',
        '}',
        '',
        'export function first_declared_later_in_scan_order() {',
        '  return 1;',
        '}',
        '',
      ].join('\n'),
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js' });

    // Rebuild with the runtime mirror's builder to exercise the mirror end-to-end too.
    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/outlined.js' });

    expect(runtimeOutline).toEqual(srcOutline);
  });

  it('drops the same non-function callables from the outline in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/noise.js'),
      'const rows = (someInput ?? []);\nconst handler = (req, res) => rows;\n',
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/noise.js' });

    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/noise.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline.map((item) => item.name)).toEqual(['handler']);
  });

  it('drops the same body-swallowing expressions from the outline in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/iife.js'),
      [
        'const queryPromise = (async () => {',
        '  const files = await loadQuerySearchBundle(absoluteRoot);',
        '  return files;',
        '})();',
        '',
        'export function realFunction(input) {',
        '  return input;',
        '}',
        '',
      ].join('\n'),
    );

    await srcBuildCodeIndex({ rootDir: tmpDir });
    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/iife.js' });

    await runtimeBuildCodeIndex({ rootDir: tmpDir });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/iife.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline.map((item) => item.name)).toEqual(['realFunction']);
  });

  it('returns [] for an unknown file path in both', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/only.js'), 'export function only() {}\n');
    await srcBuildCodeIndex({ rootDir: tmpDir });

    const srcOutline = await srcGetFileOutline({ rootDir: tmpDir, filePath: 'src/does-not-exist.js' });
    const runtimeOutline = await runtimeGetFileOutline({ rootDir: tmpDir, filePath: 'src/does-not-exist.js' });

    expect(runtimeOutline).toEqual(srcOutline);
    expect(runtimeOutline).toEqual([]);
  });
});

// Discovery liveness parity (TASK-021) — the mirror must expose the same
// deadline ceiling and typed timeout error as the source module.
describe('index-core mirror parity: discovery liveness interface', () => {
  it('exposes the same deadline default and typed timeout error in source and mirror', async () => {
    const src = await import('../../src/index/buildIndex.js');
    const runtime = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');

    expect(typeof runtime.discoverProjectFiles).toBe('function');
    expect(runtime.DEFAULT_DISCOVERY_DEADLINE_MS).toBe(src.DEFAULT_DISCOVERY_DEADLINE_MS);

    const srcError = new src.IndexDiscoveryTimeoutError({ deadlineMs: 1000, phase: 'walk', elapsedMs: 1000 });
    const runtimeError = new runtime.IndexDiscoveryTimeoutError({ deadlineMs: 1000, phase: 'walk', elapsedMs: 1000 });
    expect(runtimeError.name).toBe(srcError.name);
    expect(runtimeError.code).toBe(srcError.code);
    expect(runtimeError.message).toBe(srcError.message);
    expect(runtimeError.deadlineMs).toBe(srcError.deadlineMs);
    expect(runtimeError.phase).toBe(srcError.phase);
    expect(runtimeError.elapsedMs).toBe(srcError.elapsedMs);
    expect(runtimeError.aborted).toBe(srcError.aborted);
  });
});

// I/O concurrency + cancellation parity (TASK-022) — the mirror must carry the
// same named constant, typed cancellation error, and worker-pool semantics.
describe('index-core mirror parity: I/O concurrency and cancellation', () => {
  it('exposes the same concurrency constant, typed cancellation error, and mapLimit semantics', async () => {
    const src = await import('../../src/index/buildIndex.js');
    const runtime = await import('../../template_project/.claude/ukit/index/lib/index-core.mjs');

    expect(runtime.INDEX_IO_CONCURRENCY).toBe(src.INDEX_IO_CONCURRENCY);
    expect(runtime.INDEX_IO_CONCURRENCY).toBeGreaterThan(0);
    expect(runtime.INDEX_PARSE_BATCH_SIZE).toBe(src.INDEX_PARSE_BATCH_SIZE);
    expect(typeof runtime.mapLimit).toBe('function');

    const srcError = new src.IndexCancelledError({ phase: 'parse' });
    const runtimeError = new runtime.IndexCancelledError({ phase: 'parse' });
    expect(runtimeError.name).toBe(srcError.name);
    expect(runtimeError.code).toBe(srcError.code);
    expect(runtimeError.message).toBe(srcError.message);
    expect(runtimeError.phase).toBe(srcError.phase);

    // Skip-and-continue: a rejected item becomes null while the pool finishes.
    const doubleOrFail = async (n) => {
      if (n === 3) throw new Error('skip me');
      return n * 2;
    };
    const srcResults = await src.mapLimit([1, 2, 3, 4], 2, doubleOrFail);
    const runtimeResults = await runtime.mapLimit([1, 2, 3, 4], 2, doubleOrFail);
    expect(runtimeResults).toEqual(srcResults);
    expect(runtimeResults).toEqual([2, 4, null, 8]);

    // Abort: queued work never starts and both pools reject with their own
    // identically-shaped typed error.
    for (const mod of [src, runtime]) {
      const controller = new AbortController();
      let calls = 0;
      const pending = mod.mapLimit(Array.from({ length: 50 }, (_, i) => i), 2, async () => {
        calls += 1;
        if (calls === 4) controller.abort();
        await new Promise((resolve) => setTimeout(resolve, 1));
        return calls;
      }, controller.signal, 'parity');
      await expect(pending).rejects.toBeInstanceOf(mod.IndexCancelledError);
      expect(calls).toBeLessThan(50);
    }
  });
});

// Refresh discovery snapshot parity (H09) — the new-interface functions are imported
// dynamically so a missing export fails only these tests instead of the whole file.
describe('index-core mirror parity: discovery snapshot reuse', () => {
  it('shares the discovery snapshot version between source and runtime mirror', async () => {
    const { DISCOVERY_SNAPSHOT_VERSION: srcDiscoverySnapshotVersion } = await import('../../src/index/buildIndex.js');
    const { DISCOVERY_SNAPSHOT_VERSION: runtimeDiscoverySnapshotVersion } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );

    expect(runtimeDiscoverySnapshotVersion).toBe(srcDiscoverySnapshotVersion);
  });

  it('builds identical files artifacts from a discovery snapshot in both', async () => {
    const { inspectIndexStaleness: srcInspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const { inspectIndexStaleness: runtimeInspectIndexStaleness } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );

    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/snapshotted.js'), 'export function snapshotted() {\n  return 1;\n}\n');

    const srcStaleness = await srcInspectIndexStaleness({ rootDir: tmpDir });
    expect(srcStaleness.stale).toBe(true);
    await srcBuildCodeIndex({ rootDir: tmpDir, discoverySnapshot: srcStaleness.snapshot });
    const srcFiles = JSON.parse(await fs.readFile(path.join(tmpDir, '.cache/index/files.json'), 'utf8'));

    const runtimeStaleness = await runtimeInspectIndexStaleness({ rootDir: tmpDir });
    expect(runtimeStaleness.stale).toBe(false);
    await fs.rm(path.join(tmpDir, '.cache'), { recursive: true, force: true });
    await runtimeBuildCodeIndex({ rootDir: tmpDir, discoverySnapshot: runtimeStaleness.snapshot });
    const runtimeFiles = JSON.parse(await fs.readFile(path.join(tmpDir, '.cache/index/files.json'), 'utf8'));

    expect(runtimeFiles.items).toEqual(srcFiles.items);
    expect(runtimeFiles.items.map((item) => item.filePath)).toContain('src/snapshotted.js');
  });

  // Review round 1 (H09) — both implementations must reject an uncontained
  // snapshot entry instead of indexing a path outside the snapshotted root.
  it('fails closed on a mutated or uncontained snapshot entry in both', async () => {
    const { inspectIndexStaleness: srcInspectIndexStaleness } = await import('../../src/index/buildIndex.js');
    const { inspectIndexStaleness: runtimeInspectIndexStaleness } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );

    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-outside-'));
    try {
      await fs.writeFile(path.join(outsideDir, 'foreign.js'), 'export function foreignHelper() {\n  return 7;\n}\n');

      for (const [buildCodeIndex, inspectIndexStaleness] of [
        [srcBuildCodeIndex, srcInspectIndexStaleness],
        [runtimeBuildCodeIndex, runtimeInspectIndexStaleness],
      ]) {
        const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-containment-'));
        try {
          await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
          await fs.writeFile(path.join(repoDir, 'src/kept.js'), 'export function kept() {\n  return 1;\n}\n');

          const { snapshot } = await inspectIndexStaleness({ rootDir: repoDir });
          expect(Object.isFrozen(snapshot.files[0])).toBe(true);
          expect(() => {
            snapshot.files[0].absolutePath = path.join(outsideDir, 'foreign.js');
          }).toThrow(TypeError);

          const forged = {
            ...snapshot,
            files: [{ ...snapshot.files[0], absolutePath: path.join(outsideDir, 'foreign.js') }],
          };
          await buildCodeIndex({ rootDir: repoDir, discoverySnapshot: forged });

          const symbols = JSON.parse(await fs.readFile(path.join(repoDir, '.cache/index/symbols.json'), 'utf8'));
          expect(symbols.items.some((item) => item.name === 'foreignHelper')).toBe(false);
          // The forged snapshot was discarded, so the real root was rediscovered.
          expect(symbols.items.some((item) => item.name === 'kept')).toBe(true);
        } finally {
          await fs.rm(repoDir, { recursive: true, force: true });
        }
      }
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }
  });

  it('costs the runtime mirror two Git invocations for a changed-source refresh too', async () => {    const { inspectIndexStaleness: runtimeInspectIndexStaleness } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );

    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-index-core-parity-git-'));
    const runGit = (args) => execFileSync('git', args, { cwd: repoDir, stdio: 'ignore' });
    runGit(['init']);
    runGit(['config', 'user.email', 'ukit-parity-test@example.com']);
    runGit(['config', 'user.name', 'UKit Parity Test']);
    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(repoDir, 'src/alpha.js'), 'export function alpha() {\n  return 1;\n}\n');
    runGit(['add', '.']);
    runGit(['commit', '-m', 'fixture']);

    const fakeBin = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-fake-git-bin-'));
    const logFile = path.join(fakeBin, 'calls.log');
    const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
    const wrapper = [
      '#!/bin/sh',
      'printf "%s\\n" "$*" >> "$GIT_CALL_LOG_FILE"',
      `exec "${realGit}" "$@"`,
      '',
    ].join('\n');
    await fs.writeFile(path.join(fakeBin, 'git'), wrapper, { mode: 0o755 });

    const previousPath = process.env.PATH;
    const previousLogFile = process.env.GIT_CALL_LOG_FILE;

    try {
      // Build the first index with the real git so the counted window covers
      // only the refresh (stale-check + rebuild) after the source change.
      await runtimeBuildCodeIndex({ rootDir: repoDir });
      await fs.appendFile(path.join(repoDir, 'src/alpha.js'), '\nexport const marker = 1;\n');

      process.env.PATH = `${fakeBin}${path.delimiter}${previousPath}`;
      process.env.GIT_CALL_LOG_FILE = logFile;

      const staleness = await runtimeInspectIndexStaleness({ rootDir: repoDir });
      expect(staleness.stale).toBe(true);
      await runtimeBuildCodeIndex({ rootDir: repoDir, discoverySnapshot: staleness.snapshot });

      const raw = await fs.readFile(logFile, 'utf8');
      // The edit graph's co-change mining (HEAD + one bounded log) is not discovery; every other call still counts.
      const gitCalls = (raw.trim() === '' ? [] : raw.trim().split('\n'))
        .filter((c) => c !== 'rev-parse HEAD' && !c.includes('log --no-renames --name-only --format=@@%H'));
      expect(gitCalls).toEqual(['ls-files -z', 'ls-files -z --others --exclude-standard']);
    } finally {
      if (previousPath === undefined) {
        delete process.env.PATH;
      } else {
        process.env.PATH = previousPath;
      }
      if (previousLogFile === undefined) {
        delete process.env.GIT_CALL_LOG_FILE;
      } else {
        process.env.GIT_CALL_LOG_FILE = previousLogFile;
      }
      await fs.rm(fakeBin, { recursive: true, force: true });
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });
});

// Corrupt reused-artifact parity (TASK-008 fix round 1) — the installed mirror
// must tolerate the same poisoned symbols.json rows as src/index/buildIndex.js:
// a null entry crashes the reuse-site groupBy key fns, and a {name:null} row
// crashes classifyArchetypes' s.name.toLowerCase() deref.
describe('index-core mirror parity: corrupt reused symbols.json', () => {
  it('runtime build completes when prior symbols.json carries null and name:null rows', async () => {
    const fileA = 'src/misc/PageA.js';
    const fileB = 'src/misc/toolB.js';
    await fs.mkdir(path.join(tmpDir, 'src/misc'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, fileA), `export default { name: 'UserPage' };\n`);
    await fs.writeFile(path.join(tmpDir, fileB), `export function toolB() { return 1; }\n`);

    const first = await runtimeBuildCodeIndex({ rootDir: tmpDir });
    expect(first.fileCount).toBeGreaterThan(0);

    // Deleting archetypes.json forces the rebuild to run classifyArchetypes on
    // the poisoned symbols instead of reusing the cached classification.
    const symbolsPath = path.join(tmpDir, '.cache', 'index', runtimeIndexArtifacts.symbols);
    const symbolsArtifact = JSON.parse(await fs.readFile(symbolsPath, 'utf8'));
    symbolsArtifact.items.push(null);
    symbolsArtifact.items.push({ filePath: fileA, type: 'named-export', name: null });
    await fs.writeFile(symbolsPath, JSON.stringify(symbolsArtifact));
    await fs.rm(path.join(tmpDir, '.cache', 'index', runtimeIndexArtifacts.archetypes), { force: true });

    const second = await runtimeBuildCodeIndex({ rootDir: tmpDir });
    expect(second.fileCount).toBeGreaterThan(0);

    const archetypes = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', runtimeIndexArtifacts.archetypes), 'utf8'),
    );
    expect(archetypes.items.find((item) => item.filePath === fileA)?.archetype).toBe('component');
    expect(archetypes.items.find((item) => item.filePath === fileB)?.archetype).toBe('other');
  });
});

// Shape-corrupt artifact parity (TASK-007 fix round 2) — the installed mirror
// executes `ukit index query|context|triage`, so it must tolerate the same
// poisoned item-row fields as src: analogs: 42 on a valid analogs.json row and
// relations.styles: 42 on a valid relations.json row. `?? []` never fires on
// truthy non-arrays, so an unguarded .slice/for..of throws a TypeError.
describe('index-core mirror parity: shape-corrupt item-row fields', () => {
  let indexDir;

  beforeEach(async () => {
    indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
    await fs.writeFile(path.join(indexDir, runtimeIndexArtifacts.analogs), JSON.stringify({
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { filePath: 'src/core/corrupt.js', analogs: 42 },
        { filePath: 'src/core/ok.js', analogs: [{ filePath: 'src/core/twinGuard.js', score: 0.9 }] },
      ],
    }));
    await fs.writeFile(path.join(indexDir, runtimeIndexArtifacts.relations), JSON.stringify({
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { filePath: 'src/core/corrupt.js', relations: { styles: 42, tests: ['tests/core/corrupt.test.js'] } },
      ],
    }));
  });

  afterEach(() => {
    runtimeClearIndexArtifactCache();
  });

  it('runtime queryAnalog coerces a non-array analogs field', async () => {
    expect(await runtimeQueryAnalog({ rootDir: tmpDir, filePath: 'src/core/corrupt.js' })).toEqual([]);
    expect((await runtimeQueryAnalog({ rootDir: tmpDir, filePath: 'src/core/ok.js' })).map((a) => a.filePath))
      .toEqual(['src/core/twinGuard.js']);
  });

  it('runtime resolveContext coerces a non-array relations.styles field', async () => {
    const result = await runtimeResolveContext({
      rootDir: tmpDir,
      targetFile: 'src/core/corrupt.js',
      intent: 'fix typo',
    });

    expect(result.styleFiles).toEqual([]);
    expect(result.relatedTests).toEqual(['tests/core/corrupt.test.js']);
  });

  it('runtime triageBug and inferRelatedTests survive non-array analogs values', async () => {
    const report = await runtimeTriageBug({ rootDir: tmpDir, signature: 'corrupt returns undefined' });

    expect(report).toBeTruthy();
    expect(Array.isArray(report.analogFiles)).toBe(true);
    expect(Array.isArray(report.suspectFiles)).toBe(true);
  });
});

// Artifact-integrity parity (TASK-C92-007, case 9) — the mirror must carry the
// same three fixes as src/index/buildIndex.js: the build lock, the
// count-mismatch diagnostic, and the schema-mismatch staleness verdict.
describe('index-core mirror parity: artifact integrity (C92-B)', () => {
  const FIXTURE = {
    'src/core/alpha.js': 'export function alphaOne() {\n  return 1;\n}\n',
    'src/core/beta.js': 'export function betaOne() {\n  return 2;\n}\n',
  };

  async function seedFixture(rootDir) {
    for (const [relativePath, content] of Object.entries(FIXTURE)) {
      const absolutePath = path.join(rootDir, relativePath);
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, content);
    }
  }

  async function readArtifact(rootDir, name) {
    return JSON.parse(await fs.readFile(path.join(rootDir, '.cache', 'index', name), 'utf8'));
  }

  async function rewriteSchemaVersions(rootDir, schemaVersion) {
    const indexDir = path.join(rootDir, '.cache', 'index');
    for (const name of await fs.readdir(indexDir)) {
      if (!name.endsWith('.json')) continue;
      const artifactPath = path.join(indexDir, name);
      const artifact = JSON.parse(await fs.readFile(artifactPath, 'utf8'));
      artifact.schemaVersion = schemaVersion;
      await fs.writeFile(artifactPath, JSON.stringify(artifact, null, 2));
    }
  }

  it('reports schema-mismatched indexes stale in both directions, like src', async () => {
    const { isIndexStale: srcIsIndexStale } = await import('../../src/index/buildIndex.js');
    const { isIndexStale: runtimeIsIndexStale } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );

    for (const [label, buildCodeIndex, isIndexStale] of [
      ['src', srcBuildCodeIndex, srcIsIndexStale],
      ['runtime', runtimeBuildCodeIndex, runtimeIsIndexStale],
    ]) {
      const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-schema-'));
      try {
        await seedFixture(repoDir);
        await buildCodeIndex({ rootDir: repoDir });
        expect(await isIndexStale({ rootDir: repoDir }), `${label} fresh`).toBe(false);

        for (const version of [runtimeIndexSchemaVersion - 1, runtimeIndexSchemaVersion + 1]) {
          await rewriteSchemaVersions(repoDir, version);
          expect(await isIndexStale({ rootDir: repoDir }), `${label} schema ${version}`).toBe(true);
          await buildCodeIndex({ rootDir: repoDir });
          const meta = await readArtifact(repoDir, 'meta.json');
          expect(meta.schemaVersion, `${label} repaired to current schema`).toBe(runtimeIndexSchemaVersion);
        }
      } finally {
        await fs.rm(repoDir, { recursive: true, force: true });
      }
    }
  });

  it('names the artifactItemCounts mismatch on the mirror full-rebuild summary too', async () => {
    const { buildCodeIndex: runtimeBuild, INDEX_ARTIFACTS: artifacts } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-counts-'));
    try {
      await seedFixture(repoDir);
      await runtimeBuild({ rootDir: repoDir });

      const metaPath = path.join(repoDir, '.cache', 'index', 'meta.json');
      const meta = await readArtifact(repoDir, 'meta.json');
      const files = await readArtifact(repoDir, 'files.json');
      meta.artifactItemCounts[artifacts.files] = files.items.length - 1;
      await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

      const summary = await runtimeBuild({ rootDir: repoDir, changedFiles: ['src/core/alpha.js'] });
      expect(summary.mode).toBe('full');
      expect(summary.incrementalFallbackReason).toContain('artifact-item-counts-mismatch');
      expect(summary.incrementalFallbackReason).toContain('files.json');

      const next = await runtimeBuild({ rootDir: repoDir, changedFiles: ['src/core/beta.js'] });
      expect(next.mode).toBe('incremental');
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });

  it('serializes mirror builds behind the same index-build lock as src', async () => {
    const { buildCodeIndex: runtimeBuild } = await import(
      '../../template_project/.claude/ukit/index/lib/index-core.mjs'
    );
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-parity-lock-'));
    try {
      await seedFixture(repoDir);
      const indexDir = path.join(repoDir, '.cache', 'index');
      const lockDir = path.join(indexDir, 'index-build.lock');

      // Stale lock dir from a dead pid must not wedge the mirror build.
      await fs.mkdir(lockDir, { recursive: true });
      await fs.writeFile(path.join(lockDir, 'owner'), `${JSON.stringify({ pid: 4194303, token: 'dead-owner', ts: 0, pstart: 1 })}\n`);
      const old = new Date(Date.now() - 120_000);
      await fs.utimes(lockDir, old, old);

      const summary = await runtimeBuild({ rootDir: repoDir });
      expect(summary.mode).toBe('full');
      await expect(fs.stat(lockDir)).rejects.toMatchObject({ code: 'ENOENT' });

      // ensureIndexFresh holds the same lock and must not self-deadlock when
      // it drives the locked builder. A schema downgrade forces the stale
      // path so ensureIndexFresh actually rebuilds inside its own hold.
      await rewriteSchemaVersions(repoDir, runtimeIndexSchemaVersion - 1);
      const { ensureIndexFresh } = await import(
        '../../template_project/.claude/ukit/index/lib/index-core.mjs'
      );
      const refreshedAtMs = await ensureIndexFresh({ rootDir: repoDir });
      expect(Number.isFinite(refreshedAtMs)).toBe(true);
      const meta = await readArtifact(repoDir, 'meta.json');
      expect(meta.schemaVersion).toBe(runtimeIndexSchemaVersion);
    } finally {
      await fs.rm(repoDir, { recursive: true, force: true });
    }
  });
});
// Query-robustness parity (TASK-C91-019 fix round 1) — the installed mirror
// executes `ukit index query`, so it must carry the same corrupt-artifact
// guards as src/index/queryIndex.js + importResolution.js: non-string
// files.json filePath rows must not reach isLikelyTestFilePath's
// .toLowerCase(), malformed imports.json edges (non-string from/to) must be
// skipped before resolveImportSpecifier's .trim()/.dirname(), and
// escapeJsonString must match the JSON.stringify cache-key producer so a
// control-char rootDir invalidates its own cache entries.
describe('index-core mirror parity: corrupt index artifacts (C91-019)', () => {
  let indexDir;

  async function writeArtifact(name, value) {
    await fs.writeFile(path.join(indexDir, name), JSON.stringify(value));
  }

  beforeEach(async () => {
    indexDir = path.join(tmpDir, '.cache', 'index');
    await fs.mkdir(indexDir, { recursive: true });
  });

  afterEach(() => {
    runtimeClearIndexArtifactCache();
  });

  it('runtime queryCodeIndex skips files.json entries with non-string filePath instead of throwing', async () => {
    await writeArtifact(runtimeIndexArtifacts.files, {
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { filePath: null },
        { filePath: 42 },
        { filePath: 'src/core/nullGuard.js' },
      ],
    });
    await writeArtifact(runtimeIndexArtifacts.symbols, {
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { filePath: 'src/core/nullGuard.js', name: 'nullGuard', type: 'callable', line: 3, signature: 'function nullGuard(value)' },
      ],
    });

    const results = await runtimeQueryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    expect(results.map((entry) => entry.filePath)).toEqual(['src/core/nullGuard.js']);
  });

  it('runtime queryCodeIndex skips imports.json edges with non-string from/to and keeps resolving valid edges', async () => {
    await writeArtifact(runtimeIndexArtifacts.files, {
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { filePath: 'src/core/nullGuard.js' },
        { filePath: 'src/app/importer.js' },
      ],
    });
    await writeArtifact(runtimeIndexArtifacts.symbols, {
      schemaVersion: runtimeIndexSchemaVersion,
      items: [],
    });
    await writeArtifact(runtimeIndexArtifacts.imports, {
      schemaVersion: runtimeIndexSchemaVersion,
      items: [
        { to: 42, from: null },
        { from: 'src/app/consumer.js', to: 42 },
        { from: 42, to: './nullGuard.js' },
        { from: 42, to: '/src/core/nullGuard.js' },
        { from: 'src/app/importer.js', to: '../core/nullGuard.js' },
      ],
    });

    const results = await runtimeQueryCodeIndex({ rootDir: tmpDir, query: 'nullGuard', limit: 5 });

    const filePaths = results.map((entry) => entry.filePath);
    expect(filePaths).toContain('src/core/nullGuard.js');
    expect(filePaths).toContain('src/app/importer.js');
    expect(filePaths).not.toContain(42);
  });

  it('runtime clearIndexArtifactCache invalidates cached results for roots whose path contains control characters', async () => {
    const exoticRoot = `${tmpDir}${'\n'}tail`;
    const exoticIndexDir = path.join(exoticRoot, '.cache', 'index');
    await fs.mkdir(exoticIndexDir, { recursive: true });
    await fs.writeFile(path.join(exoticIndexDir, runtimeIndexArtifacts.files), JSON.stringify({
      schemaVersion: runtimeIndexSchemaVersion,
      items: [{ filePath: 'src/alpha/zebra.js' }],
    }));
    await fs.writeFile(path.join(exoticIndexDir, runtimeIndexArtifacts.symbols), JSON.stringify({
      schemaVersion: runtimeIndexSchemaVersion,
      items: [],
    }));

    const first = await runtimeQueryCodeIndex({ rootDir: exoticRoot, query: 'zebra', limit: 5 });
    expect(first.map((entry) => entry.filePath)).toEqual(['src/alpha/zebra.js']);

    await fs.writeFile(path.join(exoticIndexDir, runtimeIndexArtifacts.files), JSON.stringify({
      schemaVersion: runtimeIndexSchemaVersion,
      items: [{ filePath: 'src/beta/yak.js' }],
    }));
    runtimeClearIndexArtifactCache(exoticRoot);

    const rebuilt = await runtimeQueryCodeIndex({ rootDir: exoticRoot, query: 'zebra', limit: 5 });
    expect(rebuilt).toEqual([]);

    await fs.rm(exoticRoot, { recursive: true, force: true });
  });
});
