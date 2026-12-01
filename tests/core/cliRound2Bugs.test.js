import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { validateTaskFile } from '../../src/core/taskBudgetValidator.js';
import { compactContextBlock } from '../../src/core/compact/index.js';
import { compressToolOutput } from '../../src/core/output/index.js';
import { buildReviewVerdictBatch } from '../../src/decision/reviewVerdict.js';
import { buildStatePacket } from '../../src/decision/statePacket.js';
import { probeGateway } from '../../src/core/gatewayProbe.js';
import { runFeedback } from '../../src/cli/commands/feedback.js';

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

describe('taskBudgetValidator: aligned markdown separator row', () => {
  const task = (sep) => {
    const rows = Array.from({ length: 8 }, (_, i) => `| ${i + 1} | unit | t${i} | ok |`).join('\n');
    return `## Goal\n\nShip it.\n\n## Test Cases\n\n| # | Type | Name | Expected |\n${sep}\n${rows}\n\n## Verification Commands\n\n\`\`\`bash\nyarn vitest run a.test.js\n\`\`\`\n`;
  };

  it('8 data rows behind a `|:---|:---:|` separator are not over the 8-case limit', () => {
    const result = validateTaskFile(task('|:---|:---:|---:|:---|'));
    expect(result.reasons.map((r) => r.criterion)).not.toContain('test-case-count');
    expect(result.verdict).toBe('ok');
  });

  it('plain `|---|` separator still counts exactly 8 rows', () => {
    expect(validateTaskFile(task('|---|---|---|---|')).verdict).toBe('ok');
  });

  it('the shipped template twin agrees on the aligned separator', async () => {
    const twin = await import('../../template_project/.claude/ukit/index/task-budget-validator.mjs');
    const result = twin.validateTaskFile(task('|:---|:---:|---:|:---|'));
    expect(result.reasons.map((r) => r.criterion)).not.toContain('test-case-count');
    expect(result.verdict).toBe('ok');
  });
});

describe('truncation never splits a surrogate pair', () => {
  it('compactContextBlock forced anchor truncation keeps valid UTF-16', () => {
    for (let t = 5; t < 15; t += 1) {
      const r = compactContextBlock(['x', `aError: ${'😀'.repeat(200)}`], {
        maxTokens: t, maxLines: 3, anchorPatterns: [/Error/],
      });
      expect(LONE_SURROGATE.test(r.text), `maxTokens=${t}`).toBe(false);
    }
  });

  it('compressToolOutput forced first line truncation keeps valid UTF-16', () => {
    for (let t = 2; t < 12; t += 1) {
      const r = compressToolOutput({ command: `echo ${'😀'.repeat(300)}`, stdout: 'ok', maxTokens: t, maxLines: 5 });
      expect(LONE_SURROGATE.test(r.summary ?? r.text ?? JSON.stringify(r)), `maxTokens=${t}`).toBe(false);
    }
  });

  it('review verdict finding claim truncated at 160 keeps valid UTF-16', () => {
    const r = buildReviewVerdictBatch({ findings: [{ claim: `${'a'.repeat(158)}😀😀` }] });
    expect(LONE_SURROGATE.test(r.findings[0].claim)).toBe(false);
    expect(r.findings[0].claim.length).toBeLessThanOrEqual(160);
  });

  it('state packet summary truncated at 280 keeps valid UTF-16', () => {
    const p = buildStatePacket({ summary: `${'a'.repeat(279)}😀` });
    expect(LONE_SURROGATE.test(p.summary)).toBe(false);
  });

  it('gateway probe error detail truncated at 300 keeps valid UTF-16', async () => {
    const msg = `${'a'.repeat(299)}😀`;
    const fetchImpl = async () => new Response(JSON.stringify({ error: { message: msg } }), { status: 404 });
    const res = await probeGateway({ baseUrl: 'http://127.0.0.1:1', apiKey: 'k', fetchImpl, env: {} });
    expect(LONE_SURROGATE.test(res.streaming.errorDetail)).toBe(false);
  });
});

describe('ukit feedback with an unquoted multi-word label', () => {
  let tmp;
  beforeEach(async () => { tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-r2-fb-')); });
  afterEach(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

  it('`ukit feedback wrong route picked` records the whole text, not just the first word', async () => {
    await runFeedback({ projectRoot: tmp, argv: ['wrong', 'route', 'picked'], config: { observability: { stage: 'off' } } });
    const raw = await fs.readFile(path.join(tmp, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl'), 'utf8');
    expect(JSON.parse(raw.trim()).text).toBe('wrong route picked');
  });
});
