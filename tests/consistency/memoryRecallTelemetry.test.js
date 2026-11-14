import { describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { recallForHook } from '../../template_project/.claude/ukit/runtime/memory-recall.mjs';

const ACTIVE = ['.ukit', 'storage', 'observability', 'segments', 'active.jsonl'];
const SECRET_QUERY = 'zebra crossing ledger sentinelprompt';

async function project() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'recall-tel-'));
  await fs.mkdir(path.join(root, 'docs'));
  await fs.writeFile(path.join(root, 'docs', 'MEMORY.md'), '- The zebra crossing ledger is rebuilt nightly by the batch job\n');
  return root;
}

async function events(root) {
  const raw = await fs.readFile(path.join(root, ...ACTIVE), 'utf8').catch(() => '');
  return raw.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

const docs = [{ id: 'record:a', type: 'derived_fact', provenance: 'manual', text: 'Use PostgreSQL for billing', created_at: 1 }];

describe('hook-lane recall telemetry', () => {
  it('writes one metadata-only retrieval.query event per recall', async () => {
    const root = await project();
    const result = await recallForHook({ projectRoot: root, query: SECRET_QUERY, docs, config: {}, limit: 2 });
    expect(result.ranked).toHaveLength(1);
    const list = (await events(root)).filter((e) => e.semantic_name === 'retrieval.query');
    expect(list).toHaveLength(1);
    const { payload } = list[0];
    expect(payload).toMatchObject({
      lane: 'hook', returned_count: 1, abstained: false, candidate_count: 1, query_token_count: 4,
    });
    expect(payload.top_score).toBeGreaterThan(0);
    expect(payload.returned_refs).toEqual(['docs/MEMORY.md:1']);
    const serialized = JSON.stringify(list[0]);
    expect(serialized).not.toContain('sentinelprompt');
    expect(serialized).not.toContain('rebuilt nightly');
  });

  it('hashes record/session ids in returned_refs, never the raw id', async () => {
    const root = await project();
    const sessionDocs = [{ id: 'session:sess-private-42', type: 'derived_fact', provenance: 'manual', text: 'Use PostgreSQL for the billing ledger', created_at: 1 }];
    const result = await recallForHook({ projectRoot: root, query: 'postgresql billing', docs: sessionDocs, config: {}, limit: 2 });
    expect(result.ranked.map((entry) => entry.doc.id)).toContain('session:sess-private-42');
    const [event] = (await events(root)).filter((e) => e.semantic_name === 'retrieval.query');
    expect(event.payload.returned_refs.some((ref) => /^[0-9a-f]{64}$/.test(ref))).toBe(true);
    expect(JSON.stringify(event)).not.toContain('sess-private-42');
  });

  it('records abstention as an explicit empty result', async () => {
    const root = await project();
    const result = await recallForHook({ projectRoot: root, query: 'completely unrelated', docs, config: {} });
    expect(result.abstained).toBe(true);
    const [event] = (await events(root)).filter((e) => e.semantic_name === 'retrieval.query');
    expect(event.payload).toMatchObject({ abstained: true, returned_count: 0, returned_refs: [] });
  });

  it('emits nothing when observability is off or memoryV2 is killed', async () => {
    const off = await project();
    await recallForHook({ projectRoot: off, query: SECRET_QUERY, docs, config: { observability: { stage: 'off' } } });
    expect(await events(off)).toEqual([]);
    const killed = await project();
    await recallForHook({ projectRoot: killed, query: SECRET_QUERY, docs, config: { memoryV2: { killSwitch: true } } });
    expect(await events(killed)).toEqual([]);
  });

  it('never throws on an unwritable project root', async () => {
    const result = await recallForHook({ projectRoot: '/nonexistent/\0bad', query: SECRET_QUERY, docs, config: {} });
    expect(Array.isArray(result.ranked)).toBe(true);
  });
});
