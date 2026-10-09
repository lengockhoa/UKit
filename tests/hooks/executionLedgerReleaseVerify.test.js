import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Micro-fix #1 — `yarn release:verify` is the project's release gate; a green run must
// record as a verification receipt (with a typed verdict), exactly like `yarn test`.

let root;

function ledgerReceipts(sessionId) {
  const file = path.join(root, '.ukit/storage/cache/exec-ledger', `${sessionId}.json`);
  return JSON.parse(fs.readFileSync(file, 'utf8')).receipts || [];
}

async function recordBash(sessionId, command, toolOutput = { output: 'ok' }) {
  const result = await recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: sessionId,
      tool_use_id: `tu-${sessionId}`,
      tool_input: { command },
      tool_output: toolOutput,
    },
    harness: 'claude-code',
  });
  // Untracked tool (no verification evidence, no git workspace) → rejected, nothing written.
  if (result?.rejected) return [];
  return ledgerReceipts(sessionId).filter((r) => r.toolName === 'Bash');
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-relverify-'));
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.claude/ukit/skill-router-state.json'),
    JSON.stringify({
      requestKey: 'req-1',
      source: 'skill-router',
      routeSummary: { line: 'task=local-fix', executionMode: 'local-fix', executionContract: { completionEvidence: ['verification-evidence'] } },
    }),
  );
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe('execution ledger recognizes release:verify as verification', () => {
  it('control: yarn test records a verification receipt (harness sanity)', async () => {
    const receipts = await recordBash('sess-control', 'yarn test');
    expect(receipts).toHaveLength(1);
    expect(receipts[0].kind).toBe('verification');
  });

  it.each([
    ['yarn release:verify'],
    ['npm run release:verify'],
    ['pnpm release:verify -- --post-publish'],
  ])('%s → verification receipt with verdict', async (command) => {
    const receipts = await recordBash(`sess-${command.replace(/\W+/g, '-')}`, command);
    expect(receipts).toHaveLength(1);
    expect(receipts[0].kind).toBe('verification');
    expect(receipts[0].verdict).toBeTruthy();
  });

  // The real-exit-code idiom: the runner is followed by a shell terminator, not whitespace/EOL.
  it.each([
    ['yarn release:verify; echo "exit=$?"'],
    ['yarn release:verify && echo done'],
    ['yarn release:verify|tee /tmp/out.log'],
  ])('%s → still a verification receipt', async (command) => {
    const receipts = await recordBash(`sess-term-${command.replace(/\W+/g, '-')}`, command);
    expect(receipts).toHaveLength(1);
    expect(receipts[0].kind).toBe('verification');
  });

  it('a failing release:verify is recorded as a failed verification', async () => {
    const receipts = await recordBash('sess-fail', 'yarn release:verify', { output: 'FAIL', exit_code: 1 });
    expect(receipts).toHaveLength(1);
    expect(receipts[0].kind).toBe('verification');
    expect(receipts[0].success).toBe(false);
  });

  it('does not over-match: unrelated release scripts stay non-verification', async () => {
    const receipts = await recordBash('sess-nomatch', 'yarn release:publish');
    expect(receipts.every((r) => r.kind !== 'verification')).toBe(true);
  });
});
