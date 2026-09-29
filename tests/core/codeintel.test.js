import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { INDEX_SCHEMA_VERSION } from '../../src/index/paths.js';
import { scanManifest } from '../../src/core/codeintel/manifest.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';
import { compileContext } from '../../src/core/codeintel/compiler.js';
import { validatePacket } from '../../src/core/codeintel/packet.js';
import { computeIdentity, writeSnapshot } from '../../src/core/codeintel/freshness.js';
import {
  registerProvider,
  listProviders,
  getSyntaxProvider,
  getSemanticProvider,
  IndexFileSyntaxProvider,
  NullSemanticProvider,
  UnsupportedOperation,
  createEdge,
} from '../../src/core/codeintel/providers.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-codeintel-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeSymbolsArtifact(rootDir, items) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, 'symbols.json'),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, items }, null, 2),
  );
}

describe('IndexFileSyntaxProvider', () => {
  it('symbols(path) returns symbol list from symbols.json artifact', async () => {
    await writeSymbolsArtifact(tmpDir, [
      { filePath: 'src/alpha.js', name: 'alphaFn', type: 'function', line: 3, signature: 'export function alphaFn()' },
      { filePath: 'src/alpha.js', name: 'AlphaClass', type: 'class', line: 10, signature: 'export class AlphaClass' },
    ]);

    const provider = new IndexFileSyntaxProvider({ rootDir: tmpDir });
    expect(provider.supports('src/alpha.js')).toBe(true);

    const symbols = await provider.symbols('src/alpha.js');
    expect(symbols.map((item) => item.name)).toEqual(['alphaFn', 'AlphaClass']);
    expect(symbols[0].kind).toBe('function');
    expect(symbols[0].line).toBe(3);
  });

  it('missing artifacts → supports() false / symbols() [], never throws', async () => {
    const provider = new IndexFileSyntaxProvider({ rootDir: tmpDir });
    expect(provider.supports('src/anything.js')).toBe(false);
    await expect(provider.symbols('src/anything.js')).resolves.toEqual([]);
    await expect(provider.outline('src/anything.js')).resolves.toEqual([]);
  });
});

describe('NullSemanticProvider', () => {
  it('capabilities() all false; resolve() null', async () => {
    const provider = new NullSemanticProvider();
    expect(provider.capabilities()).toEqual({ defs: false, refs: false, types: false });
    await expect(provider.resolve('anything', {})).resolves.toBeNull();
  });
});

describe('provider registry', () => {
  it('registerProvider + getSyntaxProvider dispatches by supports()', () => {
    const stubA = {
      name: 'stub-a',
      supports: (filePath) => filePath.endsWith('.a'),
      symbols: async () => [],
      outline: async () => [],
    };
    const stubB = {
      name: 'stub-b',
      supports: (filePath) => filePath.endsWith('.b'),
      symbols: async () => [],
      outline: async () => [],
    };
    registerProvider(stubA);
    registerProvider(stubB);

    expect(getSyntaxProvider('x/test.a')).toBe(stubA);
    expect(getSyntaxProvider('x/test.b')).toBe(stubB);
    expect(listProviders().map((p) => p.name)).toEqual(
      expect.arrayContaining(['stub-a', 'stub-b']),
    );
  });

  it('rejects a duplicate provider name', () => {
    const stub = {
      name: 'dup-provider',
      supports: () => true,
      symbols: async () => [],
      outline: async () => [],
    };
    registerProvider(stub);
    expect(() => registerProvider({ ...stub })).toThrow();
  });

  it('getSemanticProvider returns the null provider by default', () => {
    expect(getSemanticProvider()).toBeInstanceOf(NullSemanticProvider);
  });
});

describe('edge shape', () => {
  it('createEdge carries confidence+provider+evidence+snapshot', () => {
    const edge = createEdge({
      from: 'a.js#foo',
      to: 'b.js#bar',
      kind: 'calls',
      confidence: 0.8,
      provider: 'index-file',
      evidence: 'symbols.json',
      snapshot: 'abc123',
    });
    expect(edge).toMatchObject({
      from: 'a.js#foo',
      to: 'b.js#bar',
      kind: 'calls',
      confidence: 0.8,
      provider: 'index-file',
      evidence: 'symbols.json',
      snapshot: 'abc123',
    });
  });

  it('UnsupportedOperation is an Error subclass', () => {
    expect(new UnsupportedOperation('nope')).toBeInstanceOf(Error);
  });
});

async function writeIndexArtifact(rootDir, name, payload) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(
    path.join(indexDir, name),
    JSON.stringify({ schemaVersion: INDEX_SCHEMA_VERSION, ...payload }, null, 2),
  );
}

describe('scanManifest', () => {
  it('lists repo files with sha1, skips .git/.cache/node_modules and respects .gitignore', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'export const a = 1;\n');
    await fs.writeFile(path.join(tmpDir, 'src', 'b.js'), 'export const b = 2;\n');
    await fs.writeFile(path.join(tmpDir, 'README.md'), '# hi\n');
    await fs.writeFile(path.join(tmpDir, '.gitignore'), 'ignored.txt\n');
    await fs.writeFile(path.join(tmpDir, 'ignored.txt'), 'nope\n');
    await fs.mkdir(path.join(tmpDir, '.git'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    await fs.mkdir(path.join(tmpDir, '.cache'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.cache', 'tmp.json'), '{}');
    await fs.mkdir(path.join(tmpDir, 'node_modules', 'dep'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'node_modules', 'dep', 'index.js'), 'x\n');

    const manifest = await scanManifest(tmpDir);
    const paths = manifest.files.map((f) => f.path);

    expect(paths).toEqual(expect.arrayContaining(['src/a.js', 'src/b.js', 'README.md', '.gitignore']));
    expect(paths).not.toContain('ignored.txt');
    expect(paths.some((p) => p.startsWith('.git/'))).toBe(false);
    expect(paths.some((p) => p.startsWith('.cache/'))).toBe(false);
    expect(paths.some((p) => p.startsWith('node_modules/'))).toBe(false);

    const aEntry = manifest.files.find((f) => f.path === 'src/a.js');
    expect(aEntry.sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(typeof aEntry.mtime).toBe('number');
    expect(typeof aEntry.size).toBe('number');
    expect(manifest.generatedAt).toBeTruthy();
  });

  it('reuses cache when unchanged; re-scans when a file mtime changes', async () => {
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src', 'a.js'), 'export const a = 1;\n');

    const first = await scanManifest(tmpDir);
    expect(first.fromCache).toBe(false);

    const second = await scanManifest(tmpDir);
    expect(second.fromCache).toBe(true);
    expect(second.files).toEqual(first.files);

    const target = path.join(tmpDir, 'src', 'a.js');
    const stat = await fs.stat(target);
    await fs.utimes(target, stat.atime, new Date(stat.mtimeMs + 5000));

    const third = await scanManifest(tmpDir);
    expect(third.fromCache).toBe(false);
  });
});

describe('retrieve', () => {
  it('exact filename query returns anchor with L1/index evidence', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/alpha.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const result = await retrieve(tmpDir, 'alpha.js');
    const anchor = result.anchors.find((a) => a.path === 'src/alpha.js');
    expect(anchor).toBeTruthy();
    expect(result.evidence).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ level: 'L1', source: 'index' }),
      ]),
    );
  });

  it('query with no match returns empty lanes and documents no-match in omitted', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/alpha.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const result = await retrieve(tmpDir, 'zzz-nonexistent-qqq');
    expect(result.anchors).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'no-match' })]),
    );
  });

  it('missing index artifacts → graceful empty result with index-missing omitted', async () => {
    const result = await retrieve(tmpDir, 'alpha.js');
    expect(result.anchors).toEqual([]);
    expect(result.evidence).toEqual([]);
    expect(result.relations).toEqual([]);
    expect(result.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'index-missing' })]),
    );
  });

  it("mode:'impact' adds 1-hop reverse-import edges carrying confidence+provider+evidence+snapshot", async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [
        { filePath: 'src/a.js', ext: '.js', mtimeMs: 1, size: 10 },
        { filePath: 'src/b.js', ext: '.js', mtimeMs: 1, size: 10 },
      ],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });
    await writeIndexArtifact(tmpDir, 'imports.json', {
      items: [{ from: 'src/a.js', to: './b', kind: 'import' }],
    });
    await writeIndexArtifact(tmpDir, 'meta.json', { headSha: 'abc123' });

    const result = await retrieve(tmpDir, 'b.js', { mode: 'impact' });
    expect(result.anchors.some((a) => a.path === 'src/b.js')).toBe(true);

    const edge = result.relations.find((r) => r.from === 'src/a.js' && r.to === 'src/b.js');
    expect(edge).toBeTruthy();
    expect(typeof edge.confidence).toBe('number');
    expect(edge.provider).toBeTruthy();
    expect(edge.evidence).toBeTruthy();
    expect('snapshot' in edge).toBe(true);
  });
});

async function writeFreshnessSnapshot(rootDir, snapshot) {
  const indexDir = path.join(rootDir, '.cache', 'index');
  await fs.mkdir(indexDir, { recursive: true });
  await fs.writeFile(path.join(indexDir, 'freshness.json'), JSON.stringify(snapshot, null, 2));
}

async function seedCompilerFixture(rootDir) {
  await fs.mkdir(path.join(rootDir, 'src', 'alpha'), { recursive: true });
  await fs.writeFile(path.join(rootDir, 'src', 'alpha.js'), 'export function alphaFn() { return 1; }\n');
  await fs.writeFile(path.join(rootDir, 'src', 'beta.js'), 'export const beta = 2;\n');
  await fs.writeFile(path.join(rootDir, 'src', 'gamma.js'), 'export const gamma = 3;\n');
  const alphaFiles = ['src/alpha.js'];
  for (const name of ['one', 'two', 'three', 'four', 'five']) {
    const rel = `src/alpha/${name}.js`;
    await fs.writeFile(path.join(rootDir, 'src', 'alpha', `${name}.js`), `export const ${name} = 0;\n`);
    alphaFiles.push(rel);
  }
  await writeIndexArtifact(rootDir, 'files.json', {
    items: [
      ...alphaFiles.map((filePath) => ({ filePath, ext: '.js', mtimeMs: 1, size: 10 })),
      { filePath: 'src/beta.js', ext: '.js', mtimeMs: 1, size: 10 },
      { filePath: 'src/gamma.js', ext: '.js', mtimeMs: 1, size: 10 },
    ],
  });
  await writeIndexArtifact(rootDir, 'symbols.json', {
    items: [{ filePath: 'src/alpha.js', name: 'alphaFn', type: 'function', line: 1 }],
  });
}

describe('compileContext', () => {
  it('explore prompt emits a valid packet with task_type explore and budget.used <= requested', async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'where is alphaFn?');
    expect(packet.task_type).toBe('explore');
    const validation = validatePacket(packet);
    expect(validation.errors).toEqual([]);
    expect(validation.ok).toBe(true);
    expect(packet.budget.used).toBeLessThanOrEqual(packet.budget.requested);
  });

  it("mode 'none' returns empty evidence, records mode-none in omitted, still valid", async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'fix typo', { mode: 'none' });
    expect(packet.task_type).toBe('none');
    expect(packet.evidence).toEqual([]);
    expect(packet.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'mode-none' })]),
    );
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('budget:100 forces drops — omitted entries carry why:budget and used<=100', async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'where is alpha?', { budget: 100 });
    expect(packet.budget.requested).toBe(100);
    expect(packet.budget.used).toBeLessThanOrEqual(100);
    expect(packet.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ why: 'budget' })]),
    );
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('stale freshness marks packet stale and suggests `ukit index refresh`', async () => {
    await seedCompilerFixture(tmpDir);
    await writeFreshnessSnapshot(tmpDir, {
      identity: 'deadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
      headSha: 'oldsha',
      overlayHash: 'oldoverlay',
      configHash: 'oldconfig',
    });

    const packet = await compileContext(tmpDir, 'where is alpha?');
    expect(packet.freshness.stale).toBe(true);
    expect(packet.next_actions.join(' ')).toContain('ukit index refresh');
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('peek depth emits L0 outline evidence only — no excerpts', async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'src/alpha.js', { mode: 'peek' });
    expect(packet.task_type).toBe('peek');
    expect(packet.evidence.length).toBeGreaterThan(0);
    for (const item of packet.evidence) {
      expect(item.level).toBe('L0');
      expect(item.excerpt).toBeUndefined();
    }
    expect(validatePacket(packet).ok).toBe(true);
  });

  it("deep_flow (L3): evidence carries summary on top-N path items, no 'provider unavailable'", async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'refactor the pipeline', { mode: 'deep_flow' });
    expect(packet.task_type).toBe('deep_flow');
    // L3 deep_flow is a real lane now — the stub reason must be gone
    expect(packet.omitted.some(
      (o) => o.what === 'graph evidence' && o.why === 'provider unavailable',
    )).toBe(false);
    // top evidence items with a path carry a deterministic summary
    const withPath = packet.evidence.filter((e) => e.path);
    expect(withPath.length).toBeGreaterThan(0);
    const summarized = withPath.filter((e) => typeof e.summary === 'string' && e.summary.length > 0);
    expect(summarized.length).toBeGreaterThan(0);
    for (const item of packet.evidence) {
      expect(item.level).toBe('L3');
    }
    expect(validatePacket(packet).ok).toBe(true);
  });

  it("analogy (L3): index evidence carries summary on path items", async () => {
    await seedCompilerFixture(tmpDir);
    const recordsDir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(recordsDir, { recursive: true });
    await fs.writeFile(
      path.join(recordsDir, 'records.json'),
      JSON.stringify({
        schemaVersion: 2,
        records: [{
          id: 'mem_aaaabbbbcccc',
          type: 'procedure',
          scope: 'repo',
          text: 'find pattern similar to skill routing for alphaFn',
          provenance: null,
          source_fingerprint: null,
          confidence: 1,
          created_by: 'test',
          created_at: Date.now(),
          valid_until: null,
          status: 'active',
          project_id: null,
          meta: {},
        }],
      }, null, 2),
    );

    const packet = await compileContext(
      tmpDir,
      'find pattern similar to skill routing alphaFn',
      { mode: 'analogy' },
    );
    expect(packet.task_type).toBe('analogy');
    const idxEvidence = packet.evidence.find((e) => e.source === 'index' && e.path);
    expect(idxEvidence).toBeTruthy();
    expect(idxEvidence.level).toBe('L3');
    expect(typeof idxEvidence.summary).toBe('string');
    expect(idxEvidence.summary.length).toBeGreaterThan(0);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it("analogy mode emits real lane evidence — memory items for procedure hits, no 'provider unavailable'", async () => {
    await seedCompilerFixture(tmpDir);
    const recordsDir = path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2');
    await fs.mkdir(recordsDir, { recursive: true });
    await fs.writeFile(
      path.join(recordsDir, 'records.json'),
      JSON.stringify({
        schemaVersion: 2,
        records: [{
          id: 'mem_aaaabbbbcccc',
          type: 'procedure',
          scope: 'repo',
          text: 'find pattern similar to skill routing for alphaFn',
          provenance: null,
          source_fingerprint: null,
          confidence: 1,
          created_by: 'test',
          created_at: Date.now(),
          valid_until: null,
          status: 'active',
          project_id: null,
          meta: {},
        }],
      }, null, 2),
    );

    const packet = await compileContext(
      tmpDir,
      'find pattern similar to skill routing alphaFn',
      { mode: 'analogy' },
    );
    expect(packet.task_type).toBe('analogy');
    // real lane — the stub reason must be gone for analogy
    expect(packet.omitted.some(
      (o) => o.what === 'graph evidence' && o.why === 'provider unavailable',
    )).toBe(false);
    // procedure hit → L2 memory evidence + packet.memory row
    const memEvidence = packet.evidence.filter((e) => e.source === 'memory');
    expect(memEvidence.length).toBeGreaterThan(0);
    expect(memEvidence[0].level).toBe('L3');
    expect(memEvidence[0].why).toContain('analogy');
    expect(packet.memory).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'mem_aaaabbbbcccc' }),
      ]),
    );
    const memEntry = packet.memory.find((m) => m.id === 'mem_aaaabbbbcccc');
    expect(typeof memEntry.score).toBe('number');
    // code hits → L2 index evidence + anchor
    const idxEvidence = packet.evidence.find((e) => e.source === 'index' && /analogy/.test(e.why ?? ''));
    expect(idxEvidence).toBeTruthy();
    expect(idxEvidence.level).toBe('L3');
    expect(packet.anchors.some((a) => a.path === idxEvidence.path)).toBe(true);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('analogy mode with no records and no matches → omitted analogy-lane, still valid', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: 'src/zzz.js', ext: '.js', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    const packet = await compileContext(tmpDir, 'qqq nonexistent analogy', { mode: 'analogy' });
    expect(packet.task_type).toBe('analogy');
    expect(packet.omitted).toEqual(
      expect.arrayContaining([expect.objectContaining({ what: 'analogy-lane' })]),
    );
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('regression: targeted/explore packets unchanged by the analogy lane', async () => {
    await seedCompilerFixture(tmpDir);

    // Since CI-301 the dep-free vector lane also contributes to non-analogy
    // modes; the regression contract here is (a) no analogy-lane entries and
    // (b) the bm25 head hit still ranks first — not byte-exact evidence.
    const targeted = await compileContext(tmpDir, 'where is alphaFn?', { mode: 'targeted' });
    expect(targeted.task_type).toBe('targeted');
    expect(targeted.evidence[0]).toEqual({
      level: 'L1',
      source: 'index',
      why: 'bm25 match (score 0.97)',
      path: 'src/alpha.js',
    });
    expect(targeted.evidence.every((e) => !e.why.startsWith('analogy'))).toBe(true);
    expect(targeted.anchors[0]).toEqual({ path: 'src/alpha.js' });
    expect(targeted.relations).toEqual([]);
    expect(targeted.memory).toEqual([]);
    expect(targeted.omitted).toContainEqual({ what: 'semantic-lane', why: 'unavailable' });
    expect(targeted.omitted.some((o) => o.what === 'analogy-lane')).toBe(false);

    const explore = await compileContext(tmpDir, 'where is alphaFn?', { mode: 'explore' });
    expect(explore.task_type).toBe('explore');
    expect(explore.evidence[0]).toEqual({
      level: 'L1',
      source: 'index',
      why: 'bm25 match (score 0.97)',
      path: 'src/alpha.js',
      excerpt: 'export function alphaFn() { return 1; }\n',
    });
    expect(explore.evidence.every((e) => !e.why.startsWith('analogy'))).toBe(true);
    expect(explore.anchors[0]).toEqual({ path: 'src/alpha.js' });
    expect(explore.relations).toEqual([]);
    expect(explore.memory).toEqual([]);
    expect(explore.omitted).toContainEqual({ what: 'semantic-lane', why: 'unavailable' });
    expect(explore.omitted.some((o) => o.what === 'analogy-lane')).toBe(false);
    expect(validatePacket(targeted).ok).toBe(true);
    expect(validatePacket(explore).ok).toBe(true);
  });

  it('in-tree excerpt still attached on the read lane (happy path)', async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'where is alphaFn?', { mode: 'targeted', read: true });
    const item = packet.evidence.find((e) => e.path === 'src/alpha.js');
    expect(item).toBeTruthy();
    expect(item.excerpt).toContain('export function alphaFn() { return 1; }');
    expect(packet.budget.used).toBeLessThanOrEqual(packet.budget.requested);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('out-of-tree evidence path is refused — no secret in packet, refusal in omitted (C92-F-03)', async () => {
    const outer = path.join(tmpDir, 'outer');
    const proj = path.join(outer, 'proj');
    await fs.mkdir(path.join(proj, 'src'), { recursive: true });
    await fs.writeFile(path.join(outer, 'OUTSIDE_SECRET.txt'), 'TOP-SECRET-CONTENT-LINE-1\nline2\n');
    await writeIndexArtifact(proj, 'files.json', {
      items: [{ filePath: '../OUTSIDE_SECRET.txt', ext: '.txt', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(proj, 'symbols.json', {
      items: [{ filePath: '../OUTSIDE_SECRET.txt', name: 'gadget', type: 'function', line: 1 }],
    });

    const packet = await compileContext(proj, 'gadget', { read: true });
    expect(JSON.stringify(packet)).not.toContain('TOP-SECRET-CONTENT-LINE-1');
    expect(packet.omitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ what: '../OUTSIDE_SECRET.txt', why: 'out-of-tree' }),
      ]),
    );
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('absolute evidence path is refused and recorded in omitted', async () => {
    await writeIndexArtifact(tmpDir, 'files.json', {
      items: [{ filePath: '/etc/hosts', ext: '.txt', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(tmpDir, 'symbols.json', {
      items: [{ filePath: '/etc/hosts', name: 'gadget', type: 'function', line: 1 }],
    });

    const packet = await compileContext(tmpDir, 'gadget', { read: true });
    expect(JSON.stringify(packet.evidence)).not.toContain('localhost');
    expect(packet.omitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ what: '/etc/hosts', why: 'out-of-tree' }),
      ]),
    );
  });

  it('evidence path resolving outside through a symlink is refused and recorded in omitted', async () => {
    // Same hole as the dirty-set guard: an in-tree symlink entry passes the
    // lexical guard, but readExcerpt must never follow it out of the root.
    const outer = path.join(tmpDir, 'outer');
    const proj = path.join(outer, 'proj');
    await fs.mkdir(path.join(proj, 'src'), { recursive: true });
    const secret = path.join(outer, 'SECRET.txt');
    await fs.writeFile(secret, 'TOP-SECRET-CONTENT-LINE-1\nline2\n');
    await fs.symlink(secret, path.join(proj, 'secret-link.txt'));
    await writeIndexArtifact(proj, 'files.json', {
      items: [{ filePath: 'secret-link.txt', ext: '.txt', mtimeMs: 1, size: 10 }],
    });
    await writeIndexArtifact(proj, 'symbols.json', {
      items: [{ filePath: 'secret-link.txt', name: 'gadget', type: 'function', line: 1 }],
    });

    const packet = await compileContext(proj, 'gadget', { read: true });
    expect(JSON.stringify(packet)).not.toContain('TOP-SECRET-CONTENT-LINE-1');
    expect(packet.omitted).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ what: 'secret-link.txt', why: 'out-of-tree' }),
      ]),
    );
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('configHash drift reports the real repair level L4 — never stale+L0 (C92-F-02)', async () => {
    await seedCompilerFixture(tmpDir);
    const identity = await computeIdentity(tmpDir);
    // Simulate post-snapshot config drift: configHash differs → repairLevel L4.
    // The snapshot's own identity differs too so the packet is genuinely stale.
    await writeSnapshot(tmpDir, {
      ...identity,
      identity: `${identity.identity}-stale`,
      configHash: `${identity.configHash}-drift`,
    });

    const packet = await compileContext(tmpDir, 'where is alpha?');
    expect(packet.freshness.stale).toBe(true);
    expect(packet.freshness.level).toBe('L4');
    expect(packet.next_actions.join(' ')).toContain('repair level L4');
    // The old contract violation: stale:true can never co-occur with level:'L0'.
    expect(!(packet.freshness.stale === true && packet.freshness.level === 'L0')).toBe(true);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('fresh index reports L0 with stale:false and no refresh next_action', async () => {
    await seedCompilerFixture(tmpDir);
    await writeSnapshot(tmpDir, await computeIdentity(tmpDir));

    const packet = await compileContext(tmpDir, 'where is alpha?');
    expect(packet.freshness.stale).toBe(false);
    expect(packet.freshness.level).toBe('L0');
    expect(packet.next_actions.join(' ')).not.toContain('ukit index refresh');
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('peek mode records every dropped anchor in omitted (C92-F-07)', async () => {
    await seedCompilerFixture(tmpDir);

    const packet = await compileContext(tmpDir, 'src/alpha.js', { mode: 'peek' });
    expect(packet.task_type).toBe('peek');
    expect(packet.anchors).toEqual([]);
    const named = packet.omitted.filter((o) => o && o.what === 'src/alpha.js');
    expect(named.length).toBeGreaterThan(0);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('excerpt reads are bounded by what survives the budget (C92-F-11)', async () => {
    const files = [];
    for (let i = 0; i < 20; i += 1) {
      const rel = `src/rf${String(i).padStart(2, '0')}.js`;
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      // ~1900 chars → ~475-token excerpt; budget 600 keeps 1 excerpted item.
      await fs.writeFile(path.join(tmpDir, rel), `export const rf${i} = 0;\n` + 'x'.repeat(1900));
      files.push({ filePath: rel, ext: '.js', mtimeMs: 1, size: 10 });
    }
    await writeIndexArtifact(tmpDir, 'files.json', { items: files });
    await writeIndexArtifact(tmpDir, 'symbols.json', { items: [] });

    let excerptReads = 0;
    const orig = fs.readFile;
    fs.readFile = function (p, ...rest) {
      if (/src[\\/]rf\d+\.js$/.test(String(p))) excerptReads += 1;
      return orig.call(this, p, ...rest);
    };
    let packet;
    try {
      packet = await compileContext(tmpDir, 'js', { mode: 'targeted', read: true, budget: 600 });
    } finally {
      fs.readFile = orig;
    }

    // Small documented bound: survivors + one overflow probe — never the full
    // 20-candidate list.
    expect(excerptReads).toBeGreaterThan(0);
    expect(excerptReads).toBeLessThanOrEqual(5);
    const withExcerpt = packet.evidence.filter((e) => typeof e.excerpt === 'string' && e.excerpt.length > 0);
    expect(withExcerpt.length).toBeGreaterThan(0);
    expect(validatePacket(packet).ok).toBe(true);
  });
});
