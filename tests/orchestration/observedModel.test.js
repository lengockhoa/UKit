// v4 M2 S1: route-audit effectiveModel = the model the host transcript reports it served
// (last real assistant record), never the requested alias; absent/synthetic → UNKNOWN.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as src from '../../src/index/sessionHistoryExtractor.js';
import * as shipped from '../../template_project/.claude/ukit/index/session-history-extractor.mjs';

let tmp;
beforeEach(() => { tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-obs-route-')); });
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); });

function transcript(lines) {
  const p = path.join(tmp, 't.jsonl');
  fs.writeFileSync(p, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return p;
}
const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const asst = (model) => ({ type: 'assistant', message: { role: 'assistant', model, content: [{ type: 'text', text: 'ok' }] } });

describe('observed model from transcript tail', () => {
  for (const [name, mod] of [['src', src], ['shipped', shipped]]) {
    it(`${name}: last served assistant model wins`, async () => {
      const p = transcript([user('a'), asst('claude-sonnet-x'), user('b'), asst('claude-opus-y'), user('c')]);
      expect((await mod.extractHistorySignalsAsync({ transcriptPath: p })).observedModel).toBe('claude-opus-y');
    });
    it(`${name}: synthetic and missing models are not observations`, async () => {
      const p = transcript([user('a'), asst('<synthetic>'), asst(''), user('b')]);
      expect((await mod.extractHistorySignalsAsync({ transcriptPath: p })).observedModel).toBeUndefined();
    });
  }
  it('twins agree and normalize bounds the id', async () => {
    const p = transcript([user('a'), asst('m'.repeat(300))]);
    const a = await src.extractHistorySignalsAsync({ transcriptPath: p });
    const b = await shipped.extractHistorySignalsAsync({ transcriptPath: p });
    expect(a).toEqual(b);
    expect(a.observedModel).toHaveLength(128);
    expect(src.normalizeHistorySignals({ observedModel: '  x ' }).observedModel).toBe('x');
    expect(src.normalizeHistorySignals({}).observedModel).toBeUndefined();
  });
  it('audit producers read observedModel, falling back to UNKNOWN', () => {
    for (const f of ['template_project/.claude/ukit/index/route-task.mjs', 'template_project/.claude/ukit/runtime/skill-router-core.mjs']) {
      const s = fs.readFileSync(path.resolve(f), 'utf8');
      expect(s).toContain("effectiveModel: routeSummary?.historySignals?.observedModel || 'UNKNOWN'");
      expect(s).not.toMatch(/effectiveModel: 'UNKNOWN'/);
    }
  });
});
