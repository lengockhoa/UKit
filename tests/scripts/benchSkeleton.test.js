import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { runGold, runGoldCase, printScorecard, summarizeResults, writeScorecardJson } from '../../scripts/bench/runGold.mjs';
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
    // totals block added by DOC-301
    expect(out).toContain('totals:');
    expect(out).toContain('passRate: 50.0%');
    expect(out).toContain('modeAccuracy: 50.0%');
    expect(out).toContain('anchorPrecision:');
    expect(out).toContain('anchorRecall:');
    expect(out).toContain('meanBudgetUsedPct:');
  });
});

describe('summarizeResults aggregation', () => {
  it('computes passRate/modeAccuracy/anchorPrecision/anchorRecall/meanBudgetUsedPct on a 3-result fixture', () => {
    const results = [
      {
        id: 'ok-1', mode: 'targeted', expectedMode: 'targeted',
        anchors: ['a.js', 'b.js'], anchorHits: ['a.js', 'b.js'], anchorMisses: [],
        expectedAnchors: ['a.js', 'b.js'], budgetUsed: 100, maxTokens: 200, pass: true, failures: [],
      },
      {
        id: 'ok-2', mode: 'none', expectedMode: 'none',
        anchors: [], anchorHits: [], anchorMisses: [],
        expectedAnchors: [], budgetUsed: 50, maxTokens: 100, pass: true, failures: [],
      },
      {
        id: 'bad', mode: 'peek', expectedMode: 'targeted',
        anchors: ['c.js'], anchorHits: ['c.js'], anchorMisses: ['d.js'],
        expectedAnchors: ['c.js', 'd.js'], budgetUsed: 300, maxTokens: 100, pass: false, failures: ['x'],
      },
    ];
    const s = summarizeResults(results);
    expect(s.total).toBe(3);
    expect(s.passed).toBe(2);
    expect(s.passRate).toBeCloseTo(2 / 3);
    expect(s.modeAccuracy).toBeCloseTo(2 / 3);
    // pooled precision: hits 3 / found 3 = 1; recall: hits 3 / expected 4 = 0.75
    expect(s.anchorPrecision).toBe(1);
    expect(s.anchorRecall).toBeCloseTo(3 / 4);
    // mean budget pct: (0.5 + 0.5 + 3) / 3 = 4/3
    expect(s.meanBudgetUsedPct).toBeCloseTo(4 / 3);
  });

  it('empty results returns zeros/nulls without divide-by-zero throw', () => {
    const s = summarizeResults([]);
    expect(s.total).toBe(0);
    expect(s.passed).toBe(0);
    expect(s.passRate).toBe(0);
    expect(s.modeAccuracy).toBeNull();
    expect(s.anchorPrecision).toBeNull();
    expect(s.anchorRecall).toBeNull();
    expect(s.meanBudgetUsedPct).toBeNull();
  });

  it('result with empty anchor sets is excluded from precision/recall denominators', () => {
    const results = [
      {
        id: 'empty-anchors', mode: 'none', expectedMode: 'none',
        anchors: [], anchorHits: [], anchorMisses: [],
        expectedAnchors: [], budgetUsed: 10, maxTokens: 100, pass: true, failures: [],
      },
      {
        id: 'hit', mode: 'targeted', expectedMode: 'targeted',
        anchors: ['a.js'], anchorHits: ['a.js'], anchorMisses: [],
        expectedAnchors: ['a.js'], budgetUsed: 10, maxTokens: 100, pass: true, failures: [],
      },
    ];
    const s = summarizeResults(results);
    // empty-anchor case contributes 0 to both denominators; pooled over real anchors only
    expect(s.anchorPrecision).toBe(1);
    expect(s.anchorRecall).toBe(1);
  });
});

describe('runGoldCase anchor hit/miss', () => {
  it('returns anchorHits/anchorMisses partitioning expectedAnchors', async () => {
    const stubCompile = async () => ({
      task_type: 'targeted',
      anchors: [{ path: 'src/a.js' }],
      evidence: [],
      budget: { used: 10 },
    });
    const stubRoute = () => ({ mode: 'targeted' });
    const result = await runGoldCase(tmpDir, {
      id: 'case-anchors',
      prompt: 'p',
      expectedMode: 'targeted',
      expectedAnchors: ['src/a.js', 'src/missing.js'],
      maxTokens: 100,
    }, { compileContext: stubCompile, routeTask: stubRoute });
    expect(result.anchorHits).toEqual(['src/a.js']);
    expect(result.anchorMisses).toEqual(['src/missing.js']);
    expect([...result.anchorHits, ...result.anchorMisses].sort()).toEqual(['src/a.js', 'src/missing.js']);
    expect(result.expectedAnchors).toEqual(['src/a.js', 'src/missing.js']);
  });
});

describe('--json scorecard output', () => {
  it('writeScorecardJson writes parseable { generatedAt, results, summary }', async () => {
    const outPath = path.join(tmpDir, 'scorecard.json');
    const results = [
      {
        id: 'r1', mode: 'none', expectedMode: 'none', anchors: [],
        anchorHits: [], anchorMisses: [], expectedAnchors: [],
        budgetUsed: 10, maxTokens: 100, pass: true, failures: [],
      },
    ];
    await writeScorecardJson(outPath, results);
    const parsed = JSON.parse(await fs.readFile(outPath, 'utf8'));
    expect(typeof parsed.generatedAt).toBe('string');
    expect(parsed.results).toHaveLength(1);
    expect(parsed.summary.total).toBe(1);
    expect(parsed.summary.passed).toBe(1);
    expect(parsed.summary.passRate).toBe(1);
  });

  it('--json bad path → stderr + exit code 1', async () => {
    const script = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '..', '..', 'scripts', 'bench', 'runGold.mjs',
    );
    const badPath = path.join(tmpDir, 'no-such-dir', 'deep', 'scorecard.json');
    // valid empty corpus so the ONLY failure is the --json write
    await fs.writeFile(corpusPath, JSON.stringify([]));
    let code = 0;
    let stderr = '';
    try {
      execFileSync(process.execPath, [script, '--project', tmpDir, '--corpus', corpusPath, '--json', badPath], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      code = error.status;
      stderr = error.stderr?.toString() ?? '';
    }
    expect(code).toBe(1);
    expect(stderr).toContain('[bench]');
  });
});
