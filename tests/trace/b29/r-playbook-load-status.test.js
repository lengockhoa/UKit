// @test-size small
// b29 lane R (V5-16:095): managed Playbooks keep CLEAR status for the parts an installed adapter
// cannot currently observe or execute — proven through the real product consumer run, not a host
// session claim: playbook-execution.mjs is consumed by execution-ledger.mjs (the ledger folds the
// run only for the playbook id the DELIVERED template declares, and rejects the handback under any
// other id), and the run report the Stop coordinator consumes names every unobservable part
// explicitly (worker-attribution / contract-evidence-unknown in `unsupported`, effective model
// UNKNOWN, codex effort binding 'none') — never a silent PASS — while the observable parts are
// judged on their own evidence (a claim-only worker is NOT_PASS, not "unobservable"). The b28 half
// (malformed frontmatter -> explicit unverified registry status) is not re-tested here. Cases: 2
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger, featureRunReport } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { FEATURE_PLAYBOOK_ID } from '../../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..');
const SESSION = 's-b29r095';
let n = 0;

const mkProject = (playbookId = FEATURE_PLAYBOOK_ID) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29r095-')));
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  const state = {
    sessionId: SESSION,
    routeSummary: { playbookId, executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION' } },
  };
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state));
  const transcript = path.join(root, 'session.jsonl');
  fs.writeFileSync(transcript, '');
  const record = (harness, toolInput, toolResponse) => recordExecutionReceipt({
    projectRoot: root, harness,
    payload: { session_id: SESSION, transcript_path: transcript, tool_use_id: `u${++n}`, tool_name: 'Agent', tool_input: toolInput, tool_response: toolResponse },
  });
  const handback = (harness, toolResponse) => record(harness,
    { subagent_type: 'feature-implementer', prompt: `[ukit-steps implement] implement the change` },
    { result: 'worker finished the step', ...toolResponse });
  const report = async () => featureRunReport({ state, ledger: (await readExecutionLedger(root, { session_id: SESSION })) || {}, cwd: root });
  const close = () => fs.rmSync(root, { recursive: true, force: true });
  return { root, record, handback, report, close };
};

describe('b29 R: managed Playbooks keep clear status for what an installed adapter cannot observe/execute', () => {
  it('[v5-16-095-load] the consumer run executes the DELIVERED template playbook id and rejects the handback under any other id', async () => {
    // the delivered template manifest: the playbook the runtime consumes is the one the template declares
    const delivered = fs.readFileSync(path.join(REPO, 'template_user', 'playbooks', 'feature-implementation.md'), 'utf8');
    expect(delivered.startsWith('---\nid: feature-implementation\n')).toBe(true);
    const p = mkProject(FEATURE_PLAYBOOK_ID);
    try {
      const rec = await p.handback('codex', {});
      expect(rec.rejected).toBeFalsy(); // the real receipt path records the handback for the delivered id
      const ledger = await readExecutionLedger(p.root, { session_id: SESSION });
      expect(ledger.playbookRun.handbacks).toHaveLength(1);
      // under a different playbook id the same dispatch is untracked, not silently folded
      const q = mkProject('bug-fix');
      try {
        const rejected = await q.handback('codex', {});
        expect(rejected.rejected).toBe(true);
        const other = await readExecutionLedger(q.root, { session_id: SESSION });
        expect(other?.playbookRun?.handbacks ?? []).toHaveLength(0);
      } finally { q.close(); }
    } finally { p.close(); }
  });

  it('[v5-16-095-unobservable] a host that cannot attribute worker work keeps the unobservable parts NAMED (unsupported/UNKNOWN/effort binding) — never a silent PASS — and observable gaps stay hard failures', async () => {
    const p = mkProject(FEATURE_PLAYBOOK_ID);
    try {
      // codex-style dispatch: no agent id, no model report — the adapter cannot observe worker attribution
      await p.handback('codex', {});
      const unobservable = await p.report();
      expect(unobservable.applicable).toBe(true);
      expect(unobservable.acceptance.verdict).not.toBe('PASS');
      expect(unobservable.acceptance.unsupported).toContain('worker-attribution'); // the unobservable fact is NAMED
      expect(unobservable.telemetry.effective.model).toBe('UNKNOWN');
      expect(unobservable.telemetry.effective.effort).toBe('UNSUPPORTED'); // codex has no per-dispatch effort knob
      expect(unobservable.telemetry.resolved.effortBinding).toBe('none');
      // the same work on a host that DOES report native attribution + model is judged on evidence, not guessed:
      // no writes/verification -> claim-only is a hard NOT_PASS, and worker-attribution is NOT unsupported
      const q = mkProject(FEATURE_PLAYBOOK_ID);
      try {
        await q.handback('claude-code', { agentId: 'agent-4d2f', model: 'claude-sonnet-4-5' });
        const observed = await q.report();
        expect(observed.acceptance.verdict).not.toBe('PASS');
        expect(observed.acceptance.unsupported).not.toContain('worker-attribution');
        expect(observed.acceptance.reasons.join(';')).toContain('worker-claim-without-evidence');
        expect(observed.telemetry.effective.model).toBe('claude-sonnet-4-5');
        expect(observed.telemetry.resolved.effortBinding).toBe('dispatch-param');
      } finally { q.close(); }
    } finally { p.close(); }
  });
});
