import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';

const rootDir = path.resolve(import.meta.dirname, '../../..');
const cli = path.join(rootDir, 'scripts/audit/c100/implementer-attribution.mjs');
const ms = (second) => Date.UTC(2026, 0, 1, 0, 0, second);
const iso = (second) => new Date(ms(second)).toISOString();
const usage = ({ input = 5, output = 2, read = 0, write = 0 } = {}) => ({
  input_tokens: input, output_tokens: output,
  cache_read_input_tokens: read, cache_creation_input_tokens: write,
});
const sha1 = (value) => createHash('sha1').update(value).digest('hex').slice(0, 12);

const tempDirs = [];
const tempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'c100-impl-'));
  tempDirs.push(dir);
  return dir;
};
afterEach(() => { for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

/**
 * turns: [{ agents: [{ id, type?, calls: [{ s, usage }], tools?: [part], prompt?, noParent?, noMeta? }] }]
 * Tool_use parts ride on the FIRST counted assistant row so call counts stay exact.
 */
function writeSession(corpusRoot, sessionName, turns) {
  const sessionDir = path.join(corpusRoot, sessionName);
  const subDir = path.join(sessionDir, 'subagents');
  fs.mkdirSync(subDir, { recursive: true });
  const main = [];
  turns.forEach((turn, ti) => {
    const base = ti * 100;
    main.push({ type: 'user', timestamp: iso(base + 1), uuid: `u-${sessionName}-${ti}`, message: { role: 'user', content: `prompt ${ti}` } });
    const toolUses = turn.agents.map((a) => ({
      type: 'tool_use', id: `call-${a.id}`, name: 'Agent',
      input: { description: `d-${a.id}`, prompt: a.prompt ?? `delegated prompt ${a.id}`, subagent_type: a.type ?? 'feature-implementer' },
    }));
    main.push({
      type: 'assistant', timestamp: iso(base + 2), uuid: `p-${sessionName}-${ti}`,
      message: { id: `m-${sessionName}-${ti}`, model: 'claude-test', usage: usage({ input: 10 }), content: toolUses },
    });
    for (const a of turn.agents) {
      const rows = a.calls.map((c, ci) => {
        const parts = ci === 0 && a.tools ? [...a.tools, { type: 'text', text: 'sub reply' }] : [{ type: 'text', text: 'sub reply' }];
        return {
          type: 'assistant', isSidechain: true, agentId: a.id, sessionId: sessionName,
          timestamp: iso(c.s), uuid: `s-${a.id}-${ci}`,
          message: { id: `sm-${a.id}-${ci}`, model: 'claude-test', usage: c.usage, content: parts },
        };
      });
      fs.writeFileSync(path.join(subDir, `agent-${a.id}.jsonl`), `${rows.map((r) => JSON.stringify(r)).join('\n')}\n`);
      if (!a.noMeta) {
        fs.writeFileSync(path.join(subDir, `agent-${a.id}.meta.json`), JSON.stringify({
          agentType: a.type ?? 'feature-implementer', description: `desc ${a.id}`,
          toolUseId: a.noParent ? `call-missing-${a.id}` : `call-${a.id}`, spawnDepth: 1,
        }));
      }
    }
  });
  fs.writeFileSync(path.join(corpusRoot, `${sessionName}.jsonl`), `${main.map((r) => JSON.stringify(r)).join('\n')}\n`);
}

const edit = (p) => ({ type: 'tool_use', id: `t-${p}`, name: 'Edit', input: { file_path: p } });
const writeTool = (p) => ({ type: 'tool_use', id: `t-${p}`, name: 'Write', input: { file_path: p } });
const bash = (cmd, id) => ({ type: 'tool_use', id: `t-bash-${id}`, name: 'Bash', input: { command: cmd } });

function run(corpus, out, snapshot) {
  const args = [cli, '--root', corpus, '--out', out];
  if (snapshot) args.push('--snapshot', snapshot);
  return spawnSync(process.execPath, args, { encoding: 'utf8' });
}
const readOut = (out) => JSON.parse(fs.readFileSync(out, 'utf8'));

describe('c100 implementer-attribution extractor', () => {
  it('attributes calls and uncached (input + cacheWrite, never cacheRead/output) per invocation, 3 and 7 calls', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's1', [
      { agents: [
        { id: 'a1', calls: [1, 2, 3].map((s) => ({ s, usage: usage({ input: 5, write: 2, read: 10 }) })), prompt: 'shared delegated prompt' },
        { id: 'a2', calls: [20, 21, 22, 23, 24, 25, 26].map((s) => ({ s, usage: usage({ input: 5, write: 2, read: 10 }) })), prompt: 'shared delegated prompt' },
      ] },
    ]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    expect(doc.schema).toBe('c100-implementer-attribution/v1');
    expect(doc.invocations).toHaveLength(2);
    const a1 = doc.invocations.find((i) => i.agentId === 'a1');
    const a2 = doc.invocations.find((i) => i.agentId === 'a2');
    expect(a1.calls).toBe(3);
    expect(a2.calls).toBe(7);
    // uncached = input + cacheWrite per call = 7; read=10 and output=2 excluded
    expect(a1.uncached).toBe(21);
    expect(a2.uncached).toBe(49);
    expect(a1.inputSide).toBe(3 * (5 + 10 + 2));
    expect(a2.output).toBe(7 * 2);
    // rework: same session + identical promptHash; the later invocation is flagged
    expect(a1.rework).toBe('none-observed');
    expect(a2.rework).toBe('observed-later-identical');
    expect(doc.byTier).toHaveLength(1);
    expect(doc.byTier[0].tier).toBe('small');
    expect(doc.byTier[0].invocations).toBe(2);
    expect(doc.summary.invocations).toBe(2);
  });

  it('counts filesChanged as distinct Edit|Write paths and testsExecuted from test-runner Bash calls', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's2', [
      { agents: [{ id: 'w1', calls: [{ s: 10, usage: usage({ input: 5, write: 1 }) }], tools: [
        edit('/repo/src/alpha.ts'), edit('/repo/src/beta.ts'), writeTool('/repo/docs/gamma.md'), bash('yarn test', 1),
      ] }] },
    ]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    expect(doc.invocations).toHaveLength(1);
    const inv = doc.invocations[0];
    expect(inv.filesChanged).toBe(3);
    expect(inv.fileHashes).toHaveLength(3);
    expect(inv.fileHashes).toContain(sha1('/repo/src/alpha.ts'));
    expect(inv.fileHashes).toContain(sha1('/repo/src/beta.ts'));
    expect(inv.fileHashes).toContain(sha1('/repo/docs/gamma.md'));
    expect(inv.filesChangedBasis).toBe('OBSERVED');
    expect(inv.testsExecuted).toBe(1);
    expect(inv.testsExecutedBasis).toBe('OBSERVED');
  });

  it('agent with zero tool_use: filesChanged 0 marked OBSERVED zero-tool-use while outcome stays unknown', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's3', [{ agents: [{ id: 'q1', calls: [{ s: 10, usage: usage({}) }] }] }]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    const inv = doc.invocations.find((i) => i.agentId === 'q1');
    expect(inv.filesChanged).toBe(0);
    expect(inv.filesChangedBasis).toBe('OBSERVED_ZERO_TOOL_USE');
    expect(inv.testsExecuted).toBe(0);
    expect(inv.testsExecutedBasis).toBe('OBSERVED_ZERO_TOOL_USE');
    expect(inv.outcome).toBe('unknown');
    expect(inv.reviewFindings).toBe('unknown');
  });

  it('assigns documented complexity tiers deterministically at prompt-size thresholds', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's4', [
      { agents: [{ id: 'b499', calls: [{ s: 10, usage: usage({}) }], prompt: 'x'.repeat(4 * 499) }] },
      { agents: [{ id: 'm500', calls: [{ s: 110, usage: usage({}) }], prompt: 'x'.repeat(4 * 500) }] },
      { agents: [{ id: 'm1999', calls: [{ s: 210, usage: usage({}) }], prompt: 'x'.repeat(4 * 1999) }] },
      { agents: [{ id: 'l2000', calls: [{ s: 310, usage: usage({}) }], prompt: 'x'.repeat(4 * 2000) }] },
    ]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    const tierOf = (id) => doc.invocations.find((i) => i.agentId === id).tier;
    expect(tierOf('b499')).toBe('small');
    expect(tierOf('m500')).toBe('medium');
    expect(tierOf('m1999')).toBe('medium');
    expect(tierOf('l2000')).toBe('large');
    expect(doc.method.tiers).toMatch(/small|medium|large/);
  });

  it('keeps an agent with no parent link under tier unattributed and still counted', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's5', [{ agents: [{ id: 'orphan', noParent: true, calls: [{ s: 10, usage: usage({}) }] }] }]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    expect(doc.invocations).toHaveLength(1);
    const inv = doc.invocations[0];
    expect(inv.tier).toBe('unattributed');
    expect(inv.promptTokensEst).toBeNull();
    expect(inv.promptHash).toBeNull();
    expect(inv.rework).toBe('unknown');
    expect(doc.summary.invocations).toBe(1);
    expect(doc.byTier.map((t) => t.tier)).toEqual(['unattributed']);
  });

  it('never emits prompt or path text; changed paths appear only as sha1-12', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's6', [
      { agents: [{ id: 'p1', calls: [{ s: 10, usage: usage({}) }], tools: [edit('/secret/canary-path-alpha.ts')], prompt: 'PRIVACY-CANARY delegated prompt text' }] },
    ]);
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const raw = fs.readFileSync(out, 'utf8');
    expect(raw).not.toContain('PRIVACY-CANARY');
    expect(raw).not.toContain('/secret/canary-path-alpha.ts');
    const doc = readOut(out);
    expect(doc.invocations[0].fileHashes).toEqual([sha1('/secret/canary-path-alpha.ts')]);
    expect(doc.invocations[0].fileHashes[0]).toMatch(/^[0-9a-f]{12}$/);
  });

  it('cross-checks invocation count against snapshot byType feature-implementer and explains mismatches', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's7', [
      { agents: [
        { id: 'a1', calls: [1, 2, 3].map((s) => ({ s, usage: usage({ input: 5, write: 2 }) })) },
        { id: 'a2', calls: [20, 21, 22, 23, 24, 25, 26].map((s) => ({ s, usage: usage({ input: 5, write: 2 }) })) },
      ] },
    ]);
    const snapMatch = path.join(tempDir(), 'match.json');
    fs.writeFileSync(snapMatch, JSON.stringify({ schema: 'subagent-cost/v1', metrics: { byType: { 'feature-implementer': { agents: 2, calls: 10, uncached: 70 } } } }));
    const result = run(corpus, out, snapMatch);
    expect(result.status, result.stderr).toBe(0);
    let doc = readOut(out);
    expect(doc.summary.crossCheck.invocationCountMatches).toBe(true);
    expect(doc.summary.crossCheck.raw.invocations).toBe(2);
    expect(doc.summary.crossCheck.snapshot.agents).toBe(2);

    const snapOff = path.join(tempDir(), 'off.json');
    fs.writeFileSync(snapOff, JSON.stringify({ schema: 'subagent-cost/v1', metrics: { byType: { 'feature-implementer': { agents: 999, calls: 0, uncached: 0 } } } }));
    const result2 = run(corpus, out, snapOff);
    expect(result2.status, result2.stderr).toBe(0);
    doc = readOut(out);
    expect(doc.summary.crossCheck.invocationCountMatches).toBe(false);
    expect(doc.summary.crossCheck.snapshot.agents).toBe(999);
    expect(doc.summary.crossCheck.raw.invocations).toBe(2);
    expect(doc.notes.join('\n')).toMatch(/\[OBSERVED\].*(mismatch|cross-check)/i);
  });

  it('exits 0 with malformed lines, missing meta.json and an empty root; unattributed meta never enters invocations', { timeout: 30000 }, () => {
    const corpus = tempDir();
    const out = path.join(tempDir(), 'implementer.json');
    writeSession(corpus, 's8', [
      { agents: [
        { id: 'pl', type: 'planner', calls: [{ s: 10, usage: usage({}) }] },
        { id: 'nm', noMeta: true, calls: [{ s: 12, usage: usage({}) }] },
      ] },
    ]);
    const agentFile = path.join(corpus, 's8', 'subagents', 'agent-pl.jsonl');
    fs.appendFileSync(agentFile, 'not valid json\n');
    const result = run(corpus, out);
    expect(result.status, result.stderr).toBe(0);
    const doc = readOut(out);
    expect(doc.stats.malformed).toBeGreaterThanOrEqual(1);
    expect(doc.stats.missingMeta).toBeGreaterThanOrEqual(1);
    expect(doc.invocations).toHaveLength(0);
    expect(doc.summary.invocations).toBe(0);

    const empty = tempDir();
    const out2 = path.join(tempDir(), 'implementer.json');
    const result2 = run(empty, out2);
    expect(result2.status, result2.stderr).toBe(0);
    expect(readOut(out2).invocations).toHaveLength(0);
  });
});
