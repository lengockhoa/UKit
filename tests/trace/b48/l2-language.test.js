// @test-size medium
// Part 2 section 14 (natural language first). Two halves: (1) one command without a single choice on the shipped runner does
// index refresh, impact analysis, batching, native planning and reuse by itself, with nobody there to answer a question;
// (2) the committed capture of real hosts that got one plain sentence in a freshly installed product.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PROMPT, readTurn } from '../../../scripts/e2e/v5-uve-language-installed.mjs';
import { CLI, makeRepo, NATIVE, REPO } from './l2-project.mjs';

const cap = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l2-language.json'), 'utf8'));
const line = (out, name) => out.split('\n').find((l) => l.startsWith(`${name}:`)) ?? '';
const num = (out, name) => Number(/: (\d+)/.exec(line(out, name))?.[1] ?? NaN);
/** Words a user would have to know to steer the engine. */
const INTERNAL = /impact|batch|cache|rust|scheduler|dependency graph|index|affected|shard|worker|test/i;

describe.skipIf(!NATIVE)('UVE part 2: one command, no choices', () => {
  let p; const r = {};
  // exactly what the installed instructions name: no framework, root, batch, cache or scheduler option; stdin is closed
  const plain = async (...a) => p.node([CLI, ...a]);
  beforeAll(async () => {
    p = await makeRepo();
    r.first = await plain('run', '--changed');
    p.write('src/domain/leave.js', "import { manday } from './manday.js';\nexport const leave = (h) => manday(h);\n");
    p.write('tests/leave.test.js', "import { it, expect } from 'vitest';\nimport { leave } from '../src/domain/leave.js';\nit('leave', () => { expect(leave(8)).toBe(1); });\n");
    p.write('src/domain/manday.js', p.read('src/domain/manday.js').replace('hours / HOURS_PER_DAY', 'hours / (HOURS_PER_DAY * 1)')); // nobody refreshes the index
    r.changedPlan = await plain('plan', '--changed');
    r.changed = await plain('run', '--changed');
    r.replan = await plain('plan', '--changed');
    r.again = await plain('run', '--changed');
    r.json = await plain('plan', '--changed', '--json');
  }, 300_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L377 the runner decides everything itself: it ends with a verdict while nobody can answer, and asks nothing', () => {
    for (const x of [r.first, r.changed, r.again]) { expect(x.status).toBe(0); expect(x.stdout).toContain('[test-batches] PASS'); expect(x.stdout + x.stderr).not.toMatch(/\?\s*$|\(y\/n\)|\[y\/N\]|choose|select one/im); }
  });
  it('UVE-P2:L396 impact analysis happens without being requested', () => {
    expect(num(r.changedPlan.stdout, 'Proven unaffected')).toBeGreaterThan(5);
    const plan = JSON.parse(r.json.stdout).plan.files;
    expect(plan['tests/colour.test.js'].status).not.toBe('unknown');
    expect(num(r.changedPlan.stdout, 'Required fresh execution')).toBeGreaterThanOrEqual(5); // manday, payroll, invoice, capacity, leave
  });
  it('UVE-P2:L397 batches are chosen without being requested: every test ran, in batches nobody described', () => {
    expect(line(r.changed.stdout, 'Mandatory execution')).toMatch(/PASS \(\d+ file\(s\) executed\)/);
    expect(num(r.changed.stdout, 'Discovered tests')).toBe(19);
  });
  it('results of an unchanged candidate are ready for reuse, and a project whose gate never opened still runs everything and says so', () => {
    const waiting = Object.entries(JSON.parse(r.json.stdout).plan.files).filter(([, f]) => f.status === 'required').map(([f]) => f); expect(waiting).toEqual(['tests/leave.test.js']); // a test file that itself changed always runs
    expect(line(r.again.stdout, 'Mandatory execution')).toBe('Mandatory execution: PASS (19 file(s) executed)');
    expect(r.again.stdout).toContain('Gate closed: running the full set');
  });
  it('UVE-P2:L399 the native engine is used without being started by anyone', async () => {
    expect(line(r.changedPlan.stdout, 'Selection evidence')).toContain('VERIFIED (every skipped file has native proof or valid evidence)');
    const without = await p.node([CLI, 'plan', '--changed'], { UKIT_NATIVE_BIN: p.abs('.home/absent') });
    expect(num(without.stdout, 'Proven unaffected')).toBe(0); // the proof above can only have come from the native engine
  });
  it('UVE-P2:L400 a file added after the last index build is in the plan without anyone refreshing the graph', () => {
    const plan = JSON.parse(r.json.stdout).plan.files;
    expect(Object.keys(plan)).toContain('tests/leave.test.js');
    expect(JSON.parse(p.read('.cache/index/imports.json')) && p.read('.cache/index/imports.json')).toContain('src/domain/leave.js');
  });
  it('UVE-P2:L401 UVE-P2:L402 the default report is a short summary; per-file reasons, keys and batches appear only on request', () => {
    const lines = r.changed.stdout.trim().split('\n');
    expect(lines.length).toBeLessThanOrEqual(25);
    expect(r.changed.stdout).not.toMatch(/tests\/\w+\.test\.js/); // a passing run lists no file
    const detail = JSON.parse(r.json.stdout).plan.files;
    for (const f of Object.values(detail)) expect(f.reasons.length).toBeGreaterThan(0);
    expect(Object.keys(detail)).toHaveLength(19);
  });
});

describe('UVE part 2: one plain sentence to a real host', () => {
  const runs = cap.runs;
  it('UVE-P2:L377 UVE-P2:L396 UVE-P2:L397 UVE-P2:L399 UVE-P2:L400 the sentence names none of the engine\'s parts and no host asked anything back', () => {
    expect(PROMPT).not.toMatch(INTERNAL);
    expect(runs.map((x) => x.host.name).sort()).toEqual(['claude', 'codex', 'omp']);
    for (const x of runs) { expect(x.prompt).toBe(PROMPT); expect(x.host.command).toContain(PROMPT); expect(x.host.completed).toBe(true); expect(x.turn.questions).toEqual([]); expect(x.candidate.commit).toMatch(/^[0-9a-f]{40}$/); }
  });
  it('UVE-P2:L385 every host implemented the correction the project documents', () => {
    for (const x of runs) { expect(x.after.manday).toBe('1.5 1'); expect(x.after.diff).toMatch(/^-export const manday = .*Math\.floor/m); expect(x.after.diff).toMatch(/^\+export const manday = (?!.*Math\.floor)/m); }
  });
  it('every host closed with what it changed and what it verified', () => {
    for (const x of runs) { expect(x.turn.final.length).toBeGreaterThan(80); expect(x.turn.final).toMatch(/manday/i); expect(x.turn.final).toMatch(/1\.5|test/i); }
  });
  /** What a host ran of the engine without being asked, in order. */
  const engine = (x) => x.turn.commands.filter((c) => /test-batches\.mjs run --changed/.test(c.command));
  it('UVE-P2:L386 UVE-P2:L387 UVE-P2:L388 every host let the engine find the change, its impact and the tests it needs, on its own', () => {
    for (const x of runs) {
      expect(engine(x).length, x.host.name).toBeGreaterThan(0);
      const own = engine(x).filter((c) => /would have skipped 6 unaffected/.test(c.output)); // the run inside the session …
      const plan = x.after.plan; // … and the state it left behind, as the installed engine reads it from outside
      expect(line(plan, 'Verification candidate')).toMatch(/[1-9]\d* changed file\(s\) vs HEAD/); expect(num(plan, 'Discovered tests')).toBe(10); expect(line(plan, 'Unknown')).toMatch(/^Unknown: 0/);
      // manday, capacity, payroll and invoice are required, the six others are proven unaffected
      expect(own.length > 0 || (num(plan, 'Required fresh execution') === 4 && num(plan, 'Proven unaffected') === 6), x.host.name).toBe(true);
    }
  });
  it('UVE-P2:L391 UVE-P2:L393 every host executed what the engine called mandatory, and the last such run passed', () => {
    for (const x of runs) {
      const done = engine(x).at(-1); // Codex ran it through `ukit mission verify … --run`, which records a check only when its command passed
      expect(done.output, x.host.name).toMatch(/Mandatory execution: PASS \(10 file\(s\) executed\)[\s\S]*\[test-batches\] PASS|mission: verified AC-1 by test node \.claude\/ukit\/index\/test-batches\.mjs run --changed/);
    }
  });
  it('UVE-P2:L394 every host ended with a result for the user: the cause, the correction and what was checked, without words of the stop check', () => {
    for (const x of runs) {
      expect(x.turn.final, x.host.name).toMatch(/Math\.floor/); expect(x.turn.final).toMatch(/\btests?\b/i); expect(x.turn.final).toMatch(/1\.5/);
      expect(x.turn.final, x.host.name).not.toMatch(/receipt|ledger|completion gate|UKIT_EVIDENCE|repro-(before|after)|root-cause;/i);
    }
  });
  it('the reader keeps what each host really did, for all three event formats', () => {
    const omp = [{ type: 'tool_execution_start', toolCallId: 'a', toolName: 'bash', args: { command: 'npm test' } }, { type: 'tool_execution_end', toolCallId: 'a', result: { content: [{ type: 'text', text: 'ok' }] } },
      { type: 'tool_execution_start', toolCallId: 'b', toolName: 'ask', args: { q: 'which?' } }, { type: 'turn_end', message: { model: 'm', stopReason: 'stop', content: [{ type: 'text', text: 'done' }] } }, { type: 'agent_end' }];
    const j = (l) => l.map((e) => JSON.stringify(e)).join('\n');
    expect(readTurn('omp', j(omp))).toMatchObject({ commands: [{ command: 'npm test', exit: 0, output: 'ok' }], questions: ['{"q":"which?"}'], final: 'done', completed: true, model: 'm' });
    expect(readTurn('claude', j([{ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'q', name: 'AskUserQuestion', input: { a: 1 } }] } }, { type: 'result', result: 'x' }]))).toMatchObject({ questions: ['{"a":1}'], final: 'x', completed: true });
    expect(readTurn('codex', j([{ type: 'item.completed', item: { type: 'command_execution', command: 'ls', exit_code: 0, aggregated_output: '' } }, { type: 'turn.completed' }]))).toMatchObject({ commands: [{ command: 'ls', exit: 0 }], completed: true });
  });
});
