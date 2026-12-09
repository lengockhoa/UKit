#!/usr/bin/env node
// V5-03 #500 — trace one real long-task decision end to end:
//   live unic-decision batch (fix-loop lane deepening) → route escalation
//   (applyFixLoopEscalation, production code) → decisions.tsv receipt →
//   route state persisted (compactRouteSummary) → production PreToolUse hook
//   (mission/hooks.mjs dispatchStep) reads escalatedLane → dispatch end →
//   verified effect read back from disk.
// Repo-only (scripts/bench/** is excluded from the npm package). Uses a
// disposable project root; never touches the owner's .ukit/storage.
// Usage: node scripts/bench/v5-03-live-decision-trace.mjs [--out <file.json>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const T = (rel) => path.join(repo, 'template_project/.claude/ukit', rel);
const { applyFixLoopEscalation } = await import(T('index/fix-loop-escalation.mjs'));
const { appendDecisionReceipt } = await import(T('runtime/execution-ledger.mjs'));
const { ensureMission, readEvents } = await import(T('runtime/mission/store.mjs'));
const { dispatchStep } = await import(T('runtime/mission/hooks.mjs'));
const { compactRouteSummary } = await import(T('index/route-task.mjs'));

const outIdx = process.argv.indexOf('--out');
const outFile = outIdx > 0 ? path.resolve(process.argv[outIdx + 1]) : null;
const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-v503-trace-'));
const config = {
  decisionPlane: { enabled: true, stage: 'default', timeoutMs: 5000 },
  routing: { escalation: { stage: 'default' } },
  orchestration: { escalation: { enabled: true, debugLoopThreshold: 2, laneDeepening: true, leaseAttempts: 3, leaseTtlMs: 1800000 } },
};
fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(config, null, 2));

const calls = [];
// The same spawn shape route-task.mjs askUnicDecisionBatch uses (CLI over stdin).
const ask = ({ batch }) => {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [T('index/unic-decision.mjs'), '--root', root], {
    cwd: root, input: JSON.stringify(batch), encoding: 'utf8', timeout: Math.max(500, batch.deadlineMs + 1000),
  });
  const ms = Date.now() - t0;
  let parsed = null;
  try { parsed = r.status === 0 && r.stdout ? JSON.parse(r.stdout) : null; } catch { parsed = null; }
  calls.push({ batchId: batch.batchId, questions: batch.questions.map((q) => q.decisionKey), statePacket: batch.statePacket, wallMs: ms, exit: r.status, signal: r.signal ?? null,
    status: parsed?.status ?? null, observedModel: parsed?.observedModel ?? 'UNKNOWN', contractVersion: parsed?.contractVersion ?? null,
    latencyClass: parsed?.latencyClass ?? null, requestFingerprint: parsed?.requestFingerprint ?? null,
    answers: (parsed?.answers ?? []).map((a) => ({ decisionKey: a.decisionKey, value: a.value, validationStatus: a.validationStatus })) });
  return parsed ?? { status: 'unavailable', fallbackCode: 'adapter-spawn-failed', answers: [] };
};

const routeSummary = {
  executionMode: 'local-fix',
  workGroup: 'debugging',
  riskFloor: 'medium',
  historySignals: { fixLoopCount: 2, reason: 'fingerprint-joined' },
};
const routingContext = { promptText: 'unit test still failing after two fix attempts on the same assertion', targetFile: 'src/example.js' };
const t0 = Date.now();
const esc = await applyFixLoopEscalation({
  routeSummary, routingContext, previousRouteSummary: null, routeFingerprint: 'v503-trace-fp', config, ask,
  appendReceipt: (receipt) => appendDecisionReceipt(root, receipt), runtimeForensicsPresent: false,
});
const decideMs = Date.now() - t0;
await new Promise((r) => setTimeout(r, 50));

const sessionId = 'v503';
const { missionId } = ensureMission({ projectRoot: root, sessionKey: sessionId });
// The router persists the escalation on this session's route state; the dispatch hook reads it from there.
const stateFile = path.join(root, '.claude/ukit/skill-router-state.json');
fs.mkdirSync(path.dirname(stateFile), { recursive: true });
fs.writeFileSync(stateFile, JSON.stringify({ sessionId, routeSummary: compactRouteSummary(esc.routeSummary) }));
const toolUseId = 'toolu_v503_trace';
const hookPayload = (event) => ({ hook_event_name: event, session_id: sessionId, tool_name: 'Agent', tool_use_id: toolUseId,
  tool_input: { description: 'footer', prompt: 'Update the copyright year in the footer to 2026.', subagent_type: 'bug-debugger', model: 'unic-code' } });
const start = await dispatchStep({ projectRoot: root, config, payload: hookPayload('PreToolUse') });
const end = await dispatchStep({ projectRoot: root, config, payload: { ...hookPayload('PostToolUse'), tool_response: { status: 'completed', content: 'done' } } });

// Verified effect — read everything back from disk, not from return values.
const tsvCandidates = [];
const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name === 'decisions.tsv') tsvCandidates.push(p); } };
walk(path.join(root, '.ukit'));
const tsvRows = tsvCandidates.flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => l.includes('decision-plane')));
const events = readEvents(root, missionId).map((e) => e.kind === 'dispatch' || e.kind === 'dispatch.end' ? { kind: e.kind, data: e.data } : null).filter(Boolean);
const dispatchEv = events.find((e) => e.kind === 'dispatch');
const endEv = events.find((e) => e.kind === 'dispatch.end');

const checks = {
  liveCallMade: calls.length === 1 && calls[0].exit === 0,
  escalated: esc.action === 'escalate' || Boolean(esc.routeSummary.escalatedLane && esc.routeSummary.escalatedLane !== 'blocked'),
  laneDeeper: esc.routeSummary.escalatedLane === 'find-cause',
  depthRunnableOrDeeper: ['runnable', 'review-round', 'escalate'].includes(esc.routeSummary.escalatedVerificationDepth),
  receiptOnDisk: tsvRows.length >= 1,
  dispatchCarriesLane: dispatchEv?.data?.lane === esc.routeSummary.escalatedLane,
  dispatchCarriesReason: typeof dispatchEv?.data?.laneReason === 'string' && /^lane local-fix->find-cause fix-loop:/.test(dispatchEv.data.laneReason),
  dispatchEnded: endEv?.data?.status === 'completed',
};
const modelAnswered = /laneDeepening=find-cause verificationDepth/.test(esc.routeSummary.escalateReason) && !/fallback|deterministic\)/.test(esc.routeSummary.escalateReason);
const report = {
  schema: 'ukit.v5-03.live-decision-trace.v1',
  measuredAt: new Date(t0).toISOString(),
  node: process.version,
  decision: {
    calls: calls.map((c) => ({ ...c })),
    escalationAction: esc.action,
    escalatedLane: esc.routeSummary.escalatedLane,
    escalatedVerificationDepth: esc.routeSummary.escalatedVerificationDepth,
    escalateReason: esc.routeSummary.escalateReason,
    modelLaneUsed: modelAnswered,
    decideWallMs: decideMs,
  },
  receipts: tsvRows.map((l) => l.split('\t').slice(1).join('\t')),
  dispatch: { path: 'mission/hooks.mjs dispatchStep (PreToolUse/PostToolUse)', start: { ok: start?.ok ?? null, activated: start?.activated ?? null, overCap: Boolean(start?.overCap) }, end: { ok: end?.ok ?? null }, events },
  checks,
  pass: Object.values(checks).every(Boolean),
  note: 'Disposable root; the dispatch goes through the production PreToolUse/PostToolUse hook step (mission/hooks.mjs dispatchStep), which reads the escalated lane from the persisted route state; the payload is a synthetic host event, not a host-launched agent.',
};
fs.rmSync(root, { recursive: true, force: true });
const json = JSON.stringify(report, null, 2);
if (outFile) fs.writeFileSync(outFile, `${json}\n`);
process.stdout.write(`${json}\n`);
process.exitCode = report.pass ? 0 : 1;
