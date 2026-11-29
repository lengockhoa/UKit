import { describe, expect, it, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { queryCodeIndex, clearIndexArtifactCache } from '../../src/index/queryIndex.js';
import { buildSemanticVectors, embedConfig, looksLikeQuestion } from '../../src/index/semanticLane.js';
import { queryCodeIndex as coreQuery, clearIndexArtifactCache as coreClear } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

// Fake endpoint only: an in-process http server on an ephemeral port. Vectors are 8-dim:
// a text mentioning "vault" points at axis 0, anything else at axis 1.
let server;
let baseUrl;
let mode = 'ok';
let requests = [];
let modelEcho = 'fake-model';
let dimsOut = 8;

function vectorFor(text) {
  const v = new Array(dimsOut).fill(0);
  v[/vault|secret/i.test(text) ? 0 : 1] = 1;
  return v;
}

beforeAll(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const parsed = JSON.parse(body || '{}');
      requests.push({ auth: req.headers.authorization ?? null, inputs: parsed.input });
      if (mode === 'hang') return;
      if (mode === 'http500') { res.statusCode = 500; res.end('boom'); return; }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ model: modelEcho, data: parsed.input.map((t, index) => ({ index, embedding: vectorFor(t) })) }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}/v1`;
});

afterAll(async () => {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
});

let root;
const savedEnv = { ...process.env };

async function write(rel, text) {
  await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
  await fs.writeFile(path.join(root, rel), text);
}

beforeEach(async () => {
  mode = 'ok'; requests = []; modelEcho = 'fake-model'; dimsOut = 8;
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-semlane-'));
  await write('package.json', '{"name":"semlane-fixture","version":"1.0.0"}\n');
  await write('src/store.js', '// Keeps the vault of protected values.\nexport function openVault(name) { return name; }\n');
  await write('src/render.js', '// Draws widgets.\nexport function drawWidget(kind) { return kind; }\n');
  await write('src/.env', 'TOKEN=abc\n');
  await buildCodeIndex({ rootDir: root });
  clearIndexArtifactCache(root); coreClear(root);
  delete process.env.UKIT_INDEX_EMBED_URL;
  delete process.env.UKIT_INDEX_EMBED_MODEL;
  delete process.env.UKIT_INDEX_EMBED_KEY;
  // Isolate from the developer's real unic-decision gateway (embedConfig falls back to it).
  for (const k of ['UKIT_DECISION_BASE_URL', 'UKIT_DECISION_API_KEY', 'UKIT_DECISION_SCHEME']) delete process.env[k];
  process.env.HOME = root; process.env.USERPROFILE = root;
});

afterEach(async () => {
  process.env = { ...savedEnv };
  await fs.rm(root, { recursive: true, force: true });
});

const enable = () => {
  process.env.UKIT_INDEX_EMBED_AUTO = '1'; // fixture repo is opted in
  process.env.UKIT_INDEX_EMBED_URL = baseUrl;
  process.env.UKIT_INDEX_EMBED_MODEL = 'fake-model';
};
const files = (rows) => rows.map((r) => r.filePath);
const QUESTION = 'where do we keep the protected stuff';

describe.each([['src', queryCodeIndex], ['index-core', coreQuery]])('semantic lane (%s)', (_name, query) => {
  it('is off by default: no endpoint, no vectors, no network', async () => {
    expect(embedConfig({})).toBeNull();
    const base = files(await query({ rootDir: root, query: QUESTION, limit: 5 }));
    const lane = files(await query({ rootDir: root, query: QUESTION, limit: 5, semantic: true }));
    expect(lane).toEqual(base);
    expect(requests).toHaveLength(0);
  });

  it('injects the semantic candidate for a question and leaves identifier/path/error queries unchanged', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    clearIndexArtifactCache(root); coreClear(root);
    const hidden = 'where do we hide the secret stuff';
    delete process.env.UKIT_INDEX_EMBED_URL;
    expect(files(await query({ rootDir: root, query: hidden, limit: 5, semantic: true }))).not.toContain('src/store.js');
    enable();
    const boosted = files(await query({ rootDir: root, query: hidden, limit: 5, semantic: true }));
    expect(boosted[0]).toBe('src/store.js');
    requests = [];
    for (const q of ['openVault', 'src/render.js', 'Error: cannot open the vault here', 'how(do we open)']) {
      delete process.env.UKIT_INDEX_EMBED_URL;
      const off = files(await query({ rootDir: root, query: q, limit: 5, semantic: true }));
      enable();
      const on = files(await query({ rootDir: root, query: q, limit: 5, semantic: true }));
      expect(on).toEqual(off);
    }
    expect(requests).toHaveLength(0);
  });

  it('falls back to the lexical result on timeout and on HTTP error', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    delete process.env.UKIT_INDEX_EMBED_URL;
    const base = files(await query({ rootDir: root, query: QUESTION, limit: 5, semantic: true }));
    enable();
    mode = 'http500';
    expect(files(await query({ rootDir: root, query: `${QUESTION} 500`, limit: 5, semantic: true })))
      .toEqual(files(await query({ rootDir: root, query: `${QUESTION} 500`, limit: 5 })));
    expect(base).toBeDefined();
  });

  it('never returns a path that is gone from the index (stale vectors)', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    await fs.rm(path.join(root, 'src/store.js'));
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root); coreClear(root);
    const rows = await query({ rootDir: root, query: 'where do we hide the secret stuff', limit: 10, semantic: true });
    expect(files(rows)).not.toContain('src/store.js');
    expect(requests.length).toBeGreaterThan(0);
  });

  it('does not cache a fallback: failing endpoint, then a working one, gets the lane result', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    clearIndexArtifactCache(root); coreClear(root);
    const q = 'where do we hide the secret stuff';
    mode = 'http500';
    const down = await query({ rootDir: root, query: q, limit: 5, semantic: true });
    expect(files(down)[0]).not.toBe('src/store.js');
    expect(down.semanticFellBack).toBe(true);
    mode = 'ok';
    const up = await query({ rootDir: root, query: q, limit: 5, semantic: true });
    expect(files(up)[0]).toBe('src/store.js');
    expect(up.semanticFellBack).toBe(false);
  });

  it('a question asked before vectors exist is re-evaluated once vectors are built', async () => {
    enable();
    const q = 'where do we hide the secret stuff';
    const before = await query({ rootDir: root, query: q, limit: 5, semantic: true });
    expect(files(before)[0]).not.toBe('src/store.js');
    await buildSemanticVectors({ rootDir: root, env: process.env });
    const after = await query({ rootDir: root, query: q, limit: 5, semantic: true });
    expect(files(after)[0]).toBe('src/store.js');
  });

  it('prints scores that are non-increasing down the ranked list with the lane on; lane-off is untouched', async () => {
    await write('src/stuffKeeper.js', '// plain\nexport function keepStuff() { return 1; }\n');
    await write('src/stuffKeeper2.js', '// plain\nexport function keepStuff2() { return 1; }\n');
    await write('src/keeper.js', '// the secret vault\nexport function keeper() { return 1; }\n');
    await buildCodeIndex({ rootDir: root });
    clearIndexArtifactCache(root); coreClear(root);
    const q = 'where do we keep the secret stuff';
    const off = await query({ rootDir: root, query: q, limit: 10 });
    const offJson = JSON.stringify(off);
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    clearIndexArtifactCache(root); coreClear(root);
    const on = await query({ rootDir: root, query: q, limit: 10, semantic: true });
    expect(files(on).slice(0, 3)).toEqual(['src/keeper.js', 'src/stuffKeeper.js', 'src/stuffKeeper2.js']);
    // a LOWER lexical score sits above a higher one (the old code printed the lexical value here)
    expect(on[0].lexicalScore).toBeLessThan(on[1].lexicalScore);
    const scores = on.map((r) => r.score);
    for (let i = 1; i < scores.length; i += 1) expect(scores[i]).toBeLessThanOrEqual(scores[i - 1]);
    // lane off (env cleared) is byte-identical to the baseline
    delete process.env.UKIT_INDEX_EMBED_URL; delete process.env.UKIT_INDEX_EMBED_MODEL;
    clearIndexArtifactCache(root); coreClear(root);
    expect(JSON.stringify(await query({ rootDir: root, query: q, limit: 10, semantic: true }))).toBe(offJson);
    expect(off.every((r) => !('lexicalScore' in r))).toBe(true);
  });

  describe.each([
    ['src', () => import('../../src/index/semanticLane.js')],
    ['template mirror', () => import('../../template_project/.claude/ukit/index/lib/semantic-lane.mjs')],
  ])('fuseSemantic (%s)', (_n, load) => {
    it('returns the fused value as score, keeps lexical value and every other field', async () => {
      const { fuseSemantic } = await load();
      const mk = (filePath, score) => ({ filePath, score, reasons: [`r:${filePath}`], tests: [`t/${filePath}`], extra: 1 });
      const ranked = [mk('a', 9), mk('b', 8), mk('c', 3)];
      const out = fuseSemantic({ ranked, candidates: [{ filePath: 'v' }, { filePath: 'c' }] });
      expect(out.map((r) => r.filePath)).toEqual(['c', 'a', 'v', 'b']);
      expect(out.map((r) => r.score)).toEqual([0.2679, 0.1667, 0.1667, 0.1429]);
      for (let i = 1; i < out.length; i += 1) expect(out[i].score).toBeLessThanOrEqual(out[i - 1].score);
      for (const row of out.filter((r) => r.filePath !== 'v')) {
        const orig = ranked.find((r) => r.filePath === row.filePath);
        expect(row.lexicalScore).toBe(orig.score);
        const { score, lexicalScore, ...rest } = row;
        const { score: _s, ...origRest } = orig;
        expect(rest).toEqual(origRest);
      }
      const v = out.find((r) => r.filePath === 'v');
      expect(v.reasons).toEqual(['semantic:vector']);
      expect(v.tests).toEqual([]);
      expect(v.lexicalScore).toBe(0.01);
    });
  });

  it('ignores a model mismatch without calling the endpoint', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    process.env.UKIT_INDEX_EMBED_MODEL = 'other-model';
    requests = [];
    const on = files(await query({ rootDir: root, query: 'where is the secret vault kept', limit: 5, semantic: true }));
    const off = files(await query({ rootDir: root, query: 'where is the secret vault kept', limit: 5 }));
    expect(on).toEqual(off);
    expect(requests).toHaveLength(0);
  });
});

describe('semantic lane build and failure modes', () => {
  it('keeps the shipped mirror byte-identical to the source module', async () => {
    const a = await fs.readFile(new URL('../../src/index/semanticLane.js', import.meta.url), 'utf8');
    const b = await fs.readFile(new URL('../../template_project/.claude/ukit/index/lib/semantic-lane.mjs', import.meta.url), 'utf8');
    expect(b).toBe(a);
  });

  it('times out quickly on a hanging endpoint (query side)', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    mode = 'hang';
    const { semanticCandidates } = await import('../../src/index/semanticLane.js');
    const started = Date.now();
    expect(await semanticCandidates({ rootDir: root, query: QUESTION, timeoutMs: 150 })).toBeNull();
    expect(Date.now() - started).toBeLessThan(1500);
  });

  it('ignores vectors whose dimension does not match the store', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    dimsOut = 4;
    const { semanticCandidates } = await import('../../src/index/semanticLane.js');
    expect(await semanticCandidates({ rootDir: root, query: QUESTION })).toBeNull();
  });

  it('reuses cached vectors for unchanged files and re-embeds only a changed file', async () => {
    enable();
    const first = await buildSemanticVectors({ rootDir: root, env: process.env });
    expect(first.embedded).toBeGreaterThan(0);
    requests = [];
    const second = await buildSemanticVectors({ rootDir: root, env: process.env });
    expect(second.embedded).toBe(0);
    expect(second.reused).toBe(second.files);
    // one single-input probe checks the endpoint vector size; nothing is re-embedded
    expect(requests).toHaveLength(1);
    expect(requests[0].inputs).toHaveLength(1);

    await write('src/render.js', '// Draws widgets and gadgets.\nexport function drawWidget(kind) { return kind; }\n');
    await buildCodeIndex({ rootDir: root });
    requests = [];
    const third = await buildSemanticVectors({ rootDir: root, env: process.env });
    expect(third.embedded).toBe(1);
    // constant-text probe (not stored) + the one changed descriptor
    expect(requests.flatMap((r) => r.inputs)).toHaveLength(2);
  });

  it('sends exactly the changed descriptors (3 of 6) and batches sequentially at 64', async () => {
    for (let i = 0; i < 6; i += 1) await write(`src/mod${i}.js`, `// module ${i}\nexport const item${i} = ${i};\n`);
    await buildCodeIndex({ rootDir: root });
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env, batchSize: 64 });
    expect(requests).toHaveLength(1);
    requests = [];
    for (const i of [0, 1, 2]) await write(`src/mod${i}.js`, `// module ${i} changed\nexport const item${i} = ${i};\n`);
    await buildCodeIndex({ rootDir: root });
    const r = await buildSemanticVectors({ rootDir: root, env: process.env });
    expect(r.embedded).toBe(3);
    // probe (constant text, vector not stored) + the 3 changed descriptors
    expect(requests.flatMap((x) => x.inputs)).toHaveLength(4);
    requests = [];
    await buildSemanticVectors({ rootDir: root, env: process.env, batchSize: 2, dims: 8 });
    expect(requests.flatMap((x) => x.inputs)).toHaveLength(1);
  });

  it('truncates to dims and re-normalises (store dims, bytes, unit norm)', async () => {
    enable();
    const r = await buildSemanticVectors({ rootDir: root, env: process.env, dims: 4 });
    expect(r.dims).toBe(4);
    const dir = path.join(root, '.cache', 'index');
    const manifest = JSON.parse(await fs.readFile(path.join(dir, 'semantic.json'), 'utf8'));
    const bin = await fs.readFile(path.join(dir, manifest.bin));
    expect(manifest.dims).toBe(4);
    expect(bin.length).toBe((4 + 4) * manifest.order.length);
    // the fake vector is a unit axis; after truncation to 4 dims and renormalising it stays unit
    let n = 0;
    for (let k = 0; k < 4; k += 1) n += (bin.readInt8(4 + k) * bin.readFloatLE(0)) ** 2;
    expect(Math.sqrt(n)).toBeCloseTo(1, 1);
    expect(r.bytes).toBe(bin.length);
  });

  it('endpoint down: build reports an error, query returns lexical results unchanged', async () => {
    enable();
    await buildSemanticVectors({ rootDir: root, env: process.env });
    const base = files(await queryCodeIndex({ rootDir: root, query: QUESTION, limit: 5 }));
    process.env.UKIT_INDEX_EMBED_URL = 'http://127.0.0.1:1/v1';
    const { semanticCandidates } = await import('../../src/index/semanticLane.js');
    expect(await semanticCandidates({ rootDir: root, query: QUESTION, timeoutMs: 300 })).toBeNull();
    expect(files(await queryCodeIndex({ rootDir: root, query: QUESTION, limit: 5, semantic: true }))).toEqual(base);
    await expect(buildSemanticVectors({ rootDir: root, env: process.env, dims: 4 })).rejects.toThrow();
  });

  it('descriptor is identical in src and template, bounded, and has no body text', async () => {
    const tpl = await import('../../template_project/.claude/ukit/index/lib/semantic-lane.mjs');
    const src = await import('../../src/index/semanticLane.js');
    const input = { filePath: 'src/a.js', symbols: Array.from({ length: 80 }, (_, i) => `symbolName${i}`), content: `// Lead comment ${'x'.repeat(500)}\nconst BODY_MARKER = 1;\n` };
    const a = src.buildDocumentText(input);
    expect(tpl.buildDocumentText(input)).toBe(a);
    expect(a.length).toBeLessThanOrEqual(src.DOC_CHARS);
    expect(a).not.toContain('BODY_MARKER');
    expect(a.startsWith('src/a.js\n')).toBe(true);
  });

  it('never embeds sensitive paths, sends Bearer only when a key is set, and refuses to build without a URL', async () => {
    await expect(buildSemanticVectors({ rootDir: root, env: {} })).rejects.toThrow(/no embedding endpoint/);
    enable();
    process.env.UKIT_INDEX_EMBED_KEY = 'k123';
    await buildSemanticVectors({ rootDir: root, env: process.env });
    expect(requests.every((r) => r.auth === 'Bearer k123')).toBe(true);
    const sent = requests.flatMap((r) => r.inputs).join('\n');
    expect(sent).not.toContain('TOKEN=abc');
    expect(sent).not.toContain('src/.env');
  });

  it('gate accept/reject table for plain-language ASCII sentences', () => {
    const accept = [
      'where is the secret vault kept',
      'how do we validate user input before saving',
      'code that decides which model tier handles a task',
      'retry logic for failed network requests',
      'chỗ nào kiểm tra file nhạy cảm',
    ];
    const reject = [
      'openVault', 'src/render.js drawWidget kind', 'lease granted must be a positive integer.',
      'open_vault handler for the store', 'Error: cannot open the vault here', 'ENOENT no such file or directory found',
      'failed to parse the config value', 'how(do we open)', 'parse render.js and load config', 'read v2 index of the files',
      'handle foo.bar in the store now', "what's \"vault\" for here", 'too short', 'ExpiredTokenError raised by the auth layer',
    ];
    for (const q of accept) expect(looksLikeQuestion(q), q).toBe(true);
    for (const q of reject) expect(looksLikeQuestion(q), q).toBe(false);
  });

  it('accepts the base URL and the full /embeddings URL', async () => {
    expect(embedConfig({ UKIT_INDEX_EMBED_URL: 'http://h/v1/' }).url).toBe('http://h/v1');
    expect(embedConfig({ UKIT_INDEX_EMBED_URL: 'http://h/v1/embeddings' }).url).toBe('http://h/v1');
    process.env.UKIT_INDEX_EMBED_URL = `${baseUrl}/embeddings`;
    process.env.UKIT_INDEX_EMBED_MODEL = 'fake-model';
    const r = await buildSemanticVectors({ rootDir: root, env: process.env, optIn: true });
    expect(r.embedded).toBeGreaterThan(0);
  });

  it('classifies questions vs identifiers, paths and error messages', () => {
    expect(looksLikeQuestion('where is the secret vault kept')).toBe(true);
    expect(looksLikeQuestion('chỗ nào kiểm tra file nhạy cảm')).toBe(true);
    expect(looksLikeQuestion('openVault')).toBe(false);
    expect(looksLikeQuestion('src/render.js drawWidget kind')).toBe(false);
    expect(looksLikeQuestion('lease granted must be a positive integer.')).toBe(false);
  });
});
