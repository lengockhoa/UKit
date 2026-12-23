// V5-06:075: concurrent sessions and processes writing task classification, risk, language and role signals of one project, through the installed hook, the installed runtime and the shipped CLI.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

let I; let R;
const go = (cmd, args, input = '') => new Promise((done) => { const p = spawn(cmd, args, { cwd: I.p, env: I.env }); let out = ''; let err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; }); p.on('close', (exit) => done({ exit, out, err })); p.stdin.end(input); });
// prompt -> what the route must record for it: kind, level, risk codes
const PROMPTS = {
  'Fix the typo in README.md': ['CODE_IMPLEMENTATION', 'trivial', ''],
  'Rotate the auth token secret in src/auth.js': ['CODE_IMPLEMENTATION', 'non-trivial', 'security-sensitive,shared-impact'],
  'Review src/calc.js, report only': ['READ_ONLY', 'simple', ''],
  'Fix the crash in src/calc.js': ['CODE_IMPLEMENTATION', 'simple', ''],
  'Add a test for src/calc.js': ['CODE_IMPLEMENTATION', 'simple', ''],
};
const sign = (r) => [r.taskKind, r.taskType, (r.riskFloor?.codes || []).join(',')];
const AUDIT = '.ukit/storage/cache/route-audit.json';

beforeAll(async () => {
  I = installed({ 'package.json': '{"name":"fx","version":"1.0.0"}', 'src/calc.js': 'export const add = (a, b) => a - b;\n' }, 'l3-sig-'); R = { install: I.ukit('install').exit };
  const cmd = I.json('.claude/settings.json').hooks.UserPromptSubmit[0].hooks[0].command;
  const say = (session, prompt) => go('sh', ['-c', cmd], JSON.stringify({ session_id: session, cwd: I.p, hook_event_name: 'UserPromptSubmit', prompt }));
  // one at a time first: which stored row belongs to which prompt
  R.owner = {}; for (const [i, p] of Object.keys(PROMPTS).entries()) { await say(`seq${i}`, p); R.owner[I.audit()[0].promptFingerprint] = p; }
  fs.rmSync(I.file(AUDIT));
  R.rounds = []; for (let n = 0; n < 3; n += 1) { const said = await Promise.all(Object.keys(PROMPTS).map((p, i) => say(`r${n}s${i}`, p))); R.rounds.push({ exits: said.map((r) => r.exit), rows: I.audit() }); fs.rmSync(I.file(AUDIT)); }
  // the same store while another live writer holds it: the new row waits beside the file and is merged after the release
  const lock = I.file(`${AUDIT}.lock`); I.put(AUDIT, JSON.stringify({ entries: [] })); I.put(`${AUDIT}.lock/owner`, JSON.stringify({ pid: process.pid, token: 'other', ts: Date.now() }));
  const late = say('held', Object.keys(PROMPTS)[1]); const staged = I.file(`${AUDIT}.unlocked.jsonl`); for (let i = 0; i < 4000 && !fs.existsSync(staged); i += 1) await new Promise((r) => { setTimeout(r, 5); });
  await new Promise((r) => { setTimeout(r, 250); }); R.held = { staged: fs.existsSync(staged), rows: I.audit().length }; fs.rmSync(lock, { recursive: true, force: true }); await late; R.held.after = I.audit().map((r) => [R.owner[r.promptFingerprint], ...sign(r)]);
  // language: eight processes bind the same new mission, half of them with another delivery language
  const lang = `file://${I.file('.claude/ukit/runtime/mission/language.mjs')}`; R.lang = [];
  for (let n = 0; n < 4; n += 1) {
    const at = Date.now() + 1500; const code = (d) => `const m = await import(${JSON.stringify(lang)}); while (Date.now() < ${at}); const b = m.bindDelivery({ projectRoot: process.cwd(), missionId: 'M-lang${n}', config: { language: { delivery: '${d}' } } }); console.log(b.delivery);`;
    const got = await Promise.all(['vi', 'fr', 'de', 'ja', 'vi', 'fr', 'de', 'ja'].map((d) => go(process.execPath, ['--input-type=module', '-e', code(d)])));
    R.lang.push({ got: got.map((r) => r.out.trim()), stored: I.json(`.ukit/storage/mission/M-lang${n}/language.json`).delivery });
  }
  // roles: six sessions store a plan with their own role signals at the same time
  const signals = [{ trivial: true }, { highRisk: true, testsChanged: true }, { ambiguous: true }, { codeChange: false }, { requestedRoles: ['BA'] }, { newBehavior: true, tdd: true }]; signals.forEach((s, i) => I.put(`plan${i}.json`, JSON.stringify({ objective: `goal ${i}`, roleSignals: s })));
  R.set = await Promise.all(signals.map((_, i) => go(process.execPath, [I.cli, 'mission', '--session', `r0s${i % 5}`, 'plan', 'set', `plan${i}.json`])));
  const { selectRoleFlow } = await import('../../../template_project/.claude/ukit/runtime/mission/roleflow.mjs'); R.expected = signals.map((s) => JSON.parse(JSON.stringify(selectRoleFlow(s))));
  const id = I.json('.ukit/storage/mission/active.json').activeMissionId; const dir = I.file(`.ukit/storage/mission/${id}`);
  R.sets = fs.readdirSync(dir).filter((f) => /^events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))).filter((e) => e.kind === 'plan.set').sort((a, b) => a.seq - b.seq);
  R.show = I.ukit('mission', '--session', 'r0s0', 'plan', 'show').out;
}, 600_000);
afterAll(() => { for (let i = 0; i < 5; i += 1) try { I?.clean(); break; } catch { /* a detached helper is still writing */ } });

describe('V5-06 concurrent signals', () => {
  it('V5-06:075 concurrent sessions keep every classification and risk signal, one language binding, and every role flow whole and in order', () => {
    expect(R.install).toBe(0); expect(Object.keys(R.owner)).toHaveLength(5);
    // classification and risk: no row is lost, and each carries its own prompt's signals
    for (const { exits, rows } of R.rounds) {
      expect(exits).toEqual([0, 0, 0, 0, 0]);
      expect(Object.fromEntries(rows.map((r) => [R.owner[r.promptFingerprint], sign(r)]))).toEqual(PROMPTS);
      expect(rows).toHaveLength(5);
    }
    expect(R.held).toEqual({ staged: true, rows: 0, after: [['Rotate the auth token secret in src/auth.js', ...PROMPTS['Rotate the auth token secret in src/auth.js']]] });
    // language: whoever binds first decides for everyone
    for (const { got, stored } of R.lang) expect(got).toEqual(Array(8).fill(stored));
    // roles: all six are stored, each with its own flow, and the last one in the log is the plan in force
    expect(R.set.map((r) => r.exit)).toEqual([0, 0, 0, 0, 0, 0]); expect(R.sets).toHaveLength(6); expect(new Set(R.sets.map((e) => e.seq)).size).toBe(6);
    for (const e of R.sets) expect(e.data.roleFlow, e.data.objective).toEqual(R.expected[Number(e.data.objective.slice(-1))]);
    expect(R.show).toContain(R.sets.at(-1).data.objective);
  });
});
