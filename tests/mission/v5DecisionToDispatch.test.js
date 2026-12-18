// V5-03 #500 — one long-task decision traced end to end, read back from disk:
// decision answer → fix-loop escalation (production applyFixLoopEscalation) → decisions.tsv receipt →
// mission dispatch carrying the escalated lane + reason → dispatch end. The live-gateway run of the same
// chain is scripts/bench/v5-03-live-decision-trace.mjs (evidence under docs/release/evidence/).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyFixLoopEscalation } from '../../template_project/.claude/ukit/index/fix-loop-escalation.mjs';
import { appendDecisionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { ensureMission, readEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { dispatchStart, dispatchEnd } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

const roots = [];
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function findTsv(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const f = findTsv(p); if (f) return f; } else if (e.name === 'decisions.tsv') return p;
  }
  return null;
}

describe('V5-03 decision → dispatch → effect', () => {
  it('a model lane-deepening answer escalates the route, is receipted, and the dispatch carries the lane', async () => {
    const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-v503-'));
    roots.push(root);
    fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
    const config = {
      decisionPlane: { enabled: true, stage: 'default', timeoutMs: 500 },
      routing: { escalation: { stage: 'default' } },
      orchestration: { escalation: { enabled: true, debugLoopThreshold: 2, laneDeepening: true } },
    };
    fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(config));
    const asked = [];
    const pending = [];
    const routeSummary = { executionMode: 'local-fix', historySignals: { fixLoopCount: 2, priorAttemptCount: 2, sameSymptomReask: true } };
    const esc = await applyFixLoopEscalation({
      routeSummary, config, routeFingerprint: 'fp-v503',
      ask: async ({ batch }) => {
        asked.push(batch);
        return { status: 'accepted', answers: [
          { decisionKey: 'lane.deepening.v1', value: 'find-cause', validationStatus: 'valid' },
          { decisionKey: 'verification.depth.v1', value: 'runnable', validationStatus: 'valid' },
        ] };
      },
      appendReceipt: (r) => { pending.push(appendDecisionReceipt(root, r)); },
    });
    await Promise.all(pending);
    expect(esc.action).toBe('escalate');
    expect(asked).toHaveLength(1);
    expect(routeSummary.escalatedLane).toBe('find-cause');
    expect(routeSummary.escalateReason).toMatch(/^fix-loop:/);

    const tsv = findTsv(path.join(root, '.ukit'));
    expect(tsv).toBeTruthy();
    expect(fs.readFileSync(tsv, 'utf8')).toMatch(/decision-plane/);

    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const toolUseId = 'toolu_v503';
    const start = await dispatchStart({ projectRoot: root, missionId, sessionKey: 's', engine: 'claude', toolUseId,
      description: 'root cause', subagentType: 'bug-debugger', model: 'unic-code',
      lane: routeSummary.escalatedLane, reason: routeSummary.escalateReason, cap: 8 });
    expect(start.ok).toBe(true);
    await dispatchEnd({ projectRoot: root, missionId, toolUseId, status: 'completed', sessionKey: 's' });

    const events = readEvents(root, missionId);
    const d = events.find((e) => e.kind === 'dispatch');
    expect(d.data.lane).toBe('find-cause');
    expect(d.data.laneReason).toBe(routeSummary.escalateReason);
    expect(events.find((e) => e.kind === 'dispatch.end')?.data?.status).toBe('completed');
  });
});
