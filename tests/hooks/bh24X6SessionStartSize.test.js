// @test-size medium
// Claude Code shows the output of one hook entry only up to 10,000 characters and a 2,000-character preview beyond it. The
// text after a compaction must therefore stay inside that, repeat nothing, and never lose what an agent works from.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TPL = path.resolve('template_project');
const RUNTIME = path.join(TPL, '.claude/ukit/runtime');
const load = (file) => import(pathToFileURL(path.join(RUNTIME, file)).href);
const { captureStep, sessionRestoreStep } = await load('mission/hooks.mjs');
const CAP = 10_000;
const SID = 'sess-1';
const settings = JSON.parse(fs.readFileSync(path.join(TPL, '.claude/settings.json'), 'utf8'));
const steps = (entry) => [...entry.command.matchAll(/hooks\/([\w-]+\.\w+):/g)].map((m) => m[1]);

let project;
beforeEach(() => { project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x6-')); });
afterEach(() => { fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 }); });

const say = (prompt) => captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt } });
const run = (cmd, args, payload, env = {}) => spawnSync(cmd, args, {
  cwd: project, encoding: 'utf8', timeout: 30_000, input: JSON.stringify({ session_id: SID, cwd: project, ...payload }),
  env: { ...process.env, HOME: project, USERPROFILE: project, CLAUDE_PROJECT_DIR: project, UKIT_HOOK_DEADLINE_MS: '15000', ...env },
});
const reinject = (payload, env) => run(process.execPath, [path.join(RUNTIME, 'reinject-context.mjs')], payload, env);
const put = (rel, value) => {
  fs.mkdirSync(path.dirname(path.join(project, rel)), { recursive: true });
  fs.writeFileSync(path.join(project, rel), typeof value === 'string' ? value : JSON.stringify(value));
};
const routeState = (over = {}) => put('.claude/ukit/skill-router-state.json', {
  sessionId: SID, ts: Date.now(), requestKey: 'r1', routingContext: { lastExplicitUserPromptText: 'x' },
  routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    completionState: { missingEvidence: ['write-evidence', 'verification-evidence'] } }, ...over,
});

describe('two entries at session start', () => {
  const entries = settings.hooks.SessionStart.flatMap((g) => g.hooks);
  it('the owner rules have an entry of their own, first, and every other step is in the second', () => {
    expect(entries.map(steps)).toEqual([
      ['project-important.mjs'],
      ['auto-prune-bash.sh', 'reset-compact-pressure.sh', 'handoff-resume.sh', 'reinject-context.sh', 'observability-emit.mjs', 'session-episode-start.mjs', 'sol-review-gate.mjs', 'tmp-clean.mjs'],
    ]);
  });
  it('owner rules of the largest size and a long mission each fit the limit', async () => {
    put('PROJECT_IMPORTANT.md', `# Rules\n${'- a rule of the owner with words to fill it up\n'.repeat(400)}`);
    for (let i = 0; i < 14; i += 1) await say(`Fix the total in src/m${i}.js so number ${i} is rounded after the tax. Do not change src/keep${i}.js because team ${i} owns it. Add a test for number ${i}.`);
    routeState();
    const rules = run(process.execPath, [path.join(RUNTIME, 'hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(TPL, '.claude/hooks/project-important.mjs')}:8`], { hook_event_name: 'SessionStart', source: 'compact' });
    const rest = reinject({ hook_event_name: 'SessionStart', source: 'compact' });
    expect(rules.stdout).toContain('END PROJECT_IMPORTANT.md');
    expect(rules.stdout.length).toBeLessThan(CAP);
    expect(rest.stdout.length).toBeLessThan(CAP - 4000);
    expect(rest.stdout).toMatch(/^NEXT: /m);
  });
});

describe('a settings file with one entry for all steps', () => {
  it('the runner tells the restore step what is used up, at session start only', () => {
    put('.claude/hooks/a.mjs', "export const runHook = () => ({ code: 0, stdout: 'x'.repeat(700), stderr: '' });\n");
    put('.claude/hooks/b.sh', '#!/usr/bin/env bash\nprintf "used=%s" "${UKIT_HOOK_CONTEXT_USED:-none}"\n');
    fs.chmodSync(path.join(project, '.claude/hooks/b.sh'), 0o755);
    const chain = (event) => run(process.execPath, [path.join(RUNTIME, 'hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(project, '.claude/hooks/a.mjs')}:8`, `${path.join(project, '.claude/hooks/b.sh')}:8`], { hook_event_name: event, source: 'compact' }).stdout;
    expect(chain('SessionStart')).toContain('used=700');
    expect(chain('UserPromptSubmit')).toContain('used=none');
  });
  it('the mission is fitted to what is left, with its next step and the way to the rest', async () => {
    for (let i = 0; i < 14; i += 1) await say(`Fix the total in src/m${i}.js so number ${i} is rounded after the tax. Do not change src/keep${i}.js because team ${i} owns it.`);
    const { stdout } = reinject({ hook_event_name: 'SessionStart', source: 'compact' }, { UKIT_HOOK_CONTEXT_USED: '7000' });
    expect(stdout.length).toBeLessThanOrEqual(CAP - 7000 - 400 + 1);
    expect(stdout).toMatch(/^NEXT: /m);
    expect(stdout).toMatch(/^Recall: .*recoverable\)$/m);
  });
});

describe('the context hints', () => {
  const FIXED = ['Task lanes:', 'WORKLOG:', 'Auto-activate matching', 'Continue rule:', 'Execution rule:', 'Post-compact discipline:'];
  it('around a compaction carry the state of the session, not the fixed rules of CLAUDE.md', () => {
    routeState();
    for (const payload of [{ hook_event_name: 'SessionStart', source: 'compact' }, { hook_event_name: 'PreCompact', trigger: 'auto' }]) {
      const { stdout } = reinject(payload);
      expect(stdout).toContain('PROJECT CONTEXT (post-compaction)');
      expect(stdout).toContain('- Completion debt: write-evidence, verification-evidence');
      for (const line of FIXED) expect(stdout).not.toContain(line);
    }
  });
  it('a call that names no event keeps the whole text', () => {
    routeState();
    const { stdout } = reinject({});
    expect(stdout).toContain('Auto-activate matching');
    expect(stdout).toContain('Post-compact discipline:');
  });
  it('the template instructions still hold the rules that were removed', () => {
    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      const text = fs.readFileSync(path.join(TPL, file), 'utf8');
      for (const part of ['## Fast Classification', '## Execution Contract', '## Long-Run Continuity', '## Index-First Loop', 'WORKLOG.md', 'auto-activate']) expect(text, `${file}: ${part}`).toContain(part);
    }
  });
});

describe('the mission block', () => {
  const restore = () => sessionRestoreStep({ projectRoot: project, payload: { session_id: SID, source: 'compact' } });
  it('open tasks worded as a listed requirement are named by id, none is dropped', async () => {
    await say('Requirements: tokens expire after 15 minutes; every cache miss is counted in the metrics; add a regression test for the expiry; the header shows the customer name; the report sorts by date.');
    const text = await restore();
    const line = text.split('\n').find((l) => l.startsWith('- pending, worded as the requirement: '));
    expect(line).toBeTruthy();
    const open = Number(/PENDING \((\d+) open tasks\)/.exec(text)[1]);
    const active = /ACTIVE TASK (T-\d+)/.exec(text)[1];
    const named = new Set([active, ...text.matchAll(/(T-\d+)(?= = R-\d+| pending:)/g)].map((m) => (Array.isArray(m) ? m[1] : m)));
    expect(named.size).toBe(open);
    for (const [, id] of line.matchAll(/ = (R-\d+)/g)) expect(text).toMatch(new RegExp(`^- ${id} \\(P-1\\)`, 'm'));
  });
  it('a few open tasks keep their words', async () => {
    await say('Add a CSV export for invoices. Add an invoice list screen to the portal.');
    const text = await restore();
    expect(text).not.toContain('worded as the requirement');
    expect(text).toMatch(/^- T-\d+ pending: /m);
  });
  it('owner prompts, restrictions, an owner STOP and the next step are never cut', async () => {
    await say('Implement the LOGIN-TOKEN cache in src/login.js');
    await say('Do not change src/billing.js at all. Also never push to the remote.');
    await say('STOP. Do nothing more.');
    const { stdout } = reinject({ hook_event_name: 'SessionStart', source: 'compact' });
    expect(stdout).toContain('LOGIN-TOKEN');
    expect(stdout).toContain('Do not change src/billing.js at all');
    expect(stdout).toContain('never push to the remote');
    expect(stdout).toContain('OWNER STOP / BLOCKERS');
    expect(stdout).toMatch(/^NEXT: /m);
  });
});

describe('the resume block', () => {
  const PROMPT = 'migrate the billing module to the new ledger';
  const intent = (over) => {
    for (const rel of ['.claude/hooks/handoff-resume.sh', '.claude/ukit']) fs.cpSync(path.join(TPL, rel), path.join(project, rel), { recursive: true });
    const promptKey = `prompt-${crypto.createHash('sha256').update(PROMPT).digest('hex').slice(0, 20)}`;
    put('.claude/ukit/skill-router-state.json', { sessionId: SID, ts: Date.now(), requestKey: 'r1', routingContext: { lastExplicitUserPromptText: PROMPT },
      routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } } });
    put(`.ukit/storage/cache/exec-ledger/${SID}.json`, { version: 1, sessionKey: SID, sessionId: SID, requestKey: 'r1', promptKey, writeSucceeded: true, verificationSucceeded: false, blocker: null });
    put(`.ukit/storage/cache/resume-intents/${SID}.json`, { version: 1, sessionKey: SID, sessionHash: crypto.createHash('sha256').update(SID).digest('hex').slice(0, 32),
      promptKey, requestKey: 'r1', cwd: project, goal: PROMPT, contract: 'local-fix', observedEvidence: ['write-receipt'], unmetEvidence: ['repro-before', 'root-cause'],
      git: { head: 'abcdef1234567890', dirtyFiles: 2 }, createdAt: Date.now(), expiresAt: Date.now() + 1_800_000, ...over });
    return run('bash', [path.join(project, '.claude/hooks/handoff-resume.sh')], { source: 'compact' }).stdout;
  };
  it('names the missing evidence once and keeps the goal and what to do next', () => {
    const out = intent({ nextStep: 'Produce the missing evidence (repro-before, root-cause) for the goal above — UKit completion gate: missing repro-before, root-cause. Reproduce the original failure verbatim.' });
    expect(out).toContain(`Goal: ${PROMPT}`);
    expect(out.match(/repro-before, root-cause/g)).toHaveLength(1);
    expect(out).toContain('Next step: Produce the unmet evidence. Reproduce the original failure verbatim.');
  });
  it('a next step of another form stays word for word', () => {
    expect(intent({ nextStep: 'Run the migration on the copy first.' })).toContain('Next step: Run the migration on the copy first.');
  });
  // The next step is bounded too (a 150-task run pushed the entry past 10,000 characters): its start stays, RUN.md holds it whole.
  it('a very long goal and next step of a handoff run are cut with the file that holds them whole', async () => {
    for (const rel of ['.claude/hooks/handoff-resume.sh', '.claude/ukit']) fs.cpSync(path.join(TPL, rel), path.join(project, rel), { recursive: true });
    const runId = `handoff-${'e'.repeat(64)}`;
    const ids = { taskInstanceId: 'task-1', routeGeneration: 'task-1' };
    await (await load('handoff-provenance.mjs')).bindHandoffRun({ projectRoot: project, sessionId: SID, ...ids, runId });
    put(`.ukit/storage/cache/route-state/${SID}.json`, { sessionId: SID, ...ids, handoffRunId: runId });
    const next = `finish task-002, ${'then verify it, '.repeat(120)}and stop at LAST-WORD`;
    put('docs/AI_HANDOFF/RUN.md', [`RunId: ${runId}`, 'Command: handoff-fullstack', `Goal: ship it ${'and more '.repeat(400)}`, 'Base: main', 'Phase: I1', 'Cycle: 01', 'Cursor: task-002', `Next: ${next}`, 'CurrentTask: task-002', ''].join('\n'));
    put('t.jsonl', `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '/ukit:handoff-fullstack' }] } })}\n`);
    const out = run('bash', [path.join(project, '.claude/hooks/handoff-resume.sh')], { source: 'compact', transcript_path: path.join(project, 't.jsonl') }).stdout;
    const goal = out.split('\n').find((line) => line.includes('Goal:'));
    expect(goal).toContain('ship it');
    expect(goal).toMatch(/whole in docs\/AI_HANDOFF\/RUN\.md\)$/);
    expect(goal.length).toBeLessThan(1300);
    const nextLine = out.split('\n').find((line) => line.trim().startsWith('Next:'));
    expect(nextLine).toContain('finish task-002, then verify it');
    expect(nextLine).toMatch(/whole in docs\/AI_HANDOFF\/RUN\.md\)$/);
    expect(nextLine.length).toBeLessThan(500);
  });
});
