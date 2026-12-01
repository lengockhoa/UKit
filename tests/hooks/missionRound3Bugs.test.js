import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RT = '../../template_project/.claude/ukit/runtime';
const { redactText } = await import(`${RT}/mission/redact.mjs`);
const { createGraph } = await import(`${RT}/mission/graph.mjs`);
const { detectDrift } = await import(`${RT}/mission/drift.mjs`);
const { missionDir } = await import(`${RT}/mission/store.mjs`);
const { recordMemoryItem, readMemoryItems } = await import(`${RT}/mission/working.mjs`);
const { ensureMission } = await import(`${RT}/mission/store.mjs`);

const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

describe('mission round 3 bugs', () => {
  it('redactText masks prefixed/JSON-quoted credential keys (DB_PASSWORD=, GITHUB_TOKEN=, "token":)', () => {
    for (const s of ['DB_PASSWORD=supersecret1', 'GITHUB_TOKEN=abcdefgh1234', '{"token": "abcdef123456"}']) {
      const out = redactText(s).text;
      expect(out, s).toContain('[REDACTED');
      expect(out, s).not.toMatch(/supersecret1|abcdefgh1234|abcdef123456/);
    }
  });

  it('invalidateByPaths / drift match Windows backslash and ./ prefixed paths', () => {
    const g = createGraph();
    const r = g.addRequirement({ promptId: 'P-1', text: 'x' });
    const t = g.addTask({ reqIds: [r.id], title: 't', paths: ['src/x'] });
    const ac = g.addAc({ taskId: t.id, reqId: r.id });
    g.recordEvidence(ac.id, { kind: 'test', ref: 'r' });
    const f = detectDrift(g, { writtenPaths: ['src\\x\\a.js'] }).map((x) => x.code);
    expect(f).toContain('write-to-verified-paths');
    expect(g.invalidateByPaths(['.\\src\\x\\a.js'])).toEqual([t.id]);
  });

  it('missionDir never resolves outside the mission root for dot-only ids', () => {
    const root = path.join(os.tmpdir(), 'ukit-r3');
    const base = path.join(root, '.ukit', 'storage', 'mission');
    for (const id of ['..', '.']) {
      const d = missionDir(root, id);
      expect(path.dirname(d), id).toBe(base);
    }
  });

  it('a decision re-accepted after being rejected ends up accepted', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-'));
    roots.push(root);
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const ctx = { projectRoot: root, missionId, bucket: 'decision', text: 'Use sqlite' };
    await recordMemoryItem({ ...ctx, status: 'accepted' });
    await recordMemoryItem({ ...ctx, status: 'rejected' });
    await recordMemoryItem({ ...ctx, status: 'accepted' });
    const d = readMemoryItems(root, missionId).decisions;
    expect(d).toHaveLength(1);
    expect(d[0].status).toBe('accepted');
  });
});

describe('mission redact: credential-assignment regex stays linear', () => {
  it('redacting 200 KB of a-a-a-… finishes fast (no quadratic backtracking)', () => {
    const blob = 'a-'.repeat(100_000);
    const t0 = Date.now();
    const out = redactText(blob).text;
    expect(Date.now() - t0).toBeLessThan(500);
    expect(out).toBe(blob);
  });
  it('still redacts prefixed keys and leaves embedded words alone', () => {
    expect(redactText('DB_PASSWORD=supersecret1').text).toContain('[REDACTED');
    expect(redactText('x-api-key: abcdef123456').text).toContain('[REDACTED');
    expect(redactText('mytoken=abcdef123456').text).toBe('mytoken=abcdef123456');
  });
});
