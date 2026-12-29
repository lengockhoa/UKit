import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { invalidateSupportView, projectDirName, projectSupport } from '../../../src/core/observability/support/projector.js';
import { resolveSupportDir } from '../../../src/core/observability/support/paths.js';
import { validateSupportBundle } from '../../../src/core/observability/support/import.js';

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const RECORD = {
  record_type: 'fact', semantic_name: 'execution.started', schema_version: 1, record_id: 'r-1', trace_id: 't',
  span_id: 's', parent_span_id: null, execution_id: 'e', session_id: 's', project_ref: 'p', boot_id: 'b',
  writer_id: 'w', sequence: 1, wall_time_utc: new Date().toISOString(), monotonic_ns: 1, importance: 'normal',
  privacy_class: 'private', payload: { operation: 'task', duration_ms: null }, redaction_version: 'df-redact-7',
};

async function view() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-proj-')));
  dirs.push(home);
  fs.mkdirSync(path.join(home, 'Documents'));
  const dir = path.join((await resolveSupportDir({ homeDir: home, env: {} })).dir, projectDirName('p'));
  const run = () => projectSupport({ records: [RECORD] }, {
    homeDir: home, env: {}, projectKey: 'p', config: { observability: { stage: 'default' } },
  });
  return { dir, run };
}

describe('support view ownership', () => {
  for (const name of ['README.md', 'SUMMARY.md', 'records.jsonl']) {
    it(`never takes the user's own ${name} on a later run or on opt-out`, async () => {
      const { dir, run } = await view();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, name), 'MY OWN');
      await run();
      await run();
      const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
      expect(Object.keys(manifest.files)).not.toContain(name);
      expect(fs.readFileSync(path.join(dir, name), 'utf8')).toBe('MY OWN');
      await invalidateSupportView(dir);
      expect(fs.readFileSync(path.join(dir, name), 'utf8')).toBe('MY OWN');
    });
  }

  it('keeps a README the user wrote although an earlier manifest lists it', async () => {
    const { dir, run } = await view();
    await run();
    fs.writeFileSync(path.join(dir, 'README.md'), 'MY OWN');
    await run();
    expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe('MY OWN');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(Object.keys(manifest.files)).not.toContain('README.md');
  });

  it('recovers a view whose manifest was never written', async () => {
    const { dir, run } = await view();
    await run();
    fs.rmSync(path.join(dir, 'manifest.json'));
    expect((await run()).status).toBe('written');
    expect((await validateSupportBundle({ path: dir })).ok).toBe(true);
  });
});
