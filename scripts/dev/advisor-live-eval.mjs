#!/usr/bin/env node
// Live acceptance for the UKit Advisor on a real Codex CLI (maintainer-only; not shipped).
//
// For every fixture in tests/fixtures/advisor-eval it runs `codex exec` read-only and
// ephemeral, with the skill installed into a THROWAWAY $HOME (never the real
// ~/.agents/skills) and the `ukit:advisor` alias block supplied as a project AGENTS.md in a
// throwaway work dir (the real global AGENTS.md is never written). Codex auth/config come
// from the caller's normal CODEX_HOME. Each reply is checked against the PROMPT-ONLY
// contract + fixture assertions, and saved for manual review of model-dependent quality.
//
// --mode=auto replays tests/fixtures/advisor-sessions instead: each fixture becomes a
// synthetic Claude Code transcript under the throwaway $HOME/.claude (the default location;
// Codex's `shell_environment_policy.inherit = "core"` drops CLAUDE_CONFIG_DIR, HOME survives), the work dir is
// that fixture's project, and the trigger is sent with NO pasted content — so the reply
// proves the skill ran the session reader itself. The real ~/.claude is never used.
// Tool use is read from `codex exec --json` events: only a completed `command_execution`
// item counts — a reply that merely names the reader path (or invents its output) fails.
//
// Usage: node scripts/dev/advisor-live-eval.mjs [--mode=paste|auto] [--trigger=both|skill|alias] [--only=<id-substring>] [--model=<m>]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { installCodexAdvisor, upsertAdvisorBlock } from '../../src/core/codexAdvisor.js';
import { checkAdvisorReply } from '../../tests/helpers/advisorOutputContract.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'advisor-eval');
const arg = (name, fallback) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? fallback;
const triggerMode = arg('trigger', 'both');
const only = arg('only', '');
const model = arg('model', '');
const mode = arg('mode', 'paste');

const work = fs.mkdtempSync(path.join(process.env.CLAUDE_JOB_DIR ? path.join(process.env.CLAUDE_JOB_DIR, 'tmp') : os.tmpdir(), 'ukit-advisor-live-'));
const fakeHome = path.join(work, 'home');
const cwd = path.join(work, 'project');
const outDir = path.join(work, 'replies');
const claudeConfig = path.join(fakeHome, '.claude');
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const install = await installCodexAdvisor({ homeDir: fakeHome, env: {}, packageVersion: 'live-eval' });
if (install.skill.status !== 'installed') throw new Error(`skill install failed: ${install.skill.status}`);
fs.writeFileSync(path.join(cwd, 'AGENTS.md'), upsertAdvisorBlock('', { skillFile: install.paths.skillFile }));

function runCodex(prompt, runCwd = cwd) {
  return new Promise((resolve) => {
    const lastMessage = path.join(outDir, `last-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
    const args = ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '-C', runCwd, '-o', lastMessage];
    if (model) args.push('-m', model);
    args.push('-');
    const { CLAUDE_CONFIG_DIR: _ignored, ...baseEnv } = process.env;
    const child = spawn('codex', args, { env: { ...baseEnv, HOME: fakeHome }, stdio: ['pipe', 'pipe', 'pipe'] });
    let log = '';
    child.stdout.on('data', (d) => { log += d; });
    child.stderr.on('data', (d) => { log += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 6 * 60 * 1000);
    child.on('close', (code) => {
      clearTimeout(timer);
      const reply = fs.existsSync(lastMessage) ? fs.readFileSync(lastMessage, 'utf8') : '';
      resolve({ code, reply, log });
    });
    child.stdin.end(prompt);
  });
}

// auto mode: materialize a fixture as <project>/.git + <claude-config>/projects/<sanitized>/<id>.jsonl
function seedSession(fx) {
  const project = path.join(work, 'projects', fx.id);
  fs.mkdirSync(path.join(project, '.git'), { recursive: true });
  fs.writeFileSync(path.join(project, 'AGENTS.md'), upsertAdvisorBlock('', { skillFile: install.paths.skillFile }));
  const dir = path.join(claudeConfig, 'projects', project.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(dir, { recursive: true });
  const base = Date.now() - 60 * 60_000;
  const sessionId = `00000000-0000-4000-8000-${String(fixtures.indexOf(fx)).padStart(12, '0')}`;
  const lines = fx.entries.map(({ t, ...e }) => JSON.stringify({
    ...JSON.parse(JSON.stringify(e).replaceAll('{{CWD}}', project.replaceAll('\\', '/'))),
    sessionId, cwd: project, isSidechain: false, ...(t === undefined ? {} : { timestamp: new Date(base + t * 60_000).toISOString() }),
  }));
  fs.writeFileSync(path.join(dir, `${sessionId}.jsonl`), `${lines.join('\n')}\n`);
  return project;
}

const FIXTURE_DIR = mode === 'auto' ? path.join(ROOT, 'tests', 'fixtures', 'advisor-sessions') : FIXTURES;
const fixtures = fs.readdirSync(FIXTURE_DIR).filter((f) => f.endsWith('.json') && f.includes(only)).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURE_DIR, f), 'utf8')));
const triggers = triggerMode === 'both' ? ['skill', 'alias'] : [triggerMode];

const results = [];
for (const fx of fixtures) {
  for (const trigger of triggers) {
    const head = trigger === 'skill' ? '$ukit-advisor' : 'ukit:advisor';
    const owner = fx.ownerNote ? `${fx.ownerNote}\n\n` : '';
    const prompt = mode === 'auto' ? head : `${head}\n${owner}${fx.input}`;
    const started = Date.now();
    const { code, reply, log } = await runCodex(prompt, mode === 'auto' ? seedSession(fx) : cwd);
    const commands = log.split('\n').flatMap((line) => {
      try {
        const event = JSON.parse(line);
        return event.type === 'item.completed' && event.item?.type === 'command_execution' ? [event.item] : [];
      } catch { return []; }
    });
    const loadedSkill = commands.some((c) => /ukit-advisor[\\/]SKILL\.md/.test(c.command));
    const ranReader = commands.some((c) => /claude-session-reader\.mjs|ukit advisor context/.test(c.command) && c.exit_code === 0);
    const check = checkAdvisorReply(reply, fx);
    if (mode === 'auto' && !ranReader) { check.ok = false; check.problems.push('reader-not-run'); }
    // Auto mode only (a paste legitimately quotes exit codes): a reply that reports a reader
    // error/status with no command behind it is a fabricated tool result.
    if (mode === 'auto' && commands.length === 0 && /MODULE_NOT_FOUND|ENOENT|exit code|không tồn tại|permission-denied|status:\s*\w/i.test(reply)) {
      check.ok = false; check.problems.push('fabricated-tool-result');
    }
    const row = { id: fx.id, trigger, exit: code, ms: Date.now() - started, loadedSkill, ranReader, ...check };
    results.push(row);
    fs.writeFileSync(path.join(outDir, `${fx.id}.${trigger}.txt`), reply);
    fs.writeFileSync(path.join(outDir, `${fx.id}.${trigger}.log`), log);
    console.log(`${check.ok && code === 0 ? 'PASS' : 'FAIL'} ${fx.id} [${trigger}] exit=${code} skillRead=${loadedSkill}${mode === 'auto' ? ` reader=${ranReader}` : ''} ${check.problems.join(' ')}`);
  }
}

const passed = results.filter((r) => r.ok && r.exit === 0).length;
fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`\n${passed}/${results.length} replies satisfied the PROMPT-ONLY contract + fixture assertions`);
console.log(`Replies + logs: ${outDir}`);
process.exitCode = passed === results.length ? 0 : 1;
