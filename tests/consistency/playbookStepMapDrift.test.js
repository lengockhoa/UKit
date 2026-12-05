import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  FEATURE_IMPLEMENTATION_STEPS,
  FEATURE_UNMAPPED_MD_STEPS,
  FEATURE_PROSE_GUIDANCE,
  LOGICAL_TIER_BY_AGENT,
  ROLE_BY_AGENT,
  HOST_EFFORT_BINDING,
  activeFeatureSteps,
  resolveStepEffort,
  reviewDispatchHint,
  summarizePlaybookRun,
  playbookCostPerVerified,
  emptyPlaybookRun,
  buildHandbackRecord,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { outcomePlaybook, buildOutcomeObservedRecord } from '../../template_project/.claude/ukit/runtime/observability-emit.mjs';
import { WORKFLOW_POLICIES, WORKFLOW_POLICY_BY_MODE, buildTierLane } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { buildPlaybookTrace } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Round 5 Phase 1 — the runtime step map must not drift from the Playbook prose, the agent
// tier bindings, or the route lanes. One registry (FEATURE_IMPLEMENTATION_STEPS) feeds the
// ledger's step map; these tests pin it to every other place the same facts are written.

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const MD = read('template_user/playbooks/feature-implementation.md');
const body = (text) => text.replace(/^---[\s\S]*?---\n/, '');

const numberedSteps = (text) => {
  const steps = new Map();
  let current = null;
  for (const line of text.split('\n')) {
    const m = /^(\d+)\.\s+(.*)$/.exec(line);
    if (m) { current = Number(m[1]); steps.set(current, m[2]); } else if (current && /^\s+\S/.test(line)) steps.set(current, `${steps.get(current)} ${line.trim()}`);
    else current = null;
  }
  return steps;
};

describe('Playbook prose ↔ runtime step map', () => {
  it('the md and the inline route-task prose carry the same numbered steps (no drift between the two copies)', () => {
    const inline = WORKFLOW_POLICIES['feature-implementation'];
    expect([...numberedSteps(inline)]).toEqual([...numberedSteps(body(MD))]);
    expect(numberedSteps(body(MD)).size).toBe(6);
  });

  it('every mapped runtime step points at the md step that still contains its anchor word', () => {
    const steps = numberedSteps(body(MD));
    for (const step of FEATURE_IMPLEMENTATION_STEPS.filter((s) => s.mdStep !== null)) {
      expect(steps.has(step.mdStep), `${step.id} → md step ${step.mdStep}`).toBe(true);
      expect(steps.get(step.mdStep).toLowerCase(), `${step.id} anchor`).toContain(step.mdAnchor);
    }
  });

  it('runtime-only steps are exactly the conditional ones; md steps 1, 3, 6 stay explicitly unmapped (no receipt-derivable evidence)', () => {
    const runtimeOnly = FEATURE_IMPLEMENTATION_STEPS.filter((s) => s.mdStep === null).map((s) => s.id);
    expect(runtimeOnly).toEqual(['integrate-verify', 'review']);
    expect(FEATURE_IMPLEMENTATION_STEPS.filter((s) => s.mdStep === null).every((s) => s.conditional !== null)).toBe(true);
    const mapped = FEATURE_IMPLEMENTATION_STEPS.map((s) => s.mdStep).filter((n) => n !== null).sort();
    expect(mapped).toEqual([2, 4, 5]);
  });

  it('registry lanes match the md frontmatter lanes', () => {
    const lanes = /lanes:\s*\[([^\]]*)\]/.exec(MD)[1].split(',').map((s) => s.trim());
    const routed = Object.entries(WORKFLOW_POLICY_BY_MODE).filter(([, id]) => id === 'feature-implementation').map(([mode]) => mode);
    expect(routed.sort()).toEqual([...lanes].sort());
  });

  it('step ids are unique, dependencies reference real steps, and conditional steps are filtered from the unconditional trace', () => {
    const ids = FEATURE_IMPLEMENTATION_STEPS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const step of FEATURE_IMPLEMENTATION_STEPS) for (const dep of step.dependsOn) expect(ids).toContain(dep);
    const trace = buildPlaybookTrace({ startedAt: 1, playbookId: 'feature-implementation', taskType: 'non-trivial', receipts: [] }, 'feature-implementation');
    expect(trace.requiredSteps).toEqual(['analog-search', 'implement', 'verify']);
    expect(activeFeatureSteps({}).map((s) => s.id)).toEqual(['analog-search', 'implement', 'verify']);
    expect(activeFeatureSteps({ delegated: true }).map((s) => s.id)).toEqual(['analog-search', 'implement', 'verify', 'integrate-verify']);
    expect(activeFeatureSteps({ delegated: true, reviewRequired: true }).map((s) => s.id)).toContain('review');
  });

  it('other playbooks keep their original step maps', () => {
    const bug = buildPlaybookTrace({ startedAt: 1, playbookId: 'bug-fix', taskType: 'non-trivial', receipts: [] }, 'bug-fix');
    expect(bug.requiredSteps).toEqual(['reproduce', 'locate', 'fix', 'verify']);
    const none = buildPlaybookTrace({ startedAt: 1, playbookId: 'shipping', taskType: 'non-trivial', receipts: [] }, 'shipping');
    expect(none.requiredSteps).toEqual([]);
  });
});

describe('agent tier bindings (Tier 3 orchestrates, Tier 2 codes, Tier 1 chores)', () => {
  const frontmatterModel = (rel) => /^model:\s*"?([^\s"#]+)/m.exec(read(rel))?.[1];
  const CLAUDE_TIER = { opus: 'smart', sonnet: 'code', haiku: 'lite' };
  const OMP_TIER = { '@slow': 'smart', '@default': 'code', '@smol': 'lite' };

  it('LOGICAL_TIER_BY_AGENT equals each agent frontmatter on Claude Code and OMP', () => {
    for (const [agent, tier] of Object.entries(LOGICAL_TIER_BY_AGENT)) {
      if (tier === 'vision') continue; // capability lane, not a cost tier
      expect(CLAUDE_TIER[frontmatterModel(`template_project/.claude/agents/${agent}.md`)], `claude ${agent}`).toBe(tier);
      expect(OMP_TIER[frontmatterModel(`template_project/.omp/agents/${agent}.md`)], `omp ${agent}`).toBe(tier);
    }
  });

  it('every agent file has a role and tier mapping (a new agent cannot silently go unmapped)', () => {
    const files = fs.readdirSync(path.join(ROOT, 'template_project/.claude/agents')).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, ''));
    for (const agent of files) {
      expect(LOGICAL_TIER_BY_AGENT[agent], `tier for ${agent}`).toBeTruthy();
      expect(ROLE_BY_AGENT[agent], `role for ${agent}`).toBeTruthy();
    }
  });

  it('S2: coding steps run on Tier 2 (executor/code); orchestration and review on Tier 3', () => {
    for (const step of FEATURE_IMPLEMENTATION_STEPS) {
      if (step.role === 'executor') expect(step.tier).toBe('code');
      else expect(step.tier).toBe('smart');
    }
    expect(LOGICAL_TIER_BY_AGENT['feature-implementer']).toBe('code');
    expect(LOGICAL_TIER_BY_AGENT['code-reviewer']).toBe('smart');
    expect(ROLE_BY_AGENT['code-reviewer']).toBe('reviewer');
  });

  it('every Tier 2/Tier 3 agent defaults to Medium effort on Claude Code (High only rides a justified dispatch)', () => {
    for (const agent of ['feature-implementer', 'bug-debugger', 'code-reviewer', 'handoff-planner']) {
      expect(/^effort:\s*(\w+)/m.exec(read(`template_project/.claude/agents/${agent}.md`))?.[1], agent).toBe('medium');
    }
  });
});

describe('S1/S3/S4: orchestrator tier, Medium default, High only when justified and bindable', () => {
  it('S3: every ordinary step resolves to Medium on every host', () => {
    for (const step of FEATURE_IMPLEMENTATION_STEPS) {
      expect(step.effort).toBe('medium');
      for (const host of Object.keys(HOST_EFFORT_BINDING)) expect(resolveStepEffort(step, { host }).effort).toBe('medium');
    }
  });

  it('S4: High needs justified complexity (flag or ≥2 verified failures) AND native binding', () => {
    const step = FEATURE_IMPLEMENTATION_STEPS.find((s) => s.id === 'implement');
    expect(resolveStepEffort(step, { host: 'claude-code', complexityHigh: true })).toMatchObject({ effort: 'high', suppressed: false });
    expect(resolveStepEffort(step, { host: 'omp', failures: 2 })).toMatchObject({ effort: 'high' });
    expect(resolveStepEffort(step, { host: 'claude-code', failures: 1 }).effort).toBe('medium');
    // Codex has no per-subagent effort knob: the need is reported, never faked
    expect(resolveStepEffort(step, { host: 'codex', complexityHigh: true })).toMatchObject({ effort: 'medium', justified: true, suppressed: true, binding: 'none' });
  });

  it('S4: risk alone never raises effort (risk, tier and effort are independent)', () => {
    const lane = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'local-build', riskHigh: true });
    expect(lane.effort).toBeUndefined();
    const hard = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'allow-qualified-sidecar', executionMode: 'local-build', complexityHigh: true });
    expect(hard).toMatchObject({ effort: 'high', effortBinding: 'dispatch-param-only' });
  });

  it('S1: under a smart main, normal AND high-risk coding delegates to a Tier 2 worker and the orchestrator stays Tier 3', () => {
    for (const riskHigh of [false, true]) {
      const lane = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: riskHigh ? 'disallow-by-default' : 'allow-qualified-sidecar', executionMode: 'local-build', riskHigh });
      expect(lane.mainTier).toBe('smart');
      expect(lane.tier).toBe('code');
      expect(lane.executorTier).toBe('code');
      expect(lane.delegationRequired).toBe(true);
    }
  });

  it('inline-by-policy low-risk work does not claim delegation is required', () => {
    const lane = buildTierLane({ modelTier: 'code', mainTier: 'smart', delegationPolicy: 'disallow-by-default', executionMode: 'local-build', riskHigh: false });
    expect(lane.delegationRequired).toBeUndefined();
  });

  it('the review dispatch is Medium unless justified, and never High where the host cannot bind effort', () => {
    const integration = { status: 'conflict' };
    const workers = { retries: 0 };
    const decision = { action: 'independent-review', signalsHit: ['unconfirmed-assumptions'], namedCheck: 'check it' };
    expect(reviewDispatchHint({ decision, workers, integration, host: 'claude-code', riskHigh: true }).effort).toBe('high');
    expect(reviewDispatchHint({ decision, workers, integration, host: 'omp', riskHigh: true }).effort).toBe('high');
    expect(reviewDispatchHint({ decision, workers, integration, host: 'codex', riskHigh: true }).effort).toBe('medium');
    expect(reviewDispatchHint({ decision: { ...decision, signalsHit: [] }, workers, integration: { status: 'verified' }, host: 'claude-code', riskHigh: true }).effort).toBe('medium');
    expect(reviewDispatchHint({ decision: { action: 'finish' }, workers, integration, host: 'claude-code' })).toBeNull();
  });
});

describe('Phase 6: minimal telemetry', () => {
  const acceptance = (verdict, integration = 'verified') => ({ applicable: true, delegated: true, verdict, facts: { integration: { status: integration }, review: { state: 'not-required' } }, reasons: [], unsupported: [] });
  const runWith = (tokens) => ({
    ...emptyPlaybookRun(),
    handbacks: [{ role: 'executor', agentId: 'agent-w1', agentType: 'feature-implementer', logicalTier: 'code', requested: { model: 'sonnet', effort: 'medium' }, observed: { model: null, effort: null }, durationMs: 1000, outcome: 'completed', attribution: 'native', assignedSteps: [], scope: [], isolated: false, claimedPass: true, tokens, ts: 5, seq: 1, findings: [] }],
    workers: { 'agent-w1': { files: { 'src/a.js': 'abc' }, verifications: [], sources: 0, failures: 0 } },
  });

  it('summarises ids and counts only; observed model/effort stay null without provider evidence', () => {
    const s = summarizePlaybookRun({ playbookId: 'feature-implementation', taskInstanceId: 't1', trace: { requiredSteps: ['a', 'b', 'c'], stepsDone: [{ id: 'a' }] }, run: runWith({ input: 10, output: 5, cacheRead: 0, cacheCreate: 0, total: 15, provenance: 'PROVIDER' }), acceptance: acceptance('PASS'), host: 'claude-code' });
    expect(s).toMatchObject({ workerCount: 1, executionMode: 'single', acceptance: 'PASS', integration: 'verified', stepsRequired: 3, stepsDone: 1 });
    expect(s.requested).toEqual({ tier: 'code', model: 'sonnet', effort: 'medium' });
    expect(s.observed).toEqual({ model: null, effort: null });
    expect(s.tokens).toMatchObject({ total: 15, provenance: 'PROVIDER' });
    expect(JSON.stringify(s)).not.toMatch(/src\/a\.js|prompt|content/);
  });

  it('records requested, resolved and effective model/effort separately; effective is UNKNOWN/UNSUPPORTED without host evidence', () => {
    const args = { playbookId: 'feature-implementation', trace: { requiredSteps: [], stepsDone: [] }, run: runWith(null), acceptance: acceptance('PASS') };
    const cc = summarizePlaybookRun({ ...args, host: 'claude-code' });
    expect(cc.requested).toMatchObject({ tier: 'code', effort: 'medium' });
    expect(cc.resolved).toEqual({ tier: 'code', effort: 'medium', effortBinding: 'dispatch-param' });
    expect(cc.effective).toEqual({ model: 'UNKNOWN', effort: 'UNKNOWN' }); // a hint is not an observation
    expect(summarizePlaybookRun({ ...args, host: 'codex' }).effective.effort).toBe('UNSUPPORTED');
    expect(summarizePlaybookRun({ ...args, host: 'codex' }).resolved.effortBinding).toBe('none');
    // host-reported values (and only those) become effective
    const run = runWith(null);
    run.handbacks[0].observed = { model: 'claude-sonnet-5-5', effort: 'medium' };
    expect(summarizePlaybookRun({ ...args, run, host: 'claude-code' }).effective).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' });
    // the telemetry sanitizer keeps all three and never turns missing into a value
    expect(outcomePlaybook({ playbookId: 'feature-implementation' }).effective).toEqual({ model: 'UNKNOWN', effort: 'UNKNOWN' });
  });

  it('a textual effort hint in the dispatch prompt is never requested, resolved or effective effort', () => {
    const hb = buildHandbackRecord({ toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-task t] use effort="high" reasoning' }, toolResponse: { content: [{ type: 'text', text: 'effort: high' }] } });
    expect(hb.requested.effort).toBeNull();
    expect(hb.observed.effort).toBeNull();
  });

  it('is null for other playbooks', () => {
    expect(summarizePlaybookRun({ playbookId: 'bug-fix', acceptance: { applicable: false } })).toBeNull();
  });

  it('cost per VERIFIED completion counts only PASS in the denominator and reports unknown cost honestly', () => {
    const rows = [
      { acceptance: 'PASS', tokens: { total: 100 } },
      { acceptance: 'NOT_PASS', tokens: { total: 300 } },
      { acceptance: 'PASS', tokens: null },
    ];
    expect(playbookCostPerVerified(rows)).toEqual({ completions: 3, verified: 2, notVerified: 1, tokensAll: 400, tokensVerified: 100, unknownCost: 1, tokensPerVerified: 200 });
    expect(playbookCostPerVerified([{ acceptance: 'NOT_PASS', tokens: { total: 50 } }]).tokensPerVerified).toBeNull();
    expect(playbookCostPerVerified([])).toMatchObject({ completions: 0, tokensPerVerified: null });
  });

  it('outcomePlaybook keeps a closed, bounded field set and drops free text', () => {
    const clean = outcomePlaybook({ playbookId: 'feature-implementation', acceptance: 'PASS', workerCount: 2, promptText: 'SECRET', file: '/etc/passwd', tokens: { total: 5, provenance: 'PROVIDER', extra: 'x' } });
    expect(clean).toBeTruthy();
    expect(JSON.stringify(clean)).not.toMatch(/SECRET|passwd|extra/);
    expect(outcomePlaybook(null)).toBeFalsy();
    expect(outcomePlaybook('nope')).toBeFalsy();
  });

  it('outcome.observed carries the sanitised playbook summary when given, and is unchanged when absent', () => {
    const base = { outcome: { source: 'stop-evaluate', verdict: 'VERIFIED' }, projectRoot: '/tmp/x', payload: {}, sessionId: 's' };
    const without = buildOutcomeObservedRecord(base);
    expect(JSON.stringify(without)).not.toContain('"playbook"');
    const withPb = buildOutcomeObservedRecord({ ...base, outcome: { ...base.outcome, playbook: { playbookId: 'feature-implementation', acceptance: 'PASS', workerCount: 1 } } });
    expect(JSON.stringify(withPb)).toContain('"acceptance":"PASS"');
  });
});

describe('unmapped md steps are classified once (Round 5 closure)', () => {
  const md = MD.toLowerCase();
  const numbered = [...md.matchAll(/^(\d+)\. (.*)$/gm)].map((m) => [Number(m[1]), m[2]]);

  it('every numbered md step is either mapped to a runtime step or classified, never both and never neither', () => {
    const mapped = new Set(FEATURE_IMPLEMENTATION_STEPS.map((s) => s.mdStep).filter((n) => n !== null));
    const classified = new Set(FEATURE_UNMAPPED_MD_STEPS.map((s) => s.mdStep));
    for (const [n] of numbered) expect(mapped.has(n) !== classified.has(n), `md step ${n}`).toBe(true);
    for (const step of FEATURE_UNMAPPED_MD_STEPS) {
      expect(['guidance', 'conditional']).toContain(step.class);
      expect(numbered.find(([n]) => n === step.mdStep)?.[1], `anchor ${step.mdStep}`).toContain(step.mdAnchor);
      if (step.class === 'conditional') expect(typeof step.evidence).toBe('string');
    }
  });

  it('prose guidance paragraphs still exist in the playbook', () => {
    for (const anchor of FEATURE_PROSE_GUIDANCE) expect(md, anchor).toContain(anchor);
  });
});
