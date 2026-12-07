import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { utimesSync } from 'node:fs';
import { redact } from '../../scripts/audit/field-telemetry.mjs';
import { buildResult as gapBuild } from '../../scripts/audit/c100/attribution-gap.mjs';
import { buildOutputs as treesBuild } from '../../scripts/audit/c100/trees-lifetimes.mjs';
import { buildOutputs as implBuild } from '../../scripts/audit/c100/implementer-attribution.mjs';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const tmps = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-')); tmps.push(d); return d; };
afterEach(() => { for (const d of tmps.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const write = (file, lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
};
const assistant = (id, usage, extra = {}) => ({
  type: 'assistant', timestamp: '2026-01-01T00:00:00Z', uuid: `u-${id}`,
  message: { id, model: 'm', usage, content: [{ type: 'text', text: 'x' }] }, ...extra,
});

const GUARD = path.join(REPO_ROOT_DIR, 'scripts/audit/decision-coverage.mjs');
function guard(source) {
  const dir = tmp();
  const file = path.join(dir, 'seeded.js');
  fs.writeFileSync(file, source);
  return spawnSync(process.execPath, [GUARD, '--extra-scan', file], { encoding: 'utf8', timeout: 30_000 });
}

describe('round 9: decision-coverage choice-set discovery', () => {
  it('a one-member list with a trailing comma is not a choice set', () => {
    const r = guard('const ONE = ["a",];\nexport function decideOne(x) { return ONE.includes(x) ? x : "a"; }\n');
    expect(r.status).toBe(0);
  });
  it('a two-member list with a trailing comma still is', () => {
    const r = guard('const TWO = [\n"a",\n"b",\n];\nexport function decideTwo(x) { return TWO.includes(x) ? x : "a"; }\n');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('seeded.js:decideTwo');
  });
  it('Object.freeze(new Set([...])) is recognised as a choice set', () => {
    const r = guard('const MODES = Object.freeze(new Set(["a", "b"]));\nexport function decideMode(x) { return MODES.has(x) ? x : "a"; }\n');
    expect(r.status).toBe(1);
    expect(r.stdout).toContain('seeded.js:decideMode');
  });
});

describe('round 9: field-telemetry redact', () => {
  it('masks JSON-quoted secret keys', () => {
    const out = redact('curl -d \'{"password": "hunter2hunter2", "api_key":"abc123"}\'');
    expect(out).not.toContain('hunter2');
    expect(out).not.toContain('abc123');
  });
  it('still masks plain assignment', () => {
    expect(redact('TOKEN=abcdef')).toBe('TOKEN=<redacted>');
  });
});

describe('round 9: c100 usage key presence', () => {
  const PROV = path.join(REPO_ROOT_DIR, 'scripts/audit/c100/usage-provenance.mjs');
  it('usage-provenance treats blank/boolean cache values as absent, not zero', () => {
    const dir = tmp();
    const root = path.join(dir, 'c');
    write(path.join(root, 's.jsonl'), [
      assistant('a1', { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: '' }),
      assistant('a2', { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: true }),
    ]);
    const out = path.join(dir, 'o.json');
    const r = spawnSync(process.execPath, [PROV, '--root', root, '--out', out, '--snapshot', path.join(dir, 'none.json')], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    const m = JSON.parse(fs.readFileSync(out, 'utf8')).byModel.m;
    expect(m.cacheReadKeyAbsent).toBe(2);
    expect(m.cacheReadZero).toBe(0);
  });

  it('trees-lifetimes counts a null cache key as absent (matches reader)', async () => {
    const dir = tmp();
    const root = path.join(dir, 'c');
    write(path.join(root, 's.jsonl'), [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'go' } }]);
    write(path.join(root, 's', 'subagents', 'agent-a1.jsonl'), [
      assistant('x1', { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: null, cache_creation_input_tokens: null }),
    ]);
    write(path.join(root, 's', 'subagents', 'agent-a1.meta.json'.replace('.json', '.json')), []);
    fs.writeFileSync(path.join(root, 's', 'subagents', 'agent-a1.meta.json'), JSON.stringify({ agentType: 'w' }));
    const { lifetimes } = await treesBuild(root, { snapshotPath: path.join(dir, 'none.json') });
    expect(lifetimes.agents[0].cacheMetaStatus).toEqual(['absent']);
    expect(lifetimes.agents[0].cacheMetaConfidence.readKeysPresent).toBe(0);
  });

  it('attribution-gap field coverage does not count a blank cache value as derived', async () => {
    const dir = tmp();
    const root = path.join(dir, 'c');
    write(path.join(root, 's.jsonl'), [
      assistant('a1', { input_tokens: '', output_tokens: 1, cache_read_input_tokens: '' }),
    ]);
    const res = await gapBuild(root, { snapshotPath: null });
    expect(res.fieldCoverage.input.derivedCount).toBe(0);
    expect(res.fieldCoverage.cache_read.derivedCount).toBe(0);
  });
});

describe('round 9: implementer-attribution drift evidence', () => {
  it('newest transcript mtime considers new sub-agent files, not only top-level entries', async () => {
    const dir = tmp();
    const root = path.join(dir, 'c');
    write(path.join(root, 's.jsonl'), [{ type: 'user', timestamp: '2026-01-01T00:00:00Z', message: { content: 'go' } }]);
    const agentFile = path.join(root, 's', 'subagents', 'agent-a1.jsonl');
    write(agentFile, [assistant('x1', { input_tokens: 1, output_tokens: 1 })]);
    fs.writeFileSync(path.join(root, 's', 'subagents', 'agent-a1.meta.json'), JSON.stringify({ agentType: 'feature-implementer' }));
    const old = new Date('2026-01-01T00:00:00Z');
    const fresh = new Date('2026-06-01T00:00:00Z');
    utimesSync(path.join(root, 's.jsonl'), old, old);
    utimesSync(path.join(root, 's'), old, old);
    utimesSync(path.join(root, 's', 'subagents'), old, old);
    utimesSync(path.join(root, 's', 'subagents', 'agent-a1.meta.json'), old, old);
    utimesSync(agentFile, fresh, fresh);
    const snap = path.join(dir, 'snap.json');
    fs.writeFileSync(snap, JSON.stringify({ generatedAt: '2026-03-01T00:00:00.000Z', metrics: { byType: { 'feature-implementer': { agents: 0, calls: 0, uncached: 0 } } } }));
    const out = await implBuild(root, { snapshotPath: snap });
    expect(out.summary.crossCheck.newestTranscriptMtime).toBe(fresh.toISOString());
    expect(out.summary.crossCheck.driftEvidence).toMatch(/postdates/);
  });
});
