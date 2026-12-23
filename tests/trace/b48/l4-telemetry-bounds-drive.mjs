// Real installed project whose telemetry sinks are filled, torn, swapped and pointed elsewhere, plus the retained receipts of
// commands that check them. Every write is made by the shipped CLI and hooks; the faults are ordinary file operations.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hook, mission, mkProject, mkWorld, planOf, prompt, readText, sha256, ukit, walk } from '../../../scripts/e2e/lib/update-world.mjs';

export const REPO = path.resolve(import.meta.dirname, '../../..');
const jsonl = (f) => readText(f).split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } });

export function drive() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-bnd-'))); const w = mkWorld(base, 'w'); const o = { w, base, close: () => fs.rmSync(base, { recursive: true, force: true }) };
  fs.mkdirSync(path.join(w.prefix, 'bin')); fs.writeFileSync(path.join(w.prefix, 'bin/ukit'), `#!/bin/sh\nexec "${process.execPath}" "${path.join(REPO, 'bin/ukit')}" "$@"\n`, { mode: 0o755 }); fs.mkdirSync(path.join(w.home, 'Documents'));
  const project = (name) => { const p = mkProject(w, name); ukit(w, p, ['install']); return p; };
  const p = project('app'); o.p = p; const T = 's-b'; const events = (q, re) => walk(path.join(q, '.ukit/storage/mission')).filter((f) => f.endsWith('events.jsonl')).flatMap(jsonl).filter((e) => e && re.test(e.kind));
  const read = (s, i) => hook(w, p, 'PostToolUse', 'Read', { session_id: s, tool_use_id: `r-${i}`, tool_input: { file_path: path.join(p, 'a.js') }, tool_response: { content: 'x' } });
  const latency = path.join(p, '.ukit/storage/cache/hook-latency'); const seg = path.join(p, '.ukit/storage/observability/segments'); const sizeOf = (s) => walk(latency).filter((f) => path.basename(f).startsWith(s)).reduce((n, f) => n + fs.statSync(f).size, 0);
  prompt(w, p, T, 'fix the totals bug in a.js');
  // 1. the live log under a small cap: every byte of the session on disk, current and rotated files together
  const cap = 8192; w.extra = { UKIT_HOOK_TELEMETRY_MAX_BYTES: String(cap) }; const sizes = []; for (let i = 0; i < 14; i += 1) { read('s-cap', i); sizes.push(sizeOf('s-cap')); } w.extra = {};
  o.cap = { cap, sizes, files: walk(latency).filter((f) => path.basename(f).startsWith('s-cap')).map((f) => path.basename(f)), lastRow: jsonl(path.join(latency, 's-cap.jsonl')).at(-1) };
  // 2. a torn last line in the log and in the store, then collect twice
  read('s-torn', 1); const torn = path.join(latency, 's-torn.jsonl'); const whole = jsonl(torn).length; fs.appendFileSync(torn, '{"session":"s-torn","hook":"half'); o.collect1 = ukit(w, p, ['telemetry', 'collect']); const active = path.join(seg, 'active.jsonl'); const recs = () => jsonl(active); const n1 = recs().length;
  o.collect2 = ukit(w, p, ['telemetry', 'collect']); o.torn = { whole, n1, n2: recs().length, broken: recs().filter((r) => !r).length, ids: new Set(recs().map((r) => r.record_id)).size };
  fs.appendFileSync(active, '{"record_type":"fact","semantic_na'); o.partial = JSON.parse(ukit(w, p, ['telemetry', 'digest', '--json']).stdout); o.collect3 = ukit(w, p, ['telemetry', 'collect']); o.afterPartial = JSON.parse(ukit(w, p, ['telemetry', 'digest', '--json']).stdout);
  // 3. receipts of real checks of the store, the support output and the publish gate
  const v = (...a) => mission(w, p, T, ['verify', 'AC-1', 'test', ...a, '--run']); o.receiptCmds = { collect: v('ukit', 'telemetry', 'collect'), export: v('ukit', 'telemetry', 'export-support'), guard: v('ukit', 'mission', 'guard', 'npm', 'publish') };
  const planFile = path.join(base, 'plan.json'); fs.writeFileSync(planFile, JSON.stringify({ objective: 'fix the totals', milestones: [{ id: 'M1', title: 'fix a.js' }] })); mission(w, p, T, ['plan', 'set', planFile]); o.receiptCmds.refusedGuard = v('ukit', 'mission', 'guard', 'npm', 'publish');
  o.receipts = events(p, /^verify\.run$/).map((e) => e.data); o.detail = JSON.parse(mission(w, p, T, ['detail', 'AC-1']).stdout);
  // 4. two projects: each writes only its own store and its own support directory
  const q = project('other'); const sup = path.join(w.home, 'Documents/UKit Support'); const snap = (d) => Object.fromEntries(walk(d).map((f) => [path.relative(d, f), sha256(fs.readFileSync(f))])); const own = fs.readdirSync(sup).filter((n) => n.startsWith('proj-')); const before = { app: snap(seg), bundle: snap(path.join(sup, own[0])) };
  prompt(w, q, 's-q', 'fix the invoice bug'); ukit(w, q, ['telemetry', 'collect']); o.otherExport = ukit(w, q, ['telemetry', 'export-support']); o.two = { own, dirs: fs.readdirSync(sup).filter((n) => n.startsWith('proj-')), before, after: { app: snap(seg), bundle: snap(path.join(sup, own[0])) } };
  // 5. a store and a support directory that point outside the project or the owner's documents
  const away = path.join(base, 'away'); fs.mkdirSync(away); const r = project('escape'); prompt(w, r, 's-e', 'fix a.js'); fs.mkdirSync(path.join(r, '.ukit/storage/observability'), { recursive: true }); fs.rmSync(path.join(r, '.ukit/storage/observability/segments'), { recursive: true, force: true }); fs.symlinkSync(away, path.join(r, '.ukit/storage/observability/segments'));
  o.escape = { collect: ukit(w, r, ['telemetry', 'collect']), away: fs.readdirSync(away), prompt: prompt(w, r, 's-e', 'continue with a.js') };
  const theirs = path.join(base, 'theirs'); fs.mkdirSync(theirs); fs.writeFileSync(path.join(theirs, 'manifest.json'), 'not ours'); fs.renameSync(sup, `${sup}.kept`); fs.symlinkSync(theirs, sup); o.escape.support = ukit(w, p, ['telemetry', 'export-support']); o.escape.theirs = fs.readdirSync(theirs).map((n) => readText(path.join(theirs, n))); fs.unlinkSync(sup); fs.renameSync(`${sup}.kept`, sup);
  // 6. a job whose result arrives while the store cannot be written
  hook(w, p, 'PreToolUse', 'Agent', { session_id: T, tool_use_id: 'tu', tool_input: { subagent_type: 'code-reviewer', description: 'check', prompt: 'review a.js' } }); hook(w, p, 'PostToolUse', 'Bash', { session_id: T, tool_use_id: 'toolu_bg', tool_input: { command: 'npm test', run_in_background: true }, tool_response: { stdout: '', stderr: '', backgroundTaskId: 'bg' } });
  mission(w, p, T, ['plan', 'milestone', 'M1', 'in_progress']); for (const d of [latency, seg]) fs.chmodSync(d, 0o555); for (const f of [...walk(latency), ...walk(seg)]) fs.chmodSync(f, 0o444);
  const logBefore = sizeOf(T); o.fail = { notice: prompt(w, p, T, '<task-notification>\n<task-id>bg</task-id>\n<tool-use-id>toolu_bg</tool-use-id>\n<status>completed</status>\n<summary>Background command "npm test" completed (exit code 0)</summary>\n</task-notification>'), collect: ukit(w, p, ['telemetry', 'collect']) }; o.fail.logGrew = sizeOf(T) - logBefore;
  for (const d of [latency, seg]) fs.chmodSync(d, 0o755); for (const f of [...walk(latency), ...walk(seg)]) fs.chmodSync(f, 0o644); o.fail.jobs = events(p, /^goal\.job/); o.fail.status = mission(w, p, T, ['job', 'status']).out; o.fail.next = planOf(w, p, T)?.nextStep;
  o.recovered = ukit(w, p, ['telemetry', 'collect']); o.final = { recs: recs(), raw: readText(active), digest: JSON.parse(ukit(w, p, ['telemetry', 'digest', '--json']).stdout).coverage };
  return o;
}
