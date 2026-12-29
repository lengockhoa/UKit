import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { fingerprintText } from '../../src/core/codeintel/analogy.js';
import { buildGraphArtifact } from '../../src/core/codeintel/graph.js';
import { impactSet } from '../../src/core/codeintel/impact.js';
import { retrieve } from '../../src/core/codeintel/retriever.js';
import { cosineSimilarity, hashVectorize } from '../../src/core/codeintel/vectorProvider.js';

const FILES = {
  'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '#lib/*': ['src/lib/*'] } } }),
  'src/lib/price.ts': 'export function price(a: number) { return a }\n',
  'src/esm.ts': "import { price } from './lib/price.js';\nexport const e = price(1);\n",
  'src/alias.ts': "import { price } from '@/lib/price';\nexport const a = price(1);\n",
  'src/paths.ts': "import { price } from '#lib/price';\nexport const p = price(1);\n",
  'src/plain.ts': "import { price } from './lib/price';\nexport const q = price(1);\n",
  'src/Card.vue': '<template><p/></template>\n<script setup>\nconst x = 1\n</script>\n',
  'src/Page.vue': "<template><Card/></template>\n<script setup>\nimport Card from './Card.vue'\n</script>\n",
  'src/List.ts': "import Card from './Card';\nexport const l = Card;\n",
  'src/tính.ts': 'export function tínhTổng(a: number) { return a }\n',
  'src/nht.ts': 'export function nht() { return 1 }\n',
};
const PRICE_IMPORTERS = ['src/alias.ts', 'src/esm.ts', 'src/paths.ts', 'src/plain.ts'];

describe('bh24 x3-output: code intelligence finds every importer and reads accented words whole', () => {
  let root;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-x3-codeintel-'));
    for (const [file, content] of Object.entries(FILES)) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), content);
    }
    await buildCodeIndex({ rootDir: root });
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const dependents = async (file) => (await impactSet(root, [file], { depth: 1 })).nodes.map((n) => n.file).sort();

  it('impact lists importers through an alias, tsconfig paths and ./x.js for x.ts', async () => {
    expect(await dependents('src/lib/price.ts')).toEqual(PRICE_IMPORTERS);
  });

  it('impact lists an importer that leaves out the .vue extension', async () => {
    expect(await dependents('src/Card.vue')).toEqual(['src/List.ts', 'src/Page.vue']);
  });

  it('1-hop impact lists the same importers', async () => {
    const result = await retrieve(root, 'src/lib/price.ts', { mode: 'impact', limit: 1 });
    expect(result.relations.map((edge) => edge.from).sort()).toEqual(PRICE_IMPORTERS);
  });

  it('the code graph points aliased imports at the real file', async () => {
    const graph = await buildGraphArtifact(root);
    const into = graph.edges.filter((edge) => edge.kind === 'import' && edge.to === 'src/lib/price.ts');
    expect(into.map((edge) => edge.from).sort()).toEqual(PRICE_IMPORTERS);
  });

  it.each(['NFC', 'NFD'])('an accented name typed in %s matches its own file only', async (form) => {
    const { anchors, evidence } = await retrieve(root, 'tínhTổng'.normalize(form));
    expect(anchors[0].path).toBe('src/tính.ts');
    expect(evidence.filter((e) => /^(?:bm25|symbol)/.test(e.why)).map((e) => e.path)).toEqual(['src/tính.ts']);
  });

  it('a Vietnamese text has a fingerprint, without its stop words', () => {
    expect(fingerprintText('cần tính tổng đơn hàng')).toEqual(['hàng', 'tính', 'tổng', 'đơn']);
  });

  it('two different accented words are not similar', () => {
    expect(cosineSimilarity(hashVectorize('tổng'), hashVectorize('tăng'))).toBeLessThan(0.5);
  });
});
