// @test-size large
// 3.5.23 field fix (ledger-task-ownership-mismatch): evidence produced under one task must not be dropped
// when UKit itself switches the task id mid-work. Two real paths re-keyed the ledger:
//  (1) an owner message with no order of its own (question / complaint / note) sent while work is in flight;
//  (2) the agent re-running route-task.mjs with its own paraphrase inside a hook-owned turn.
// A genuinely new order still gets strict ownership (no evidence carried).
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ROOT = path.resolve('.');
const HOOK = path.join(ROOT, 'template_project/.claude/hooks/skill-router.sh');
const CLI = path.join(ROOT, 'template_project/.claude/ukit/index/route-task.mjs');
const SID = 'interject-sess';
let tmp; let n = 0;

// Setup is identical for every test: build it once, then clone per test (copy-on-write where supported).
let snap;
beforeAll(() => {
  snap = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-interject-snap-'));
  fs.mkdirSync(path.join(snap, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(snap, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/runtime'), path.join(snap, '.claude/ukit/runtime'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit/index'), path.join(snap, '.claude/ukit/index'), { recursive: true });
  fs.mkdirSync(path.join(snap, 'src'), { recursive: true });
  fs.writeFileSync(path.join(snap, 'src/a.js'), 'export const a = 1;\n');
});
afterAll(() => fs.rmSync(snap, { recursive: true, force: true }));
beforeEach(() => { tmp = cloneTree(snap, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-interject-'))); });
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const env = (root = tmp) => ({ ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_HOOK_DEADLINE_MS: '20000', HOME: path.join(root, '.h'), USERPROFILE: path.join(root, '.h') });
const stateOf = (root) => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const state = () => stateOf(tmp);
const hook = (prompt) => { execFileSync(HOOK, [], { cwd: tmp, env: env(), input: JSON.stringify({ session_id: SID, prompt }), encoding: 'utf8' }); return state(); };
const cli = (...a) => { execFileSync('node', [CLI, '--root', tmp, ...a], { cwd: tmp, env: env(), encoding: 'utf8' }); return state(); };
const rec = (tool_name, tool_input, tool_response = {}, root = tmp) => recordExecutionReceipt({ projectRoot: root, harness: 'claude',
  payload: { session_id: SID, tool_name, tool_input, tool_response, tool_use_id: `tu-${++n}` } });
const gateOf = async (root) => evaluateCompletion({ state: stateOf(root), ledger: (await readExecutionLedger(root, { session_id: SID })) || {}, cwd: root });
const gate = () => gateOf(tmp);
// Async hook spawn against an explicit root so independent prompts can run concurrently (the hook itself is bash,
// its classifier is inline, so each prompt still goes through the real hook).
const hookIn = (root, prompt) => new Promise((resolve, reject) => {
  const child = spawn(HOOK, [], { cwd: root, env: env(root), stdio: ['pipe', 'ignore', 'pipe'] });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  child.on('error', reject);
  child.on('close', (code) => (code === 0 ? resolve(stateOf(root)) : reject(new Error(`hook exit ${code}: ${err}`))));
  // The hook may exit before reading stdin (EPIPE); exit code + stdout are still asserted, as with execFileSync.
  child.stdin.on('error', () => {});
  child.stdin.end(JSON.stringify({ session_id: SID, prompt }));
});

const doWork = async (root = tmp) => {
  const s0 = root === tmp ? hook('Fix the bug in src/a.js so a equals 2') : await hookIn(root, 'Fix the bug in src/a.js so a equals 2');
  await rec('Read', { file_path: path.join(root, 'src/a.js') }, { file: { content: 'x' } }, root);
  fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
  await rec('Edit', { file_path: path.join(root, 'src/a.js') }, { success: true }, root);
  await rec('Bash', { command: 'yarn vitest run tests/a.test.js' }, { stdout: 'Tests 1 passed (1)', stderr: '', exit_code: 0 }, root);
  expect((await gateOf(root)).missingEvidence).toEqual([]);
  return s0;
};

describe('task id switches made by UKit keep the evidence already produced', () => {
  it('an owner question mid-task links the live task: its evidence is adopted, not rejected', async () => {
    const s0 = await doWork();
    const s1 = hook('bug gì của ukit đó. team báo về cho tôi');
    expect(s1.predecessor?.predecessorTaskInstanceId).toBe(s0.taskInstanceId);
    const g = await gate();
    expect(g.missingEvidence).not.toContain('write-evidence');
    expect(g.missingEvidence).not.toContain('verification-evidence');
    expect(g.diagnostics.rejectedEvidence).toEqual([]);
  }, 60000);

  it('a second order-free message chains to the task that still owns the ledger', async () => {
    const s0 = await doWork();
    hook('bug gì của ukit đó. team báo về cho tôi');
    const s2 = hook('ok, cảm ơn nhé, team đang chờ');
    expect(s2.predecessor?.predecessorTaskInstanceId).toBe(s0.taskInstanceId);
    expect((await gate()).missingEvidence).not.toContain('write-evidence');
  }, 60000);

  it('a CLI refresh by target inside the hook-owned turn keeps the id and its evidence', async () => {
    const s0 = await doWork();
    const s1 = cli('--session-id', SID, '--target', 'src/a.js');
    expect(s1.taskInstanceId).toBe(s0.taskInstanceId);
    const g = await gate();
    expect(g.missingEvidence).toEqual([]);
    expect(g.diagnostics.rejectedEvidence).toEqual([]);
  }, 60000);

  it('a genuinely new owner order still gets strict ownership (no link, evidence rejected)', async () => {
    await doWork();
    const s1 = hook('Add a CSV export helper in src/b.js with tests');
    expect(s1.predecessor).toBeUndefined();
    const g = await gate();
    expect(g.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    expect(g.missingEvidence).toEqual(expect.arrayContaining(['write-evidence']));
  }, 60000);

  it('an owner publish/commit order is never treated as an interjection', async () => {
    await doWork();
    for (const prompt of ['push luôn đi', 'publish npm nhé']) {
      expect(hook(prompt).predecessor, prompt).toBeUndefined();
    }
  }, 60000);

  it('allowlist: any order verb (or an unrecognised message) keeps strict ownership', async () => {
    // The classifier lives inline in skill-router.sh (not an importable module), so the real hook still runs once per prompt.
    const prompts = ['revert that change', 'undo it', 'rollback src/a.js', 'set a to 3', 'bump version',
      'migrate the db', 'reset hard', 'also handle the null case', 'please also cover src/b.js',
      'ok, now delete src/a.js', 'can you undo it?', 'team đang chờ bản mới', 'sửa lại giúp tôi nhé', 'xoá file đó đi',
      // reviewer repros: ack + order, suggestion/request questions, verbs outside any list
      'ok, now switch to pnpm', 'thanks, now drop the cache', 'okay bring back the old logic', 'ok tắt cache đi',
      'ok gộp 2 file đó lại', 'why not just drop the cache?', 'can you switch to pnpm?', 'what if we lower the timeout to 5s?',
      'doi sang pnpm duoc khong?', 'thay bằng lodash được không?', 'sao không dùng pnpm luôn?', 'pnpm instead',
      'where is the bug? src/b.js needs a guard',
      // round-2 repros: unlisted verbs hiding behind a particle or a wh-lead (closed vocabulary rejects them)
      'dọn cache vậy', 'đặt timeout là 5s vậy', 'ok tách file đó ra vậy', 'à ghi đè config cũ',
      'why is the cache still there ditch it', 'chọn cái nào nhanh hơn', 'vẫn còn lỗi', 'still failing',
      // round-3 repros: elliptical orders built only from known words (need a positive ack/question mode)
      'có gate cho hook này nhé', 'báo cho team nhé', 'xong cái hook đó nhé', 'cho xong nhé', 'have it done now',
      'the gate for this hook', 'ok, a hook for the gate',
      // round-4 repros: "vậy"-final orders, an order sentence vouched for by a question sentence, bare approval
      'báo cho team biết vậy', 'có gate cho hook này vậy', 'cho xong vậy', 'the gate for this hook. why?',
      'cho team biết, ai biết gì không', 'yes', 'ok được', 'ok', 'ừ', 'vâng ạ', 'ok nhé',
      // round-5 repros: indefinite gì đó / ai đó / đâu đó is not a question word
      'báo cho team biết gì đó', 'báo cho ai đó', 'có gate cho hook gì đó', 'có cái gì đó cho hook này',
      'cho xong cái gì đó',
      // round-6 repros: urging "nào", and a leading pronoun before a verb-capable word
      'báo cho team nào', 'bạn báo cho team nào', 'có gate cho hook này nào', 'xong rồi thì báo cho tôi nào',
      'cho xong nào', 'sao bạn không báo cho team',
      // round-7: English suggestion forms
      'how about a gate for this hook?', 'what about a gate for it?', 'ok, how about a gate for this hook?', 'how about it?'];
    // Independent prompts: LANES roots, each doWork()'d once and restored from its own post-doWork snapshot before
    // every prompt (fresh live task per prompt, same paths within a lane); lanes run concurrently.
    const LANES = 4;
    const lane = async (idx) => {
      const root = cloneTree(snap, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-interject-lane-')));
      const worked = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-interject-worked-'));
      try {
        await doWork(root);
        cloneTree(root, worked);
        for (let i = idx; i < prompts.length; i += LANES) {
          const prompt = prompts[i];
          for (const entry of fs.readdirSync(root)) fs.rmSync(path.join(root, entry), { recursive: true, force: true });
          cloneTree(worked, root);
          expect((await hookIn(root, prompt)).predecessor, prompt).toBeUndefined();
          expect((await gateOf(root)).diagnostics.rejectedEvidence, prompt).toContain('ledger-task-ownership-mismatch');
        }
      } finally {
        fs.rmSync(worked, { recursive: true, force: true });
        fs.rmSync(root, { recursive: true, force: true });
      }
    };
    await Promise.all(Array.from({ length: LANES }, (_, i) => lane(i)));
  }, 120000);

  it('allowlist: plain questions and acknowledgements link the live task', async () => {
    const s0 = await doWork();
    for (const prompt of ['sao lâu vậy', 'đã xong chưa', 'why is the gate blocking?', 'thanks', 'đúng rồi']) {
      expect(hook(prompt).predecessor?.predecessorTaskInstanceId, prompt).toBe(s0.taskInstanceId);
    }
  }, 120000);
});
