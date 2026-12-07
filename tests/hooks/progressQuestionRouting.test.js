import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { routeInProcess } from '../helpers/routerInProcess.js';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { buildRouteSignalText as srcSignal } from '../../src/index/languageTools.js';
import { buildRouteSignalText as coreSignal } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

// 3.5.8: an owner progress question ("is there progress?") must not mint a CODE_IMPLEMENTATION contract
// (write + verification debt), and a conditional "if progress, continue" must bind to the live contract.
// The hook is spawned for real in a temp project with a temp HOME. The spawn timeout is only a hang
// detector (a healthy hook needs ~1 s, loaded machines several), not a latency budget.
const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const SKILLS = ['debugging-toolkit', 'delivery', 'testing-quality'];
const OWNER = 'Chạy có vẻ lâu rồi nè, Không biết có tiến triển gì không. Mục tiêu của tạo ra Ukit là cải tiến công việc tốt hơn, không phải cứ lặp đi lặp lại. Nếu có tiến triển thì tiếp tục làm, nếu việc lặp đi lặp lại vô nghĩa thì phải báo tôi.';
const FIX = 'sửa lỗi trong src/router.js';

let root;
let home;
let seq = 0;
const routeSpawn = (sid, prompt) => {
  const r = spawnSync(HOOK, [], {
    cwd: root,
    env: { ...process.env, HOME: home, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ session_id: sid, hook_event_name: 'UserPromptSubmit', cwd: root, prompt }),
    encoding: 'utf8',
    timeout: 60_000,
  });
  // A hook crash must not hide behind a stale or missing state read.
  expect(r.status, `skill-router exit status (stderr: ${String(r.stderr).slice(0, 400)})`).toBe(0);
  return r;
};
// Bulk cases run the router in-process (the code skill-router.sh executes); routeSpawn is the real-process boundary.
const route = async (sid, prompt) => {
  const r = await routeInProcess({ session_id: sid, hook_event_name: 'UserPromptSubmit', cwd: root, prompt }, { root, home });
  expect(r.exitCode, `skill-router exit status (stderr: ${r.stderr.slice(0, 400)})`).toBe(0);
  return { status: r.exitCode, stdout: r.stdout, stderr: r.stderr };
};
const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const probe = async (prompt) => { seq += 1; await route(`pq-${seq}`, prompt); return state(); };
const evidence = (s) => s.routeSummary?.executionContract?.completionEvidence ?? [];
const skills = (s) => (s.activeSkills ?? []).map((x) => x.id);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pq-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pq-home-'));
  for (const name of SKILLS) {
    fs.mkdirSync(path.join(root, '.claude/skills', name), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills', name, 'SKILL.md'), `# ${name}\n`);
  }
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(root, '.claude/ukit/index/lane-signals.mjs'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  fs.rmSync(home, { recursive: true, force: true });
});

describe('B: progress questions are not orders', () => {
  const sentences = OWNER.split(/(?<=[.])\s+/);
  const rows = [
    OWNER,
    ...sentences,
    'Chạy có vẻ lâu rồi nè',
    'Chạy hoài không xong',
    'Đang chạy lâu rồi, có tiến triển gì không',
    'Đang tạo index lâu quá',
    'Nếu có tiến triển thì tiếp tục làm',
    'Mục tiêu của tạo ra Ukit là cải tiến công việc',
    'How is the progress on the build? Is it done yet?',
    'Any update on the fix?',
  ];
  it.each([...new Set(rows)])('mutationOrder=false, no debt, no delivery skill: %s', async (prompt) => {
    const s = await probe(prompt);
    expect(s.routingContext?.mutationOrder).toBe(false);
    expect(evidence(s)).toEqual([]);
    expect(skills(s)).not.toContain('delivery');
  });

  it('the full owner prompt owes no write/verification evidence at the completion verdict', async () => {
    const s = await probe(OWNER);
    // Verdict function the Stop gate calls (the gate hook itself is not spawned in this fixture).
    const verdict = evaluateCompletion({ state: s, ledger: {}, cwd: root });
    expect(verdict.missingEvidence ?? []).not.toEqual(expect.arrayContaining(['write-evidence']));
    expect(verdict.missingEvidence ?? []).not.toEqual(expect.arrayContaining(['verification-evidence']));
  });
});

describe('B: orders stay orders', () => {
  it.each([
    'Chạy test đi',
    'Chạy lại test',
    'tạo file src/x.js',
    'cài đặt package lodash',
    'xóa cache rồi chạy lại',
    'triển khai tính năng mới cho router',
    'tiếp tục sửa lỗi router',
    'continue and fix the flaky test',
    'Implement the progress bar component',
    // Reviewer B1: a copula/nominaliser before the verb must not soften it when an object follows.
    'Nhiệm vụ là tạo file src/x.js',
    'việc tiếp theo là chạy lại test',
    'việc của bạn là cài lodash',
    // Reviewer I1: imperative / emphatic particles mark an order (nhé is an imperative particle).
    'tạo nhé',
    'chạy nữa',
    'cài nữa',
    'chạy thật',
    // Reviewer I5: near-neighbours that share vocabulary with the progress rows.
    'Thêm tính năng hiển thị tiến triển vào dashboard',
    'Sửa lỗi trong hook skill-router.sh',
    'Fix the slow startup and keep going until tests pass',
    'Add a retry to the build step',
    'Refactor index-core.mjs',
    // Reviewer follow-up: a mutation word is a noun only after a determiner; every order twin stays an order.
    'Fix the build',
    'Run the build and fix failures',
    'I need to build the parser',
    'Update the changelog',
    'add any missing tests',
    // Reviewer follow-up 4: không/chưa after the object does not turn the verb into a complement.
    'chạy test không lỗi',
    'tạo file chưa có test',
  ])('mutationOrder=true with write+verification evidence: %s', async (prompt) => {
    const s = await probe(prompt);
    expect(s.routingContext?.mutationOrder).toBe(true);
    expect(evidence(s)).toEqual(['write-evidence', 'verification-evidence']);
  });

  // Round 4: a light verb before the determiner makes the English word a verb object, never a noun to soften.
  it.each([
    ['do that update now', true],
    ['do the build now', true],
    ['can you do the update', true],
    ['do the fix', false],
  ])('light verb keeps a contract: %s (mutationOrder=%s at 3.5.7)', async (prompt, mo) => {
    const s = await probe(prompt);
    expect(s.routeSummary?.executionContract).toBeTruthy();
    expect(s.routingContext?.mutationOrder).toBe(mo);
  });

  it('boundary: the real skill-router.sh process classifies a progress question and an order', { boundary: true }, () => {
    routeSpawn('pq-b1', OWNER);
    expect(state().routingContext?.mutationOrder).toBe(false);
    expect(evidence(state())).toEqual([]);
    routeSpawn('pq-b2', 'Chạy test đi');
    expect(state().routingContext?.mutationOrder).toBe(true);
    expect(evidence(state())).toEqual(['write-evidence', 'verification-evidence']);
  });

  it('"triển khai tính năng mới cho router" still selects the delivery skill', async () => {
    expect(skills(await probe('triển khai tính năng mới cho router'))).toContain('delivery');
  });

  it('"Nếu test fail thì sửa luôn": mutationOrder is false before and after 3.5.8 (unchanged, not asserted further)', async () => {
    expect((await probe('Nếu test fail thì sửa luôn')).routingContext?.mutationOrder).toBe(false);
  });

  it('"Nếu có lỗi thì sửa luôn rồi chạy lại test": mutationOrder is false before and after 3.5.8 (conditional-repair path, unchanged)', async () => {
    expect((await probe('Nếu có lỗi thì sửa luôn rồi chạy lại test')).routingContext?.mutationOrder).toBe(false);
  });
});

describe('A: embedded continuation', () => {
  it('a conditional prompt keeps the live contract (same taskInstanceId, nothing parked)', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'Nếu có tiến triển thì tiếp tục làm, nếu vô nghĩa thì báo tôi');
    const next = state();
    expect(next.taskInstanceId).toBe(first.taskInstanceId);
    expect(next.taskIdOrigin).toBe('continue');
    expect(next.suspendedContract).toBeUndefined();
    expect(next.routingContext.mutationOrder).toBe(true);
  });

  it('sample 2 keeps the live contract and sets no suspendedContract', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'tiếp tục. không dừng, nhớ check cái idle cho tôi');
    const next = state();
    expect(next.taskInstanceId).toBe(first.taskInstanceId);
    expect(next.suspendedContract).toBeUndefined();
  });

  it('sample 2 with no contract mints no contract', async () => {
    await route('A', 'tiếp tục. không dừng, nhớ check cái idle cho tôi');
    const s = state();
    expect(s.taskIdOrigin).toBe('fresh');
    expect(evidence(s)).toEqual([]);
  });

  it('an answer turn parks the contract and a later conditional prompt does NOT restore it', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'Giải thích giúp tôi router hoạt động thế nào?');
    expect(state().suspendedContract?.taskInstanceId).toBe(first.taskInstanceId);
    const r = await route('A', 'Nếu có tiến triển thì tiếp tục');
    const s = state();
    // Intermittent under full-suite load (release:verify 3.7.3 batch 2: ['impact-evidence']); not reproducible
    // in isolation or under synthetic CPU load — the message carries enough state to root-cause the next hit.
    const diag = JSON.stringify({
      stdout: String(r.stdout).slice(0, 600), stderr: String(r.stderr).slice(0, 600),
      source: s.source, taskIdOrigin: s.taskIdOrigin, promptText: s.routingContext?.promptText,
      lastExplicit: s.lastExplicitUserPromptText, contract: s.routeSummary?.executionContract,
      suspended: Boolean(s.suspendedContract),
    });
    expect(s.taskInstanceId, diag).not.toBe(first.taskInstanceId);
    expect(evidence(s), diag).toEqual([]);
  });

  it('"tiếp tục, rồi sửa X" is a fresh task', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'tiếp tục, rồi sửa src/other.js');
    const s = state();
    expect(s.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(s.taskIdOrigin).toBe('fresh');
  });

  // Reviewer I2: an order inside the conditional head must not ride the old task.
  it.each([
    'Nếu xong thì sửa hàm login rồi tiếp tục',
    'if it passes then fix the login handler and continue',
  ])('an order in the conditional head mints a fresh task: %s', async (prompt) => {
    await route('A', FIX);
    const first = state();
    await route('A', prompt);
    const s = state();
    expect(s.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(s.taskIdOrigin).toBe('fresh');
  });

  // Reviewer I2 addition: the hidden order is a publication/operation. Same treatment as the plain phrasing:
  // a fresh task (never the old contract), and the publication/operation intent is not lost.
  it.each([
    ['Nếu test pass thì push lên main rồi tiếp tục', 'push lên main'],
    ['if it passes then commit and continue', 'git commit'],
    ['nếu xong thì publish npm rồi làm tiếp', 'publish npm'],
  ])('a publication/operation head mints a fresh task: %s', async (prompt) => {
    await route('A', FIX);
    const first = state();
    await route('A', prompt);
    const s = state();
    expect(s.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(s.taskIdOrigin).toBe('fresh');
  });

  // Round 4: a publication/operation order in ANY non-continuation clause must not ride the old code contract.
  // Each row mints a fresh task with the same classification as the plain phrasing of the same order.
  it.each([
    ['tiếp tục, push luôn', 'push luôn'],
    ['tiếp tục, commit đi', 'commit đi'],
    ['tiếp tục. push lên main', 'push lên main'],
    ['tiếp tục, git push', 'git push'],
    ['nếu ok thì tiếp tục, push lên main', 'push lên main'],
  ])('an operation clause beside a continuation mints a fresh task like its plain form: %s', async (prompt, plain) => {
    await route('A', FIX);
    const first = state();
    await route('A', prompt);
    const s = state();
    expect(s.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(s.taskIdOrigin).toBe('fresh');
    const evidenceOf = evidence(s);
    await route('P', plain);
    expect(evidenceOf).toEqual(evidence(state()));
    expect(evidenceOf).toEqual(['operation-verification']);
  });

  // One clause "continue + order": fresh task (never the old contract). Its classification differs from the plain
  // phrasing (write+verification, the continuation-prefixed code path), so only the fresh task is asserted.
  it('"tiếp tục push lên main" (one clause) mints a fresh task and never rides the old contract', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'tiếp tục push lên main');
    expect(state().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(state().taskIdOrigin).toBe('fresh');
  });

  it('a continuation clause with no order still continues the live contract', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'tiếp tục. không dừng, nhớ check cái idle cho tôi');
    expect(state().taskInstanceId).toBe(first.taskInstanceId);
    await route('A', 'Nếu có tiến triển thì tiếp tục làm, nếu việc lặp đi lặp lại vô nghĩa thì phải báo tôi');
    expect(state().taskInstanceId).toBe(first.taskInstanceId);
  });

  it('a continuation-prefixed order ("Làm tiếp việc sửa hook, nếu còn lỗi thì sửa tiếp") is a fresh task that keeps its debt', async () => {
    await route('A', FIX);
    const first = state();
    await route('A', 'Làm tiếp việc sửa hook, nếu còn lỗi thì sửa tiếp');
    const s = state();
    expect(s.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(s.routingContext.mutationOrder).toBe(true);
    expect(evidence(s)).toEqual(['write-evidence', 'verification-evidence']);
  });

  it('owner STOP wins over an embedded continuation', async () => {
    await route('A', FIX);
    await route('A', 'dừng lại. Nếu có tiến triển thì tiếp tục');
    const s = state();
    expect(s.taskIdOrigin).not.toBe('continue');
    expect(s.ownerControl?.kind ?? s.ownerControl?.type).toBe('stop');
  });

  it('a handoff-bound contract keeps its handoffRunId across an embedded continuation', async () => {
    await route('A', FIX);
    const bound = { ...state(), handoffRunId: 'run-test-1' };
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(bound));
    await route('A', 'Nếu có tiến triển thì tiếp tục làm');
    const s = state();
    expect(s.taskInstanceId).toBe(bound.taskInstanceId);
    expect(s.handoffRunId).toBe('run-test-1');
  });
});

// Reviewer I4: the reported failure itself, through the REAL router and the REAL Stop gate (completion-gate.sh).
describe('Stop gate: the owner progress question after an in-flight fix', () => {
  const TEMPLATE = path.resolve('template_project/.claude');
  const FIX_CODING = 'Fix the bug in src/auth/login.js where the config merge crashes, then run the tests';
  let gateRoot;
  let n = 0;
  const runHook = (hook, input) => spawnSync('bash', [path.join(gateRoot, '.claude/hooks', hook)], {
    cwd: gateRoot,
    env: { ...process.env, CLAUDE_PROJECT_DIR: gateRoot, HOME: path.join(gateRoot, '.home-empty'), USERPROFILE: path.join(gateRoot, '.home-empty') },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: 60_000, // hang detector, not a latency budget
  });
  const gateState = () => JSON.parse(fs.readFileSync(path.join(gateRoot, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const stop = () => {
    fs.rmSync(path.join(gateRoot, '.ukit/storage/cache/stop-coordinator/state.json'), { force: true });
    const out = runHook('completion-gate.sh', { session_id: 'S', hook_event_name: 'Stop', stop_hook_active: false }).stdout.trim();
    return out ? JSON.parse(out) : {};
  };
  // PostToolUse events through the real record-execution.sh hook (not the ledger API directly).
  const rec = (tool_name, tool_input, tool_response) => {
    const r = runHook('record-execution.sh', {
      session_id: 'S', hook_event_name: 'PostToolUse', cwd: gateRoot, tool_name, tool_input, tool_response, tool_use_id: `t${++n}`,
    });
    expect(r.status, `record-execution exit status (stderr: ${String(r.stderr).slice(0, 400)})`).toBe(0);
  };

  beforeEach(() => {
    gateRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pq-gate-'));
    fs.cpSync(TEMPLATE, path.join(gateRoot, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(gateRoot, 'src/auth'), { recursive: true });
    fs.writeFileSync(path.join(gateRoot, 'src/auth/login.js'), 'a\n');
    fs.writeFileSync(path.join(gateRoot, 'package.json'), JSON.stringify({ name: '@x/pkg' }));
    execFileSync('git', ['init', '-q', '-b', 'main', gateRoot]);
  });
  afterEach(() => fs.rmSync(gateRoot, { recursive: true, force: true }));

  const routeGate = (prompt) => {
    const r = runHook('skill-router.sh', { session_id: 'S', prompt });
    expect(r.status, `skill-router exit status (stderr: ${String(r.stderr).slice(0, 400)})`).toBe(0);
  };

  it('(a) fix done with write+verification evidence, then the owner question: same task, Stop does not block', () => {
    routeGate(FIX_CODING);
    const first = gateState().taskInstanceId;
    fs.writeFileSync(path.join(gateRoot, 'src/auth/login.js'), 'b\n');
    rec('Edit', { file_path: path.join(gateRoot, 'src/auth/login.js') }, 'ok');
    rec('Bash', { command: 'yarn vitest run tests/auth' }, { stdout: 'ok', exit_code: 0 });
    routeGate(OWNER);
    expect(gateState().taskInstanceId).toBe(first);
    const verdict = stop();
    expect(verdict.decision).not.toBe('block');
    expect(JSON.stringify(verdict)).not.toContain('ledger-task-ownership-mismatch');
  });

});

// Reviewer I3: the verb rule lives in two copies (hook, route-task.mjs); src/index/taskRouting.js re-exports
// route-task.mjs (v4 twins collapse), asserted below by identity. Extract each copy's
// source (maskTonedNonVerbs .. ambiguousVerbOrder), require identical bodies modulo indentation, and run all three
// on one shared row set, so changing one copy alone goes red.
describe('verb position rule: copies stay identical', () => {
  const COPIES = {
    hook: 'template_project/.claude/ukit/runtime/skill-router-core.mjs',
    'route-task.mjs': 'template_project/.claude/ukit/index/route-task.mjs',
  };
  const extract = (file) => {
    const text = fs.readFileSync(path.resolve(file), 'utf8');
    const start = text.indexOf('function maskTonedNonVerbs(');
    const end = text.indexOf('function hasMutationOrder(');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    return text.slice(start, end).split('\n').map((line) => line.trim().replace(/^export (?=function )/, '')).filter(Boolean).join('\n');
  };
  const sources = Object.fromEntries(Object.entries(COPIES).map(([name, file]) => [name, extract(file)]));
  const build = (src) => new Function(`${src}\nreturn ambiguousVerbOrder;`)();
  const ROWS = [
    ['Chạy có vẻ lâu rồi nè', false], ['Chạy hoài không xong', false], ['Đang tạo index lâu quá', false],
    ['Mục tiêu của tạo ra Ukit là cải tiến công việc tốt hơn', false], ['sự tạo ra index', false],
    ['Chạy test đi', true], ['Chạy lại test', true], ['tạo file src/x.js', true], ['cài lodash', true],
    ['Nhiệm vụ là tạo file src/x.js', true], ['việc tiếp theo là chạy lại test', true], ['việc của bạn là cài lodash', true],
    ['tạo nhé', true], ['chạy nữa', true], ['cài nữa', true], ['chạy thật', true],
    ['chạy test không lỗi', true], ['tạo file chưa có test', true],
    ['How is the progress on the build?', false], ['Any update on the fix?', false], ['my update is slow', false],
  ];
  // English noun rule (softenEnglishNouns): only a token right after a determiner/possessive is softened.
  const SOFTEN_ROWS = [
    ['How is the progress on the build?', 'how is the progress on the _ ?'],
    ['Any update on the fix?', 'any _  on the _ ?'],
    ['my update is slow', 'my _  is slow'],
    ['do the build now', 'do the build now'],
    ['do that update now', 'do that update now'],
    ['can you do the update', 'can you do the update'],
    ['finish the fix', 'finish the fix'],
    ['Fix the build', 'fix the _ '],
    ['Update the changelog', 'update the changelog'],
    ['add any missing tests', 'add any missing tests'],
    ['I need to build the parser', 'i need to build the parser'],
  ];

  it('the extracted bodies are identical modulo indentation', () => {
    expect(sources['route-task.mjs']).toBe(sources.hook);
  });
  it('taskRouting.js imports the shipped route-task.mjs helpers (no third copy)', () => {
    const text = fs.readFileSync(path.resolve('src/index/taskRouting.js'), 'utf8');
    const importBlock = text.slice(text.indexOf('import {'), text.indexOf("from '../../template_project/.claude/ukit/index/route-task.mjs'"));
    for (const name of ['maskTonedNonVerbs', 'ambiguousVerbOrder', 'softenEnglishNouns']) {
      expect(importBlock, name).toMatch(new RegExp(`\\b${name}\\b`));
      expect(text, name).not.toContain(`function ${name}(`);
    }
  });
  it.each(Object.keys(COPIES))('%s softens English nouns identically', (name) => {
    const soften = new Function(`${sources[name]}\nreturn softenEnglishNouns;`)();
    for (const [row, expected] of SOFTEN_ROWS) expect([row, soften(row).toLowerCase()]).toEqual([row, expected]);
  });
  it.each(Object.keys(COPIES))('%s gives the expected verdict on every shared row', (name) => {
    const fn = build(sources[name]);
    for (const [row, expected] of ROWS) expect([row, fn(row)]).toEqual([row, expected]);
  });
});

describe('alias parity: "tiến triển" no longer folds onto delivery vocabulary', () => {
  it.each([['languageTools', srcSignal], ['index-core', coreSignal]])('%s', (_name, build) => {
    const progress = build('có tiến triển gì không').split(/\s+/);
    for (const word of ['implement', 'deploy', 'ship', 'build', 'develop', 'declare']) expect(progress).not.toContain(word);
    expect(build('triển khai tính năng').split(/\s+/)).toEqual(expect.arrayContaining(['implement', 'deploy', 'ship']));
    expect(build('phát triển tính năng').split(/\s+/)).toEqual(expect.arrayContaining(['develop', 'build']));
    expect(build('khai báo biến').split(/\s+/)).toContain('declare');
  });
});
