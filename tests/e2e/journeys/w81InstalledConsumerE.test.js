// V5-04 / V5-12 / V5-13 wave 8: installed-consumer evidence (part E); harness and rationale in w81ConsumerHarness.js.
/* eslint-disable no-unused-vars */
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, PKG_VERSION, MISSION_REL, sha, treeHashes, ROOT, ukit, readSettings, TIMEOUT, fs, path, crypto, spawnSync, pathToFileURL } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('valid prior state, installed contents and coverage', { timeout: TIMEOUT }, () => {

  it('installed versus source-only: without an installed runtime the CLI falls back to the package runtime and still records', () => {
    const c = consumer();
    fs.rmSync(path.join(c.root, MISSION_REL), { recursive: true, force: true });
    expect(c.cli('capture', 'Add a CSV export to src/report.js.').out).toContain('prompt captured');
    expect(c.cli('dispatch', 'start', 'c1', 'edit src/a.js').code).toBe(0);
    expect(c.dispatches().map((d) => [d.toolUseId, d.host])).toEqual([['c1', 'codex']]);
  });
  // V5-13 #455
  it('installed versus fixture: the hook records the consumer project, never the package checkout', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.dispatches()[0].worktree).toBe(fs.realpathSync(c.root));
    expect(c.dispatches()[0].worktree.startsWith(fs.realpathSync(ROOT))).toBe(false);
  });
  // V5-04 #446
  it('environment, invocation, expected and observed result: schedule evidence rows hold invocation lane, files, outcome and denial', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    c.agent('d2', 'Fix src/a.js');
    const rows = JSON.parse(c.cli('schedule-report', '--evidence', '--json').out).dispatchRows;
    expect(rows.find((r) => r.toolUseId === 'd2')).toMatchObject({ lane: 'find-cause', declaredFiles: ['src/a.js'], outcome: 'denied', denial: { reason: 'file-conflict', owner: 'd1', file: 'src/a.js' } });
    expect(rows.find((r) => r.toolUseId === 'd1')).toMatchObject({ outcome: 'running-or-unrecorded-end', endedAt: 'UNKNOWN' });
  });
  // V5-12 #446
  it('terminal status: a captured delay with no end is reported UNKNOWN, an ended one is measured', () => {
    const c = consumer();
    c.cli('capture', 'Add a CSV export to src/report.js.');
    c.cli('delay', 'start', 'q1', 'quota');
    let rep = JSON.parse(c.cli('delay', 'report').out);
    expect(rep.openIntervals).toBe(1);
    c.cli('delay', 'end', 'q1');
    rep = JSON.parse(c.cli('delay', 'report').out);
    expect(rep.openIntervals).toBe(0);
    expect(Number.isFinite(rep.delayMs.byReason.quota)).toBe(true);
  });
  // V5-04 #458
  it('failure, compatibility and migration coverage: a corrupt config is refused by name, and the installed hook records with defaults again once it is valid', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    // a corrupt config is named instead of silently replaced, and no worker starts on it
    const configFile = path.join(c.root, '.ukit/storage/config.json');
    fs.writeFileSync(configFile, 'not json');
    expect(c.agent('d0', 'Edit src/a.js').deny).toContain('.ukit/storage/config.json');
    // an empty config is valid: the same hook records with the default limits
    fs.writeFileSync(configFile, '{}');
    expect(c.agent('d1', 'Edit src/a.js').deny).toBeNull();
    expect(c.agent('d2', 'Fix src/a.js').deny).toContain('running dispatch d1');
    expect(c.dispatches().find((d) => d.toolUseId === 'd1')).toMatchObject({ cap: 8, heavyCap: 1 });
  });
  // V5-12 #458
  it('platform coverage: a codex host limit applies to the CLI only, a claude limit to the installed hook only', () => {
    const c = consumer({ hostSubagentLimits: { claude: 1 } });
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/a.js');
    expect(c.agent('d2', 'Edit src/b.js').deny).toBe('1 subagents already running for this task (claude host limit); wait for one to finish or run it inline.');
    expect(c.cli('dispatch', 'start', 'c1', 'edit src/c.js').code).toBe(0);
  });
  // V5-13 #458
  it('consumer coverage: the omp bridge in the installed project denies over its host limit and records the deny as over-cap', async () => {
    const c = consumer({ hostSubagentLimits: { omp: 1 } });
    const b = await c.omp();
    await b.prompt('Add a CSV export to src/report.js.');
    await b.task('o1', ['Edit src/a.js']);
    expect((await b.task('o2', ['Edit src/b.js'])).block).toBe(true);
    expect(c.endOf('o2:0')).toMatchObject({ status: 'killed', reason: 'over-cap' });
  });
});
