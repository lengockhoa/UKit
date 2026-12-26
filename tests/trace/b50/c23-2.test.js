// @test-size large
// The reviewer flow of a packed UKit: what `ukit install` of this candidate puts in a project is what the command there runs.
// Plan: 1 case, one packed install; the reviewer is a fake `codex` on PATH, so nothing reaches a network.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commitAll, mkBase, packPrefix, project, readJson, REPO, sha256 } from '../b48/l5-installed.js';
import { FAKE, item } from '../../hooks/w62SolHarness.js';

let base; let prefix; let root;
beforeAll(() => {
  base = mkBase('c23'); prefix = packPrefix(base);
  root = project(base, 'p', { 'package.json': '{"name":"fx"}\n', 'src/a.js': 'export const a = 1;\n' }, prefix);
  commitAll(root);
  fs.mkdirSync(path.join(base, 'bin'));
  fs.writeFileSync(path.join(base, 'bin/codex'), FAKE, { mode: 0o755 });
}, 240_000);
afterAll(() => { fs.rmSync(base, { recursive: true, force: true }); });

const A = 'Exporter drops the last row'; const B = 'Importer ignores the header encoding';
const log = () => path.join(base, 'codex.jsonl');
const run = (args, items = []) => {
  const env = { ...prefix.env, PATH: `${path.join(base, 'bin')}${path.delimiter}${process.env.PATH}`, UKIT_HARNESS: 'claude', CLAUDE_CODE_SESSION_ID: 'c23', FAKE_CODEX_LOG: log(), FAKE_ADVICE: JSON.stringify({ assessment: 'adjust', summary: 's', items }) };
  const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/sol-review.mjs'), ...args, '--session', 'c23', '--root', root], { cwd: root, env, encoding: 'utf8', timeout: 60_000 });
  let json = null; try { json = JSON.parse(r.stdout.trim().split('\n').at(-1)); } catch { /* shown by the assertion */ }
  return { json, text: `${r.stdout}${r.stderr}` };
};
const ledger = () => {
  const found = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.json')) { const t = fs.readFileSync(f, 'utf8'); if (t.includes(A) && t.includes('"findings"')) found.push(JSON.parse(t)); } } };
  walk(path.join(root, '.ukit/storage'));
  const lists = []; const dig = (v) => { if (v && typeof v === 'object') { if (Array.isArray(v.findings)) lists.push(v.findings); Object.values(v).forEach(dig); } };
  found.forEach(dig);
  return lists.find((l) => l.some((f) => f.title === A)) ?? [];
};

describe('b50 c23: installed reviewer', () => {
  it('V5-07:348 the installed copy of this candidate reopens only the finding a changed file affects', () => {
    // the artifact: this version, installed byte for byte from the package
    expect(prefix.version).toBe(readJson(path.join(REPO, 'package.json')).version);
    for (const f of ['sol-review.mjs', 'sol-advisor.mjs']) {
      const rel = `.claude/ukit/runtime/${f}`;
      expect(sha256(path.join(root, rel)), f).toBe(sha256(path.join(prefix.pkg, 'template_project', rel)));
      expect(sha256(path.join(prefix.pkg, 'template_project', rel)), f).toBe(sha256(path.join(REPO, 'template_project', rel)));
    }
    // the caller: the installed command names the installed script
    expect(fs.readFileSync(path.join(root, '.claude/commands/ukit/sol-review.md'), 'utf8')).toContain('.claude/ukit/runtime/sol-review.mjs');

    const first = run(['advise', '--question', 'Rows and headers kept?', '--json'], [item(A), item(B)]);
    expect(first.json?.items?.map((i) => i.title), first.text.slice(0, 900)).toEqual([A, B]);
    const [a, b] = first.json.items.map((i) => i.id);
    run(['advise', '--question', 'Both fixed?', '--resolve', `${a},${b}`, '--json']);
    const state = () => Object.fromEntries(ledger().map((f) => [f.id, [f.status, f.reopenCause ?? null]]));
    expect(state()).toEqual({ [a]: ['resolved', null], [b]: ['resolved', null] });

    // same finding on the unchanged candidate: nothing reopens
    run(['advise', '--question', 'Same code, once more?', '--json'], [item(A)]);
    expect(state()[a][0]).toBe('resolved');

    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
    const again = run(['advise', '--question', 'Still dropping rows?', '--json'], [item(A)]);
    expect(again.json?.items?.map((i) => i.id), again.text.slice(0, 900)).toEqual([a]);
    expect(state()).toEqual({ [a]: ['open', 'candidate-changed'], [b]: ['resolved', null] });
    expect(fs.readFileSync(log(), 'utf8').trim().split('\n')).toHaveLength(4);
  }, 120_000);
});
