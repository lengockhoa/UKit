// Seven smaller faults that were known but not fixed before 5.2.97.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { runDiagnostics } from '../../src/core/codeintel/diagnostics.js';
import { redactString } from '../../src/core/observability/privacy/redaction.js';
import { summarizeSessionTail } from '../../src/diagnostics/ompStallSnapshot.js';
import { collectRouteOutcomes } from '../../src/diagnostics/routeOutcomes.js';
import { collectSkillAccuracy } from '../../src/diagnostics/skillAccuracy.js';

const REPO = path.resolve(import.meta.dirname, '..', '..');
const made = [];
function project(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'n2-leads-'));
  made.push(dir);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  return dir;
}
function node(args, cwd) {
  const home = project({});
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home, CLAUDE_PROJECT_DIR: '' } });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout;
}
afterAll(() => made.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

describe('the test command of the impact report', () => {
  const impact = (extra) => node([path.join(REPO, 'template_project/.claude/ukit/index/impact-context.mjs'), '--changed', 'src/foo.js'], project({
    'src/foo.js': 'export function foo() { return 1 }\n', 'tests/foo.test.js': "import { foo } from '../src/foo.js';\nfoo();\n", ...extra,
  }));
  it('is the one of the package manager in use', () => {
    expect(impact({ 'package.json': '{"scripts":{"test":"vitest"}}', 'package-lock.json': '{}' })).toContain('verify: npm test -- tests/foo.test.js');
    expect(impact({ 'package.json': '{"packageManager":"yarn@4.0.0","scripts":{"test":"vitest"}}' })).toContain('verify: yarn test tests/foo.test.js');
  });
  it('is left out when the project has only the placeholder script', () => {
    const out = impact({ 'package.json': JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }), 'package-lock.json': '{}' });
    expect(out).toContain('related-tests: tests/foo.test.js');
    expect(out).not.toContain('verify:');
  });
});

describe('memory promote', () => {
  const S = '<!-- ukit-learned:start -->';
  const E = '<!-- ukit-learned:end -->';
  it('replaces the real block when an end marker without a start stands before it', () => {
    const dir = project({ 'package.json': '{"name":"m"}', '.ukit/storage/config.json': '{}', 'docs/MEMORY.md': `# M\n${E}\nnote\n${S}\nold\n${E}\ntail\n` });
    const promote = () => { node([path.join(REPO, 'bin/ukit'), 'memory', 'promote'], dir); return fs.readFileSync(path.join(dir, 'docs/MEMORY.md'), 'utf8'); };
    const first = promote();
    expect(first.split(S)).toHaveLength(2);
    expect(first).not.toContain('old');
    expect(first).toContain(`# M\n${E}\nnote\n${S}`);
    expect(first).toContain('tail');
    expect(promote()).toBe(first);
  });
});

it('of two ledgers for one request the newest counts in both reports', async () => {
  const cache = '.ukit/storage/cache/';
  const ledger = (writeSucceeded) => JSON.stringify({ requestKey: 'k', writeAttempted: true, writeSucceeded });
  const dir = project({
    [`${cache}route-audit.json`]: JSON.stringify({ entries: [{ requestKey: 'k', executionMode: 'm', taskType: 't', skillIds: ['s'] }] }),
    [`${cache}exec-ledger/old.json`]: ledger(false), [`${cache}exec-ledger/new.json`]: ledger(true),
  });
  fs.utimesSync(path.join(dir, cache, 'exec-ledger/old.json'), 1e9, 1e9);
  expect((await collectRouteOutcomes(dir)).byMode.m.writeOk).toBe(1);
  expect((await collectSkillAccuracy(dir)).skills.s.writeOk).toBe(1);
});

it('a session with an empty message part is still summarized', () => {
  const row = { type: 'message', message: { role: 'assistant', content: [null, 'x', { type: 'toolCall', id: 't1', name: 'bash' }] } };
  expect(JSON.stringify(summarizeSessionTail(JSON.stringify(row)))).toContain('t1');
});

describe('paths with letters of any language are hidden whole', () => {
  it.each(['Users/Hải/Dự-án/x.js', 'Người/dùng/x', 'home/Hải/a'.normalize('NFD'), 'Users/a/b'].map((rest) => `/${rest}`))('%s', (value) => {
    expect(redactString(`open ${value} now`, { maxChars: 200 })).toBe('open [REDACTED:path] now');
  });
  it('the installed copy has the same rule', () => {
    const rule = /\{ tag: 'path', re: \/\\\/.*$/m;
    const [a, b] = ['src/core/observability/privacy/redaction.js', 'template_project/.claude/ukit/runtime/observability-emit.mjs'].map((f) => fs.readFileSync(path.join(REPO, f), 'utf8').match(rule)?.[0]);
    expect(a).toContain('\\p{L}');
    expect(b).toBe(a);
  });
});

it('JSX in a .js file is not an error; real mistakes next to it still are', async () => {
  const dir = project({
    'package.json': '{"type":"module"}',
    'jsx.js': 'export const A = () => <div className="x">hi</div>;\n',
    'fragment.js': 'export const F = () => (\n  <>\n    <B />\n  </>\n);\n',
    'missing.js': 'const a = ;\n',
    'twice.js': 'if (a < < b) {}\n',
    'conflict.js': '<<<<<<< HEAD\nconst a = 1;\n=======\nconst x = "</a>";\n>>>>>>> b\n',
  });
  const found = await runDiagnostics(dir, ['jsx.js', 'fragment.js', 'missing.js', 'twice.js', 'conflict.js']);
  expect(found.map((d) => d.file)).toEqual(['missing.js', 'twice.js', 'conflict.js']);
});
