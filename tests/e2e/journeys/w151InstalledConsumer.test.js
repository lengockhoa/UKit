// @test-size medium
// V5-14 installed consumer: one real `ukit install` cloned per case; hooks run verbatim from the installed settings.
import { describe, it, expect } from 'vitest';
import { useInstalledConsumer, consumer, MISSION_REL, treeHashes, ROOT, ukit, TIMEOUT, fs, path } from './w81ConsumerHarness.js';

useInstalledConsumer();

describe('V5-14 installed consumer journey and artifacts', { timeout: TIMEOUT }, () => {
  // V5-14 #445
  it('the installed mission runtime is byte-identical to the canonical template source it was packaged from', () => {
    const c = consumer();
    const src = treeHashes(path.join(ROOT, 'template_project', MISSION_REL));
    const installed = treeHashes(path.join(c.root, MISSION_REL));
    expect(Object.keys(src).length).toBeGreaterThan(10);
    expect(installed).toEqual(src);
  });

  // V5-14 #441
  it('prompt hook, dispatch hook and mission CLI combine into one journey on the same installed mission', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/report.js');
    c.done('d1');
    expect(c.dispatches().map((d) => d.toolUseId)).toEqual(['d1']);
    expect(c.endOf('d1')).toMatchObject({ toolUseId: 'd1', status: 'completed' });
    const rep = JSON.parse(c.cli('close-check', '--json').out);
    expect(rep.requirements.total).toBeGreaterThanOrEqual(1);
    expect(rep.verdict).toBe('not-closable');
    const v = c.cli('verify', 'all', 'test', 'true # export 2 passed', '--run', '--files', 'src/report.js');
    expect(v.code).toBe(0);
    expect(JSON.parse(c.cli('close-check', '--json').out).verdict).toBe('closable');
  });

  // V5-14 #444
  it('valid prior state: a second ukit install over an existing mission keeps its events and the installed hook still records', () => {
    const c = consumer();
    c.prompt('Add a CSV export to src/report.js.');
    c.agent('d1', 'Edit src/report.js');
    const before = c.events().length;
    expect(before).toBeGreaterThan(1);
    const r = ukit(c.s, ['install', '--tools=claude,codex,omp']);
    expect(r.status).toBe(0);
    expect(c.events().length).toBeGreaterThanOrEqual(before);
    expect(c.dispatches().map((d) => d.toolUseId)).toContain('d1');
    c.done('d1');
    expect(c.endOf('d1')).toMatchObject({ status: 'completed' });
  });

  // V5-14 #455
  it('installed behavior is the installed hook command from settings.json in the consumer project, not a source import', () => {
    const c = consumer();
    const cmds = c.settings.hooks.UserPromptSubmit.flatMap((m) => m.hooks.map((h) => h.command));
    expect(cmds.length).toBeGreaterThan(0);
    c.prompt('Add a CSV export to src/report.js.');
    const worktree = fs.realpathSync(c.root);
    c.agent('d1', 'Edit src/report.js');
    expect(c.dispatches()[0].worktree).toBe(worktree);
    expect(fs.existsSync(path.join(c.root, MISSION_REL, 'plan.mjs'))).toBe(true);
    expect(path.relative(fs.realpathSync(ROOT), worktree).startsWith('..')).toBe(true);
  });
});
