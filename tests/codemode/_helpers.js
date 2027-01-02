// Shared helpers for tests/codemode: temp projects with an isolated HOME, every directory removed by cleanTemp().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const CM = (name) => path.resolve('template_project/.claude/ukit/codemode', name);
const made = [];

export function mkProject(files = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-')));
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-home-')));
  made.push(root, home);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return { root, home, env: { ...process.env, HOME: home, USERPROFILE: home } };
}

export function cleanTemp() {
  while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true });
}

export const writeSettings = (root, body, name = 'settings.json') => {
  fs.mkdirSync(path.join(root, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', name), typeof body === 'string' ? body : JSON.stringify(body));
};

let n = 0;
export const call = (tool, args) => ({ id: `c${(n += 1)}`, tool, args });
