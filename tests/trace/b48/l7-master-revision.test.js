// @test-size large
// b48 lane 7: decision behavior proven on the admitted master revision. The packed UKit is installed in a project whose
// requirements are captured from docs/master.md; every row runs its own check through the installed hook commands and is
// recorded with `ukit mission verify --run`. The proof counts only for the master text and the sources in its scope.
// The remote model is a local replay gateway. Plan: 4 cases, one packed prefix, a project per case.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, ukit, write } from './l5-installed.js';

const ROUTER = '.claude/ukit/index/decision-accept-route.mjs';
const CONFIG = '.ukit/storage/config.json';
// The check drives a throwaway copy of the project, so its own prompts never join the task that is being proven.
const HEAD = `import { spawn, spawnSync } from 'node:child_process'; import assert from 'node:assert'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const copy = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-l7-check-')); const P = path.join(copy, 'p');
fs.cpSync(process.cwd(), P, { recursive: true, verbatimSymlinks: true }); fs.rmSync(path.join(P, '.ukit/storage/mission'), { recursive: true, force: true });
const store = path.join(P, '.ukit/storage'); const json = (f) => { try { return JSON.parse(fs.readFileSync(path.join(store, f), 'utf8')); } catch { return null; } };
const config = (patch) => { const c = json('config.json'); patch(c); fs.writeFileSync(path.join(store, 'config.json'), JSON.stringify(c)); };
const wait = async (fn) => { for (let i = 0; i < 600; i += 1) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); } throw new Error('timed out ' + fn); };
fs.writeFileSync(path.join(copy, 'gw.cjs'), \`const fs=require('fs');require('http').createServer((q,s)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{const p=JSON.parse(fs.readFileSync(process.argv[2]+'/answer.json'));const value=Object.keys(p).sort((a,c)=>p[c]-p[a])[0];s.setHeader('content-type','application/json');s.end(JSON.stringify({id:'r',model:'replay-model',choices:[{index:0,finish_reason:'tool_calls',message:{role:'assistant',content:null,tool_calls:[{id:'c1',type:'function',function:{name:'route.intent-kind.v1',arguments:JSON.stringify({value,probabilities:p})}}]}}]}))})}).listen(0,'127.0.0.1',function(){fs.writeFileSync(process.argv[2]+'/port',String(this.address().port))})\`);
const server = spawn(process.execPath, [path.join(copy, 'gw.cjs'), copy], { stdio: 'ignore' }); server.unref();
const port = await wait(() => fs.existsSync(path.join(copy, 'port')) && fs.readFileSync(path.join(copy, 'port'), 'utf8'));
const env = { ...process.env, CLAUDE_PROJECT_DIR: P, UKIT_DECISION_BASE_URL: 'http://127.0.0.1:' + port, UKIT_DECISION_API_KEY: 'replay' };
const hook = (event, sid, extra) => JSON.parse(fs.readFileSync(path.join(P, '.claude/settings.json'), 'utf8')).hooks[event].filter((h) => !h.matcher || !extra.tool_name || new RegExp('^(?:' + h.matcher + ')$').test(extra.tool_name)).flatMap((h) => h.hooks).map((h) => spawnSync(h.command, { cwd: P, env, shell: process.platform === 'win32' ? 'bash' : true, encoding: 'utf8', input: JSON.stringify({ session_id: sid, cwd: P, hook_event_name: event, ...extra }) }).stdout).join('');
const prompt = (sid, text) => hook('UserPromptSubmit', sid, { prompt: text });
const TIE = { investigation: 0.46, mutation: 0.44, review: 0.06, informational: 0.02, delivery: 0.02 }; const CLEAR = { mutation: 0.93, investigation: 0.04, review: 0.01, informational: 0.01, delivery: 0.01 };
const entries = () => Object.keys(json('cache/accept-decisions.json')?.entries ?? {}).length;
const prime = async (p, text) => { fs.writeFileSync(path.join(copy, 'answer.json'), JSON.stringify(p)); const n = entries(); prompt('prime' + n, text); await wait(() => entries() > n); };
const route = (sid) => { const s = json('cache/route-state/' + sid + '.json')?.routeSummary; const a = s?.decisionPlane?.accept; return [s?.intent?.kind, a?.reason ?? null, a?.applied]; };
const on = (preferences) => config((c) => { c.decisionPlane = { ...c.decisionPlane, enabled: true, stage: 'default', accept: { ...c.decisionPlane?.accept, enabled: true, ...(preferences ? { preferences } : {}) } }; });
process.on('exit', () => { server.kill(); try { fs.rmSync(copy, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a detached hook may still write */ } });
const SLOW = 'fix the slow login in src/login.js'; const CRASH = 'fix the crash in src/parser.js when the input is empty';
`;
const FILES = {
  'package.json': '{"name":"shop","version":"1.0.0","type":"module","scripts":{"test":"node --test"}}\n',
  'src/login.js': 'export const login = (u) => u;\n',
  'src/parser.js': 'export const parse = (s) => s.split(",");\n',
  'tests/parser.test.js': 'import test from "node:test";import assert from "node:assert";import { parse } from "../src/parser.js";\ntest("empty", () => assert.deepEqual(parse(undefined), []));\ntest("two", () => assert.deepEqual(parse("a,b"), ["a", "b"]));\n',
};
const CASES = [
  { id: 'V5-14:254', scope: [ROUTER], ac: 'AC-1: an owner choice, a saved default and a clear recommendation each decide the route.',
    breaks: { rel: ROUTER, from: 'const ownerChoice = fenced ? null : ownerChoiceFor(result, sessionId);', to: 'const ownerChoice = null;' },
    check: `on(); await prime(CLEAR, CRASH); prompt('rec', CRASH); assert.deepEqual(route('rec'), ['mutation', null, true]);
await prime(TIE, SLOW); prompt('own', SLOW); assert.deepEqual(route('own'), ['investigation', 'equivalent-options', false]);
prompt('own', '2'); assert.deepEqual(route('own'), ['mutation', 'owner-choice', true]);
on({ 'route.intent-kind.v1': 'investigation' }); prompt('def', SLOW); assert.deepEqual(route('def'), ['investigation', 'saved-preference', true]);
prompt('own', SLOW); prompt('late', SLOW); assert.equal(route('late')[1], 'saved-preference');` },
  { id: 'V5-14:277', scope: [ROUTER, '.claude/hooks/block-dangerous.mjs'], ac: 'AC-1: a clear recommendation is applied and the next action is dispatched without a question.',
    breaks: { rel: ROUTER, from: 'if (outcome.applied) routeSummary.intent = { ...routeSummary.intent, kind: outcome.value };', to: '' },
    check: `on(); await prime(CLEAR, CRASH); const out = prompt('s', CRASH); assert.deepEqual(route('s'), ['mutation', null, true]); assert.doesNotMatch(out, /ukit-confirm/);
const next = (command) => /"permissionDecision":\\s*"deny"/.test(hook('PreToolUse', 's', { tool_name: 'Bash', tool_input: { command } }));
assert.equal(next('npm test'), false); assert.equal(next(['git', 'reset', '--hard', 'HEAD~1'].join(' ')), true);` },
  { id: 'V5-14:300', scope: [ROUTER, CONFIG], preference: 'mutation', ac: 'AC-1: the default saved in the project configuration settles equivalent options.',
    breaks: { rel: CONFIG, from: '"route.intent-kind.v1":"mutation"', to: '"route.intent-kind.v1":"review"' },
    check: `await prime(TIE, SLOW); const out = prompt('s', SLOW); assert.deepEqual(route('s'), ['mutation', 'saved-preference', true]); assert.doesNotMatch(out, /ukit-confirm/);
config((c) => { delete c.decisionPlane.accept.preferences; }); assert.match(prompt('t', SLOW), /ukit-confirm/); assert.deepEqual(route('t'), ['investigation', 'equivalent-options', false]);` },
  { id: 'V5-14:429', scope: [ROUTER, 'src/parser.js', 'tests/parser.test.js'], ac: 'AC-1: the owner request for `src/parser.js` is decided, edited and verified by its own test.',
    breaks: { rel: 'src/parser.js', from: 's.split(",")', to: 's.split(";")' },
    check: `const test = () => spawnSync(process.execPath, ['--test'], { cwd: P, env: { ...process.env, NODE_TEST_CONTEXT: undefined } }).status;
on(); await prime(CLEAR, CRASH); prompt('s', CRASH); assert.deepEqual(route('s'), ['mutation', null, true]); assert.equal(test(), 1);
const old = 's.split(",")'; const e = spawnSync(process.execPath, ['.claude/ukit/index/safe-patch.mjs', '--file', 'src/parser.js', '--anchor', old, '--old', old, '--new', '(s ? s.split(",") : [])', '--json'], { cwd: P, encoding: 'utf8' });
assert.equal(e.status, 0, e.stderr); assert.equal(test(), 0);` },
];
const MASTER = 'docs/master.md';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
let base; let prefix;
beforeAll(() => { base = mkBase('l7rev'); prefix = packPrefix(base); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));
const mission = (root, args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };

describe('b48 l7: decisions proven on the admitted master revision', () => {
  const row = (id) => {
    const c = CASES.find((x) => x.id === id);
    const root = project(base, id.replace(':', '-'), { ...FILES, '.gitignore': '.ukit/\n.cache/\n', 'checks/row.mjs': HEAD + c.check }, prefix);
    if (c.preference) { const cfg = readJson(path.join(root, CONFIG)); cfg.decisionPlane = { ...cfg.decisionPlane, enabled: true, stage: 'default', accept: { ...cfg.decisionPlane?.accept, enabled: true, preferences: { 'route.intent-kind.v1': c.preference } } }; write(root, CONFIG, JSON.stringify(cfg)); }
    const text = `# Master\n\n- ${c.ac}\n`; write(root, MASTER, text); commitAll(root);
    expect(mission(root, ['capture', '--master', MASTER]).code).toBe(0);
    const prove = () => mission(root, ['verify', 'all', 'test', 'node checks/row.mjs', '--run', '--files', c.scope.join(',')]);
    const close = () => closeCheck({ mission }, root);
    const first = prove(); expect(first, first.out).toMatchObject({ code: 0 });
    expect(close()).toMatchObject({ verdict: 'closable', masters: [{ file: MASTER, state: 'bound', sha256: sha(text) }] });
    const [run] = events(root, 'verify.run');
    // unchanged master, config and sources: asked again, the finding is reused and nothing is run a second time
    expect(close().verdict).toBe('closable'); expect(events(root, 'verify.run')).toHaveLength(1);
    expect(run.data.candidate.head).toBe(spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim());
    // the project the check used is the one this package installed
    expect(fs.readFileSync(path.join(root, ROUTER), 'utf8')).toBe(fs.readFileSync(path.join(prefix.pkg, 'template_project', ROUTER), 'utf8'));

    const file = path.join(root, c.breaks.rel); const good = fs.readFileSync(file, 'utf8');
    edit(root, c.breaks.rel, [c.breaks.from, c.breaks.to]);
    expect(close().verdict).toBe('not-closable'); // the proof was made on other bytes
    expect(prove().code).not.toBe(0); // and the check really runs them
    fs.writeFileSync(file, good); expect(prove().code).toBe(0); expect(close().verdict).toBe('closable');

    write(root, MASTER, text.replace('AC-1:', 'AC-1: (revised)'));
    expect(close()).toMatchObject({ verdict: 'not-closable', masters: [{ state: 'changed' }], items: [expect.stringMatching(/^master docs\/master\.md changed since P-\d+ was captured/)] });
  };
  it('V5-14:254 the owner choice, the saved default and the recommendation are proven on the admitted master and matching sources only', () => row('V5-14:254'), 300_000);
  it('V5-14:277 the applied recommendation and the next dispatched action are proven on the admitted master and matching sources only', () => row('V5-14:277'), 300_000);
  it('V5-14:300 V5-14:097 the saved default and the configuration it comes from are proven on the admitted master and matching sources only', () => row('V5-14:300'), 300_000);
  it('V5-14:429 one request from decision to edit to its passing test is proven on the admitted master and matching sources only', () => row('V5-14:429'), 300_000);
});
