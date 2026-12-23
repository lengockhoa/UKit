// @test-size medium
// V5-10 what the task record keeps of a review: the command, who ran it, how it ended; and what the release gate reads instead.
// The real `sol-review.mjs` process runs against a scripted `codex`. Plan: 4 cases; temp dirs go in afterEach.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import * as hooks from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { readActive, readEventsOfKinds } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const path = require('path'); const a = process.argv.slice(2); const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] !== 'exec') process.exit(0);
const dir = process.env.FAKE_DIR; const input = fs.readFileSync(0, 'utf8'); const n = fs.readdirSync(dir).filter((f) => f.startsWith('call-')).length + 1; const b = val('-C'); let files = '';
if (b) for (const f of fs.readdirSync(b)) if (fs.statSync(path.join(b, f)).isFile()) files += fs.readFileSync(path.join(b, f), 'utf8');
fs.writeFileSync(path.join(dir, 'call-' + n + '.txt'), input + files);
let r; try { r = JSON.parse(fs.readFileSync(path.join(dir, 'r' + n + '.json'), 'utf8')); } catch { r = { verdict: 'PENDING' }; }
if (r.__exit) { console.error(r.__exit); process.exit(1); }
fs.writeFileSync(val('-o'), r.__raw !== undefined ? r.__raw : JSON.stringify(r));
`;
const RUNNER = fileURLToPath(new URL('../../../template_project/.claude/ukit/runtime/sol-review.mjs', import.meta.url)); const SID = 's1'; let tmp; let fdir; let saved; let step = 0;
const put = (rel, text) => { const f = path.join(tmp, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const next = (r) => fs.writeFileSync(path.join(fdir, `r${step += 1}.json`), JSON.stringify(r)); const calls = () => fs.readdirSync(fdir).filter((f) => f.startsWith('call-')).length;
const F = (o = {}) => ({ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'add() drops the sign', issue: 'add(1, 2) returns -1', evidence: 'src/add.js line 1', new_evidence: '', verify: 'call add(1, 2)', ...o }); const V = (verdict, findings = []) => ({ verdict, grounds: ['read the diff'], findings });
const cli = async (...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: tmp, argv, log: (l) => lines.push(l), sessionKey: SID }); const code = process.exitCode || 0; process.exitCode = 0; return { out: lines.join('\n'), code }; };
const say = (prompt) => hooks.captureStep({ projectRoot: tmp, payload: { session_id: SID, prompt }, engine: 'claude' });
const route = (o = {}) => put(`.ukit/storage/cache/route-state/${SID}.json`, JSON.stringify({ sessionId: SID, engine: 'claude', taskInstanceId: 'T1', ...o }));

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solrec-'))); step = 0; fdir = path.join(tmp, 'fake'); fs.mkdirSync(fdir); fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 }); if (process.platform === 'win32') fs.writeFileSync(path.join(tmp, 'bin/codex.cmd'), '@node "%~dp0codex" %*\r\n');
  put('.gitignore', 'fake/\nbin/\n.ukit/\n'); put('src/add.js', 'export const add = (a, b) => a - b;\n'); put('src/total.js', "import { add } from './add.js';\nexport const total = (v) => v.reduce(add, 0);\n"); seedGitRepo(tmp);
  saved = { ...process.env }; process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`; process.env.FAKE_DIR = fdir; process.env.UKIT_HOST = 'claude-code';
  sol.writeActivation(tmp, { sessionId: SID, goal: 'fix add', details: {} }); sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' }); route();
});
afterEach(() => { process.env = saved; process.exitCode = 0; fs.rmSync(tmp, { recursive: true, force: true }); });

const run = (...a) => { const env = { ...process.env, UKIT_HARNESS: 'claude-code', CLAUDE_CODE_SESSION_ID: SID, CLAUDE_PROJECT_DIR: tmp }; const r = spawnSync(process.execPath, [RUNNER, ...a, '--json'], { cwd: tmp, env, encoding: 'utf8', timeout: 60_000 }); return { code: r.status, ...JSON.parse(r.stdout) }; };
const kept = () => { const mid = readActive(tmp).sessions[SID].missionId; return readEventsOfKinds(tmp, mid, ['review.run']).map((e) => e.data); };
const me = crypto.createHash('sha256').update(SID).digest('hex').slice(0, 12);
const plan = async () => { put('.ukit/plan.json', '{"objective":"ship 1.0.1","milestones":[{"id":"M1","title":"ship"}]}'); expect((await cli('plan', 'set', path.join(tmp, '.ukit/plan.json'))).code).toBe(0); };
const lines = async () => (await cli('status')).out.split('\n').filter((l) => /mission review/.test(l));

const CAND = { head: expect.stringMatching(/^[0-9a-f]{40}$/), dirtySha: expect.stringMatching(/^[0-9a-f]{12}$/) }; // UVE:098: a review names the exact candidate it read

describe('V5-10 a review in the task record', () => {
  it('V5-10:329 each review leaves its command, its session and how it really ended, with or without a goal', async () => {
    await say('1. Fix add() in src/add.js.\n'); put('note.txt', 'work\n');
    next({ assessment: 'adjust', summary: 'sign', items: [{ kind: 'critical', title: 'sign', why: 'add(1, 2) is -1', evidence: 'src/add.js line 1', fix: 'a + b', confidence: 'confirmed' }] }); expect(run('advise', '--stage', 'debugging', '--question', 'Is add right?').status).toBe('done');
    next(V('CẦN SỬA', [F()])); expect(run('final').verdict).toBe('CẦN SỬA'); put('src/add.js', 'export const add = (a, b) => a + b;\n'); expect(run('final').status).toBe('counter-review-required');
    put('.ukit/c.json', JSON.stringify([{ id: sol.readSolState(tmp, SID).tasks.T1.review.final.findings[0].id, decision: 'ACCEPTED', evidence: 'add(1, 2) is 3 now', action: 'fixed' }])); next({ __exit: 'ERROR: 401 Unauthorized' }); const bad = run('final', '--counter-file', '.ukit/c.json');
    expect(bad.code).toBe(3); expect(kept()).toEqual([
      { reviewer: 'sol', command: 'sol-review.mjs advise --stage debugging', evidenceOwner: me, status: 'done', outcome: 'adjust', open: 1, gate: 'none', ref: expect.stringMatching(/^advise:/), candidate: CAND },
      { reviewer: 'sol', command: 'sol-review.mjs final', evidenceOwner: me, status: 'done', outcome: 'CHANGES_REQUESTED', open: 1, gate: 'none', ref: '', candidate: CAND },
      { reviewer: 'sol', command: 'sol-review.mjs final', evidenceOwner: me, status: bad.status, outcome: bad.status, open: 0, gate: 'none', ref: '', candidate: CAND },
    ]);
  }, 60_000);

  it('V5-10:339 mission status says what the last review ended as, that it is advice, and what the release gate holds', async () => {
    await say('1. Fix add() in src/add.js.\n'); put('note.txt', 'work\n'); expect(await lines()).toEqual([]);
    next(V('CẦN SỬA', [F()])); run('final'); expect(await lines()).toEqual([`[UKit] mission review: sol-review.mjs final -> done (CHANGES_REQUESTED, 1 open); run by session ${me}; advice only, no gate`]);
    await plan(); await cli('plan', 'candidate', 'c1', '1.0.1'); await cli('plan', 'evidence', 'review', 'review-1.md', '--fail');
    expect((await lines())[1]).toBe(`[UKit] mission review gate: review-1.md -> refused by ukit mission plan evidence review --fail; recorded by session ${me}`);
    await cli('plan', 'evidence', 'review', 'review-2.md', 'APPROVED'); expect((await lines())[1]).toBe(`[UKit] mission review gate: review-2.md -> accepted by ukit mission plan evidence review; recorded by session ${me}`);
  }, 60_000);

  it('V5-10:340 the reviewer saying ĐẠT opens neither the requirement nor the publish; the independent review and the check do', async () => {
    await say('1. Fix add() in src/add.js.\n'); put('src/add.js', 'export const add = (a, b) => a + b;\n'); next(V('ĐẠT')); expect(run('final').verdict).toBe('ĐẠT');
    await plan(); await cli('plan', 'candidate', 'c1', '1.0.1'); await cli('plan', 'evidence', 'release-verify', 'rv.json');
    expect((await cli('close-check')).out).toContain('R-1: no verified AC evidence'); let g = await cli('guard', 'npm publish'); expect(g.code).toBe(1); expect(g.out).toContain('review: none recorded');
    await cli('plan', 'evidence', 'review', 'review.md'); g = await cli('guard', 'npm publish'); expect(g.code).toBe(0);
    await cli('verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', 'src/add.js'); expect((await cli('close-check')).code).toBe(0);
  }, 60_000);

  it('V5-10:332 a review counts only for the candidate it read, and a check that selected no test does not back it', async () => {
    await say('1. Fix add() in src/add.js.\n'); put('t/none.test.mjs', 'import test from "node:test";\ntest("later", { skip: true }, () => {});\n'); const none = await cli('verify', 'AC-1', 'test', 'node --test t/none.test.mjs', '--run'); expect(none.code).toBe(1); expect((await cli('close-check')).code).toBe(1);
    await plan(); await cli('plan', 'candidate', 'c1', '1.0.1'); await cli('plan', 'evidence', 'release-verify', 'rv.json'); await cli('plan', 'evidence', 'review', 'review.md'); expect((await cli('guard', 'npm publish')).code).toBe(0);
    await cli('plan', 'candidate', 'c2', '1.0.2'); const g = await cli('guard', 'npm publish'); expect(g.code).toBe(1); expect(g.out).toContain('review: bound to superseded candidate c1, current is c2'); expect((await lines())[0]).toMatch(/review gate: review\.md -> accepted .*; for another candidate$/);
  }, 60_000);
});
