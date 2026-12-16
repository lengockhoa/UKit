// Shared temp-repo + real-CLI helpers for the b27 lane A index trace files (no test cases here).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const SOURCE_INDEX_DIR = path.join(REPO, 'template_project', '.claude', 'ukit', 'index');
export const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// Never let the opt-in embedding lane reach a network while the CLIs run.
const CLI_ENV = { PATH: process.env.PATH, HOME: os.tmpdir(), UKIT_INDEX_EMBED_URL: 'http://127.0.0.1:9', UKIT_INDEX_EMBED_AUTO: '0' };

const dirs = [];
export const mkTmp = (prefix = 'ukit-b27a-') => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
};
export const cleanTmp = () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); };

const GIT_ID = ['-c', 'user.email=b27@example.invalid', '-c', 'user.name=b27', '-c', 'commit.gpgsign=false'];
export const git = (cwd, ...args) => execFileSync('git', [...GIT_ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

export const BASE_FILES = {
  '.gitignore': '.cache/\n.claude/\n',
  'src/alpha.js': 'export function parseWidget() {\n  return 1;\n}\n',
  'src/beta.js': 'export function renderGadget() {\n  return 2;\n}\n',
  'src/gamma.js': "import { parseWidget } from './alpha.js';\n\nexport function mergeSprocket() {\n  return parseWidget() + 3;\n}\n",
  'src/delta.js': 'export function dropLever() {\n  return 4;\n}\n',
};

export const write = (root, rel, text) => {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, text);
};
export const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

/** A git repo (one commit) holding `files`; the index/cache dirs are gitignored like in an installed project. */
export function makeRepo(files = BASE_FILES) {
  const root = mkTmp();
  for (const [rel, text] of Object.entries(files)) write(root, rel, text);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'init');
  return root;
}

/** Run one index CLI as a real process from an unrelated cwd, targeting `root` through --root. */
export function cli(script, args, root, { indexDir = SOURCE_INDEX_DIR, cwd = os.tmpdir() } = {}) {
  const r = spawnSync(process.execPath, [path.join(indexDir, script), ...args, '--root', root], { cwd, encoding: 'utf8', env: CLI_ENV, timeout: 60000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, out: `${r.stdout}${r.stderr}` };
}
export const refresh = (root, args = [], opts) => cli('refresh-index.mjs', args, root, opts);
export const query = (root, text, args = [], opts) => cli('query-index.mjs', [text, ...args], root, opts);
export const symbol = (root, name, opts) => cli('query-index.mjs', ['--symbol', name], root, opts);

/** `key: value` line of a CLI summary. */
export const field = (out, key) => {
  const line = out.split('\n').find((l) => l.startsWith(`${key}:`));
  return line === undefined ? undefined : line.slice(key.length + 1).trim();
};
/** File paths of a query-index ranked list, in order. */
export const hits = (out) => [...out.matchAll(/^\d+\. (\S+) \(score=/gm)].map((m) => m[1]);
/** `name file:line` rows of a --symbol listing. */
export const symbolRows = (out) => [...out.matchAll(/^\d+\. (\S+) (\S+?):(\d+) kind=/gm)].map((m) => ({ name: m[1], file: m[2], line: Number(m[3]) }));

export const indexDir = (root) => path.join(root, '.cache', 'index');
export const idx = (root, name) => JSON.parse(fs.readFileSync(path.join(indexDir(root), `${name}.json`), 'utf8'));
export const filesById = (root) => Object.fromEntries(idx(root, 'files').items.map((f) => [f.filePath, f]));
export const symbolNames = (root) => idx(root, 'symbols').items.map((s) => s.name).sort();

/** Artifact content without the per-build timestamp, for build-to-build equality. */
export function indexFingerprint(root) {
  const norm = (items) => items.map((x) => JSON.stringify(x)).sort();
  const out = {};
  for (const name of ['files', 'symbols', 'imports', 'calls', 'relations']) out[name] = norm(idx(root, name).items);
  out.fingerprintDigest = idx(root, 'meta').sourceFingerprint.digest;
  return out;
}

/** Spawn `n` real processes that all block on a barrier file, then release them together. Resolves with each child's result. */
export async function raceProcesses(childScript, perChildArgs) {
  const barrier = mkTmp('ukit-b27a-barrier-');
  const procs = [];
  const { spawn } = await import('node:child_process');
  const kids = perChildArgs.map((args, i) => new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [childScript, barrier, String(i), ...args], { cwd: os.tmpdir(), env: CLI_ENV, stdio: ['ignore', 'pipe', 'pipe'] });
    procs.push(p);
    let out = ''; let err = '';
    p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => resolve({ code, out, err }));
  }));
  const deadline = Date.now() + 15000;
  while (!perChildArgs.every((_, i) => fs.existsSync(path.join(barrier, `ready-${i}`)))) {
    if (Date.now() > deadline) { for (const p of procs) p.kill(); await Promise.allSettled(kids); throw new Error('barrier timeout'); }
    await new Promise((r) => setTimeout(r, 10));
  }
  fs.writeFileSync(path.join(barrier, 'go'), '1');
  return Promise.all(kids);
}
