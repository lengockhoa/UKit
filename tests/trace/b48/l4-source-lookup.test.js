// Looking up a definition or a piece of text through the shipped query-index CLI: same-named symbols narrowed by their
// owner, a language without a parser, and literals that are not symbols. Each expected line is found from the text written here.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

const REPO = path.resolve(import.meta.dirname, '../../..');
const IDX = path.join(REPO, 'template_project/.claude/ukit/index');
const FILES = {
  'src/a.js': 'export class Foo {\n  run() { return 1; }\n}\n\nexport class Bar {\n  // second\n  run() { return 2; }\n}\nexport function open() { return "a"; }\n',
  'lib/a2.js': '// other\nexport function open() { return "b"; }\n',
  'src/calc.lua': 'local M = {}\n\nfunction M.lua_total(a, b)\n  return a + b\nend\nreturn M\n',
  'config/app.json': '{\n  "retryBudgetMs": 1500,\n  "note": "ledger is closed for today"\n}\n',
  'deploy.sh': '#!/bin/sh\nset -e\nLEDGER_HOME=/srv/ledger\n',
};
const at = (file, text) => `${file}:${FILES[file].split('\n').findIndex((l) => l.includes(text)) + 1}`;
let root;
const q = (...args) => { const r = spawnSync(process.execPath, [path.join(IDX, 'query-index.mjs'), ...args, '--root', root], { cwd: root, encoding: 'utf8', timeout: 60_000 }); return { exit: r.status, out: r.stdout, at: [...r.stdout.matchAll(/^\d+\. (?:.*?)([\w./-]+\.(?:js|lua|json|sh):\d+)/gm)].map((m) => m[1]) }; };
beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'l4lk-'));
  for (const [f, t] of Object.entries(FILES)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), t); }
  execFileSync('git', ['init', '-q'], { cwd: root }); execFileSync('git', ['add', '-A'], { cwd: root });
  const r = spawnSync(process.execPath, [path.join(IDX, 'refresh-index.mjs'), '--force', '--root', root], { cwd: root, encoding: 'utf8', timeout: 60_000 }); if (r.status) throw new Error(r.stderr);
}, 90_000);
afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

describe('source lookup', () => {
  it('[V5-18:103] a member of one class or a function of one file is told apart from its namesakes', () => {
    expect(q('--symbol', 'Foo.run').at).toEqual([at('src/a.js', 'return 1')]);
    expect(q('--symbol', 'Bar.run').at).toEqual([at('src/a.js', 'return 2')]);
    expect(q('--symbol', 'src/a.js:open').at).toEqual([at('src/a.js', 'open')]);
    expect(q('--symbol', 'lib/a2.js#open').at).toEqual([at('lib/a2.js', 'open')]);
    expect(q('--symbol', 'open').at.sort()).toEqual([at('lib/a2.js', 'open'), at('src/a.js', 'open')].sort()); // without an owner both are shown
  });
  it('[V5-18:301] a definition in a language without a parser is found by its text and labeled as such', () => {
    const r = q('--symbol', 'lua_total'); expect(r.at).toEqual([at('src/calc.lua', 'lua_total')]); expect(r.out).toContain('source: text-search (not an index entry)'); expect(r.out).toContain('needs-confirmation: true');
    expect(q('--symbol', 'not_here_at_all')).toMatchObject({ at: [] });
  });
  it('[V5-18:243] an exact literal that is no symbol gives its file and line; a partial word or an absent phrase gives none', () => {
    for (const [text, where] of [['retryBudgetMs', at('config/app.json', 'retryBudgetMs')], ['ledger is closed for today', at('config/app.json', 'closed for today')], ['LEDGER_HOME', at('deploy.sh', 'LEDGER_HOME')]]) expect(q(text).at[0], text).toBe(where);
    for (const text of ['retryBudget', 'etryBudgetMs', 'ledger is open for ever']) { const r = q(text); expect(r.out, text).not.toContain('text-search'); expect(r.at, text).toEqual([]); }
  });
  it('text that shares words with source names is still placed at its own line, after the ranked files', () => {
    const r = q('open the run'); expect(r.out).toContain('top '); expect(r.out).not.toContain('text-search'); // no file holds this phrase
    fs.writeFileSync(path.join(root, 'config/run.json'), '{\n  "hint": "open the run"\n}\n'); const s = q('open the run'); expect(s.out).toContain('top '); expect(s.at.at(-1)).toBe('config/run.json:2');
    expect(q('src/a.js').out).not.toContain('text-search'); // a path needs no text search
    fs.rmSync(path.join(root, 'config/run.json'));
  });
});
