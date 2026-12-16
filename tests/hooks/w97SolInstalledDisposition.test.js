// @test-size medium
// Wave 9 (N=7) V5-10: review disposition through the ordinary installed entry - the sol-review.mjs copy installed in a
// temp project, spawned the way Claude Code / omp / Codex Bash calls it, with a fake `codex` on PATH (no network). A real
// finding is raised, persisted, decided in a later process and reported by status; the advisor never stands in for the
// policy-required independent review that the release gate demands.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seedGitRepo } from '../helpers/gitSeed.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { setPlan, setCandidate, addEvidence } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
let input = '';
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify({ argv: a, input }) + '\\n');
  if (process.env.FAKE_FAIL) { process.stderr.write(process.env.FAKE_FAIL + '\\n'); process.exit(1); }
  fs.writeFileSync(val('-o'), process.env.FAKE_ADVICE || JSON.stringify({ assessment: 'on-track', summary: 'Looks aligned.', items: [] }));
  process.exit(0);
});
`;
const SID = 'sess-w97sol';
const FINDING = { kind: 'concern', title: 'Exporter drops rows with empty cells', why: 'w', evidence: 'src/a.js line 1', fix: 'f', confidence: 'confirmed' };
let snap; let tmp; let log;
beforeAll(() => {
  snap = fs.mkdtempSync(path.join(os.tmpdir(), 'w97-sol-snap-'));
  fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(snap, 'runtime'), { recursive: true });
});
afterAll(() => fs.rmSync(snap, { recursive: true, force: true }));
beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w97-sol-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(tmp, '.gitignore'), 'bin/\n.ukit/\n.claude/\n');
  seedGitRepo(tmp);
  fs.cpSync(path.join(snap, 'runtime'), path.join(tmp, '.claude/ukit/runtime'), { recursive: true });
  log = path.join(tmp, 'bin', 'calls.jsonl');
  process.exitCode = 0;
});
afterEach(() => { fs.rmSync(tmp, { recursive: true, force: true }); process.exitCode = 0; });

const BASE_ENV = () => {
  const env = { PATH: `${path.join(tmp, 'bin')}${path.delimiter}${process.env.PATH}`, HOME: tmp, FAKE_CODEX_LOG: log, CLAUDE_PROJECT_DIR: tmp };
  return env;
};
const host = { claude: { UKIT_HARNESS: 'claude', CLAUDE_CODE_SESSION_ID: SID }, codex: { UKIT_HARNESS: 'codex', CODEX_SESSION_ID: SID } };
// The installed copy, spawned from the project like a host Bash tool call.
function sol(args, { env = host.claude, extra = {} } = {}) {
  const r = spawnSync(process.execPath, [path.join(tmp, '.claude/ukit/runtime/sol-review.mjs'), ...args], { cwd: tmp, encoding: 'utf8', timeout: 30000, env: { ...BASE_ENV(), ...env, ...extra } });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* text output */ }
  return { status: r.status, stdout: r.stdout, json };
}
const calls = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const advice = (items, assessment = 'adjust') => ({ FAKE_ADVICE: JSON.stringify({ assessment, summary: 'sum', items }) });
const say = (text, engine = null) => recordPrompt({ projectRoot: tmp, sessionKey: SID, sessionId: SID, text, origin: 'user', ...(engine ? { engine } : {}) });

describe('a real finding on the installed review path', () => {
  // V5-10 #322
  // V5-10 #336
  // V5-10 #332
  it('a finding raised by the installed entry persists, is open in status, and a later process records its disposition', async () => {
    await say('Export the orders table to CSV.');
    const r = sol(['advise', '--question', 'Is the exporter right?', '--json'], { extra: advice([FINDING]) });
    expect(r.status).toBe(0);
    expect(r.json).toMatchObject({ status: 'done', assessment: 'adjust', items: [{ title: FINDING.title, kind: 'concern' }] });
    const id = r.json.items[0].id;
    expect(id).toMatch(/^F-[0-9a-f]{8}$/);
    const st = sol(['status', '--json']);
    expect(st.json.advisor.openFindings).toEqual([expect.objectContaining({ id, kind: 'concern', title: FINDING.title })]);
    expect(st.json.advisor.nextAction).toBe(`Decide 1 open advisor finding (${id}) with advise --resolve/--dismiss --note.`);
    const rec = sol(['advise', '--resolve', id, '--note', 'guard added; exporter.test.js passes']);
    expect(rec.status).toBe(0);
    expect(rec.stdout).toContain('Recorded (findings updated, no advice requested).');
    const after = sol(['status', '--json']);
    expect([after.json.advisor.openFindings, after.json.advisor.nextAction]).toEqual([[], null]);
    expect(calls()).toHaveLength(1);
  });

  // V5-10 #323
  it('the packet the advisor sees carries the primary agent actual change and the affected check output', async () => {
    await say('Export the orders table to CSV.');
    fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 2; // CHANGED-BY-PRIMARY\n');
    fs.writeFileSync(path.join(tmp, 'bin/test-out.txt'), 'exporter.test.js: 3 passed, 1 failed (empty cells)\n');
    expect(sol(['advise', '--stage', 'testing', '--question', 'Does the failing case matter?', '--evidence-file', 'bin/test-out.txt']).status).toBe(0);
    const input = calls()[0].input;
    expect(input).toContain('+export const a = 2; // CHANGED-BY-PRIMARY');
    expect(input).toContain('-export const a = 1;');
    expect(input).toContain('exporter.test.js: 3 passed, 1 failed (empty cells)');
    expect(input).toContain('Stage: testing');
  });
});

describe('dependencies, identity and the exit contract callers rely on', () => {
  // V5-10 #131
  // V5-10 #135
  it('a missing reviewer CLI, a missing question and an unreadable evidence file each fail with their own exit code and reason', async () => {
    await say('Export CSV.');
    const noCli = sol(['advise', '--question', 'q', '--json'], { extra: { PATH: path.dirname(process.execPath) } });
    expect(noCli.status).toBe(3);
    expect(noCli.json).toMatchObject({ status: 'unavailable', unavailableReason: 'no-cli' });
    const noQ = sol(['advise', '--json']);
    expect(noQ.status).toBe(2);
    expect(noQ.json).toMatchObject({ status: 'usage', reason: '--question required' });
    const noFile = sol(['advise', '--question', 'q', '--evidence-file', 'missing.txt', '--json']);
    expect(noFile.status).toBe(2);
    expect(noFile.json.reason).toBe('unreadable --evidence-file/--plan-file');
    const quota = sol(['advise', '--question', 'q', '--json'], { extra: { FAKE_FAIL: 'Error: 429 rate limit' } });
    expect([quota.status, quota.json.status, quota.json.unavailableReason]).toEqual([3, 'unavailable', 'quota']);
    expect(calls()).toHaveLength(1);
  });

  // V5-10 #229
  // V5-10 #131
  it('a --session that is not the host session is refused, and without a host id findings cannot be decided', async () => {
    await say('Export CSV.');
    const mm = sol(['advise', '--session', 'someone-else', '--question', 'q', '--json']);
    expect(mm.status).toBe(2);
    expect(mm.json.reason).toBe(`session-mismatch: --session someone-else is not this session (${SID})`);
    const anon = sol(['advise', '--resolve', 'F-0000abcd', '--json'], { env: { UKIT_HARNESS: 'claude' } });
    expect(anon.status).toBe(2);
    expect(anon.json.reason).toContain('session-unverified');
    expect(calls()).toHaveLength(0);
  });

  // V5-10 #128
  it('a changed review configuration keeps each finding bound to the requirement revisions and candidate it was raised on', async () => {
    const p1 = await say('Export CSV.');
    const first = sol(['advise', '--question', 'q1', '--json'], { extra: advice([FINDING]) });
    const id = first.json.items[0].id;
    fs.mkdirSync(path.join(tmp, '.ukit/storage'), { recursive: true });
    fs.writeFileSync(path.join(tmp, '.ukit/storage/config.json'), JSON.stringify({ solReview: { reviewerModel: 'unic-sol-next' } }));
    const p2 = await say('Steer: empty cells must be NULL.');
    const second = sol(['advise', '--question', 'q2', '--json']);
    expect(second.json.status).toBe('done');
    const c = calls();
    expect(c[1].argv[c[1].argv.indexOf('--model') + 1]).toBe('unic-sol-next');
    expect(c[1].input).toContain(`${id} [concern] ${FINDING.title}`);
    const ledger = JSON.parse(fs.readFileSync(path.join(tmp, '.ukit/storage/sol-review/advisor/v2', `${SID}.json`), 'utf8')).advisor.session;
    expect(ledger.findings[0].binding.promptRevs).toEqual([p1.prompt.promptId]);
    expect(ledger.calls.map((x) => x.promptRevs)).toEqual([[p1.prompt.promptId], [p1.prompt.promptId, p2.prompt.promptId]]);
  });
});

describe('host differences and the policy-required review', () => {
  // V5-10 #336
  it('the same session id under Codex and Claude Code keeps two separate ledgers: a Claude finding is not a Codex finding', async () => {
    await say('Export CSV.');
    const cl = sol(['advise', '--question', 'q', '--json'], { extra: advice([FINDING]) });
    expect(cl.json.items).toHaveLength(1);
    const cx = sol(['status', '--json'], { env: host.codex });
    expect(cx.json.advisor.openFindings).toEqual([]);
    expect(sol(['status', '--json']).json.advisor.openFindings.map((f) => f.id)).toEqual([cl.json.items[0].id]);
    const dec = sol(['advise', '--dismiss', cl.json.items[0].id, '--note', 'n'], { env: host.codex });
    expect(dec.status).toBe(3);
    expect(dec.stdout).toContain(`Not recorded (no finding updated — no such finding for task session in this session (not updated): ${cl.json.items[0].id}).`);
    expect(sol(['status', '--json']).json.advisor.openFindings).toHaveLength(1);
  });

  // V5-10 #326
  it('an on-track advisor answer is not the required independent review: the publish guard stays refused until review evidence exists', async () => {
    await say('Export CSV.');
    const mid = readActive(tmp).sessions[SID].missionId;
    const A = { projectRoot: tmp, missionId: mid };
    await setPlan({ ...A, objective: 'Ship exporter', milestones: [{ id: 'M1', title: 'ship' }] });
    await setCandidate({ ...A, id: 'cand-1', version: '1.0.0' });
    await addEvidence({ ...A, kind: 'release-verify', ref: 'yarn release:verify PASS' });
    const r = sol(['advise', '--stage', 'completion', '--question', 'Ready to ship?', '--json']);
    expect(r.json).toMatchObject({ status: 'done', assessment: 'on-track' });
    const guard = async () => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: tmp, argv: ['--session', SID, 'guard', 'npm', 'publish'], log: (l) => lines.push(l) }); const exit = process.exitCode; process.exitCode = 0; return { out: lines.join('\n'), exit }; };
    const g = await guard();
    expect(g.exit).toBe(1);
    expect(g.out).toContain('release gate unmet (not-eligible; missing: review)');
    await addEvidence({ ...A, kind: 'review', ref: 'code-reviewer APPROVED (separate agent, different model)' });
    expect((await guard()).exit).toBe(0);
  });
});
