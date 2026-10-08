import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildTree } from '../../fixtures/subagent-cost/buildTree.js';

const rootDir = path.resolve(import.meta.dirname, '../../..');
const cli = path.join(rootDir, 'scripts/audit/c100/trees-lifetimes.mjs');
const ms = (second) => Date.UTC(2026, 0, 1, 0, 0, second);
const iso = (second) => new Date(ms(second)).toISOString();
const usage = ({ input = 5, output = 2, read, write } = {}) => {
  const u = { input_tokens: input, output_tokens: output };
  if (read !== undefined) u.cache_read_input_tokens = read;
  if (write !== undefined) u.cache_creation_input_tokens = write;
  return u;
};

const tempDirs = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c100-trees-'));
  tempDirs.push(dir);
  return dir;
};
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

/** turns: [{ agents: [{ id, type, calls: [{ s, usage }], depth? }] }] */
function writeSession(corpusRoot, sessionName, turns) {
  const sessionDir = path.join(corpusRoot, sessionName);
  const subDir = path.join(sessionDir, 'subagents');
  fs.mkdirSync(subDir, { recursive: true });
  const main = [];
  turns.forEach((turn, ti) => {
    const base = ti * 100;
    main.push({ type: 'user', timestamp: iso(base + 1), uuid: `u-${sessionName}-${ti}`, message: { role: 'user', content: `prompt ${ti}` } });
    const toolUses = turn.agents.map((a) => ({ type: 'tool_use', id: `call-${a.id}`, name: 'Agent', input: { description: `d-${a.id}`, prompt: `delegated prompt ${a.id}`, subagent_type: a.type } }));
    main.push({ type: 'assistant', timestamp: iso(base + 2), uuid: `p-${sessionName}-${ti}`, message: { id: `m-${sessionName}-${ti}`, model: 'claude-test', usage: usage({ input: 10 }), content: toolUses } });
    for (const a of turn.agents) {
      const rows = a.calls.map((c, ci) => ({
        type: 'assistant', isSidechain: true, agentId: a.id, sessionId: sessionName,
        timestamp: iso(c.s), uuid: `s-${a.id}-${ci}`,
        message: { id: `sm-${a.id}-${ci}`, model: c.model ?? 'claude-test', usage: c.usage, content: [{ type: 'text', text: 'sub reply' }] },
      }));
      fs.writeFileSync(path.join(subDir, `agent-${a.id}.jsonl`), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
      fs.writeFileSync(path.join(subDir, `agent-${a.id}.meta.json`), JSON.stringify({ agentType: a.type, description: `desc ${a.id}`, toolUseId: `call-${a.id}`, spawnDepth: a.depth ?? 1 }));
    }
  });
  fs.writeFileSync(path.join(corpusRoot, `${sessionName}.jsonl`), `${main.map((r) => JSON.stringify(r)).join('\n')}\n`);
}

const agent = (id, type, calls, depth) => ({ id, type, calls, depth });

function emptySnapshot(dir) {
  const file = path.join(dir, 'snapshot.json');
  fs.writeFileSync(file, JSON.stringify({ schema: 'subagent-cost/v1', metrics: { topAgents: [], topTurns: [] } }));
  return file;
}

function run(corpus, outDir, snapshot) {
  return spawnSync(process.execPath, [cli, '--root', corpus, '--out-dir', outDir, '--snapshot', snapshot], { encoding: 'utf8' });
}

function readOut(outDir) {
  return {
    trees: JSON.parse(fs.readFileSync(path.join(outDir, 'trees.json'), 'utf8')),
    lifetimes: JSON.parse(fs.readFileSync(path.join(outDir, 'lifetimes.json'), 'utf8')),
  };
}

describe('c100 trees-lifetimes extractor', () => {
  it('ranks 3 turns with 5/2/1 agents with exact call counts and maxDepth', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 's1', [
      { agents: [agent('a1', 'planner', [{ s: 10, usage: usage({ input: 10 }) }]), agent('a2', 'planner', [{ s: 12, usage: usage({ input: 10 }) }]), agent('a3', 'reviewer', [{ s: 14, usage: usage({ input: 10 }) }]), agent('a4', 'reviewer', [{ s: 16, usage: usage({ input: 10 }) }]), agent('a5', 'tester', [{ s: 18, usage: usage({ input: 10 }) }])] },
      { agents: [agent('b1', 'planner', [{ s: 110, usage: usage({ input: 10 }) }]), agent('b2', 'tester', [{ s: 112, usage: usage({ input: 10 }) }])] },
      { agents: [agent('c1', 'tester', [{ s: 210, usage: usage({ input: 10 }) }])] },
    ]);
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const { trees, lifetimes } = readOut(out);
    expect(trees.schema).toBe('c100-trees/v1');
    expect(lifetimes.schema).toBe('c100-lifetimes/v1');
    expect(trees.top20).toHaveLength(3);
    expect(trees.top20.map((r) => [r.agents, r.calls, r.maxDepth])).toEqual([[5, 6, 1], [2, 3, 1], [1, 2, 1]]);
    expect(trees.top20.every((r) => typeof r.parallel === 'boolean')).toBe(true);
    expect(trees.case127.matched).toBe(false);
    expect(trees.case127.agents).toBe(5);
    expect(trees.case127.turnId).toBe('s1#1');
  });

  it('builds a cumulative uncached curve equal to the running sum for a 4-call agent', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 'poly', [
      { agents: [agent('poly', 'feature-implementer', [
        { s: 10, usage: usage({ input: 10, output: 1, read: 0, write: 0 }) },
        { s: 11, usage: usage({ input: 20, output: 2, read: 30, write: 4 }) },
        { s: 12, usage: usage({ input: 30, output: 2, read: 0, write: 5 }) },
        { s: 13, usage: usage({ input: 40, output: 2, read: 0, write: 6 }) },
      ])] },
    ]);
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const { lifetimes } = readOut(out);
    expect(lifetimes.agents).toHaveLength(1);
    const row = lifetimes.agents[0];
    expect(row.agentId).toBe('poly');
    expect(row.calls).toBe(4);
    // uncached per call = input + cacheWrite (metrics.mjs formula): 10, 24, 35, 46
    expect(row.cumulativeUncached).toEqual([10, 34, 69, 115]);
    expect(row.cumulativeUncached).toHaveLength(4);
    expect(row.perCall.fresh).toEqual([10, 20, 30, 40]);
    expect(row.perCall.inputSide).toEqual([10, 54, 35, 46]);
    expect(row.perCall.cacheRead).toEqual([0, 30, 0, 0]);
    expect(row.perCall.cacheWrite).toEqual([0, 4, 5, 6]);
    expect(row.perCall.output).toEqual([1, 2, 2, 2]);
  });

  it('handles a single-call agent and a corpus with fewer than 20 trees (exit 0)', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 'tiny', [{ agents: [agent('solo', 'planner', [{ s: 10, usage: usage({ input: 7 }) }])] }]);
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const { trees, lifetimes } = readOut(out);
    expect(trees.top20.length).toBeLessThan(20);
    expect(trees.top20).toHaveLength(1);
    expect(lifetimes.agents).toHaveLength(1);
    expect(lifetimes.agents[0].cumulativeUncached).toHaveLength(1);
    expect(lifetimes.agents[0].knees).toEqual([]);
    expect(lifetimes.agents[0].growthRate.tokensPerCall).toBeNull();
  });

  it('flags parallel only when agent [firstTs,lastTs] intervals overlap', { timeout: 30000 }, () => {
    const disjointCorpus = tempDir();
    const disjointOut = tempDir();
    const overlapCorpus = tempDir();
    const overlapOut = tempDir();
    const snapshot = emptySnapshot(tempDir());
    writeSession(disjointCorpus, 'par', [{ agents: [agent('p1', 'planner', [{ s: 10, usage: usage({ input: 10 }) }]), agent('p2', 'planner', [{ s: 12, usage: usage({ input: 10 }) }])] }]);
    writeSession(overlapCorpus, 'par', [{ agents: [agent('p1', 'planner', [{ s: 10, usage: usage({ input: 10 }) }]), agent('p2', 'planner', [{ s: 10, usage: usage({ input: 10 }) }])] }]);
    const disjoint = run(disjointCorpus, disjointOut, snapshot);
    const overlap = run(overlapCorpus, overlapOut, snapshot);
    expect(disjoint.status, disjoint.stderr).toBe(0);
    expect(overlap.status, overlap.stderr).toBe(0);
    expect(readOut(disjointOut).trees.top20[0].parallel).toBe(false);
    expect(readOut(disjointOut).trees.top20[0].sequentialVsParallel.parallelPairs).toBe(0);
    expect(readOut(overlapOut).trees.top20[0].parallel).toBe(true);
    expect(readOut(overlapOut).trees.top20[0].sequentialVsParallel.parallelPairs).toBe(1);
  });

  it('reports compactions "unknown" and outcome "UNKNOWN" when no markers exist', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 'quiet', [{ agents: [agent('q1', 'planner', [{ s: 10, usage: usage({ input: 10 }) }])] }]);
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const { trees, lifetimes } = readOut(out);
    expect(lifetimes.agents[0].compactions).toBe('unknown');
    expect(lifetimes.agents[0].outcome).toBe('UNKNOWN');
    expect(trees.top20[0].outcome).toBe('UNKNOWN');
  });

  it('never emits prompt or description text in either JSON output', { timeout: 30000 }, () => {
    const corpus = buildTree(path.join(tempDir(), 'tree'));
    const out = tempDir();
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const treesText = fs.readFileSync(path.join(out, 'trees.json'), 'utf8');
    const lifetimesText = fs.readFileSync(path.join(out, 'lifetimes.json'), 'utf8');
    expect(treesText).not.toContain('synthetic');
    expect(lifetimesText).not.toContain('synthetic');
    const canary = 'CANARY_SECRET_STRING';
    const transcript = path.join(corpus, `${path.basename(corpus)}.jsonl`);
    fs.writeFileSync(transcript, fs.readFileSync(transcript, 'utf8').replaceAll('synthetic delegated prompt', canary));
    const meta = path.join(corpus, path.basename(corpus), 'subagents', 'agent-plan.meta.json');
    fs.writeFileSync(meta, fs.readFileSync(meta, 'utf8').replace('synthetic planner', canary));
    const canaryOut = tempDir();
    const canaryResult = run(corpus, canaryOut, emptySnapshot(tempDir()));
    expect(canaryResult.status, canaryResult.stderr).toBe(0);
    expect(fs.readFileSync(path.join(canaryOut, 'trees.json'), 'utf8')).not.toContain(canary);
    expect(fs.readFileSync(path.join(canaryOut, 'lifetimes.json'), 'utf8')).not.toContain(canary);
  });

  it('cross-checks snapshot topAgents and flags call-count mismatches with both numbers', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 'xcheck', [{ agents: [agent('x1', 'tester', [{ s: 10, usage: usage({ input: 7, read: 0, write: 0 }) }, { s: 11, usage: usage({ input: 8, read: 0, write: 0 }) }])] }]);
    const snapshot = path.join(tempDir(), 'snapshot.json');
    fs.writeFileSync(snapshot, JSON.stringify({ schema: 'subagent-cost/v1', metrics: { topAgents: [{ agentId: 'x1', agentType: 'tester', turnId: 'xcheck#1', calls: 5, uncached: 9999, inputSide: 9999, output: 9 }], topTurns: [] } }));
    const result = run(corpus, out, snapshot);
    expect(result.status, result.stderr).toBe(0);
    const { trees } = readOut(out);
    expect(trees.crossCheck.available).toBe(true);
    expect(trees.crossCheck.topAgents).toHaveLength(1);
    const flagged = trees.crossCheck.topAgents[0];
    expect(flagged.agentId).toBe('x1');
    expect(flagged.callsMatch).toBe(false);
    expect(flagged.snapshot.calls).toBe(5);
    expect(flagged.raw.calls).toBe(2);
    // raw uncached = (7+0) + (8+0) = 15
    expect(flagged.raw.uncached).toBe(15);
    expect(flagged.snapshot.uncached).toBe(9999);
    expect(flagged.uncachedMatch).toBe(false);
  });

  it('falls back to the max-agents turn with matched:false when no turn has 127 agents', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = tempDir();
    writeSession(corpus, 'c8', [
      { agents: [agent('a', 'planner', [{ s: 10, usage: usage({ input: 10 }) }]), agent('b', 'planner', [{ s: 12, usage: usage({ input: 10 }) }]), agent('c', 'planner', [{ s: 14, usage: usage({ input: 10 }) }])] },
    ]);
    const result = run(corpus, out, emptySnapshot(tempDir()));
    expect(result.status, result.stderr).toBe(0);
    const { trees } = readOut(out);
    expect(trees.case127.matched).toBe(false);
    expect(trees.case127.turnId).toBe('c8#1');
    expect(trees.case127.agents).toBe(3);
  });

  it('exits 1 with "root not found" for a missing corpus root', { timeout: 30000 }, () => {
    const result = run('/definitely/not/a/corpus', tempDir(), emptySnapshot(tempDir()));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('root not found');
  });
});
