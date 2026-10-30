import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { releaseOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

const rx = (cmd, out) => releaseOperationReceipt(cmd, out, true, { sessionId: 's1', harness: 'test' });
const ledger = fs.readFileSync(new URL('../../template_project/.claude/ukit/runtime/execution-ledger.mjs', import.meta.url), 'utf8');

describe('CASE B: published-release evidence is unmasked and the gate says so', () => {
  it('R7: bare / 2>&1 / cd-prefixed `npm view <pkg> version` prove the published state', () => {
    for (const c of ['npm view @p/k version', 'npm view @p/k version 2>&1', 'cd /r && npm view @p/k version'])
      expect(rx(c, '3.4.45\n').operation.state).toBe('published:@p/k@3.4.45');
  });
  it('a transport-successful prefer-online view is also a registry observation', () => {
    expect(rx('npm view @p/k version --prefer-online', '3.4.45\n').operation.state).toBe('published:@p/k@3.4.45');
  });
  it('N7: a pipeline hides the exit status, so the view is not accepted as proof', () => {
    for (const c of ['npm view @p/k version 2>&1 | tail -1', 'npm view @p/k version | cat'])
      expect(rx(c, '3.4.45\n')).toBeNull();
  });
  it('N7: registry error output never proves publication', () => {
    expect(rx('npm view @p/k version', 'npm ERR! 404').operation.state).toBe('unproven');
  });
  it('historical 3.4.45 command shapes cannot fabricate attributable publication proof', () => {
    // Faithful command-shape replay; original session ledger was rekeyed and its release receipt window is gone.
    for (const command of [
      'npm view @ngockhoale/ukit version dist-tags --json',
      'cd /repo; npm publish --access public 2>&1 | tail -4; npm view @ngockhoale/ukit version dist-tags --json',
      'for i in 1 2 3; do v=$(npm view @ngockhoale/ukit version --prefer-online); done; echo registry=$v',
      "cd /repo; npm view @ngockhoale/ukit version --prefer-online; git rev-parse HEAD 'v3.4.45^{}'",
    ]) expect(rx(command, '3.4.45\n')?.success).not.toBe(true);
    expect(rx('npm view @ngockhoale/ukit version --prefer-online', '3.4.45\n').operation.state)
      .toBe('published:@ngockhoale/ukit@3.4.45');
  });
  it('the missing-release verdict names accepted and rejected evidence', () => {
    expect(ledger).toMatch(/task-owned successful native publish receipt and a subsequent matching registry observation are required/);
    expect(ledger).toMatch(/registry state alone does not prove execution/);
    expect(ledger).toMatch(/Masked, stale or foreign-task receipts are not proof/);
  });
});
