// @test-size small
// b27 lane D — supersession and owner direction in project memory: the user-facing `ukit memory recall` (the real CLI
// binary, temp HOME + temp project) shows the owner's newer direction as current and names what it replaced, and
// superseding one note (and later superseding again) leaves every unrelated note recallable. 3 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../../src/core/memory/storeV2.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { search } from '../../../src/core/memory/retrieval.js';

const BIN = path.resolve('bin/ukit');
let base; let home; let root; let pid; let ids;
const add = (text, extra = {}) => addRecord(root, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId: pid, ...extra }, { homeDir: home }); // createdBy 'tester' is the creator a supersession entry must name
const cli = (...args) => spawnSync(process.execPath, [BIN, 'memory', ...args], {
  cwd: root, encoding: 'utf8', timeout: 30000, env: { PATH: process.env.PATH, HOME: home, USERPROFILE: home, UKIT_NO_UPDATE_CHECK: '1' },
});

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b27d-mem-')));
  home = path.join(base, 'home'); root = path.join(base, 'proj');
  fs.mkdirSync(home); fs.mkdirSync(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'proj' }));
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit/storage/config.json'), JSON.stringify(buildDefaultRuntimeConfig()));
  pid = (await resolveProjectIdentity(root, { homeDir: home, mint: true })).projectId;
  const unrelated = await add('omega billing exports are csv files');
  const oldRule = await add('omega deploys go through a manual tarball upload');
  const newRule = await add('omega deploys go through the release script', { supersedes: [oldRule.id] });
  ids = { unrelated: unrelated.id, oldRule: oldRule.id, newRule: newRule.id };
});
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

describe('supersession, source version and owner direction', () => {
  it('[V5-17:293] the user-facing recall shows the newer owner direction as current and --explain names the replaced note and its replacement', () => {
    const shown = cli('recall', 'omega deploys go through release script tarball upload');
    expect(shown.status, shown.stderr).toBe(0);
    expect(shown.stdout).toContain('release script');
    expect(shown.stdout).not.toContain('manual tarball upload');
    const why = cli('recall', '--explain', '--json', 'omega deploys go through release script tarball upload');
    expect(why.status, why.stderr).toBe(0);
    const diag = JSON.parse(why.stdout);
    expect(diag.excluded.superseded).toContainEqual(expect.objectContaining({ id: ids.oldRule, supersededBy: ids.newRule, reason: 'superseded' }));
  });

  it('[V5-17:293 R2] --explain names the current hit\'s source ref and the note it supersedes, and the replacement\'s creator, in both the JSON and the printed lines', () => {
    const q = 'omega deploys go through release script tarball upload';
    const diag = JSON.parse(cli('recall', '--explain', '--json', q).stdout);
    const cur = diag.hits.find((h) => h.id === ids.newRule);
    expect(cur).toBeTruthy();
    expect(cur.supersedes).toEqual([ids.oldRule]);
    expect(cur.source).toMatchObject({ kind: expect.any(String), ref: expect.stringMatching(/\S/) });
    expect(diag.excluded.superseded).toContainEqual(expect.objectContaining({ id: ids.oldRule, supersededBy: ids.newRule, replacedByCreator: 'tester' }));
    const text = cli('recall', '--explain', q);
    expect(text.status, text.stderr).toBe(0);
    expect(text.stdout).toContain(`source=${cur.source.kind}:${cur.source.ref}`);
    expect(text.stdout).toContain(`supersedes=${ids.oldRule}`);
    expect(text.stdout).toContain(`superseded ${ids.oldRule} -> ${ids.newRule} reason=superseded replacedBy=tester`);
  });

  it('[V5-17:297] changing the owner direction again supersedes only the note it names: the earlier replacement becomes history and every unrelated note stays recallable', async () => {
    const latest = await add('omega deploys go through the pipeline', { supersedes: [ids.newRule] });
    const ctx = { projectRoot: root, projectId: pid, homeDir: home, now: 1 };
    const hits = (await search('omega deploys billing exports csv pipeline release script', 'all', 10, ctx)).map((h) => h.id);
    expect(hits).toContain(latest.id);
    expect(hits).toContain(ids.unrelated);
    expect(hits).not.toContain(ids.newRule);
    expect(hits).not.toContain(ids.oldRule);
    const stored = await loadRecords(root, { homeDir: home });
    expect(stored.find((r) => r.id === ids.newRule)).toMatchObject({ status: 'archived', superseded_by: latest.id });
    expect(stored.find((r) => r.id === ids.unrelated)).toMatchObject({ status: 'active' });
    // the same through the CLI a user runs: the unaffected note is still returned.
    const shown = cli('recall', 'omega billing exports csv');
    expect(shown.status, shown.stderr).toBe(0);
    expect(shown.stdout).toContain('csv files');
  });
});
