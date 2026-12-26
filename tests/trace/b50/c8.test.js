// @test-size large
// b50 c8: rows proved on a really packed and installed UKit: a lost Playbook, independent work under an open grant, the
// upgrade of an old memory store, and one memory journey through the ordinary commands and the registered hook.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { budgetOf, machineProfile, readCores } from '../../../template_project/.claude/ukit/index/uve-resources.mjs';
import { describeInterruption, readJournal } from '../../../src/core/installJournal.js';
import { cleanRoots, inapplicable } from '../../mission/w81InvalidationHarness.js';
import { events } from '../b48/l5-cargo.js';
import { commitAll, mkBase, packPrefix, project, readJson, ukit, write } from '../b48/l5-installed.js';

let base; let prefix; let seed; let n = 0;
beforeAll(() => { base = mkBase('c8'); prefix = packPrefix(base); seed = project(base, 'seed', { 'package.json': '{"name":"app","version":"1.0.0","type":"module"}\n', 'src/a.js': 'export const a = 1;\n' }, prefix); commitAll(seed); }, 300_000);
afterAll(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 12, retryDelay: 400 }));
afterEach(cleanRoots);
const fresh = () => { const root = path.join(base, `r${n += 1}`, 'app'); fs.cpSync(seed, root, { recursive: true, verbatimSymlinks: true }); return root; };
const run = (root, args, env) => { const r = ukit(prefix, root, args, env); return { code: r.status, out: `${r.stdout}${r.stderr}` }; };
const mission = (root, ...args) => run(root, ['mission', ...args]);
const memory = (root, ...args) => run(root, ['memory', ...args]);
const close = (root) => { const { out } = mission(root, 'close-check', '--json'); return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); };
const route = (root, text) => { const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/index/route-task.mjs'), text], { cwd: root, env: prefix.env, encoding: 'utf8', timeout: 60_000 }); expect(r.status, r.stderr).toBe(0); return { out: r.stdout, state: readJson(path.join(root, '.claude/ukit/skill-router-state.json')).routeSummary }; };
const STORE = '.ukit/storage/memory';
const records = (root) => readJson(path.join(root, STORE, 'v2/records.json')).records;

describe('b50 c8: installed UKit', () => {
  it('V5-16:288 a managed Playbook that cannot be read is reported with its reason, keeps the task open, and is recovered by the ordinary install', () => {
    const root = fresh(); const file = path.join(prefix.env.HOME, '.ukit/playbooks/bug-fix.md'); const text = fs.readFileSync(file, 'utf8'); const TASK = 'fix the crash in src/a.js when a throws';
    write(root, 'check-playbook.mjs', `import { spawnSync } from 'node:child_process';\nconst r = spawnSync(process.execPath, ['.claude/ukit/index/route-task.mjs', ${JSON.stringify(TASK)}], { encoding: 'utf8' });\nconst ok = r.stdout.includes('<ukit-playbook id="bug-fix"');\nconsole.log('playbook delivered: ' + ok); process.exit(ok ? 0 : 1);\n`); commitAll(root);
    mission(root, 'capture', 'Make the bug-fix Playbook reach this project again.');
    const prove = () => mission(root, 'verify', 'all', 'test', 'node check-playbook.mjs', '--run');
    try {
      expect(route(root, TASK).state).toMatchObject({ playbookId: 'bug-fix' });
      fs.rmSync(file); const lost = route(root, TASK);
      expect(lost.out).not.toContain('<ukit-playbook'); expect(lost.state).toMatchObject({ playbookId: null, workGroup: 'bug-fix', playbookReason: 'playbook-missing', playbookLoad: 'missing' });
      expect(prove().code).not.toBe(0); expect(events(root, 'verify.run').at(-1).data.observed).toMatchObject({ exitCode: 1, output: expect.stringContaining('playbook delivered: false') });
      const open = close(root); expect(open).toMatchObject({ verdict: 'not-closable', requirements: { satisfied: 0 } }); expect(open.items.join('\n')).toContain('R-1');
      const again = run(root, ['install']); expect(again.code).toBe(0); expect(again.out).toMatch(/User layer: seeded=1 /);
      expect(fs.readFileSync(file, 'utf8')).toBe(text); expect(route(root, TASK).state).toMatchObject({ playbookId: 'bug-fix' });
      expect(prove().code).toBe(0); expect(close(root)).toMatchObject({ verdict: 'closable', requirements: { satisfied: 1 } });
    } finally { fs.writeFileSync(file, text); }
  }, 240_000);

  it('V5-15:377 with the publish grant still open, independent work is carried out and its record names the operation that really ran', () => {
    const root = fresh();
    write(root, 'check-b.mjs', "import fs from 'node:fs';\nconst { b } = await import('./src/b.js');\nfs.appendFileSync('ran.log', process.pid + '\\n');\nconsole.log('b is ' + b + ' in process ' + process.pid); process.exit(b === 2 ? 0 : 1);\n"); commitAll(root);
    mission(root, 'capture', 'Add src/b.js exporting b = 2.\nPublish the package to npm.');
    write(root, 'docs/plan.json', JSON.stringify({ objective: 'Add b, then publish', milestones: [{ id: 'M1', title: 'Add b' }, { id: 'M2', title: 'Publish' }], releaseGates: ['release-verify', 'review', 'release-grant'] }));
    expect(mission(root, 'plan', 'set', 'docs/plan.json').code).toBe(0); mission(root, 'plan', 'candidate', 'cand-a', '1.0.0');
    mission(root, 'plan', 'evidence', 'release-verify', 'run-1'); mission(root, 'plan', 'evidence', 'review', 'receipt-1');
    const waiting = () => { const g = mission(root, 'guard', 'npm', 'publish'); expect(g.code).toBe(1); expect(g.out).toMatch(/missing: release-grant\)/); }; waiting();
    write(root, 'src/b.js', 'export const b = 2;\n');
    // naming an operation that nobody ran is not a record of it
    expect(mission(root, 'verify', 'AC-1', 'test', 'node check-b.mjs').code).toBe(1); expect(fs.existsSync(path.join(root, 'ran.log'))).toBe(false);
    expect(mission(root, 'verify', 'AC-1', 'test', 'node check-b.mjs', '--run', '--files', 'src/b.js').code).toBe(0);
    const pid = fs.readFileSync(path.join(root, 'ran.log'), 'utf8').trim(); expect(pid).toMatch(/^\d+$/);
    const runs = events(root, 'verify.run').map((e) => e.data); expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ command: 'node check-b.mjs', target: 'AC-1', observed: { exitCode: 0, output: expect.stringContaining(`b is 2 in process ${pid}`) } });
    const now = close(root); expect(now.verdict).toBe('not-closable'); expect(now.requirements).toMatchObject({ total: 2, satisfied: 1 });
    expect(now.audit.find((a) => a.id === 'R-1').results.map((r) => r.ref)).toEqual(['node check-b.mjs']);
    waiting();
    mission(root, 'plan', 'grant', '1.0.0', '--by', 'owner'); expect(mission(root, 'guard', 'npm', 'publish').out).not.toMatch(/missing:.*release-grant/);
  }, 180_000);

  it('V5-15:328 a compute boundary that does not exist on this machine is recorded with the condition that was read, and applies where it exists', async () => {
    const here = machineProfile({ cache: false }); const { cgroupCpuQuota: cpu, cgroupMemMaxMb: mem } = here;
    if (cpu === null && mem === null) await inapplicable('control-group limit', `${here.platform} sets no control-group limit (cpu ${cpu}, memory ${mem})`);
    else expect(here.budget).toBeLessThanOrEqual(cpu === null ? here.logicalCores : Math.max(1, Math.floor(cpu)));
    const limited = readCores({ platform: 'linux', logical: 16, readFile: (f) => ({ '/sys/fs/cgroup/cpu.max': '200000 100000\n', '/sys/fs/cgroup/memory.max': String(512 * 1048576) })[f] ?? (() => { throw new Error('ENOENT'); })() });
    expect(limited).toMatchObject({ cgroupCpuQuota: 2, cgroupMemMaxMb: 512 }); expect(budgetOf(limited)).toBe(2); expect(budgetOf({ ...limited, cgroupCpuQuota: null })).toBe(16);
  }, 60_000);
});

describe('b50 c8: memory in an installed UKit', () => {
  it('V5-17:183 an old store changes its form only through the journaled update and the one migration, which an interruption neither loses nor repeats', async () => {
    const old = JSON.stringify({ id: 'ledger', conventions: ['invoices use the walrus rounding rule'], decisions: [{ what: 'Use quokka queue for exports', why: 'ordering', when: 1713650000000 }], patternCandidates: [{ id: 'pc2', text: 'walrus rounding is disabled', status: 'rejected' }], updatedAt: 1713651000000 });
    const rel = `${STORE}/projects/ledger.json`; const root = project(base, 'ledger', { 'package.json': '{"name":"ledger"}\n', [rel]: old });
    const source = () => fs.readFileSync(path.join(root, rel), 'utf8'); const v2 = (f) => path.join(root, STORE, 'v2', f); const meta = path.join(root, '.claude/ukit/.ukit/install.json');
    const cut = run(root, ['install'], { UKIT_TEST_FAULT_AT: 'apply' }); expect(cut.code).not.toBe(0); expect(cut.out).toContain('interrupted at apply');
    expect(describeInterruption(await readJournal(meta))).toMatchObject({ interrupted: true, phase: 'apply' });
    expect(source()).toBe(old); expect(fs.existsSync(path.join(root, STORE, 'v2'))).toBe(false);
    expect(run(root, ['install']).code).toBe(0); expect(describeInterruption(await readJournal(meta))).toBe(null); expect(source()).toBe(old);
    // the lookup that converts the store dies after the records are written and before the conversion is marked complete
    expect(run(root, ['memory', 'recall', 'walrus rounding'], { UKIT_TEST_CRASH_AT: 'post-doc-write' }).code).toBe(1);
    const first = records(root).map((r) => r.id).sort(); expect(first).toHaveLength(3); expect(fs.existsSync(v2('migrated-from-v1.json'))).toBe(false);
    const answer = memory(root, 'recall', 'walrus rounding'); expect(answer.out).toContain('walrus rounding rule'); expect(answer.out).not.toContain('is disabled');
    const marker = readJson(v2('migrated-from-v1.json')); expect(marker.counts.total).toBe(3); expect(records(root).map((r) => r.id).sort()).toEqual(first);
    expect(fs.readFileSync(path.join(marker.backupDir, 'projects/ledger.json'), 'utf8')).toBe(old); expect(source()).toBe(old);
    expect(memory(root, 'v2', 'migrate').out).toContain('Nothing to migrate'); expect(run(root, ['install']).code).toBe(0);
    expect(records(root).map((r) => r.id).sort()).toEqual(first); expect(readJson(v2('migrated-from-v1.json'))).toEqual(marker);
  }, 240_000);

  it('V5-17:441 one project goes from approval to lookup, compaction, move, copy, damage and removal through the installed command and hook alone', () => {
    // installed in its own folder: a copy of another project would rightly be refused that project's memory
    let root = project(base, 'own', { 'package.json': '{"name":"own"}\n', 'src/a.js': 'export const a = 1;\n' }, prefix); const ASK = 'how does the zebra pipeline deploy'; const RULE = 'the zebra pipeline deploys with a canary rollout';
    // every command the installed settings register for the event, as the host would run them
    const hook = (event, matched, input) => readJson(path.join(root, '.claude/settings.json')).hooks[event].filter((g) => !g.matcher || g.matcher === '*' || g.matcher.split('|').includes(matched)).flatMap((g) => g.hooks).map(({ command }) => {
      const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8', timeout: 60_000, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ hook_event_name: event, session_id: 's-1', cwd: root, ...input }) });
      expect(r.status, r.stderr).toBe(0); return r.stdout;
    }).join('\n');
    // the host compacts after a prompt; what the model gets back is the output of the session start that follows
    const compact = () => { hook('UserPromptSubmit', '', { prompt: ASK }); hook('PreCompact', 'auto', { trigger: 'auto' }); return hook('SessionStart', 'compact', { source: 'compact' }); };
    const recall = (at = root) => memory(at, 'recall', ASK).out;
    memory(root, 'propose', RULE); expect(recall()).not.toContain('canary'); // a proposal is not a rule yet
    const id = /^(pc_\w+) /m.exec(memory(root, 'list', '--pending').out)[1]; expect(memory(root, 'approve', id).code).toBe(0);
    expect(recall()).toContain(RULE); expect(compact()).toContain('canary rollout');
    // the goal survives the compaction beside the rule
    mission(root, 'capture', 'Document the zebra deployment in src/a.js.'); expect(mission(root, 'restore').out).toContain('zebra deployment');
    const copy = path.join(base, 'copy', 'own'); fs.cpSync(root, copy, { recursive: true, verbatimSymlinks: true }); expect(recall(copy)).not.toContain('canary');
    const moved = path.join(base, 'moved', 'own'); fs.mkdirSync(path.dirname(moved)); fs.renameSync(root, moved); root = moved;
    expect(run(root, ['install']).code).toBe(0); expect(recall()).toContain(RULE); expect(compact()).toContain('canary rollout');
    // recovery: a damaged index is rebuilt, a damaged store comes back from its backup
    fs.writeFileSync(path.join(root, STORE, 'bm25-index.json'), '{"broken'); expect(recall()).toContain(RULE);
    const saved = memory(root, 'backup'); expect(saved.code, saved.out).toBe(0); const dir = /(\/\S*backup\S*)/.exec(saved.out)[1];
    fs.writeFileSync(path.join(root, STORE, 'v2/records.json'), '{"broken'); expect(recall()).not.toContain('canary');
    const back = memory(root, 'restore', dir); expect(back.code, back.out).toBe(0); expect(recall()).toContain(RULE);
    expect(memory(root, 'forget', records(root).find((r) => r.text === RULE).id).code).toBe(0);
    expect(recall()).not.toContain('canary'); expect(compact()).not.toContain('canary');
  }, 300_000);

  it('a rule approved in a project whose name another project already has is reported as not recalled here, and the advice given makes the recall work', () => {
    const RULE = 'the yak pipeline deploys with a slow rollout'; const ASK = 'how does the yak pipeline deploy';
    const make = (dir, name) => { fs.mkdirSync(path.join(base, dir)); return project(path.join(base, dir), name, { 'package.json': `{"name":"${name}"}\n` }, prefix); };
    const approve = (root) => { const asked = memory(root, 'propose', RULE).out; const id = /^(pc_\w+) /m.exec(memory(root, 'list', '--pending').out)[1]; return [asked, memory(root, 'approve', id).out]; };
    const first = make('one', 'twin'); for (const out of approve(first)) expect(out).not.toContain('WARNING');
    expect(memory(first, 'recall', ASK).out).toContain(RULE);
    const second = make('two', 'twin'); for (const out of approve(second)) expect(out).toMatch(/WARNING: another project .* will NOT be recalled here/);
    expect(memory(second, 'recall', ASK).out).not.toContain('slow rollout');
    const renamed = path.join(base, 'two', 'lone'); fs.renameSync(second, renamed); write(renamed, 'package.json', '{"name":"lone"}\n'); expect(run(renamed, ['install']).code).toBe(0);
    for (const out of approve(renamed)) expect(out).not.toContain('WARNING');
    expect(memory(renamed, 'recall', ASK).out).toContain(RULE);
    // the opposite of an active rule waits for a person: it is listed with the reason and takes effect when approved
    const plain = 'deploy the yak pipeline on friday'; const flip = `never ${plain}`;
    const ask = (text) => { const said = memory(first, 'propose', text).out; const list = memory(first, 'list', '--pending').out; return { said, list, id: /^(pc_\w+) /m.exec(list)?.[1] }; };
    memory(first, 'approve', ask(plain).id); const odd = ask(flip); for (const t of [odd.said, odd.list]) expect(t).toContain('opposite of an active rule'); expect(odd.list).toContain(flip);
    const FRIDAY = 'yak pipeline deploy friday'; expect(memory(first, 'recall', FRIDAY).out).not.toContain(flip);
    expect(memory(first, 'approve', odd.id).code).toBe(0); expect(memory(first, 'recall', FRIDAY).out).toContain(flip); expect(memory(first, 'list', '--pending').out).toContain('No pending');
  }, 300_000);
});
