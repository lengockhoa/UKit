// Shared helpers for the b27 lane B tests: temp projects, and the real safe-patch / query-index CLIs run as subprocesses.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const UKIT_INDEX = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index');
export const SAFE_PATCH = path.join(UKIT_INDEX, 'safe-patch.mjs');
export const QUERY_INDEX = path.join(UKIT_INDEX, 'query-index.mjs');
export const REFRESH_INDEX = path.join(UKIT_INDEX, 'refresh-index.mjs');
export const ANCHOR_SEARCH = path.join(UKIT_INDEX, 'anchor-search.mjs');

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export function makeBase(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b27b-${prefix}-`));
}

export function dropBase(base) {
  fs.rmSync(base, { recursive: true, force: true });
}

// Writes `files` (relative path -> string|Buffer) into a fresh project directory under `base`.
export function makeProject(base, name, files) {
  const dir = path.join(base, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }
  return dir;
}

function run(script, args, dir) {
  const result = spawnSync(process.execPath, [script, ...args], {
    cwd: dir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir },
    encoding: 'utf8',
    timeout: 20_000,
  });
  return { code: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export const safePatch = (dir, args) => run(SAFE_PATCH, args, dir);
export const queryIndex = (dir, args) => run(QUERY_INDEX, [...args, '--root', dir], dir);
export const refreshIndex = (dir) => run(REFRESH_INDEX, ['--root', dir], dir);
export const anchorSearch = (dir, args) => run(ANCHOR_SEARCH, args, dir);

export const readBytes = (dir, rel) => fs.readFileSync(path.join(dir, ...rel.split('/')));

// Parses "N. name path:line kind=K ..." rows printed by `query-index --symbol`.
export function symbolRows(stdout) {
  return stdout.split('\n')
    .map((line) => /^\d+\. (\S+) (\S+?):(\d+) kind=(\S+) score=(\d+) reason=(\S+)(?: parent=(\S+))?$/.exec(line))
    .filter(Boolean)
    .map((m) => ({ name: m[1], file: m[2], line: Number(m[3]), kind: m[4], score: Number(m[5]), reason: m[6], parent: m[7] ?? null }));
}

// Multi-language fixture: JS, TS, Rust and C# grammars, plus `run` defined in three different owning scopes.
export const GRAMMAR_FIXTURE = {
  'src/a.js': 'export function jsAlpha() {\n  return 1;\n}\n\nexport class Box {\n  run() { return 2; }\n}\n',
  'src/b.ts': 'export interface Cfg { a: number }\nexport function tsBeta(x: number): number {\n  return x;\n}\nexport function jsAlphaPlus() {}\n',
  'src/c.rs': 'pub struct Cfg {}\n\nimpl Cfg {\n    pub fn rustGamma() -> Self { Cfg {} }\n    pub fn run(&self) {}\n}\n',
  'src/d.cs': 'public class Svc {\n  public void CsDelta() {}\n  public void run() {}\n}\n',
};
