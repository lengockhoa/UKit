// @test-size large
// b48 lane 5: whole pieces of work through a packed, really installed UKit in one small JS project: the installed host hook,
// index tools, batch runner, mission journal and gates act on the same request (V5-13, V5-15).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeCheck, edit, events } from './l5-cargo.js';
import { commitAll, linkDeps, mkBase, packPrefix, project, readJson, sha256, suiteFiles, ukit, write } from './l5-installed.js';

const spec = (from, name, call, want) => `import { it, expect } from 'vitest';\nimport { ${name} } from '../src/${from}.js';\nit('${name}', () => { expect(${call}).toBe(${want}); });\n`;
const suite = suiteFiles({ a: { cases: 2 }, b: { cases: 2 } });
const CODE = {
  ...suite,
  '.gitignore': `${suite['.gitignore']}.claude/\n.codex/\n.agents/\n.omp/\nCLAUDE.md\nAGENTS.md\nPROJECT_IMPORTANT.md\ndocs/\n`,
  'src/price.js': 'export function discount(price, percent) {\n  return price - (price * percent) / 100;\n}\n',
  'src/old-price.js': 'export function discount(price, percent) {\n  return Math.round(price - (price * percent) / 100);\n}\n',
  'src/cart.js': "import { discount } from './price.js';\nexport const total = (items, percent) => discount(items.reduce((a, b) => a + b, 0), percent);\n",
  'src/label.js': "import { discount } from './old-price.js';\nexport const label = (price, percent) => `${discount(price, percent)} USD`;\n",
  'tests/price.test.js': spec('price', 'discount', 'discount(99, 10)', '89.1'),
  'tests/cart.test.js': spec('cart', 'total', 'total([60, 40], 10)', '90'),
  'tests/label.test.js': spec('label', 'label', 'label(99, 10)', "'89 USD'"),
};
const RUN = 'node .claude/ukit/index/test-batches.mjs run';
const CONFIG = '.ukit/storage/config.json';
let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('journey'); prefix = packPrefix(base); seed = project(base, 'seed', CODE, prefix); linkDeps(seed); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5 }));

const git = (root, ...a) => { const r = spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...a], { cwd: root, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
function start(ask, plan = {}) {
  const root = path.join(base, `p${n += 1}`); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true });
  const m = (...args) => { const r = ukit(prefix, root, ['mission', ...args]); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
  expect(m('capture', ask).code).toBe(0);
  write(root, 'docs/plan.json', JSON.stringify({ objective: ask, milestones: [{ id: 'M1', title: 'Change' }, { id: 'M2', title: 'Publish' }], ...plan }));
  const r = m('plan', 'set', 'docs/plan.json'); expect(r.code, r.out).toBe(0);
  const candidate = (v = '1.0.0') => m('plan', 'candidate', git(root, 'rev-parse', 'HEAD'), v);
  candidate();
  return { root, m, candidate, plan: () => JSON.parse(m('plan', 'json').out), prove: (cmd, id = 'all', ...rest) => m('verify', id, 'test', cmd, '--run', ...rest), close: () => closeCheck({ mission: (_, a) => m(...a) }, root), runs: () => events(root, 'verify.run').map((e) => e.data) };
}
const tool = (root, name, ...args) => { const r = spawnSync(process.execPath, [path.join(root, `.claude/ukit/index/${name}.mjs`), ...args], { cwd: root, encoding: 'utf8', env: prefix.env, timeout: 60_000 }); expect(r.status, r.stderr).toBe(0); return r.stdout; };
const configure = (root, change) => { const f = path.join(root, CONFIG); const c = readJson(f); change(c); fs.writeFileSync(f, JSON.stringify(c, null, 2)); };
/** Drive the PreToolUse / PostToolUse command the installed settings.json registers for subagent dispatches. */
function host(root, id, { event = 'PreToolUse', prompt = 'Summarise src/price.js.', files } = {}) {
  const { command } = readJson(path.join(root, '.claude/settings.json')).hooks[event].find((g) => /\bAgent\b/.test(g.matcher) && g.hooks[0].command.includes('mission-capture')).hooks[0];
  const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', timeout: 60_000, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ hook_event_name: event, tool_name: 'Agent', tool_use_id: id, session_id: 'default', cwd: root, tool_input: { description: prompt, prompt, subagent_type: 'Explore', ...(files ? { files } : {}) }, ...(event === 'PostToolUse' ? { tool_response: { status: 'completed' } } : {}) }) });
  expect(r.status, r.stderr).toBe(0);
  const out = r.stdout.trim() ? JSON.parse(r.stdout) : {};
  return { denied: out.hookSpecificOutput?.permissionDecision === 'deny', why: out.hookSpecificOutput?.permissionDecisionReason ?? '' };
}
const block = (c) => { c.orchestration = { ...c.orchestration, routeFallback: { ...c.orchestration?.routeFallback, prohibited: ['lite', 'code', 'smart'] } }; };
const cleanUp = (root) => { edit(root, 'src/label.js', ['./old-price.js', './price.js']); edit(root, 'src/label.js', ['${discount(price, percent)}', '${Math.round(discount(price, percent))}']); fs.unlinkSync(path.join(root, 'src/old-price.js')); };

describe('b48 l5: whole tasks through the installed UKit', () => {
  it('V5-15:080 V5-15:069 a dispatch is judged by the installed hook and by the Codex command before it may start', () => {
    const p = start('Summarise src/price.js.');
    expect(host(p.root, 'ok-1').denied).toBe(false);
    expect(p.m('dispatch', 'start', 'ok-2', 'Summarise src/cart.js.').code).toBe(0);
    expect(events(p.root, 'dispatch').map((e) => [e.data.toolUseId, e.engine])).toEqual([['ok-1', 'claude'], ['ok-2', 'codex']]);
    configure(p.root, (c) => { block(c); c.orchestration.maxConcurrentSubagents = 2; }); // no worker tier allowed, and both slots taken
    expect(host(p.root, 'no-1')).toMatchObject({ denied: true, why: expect.stringMatching(/No eligible worker route.*prohibited/) });
    expect(p.m('dispatch', 'start', 'no-2', 'Summarise src/label.js.')).toMatchObject({ code: 1, out: expect.stringMatching(/REFUSED - No eligible worker route/) });
    p.m('capture', 'STOP'); // authority goes before any route
    expect(host(p.root, 'no-3')).toMatchObject({ denied: true, why: expect.stringContaining('Owner STOP is in effect') });
  }, 180_000);

  it('V5-15:074 V5-15:275 refused work takes no slot, callers still get the cap and its release, also after a reinstall', () => {
    const p = start('Summarise src/price.js.');
    configure(p.root, (c) => { c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 1 }; });
    const round = (tag) => {
      const kept = fs.readFileSync(path.join(p.root, CONFIG), 'utf8');
      configure(p.root, block); expect(host(p.root, `${tag}-blocked`).denied).toBe(true);
      fs.writeFileSync(path.join(p.root, CONFIG), kept);
      expect(host(p.root, `${tag}-first`).denied).toBe(false); // the refused one held nothing
      expect(host(p.root, `${tag}-second`)).toMatchObject({ denied: true, why: expect.stringMatching(/^1 subagents already running/) });
      host(p.root, `${tag}-first`, { event: 'PostToolUse' });
      expect(host(p.root, `${tag}-third`).denied).toBe(false);
      host(p.root, `${tag}-third`, { event: 'PostToolUse' });
    };
    round('before');
    expect(ukit(prefix, p.root, ['install']).status).toBe(0);
    round('after');
  }, 240_000);

  it('V5-15:062 correctness, compatibility and quality are separate criteria and one without a result keeps the task open', () => {
    const p = start('- Fix src/price.js so discount(99, 10) is 89.1.\n- Keep src/label.js output unchanged for callers.\n- Keep every case in tests/s passing.');
    const ids = p.close().unverified.map((u) => u.id); expect(ids).toHaveLength(3);
    const checks = ['npx vitest run tests/price.test.js', 'npx vitest run tests/label.test.js', 'npx vitest run tests/s'];
    ids.forEach((id, i) => {
      expect(p.close(), id).toMatchObject({ verdict: 'not-closable', unverified: ids.slice(i).map((x) => ({ id: x })) });
      const r = p.prove(checks[i], id.replace('R-', 'AC-')); expect(r.code, r.out).toBe(0);
    });
    expect(p.close().verdict).toBe('closable');
    expect(p.runs().map((r) => r.expected.map((e) => e.text).join())).toEqual([expect.stringContaining('89.1'), expect.stringContaining('label.js'), expect.stringContaining('tests/s')]);
  }, 180_000);

  it('V5-15:120 an adjacent idea, even an accepted one, opens neither the owner exclusions nor the owner settings', () => {
    const p = start('Fix the comment in src/cart.js.', { exclusions: ['src/price.js', 'publish'], effects: ['commit'] });
    configure(p.root, (c) => { c.orchestration = { ...c.orchestration, maxConcurrentSubagents: 3 }; });
    const held = () => [p.m('plan', 'intent', `i${n += 1}`, 'commit', 'src/price.js').out, p.m('guard', 'npm', 'publish').out].map((o) => /excluded/.test(o));
    expect(held()).toEqual([true, true]);
    const r = p.m('plan', 'expansion', 'propose', 'E1', 'Rewrite src/price.js and publish it', '--evidence', 'src/price.js', '--modules', 'src/price.js', '--value', 'less code', '--scope', 'src/price.js'); expect(r.code, r.out).toBe(0);
    expect(p.m('plan', 'expansion', 'accepted', 'E1').code).toBe(0);
    expect(held()).toEqual([true, true]);
    expect(ukit(prefix, p.root, ['install']).status).toBe(0);
    expect(held()).toEqual([true, true]);
    expect(readJson(path.join(p.root, CONFIG)).orchestration.maxConcurrentSubagents).toBe(3);
  }, 180_000);

  it('V5-13:158 an accepted runner result is reused while its inputs stand and measured again once one changes', () => {
    const p = start('Keep every case in tests/s passing.'); const ops = () => fs.readFileSync(path.join(p.root, 'ops.log'), 'utf8').split('\n').filter(Boolean).length;
    const prove = () => p.prove(RUN, 'all', '--files', 'tests/s/a.test.js,tests/s/b.test.js');
    const r = prove(); expect(r.code, r.out).toBe(0);
    const executed = ops(); expect(executed).toBeGreaterThan(0);
    fs.appendFileSync(path.join(p.root, 'src/cart.js'), '// note\n'); commitAll(p.root); // not an input of this result
    expect([p.close().verdict, ops()]).toEqual(['closable', executed]);
    fs.appendFileSync(path.join(p.root, 'tests/s/a.test.js'), '// changed\n');
    expect(p.close()).toMatchObject({ verdict: 'not-closable', stale: [{ files: ['tests/s/a.test.js'] }] });
    expect(prove().code).toBe(0);
    expect(p.close().verdict).toBe('closable'); expect(ops()).toBeGreaterThan(executed);
  }, 180_000);

  it('V5-13:159 V5-13:154 a runner change keeps its requirement and scope, and its decision asks for a new look on the new candidate', () => {
    const p = start('Run every case in tests/s with one worker.'); const head = git(p.root, 'rev-parse', 'HEAD');
    p.m('plan', 'decision', 'workers', 'one worker', '--task', 'T-1', '--req', 'R-1', '--scope', 'tests/s');
    expect(p.prove(`${RUN} --workers 2`).code).toBe(0);
    fs.appendFileSync(path.join(p.root, 'tests/s/b.test.js'), "it('added', () => { mark('b#2'); });\n"); commitAll(p.root); p.candidate('1.0.1');
    expect(p.prove(`${RUN} --workers 1`).code).toBe(0);
    const [a, b] = p.runs();
    expect(b.expected).toEqual(a.expected); expect(b.expected[0].text).toContain('tests/s');
    expect([a.candidate.head === b.candidate.head, a.command === b.command]).toEqual([false, false]);
    expect(p.plan().decisions).toMatchObject([{ id: 'workers', taskId: 'T-1', reqId: 'R-1', scope: 'tests/s', candidate: head, stale: true }]);
    p.m('plan', 'decision', 'workers', 'one worker, measured again', '--task', 'T-1', '--req', 'R-1', '--scope', 'tests/s');
    expect(p.plan().decisions.at(-1)).toMatchObject({ reqId: 'R-1', candidate: git(p.root, 'rev-parse', 'HEAD') });
    expect(p.plan().decisions.at(-1).stale ?? false).toBe(false);
  }, 180_000);

  it('V5-13:250 V5-15:078 a claimed caller inventory stays open with its exact prerequisite until the lookup has really run', () => {
    const p = start('List every caller of src/old-price.js before it is removed.');
    p.m('verify', 'all', 'receipt', 'callers checked, none left');
    p.m('plan', 'blocker', 'set', 'callers', 'nobody ran the lookup', 'run resolve-context on src/old-price.js', '--milestone', 'M1');
    expect(p.close()).toMatchObject({ verdict: 'not-closable', unverified: [{ id: 'R-1', reason: 'receipt-without-run-proof' }] });
    const next = p.m('--session', 'next', 'restore').out;
    expect(next).toContain('nobody ran the lookup (needs run resolve-context on src/old-price.js)');
    expect(p.prove('node .claude/ukit/index/resolve-context.mjs --target src/old-price.js "remove the duplicate helper"').code).toBe(0);
    expect(p.runs()[0].observed.output).toMatch(/callers: .*src\/label\.js/); // the claim was wrong, the run says so
    p.m('plan', 'blocker', 'clear', 'callers');
    expect(p.m('--session', 'next', 'restore').out).not.toContain('needs run resolve-context');
    expect(p.close().verdict).toBe('closable');
  }, 180_000);

  it('V5-13:268 a duplicate is found, characterized, removed, caught by its dependent, corrected and accepted', () => {
    const p = start('Remove the duplicate discount helper in src/old-price.js and keep "src/price.js" as the only owner.');
    for (const rel of ['.claude/ukit/index/query-index.mjs', '.claude/ukit/index/test-batches.mjs']) expect(sha256(path.join(p.root, rel)), rel).toBe(sha256(path.join(prefix.pkg, 'template_project', rel)));
    const owners = () => { tool(p.root, 'refresh-index'); return [...new Set(tool(p.root, 'query-index', 'discount').match(/src\/(?:old-)?price\.js/g))].sort(); };
    expect(owners()).toEqual(['src/old-price.js', 'src/price.js']);
    const differ = "node -e \"Promise.all([import('./src/price.js'),import('./src/old-price.js')]).then(([a,b])=>{const d=[[100,10],[99,10]].filter((x)=>a.discount(...x)!==b.discount(...x));console.log(JSON.stringify(d));process.exit(d.length)})\"";
    expect(p.prove(differ).code).toBe(1); // the rounding is unique behavior, not a copy
    expect(p.runs()[0].observed.output).toContain('[[99,10]]');
    edit(p.root, 'src/old-price.js', ['Math.round(price - (price * percent) / 100)', 'price - (price * percent) / 100']);
    expect([p.prove(differ).code, p.runs().at(-1).observed.output.trim()]).toEqual([0, '[]']); // same call, new input: now it is a copy
    edit(p.root, 'src/old-price.js', ['price - (price * percent) / 100', 'Math.round(price - (price * percent) / 100)']);
    expect(p.close().verdict).toBe('not-closable'); expect(p.prove(differ).code).toBe(1); // and unique again
    expect(p.prove(RUN).code).toBe(0); expect(p.close().verdict).toBe('closable'); // the suite before the change
    edit(p.root, 'src/label.js', ['./old-price.js', './price.js']); fs.unlinkSync(path.join(p.root, 'src/old-price.js'));
    expect(p.close().verdict).toBe('not-closable'); // that result no longer counts
    expect(p.prove(RUN).code).toBe(1); expect(p.runs().at(-1).observed.output).toContain('label.test.js');
    expect(p.close().verdict).toBe('not-closable');
    edit(p.root, 'src/label.js', ['${discount(price, percent)}', '${Math.round(discount(price, percent))}']);
    expect(p.close().verdict).toBe('not-closable'); // corrected, not yet shown
    expect(p.prove(RUN).code).toBe(0); expect([p.close().verdict, owners()]).toEqual(['closable', ['src/price.js']]);
    write(p.root, '.claude/skills/mine/SKILL.md', '---\nname: mine\ndescription: owner skill\n---\nMine.\n');
    expect(ukit(prefix, p.root, ['install']).status).toBe(0);
    expect(fs.readFileSync(path.join(p.root, '.claude/skills/mine/SKILL.md'), 'utf8')).toContain('Mine.');
    expect(p.close().verdict).toBe('closable');
  }, 300_000);

  it('V5-15:044 V5-15:218 V5-15:220 a speed request goes from route to gated release without losing its requirement', () => {
    const p = start('Make discount in src/price.js faster and keep every result identical.', { releaseGates: ['equal-results'] });
    p.m('plan', 'decision', 'table', 'use a lookup table', '--task', 'T-1', '--req', 'R-1', '--scope', 'src/price.js');
    const pkg = readJson(path.join(p.root, 'package.json')); write(p.root, 'package.json', JSON.stringify({ ...pkg, scripts: { ...pkg.scripts, test: 'vitest run' } })); commitAll(p.root);
    // affected callers and their commands come from the installed planner
    const plan = tool(p.root, 'verify-context', '--target', 'src/price.js', 'make discount faster');
    expect(tool(p.root, 'resolve-context', '--target', 'src/price.js', 'make discount faster')).toMatch(/callers: src\/cart\.js, tests\/price\.test\.js/);
    expect(plan).toContain('commands: npm test -- tests/price.test.js');
    const tests = [...new Set(plan.match(/tests\/\w+\.test\.js/g))].sort(); expect(tests).toEqual(['tests/cart.test.js', 'tests/price.test.js']);
    const check = `npm test -- ${tests.join(' ')}`; const missing = () => (/missing: ([^)]*)\)/.exec(p.m('guard', 'npm', 'publish').out) || [])[1] ?? null;
    edit(p.root, 'src/price.js', ['return price - (price * percent) / 100;', 'return price - ((price * percent) / 100 | 0);']); // quicker, wrong
    commitAll(p.root); p.candidate('1.0.1');
    expect([p.prove(check).code, p.close().verdict, missing()]).toEqual([1, 'not-closable', 'equal-results']);
    expect(p.plan().decisions[0]).toMatchObject({ reqId: 'R-1', scope: 'src/price.js', stale: true });
    edit(p.root, 'src/price.js', ['return price - ((price * percent) / 100 | 0);', 'return price * (100 - percent) / 100;']);
    commitAll(p.root); p.candidate('1.0.2');
    expect([p.prove(check).code, p.close().verdict, missing()]).toEqual([0, 'closable', 'equal-results']);
    p.m('plan', 'evidence', 'equal-results', 'verify-run-2'); expect(missing()).toBe(null); // only now may the next effect happen
    expect(p.runs().map((r) => [r.status, r.expected[0].text])).toEqual([['failed', p.runs()[0].expected[0].text], ['passed', p.runs()[0].expected[0].text]]);
    expect(p.runs()[0].expected[0].text).toContain('keep every result identical');
    p.m('capture', 'STOP'); expect(p.m('guard', 'npm', 'publish')).toMatchObject({ code: 1, out: expect.stringMatching(/owner STOP/i) });
  }, 300_000);
});
