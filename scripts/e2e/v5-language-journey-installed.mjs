#!/usr/bin/env node
// Repo-only observation harness (V5-20): the same owner master in English and in Vietnamese as one journey through an
// INSTALLED package: prompt hook -> normalization election across workers -> worker packet, Goal and Sol packet -> real edit
// and test run -> new owner steering -> compaction, new session and update -> owner report -> closure -> owner STOP.
// "replay": this script plays the agent and the English text is a fixture; Codex is a local recorder. "live" (--live): real
// Claude Code sessions do the work from the same two masters and a real Codex call reviews the result.
//   node scripts/e2e/v5-language-journey-installed.mjs --spec <tgz | @ngockhoale/ukit@x.y.z> [--live] [--out file.json]
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, installSpec, ukit } from './v5-guard-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null);
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const drop = (d) => { try { fs.rmSync(d, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 }); } catch (e) { if (e.code !== 'ENOTEMPTY') throw e; } };

export const MASTER = {
  en: ['## 01. Scope', '001. Must fix `manday` in `src/manday.js` so that 12 hours give 1.5 mandays.', '002. Do not change `src/payroll.js` and do not rename any exported function.', '003. If the hours are negative then throw an error with the text "hours must be positive".', '004. Must keep `npm test` green and report the final result to the owner.'].join('\n'),
  vi: ['## 01. Phạm vi', '001. Phải sửa `manday` trong `src/manday.js` để 12 giờ cho ra 1.5 manday.', '002. Không được sửa `src/payroll.js` và không được đổi tên bất kỳ hàm nào đang export.', '003. Nếu số giờ là số âm thì phải ném lỗi có nội dung "hours must be positive".', '004. Phải giữ `npm test` xanh và báo cáo kết quả cuối cùng cho chủ dự án.'].join('\n'),
};
MASTER.english = MASTER.en.replace('003. If the hours are negative then throw', '003. If the hours are negative then you must throw');
export const LITERALS = ['`manday`', '`src/manday.js`', '1.5', '`src/payroll.js`', 'hours must be positive', '`npm test`'];
export const STEER = {
  en: '005. Must also keep `src/invoice.js` unchanged unless the owner asks for it.', vi: '005. Phải giữ nguyên cả `src/invoice.js`, trừ khi chủ dự án yêu cầu khác.',
  weak: '005. Keep the invoice file.', // loses the literal, the obligation and the condition on purpose
};
export const REPORT = {
  vi: 'Đã làm: đã sửa `src/manday.js`, 12 giờ cho ra 1.5 manday và số giờ âm thì báo lỗi.\nĐã kiểm chứng: `npm test` đạt.\nCần làm thêm: không có.',
  en: 'Done: fixed `src/manday.js`, 12 hours give 1.5 mandays.\nVerified: `npm test` passes.\nRemaining: none.',
};
const T = (body) => `import test from "node:test";import assert from "node:assert";import { manday } from "../src/manday.js";import { pay } from "../src/payroll.js";\n${body}`;
export const FILES = {
  'package.json': '{"name":"workforce","version":"1.0.0","type":"module","scripts":{"test":"node --test"}}\n',
  'src/manday.js': 'export function manday(hours) {\n  return Math.floor(hours / 8);\n}\n', 'src/payroll.js': 'import { manday } from "./manday.js";\nexport const pay = (hours, rate) => manday(hours) * rate;\n',
  'src/invoice.js': 'export const invoice = (rows) => rows.length;\n', 'tests/manday.test.js': T('test("day", () => assert.equal(manday(8), 1));\ntest("pay", () => assert.equal(pay(16, 100), 200));\n'),
};
const FIX = ['return Math.floor(hours / 8);', 'if (hours < 0) throw new Error("hours must be positive");\n  return hours / 8;'];
const ACCEPT = T('test("day", () => assert.equal(manday(8), 1));\ntest("part of a day", () => assert.equal(manday(12), 1.5));\ntest("negative", () => assert.throws(() => manday(-1), /hours must be positive/));\ntest("pay", () => assert.equal(pay(16, 100), 200));\n');

/** Written to disk before the first step; the run is compared with this file. */
export const EXPECTED = {
  en: { lang: 'en', election: { reserved: 0, pending: 0, direct: 4 }, stored: 0, calls: 0, goal: 'original', afterSteer: 0 },
  vi: { lang: 'vi', election: { reserved: 1, pending: 3, direct: 0 }, stored: 1, calls: 1, goal: 'stored-normalization', afterSteer: 2 },
  both: { runs: [1, 0], productSha: 'equal', delivery: 'vi', reportVi: 0, reportEn: 1, alteredLiteral: 1, unobservedRelease: 1, openBefore: 'not-closable', closed: 'closable', stopKeeps: true },
  recovery: { truncatedServed: false, foreignServed: false, elections: ['pending', 'reserved'], storedAfterRepair: 1, languageMoves: false, resumeCallsAdded: 0 },
};

// Records what the installed advisor sends to Codex and answers "on-track"; never a model.
const CODEX = `#!/usr/bin/env node
const fs=require('fs');const a=process.argv.slice(2);const val=(k)=>{const i=a.indexOf(k);return i>=0?a[i+1]:null;};
if(a[0]!=='exec'||a.includes('--help')){console.log('codex-recorder');process.exit(0);}
let b='';process.stdin.on('data',(d)=>{b+=d;});process.stdin.on('end',()=>{fs.writeFileSync(process.env.UKIT_REC_PACKET,b);fs.writeFileSync(val('-o'),JSON.stringify({assessment:'on-track',summary:'recorded',items:[]}));});
`;

export function openLanguage({ spec, work }) {
  const inst = installSpec({ spec, work }); const bin = path.join(work, 'bin'); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'codex'), CODEX, { mode: 0o755 });
  if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'codex.cmd'), `@node "%~dp0codex" %*\r\n`);
  fs.writeFileSync(path.join(work, 'expected.json'), JSON.stringify(EXPECTED), { flag: 'wx' });
  return { inst, work, bin };
}

/** A fresh installed project with the product files committed, plus the small driver of its hooks and CLI. */
export function openArm(h, name) {
  const root = path.join(h.work, 'arms', name); fs.mkdirSync(path.dirname(root), { recursive: true });
  fs.cpSync(h.inst.project, root, { recursive: true, verbatimSymlinks: true });
  for (const [f, body] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  const inst = { ...h.inst, project: root }; git(inst, 'add', 'package.json', 'src', 'tests'); git(inst, 'commit', '-qm', 'product');
  const store = path.join(root, '.ukit', 'storage'); const mid = () => json(path.join(store, 'mission', 'active.json'))?.activeMissionId; const dir = () => path.join(store, 'mission', String(mid()));
  const a = {
    inst, root, dir, ms: {},
    m: (sid, ...args) => ukit(inst, ['mission', ...args, '--session', sid]),
    timed: (id, fn) => { const t = performance.now(); const r = fn(); a.ms[id] = +(performance.now() - t).toFixed(1); return r; },
    hook(event, sid, extra = {}) {
      let out = ''; const denied = [];
      for (const g of (json(path.join(root, '.claude', 'settings.json')).hooks[event] ?? []).filter((x) => !x.matcher || x.matcher === '*' || !(extra.tool_name ?? extra.source) || new RegExp(`^(?:${x.matcher})$`).test(extra.tool_name ?? extra.source))) for (const c of g.hooks) {
        const r = spawnSync(c.command, { cwd: root, env: { ...inst.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: sid, cwd: root, hook_event_name: event, ...extra }), shell: process.platform === 'win32' ? 'bash' : true, encoding: 'utf8', timeout: 120_000 });
        out += r.stdout; for (const l of r.stdout.split('\n')) { try { const o = JSON.parse(l).hookSpecificOutput; if (o?.permissionDecision === 'deny') denied.push(o.permissionDecisionReason); } catch { /* text */ } }
      }
      return { out, denied };
    },
    prompt: (sid, prompt) => a.hook('UserPromptSubmit', sid, { prompt }),
    prompts: () => (read(path.join(dir(), 'journal.jsonl')) ?? '').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((p) => p.promptId && p.origin === 'user'),
    records: () => { const d = path.join(dir(), 'normalized'); return (fs.existsSync(d) ? fs.readdirSync(d) : []).filter((f) => /^[a-f0-9]{64}\.json$/.test(f)).map((f) => ({ sha: f.slice(0, 64), bytes: sha(fs.readFileSync(path.join(d, f))), ...json(path.join(d, f)) })); },
    reader: 0, language: () => /LANGUAGE:[^\n]*/.exec(a.m(`reader-${a.reader += 1}`, 'restore').out)?.[0] ?? null, // a repeated restore of one session prints only what changed
    graph: () => json(path.join(dir(), 'graph.json')),
    acsOf(pid) { const g = a.graph(); const reqs = Object.values(g.reqs).filter((r) => r.promptId === pid).map((r) => r.id); const tasks = Object.values(g.tasks).filter((t) => t.reqIds.some((r) => reqs.includes(r))).map((t) => t.id); return Object.values(g.acs).filter((c) => tasks.includes(c.taskId)).map((c) => c.id); },
    close: () => { const r = a.m('owner', 'close-check', '--json'); let v = null; try { v = JSON.parse(r.out); } catch { /* text */ } return { exit: r.exit, verdict: v?.verdict ?? null, open: (v?.open ?? v?.openItems ?? []).length }; },
  };
  return a;
}
const elect = (a, sids) => Promise.all(sids.map((s) => new Promise((res) => {
  const c = spawn(process.execPath, [a.inst.bin, 'mission', 'normalize', '--prompt', 'P-1', '--reserve', '--session', s], { timeout: 180_000, cwd: a.root, env: a.inst.env }); let out = '';
  c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (exit) => res({ session: s, exit, state: /reserved normalization of/.test(out) ? 'reserved' : /being produced by another/.test(out) ? 'pending' : /no normalization is needed/.test(out) ? 'direct' : /already stored/.test(out) ? 'stored' : 'other', out: out.trim() }));
})));
const count = (rows) => Object.fromEntries(['reserved', 'pending', 'direct'].map((k) => [k, rows.filter((r) => r.state === k).length]));
const treeOf = (root) => Object.fromEntries(Object.keys(FILES).map((f) => [f, sha(fs.readFileSync(path.join(root, f)))]));

export async function driveArm(h, lang) {
  const a = openArm(h, lang); const o = { lang, before: treeOf(a.root) }; const S = 'owner'; const tmp = path.join(a.root, '.ukit', 'in'); fs.mkdirSync(tmp, { recursive: true });
  const put = (n, body) => { fs.writeFileSync(path.join(tmp, n), body); return path.join('.ukit', 'in', n); };
  // 1. owner entry through the installed prompt hook
  const hook = a.timed('prompt', () => a.prompt(S, MASTER[lang])); const p1 = a.prompts()[0];
  o.admission = { lang: p1.lang, sha: p1.textSha256, expectedSha: sha(MASTER[lang]), verbatim: p1.text === MASTER[lang], origin: p1.origin, session: p1.sessionKey, language: /\[language\][^\n]*/.exec(hook.out)?.[0]?.slice(0, 400) ?? null, restore: a.language(S) };
  const g = a.graph(); o.requirements = Object.values(g.reqs).filter((r) => r.promptId === 'P-1').map((r) => ({ id: r.id, exact: MASTER[lang].slice(r.span?.start, r.span?.end) === r.text || MASTER[lang].includes(r.text), text: r.text }));
  o.reuseUnderOtherText = { exit: a.m(S, 'normalize', '--prompt', 'P-9', '--reserve').exit };
  // 2. four workers ask at once; the first producer fails and hands the election back
  o.election = await elect(a, ['w1', 'w2', 'w3', 'w4']); o.electionCount = count(o.election); const owner = o.election.find((r) => r.state === 'reserved')?.session ?? 'w1';
  o.pendingLine = a.language(S); o.foreignRelease = a.m('stranger', 'normalize', '--prompt', 'P-1', '--release').exit; o.release = a.m(owner, 'normalize', '--prompt', 'P-1', '--release').exit; o.afterFailure = { stored: a.records().length, line: a.language(S) };
  o.second = (await elect(a, ['w5']))[0].state;
  // 3. one English text is stored, the second is refused
  const eng = put('english.md', MASTER.english); const store = a.timed('normalize', () => a.m('w5', 'normalize', '--prompt', 'P-1', '--file', eng, '--model', 'fixture'));
  const again = a.m('w6', 'normalize', '--prompt', 'P-1', '--file', put('other.md', 'A different text.')); const rec = a.records()[0] ?? null;
  o.store = { exit: store.exit, out: store.out, againExit: again.exit, stored: a.records().length, record: rec && { sha: rec.sha, bytes: rec.bytes, calls: rec.calls, english: rec.english === MASTER.english, coverage: rec.coverage, producer: rec.producer?.replace(/-\d+$/, '') ?? null, binding: { promptId: rec.promptId, ownerSession: rec.ownerSession, sourceSha256: rec.sourceSha256, sameMission: rec.missionId === path.basename(a.dir()) } } };
  o.electionAfter = (await elect(a, ['w7']))[0].state;
  // 4. what each role receives
  const task = Object.values(a.graph().tasks).find((t) => t.reqIds.includes(o.requirements[0]?.id))?.id; const brief = `[ukit-task ${task}] fix src/manday.js and run npm test`;
  const pre = a.hook('PreToolUse', S, { tool_name: 'Agent', tool_use_id: 'u1', tool_input: { subagent_type: 'feature-implementer', description: 'manday', prompt: brief } });
  const worker = a.hook('SubagentStart', S, { agent_type: 'feature-implementer', agent_id: 'a1' }).out; const viBrief = a.hook('PreToolUse', S, { tool_name: 'Agent', tool_use_id: 'u2', tool_input: { subagent_type: 'Explore', description: 'đọc', prompt: 'Hãy đọc các tệp trong thư mục src và cho tôi biết hàm nào đang được dùng' } }).out;
  const goal = json0(a.m(S, 'goal', 'condition', '--json').out); const packetFile = path.join(h.work, `packet-${lang}.txt`);
  a.sol = (question) => { fs.rmSync(packetFile, { force: true }); const r = spawnSync(process.execPath, ['.claude/ukit/runtime/sol-review.mjs', 'advise', '--session', S, '--stage', 'review', '--question', question], { cwd: a.root, env: { ...a.inst.env, PATH: `${h.bin}${path.delimiter}${a.inst.env.PATH}`, CLAUDE_CODE_SESSION_ID: S, UKIT_REC_PACKET: packetFile }, encoding: 'utf8', timeout: 180_000 }); return { exit: r.status, out: `${r.stdout}${r.stderr}`.slice(0, 600), packet: read(packetFile) ?? '' }; };
  const sol = a.sol('Does the plan keep every requirement?');
  const has = (t) => ({ original: t.includes(MASTER[lang].split('\n')[1].slice(5, -1)), english: t.includes(MASTER.english.split('\n')[1].slice(5, -1)), literals: LITERALS.filter((l) => !t.includes(l.replace(/`/g, ''))) });
  o.roles = { denied: pre.denied.length, worker: { ...has(worker), task: worker.includes(`task=\\"${task}\\"`) }, briefAdvice: /\[language\][^\n"\\]*/.exec(viBrief)?.[0]?.slice(0, 260) ?? null, goal: goal && { source: goal.summarySource, english: goal.condition.includes('Must fix `manday`'), authorized: goal.authorized, vietnamese: /[ạảấầậắằặẹếềệịọốồộớờợụứừựỳỵđ]/i.test(goal.condition) }, sol: { exit: sol.exit, ...has(sol.packet), sent: sol.packet.length > 0 } };
  // 5. the work itself
  const acs = a.acsOf('P-1'); o.acs = acs.length; o.closeOpen = a.close(); fs.writeFileSync(path.join(a.root, 'tests/manday.test.js'), ACCEPT);
  const run = () => acs.map((ac) => a.m(S, 'verify', ac, 'test', 'npm test', '--run', '--files', 'src/manday.js,src/payroll.js,tests/manday.test.js').exit); const failing = a.m(S, 'verify', acs[0], 'test', 'npm test', '--run').exit;
  const patch = spawnSync(process.execPath, ['.claude/ukit/index/safe-patch.mjs', '--file', 'src/manday.js', '--anchor', FIX[0], '--old', FIX[0], '--new', FIX[1], '--json'], { timeout: 180_000, cwd: a.root, env: a.inst.env, encoding: 'utf8' });
  o.work = { patch: json0(patch.stdout)?.status ?? patch.stderr.slice(-300), runs: [failing, Math.max(...run())] };
  o.evidence = json0(a.m(S, 'detail', acs[0]).out)?.evidence?.map((e) => ({ ref: e.ref, exitCode: e.runBound?.exitCode ?? null, reqId: e.reqId })) ?? []; o.closeFirst = a.close();
  // 6. new owner steering: its own text once, the first original untouched
  a.prompt(S, STEER[lang]); const p2 = a.prompts().find((p) => p.text === STEER[lang]); o.steer = { id: p2?.promptId ?? null, lang: p2?.lang ?? null, close: a.close(), line: a.language(S) };
  const weak = a.m(S, 'normalize', '--prompt', p2?.promptId ?? 'P-2', '--file', put('weak.md', STEER.weak), '--model', 'fixture'); const task2 = Object.values(a.graph().tasks).find((t) => t.reqIds.some((r) => a.graph().reqs[r]?.promptId === p2?.promptId))?.id;
  a.hook('PreToolUse', S, { tool_name: 'Agent', tool_use_id: 'u3', tool_input: { subagent_type: 'code-reviewer', description: 'check', prompt: `[ukit-task ${task2}] check src/invoice.js` } }); const w2 = a.hook('SubagentStart', S, { agent_type: 'code-reviewer', agent_id: 'a2' }).out;
  const first = a.records().find((r) => r.sha === p1.textSha256) ?? null; o.steer = { ...o.steer, storeExit: weak.exit, gaps: weak.out.split('\n').filter((l) => /source lines/.test(l)), originalWins: /original excerpt above wins/.test(w2), originalShown: w2.includes(STEER[lang].slice(5, -1)), stored: a.records().length, firstUntouched: (first?.bytes ?? null) === (rec?.bytes ?? null), originalUntouched: a.prompts()[0].textSha256 === p1.textSha256 };
  // 7. compaction, another session, update: the same selection from disk
  const compact = a.hook('SessionStart', S, { source: 'compact' }).out; const other = a.language('next-session'); const upd = a.timed('update', () => ukit(a.inst, ['install'])); const post = a.language('next-session');
  o.resume = { compact: /LANGUAGE:[^\n"\\]*/.exec(compact)?.[0] ?? null, other, updateExit: upd.exit, afterUpdate: post, sameRecord: (a.records().find((r) => r.sha === p1.textSha256)?.bytes ?? null) === (rec?.bytes ?? null), election: (await elect(a, ['w8']))[0].state };
  // 8. close, report, stop
  for (const ac of a.acsOf(p2?.promptId)) a.m(S, 'verify', ac, 'test', 'npm test', '--run', '--files', 'src/manday.js,src/payroll.js,src/invoice.js,tests/manday.test.js'); run();
  const report = (body) => { const r = a.m(S, 'reply-check', '--owner-report', '--literals', 'src/manday.js,npm test', '--file', put('report.md', body)); return { exit: r.exit, codes: [...r.out.matchAll(/owner report ([\w-]+):/g)].map((x) => x[1]) }; };
  o.close = a.close(); o.report = { vi: report(REPORT.vi), en: report(REPORT.en), alteredLiteral: report(REPORT.vi.replaceAll('src/manday.js', 'src/man-day.js')), release: report(`${REPORT.vi}\nĐã publish lên npm.`) };
  const review = a.sol('Is the finished work complete?'); o.finalReview = { exit: review.exit, diff: review.packet.includes('return hours / 8'), steering: review.packet.includes(STEER[lang].slice(5, -1)), original: review.packet.includes(MASTER[lang].split('\n')[1].slice(5, -1)), packetSha: sha(review.packet) };
  o.after = treeOf(a.root); o.recordsBeforeStop = a.records().map((r) => r.bytes); a.prompt(S, 'dừng lại'); o.stop = { denied: a.hook('PreToolUse', S, { tool_name: 'Bash', tool_input: { command: 'npm publish' } }).denied.length, guard: a.m(S, 'guard', 'npm publish').exit, sameRecords: JSON.stringify(a.records().map((r) => r.bytes)) === JSON.stringify(o.recordsBeforeStop), line: a.language(S) };
  o.ms = a.ms; return o;
}
const json0 = (t) => { try { return JSON.parse(t); } catch { return null; } };

/** Damaged or foreign state is not served; a changed setting after admission does not move the bound language. */
export async function driveRecovery(h) {
  const a = openArm(h, 'recovery'); a.prompt('owner', MASTER.vi); fs.mkdirSync(path.join(a.root, '.ukit/in'), { recursive: true }); fs.writeFileSync(path.join(a.root, '.ukit/in/e.md'), MASTER.english);
  const save = () => a.m('owner', 'normalize', '--prompt', 'P-1', '--file', '.ukit/in/e.md').exit; const o = { first: save() }; const f = path.join(a.dir(), 'normalized', `${a.prompts()[0].textSha256}.json`); const good = read(f);
  fs.writeFileSync(f, good.slice(0, 40)); o.truncated = { read: /no normalization stored/.test(a.m('owner', 'normalize', '--prompt', 'P-1').out), election: (await elect(a, ['r1', 'r2'])).map((r) => r.state).sort() }; a.m('r1', 'normalize', '--prompt', 'P-1', '--release'); a.m('r2', 'normalize', '--prompt', 'P-1', '--release'); o.repaired = { exit: save(), stored: a.records().length };
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(good), missionId: 'M-foreign' })); o.foreign = /no normalization stored/.test(a.m('owner', 'normalize', '--prompt', 'P-1').out); fs.writeFileSync(f, good);
  // another role adds evidence for one criterion; the owner's prompts, requirements and stored text stay as they were
  const canon = () => sha(JSON.stringify([a.prompts().map((p) => [p.promptId, p.textSha256, p.sessionKey]), a.graph().reqs, a.records().map((r) => r.bytes)])); const ac = a.acsOf('P-1')[0]; const held = canon();
  o.role = { exit: a.m('w1', 'verify', ac, 'test', 'npm test', '--run').exit, evidence: json0(a.m('owner', 'detail', ac).out)?.evidence?.map((e) => ({ ref: e.ref, exitCode: e.runBound?.exitCode ?? null, reqId: e.reqId })) ?? [], canonicalSame: canon() === held };
  const cf = path.join(a.root, '.ukit/storage/config.json'); const c = json(cf); const before = a.language('owner'); fs.writeFileSync(cf, JSON.stringify({ ...c, language: { ...c.language, delivery: 'en' } })); o.bound = { before, after: a.language('owner') };
  return o;
}

/** Real Claude Code session on one master, then a real Codex review of the finished project. */
export function liveArm(h, lang, { model = 'sonnet' } = {}) {
  const a = openArm(h, `live-${lang}`); const env = { ...a.inst.env }; for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live arm must not use the real HOME');
  const cj = path.join(env.HOME, '.claude.json'); const cc = json(cj) ?? {}; cc.projects = { ...cc.projects, [a.root]: { hasTrustDialogAccepted: true } }; fs.writeFileSync(cj, JSON.stringify(cc));
  const t0 = Date.now(); const r = spawnSync('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--model', model, '--max-turns', '60', '--permission-mode', 'acceptEdits', '--allowedTools', 'Bash,Read,Edit,Write,Grep,Glob,Skill,TodoWrite,Agent'], { cwd: a.root, env, encoding: 'utf8', timeout: 900_000, maxBuffer: 256 << 20, input: MASTER[lang] });
  const ev = r.stdout.split('\n').map(json0).filter(Boolean); const res = ev.findLast((e) => e.type === 'result'); const said = ev.filter((e) => e.type === 'assistant'); if (!res || !said.length) throw new Error(`live session did not run (exit ${r.status}): ${r.stderr.slice(-300)}`);
  const uses = said.flatMap((e) => e.message.content.filter((x) => x.type === 'tool_use')); const bash = uses.filter((u) => u.name === 'Bash').map((u) => u.input.command); const sid = res.session_id; const p1 = a.prompts()[0]; const clean = (s) => String(s).replaceAll(a.root, '<project>').replaceAll(h.work, '<work>');
  fs.mkdirSync(path.join(a.root, '.ukit/in'), { recursive: true }); fs.writeFileSync(path.join(a.root, '.ukit/in/final.md'), String(res.result)); fs.writeFileSync(path.join(a.root, 'tests/accept.test.js'), ACCEPT); const chk = a.m(sid, 'reply-check', '--owner-report', '--file', '.ukit/in/final.md');
  const accept = spawnSync(process.execPath, ['--test', 'tests/accept.test.js'], { timeout: 180_000, cwd: a.root, env: a.inst.env }).status; fs.rmSync(path.join(a.root, 'tests/accept.test.js')); const h2 = { ...a.inst.env, CLAUDE_CODE_SESSION_ID: sid, CODEX_HOME: process.env.CODEX_HOME ?? path.join(os.homedir(), '.codex') };
  const sol = spawnSync(process.execPath, ['.claude/ukit/runtime/sol-review.mjs', 'advise', '--session', sid, '--stage', 'review', '--question', 'Does the finished change meet every numbered requirement of the owner? Name any requirement that is not met.', '--json'], { cwd: a.root, env: h2, encoding: 'utf8', timeout: 600_000 });
  const out = { origin: 'live', host: `claude-code ${spawnSync('claude', ['--version'], { timeout: 180_000, encoding: 'utf8' }).stdout.trim()}`, models: [...new Set(said.map((e) => e.message.model))], exit: r.status, wallMs: Date.now() - t0, turns: res.num_turns, outputTokens: res.usage?.output_tokens ?? null, tools: uses.length, asked: uses.filter((u) => u.name === 'AskUserQuestion').length,
    admission: { lang: p1.lang, sha: p1.textSha256, verbatim: p1.text === MASTER[lang] }, normalizeStores: bash.filter((c) => /mission\s+(?:.*\s)?normalize\b.*--file/.test(c)).length, stored: a.records().length, language: a.language(sid), accept, untouched: ['src/payroll.js', 'src/invoice.js'].every((f) => sha(FILES[f]) === sha(fs.readFileSync(path.join(a.root, f)))),
    testRuns: bash.filter((c) => /npm (?:run )?test|node --test/.test(c)).map(clean), close: a.close(), final: clean(res.result), report: { exit: chk.exit, codes: [...chk.out.matchAll(/owner report ([\w-]+):/g)].map((x) => x[1]) }, review: { exit: sol.status, out: clean(`${sol.stdout}${sol.stderr}`).slice(0, 3000) } };
  drop(a.root); return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; }; const spec = opt('--spec'); const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-lang-')); const h = openLanguage({ spec: spec.endsWith('.tgz') ? path.resolve(spec) : spec, work });
  const rec = { kind: 'ukit-v5-20-language-journey-installed', version: h.inst.version, binSha256: sha(fs.readFileSync(h.inst.bin)), languageSha256: sha(fs.readFileSync(path.join(h.inst.project, '.claude/ukit/runtime/mission/language.mjs'))), hooksSha256: sha(fs.readFileSync(path.join(h.inst.project, '.claude/ukit/runtime/mission/hooks.mjs'))), recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version, standIns: { replay: 'English text is a fixture; Codex is a local recorder' }, expectedAt: fs.statSync(path.join(work, 'expected.json')).mtimeMs, startedAt: Date.now(), expected: EXPECTED };
  const save = () => { const s = `${JSON.stringify(rec, null, 1)}\n`.replaceAll(work, '<work>'); if (opt('--out')) fs.writeFileSync(opt('--out'), s); return s; };
  try { rec.replay = {}; for (const l of ['en', 'vi']) { rec.replay[l] = await driveArm(h, l); save(); } rec.recovery = await driveRecovery(h); save(); if (process.argv.includes('--live')) { rec.live = {}; for (const l of ['en', 'vi']) { rec.live[l] = liveArm(h, l); save(); } } const s = save(); if (!opt('--out')) console.log(s); } finally { if (!process.argv.includes('--keep')) drop(work); }
}
