// @test-size medium
// V5-17 (wave 12, N=3): a real `ukit install` into a disposable consumer is interrupted at the
// apply checkpoint (supported fault seam), the memory store is untouched, and the next ordinary
// install completes the journal while memory recall keeps working. Temp HOME, no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO, memIds } from './w92Harness.js';
import { addRecord, loadRecords } from '../../src/core/memory/storeV2.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { readJournal, describeInterruption } from '../../src/core/installJournal.js';

let base; let home; let proj; let env; let projectId; let rec;
const BIN = path.join(REPO, 'bin', 'ukit');
const ukit = (args, extra = {}) => spawnSync(process.execPath, [BIN, ...args], {
  cwd: proj, env: { ...env, ...extra }, encoding: 'utf8', timeout: 30000, input: '',
});
const meta = () => path.join(proj, '.claude', 'ukit', '.ukit', 'install.json');
const recordsFile = () => path.join(proj, '.ukit', 'storage', 'memory', 'v2', 'records.json');

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w123-int-')));
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  proj = path.join(base, 'a', 'app');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'app' }));
  env = { ...process.env, HOME: home };
  delete env.UKIT_TEST_FAULT_AT;
  const r = ukit(['install', '--tools=none']);
  if (r.status !== 0) throw new Error(`install failed: ${r.stdout}${r.stderr}`);
  ({ projectId } = await resolveProjectIdentity(proj, { homeDir: home, mint: false }));
  rec = await addRecord(proj, { type: 'project_rule', scope: 'repo', text: 'walrus ledger export keeps ninety days', createdBy: 'tester', projectId }, { homeDir: home });
}, 60000);
afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

describe('w123 interrupted installed update', () => {
  // V5-17 #386
  it('an install interrupted at apply leaves an attributable in-progress journal and untouched memory', () => {
    const before = fs.readFileSync(recordsFile(), 'utf8');
    const r = ukit(['install', '--tools=none'], { UKIT_TEST_FAULT_AT: 'apply' });
    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toContain('UKIT_TEST_FAULT: interrupted at apply');
    expect(fs.readFileSync(recordsFile(), 'utf8')).toBe(before); // memory untouched by the interruption
  });

  // V5-17 #386
  it('the interruption is reported from the journal and ordinary memory commands still serve the record', async () => {
    const disk = await readJournal(meta());
    expect(disk.status).toBe('in-progress');
    const d = describeInterruption(disk);
    expect(d).toMatchObject({ interrupted: true, phase: 'apply' });
    const records = await loadRecords(proj, { homeDir: home });
    expect(records.map((x) => x.id)).toContain(rec.id);
    const s = ukit(['memory', 'search', 'walrus', 'ledger']);
    expect(memIds(s.stdout)).toEqual([rec.id]);
  });

  // V5-17 #386
  it('the next ordinary install completes the journal and memory is preserved and retrievable', async () => {
    const r = ukit(['install', '--tools=none']);
    expect(r.status).toBe(0);
    const disk = await readJournal(meta());
    expect(disk === null || disk.status !== 'in-progress').toBe(true); // journal completed/cleared
    expect(describeInterruption(disk)).not.toMatchObject({ interrupted: true });
    const s = ukit(['memory', 'search', 'walrus', 'ledger']);
    expect(memIds(s.stdout)).toEqual([rec.id]);
    expect(ukit(['memory', 'recall', 'walrus', 'ledger']).stdout).toContain('ninety days');
  });
});
