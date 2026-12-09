// V5-03: a gateway answer that lands after the prompt's route was emitted applies at the next
// PreToolUse of the SAME prompt (carried route), never to another prompt, never under STOP.
// Stub cache data only; no gateway. 4 cases (app-heavy budget).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { writeAcceptCachedResult } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const ROOT = path.resolve(import.meta.dirname, '../..');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const P = 'Fix this writeFileAtomic EACCES bug';
const CFG = { routing: { routeSchema: { stage: 'default' } }, decisionPlane: { stage: 'canary', accept: { enabled: true } } };
let dir; let snap;
// The template runtime is copied once; each test clones that prepared snapshot.
beforeAll(() => {
  snap = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-late-snap-'));
  fs.mkdirSync(path.join(snap, '.claude', 'skills', 'debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(snap, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'), '# debugging-toolkit\n');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(snap, '.claude', 'ukit'), { recursive: true });
});
afterAll(() => { fs.rmSync(snap, { recursive: true, force: true }); });
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-accept-late-'));
  fs.cpSync(snap, dir, { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"x"}\n');
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify(CFG));
});
afterEach(() => {
  for (let i = 0; ; i += 1) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch (e) {
      if (i >= 30) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
    }
  }
});
const run = (payload) => {
  execFileSync(HOOK, [], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, HOME: dir, UKIT_DECISION_CLI_PATH: path.join(dir, 'no-such-cli.mjs') },
    input: JSON.stringify({ session_id: 's1', ...payload }), encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  });
  return JSON.parse(fs.readFileSync(path.join(dir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8')).routeSummary;
};
const tool = () => ({ hook_event_name: 'PreToolUse', tool_name: 'Edit', tool_input: { file_path: path.join(dir, 'package.json') } });
const answer = (value, confidence = 0.95) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub', answers: [{ decisionKey: 'route.intent-kind.v1', value, confidence, validationStatus: 'valid' }] });
const other = (kind) => (kind === 'review' ? 'investigation' : 'review');

describe('late accept answer applies within the same prompt', () => {
  it('an answer cached after the prompt route applies at the next PreToolUse of the same prompt', () => {
    const first = run({ prompt: P, hook_event_name: 'UserPromptSubmit' });
    expect(first.decisionPlane.accept).toMatchObject({ applied: false, reason: 'unavailable' });
    const target = other(first.intent.kind);
    writeAcceptCachedResult(dir, P, answer(target));
    const next = run(tool());
    expect(next.intent.kind).toBe(target);
    expect(next.decisionPlane.accept).toMatchObject({ applied: true, previousValue: first.intent.kind, appliedValue: target });
  });
  it('an answer cached for a different prompt is never applied to the carried route', () => {
    const first = run({ prompt: P, hook_event_name: 'UserPromptSubmit' });
    writeAcceptCachedResult(dir, 'some other prompt', answer(other(first.intent.kind)));
    const next = run(tool());
    expect(next.intent.kind).toBe(first.intent.kind);
    expect(next.decisionPlane.accept.applied).toBe(false);
  });
  it('a low-confidence late answer is refused by the shared policy', () => {
    const first = run({ prompt: P, hook_event_name: 'UserPromptSubmit' });
    writeAcceptCachedResult(dir, P, answer(other(first.intent.kind), 0.3));
    const next = run(tool());
    expect(next.intent.kind).toBe(first.intent.kind);
    expect(next.decisionPlane.accept).toMatchObject({ applied: false, reason: 'low-confidence' });
  });
  it('disabled accept leaves the carried route untouched', () => {
    fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'), JSON.stringify({ ...CFG, decisionPlane: { stage: 'canary' } }));
    const first = run({ prompt: P, hook_event_name: 'UserPromptSubmit' });
    writeAcceptCachedResult(dir, P, answer(other(first.intent.kind)));
    const next = run(tool());
    expect(next.intent.kind).toBe(first.intent.kind);
    expect(next.decisionPlane?.accept).toBeUndefined();
  });
});
