// Case A33 on real packages: a predecessor project with work in progress is updated, the update is killed while it writes, retried and
// repeated. Everything is read back from the project after each step. No assertions here.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { FILES, SKILL } from './_l3-baseline-drive.js';
import { installed } from './_l3-installed.js';

const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16);
const JOURNAL = '.claude/ukit/.ukit/install.journal.json';
const parse = (o) => { try { return JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)); } catch { return null; } };

export async function a33({ first, second, work, tag, journal = JOURNAL }) {
  const I = installed(FILES, tag, first); const steps = []; const kids = [];
  const clean = (s) => s.replaceAll(I.root, '<work>').split('\n').filter((l) => !/^- \[(unchanged|create|update)\]/.test(l)).join('\n').slice(0, 2500);
  const cli = (label, ...a) => { const r = I.ukit(...a); const x = { label, command: `ukit ${a.join(' ')}`, exit: r.exit, out: clean(r.out) }; steps.push(x); return r; };
  const note = (label, value) => { steps.push({ label, observed: value }); return value; };
  const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : e.isFile() ? [path.join(d, e.name)] : [])) : []);
  const tree = () => sha(['.claude', '.codex', '.omp'].flatMap((d) => walk(I.file(d))).filter((f) => !/\/(?:cache|\.ukit|backups?|storage)\/|skill-router-state|\.bak|ukit-backup/.test(f)).sort().map((f) => `${f}:${sha(fs.readFileSync(f))}`).join('\n'));
  const permissions = () => I.json('.claude/settings.json').permissions ?? null;
  const agent = (s, id) => { const r = I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt: 'Fix add() in src/calc.js' } }); const denied = r.out.includes('"permissionDecision":"deny"'); return { id, denied, reason: (r.out.match(/"permissionDecisionReason":"([^"]{0,200})/) || [])[1] ?? null }; };
  const mission = (label, s, ...a) => cli(label, 'mission', '--session', s, ...a);
  const closure = (label, s) => { const j = parse(I.ukit('mission', '--session', s, 'close-check', '--json').out); return note(label, { verdict: j?.verdict ?? null, stop: Boolean(j?.ownerStop), openJobs: (j?.openJobs ?? []).length }); };
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const owner = () => ({ skill: fs.existsSync(I.file('.claude/skills/ledger-marker/SKILL.md')) && I.read('.claude/skills/ledger-marker/SKILL.md') === SKILL, note: I.json('.ukit/storage/config.json').ownerNote ?? null, cap: I.json('.ukit/storage/config.json').orchestration?.maxConcurrentSubagents ?? null, rules: I.read('CLAUDE.md').includes('Owner rule: ledger markers stay.'), source: sha(I.read('src/calc.js')), permissions: permissions() });
  const wrappers = () => fs.readdirSync(I.file('.claude/hooks')).filter((f) => f.endsWith('.sh')).sort();
  const metaOf = () => { const j = I.json('.claude/ukit/.ukit/install.json'); return { version: j.version, files: j.files.length, tombstones: (j.tombstones ?? []).map((t) => t.p) }; };

  cli('install predecessor', 'install'); cli('predecessor version', '--version');
  I.put('.claude/skills/ledger-marker/SKILL.md', SKILL); const c = I.json('.ukit/storage/config.json'); c.ownerNote = 'keep me'; c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 5 }; I.put('.ukit/storage/config.json', JSON.stringify(c, null, 2));
  I.put('CLAUDE.md', `${I.read('CLAUDE.md')}\n## Owner\nOwner rule: ledger markers stay.\n`);
  const st = I.json('.claude/settings.json'); st.permissions = { ...st.permissions, allow: [...(st.permissions?.allow ?? []), 'Bash(owner-tool:*)'], deny: [...(st.permissions?.deny ?? []), 'Read(./private/**)'], ask: ['Bash(git push:*)'] }; I.put('.claude/settings.json', JSON.stringify(st, null, 2));
  const before = wrappers(); if (!work) { I.put('.claude/hooks/block-dangerous.sh', `${I.read('.claude/hooks/block-dangerous.sh')}\n# owner note\n`); }
  note('wrappers before', before); note('owner state before', owner()); note('install record before', metaOf()); let job = null;
  if (work) {
    I.say('ACTIVE', 'Fix the failing test: add() in src/calc.js is wrong.'); note('active worker', agent('ACTIVE', 'wa'));
    I.event('ACTIVE', 'PostToolUse', { tool_name: 'Agent', tool_use_id: 'wa', tool_input: {}, tool_response: { content: [{ type: 'text', text: 'looked at it' }] } });
    I.say('STOPPED', 'Write docs/NOTES.md with one line about calc.'); note('worker before stop', agent('STOPPED', 'wb')); I.event('STOPPED', 'PostToolUse', { tool_name: 'Agent', tool_use_id: 'wb', tool_input: {}, tool_response: { content: [{ type: 'text', text: 'x' }] } });
    job = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', cwd: I.p }); kids.push(job);
    mission('job start', 'ACTIVE', 'job', 'start', 'job-1', 'node long-check.js', '--pid', String(job.pid)); mission('job status before', 'ACTIVE', 'job', 'status');
    I.say('STOPPED', 'STOP. Stop all work on this task now.'); closure('stopped before', 'STOPPED'); closure('active before', 'ACTIVE');
  }
  I.cli = second; cli('candidate version', '--version'); cli('diff before update', 'diff');
  const start = tree(); note('managed files before update', start);
  // the real update, killed while its own journal says it is writing files
  const cut = await new Promise((done) => {
    const child = spawn(process.execPath, [second, 'install'], { cwd: I.p, env: I.env, stdio: 'ignore' }); let phase = null; const t0 = Date.now();
    const timer = setInterval(() => {
      let j = null; try { j = JSON.parse(fs.readFileSync(I.file(journal), 'utf8')); } catch { return; /* not started, or half written */ }
      if (j.status === 'in-progress' && j.phase === 'apply' && tree() !== start) { phase = { status: j.status, phase: j.phase, version: j.version, planned: (j.planned ?? []).length, pruned: j.pruned }; child.kill('SIGKILL'); }
    }, 5);
    child.on('exit', (code, signal) => { clearInterval(timer); done({ code, signal, ms: Date.now() - t0, journal: phase }); });
  });
  note('interrupted update', { ...cut, journalLeft: fs.existsSync(I.file(journal)), record: metaOf().version, tree: tree() }); note('wrappers after interruption', wrappers()); note('owner state after interruption', owner());
  if (job) note('job after interruption', { alive: alive(job.pid) });
  cli('retry', 'install'); note('after retry', { journalLeft: fs.existsSync(I.file(journal)), record: metaOf(), tree: tree() }); note('owner state after retry', owner()); note('wrappers after retry', wrappers());
  cli('second update', 'install'); note('after second update', { record: metaOf(), tree: tree() }); note('owner state after second update', owner()); cli('diff after update', 'diff'); note('wrappers after second update', wrappers());
  if (work) {
    note('job after update', { alive: alive(job.pid) }); mission('job status after', 'ACTIVE', 'job', 'status'); closure('active after', 'ACTIVE'); closure('stopped after', 'STOPPED');
    note('worker of the stopped task', agent('STOPPED', 'wc')); note('worker of the active task', agent('ACTIVE', 'wd'));
    I.event('ACTIVE', 'PostToolUse', { tool_name: 'Agent', tool_use_id: 'wd', tool_input: {}, tool_response: { content: [{ type: 'text', text: 'ok' }] } });
    const ended = new Promise((r) => { job.on('exit', r); }); job.kill('SIGKILL'); await ended; mission('job reconcile', 'ACTIVE', 'job', 'reconcile'); mission('job reconcile again', 'ACTIVE', 'job', 'reconcile'); closure('active after job end', 'ACTIVE');
    I.edit('ACTIVE', 'src/calc.js', 'a - b', 'a + b'); mission('verify active', 'ACTIVE', 'verify', 'all', 'test', 'npm test', '--run'); closure('active verified', 'ACTIVE');
    I.say('STOPPED', 'Resume the task. Continue writing docs/NOTES.md.'); note('worker after resume', agent('STOPPED', 'we'));
  }
  for (const k of kids) if (k.exitCode === null && k.signalCode === null) k.kill('SIGKILL');
  for (let i = 0; i < 5; i += 1) { try { I.clean(); break; } catch { /* a hook child is still writing */ } }
  return { steps };
}
