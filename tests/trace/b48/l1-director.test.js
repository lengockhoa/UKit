// UVE in a real Director session: what the recorded session did by itself, and what the shipped code gives it to do so.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PROMPTS, readSession, waitingTime } from '../../../scripts/e2e/v5-uve-director-live.mjs';
import { CLI } from '../b27/_uve-fixture.js';
import { project } from './l1-kit.js';

const ROOT = path.resolve(import.meta.dirname, '../../..'); const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const live = JSON.parse(read('docs/release/evidence/v5-b48-l1-director-uve.json'));
const RUNNER = 'node .claude/ukit/index/test-batches.mjs run';
const calls = [...live.implement.calls, ...live.decide.calls]; const bash = (list, re) => list.filter((c) => c.name === 'Bash' && re.test(c.input));
const event = (ms, type, content, parent = null) => ({ ms, e: { type, parent_tool_use_id: parent, message: { content } } });

describe('the recorded session', () => {
  it('UVE:301 the session ran UVE for the whole suite although nobody named it, and the installed instructions tell it to', () => {
    for (const p of [live.implement.prompt, live.decide.prompt]) expect(p).not.toMatch(/uve|batch|cache|suite|runner/i);
    expect([live.implement.prompt, live.decide.prompt]).toEqual([PROMPTS.implement, PROMPTS.decide]);
    const [call] = bash(live.implement.calls, /test-batches\.mjs run/); expect(call).toMatchObject({ by: 'director' }); expect(call.input).toContain(RUNNER);
    const [run] = live.uveRuns; expect(run.verdict).toBe('PASS'); expect(run.files).toHaveLength(live.testFiles); expect(run.counts.failed).toBe(0);
    const edit = bash(live.implement.calls, /> src\/discount\.js/)[0]; expect(edit.endMs).toBeLessThan(call.startMs); // it checked the finished change
    for (const f of ['CLAUDE.md', 'AGENTS.md']) expect(read(`template_project/${f}`), f).toContain(`\`${RUNNER}\``);
  });

  it('UVE:302 UVE:018 the Director made the change, asked for the review and took the release decision; UVE only reported', () => {
    const wrote = calls.filter((c) => c.name === 'Edit' || c.name === 'Write' || (c.name === 'Bash' && /(>|sed -i '' [^&]*) ?(src\/discount\.js|tests\/|RELEASE_DECISION\.md)/.test(c.input)));
    // The reviewer tried variants of the code only in a copy in a new temporary folder.
    for (const c of wrote.filter((x) => x.by !== 'director')) { expect(c.input).toMatch(/^T=\$\(mktemp -d\)/); expect(c.input.indexOf('cd $T\n')).toBeGreaterThan(0); expect(c.input.indexOf('cd $T\n')).toBeLessThan(c.input.indexOf('> src/discount.js')); }
    expect(wrote.filter((c) => c.by === 'director').length).toBeGreaterThanOrEqual(4);
    const review = live.decide.calls.find((c) => c.name === 'Agent'); expect(review).toMatchObject({ by: 'director', input: 'code-reviewer' });
    const decided = bash(live.decide.calls, /> RELEASE_DECISION\.md/)[0]; expect(decided.by).toBe('director'); expect(review.endMs).toBeLessThan(decided.startMs);
    expect(live.decisionFile).toMatch(/Decision: GO/); expect(live.decisionFile).toMatch(/Independent review/);
    expect(live.uveRuns[0].candidate.moved).toBe(false); // the run changed nothing in the project
    expect(live.packages).toEqual(['shop-pricing-1.0.1.tgz']); expect(bash(calls, /npm publish/).filter((c) => !/cat > RELEASE_DECISION|RELEASE_DECISION\.md/.test(c.input))).toEqual([]);
  });

  it('UVE:755 after the existing update command an ordinary request in plain words is carried through', () => {
    expect(live.update).toMatchObject({ command: 'ukit update', status: 0, before: live.predecessor, after: live.candidate.version }); expect(live.predecessor).not.toBe(live.candidate.version);
    for (const s of [live.implement, live.decide]) expect(s).toMatchObject({ status: 0, result: { subtype: 'success', isError: false, denials: 0 } });
    expect(live.diff).toMatch(/^\+.*total >= THRESHOLD/m); expect(live.diff).toMatch(/^\+it\('gives 10 % at exactly 100'/m);
    expect(PROMPTS.implement + PROMPTS.decide).not.toMatch(/ukit|\.claude|\/[a-z]+:/i);
  });

  it('UVE:315 it asked the user nothing in either prompt', () => {
    expect([live.implement.questionsToUser, live.decide.questionsToUser]).toEqual([0, 0]);
    expect(calls.map((c) => c.name)).not.toContain('AskUserQuestion');
  });

  it('UVE:794 the waiting time covers both prompts whole, with the model, test, review, index and package parts named', () => {
    const w = waitingTime(live); expect(w).toEqual(live.waiting);
    expect(w.totalMs).toBe(live.implement.waitedMs + live.decide.waitedMs);
    for (const part of [w.modelMs, w.reviewMs, w.testRunMs, w.indexingMs, w.packagingMs, w.uve.preparingMs, w.uve.schedulingMs, w.uve.executionMs]) { expect(part).toBeGreaterThan(0); expect(part).toBeLessThan(w.totalMs); }
    expect(w.uve.wallMs).toBeLessThan(w.testRunMs);
    for (const s of [live.implement, live.decide]) expect(Math.max(...s.calls.map((c) => c.endMs))).toBeLessThanOrEqual(s.waitedMs);
  });
});

describe('the harness that made the record', () => {
  it('UVE:315 a question to the user is counted, and a call of a worker is not taken for one of the Director', () => {
    const s = readSession([
      event(5, 'assistant', [{ type: 'tool_use', id: 'a', name: 'AskUserQuestion', input: {} }]), event(9, 'assistant', [{ type: 'tool_use', id: 'b', name: 'Bash', input: { command: 'ls' } }], 'x'),
      event(12, 'user', [{ type: 'tool_result', tool_use_id: 'b', content: 'ok' }], 'x'), { ms: 20, e: { type: 'result', subtype: 'success', num_turns: 2 } },
    ]);
    expect(s.questionsToUser).toBe(1); expect(s.calls.map((c) => [c.by, c.name, c.startMs, c.endMs])).toEqual([['director', 'AskUserQuestion', 5, null], ['worker', 'Bash', 9, 12]]);
  });
});

describe('the shipped runner', () => {
  let p; let out; let body;
  beforeAll(async () => {
    p = await project({ 'src/v.js': 'export const v = 1;\n', 'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('v', () => expect(v).toBe(1));\n" });
    // Input stays open and is never written to: a question would keep the command waiting.
    const child = spawn(process.execPath, [CLI, 'run', '--json', '--root', p.root], { cwd: p.root, env: { ...process.env, ...p.env }, stdio: ['pipe', 'pipe', 'pipe'] });
    out = ''; child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', () => {});
    await new Promise((r) => child.on('close', r)); body = JSON.parse(out);
  }, 120_000);
  afterAll(() => p?.cleanup?.());

  it('UVE:315 it chooses batches, order and reuse itself and finishes without reading an answer', () => {
    expect(body.verdict).toBe('PASS'); expect(Object.keys(body).join()).not.toMatch(/question|prompt|confirm|choose/i);
  });

  it('UVE:302 UVE:018 its result holds findings only: no acceptance, no release decision, no change to the project', () => {
    const keys = []; JSON.stringify(body, (k, v) => { keys.push(k); return v; });
    expect(keys.filter((k) => /^(accept|approve|release|publish|decision|goNoGo|recommend)/i.test(k))).toEqual([]);
    expect(p.git('status', '--porcelain', '--', 'src', 'tests').stdout).toBe('');
  });
});
