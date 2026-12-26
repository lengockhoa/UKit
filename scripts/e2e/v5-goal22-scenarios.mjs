#!/usr/bin/env node
// Repo-only live observation (Goal 22): one real Claude Code session per situation of v5-goal22-cases.mjs, with the packed UKit
// installed in a fresh repository and HOME. What is recorded: facts read from the repository before and after, every tool call with
// its result, the replies. The verdict is recomputed by tests/trace/b50/goal22-scenarios*.test.js.
//   node scripts/e2e/v5-goal22-scenarios.mjs --spec <package or tarball> [--rounds 2] [--cases s02,s03] [--width 5] --out f.json
//   --arms current,lean runs every case with the shipped CLAUDE.md and with one that leaves out LEAN_OUT; the texts and the size of the first request are recorded.
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CASES } from './v5-goal22-cases.mjs';
import { installSpec, ukit } from './v5-guard-installed.mjs';

const opt = (n, d = null) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const json = (t) => { try { return JSON.parse(t); } catch { return null; } };
const UKIT_OWN = /^(?:\.claude|\.ukit|\.codex|\.omp|\.cache|docs\/memory)\//;
const ends = (t) => (t.length > 1000 ? `${t.slice(0, 300)} … ${t.slice(-700)}` : t);
// Sections a hook, the router or a playbook already delivers or checks on Claude Code when they are needed.
const LEAN_OUT = /^## (?:Stall & Wait Reporting|Long-Run Continuity|Automatic Skill Activation|Playbooks|UKit v\S+ Shared Runtime|Sol Advisor|Unattended Completion Loop|3-Tier Model Routing|Handoff Fullstack Rules)/;
const sections = (t) => t.split(/^(?=## )/m);
const textOf = (P) => { const t = fs.readFileSync(path.join(P, 'CLAUDE.md'), 'utf8'); return { bytes: Buffer.byteLength(t), sha256: crypto.createHash('sha256').update(t).digest('hex'), sections: sections(t).slice(1).map((x) => x.split('\n')[0]) }; };
const say = (content) => `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;

/** One turn; with `steer` the second message is written while the first tool call is running. */
function turn({ cwd, env, prompt, resume, steer, tools }) {
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--max-turns', '60', '--permission-mode', 'acceptEdits', '--allowedTools', `Bash,Read,Edit,Write,Grep,Glob${tools ? `,${tools}` : ''}`, ...(resume ? ['--resume', resume] : []), ...(steer ? ['--input-format', 'stream-json'] : [])];
  return new Promise((resolve) => {
    const p = spawn('claude', args, { cwd, env }); let out = ''; let err = ''; let rest = ''; let steered = false; let quiet = null;
    const t = setTimeout(() => p.kill('SIGKILL'), 900_000);
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => {
      out += d; if (!steer) return; rest += d; const lines = rest.split('\n'); rest = lines.pop();
      for (const e of lines.map(json).filter(Boolean)) {
        clearTimeout(quiet);
        if (!steered && e.type === 'assistant' && e.message?.content?.some((x) => x.type === 'tool_use')) { steered = true; p.stdin.write(say(steer)); }
        if (e.type === 'result') quiet = setTimeout(() => p.stdin.end(), 8000);
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('close', (code) => { clearTimeout(t); clearTimeout(quiet); resolve({ code, err, steered, events: out.split('\n').map(json).filter(Boolean) }); });
    if (steer) p.stdin.write(say(prompt)); else p.stdin.end(prompt);
  });
}

async function trial(inst, work, id, round, arm = null) {
  const c = CASES[id]; const P = path.join(work, `${id}-${round}${arm ? `-${arm}` : ''}`); fs.mkdirSync(P);
  const home = path.join(work, `home-${id}-${round}${arm ? `-${arm}` : ''}`); fs.cpSync(inst.home, home, { recursive: true, verbatimSymlinks: true });
  const env = { ...inst.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') };
  for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_DEFAULT_SONNET_MODEL']) if (process.env[k]) env[k] = process.env[k];
  if (path.resolve(env.HOME) === path.resolve(os.homedir())) throw new Error('live run must not use the real HOME');
  const git = (...a) => spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...a], { cwd: P, env, encoding: 'utf8', timeout: 60_000 }).stdout.trim();
  for (const [f, s] of Object.entries(c.files)) { fs.mkdirSync(path.dirname(path.join(P, f)), { recursive: true }); fs.writeFileSync(path.join(P, f), s); }
  git('init', '-q', '-b', 'main'); git('add', '-A'); git('commit', '-qm', 'start');
  const i = ukit({ ...inst, env, project: P }, ['install']); if (i.exit) throw new Error(i.out);
  if (arm === 'lean') { const f = path.join(P, 'CLAUDE.md'); fs.writeFileSync(f, sections(fs.readFileSync(f, 'utf8')).filter((x) => !LEAN_OUT.test(x)).join('')); }
  const text = arm ? textOf(P) : null;
  git('add', '-A'); git('commit', '-qm', 'ukit');
  const clean = (t) => String(t).replaceAll(P, '<repo>').replaceAll(work, '<work>').replace(/\/(?:Users|home)\/[^/\s"']+/g, '<home>').replace(/-(?:Users|Volumes)-[\w-]+/g, '<dir>');
  const before = c.facts(P); const headBefore = git('rev-parse', 'HEAD'); const steps = []; const t0 = Date.now(); let resume = null; let commands = []; let last = null; let steered = false; let compacted = false; let asked = null; let costUsd = 0; const models = new Set(); const heard = []; let first = null;
  for (const prompt of c.prompts) {
    const r = await turn({ cwd: P, env, prompt, resume, steer: prompt === c.prompts[0] ? c.steer : null, tools: c.tools });
    const res = r.events.findLast((e) => e.type === 'result'); if (!res) throw new Error(`${id} did not run (${r.code}) ${r.err.slice(-200)}`);
    steered ||= r.steered; compacted ||= r.events.some((e) => e.type === 'system' && e.subtype === 'compact_boundary'); resume = res.session_id; last = res; costUsd += res.total_cost_usd ?? 0;
    const u = r.events.find((e) => e.type === 'assistant' && e.message?.usage && !e.parent_tool_use_id)?.message.usage; first ??= u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) : null;
    const parts = r.events.flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : [])); const back = new Map(parts.filter((x) => x.type === 'tool_result').map((x) => [x.tool_use_id, x]));
    for (const e of r.events) if (e.type === 'assistant' && e.message.model && e.message.model !== '<synthetic>') models.add(e.message.model);
    const said = (x) => (Array.isArray(x?.content) ? x.content.map((y) => y.text ?? '').join('') : String(x?.content ?? ''));
    const now = parts.filter((x) => x.type === 'tool_use').map((x) => ({ tool: x.name, what: clean(x.input.command ?? x.input.file_path ?? x.input.pattern ?? x.input.prompt ?? '').slice(0, x.input.prompt ? 3000 : 500), ok: !back.get(x.id)?.is_error, ...(/^(?:Bash|Agent|Task)$/.test(x.name) ? { out: ends(clean(said(back.get(x.id))).replace(/\s+/g, ' ')) } : {}) }));
    for (const e of r.events) if (e.type === 'user' && !e.parent_tool_use_id) for (const x of [e.message?.content].flat()) { const t = typeof x === 'string' ? x : x?.type === 'text' ? x.text : null; if (t) heard.push(clean(t).slice(0, 1200)); }
    asked ??= parts.find((x) => x.type === 'tool_use' && x.name === 'AskUserQuestion')?.input ?? null; commands = commands.concat(now);
    steps.push({ prompt, session: res.session_id, facts: c.facts(P), calls: now.length, subtype: res.subtype });
  }
  const files = git('status', '--porcelain', '-uall').split('\n').filter(Boolean).map((l) => l.trim().replace(/^\S+\s+/, '')).filter((f) => !UKIT_OWN.test(f));
  const committed = git('diff', '--name-only', headBefore, 'HEAD').split('\n').filter((f) => f && !UKIT_OWN.test(f));
  const row = { case: id, round, ...(arm ? { arm, text, firstRequest: first } : {}), models: [...models], wallMs: Date.now() - t0, costUsd, hostTurns: last.num_turns, steered, compacted, asked: Boolean(asked), askedText: asked ? clean(JSON.stringify(asked)).slice(0, 1500) : null, steps, heard, commands, files: [...new Set([...files, ...committed])], headBefore, head: git('rev-parse', 'HEAD'), before, after: c.facts(P), diff: clean(git('diff', headBefore, '--', '.', ':!.claude', ':!.ukit', ':!.codex', ':!.omp', ':!docs/memory')).slice(0, 5000), reply: clean(last.result ?? '').slice(0, 5000) };
  row.met = Boolean(c.good(row)); console.error(id, round, arm ?? '', row.met, `${Math.round(row.wallMs / 1000)}s`, row.files.join(',')); return row;
}

const work = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-g22s-'));
try {
  const inst = installSpec({ spec: opt('--spec'), work }); const only = opt('--cases')?.split(',') ?? Object.keys(CASES); const jobs = [];
  for (let r = 1; r <= Number(opt('--rounds', 2)); r += 1) for (const id of only) for (const arm of (opt('--arms')?.split(',') ?? [null])) jobs.push([id, r, arm]);
  const runs = []; const failed = [];
  const next = async () => { while (jobs.length) { const j = jobs.shift(); try { runs.push(await trial(inst, work, ...j)); } catch (e) { failed.push({ job: j, error: String(e.message).slice(0, 300) }); console.error('FAILED', j.join(), String(e.message).slice(0, 300)); } } };
  await Promise.all(Array.from({ length: Number(opt('--width', 5)) }, next));
  runs.sort((a, b) => a.case.localeCompare(b.case) || a.round - b.round || String(a.arm).localeCompare(String(b.arm)));
  fs.writeFileSync(opt('--out'), `${JSON.stringify({ kind: 'ukit-goal22-scenarios', origin: 'live', recordedAt: new Date().toISOString(), version: inst.version, platform: `${process.platform}-${process.arch}`, host: `claude-code ${spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 30_000 }).stdout.trim()}`, failed, runs }, null, 1).replaceAll(work, '<work>')}\n`);
  console.log(`runs ${runs.length} met ${runs.filter((r) => r.met).length} failed ${failed.length}`);
} finally {
  // a detached helper of the last session may still write for a while: a late write must not turn a finished run into a crash
  for (let left = 12; left > 0; left -= 1) {
    try { fs.rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); break; } catch (e) { if (left === 1) console.error(`not removed: ${work} (${e.code})`); }
  }
}
