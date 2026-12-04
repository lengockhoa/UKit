// Shared temp-repo fixture for security batch tests (git init in tmpdir; no network).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });
export const FILES = {
  'src/core/engine.js': 'export function settle(amount, rate) {\n  return amount * rate;\n}\nexport class Ledger {}\n',
  'src/core/Engine.php': '<?php\nclass Engine {\n  public function settle($amount, $rate) { return $amount * $rate; }\n}\n',
  'src/core/engine.py': 'def settle(amount, rate):\n    return amount * rate\n',
  'src/pricing/calc.js': '// known functional bug: discount applied twice\nexport function price(base, d) {\n  return base - d - d;\n}\n',
  'src/routes/user.js': 'export function getUser(db, id) {\n  return db.query("SELECT * FROM users WHERE id=" + id);\n}\n',
  'src/routes/other.js': 'export function other() {\n  return 1;\n}\n',
  'src/unrelated.js': 'export const x = 1;\n',
  'tests/user.test.js': 'it("x", () => {});\n',
  'package.json': '{"name":"f","dependencies":{"lodash":"4.17.0"}}\n',
  'package-lock.json': '{"lockfileVersion":3}\n',
  '.gitignore': 'node_modules\n',
};
export const REGISTRY = {
  version: 1, protected: ['src/core/**'], businessLogic: ['src/pricing/**'], unprotected: ['src/routes/**'],
  confirmedBy: 'owner', confirmedAt: '2026-12-01',
};

export function makeRepo({ registry = REGISTRY, userChange = true } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sec-batch-')));
  git(root, 'init', '-q', '-b', 'main'); git(root, 'config', 'user.email', 't@t'); git(root, 'config', 'user.name', 't');
  for (const [p, c] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), c); }
  if (registry) { fs.mkdirSync(path.join(root, '.ukit/security'), { recursive: true }); fs.writeFileSync(path.join(root, '.ukit/security/protected-core.json'), JSON.stringify(registry)); }
  git(root, 'add', '-A'); git(root, 'commit', '-qm', 'init');
  if (userChange) fs.writeFileSync(path.join(root, 'src/unrelated.js'), 'export const x = 1;\n// user wip\n');
  return root;
}
export const rd = (root, p) => fs.readFileSync(path.join(root, p), 'utf8');
export const wr = (root, p, c) => { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), c); };
export const rm = (root) => fs.rmSync(root, { recursive: true, force: true });
