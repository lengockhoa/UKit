// @test-size medium
// Proves: the REAL skill-router hook process starts the recommended route with no owner question/input when the
// provider recommendation is clear, and keeps the deterministic route (no start) when it is a tie. Cases: 1.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { writeAcceptCachedResult } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';
import { confirmationDir } from '../../../template_project/.claude/ukit/runtime/pending-confirmation.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const decisionsTsvOf = (d) => path.join(d, '.ukit', 'storage', 'decisions.tsv');
let decisionsTsv;
const PROMPT = 'Fix this writeFileAtomic EACCES bug';
let dir; let stdout = '';
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b23e-route-')); decisionsTsv = decisionsTsvOf(dir);
  fs.mkdirSync(path.join(dir, '.claude', 'skills', 'debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'), '# debugging-toolkit\n');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(dir, '.claude', 'ukit'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}\n');
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ routing: { routeSchema: { stage: 'default' } }, decisionPlane: { stage: 'canary', accept: { enabled: true } } }));
});
afterEach(() => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch (e) { if (i >= 30) throw e; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); }
  }
});
const cached = (value, probabilities) => ({ status: 'accepted', contractVersion: 'decision-contract-1', observedModel: 'gpt-6-luna',
  answers: [{ decisionKey: 'route.intent-kind.v1', value, confidence: 0.95, validationStatus: 'valid', ...(probabilities ? { probabilities } : {}) }] });
function run() {
  for (const f of ['skill-router-state.json', 'route-cache.json']) fs.rmSync(path.join(dir, '.claude', 'ukit', f), { force: true });
  stdout = execFileSync(HOOK, [], { cwd: dir, input: JSON.stringify({ prompt: PROMPT }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir, UKIT_HOOK_DEADLINE_MS: '20000', UKIT_DECISION_CLI_PATH: path.join(dir, 'no-such-cli.mjs') } });
  return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8')).routeSummary;
}

describe('planned action starts without owner input', () => {
  it('[V5-14:263] the real router hook emits the recommended route with no owner question when the recommendation is clear, and keeps the deterministic route on a tie', () => {
    const base = run().intent.kind;
    const target = base === 'review' ? 'investigation' : 'review';
    const other = target === 'review' ? 'investigation' : 'review';
    writeAcceptCachedResult(dir, PROMPT, cached(target, { [target]: 0.9, [other]: 0.05 }), null);
    const started = run(); 
    expect(started.intent.kind).toBe(target);
    expect(started.decisionPlane.accept).toMatchObject({ applied: true, appliedValue: target, previousValue: base });
    expect(started.decisionPlane.accept.choice).toBeUndefined();
    // what the hook emitted and left behind: no question to the owner (no confirmation record, no question in stdout) and one durable
    // row saying the recommended route was applied over the deterministic one
    expect(fs.existsSync(confirmationDir(dir))).toBe(false);
    expect(stdout).not.toMatch(/\?|confirm|which option|choose/i);
    const rows = () => (fs.existsSync(decisionsTsv) ? fs.readFileSync(decisionsTsv, 'utf8') : '');
    expect(rows()).toContain('accept-applied');
    expect(rows()).toContain(`reason=confident-in-candidate prev=${base} new=${target}`);
    expect(rows()).not.toContain('choice-offered');
    // counterfactual: a tie is NOT started silently
    writeAcceptCachedResult(dir, PROMPT, cached(target, { [target]: 0.46, [other]: 0.44 }), null);
    const tie = run(); 
    expect(tie.intent.kind).toBe(base);
    expect(tie.decisionPlane.accept).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(rows()).toContain('choice-offered'); // the tie is recorded as an offered choice, not as an applied route
    expect(rows().split('accept-applied').length - 1).toBe(1);
  });
});
