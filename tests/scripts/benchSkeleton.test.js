import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { runGold, runGoldCase, printScorecard } from '../../scripts/bench/runGold.mjs';
import { compileContext } from '../../src/core/codeintel/compiler.js';
import { routeTask } from '../../src/core/codeintel/router.js';

let tmpDir;
let corpusPath;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bench-'));
  await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'src', 'alpha.js'),
    'export function alphaFn() { return 1; }\nexport class AlphaThing {}\n',
  );
  await fs.writeFile(
    path.join(tmpDir, 'src', 'beta.js'),
    "import { alphaFn } from './alpha.js';\nexport function betaFn() { return alphaFn(); }\n",
  );
  corpusPath = path.join(tmpDir, 'corpus.json');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('bench skeleton runGold', () => {
  it('all-pass corpus → pass:true and a scorecard row per case', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    await fs.writeFile(corpusPath, JSON.stringify([
      {
        id: 'case-targeted',
        prompt: 'update src/alpha.js',
        expectedMode: 'targeted',
        expectedAnchors: ['src/alpha.js'],
        maxTokens: 2000,
      },
      {
        id: 'case-none',
        prompt: 'fix typo in label',
        expectedMode: 'none',
        expectedAnchors: [],
        maxTokens: 500,
      },
    ]));

    const { results, pass } = await runGold({ projectRoot: tmpDir, corpusPath });
    expect(pass).toBe(true);
    expect(results).toHaveLength(2);
    expect(results[0].mode).toBe('targeted');
    expect(results[0].anchors).toContain('src/alpha.js');
    expect(results[1].mode).toBe('none');
  });

  it('deliberately wrong expectedMode → pass:false and failure listed', async () => {
    await buildCodeIndex({ rootDir: tmpDir });
    await fs.writeFile(corpusPath, JSON.stringify([
      {
        id: 'case-wrong-mode',
        prompt: 'update src/alpha.js',
        expectedMode: 'impact',
        expectedAnchors: [],
        maxTokens: 2000,
      },
    ]));

    const { results, pass } = await runGold({ projectRoot: tmpDir, corpusPath });
    expect(pass).toBe(false);
    expect(results[0].failures.some((f) => f.includes('mode'))).toBe(true);
  });

  it('budget overage is reported as a failure', async () => {
    const result = await runGoldCase(tmpDir, {
      id: 'case-budget',
      prompt: 'update src/alpha.js',
      expectedMode: 'targeted',
      expectedAnchors: [],
      maxTokens: 0,
    }, { compileContext, routeTask });
    // maxTokens 0 forces a budget failure unless the packet used nothing.
    if (result.budgetUsed > 0) {
      expect(result.pass).toBe(false);
      expect(result.failures.some((f) => f.includes('budget'))).toBe(true);
    } else {
      expect(result.pass).toBe(true);
    }
  });

  it('printScorecard emits a row per case plus totals', async () => {
    const lines = [];
    const orig = console.log;
    console.log = (line) => lines.push(line);
    try {
      printScorecard([
        { id: 'a', mode: 'none', expectedMode: 'none', anchors: [], budgetUsed: 0, maxTokens: 500, pass: true, failures: [] },
        { id: 'b', mode: 'peek', expectedMode: 'targeted', anchors: ['x.js'], budgetUsed: 10, maxTokens: 500, pass: false, failures: ['mode: expected targeted, got peek'] },
      ]);
    } finally {
      console.log = orig;
    }
    const out = lines.join('\n');
    expect(out).toContain('a | none | none');
    expect(out).toContain('b | peek | targeted');
    expect(out).toContain('scorecard: 1/2 passed');
  });
});
