// V5-06 A20 (read-only task + scoped external block) and A26 (Rust workflows): playbook journeys through the real
// UserPromptSubmit router (playbook selection + injection) -> mission capture -> Stop/next-prompt Reply check, plus the
// Codex CLI path (`ukit mission reply-check/plan`). 16 cases, app-heavy budget. Playbooks are installed under the temp HOME.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { routeInProcess } from '../helpers/routerInProcess.js';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { runMission } from '../../src/cli/commands/mission.js';
import { readEvents, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { readPlan, nextStep } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { checkReply, parseReplyContract } from '../../template_project/.claude/ukit/runtime/playbook-reply.mjs';
import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';

let root; let home; let snap; let n = 0;
// Template + playbooks are copied once; each test clones the prepared snapshot.
beforeAll(() => {
  snap = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pj-snap-'));
  fs.cpSync(path.resolve('template_project/.claude'), path.join(snap, 'root', '.claude'), { recursive: true });
  fs.cpSync(path.resolve('template_user/playbooks'), path.join(snap, 'home', '.ukit', 'playbooks'), { recursive: true });
});
afterAll(() => { fs.rmSync(snap, { recursive: true, force: true }); });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pj-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pjh-'));
  fs.cpSync(path.join(snap, 'root'), root, { recursive: true });
  fs.cpSync(path.join(snap, 'home'), home, { recursive: true });
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); });

const sid = () => `pj-${(n += 1)}`;
const route = async (session, prompt, extra = {}) => {
  const r = await routeInProcess({ session_id: session, hook_event_name: 'UserPromptSubmit', cwd: root, prompt, ...extra }, { root, home });
  expect(r.exitCode).toBe(0);
  const m = r.stdout.match(/Playbook: ([\w-]+) /);
  const cand = r.stdout.match(/Playbook candidates: ([\w, -]+?) —/);
  return { out: r.stdout, id: m?.[1] || null, candidates: cand ? cand[1].split(', ') : null };
};
const transcript = (text) => { const f = path.join(root, `t${(n += 1)}.jsonl`); fs.writeFileSync(f, `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })}\n`); return f; };
const missionOf = (session) => readActive(root).sessions[session].missionId;
const evidence = (session) => readEvents(root, missionOf(session)).filter((e) => e.kind === 'evidence.add' && e.data.kind === 'playbook-reply').map((e) => e.data);
const stop = (session, text) => runHook({ projectRoot: root, deadlineMs: 3000, payload: { hook_event_name: 'Stop', session_id: session, transcript_path: transcript(text) } });
const cli = async (session, ...args) => { const out = []; process.exitCode = 0; await runMission({ projectRoot: root, argv: ['--session', session, ...args], log: (m) => out.push(m) }); const code = process.exitCode; process.exitCode = 0; return { out: out.join('\n'), code }; };

describe('playbook selection journeys (false positives and negatives)', () => {
  it.each([
    ['update the parser to fix the crash on empty input', 'bug-fix'],
    ['no deploy needed; fix the crash in src/app.js', 'bug-fix'],
    ['do not release anything, add the retry logic in src/queue.js', 'small-feature'],
    ['without publishing, implement retry in src/queue.js', 'small-feature'],
    ['implement the feature and do not publish', 'small-feature'],
    ['sửa lỗi crash khi lưu file src/app.js', 'bug-fix'],
  ])('%s -> %s (a negated release word or a fix inside an update is not a second playbook)', async (prompt, id) => {
    const r = await route(sid(), prompt);
    expect(r.candidates).toBeNull();
    expect(r.id).toBe(id);
  });
  it('a real fix-then-ship request still lists both candidates so the agent picks', async () => {
    const r = await route(sid(), 'fix the crash in src/app.js, then publish to npm');
    expect(r.candidates).toEqual(expect.arrayContaining(['bug-fix', 'release']));
  });
  it('the Reply anchor stem must start a word: "unverified" does not satisfy a "verified" section', () => {
    const c = parseReplyContract('Reply: the fix, how verified.');
    expect(checkReply(c, 'The fix is in. Everything stays unverified.').ok).toBe(false);
    expect(checkReply(c, 'The fix is in. Verified: repro passes.').ok).toBe(true);
  });
});

describe('A20 read-only task with a scoped external block', () => {
  it('a read-only question gets the investigation playbook (no mutation ceremony) and its Reply is checked at Stop', async () => {
    const s = sid();
    const r = await route(s, 'why does the login page crash when the session expires? read-only, explain only');
    expect(r.id).toBe('investigation');
    expect(r.out).toContain('<ukit-playbook id="investigation">');
    await stop(s, 'It is the cache. Done.');
    expect(evidence(s)).toHaveLength(1);
    expect(evidence(s)[0]).toMatchObject({ ref: 'investigation', ok: false });
  });
  it('a complete investigation reply adds no reminder on the next prompt', async () => {
    const s = sid();
    await route(s, 'investigate why the login page crash happens when the session expires, read-only');
    const reply = 'Answer: the cache is stale (src/session.js:refresh). The unverified items: none found, nothing else checked. The repo is untouched, git status clean.';
    const next = await route(s, 'thanks, now explain how the session refresh works', { transcript_path: transcript(reply) });
    expect(next.out).not.toContain('Reply contract: last reply lacked');
  });
  it('an incomplete reply is reminded on the next prompt, once', async () => {
    const s = sid();
    await route(s, 'why does the login page crash when the session expires? read-only, explain only');
    const t = transcript('It is the cache.');
    const a = await route(s, 'why does the session refresh fail? read-only, explain only', { transcript_path: t });
    expect(a.out).toMatch(/\[playbook\] investigation Reply contract: last reply lacked/);
    const b = await route(s, 'why does the session refresh fail? read-only, explain only', { transcript_path: t });
    expect(b.out).not.toMatch(/Reply contract: last reply lacked/);
  });
  it('an external publish block is parked on its milestone: development work stays next and the task can yield truthfully', async () => {
    const s = sid();
    await route(s, 'add the retry logic in src/queue.js, no deploy needed');
    const out = await cli(s, 'plan', 'set', (() => { const f = path.join(root, 'plan.json'); fs.writeFileSync(f, JSON.stringify({ objective: 'retry logic', milestones: [{ id: 'M1', title: 'implement retry', status: 'in_progress' }, { id: 'M2', title: 'publish the package', status: 'pending' }] })); return f; })());
    expect(out.code).toBe(0);
    await cli(s, 'plan', 'blocker', 'set', 'B1', 'registry credential missing', 'npm token', '--milestone', 'M2');
    const plan = readPlan(root, missionOf(s));
    const next = nextStep(plan);
    expect(next.kind).toBe('milestone');
    expect(next.milestone).toBe('M1');
    await cli(s, 'plan', 'milestone', 'M1', 'done');
    const after = nextStep(readPlan(root, missionOf(s)));
    expect(after.kind).toBe('blocked');
    expect(JSON.stringify(after.blockers)).toContain('npm token');
  });
});

describe('A26 Rust workflows', () => {
  const write = (rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
  it('a Rust fix inside a workspace crate selects bug-fix, not an ambiguous list', async () => {
    const r = await route(sid(), 'update the rust crate parser in crates/core to fix the panic on empty input');
    expect(r.candidates).toBeNull();
    expect(r.id).toBe('bug-fix');
  });
  it('adding a cargo test selects small-feature and the journey ends with a crate-scoped verification command', async () => {
    write('Cargo.toml', '[workspace]\nmembers = ["crates/core"]\n');
    write('crates/core/Cargo.toml', '[package]\nname = "core-lib"\n');
    write('crates/core/src/parser.rs', 'pub fn parse() {}\n');
    const s = sid();
    const r = await route(s, 'add a unit test in crates/core/src/parser.rs and run cargo test');
    expect(r.id).toBe('small-feature');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'crates/core/src/parser.rs', taskType: 'simple' });
    expect(plan.commands).toContain('cargo test -p core-lib parser');
  });
  it('mixed-language repo: the nested crate is verified through --manifest-path on the final source', async () => {
    write('package.json', JSON.stringify({ scripts: { test: 'vitest' } }));
    write('native/Cargo.toml', '[package]\nname = "fastcore"\n');
    write('native/src/hash.rs', 'pub fn h() {}\n');
    const plan = await deriveVerificationPlan({ rootDir: root, targetFile: 'native/src/hash.rs', taskType: 'simple' });
    expect(plan.commands.join(' ')).toContain('--manifest-path native/Cargo.toml');
  });
  it('Codex path: reply-check against the bug-fix playbook records evidence, flags a thin reply, passes a full one', async () => {
    const s = sid();
    await cli(s, 'capture', 'fix the panic in crates/core on empty input');
    const bad = await cli(s, 'reply-check', '--playbook', 'bug-fix', 'Fixed it.');
    expect(bad.out).toMatch(/lacks/i);
    const good = await cli(s, 'reply-check', '--playbook', 'bug-fix', 'Broken: panic on empty input. Root cause: unchecked index. Fix: guard. Every same-cause path fixed: parse_all too. Verified: failing then passing repro output pasted verbatim; no open decisions.');
    expect(good.out).not.toMatch(/lacks/i);
    expect(evidence(s).map((e) => e.ok)).toEqual([false, true]);
  });
});
