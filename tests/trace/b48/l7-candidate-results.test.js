// @test-size medium
// UVE:098 every test result and reviewer finding names its exact candidate; UVE:052 one durable record holds what runners, the
// cache, reviewers and releases said. Shipped CLI and shipped hooks on a real git repository. Plan: 5 cases; temp dirs go in afterEach.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import * as hooks from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { parseVerdict, recordReviewRun } from '../../../template_project/.claude/ukit/runtime/mission/review-log.mjs';

const SID = 's1'; const BIN = fileURLToPath(new URL('../../../bin/ukit', import.meta.url));
let root;
const put = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8', timeout: 20_000 }).stdout.trim();
const commit = (msg) => { git('add', '-A'); git('-c', 'user.name=t', '-c', 'user.email=t@t.test', 'commit', '-qm', msg); return git('rev-parse', 'HEAD'); };
const cli = async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l), sessionKey: SID }); const code = process.exitCode || 0; process.exitCode = 0; return { out: lines.join('\n'), code }; };
const results = async () => JSON.parse((await cli('results', '--json')).out);
const hook = (payload) => runHook({ projectRoot: root, deadlineMs: 20_000, payload: { session_id: SID, cwd: root, ...payload } });
const ask = (id, type = 'code-reviewer', extra = {}) => hook({ hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: { subagent_type: type, description: 'review add', prompt: 'Review src/add.js', ...extra } });
const answer = (id, text) => hook({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { status: 'completed', content: [{ type: 'text', text }] } });
const verdict = (v, ...f) => `TASK: TASK-1\nVERDICT: approved\n\n## Reviewer Verdict\n\nVERDICT: ${v}\nCANDIDATE: x\nFINDINGS:\n  critical:\n  important:\n${f.map((x) => `    - file: ${x}`).join('\n')}\n  minor:\n    - file: src/add.js:9 — name\nNEXT_STATUS_FOR_INDEX: approved\n`;

beforeEach(async () => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cand-')));
  put('.gitignore', '.ukit/\n'); put('src/add.js', 'export const add = (a, b) => a - b;\n');
  put('t.mjs', "console.log('Valid reusable evidence: 3\\nRequired fresh execution: 1');\n"); seedGitRepo(root);
  await hooks.captureStep({ projectRoot: root, payload: { session_id: SID, prompt: '1. Fix add() in src/add.js.\n' }, engine: 'claude' });
});
afterEach(() => { process.exitCode = 0; fs.rmSync(root, { recursive: true, force: true }); });

describe('results per candidate', () => {
  it('UVE:098 a reviewer finding stays with the candidate the review was started on, even when files move meanwhile', async () => {
    const first = git('rev-parse', 'HEAD');
    await ask('r1'); put('src/add.js', 'export const add = (a, b) => a + b;\n'); await answer('r1', verdict('CHANGES-REQUESTED', 'src/add.js:1 — add(1, 2) is -1'));
    const second = commit('fix'); await ask('r2'); await answer('r2', verdict('APPROVED-WITH-MINOR')); await answer('r2', verdict('APPROVED-WITH-MINOR'));
    const g = await results(); expect(g.map((x) => x.candidate)).toEqual([first.slice(0, 12), second.slice(0, 12)]);
    expect(g[0].results).toEqual([expect.objectContaining({ type: 'review', what: 'code-reviewer: dispatch r1', result: 'CHANGES-REQUESTED', open: 2, movedDuringReview: true, findings: [{ severity: 'important', at: 'src/add.js:1', what: 'add(1, 2) is -1' }, { severity: 'minor', at: 'src/add.js:9', what: 'name' }] })]);
    expect(g[1].results).toHaveLength(1); expect(g[1].results[0]).toMatchObject({ result: 'APPROVED-WITH-MINOR', open: 1 }); expect(g[1].results[0]).not.toHaveProperty('movedDuringReview');
  });

  it('UVE:098 uncommitted work is a candidate of its own, a test result names it, and only a reviewer leaves a review', async () => {
    const head = git('rev-parse', 'HEAD'); expect((await cli('verify', 'AC-1', 'test', 'node t.mjs', '--run')).code).toBe(0);
    put('src/add.js', 'export const add = (a, b) => a + b;\n'); await cli('verify', 'AC-1', 'test', 'node t.mjs', '--run');
    await ask('w1', 'feature-implementer'); await answer('w1', verdict('APPROVED')); await ask('r3'); await answer('r3', 'no verdict here');
    const g = await results(); expect(g).toHaveLength(2); expect(g[0].candidate).toBe(head.slice(0, 12)); expect(g[1].candidate).toMatch(new RegExp(`^${head.slice(0, 12)} \\+ changes [0-9a-f]{12}$`));
    expect(g.flatMap((x) => x.results.map((r) => r.type))).toEqual(['runner', 'cache', 'runner', 'cache']);
  });

  it('UVE:098 a background reviewer that answers through a notification is kept once, with its launch candidate', async () => {
    const head = git('rev-parse', 'HEAD'); await ask('bg1', 'code-reviewer', { run_in_background: true });
    await hook({ hook_event_name: 'PostToolUse', tool_name: 'Agent', tool_use_id: 'bg1', tool_input: { run_in_background: true }, tool_response: { status: 'async_launched', agentId: 'a1' } });
    commit('nothing'); put('src/add.js', 'export const add = (a, b) => a + b;\n'); commit('fix');
    const note = `<task-notification>\n<task-id>a1</task-id>\n<tool-use-id>bg1</tool-use-id>\n<status>completed</status>\n<summary>done</summary>\n<result>${verdict('CRITICAL', 'src/add.js:1 — wrong sign')}</result>\n</task-notification>`;
    for (let i = 0; i < 2; i += 1) await hooks.captureStep({ projectRoot: root, payload: { session_id: SID, prompt: note }, engine: 'claude' });
    const g = await results(); expect(g).toHaveLength(1); expect(g[0].candidate).toBe(head.slice(0, 12)); expect(g[0].results).toHaveLength(1);
    expect(g[0].results[0]).toMatchObject({ result: 'CRITICAL', movedDuringReview: true, open: 2 });
  });

  it('UVE:052 runner, cache, review and release results of one candidate are read back together by another process', async () => {
    const head = git('rev-parse', 'HEAD'); await cli('verify', 'AC-1', 'test', 'node t.mjs', '--run');
    await ask('r1'); await answer('r1', verdict('APPROVED')); await recordReviewRun({ projectRoot: root, sessionKey: SID, command: 'sol-review.mjs final', status: 'done', outcome: 'APPROVED' });
    put('.ukit/plan.json', '{"objective":"ship 1.0.1","milestones":[{"id":"M1","title":"ship"}]}'); expect((await cli('plan', 'set', path.join(root, '.ukit/plan.json'))).code).toBe(0);
    expect((await cli('plan', 'release', '1.0.1', 'latest', head, '--verified-ref', 'result.json', '--consumer-ref', 'fresh.json')).code).toBe(0);
    const run = (...a) => spawnSync(process.execPath, [BIN, 'mission', 'results', ...a], { cwd: root, encoding: 'utf8', timeout: 60_000, env: { ...process.env, CLAUDE_CODE_SESSION_ID: SID, CLAUDE_PROJECT_DIR: root } }).stdout;
    const g = JSON.parse(run('--json')); expect(g).toHaveLength(1); expect(g[0].candidate).toBe(head.slice(0, 12));
    expect(g[0].results.map((r) => [r.type, r.what, r.result])).toEqual([
      ['runner', 'node t.mjs', expect.any(String)], ['cache', 'node t.mjs', '3 test file(s) answered from stored evidence'],
      ['review', 'code-reviewer: dispatch r1', 'APPROVED'], ['review', 'sol: sol-review.mjs final', 'APPROVED'], ['release', '1.0.1 (latest)', 'verified: result.json']]);
    const text = run(); for (const t of [`candidate ${head.slice(0, 12)}`, 'runner', 'cache', 'review', 'release', 'minor src/add.js:9 name']) expect(text).toContain(t);
  });

  it('UVE:098 only a complete verdict block counts, and the header above it does not', () => {
    expect(parseVerdict('VERDICT: maybe')).toBeNull(); expect(parseVerdict(verdict('CHANGES_REQUESTED')).verdict).toBe('CHANGES-REQUESTED');
    expect(parseVerdict('VERDICT: critical_block').verdict).toBe('CRITICAL'); expect(parseVerdict('')).toBeNull();
  });
});
