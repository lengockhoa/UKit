#!/usr/bin/env node
/**
 * field-replay.mjs — debug-round replay harness
 * (docs/plans/2026-11-20-field-telemetry-fix-program.md, "Debug-round protocol").
 *
 * Extracts historical PreToolUse Bash commands (assistant tool_use blocks,
 * name "Bash", input.command) from Claude Code transcripts and replays each
 * one through the CURRENT template hook, in a temp project with an empty
 * .ukit/storage/config.json. Reports block counts, block-label classes and
 * sample commands per class (redacted + truncated; values never printed).
 *
 * Usage: node scripts/audit/field-replay.mjs [--projects-dir DIR] [--match SUBSTR]...
 *          [--since YYYY-MM-DD] [--limit N] [--sample-chars N] [--hook sensitive] [--mode inproc|cli] [--json]
 *
 * Hooks are registered in HOOKS below; add block-dangerous / execution-ledger
 * (PostToolUse) by adding an entry with its own payload builder + verdict parser.
 */
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, listTranscripts, normalizeMessage, redact, truncate } from './field-telemetry.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOOK_DIR = path.join(REPO, 'template_project', '.claude', 'hooks');

const bashPreToolUse = (command) => ({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
const stderrLabels = (stderr) =>
  String(stderr || '')
    .split('\n')
    .filter((l) => l.startsWith('  - '))
    .map((l) => l.slice(4));

export const HOOKS = {
  sensitive: {
    file: path.join(HOOK_DIR, 'sensitive-data-guard.mjs'),
    event: 'PreToolUse',
    buildPayload: bashPreToolUse,
    labels: stderrLabels,
  },
  // Future: 'dangerous' → block-dangerous.mjs (same payload shape, labels from stderr/stdout);
  //         'ledger'    → execution-ledger PostToolUse (needs tool_response from the transcript).
};

// --- command extraction --------------------------------------------------------
export function extractBashCommands(line, out, { since } = {}) {
  if (!line.includes('"tool_use"') || !line.includes('"Bash"')) return;
  let o;
  try {
    o = JSON.parse(line);
  } catch {
    return;
  }
  if (o?.type !== 'assistant' || !Array.isArray(o.message?.content)) return;
  if (since && typeof o.timestamp === 'string' && o.timestamp.slice(0, 10) < since) return;
  for (const c of o.message.content) {
    if (c && c.type === 'tool_use' && c.name === 'Bash' && typeof c.input?.command === 'string' && c.input.command.trim()) {
      out.set(c.input.command, (out.get(c.input.command) || 0) + 1);
    }
  }
}

async function collectCommands(opts) {
  const files = await listTranscripts(opts);
  const cmds = new Map();
  for (const f of files) {
    const rl = readline.createInterface({ input: fs.createReadStream(f, { encoding: 'utf8' }), crlfDelay: Infinity });
    for await (const line of rl) extractBashCommands(line, cmds, opts);
  }
  return { files: files.length, commands: [...cmds.keys()].slice(-opts.limit) };
}

// --- runners ---------------------------------------------------------------------
async function makeTempProject() {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-replay-'));
  await fsp.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
  await fsp.writeFile(path.join(root, '.ukit', 'storage', 'config.json'), '{}\n');
  return root;
}

function hookEnv(projectRoot) {
  // Minimal env: never forward the caller's secrets into the replayed hook.
  return { PATH: process.env.PATH || '', HOME: projectRoot, PROJECT_ROOT: projectRoot, UKIT_HOOK_DEADLINE_MS: '10000' };
}

async function runInproc(hook, mod, payload, projectRoot) {
  const v = await mod.runHook({ payload, payloadText: JSON.stringify(payload), projectRoot, env: hookEnv(projectRoot), deadlineMs: 10000 });
  return { code: v?.code ?? 0, stdout: v?.stdout || '', stderr: v?.stderr || '' };
}

function runCli(hook, payload, projectRoot, tmpDir, idx) {
  return new Promise((resolve) => {
    const inputFile = path.join(tmpDir, `in-${idx}.json`);
    fs.writeFileSync(inputFile, JSON.stringify(payload));
    const child = spawn(process.execPath, [hook.file], { env: { ...hookEnv(projectRoot), INPUT_FILE: inputFile }, cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      fs.rmSync(inputFile, { force: true });
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

// --- aggregation -------------------------------------------------------------------
export function classifyResults(results, hook, { samples = 40, sampleChars = 200 } = {}) {
  const classes = new Map();
  let blocked = 0;
  for (const { command, verdict } of results) {
    if (verdict.code !== 2) continue;
    blocked += 1;
    const labels = hook.labels(verdict.stderr);
    const keys = labels.length ? [...new Set(labels.map((l) => normalizeMessage(l.replace(/:\s.*$/, ''))))] : ['(no label) ' + normalizeMessage(verdict.stderr.split('\n')[0] || 'exit 2')];
    for (const k of keys) {
      let c = classes.get(k);
      if (!c) classes.set(k, (c = { cls: k, count: 0, samples: [] }));
      c.count += 1;
      if (c.samples.length < samples) c.samples.push(truncate(redact(command), sampleChars));
    }
  }
  return { blocked, classes: [...classes.values()].sort((a, b) => b.count - a.count || a.cls.localeCompare(b.cls)) };
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.help) {
    process.stdout.write('Usage: field-replay.mjs [--projects-dir DIR] [--match SUBSTR]... [--since YYYY-MM-DD] [--limit N] [--sample-chars N] [--hook sensitive] [--mode inproc|cli] [--json]\n');
    return 0;
  }
  const hook = HOOKS[opts.hook];
  if (!hook) throw new Error(`unknown --hook ${opts.hook}; known: ${Object.keys(HOOKS).join(', ')}`);
  const t0 = Date.now();
  const { files, commands } = await collectCommands(opts);
  const projectRoot = await makeTempProject();
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-replay-in-'));
  const results = [];
  let errors = 0;
  try {
    const mod = opts.mode === 'cli' ? null : await import(pathToFileURL(hook.file).href);
    if (mod && typeof mod.runHook !== 'function') throw new Error(`${hook.file} has no exported runHook; use --mode cli`);
    const concurrency = opts.mode === 'cli' ? 8 : 1;
    for (let i = 0; i < commands.length; i += concurrency) {
      const batch = commands.slice(i, i + concurrency);
      const verdicts = await Promise.all(
        batch.map((command, j) => {
          const payload = hook.buildPayload(command);
          return (mod ? runInproc(hook, mod, payload, projectRoot) : runCli(hook, payload, projectRoot, tmpDir, i + j)).catch((e) => {
            errors += 1;
            return { code: -1, stdout: '', stderr: String(e && e.message) };
          });
        }),
      );
      batch.forEach((command, j) => results.push({ command, verdict: verdicts[j] }));
    }
  } finally {
    await fsp.rm(projectRoot, { recursive: true, force: true });
    await fsp.rm(tmpDir, { recursive: true, force: true });
  }
  const rep = classifyResults(results, hook, { sampleChars: opts.sampleChars });
  const meta = { hook: opts.hook, mode: opts.mode, files, since: opts.since, replayed: commands.length, blocked: rep.blocked, errors, ms: Date.now() - t0 };
  if (opts.json) {
    process.stdout.write(`${JSON.stringify({ meta, classes: rep.classes }, null, 2)}\n`);
  } else {
    const L = [`field-replay [${meta.hook}/${meta.mode}]: ${files} transcript(s), since ${opts.since || 'all'}, replayed ${meta.replayed} unique command(s), blocked ${meta.blocked}, errors ${errors}, ${meta.ms} ms`];
    for (const c of rep.classes) {
      L.push('', `## [${c.count}] ${c.cls}`);
      for (const s of c.samples) L.push(`  - ${s}`);
    }
    process.stdout.write(`${L.join('\n')}\n`);
  }
  return 0;
}

const isDirect = (() => {
  try {
    return process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (isDirect) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => {
      process.stderr.write(`field-replay: ${err && err.message ? err.message : err}\n`);
      process.exitCode = 1;
    },
  );
}
