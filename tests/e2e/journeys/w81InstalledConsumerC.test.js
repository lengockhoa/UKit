// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence (part C); harness and rationale in w81ConsumerHarness.js.
/* eslint-disable no-unused-vars */
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, PKG_VERSION, MISSION_REL, sha, treeHashes, ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('comparison with behaviour existing callers depend on', { timeout: TIMEOUT }, () => {
  // V5-04 #74
  it('replay-safe slot accounting: an admitted omp sibling of a blocked batch is rolled back and holds no slot', async () => {
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    expect((await b.task('o1', ['run the full test suite', 'run yarn build'])).block).toBe(true);
    expect(c.endOf('o1:0')).toMatchObject({ status: 'killed' });
    expect(c.endOf('o1:1')).toMatchObject({ status: 'killed', reason: 'heavy-cap', owner: 'o1:0' });
    expect((await b.task('o2', ['run yarn build'])).block).toBe(false);
  });
  // V5-04 #135
  it('worktree isolation: the Claude payload cwd and the CLI cwd are recorded as the worktree of each dispatch', () => {
    const c = consumer();
    const wt = path.join(c.s.base, 'wt-a'); fs.mkdirSync(wt);
    c.prompt('Add a CSV export to src/report.js.');
    c.hook('PreToolUse', 'Agent', { tool_use_id: 'd1', cwd: wt, tool_input: { prompt: 'Edit src/a.js' } });
    c.cli('dispatch', 'start', 'c1', 'edit src/b.js');
    const [d1, c1] = c.dispatches();
    expect(d1.worktree).toBe(fs.realpathSync(wt));
    expect(c1.worktree).toBe(fs.realpathSync(c.root));
  });
  // V5-04 #196
  it('sequential batching and aggregate proof: an omp tool failure ends every assignment as failed and frees the host cap', async () => {
    const c = consumer({ hostSubagentLimits: { omp: 1 } });
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('o1', ['Edit src/a.js']);
    expect((await b.task('o2', ['Edit src/b.js'])).block).toBe(true);
    await b.result('o1', ['Edit src/a.js'], true);
    expect(c.endOf('o1:0').status).toBe('failed');
    expect((await b.task('o3', ['Edit src/b.js'])).block).toBe(false);
  });
  // V5-12 #74
  it('representative workflow: the Claude hook and the omp bridge give the same file-conflict denial text', async () => {
    const a = consumer();
    a.prompt('Add a CSV export to src/report.js.');
    a.agent('d1', 'Edit src/a.js');
    const claude = a.agent('d2', 'Fix src/a.js').deny;
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('d1', ['Edit src/a.js']);
    const omp = (await b.task('d2', ['Fix src/a.js'])).reason;
    expect(claude.replace('d1', 'X')).toBe(omp.replace('d1:0', 'X'));
  });
  // V5-12 #135
  it('developer feedback loops: an owner STOP blocks the omp bridge and a new request releases it', async () => {
    const c = consumer();
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.prompt('STOP');
    expect((await b.task('o1', ['Edit src/z.js'])).reason).toContain('Owner STOP is in effect');
    await b.prompt('ok, resume the export work');
    expect((await b.task('o2', ['Edit src/z.js'])).block).toBe(false);
  });
  // V5-13 #74
  it('characterize behavior and parity: mission.enabled false makes both the hook and the CLI record nothing, and the CLI says so', () => {
    const c = consumer();
    c.setConfig((cfg) => { cfg.mission = { ...cfg.mission, enabled: false }; });
    c.prompt('Add a CSV export to src/report.js.');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    const r = c.cli('capture', 'Add a CSV export to src/report.js.');
    expect(r.out).toContain('recording disabled (mission.enabled false');
    expect(r.out).not.toContain('prompt captured');
    expect(fs.existsSync(path.join(c.root, '.ukit/storage/mission'))).toBe(false);
  });
  // V5-13 #135
  it('test portfolio audit: config cap changes take effect on the next installed dispatch without reinstall', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Edit src/b.js');
    expect(c.agent('d3', 'Edit src/c.js').deny).toBeNull();
    c.setConfig((cfg) => { cfg.orchestration.maxConcurrentSubagents = 3; });
    expect(c.agent('d4', 'Edit src/d.js').deny).toContain('3 subagents already running');
  });
  // V5-13 #196
  it('generated and packaged fidelity: the Codex skills mirror of the install points at the canonical Claude skills', () => {
    const c = consumer();
    const link = path.join(c.root, '.codex/skills');
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(link)).toBe(fs.realpathSync(path.join(c.root, '.claude/skills')));
  });
});
