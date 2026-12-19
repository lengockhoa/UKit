// @test-size medium
// Reason for size: drives the REAL developer-verification helper entry point
// (template_project/.claude/ukit/index/verify-context.mjs) as a child process over an installed
// fixture checkout (shipped CLI + runtime dependencies copied in, real package.json scripts) —
// integration-shaped per the batch convention.
// Lane 3 row: V5-15:181.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { expectGapTie, ledgerRow, sentenceOf, sha16, verifyContextDrive } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — developer verification CLI (V5-15:181)', () => {
  it('V5-15:181 — "[Implement Developer and release verification] Establish the current implementation and expected effect of applicable obligation scope and actual tests." (verification plan names the actual commands)', { timeout: 120_000 }, async () => {
    assertRowIdentity('V5-15', '181');
    const d = await verifyContextDrive();
    // The real CLI ran successfully over the installed fixture checkout.
    expect(d.targeted.status).toBe(0);
    expect(d.targeted.lines[0]).toBe('[ukit:verify]');
    // Applicable obligation scope: the task type and the resolved mode are explicit.
    expect(d.targeted.lines.join('\n')).toContain('taskType: non-trivial');
    expect(d.targeted.lines.join('\n')).toContain('mode: targeted-tests-first');
    // Actual tests: the commands line names the REAL test command for this target — the related
    // test file — not an invented suite, with the real fallback commands behind it.
    const commandsLine = d.targeted.lines.find((l) => l.startsWith('commands:'));
    expect(commandsLine).toBe('commands: yarn test tests/store.test.js');
    const fallbackLine = d.targeted.lines.find((l) => l.startsWith('fallback:'));
    expect(fallbackLine).toContain('yarn test');
    expect(fallbackLine).toContain('yarn lint');
    // Traceable constraints: the reasons and the policy are printed, including what auto-runs
    // and what always asks.
    const reasonsLine = d.targeted.lines.find((l) => l.startsWith('reasons:'));
    expect(reasonsLine).toContain('relatedTests');
    const policyLine = d.targeted.lines.find((l) => l.startsWith('policy:'));
    expect(policyLine).toContain('auto-run-targeted');
    expect(d.targeted.lines.join('\n')).toContain('autoRunPrimary: yes');
    expect(d.targeted.lines.join('\n')).toContain('autoRunFallbacks: yes');
    expect(d.targeted.lines.join('\n')).toContain('confirmBroad: no');
    // Second target: the plan stays explicit for a different target and does NOT invent a test
    // obligation the fixture does not have (no related test file for src/other.js).
    expect(d.unrelated.status).toBe(0);
    expect(d.unrelated.lines[0]).toBe('[ukit:verify]');
    expect(d.unrelated.lines.join('\n')).toContain('taskType: non-trivial');
    expect(d.unrelated.lines.join('\n')).not.toContain('tests/store.test.js');
  });
});
