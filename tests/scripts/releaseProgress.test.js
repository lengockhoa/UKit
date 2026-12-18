import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ReleaseProgress from '../../scripts/release/progress-reporter.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

it('records discovered but uncollected files as unfinished', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-progress-discovery-'));
  try {
    const output = path.join(dir, 'progress.json');
    const reporter = new ReleaseProgress(output);
    reporter.onPathsCollected?.(['/repo/started.test.js', '/repo/not-scheduled.test.js']);
    reporter.onCollected([{ id: 'a', filepath: '/repo/started.test.js' }]);
    expect(JSON.parse(fs.readFileSync(output)).pending).toContain('/repo/not-scheduled.test.js');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

it('keeps separate start/teardown records for consecutive files on one worker', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-progress-worker-'));
  try {
    const setup = path.join(REPO_ROOT_DIR, 'tests/setup/isolated-home.mjs');
    const reporter = path.join(REPO_ROOT_DIR, 'scripts/release/progress-reporter.mjs');
    fs.writeFileSync(path.join(dir, 'vitest.config.mjs'), `export default { test: { include: ['*.test.js'], maxWorkers: 1, minWorkers: 1, setupFiles: [${JSON.stringify(setup)}], reporters: [${JSON.stringify(reporter)}] } };`);
    for (const name of ['first', 'second']) fs.writeFileSync(path.join(dir, `${name}.test.js`), `import { it, expect } from ${JSON.stringify(path.join(REPO_ROOT_DIR, 'node_modules/vitest/dist/index.js'))}; it('tiny', () => expect(1).toBe(1));`);
    const output = path.join(dir, 'progress.json');
    const result = spawnSync(process.execPath, [path.join(REPO_ROOT_DIR, 'node_modules/vitest/vitest.mjs'), 'run', '--root', dir, '--config', path.join(dir, 'vitest.config.mjs')], {
      env: { ...process.env, UKIT_VERIFY_PROGRESS_FILE: output }, encoding: 'utf8', timeout: 15000,
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    const records = fs.readdirSync(dir).filter(x => x.includes('.worker-') && x.endsWith('.json')).map(x => JSON.parse(fs.readFileSync(path.join(dir, x))));
    expect(new Set(records.map(x => x.file)).size).toBe(2);
    expect(records.every(x => x.state === 'afterAll' && x.startedAt > 0)).toBe(true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

describe('bounded release progress evidence', () => {
  it('retains file progress and unfinished files without treating collection as execution', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-progress-'));
    try {
      const output = path.join(dir, 'progress.json');
      const reporter = new ReleaseProgress(output);
      const file = { id: 'file1', filepath: '/repo/tests/slow.test.js', type: 'suite' };
      reporter.onInit({ config: { maxWorkers: 3, minWorkers: 1 }, state: { idMap: new Map([[file.id, file]]) } });
      reporter.onCollected([file]);
      let evidence = JSON.parse(fs.readFileSync(output));
      expect(evidence.lastStarted).toBeNull();
      expect(evidence.pending).toEqual([file.filepath]);
      reporter.onTaskUpdate([[file.id, { state: 'run' }]]);
      evidence = JSON.parse(fs.readFileSync(output));
      expect(evidence.lastStarted.file).toBe(file.filepath);
      expect(evidence.active).toEqual([file.filepath]);
      reporter.onTaskUpdate([[file.id, { state: 'pass', duration: 12 }]]);
      evidence = JSON.parse(fs.readFileSync(output));
      expect(evidence.lastCompleted).toMatchObject({ file: file.filepath, state: 'pass', durationMs: 12 });
      expect(evidence.active).toEqual([]);
      expect(evidence.maxWorkers).toBe(3);
      expect(evidence.finished).toBe(false);
      reporter.onFinished();
      expect(JSON.parse(fs.readFileSync(output)).finished).toBe(true);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('a progress write that cannot complete never throws into the observed run', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-progress-unwritable-'));
  try {
    const reporter = new ReleaseProgress(path.join(dir, 'missing-subdir', 'progress.json'));
    expect(() => reporter.onCollected([{ id: 'a', filepath: '/repo/a.test.js' }])).not.toThrow();
    const output = path.join(dir, 'progress.json');
    const ok = new ReleaseProgress(output);
    ok.onCollected([{ id: 'a', filepath: '/repo/a.test.js' }]);
    expect(fs.readdirSync(dir).filter(x => x.endsWith('.tmp'))).toEqual([]);
    expect(JSON.parse(fs.readFileSync(output)).pending).toEqual(['/repo/a.test.js']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
