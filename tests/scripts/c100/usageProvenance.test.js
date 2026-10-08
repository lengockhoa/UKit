import { describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(new URL('../../../scripts/audit/c100/usage-provenance.mjs', import.meta.url));
const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'c100-usage-'));

const usage = (inputTokens, extra = {}) => ({ input_tokens: inputTokens, output_tokens: 1, ...extra });
const assistant = (id, model, tokens, extra = {}) => ({
  type: 'assistant', timestamp: '2026-01-01T00:00:00Z', uuid: `u-${id ?? 'anon'}`,
  message: { id, model, ...(tokens ? { usage: tokens } : {}), content: [{ type: 'text', text: 'synthetic call' }] },
  ...extra,
});
const user = (id, text) => ({
  type: 'user', timestamp: '2026-01-01T00:00:00Z', uuid: `u-${id}`, message: { role: 'user', content: text },
});

function writeCorpus(root, files) {
  for (const { rel, lines } of files) {
    const file = path.join(root, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')}\n`);
  }
}

function writeSnapshot(file, byModel) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ schema: 'subagent-cost-report/v1', metrics: { byModel } }));
}

const runCli = (args) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [SCRIPT, ...args]);
  let out = '';
  let err = '';
  child.stdout.on('data', (chunk) => { out += chunk; });
  child.stderr.on('data', (chunk) => { err += chunk; });
  child.on('error', reject);
  child.on('close', (code) => resolve({ code, out, err }));
});

const readOut = (outFile) => JSON.parse(fs.readFileSync(outFile, 'utf8'));
const noSnapshot = (dir) => path.join(dir, 'missing-snapshot.json');
const splitSumsToCalls = (bucket) => bucket.usageAbsent + bucket.cacheReadKeyAbsent + bucket.cacheReadZero + bucket.cacheReadPositive === bucket.calls;

describe('usage-provenance extractor (TASK-C100-001)', () => {
  it('test 1 (happy): classifies models into absent/zero/positive cache buckets', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        assistant('a1', 'model-a', usage(10, { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })),
        assistant('a2', 'model-a', usage(11, { cache_read_input_tokens: 0, cache_creation_input_tokens: 0 })),
        assistant('b1', 'model-b', usage(5, { cache_read_input_tokens: 100, cache_creation_input_tokens: 20 })),
        assistant('b2', 'model-b', usage(6, { cache_read_input_tokens: 200, cache_creation_input_tokens: 30 })),
        assistant('b3', 'model-b', usage(7, { cache_read_input_tokens: 300, cache_creation_input_tokens: 40 })),
        assistant('c1', 'model-c', usage(7)),
        assistant('c2', 'model-c', usage(8)),
        assistant('c3', 'model-c', usage(9)),
        assistant('c4', 'model-c', usage(10)),
      ] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.schema).toBe('c100-usage-provenance/v1');
    expect(result.byModel['model-a'].cacheReadZero).toBe(2);
    expect(result.byModel['model-a'].cacheWriteZero).toBe(2);
    expect(result.byModel['model-b'].cacheReadPositive).toBe(3);
    expect(result.byModel['model-c'].cacheReadKeyAbsent).toBe(4);
    expect(result.byModel['model-c'].cacheReadZero).toBe(0);
    expect(result.byModel['model-c'].cacheWriteKeyAbsent).toBe(4);
    for (const model of ['model-a', 'model-b', 'model-c']) {
      expect(splitSumsToCalls(result.byModel[model])).toBe(true);
    }
  });

  it('test 2 (edge-missing): record with no usage object counts usageAbsent, never cacheReadZero', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [assistant('n1', 'm1', null)] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.byModel.m1.calls).toBe(1);
    expect(result.byModel.m1.usageAbsent).toBe(1);
    expect(result.byModel.m1.cacheReadZero).toBe(0);
    expect(result.stats.usageAbsent).toBe(1);
  });

  it('test 3 (edge-malformed): malformed JSONL line and missing meta.json are counted, exit 0', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: ['not valid json', assistant('m1', 'm3', usage(5))] },
      { rel: 's1/subagents/agent-1.jsonl', lines: [assistant('g1', 'm3', usage(6))] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.stats.malformed).toBe(1);
    expect(result.stats.missingMeta).toBe(1);
  });

  it('test 4 (edge-streaming): two chunks with same message.id and differing cache_read flag disagreement, last chunk wins', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        assistant('chunk-1', 'm4', usage(10, { cache_read_input_tokens: 0 })),
        assistant('chunk-1', 'm4', usage(10, { cache_read_input_tokens: 50 })),
      ] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.byModel.m4.calls).toBe(1);
    expect(result.byModel.m4.streamingChunkDisagreement).toBe(1);
    expect(result.byModel.m4.cacheReadPositive).toBe(1);
    expect(result.byModel.m4.cacheReadZero).toBe(0);
  });

  it('test 5 (privacy): output JSON contains no fixture prompt text', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        user('p1', 'SECRET-PROMPT please review this'),
        assistant('a1', 'm5', usage(5, { cache_read_input_tokens: 0 })),
      ] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    expect(fs.readFileSync(outFile, 'utf8')).not.toContain('SECRET-PROMPT');
  });

  it('test 6 (edge-snapshot): snapshot cacheRead disagreement is listed with both values', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    const snapshotFile = path.join(dir, 'snapshot.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [assistant('a1', 'model-x', usage(10, { cache_read_input_tokens: 7 }))] },
    ]);
    writeSnapshot(snapshotFile, {
      'model-x': { calls: 2, input: 10, cacheRead: 5000, cacheWrite: 0, output: 1, uncached: 10, inputSide: 5010 },
    });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', snapshotFile]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    const cross = result.snapshotCrossCheck['model-x'];
    expect(cross.snapshot.cacheRead).toBe(5000);
    expect(cross.raw.cacheRead).toBe(7);
    expect(cross.snapshot.calls).toBe(2);
    expect(cross.raw.calls).toBe(1);
    expect(cross.matches).toBe(false);
  });

  it('test 7 (edge-alias): alias strings with different usage key signatures are flagged', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        assistant('d1', 'deepseek-flash', usage(5)),
        assistant('d2', 'deepseek/deepseek-v4.1-flash', usage(5, { cached_tokens: 3 })),
      ] },
    ]);
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    const sigA = Object.keys(result.byModel['deepseek-flash'].keySignatures);
    const sigB = Object.keys(result.byModel['deepseek/deepseek-v4.1-flash'].keySignatures);
    expect(sigA).not.toEqual(sigB);
    const group = result.aliasGroups.find((entry) => entry.aliases.includes('deepseek-flash')
      && entry.aliases.includes('deepseek/deepseek-v4.1-flash'));
    expect(group).toBeTruthy();
    expect(group.aliasSignatureDiffers).toBe(true);
  });

  it('test 8 (edge-provider): model name alone yields providerSignals unknown and verdict UNKNOWN', async () => {
    const dir = temp();
    const root = path.join(dir, 'corpus');
    const outFile = path.join(dir, 'out.json');
    const snapshotFile = path.join(dir, 'snapshot.json');
    writeCorpus(root, [
      { rel: 's1.jsonl', lines: [
        assistant(undefined, 'mystery-model', usage(5, { cache_read_input_tokens: 0 })),
        assistant(undefined, 'mystery-model', usage(6)),
      ] },
    ]);
    writeSnapshot(snapshotFile, {
      'mystery-model': { calls: 2, input: 100, cacheRead: 0, cacheWrite: 0, output: 2, uncached: 100, inputSide: 100 },
      'other-model': { calls: 1, input: 10, cacheRead: 0, cacheWrite: 0, output: 1, uncached: 10, inputSide: 10 },
    });
    const { code } = await runCli(['--root', root, '--out', outFile, '--snapshot', snapshotFile]);
    expect(code).toBe(0);
    const result = readOut(outFile);
    expect(result.byModel['mystery-model'].providerSignals).toEqual({ unknown: 2 });
    expect(result.largestGroups[0].model).toBe('mystery-model');
    expect(result.largestGroups[0].verdict).toBe('UNKNOWN');
  });

  it('FR-001 errors: missing root exits 1 with "root not found"; empty root exits 0 with empty byModel', async () => {
    const dir = temp();
    const outFile = path.join(dir, 'out.json');
    const missing = await runCli(['--root', path.join(dir, 'nope'), '--out', outFile, '--snapshot', noSnapshot(dir)]);
    expect(missing.code).toBe(1);
    expect(`${missing.out}${missing.err}`).toContain('root not found');
    const emptyRoot = path.join(dir, 'empty');
    fs.mkdirSync(emptyRoot, { recursive: true });
    const emptyOut = path.join(dir, 'empty-out.json');
    const empty = await runCli(['--root', emptyRoot, '--out', emptyOut, '--snapshot', noSnapshot(dir)]);
    expect(empty.code).toBe(0);
    expect(readOut(emptyOut).byModel).toEqual({});
  });
});
