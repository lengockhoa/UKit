import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const RESCUE = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime/rescue');

export function tmpProject({ git = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r3-'));
  if (git) {
    const run = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
    run('init', '-q', '-b', 'main');
    run('config', 'user.email', 't@t.t');
    run('config', 'user.name', 't');
    fs.writeFileSync(path.join(root, 'a.txt'), 'a');
    run('add', '.');
    run('commit', '-qm', 'init');
  }
  return root;
}

export const rm = (root) => fs.rmSync(root, { recursive: true, force: true });

export const userLine = (text, extra = {}) => `${JSON.stringify({ type: 'user', message: { role: 'user', content: text }, timestamp: new Date().toISOString(), ...extra })}\n`;
export const assistantText = (text) => `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })}\n`;
export const toolUse = (id, name, input) => `${JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } })}\n`;
export const toolResult = (id, content = 'ok') => `${JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] } })}\n`;

export function writeTranscript(root, lines, name = 't.jsonl') {
  const p = path.join(root, name);
  fs.writeFileSync(p, lines.join(''));
  return p;
}

export function writeLedger(root, sessionId, receipts) {
  const dir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${sessionId}.json`), JSON.stringify({ version: 1, sessionId, receipts }));
}
