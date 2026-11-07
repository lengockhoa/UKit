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
// Usage: node scripts/dev/advisor-live-eval.mjs [--trigger=both|skill|alias] [--only=<id-substring>] [--model=<m>]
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

const work = fs.mkdtempSync(path.join(process.env.CLAUDE_JOB_DIR ? path.join(process.env.CLAUDE_JOB_DIR, 'tmp') : os.tmpdir(), 'ukit-advisor-live-'));
const fakeHome = path.join(work, 'home');
const cwd = path.join(work, 'project');
const outDir = path.join(work, 'replies');
fs.mkdirSync(cwd, { recursive: true });
fs.mkdirSync(outDir, { recursive: true });

const install = await installCodexAdvisor({ homeDir: fakeHome, env: {}, packageVersion: 'live-eval' });
if (install.skill.status !== 'installed') throw new Error(`skill install failed: ${install.skill.status}`);
fs.writeFileSync(path.join(cwd, 'AGENTS.md'), upsertAdvisorBlock('', { skillFile: install.paths.skillFile }));

function runCodex(prompt) {
  return new Promise((resolve) => {
    const lastMessage = path.join(outDir, `last-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
    const args = ['exec', '--ephemeral', '--skip-git-repo-check', '--sandbox', 'read-only', '-C', cwd, '-o', lastMessage];
    if (model) args.push('-m', model);
    args.push('-');
    const child = spawn('codex', args, { env: { ...process.env, HOME: fakeHome }, stdio: ['pipe', 'pipe', 'pipe'] });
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

const fixtures = fs.readdirSync(FIXTURES).filter((f) => f.endsWith('.json') && f.includes(only)).sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(FIXTURES, f), 'utf8')));
const triggers = triggerMode === 'both' ? ['skill', 'alias'] : [triggerMode];

const results = [];
for (const fx of fixtures) {
  for (const trigger of triggers) {
    const head = trigger === 'skill' ? '$ukit-advisor' : 'ukit:advisor';
    const owner = fx.ownerNote ? `${fx.ownerNote}\n\n` : '';
    const prompt = `${head}\n${owner}${fx.input}`;
    const started = Date.now();
    const { code, reply, log } = await runCodex(prompt);
    const loadedSkill = /ukit-advisor[\\/]SKILL\.md/.test(log);
    const check = checkAdvisorReply(reply, fx);
    const row = { id: fx.id, trigger, exit: code, ms: Date.now() - started, loadedSkill, ...check };
    results.push(row);
    fs.writeFileSync(path.join(outDir, `${fx.id}.${trigger}.txt`), reply);
    fs.writeFileSync(path.join(outDir, `${fx.id}.${trigger}.log`), log);
    console.log(`${check.ok && code === 0 ? 'PASS' : 'FAIL'} ${fx.id} [${trigger}] exit=${code} skillRead=${loadedSkill} ${check.problems.join(' ')}`);
  }
}

const passed = results.filter((r) => r.ok && r.exit === 0).length;
fs.writeFileSync(path.join(outDir, 'summary.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`\n${passed}/${results.length} replies satisfied the PROMPT-ONLY contract + fixture assertions`);
console.log(`Replies + logs: ${outDir}`);
process.exitCode = passed === results.length ? 0 : 1;
