#!/usr/bin/env node
// Repo-only observation harness (V5-10): what a check ran under and what a change takes away, on INSTALLED packages. The same
// prompts, checks and changes run on a published release and on the candidate, so "matches the baseline" is read off, not claimed.
// "replay": this script plays the agent; the hooks, the router, the Playbooks and the CLI are the installed ones, the checks really run.
//   node scripts/e2e/v5-governed-installed.mjs --base 5.2.83 --cand <tgz> [--out f.json]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, installSpec } from './v5-guard-installed.mjs';
import { clean, host, sibling, upgrade } from './v5-stop-journey-installed.mjs';
import { reviewer } from './v5-review-journey-installed.mjs';

const sha = (d) => crypto.createHash('sha256').update(d).digest('hex');
/** One prompt per task type; the same list runs on every version. */
export const CORPUS = [
  { id: 'bug', prompt: 'The export crashes with TypeError when the report is empty, please fix this bug' },
  { id: 'refactor', prompt: 'Refactor src/report.js to split the parsing helper out, keep behavior the same' },
  { id: 'review', prompt: 'Review the diff of src/report.js and list problems' },
  { id: 'feature', prompt: 'Add a CSV export option to src/report.js with tests' },
];
/** Real commands: a passing test, a failing test, a file whose only test is skipped, and a check that is not a test runner. */
export const CHECKS = { pass: 'node --test tests/pass.test.mjs', fail: 'node --test tests/fail.test.mjs', none: 'node --test tests/skipped.test.mjs', plain: 'node -e 0' };
const T = 'import test from "node:test";\nimport assert from "node:assert/strict";\n';
const FILES = { source: 'src/totals.js', settings: 'config/app.json', dependency: 'package-lock.json', other: 'src/csv.js' };
export const MASTER = '1. Fix the rounding bug in src/totals.js.\n2. Read the page size from config/app.json.\n3. Pin the csv dependency in package-lock.json.\n4. Add a CSV export button in src/csv.js.\n';
export const STEER = 'Also add a total row to src/csv.js.';

const at = (inst) => ({ ...inst, env: { ...inst.env, CLAUDECODE: '1', UKIT_HOST: 'claude-code' } });
const put = (inst, rel, text) => { const f = path.join(inst.project, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const verdict = (h) => { const r = h.m('close-check'); return { exit: r.exit, verdict: /close-check: ([\w-]+)/.exec(r.out)?.[1] ?? null, open: [...r.out.matchAll(/^\[UKit\] {3}- (R-\d+): (.*)$/gm)].map((x) => [x[1], x[2]]) }; };

/** Task type, Playbook and policy chosen for each prompt, and how each real check ends under it. */
export function driveRoutes(inst0) {
  const inst = at(inst0); const h = host(inst); const rows = {};
  put(inst, 'tests/pass.test.mjs', `${T}test("adds", () => assert.equal(1 + 1, 2));\n`); put(inst, 'tests/fail.test.mjs', `${T}test("adds", () => assert.equal(1 + 1, 3));\n`); put(inst, 'tests/skipped.test.mjs', `${T}test("later", { skip: true }, () => {});\n`);
  put(inst, 'src/report.js', 'export const report = (r) => r.rows.length;\n'); git(inst, 'add', 'src', 'tests'); git(inst, 'commit', '-qm', 'files');
  for (const { id, prompt } of CORPUS) {
    h.say(prompt); const dir = path.join(h.storage, 'cache/route-state'); const s = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('owner-1'))), 'utf8')).routeSummary;
    rows[id] = { route: { taskType: s.executionContract?.taskKind ?? null, mode: s.executionMode, policy: s.executionContract?.verificationPolicy ?? null, playbook: s.playbookId ?? null }, checks: {} };
    for (const [name, cmd] of Object.entries(CHECKS)) { const real = spawnSync(cmd, { shell: true, cwd: inst.project, env: inst.env, encoding: 'utf8', timeout: 120_000 }).status; const r = h.m('verify', 'all', 'test', cmd, '--run'); const e = h.kinds('verify.run').at(-1)?.data ?? {}; rows[id].checks[name] = { real, exit: r.exit, status: e.status ?? null, observed: e.observed?.exitCode ?? null, ...(e.reason ? { reason: e.reason } : {}), ...(e.governing ? { governing: e.governing } : {}) }; }
  }
  return rows;
}

/** The check a Playbook asks for, really run by the agent: before the edit it fails, after it the same command passes. */
export function drivePlaybook(inst0) {
  const inst = at(inst0); const h = host(inst); const P = inst.project; const S = 'owner-1'; const cmd = 'npm test'; let n = 0;
  put(inst, 'package.json', '{"name":"playbook-task","version":"1.0.0","type":"module","scripts":{"test":"node --test tests/report.test.mjs"}}\n'); const broken = 'export const report = (r) => r.rows.length;\n';
  put(inst, 'src/report.js', broken); put(inst, 'tests/report.test.mjs', `${T}import { report } from "../src/report.js";\ntest("empty report", () => assert.equal(report(null), 0));\n`); git(inst, 'add', 'src', 'tests', 'package.json'); git(inst, 'commit', '-qm', 'files');
  const said = h.say(CORPUS[0].prompt); const told = clean(inst, said.raw); const file = path.join(inst.home, '.ukit/playbooks/bug-fix.md'); const steps = fs.readFileSync(file, 'utf8').split('\n').filter((l) => /^\d+\./.test(l));
  const run = () => { n += 1; const r = spawnSync(cmd, { shell: true, cwd: P, env: inst.env, encoding: 'utf8', timeout: 120_000 }); const payload = { tool_use_id: `b${n}`, tool_input: { command: cmd } }; h.hook('PreToolUse', 'Bash', payload);
    if (r.status === 0) h.hook('PostToolUse', 'Bash', { ...payload, tool_response: { stdout: r.stdout, stderr: r.stderr, interrupted: false } }); else h.hook('PostToolUseFailure', 'Bash', { ...payload, error: `Exit code ${r.status}\n${r.stdout}${r.stderr}` }); return r.status; };
  const ledger = () => JSON.parse(fs.readFileSync(path.join(h.storage, 'cache/exec-ledger', `${S}.json`), 'utf8')).receipts.filter((r) => String(r.command ?? r.cmd ?? '').includes(cmd)).map((r) => ({ success: r.success, exitCode: r.exitCode ?? null }));
  const out = { playbook: /Playbook: ([\w-]+)/.exec(told)?.[1] ?? null, steps: steps.map((l) => l.slice(0, 200)), command: cmd };
  out.before = run(); out.ledgerBefore = ledger();
  const fixed = 'export const report = (r) => r?.rows?.length ?? 0;\n'; const edit = { tool_use_id: 'e1', tool_input: { file_path: path.join(P, 'src/report.js'), old_string: broken, new_string: fixed } };
  h.hook('PreToolUse', 'Edit', edit); put(inst, 'src/report.js', fixed); h.hook('PostToolUse', 'Edit', { ...edit, tool_response: { success: true } });
  const stop = () => { const r = h.stop(); return clean(inst, [...r.blocked, ...r.notices].join('\n')); };
  out.stopUnchecked = stop(); out.after = run(); out.ledgerAfter = ledger(); out.stopChecked = stop(); return out;
}

/** What each kind of change takes away from four proven requirements. */
export function driveDrift(inst0) {
  const inst = at(inst0); const h = host(inst); const rows = {};
  put(inst, '.gitignore', '.ukit\n.claude\n.cache\n'); for (const f of Object.values(FILES)) put(inst, f, `${f}\n`); git(inst, 'add', '.gitignore', ...Object.values(FILES)); git(inst, 'commit', '-qm', 'files'); h.say(MASTER);
  Object.values(FILES).forEach((f, i) => h.m('verify', `AC-${i + 1}`, 'test', 'node -e 0', '--run', '--files', f)); rows.proven = verdict(h);
  Object.entries(FILES).forEach(([kind, f], i) => { put(inst, f, 'changed\n'); rows[kind] = verdict(h); h.m('verify', `AC-${i + 1}`, 'test', 'node -e 0', '--run', '--files', f); rows[`${kind}-again`] = verdict(h); });
  git(inst, 'commit', '-qam', 'same content, new commit'); rows.commit = verdict(h);
  h.m('verify', 'AC-1', 'test', 'node -e 0', '--run'); put(inst, 'src/unrelated.js', 'x\n'); rows.dirty = verdict(h);
  return rows;
}

/** A master, steering and a proof made on the published release, judged by the candidate after a normal update. */
export function driveEarlierData(old0, spec) {
  let inst = at(old0); let h = host(inst); put(inst, '.gitignore', '.ukit\n.claude\n.cache\n'); for (const f of Object.values(FILES)) put(inst, f, `${f}\n`); git(inst, 'add', '.gitignore', ...Object.values(FILES)); git(inst, 'commit', '-qm', 'files');
  h.say(MASTER); h.say(STEER); h.m('verify', 'AC-2', 'test', 'node -e 0', '--run', '--files', FILES.settings);
  const view = () => { const id = JSON.parse(fs.readFileSync(path.join(h.storage, 'mission/active.json'), 'utf8')).sessions['owner-1'].missionId; const g = JSON.parse(fs.readFileSync(path.join(h.storage, 'mission', id, 'graph.json'), 'utf8')); const p = (n) => { const r = h.m('detail', n).out; return { master: r.includes('Pin the csv dependency'), steer: r.includes('total row') }; };
    return { mission: id, requirements: Object.values((g.state ?? g).reqs).map((r) => [r.id, r.promptId, r.text]), first: p('P-1'), second: p('P-2'), close: verdict(h), publish: h.m('guard', 'npm publish').exit }; };
  const before = view(); inst = at(upgrade(inst, spec)); h = host(inst); h.hook('SessionStart', null, { source: 'startup' }); const after = view();
  put(inst, FILES.settings, 'changed\n'); const drifted = verdict(h); h.m('verify', 'all', 'test', 'node -e 0', '--run'); return { from: old0.version, to: inst.version, before, after, drifted, closed: verdict(h) };
}

// V5-07: a review made on the earlier release is still this task's review after the update.
export function driveEarlierReview(old0, spec) {
  const S = 'owner-1'; const rv = reviewer(old0); const own = { PATH: `${rv.dir}${path.delimiter}${old0.env.PATH}`, STANDIN_DIR: rv.dir, CLAUDECODE: '1', UKIT_HOST: 'claude-code', CLAUDE_CODE_SESSION_ID: S };
  let inst = at(old0); inst.env = { ...inst.env, ...own }; let h = host(inst, S); const P = inst.project;
  const run = (args, sid = S) => { const n = rv.calls(); const r = spawnSync(process.execPath, [path.join(P, '.claude/ukit/runtime/sol-review.mjs'), ...args, '--session', sid], { cwd: P, env: { ...inst.env, CLAUDE_PROJECT_DIR: P, CLAUDE_CODE_SESSION_ID: sid }, encoding: 'utf8', timeout: 180_000 }); let o; try { o = JSON.parse(r.stdout); } catch { o = { status: 'unparsed', text: clean(inst, r.stdout + r.stderr) }; } return { ...o, exit: r.status, reviewerCalls: rv.calls() - n }; };
  const seen = () => { const s = run(['status']); const t = s.timing || {}; return { state: s.reviewer?.state ?? null, rounds: (t.rounds || []).map((r) => [r.phase, r.ms ?? r.durationMs ?? null]), task: s.activeTaskId ?? null }; };
  const short = (r) => ({ status: r.status, verdict: r.verdict ?? null, ids: (r.findings || []).map((f) => f.id), exit: r.exit, reviewerCalls: r.reviewerCalls, ...(r.reason ? { reason: clean(inst, r.reason).slice(0, 160) } : {}) });
  const slash = '/ukit:sol-review Fix the rounding bug in src/totals.js'; h.hook('SessionStart', null, { source: 'startup' }); h.hook('UserPromptExpansion', null, { expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: 'Fix the rounding bug in src/totals.js', prompt: slash }); h.say(slash);
  put(inst, 'src/totals.js', 'export const total = (v) => Math.round(v);\n'); rv.answer('CẦN SỬA', [{ ref: 'new', status: 'open', severity: 'major', blocking: true, root_cause: 'cents are lost', issue: 'total(1.25) returns 1', evidence: 'src/totals.js line 1', new_evidence: '', verify: 'call total(1.25)' }]);
  const first = short(run(['final'])); const before = seen(); inst = at(upgrade(inst, spec)); inst.env = { ...inst.env, ...own }; h = host(inst, S); h.hook('SessionStart', null, { source: 'resume' }); const after = seen();
  const asked = short(run(['final'])); put(inst, 'src/totals.js', 'export const total = (v) => Math.round(v * 100) / 100;\n'); put(inst, '.ukit/in/counter.json', JSON.stringify([{ id: first.ids[0], decision: 'ALREADY_RESOLVED', evidence: 'src/totals.js keeps the cents: total(1.25) is 1.25', action: 'fixed' }]));
  rv.answer('ĐẠT', [{ ref: first.ids[0], status: 'closed', severity: 'major', blocking: true, root_cause: 'cents are lost', issue: 'total(1.25) returns 1', evidence: 'fixed', new_evidence: '', verify: '' }]);
  const follow = short(run(['final', '--counter-file', path.join(P, '.ukit/in/counter.json')])); const repeat = short(run(['final'])); const n = rv.calls(); const other = host(inst, 'owner-2'); other.say('Fix the typo "teh" in README.md'); put(inst, 'README.md', '# the demo\n'); other.stop();
  return { from: old0.version, to: inst.version, first, before, after, asked, follow, repeat, end: seen(), small: { reviewerCalls: rv.calls() - n, activated: fs.existsSync(path.join(h.storage, 'sol-review/owner-2.json')) } };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opt = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; }; if (!opt('--base') || !opt('--cand')) throw new Error('--base <version> and --cand <tgz | version> are required');
  const spec = (s) => (s.endsWith('.tgz') ? path.resolve(s) : `@ngockhoale/ukit@${s}`); const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-gov-'));
  try {
    const rec = { kind: 'ukit-v5-10-governed-installed', recordedAt: new Date().toISOString().slice(0, 10), mode: 'replay', platform: `${process.platform}-${process.arch}`, node: process.version, corpus: CORPUS, checks: CHECKS, versions: {} };
    for (const side of ['base', 'cand']) {
      const inst = installSpec({ spec: spec(opt(`--${side}`)), work: path.join(dir, side) });
      rec.versions[side] = { version: inst.version, runtimeSha256: sha(fs.readFileSync(path.join(inst.project, '.claude/ukit/runtime/mission/closure.mjs'))), routes: driveRoutes(inst), playbook: drivePlaybook(sibling(inst, 'playbook-task')), drift: driveDrift(sibling(inst, 'drift-task')) };
      if (side === 'base') rec.earlierData = driveEarlierData(sibling(inst, 'earlier-task'), spec(opt('--cand')));
      if (side === 'cand') rec.earlierReview = driveEarlierReview(installSpec({ spec: spec(opt('--base')), work: path.join(dir, 'review') }), spec(opt('--cand')));
    }
    const text = `${JSON.stringify(rec, null, 1).replaceAll(dir, '<work>')}\n`; if (opt('--out')) fs.writeFileSync(opt('--out'), text); else console.log(text);
  } finally { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); }
}
