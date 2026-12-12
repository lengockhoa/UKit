// Shared helpers for the w172 recovery tests: real `ukit mission` CLI + hook entry points over a temp project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runMission } from '../../src/cli/commands/mission.js';

const roots = [];
export const cleanRoots = () => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); };
export const tmpProject = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w172-'))); roots.push(d); return d; };
export const REPO = path.resolve(import.meta.dirname, '../..');
export const V4 = path.join(REPO, 'tests/fixtures/mission/v4.0.0/mission');
export const V4_MID = 'M-mxhvwo9o775d';
export function seedV4() {
  const root = tmpProject();
  fs.cpSync(V4, path.join(root, '.ukit/storage/mission'), { recursive: true });
  return root;
}
export async function cli(root, key, ...args) {
  const out = [];
  const prior = process.exitCode;
  process.exitCode = 0;
  let code;
  try {
    await runMission({ projectRoot: root, argv: ['--session', key, ...args], log: (m) => out.push(String(m)) });
    code = process.exitCode ?? 0;
  } finally {
    process.exitCode = prior;
  }
  return { code, out: out.join('\n') };
}
export const MASTER = 'Build the billing portal.\n1. Add an invoice list screen to the portal.\n2. Add a CSV export for invoices.';
