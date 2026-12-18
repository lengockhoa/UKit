// @test-size medium
// Wave 9 (N=2): the ordinary installed path. One real `ukit install --tools=none` into a
// disposable consumer (temp HOME, no network), then the installed PreCompact hook chain from
// .claude/settings.json and the packaged `bin/ukit memory` command drive the same memory store.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { REPO, HOOK, memIds } from './w92Harness.js';
import { addRecord } from '../../src/core/memory/storeV2.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';

let base; let home; let proj; let env; let projectId;
const BIN = path.join(REPO, 'bin', 'ukit');
const ukit = (args) => spawnSync(process.execPath, [BIN, ...args], { cwd: proj, env, encoding: 'utf8', timeout: 20000, input: '' });
const add = (text, extra = {}) => addRecord(proj, { type: 'project_rule', scope: 'repo', text, createdBy: 'tester', projectId, ...extra }, { homeDir: home });

function installedPreCompact(prompt) {
  fs.writeFileSync(path.join(proj, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
    sessionId: 's-inst', ts: Date.now(), routingContext: { promptText: prompt },
  }));
  const settings = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'settings.json'), 'utf8'));
  const cmd = settings.hooks.PreCompact[0].hooks[0].command;
  const r = spawnSync('/bin/sh', ['-c', cmd], {
    cwd: proj, env: { ...env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8', timeout: 15000,
    input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: 's-inst', cwd: proj }),
  });
  return { status: r.status, stdout: r.stdout || '', previous: (r.stdout || '').split('\n').find((l) => l.startsWith('- Previous context:')) || '' };
}

beforeAll(async () => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'w92-inst-')));
  home = path.join(base, 'home');
  fs.mkdirSync(home);
  proj = path.join(base, 'a', 'app');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(proj, 'package.json'), JSON.stringify({ name: 'app' }));
  env = { ...process.env, HOME: home };
  const r = ukit(['install', '--tools=none']);
  if (r.status !== 0) throw new Error(`install failed: ${r.stdout}${r.stderr}`);
  ({ projectId } = await resolveProjectIdentity(proj, { homeDir: home, mint: false }));
}, 30000);

afterAll(() => { if (base) fs.rmSync(base, { recursive: true, force: true }); });

describe('w92 memory on the ordinary installed path', () => {
  // V5-17 #445
  it('installed memory runtime files are byte-identical to the edited template source', () => {
    for (const f of ['memory-policy.mjs', 'memory-recall.mjs', 'reinject-context.mjs', 'memory-validity.mjs']) {
      const installed = fs.readFileSync(path.join(proj, '.claude', 'ukit', 'runtime', f));
      const source = fs.readFileSync(path.join(REPO, 'template_project', '.claude', 'ukit', 'runtime', f));
      expect(installed.equals(source), f).toBe(true);
    }
    expect(typeof projectId).toBe('string');
    expect(projectId).toMatch(/^prj_/);
  });

  // V5-17 #445
  it('installed hook and source hook give the same previous context for the same store', async () => {
    await add('walrus audit log keeps ninety days');
    const installed = installedPreCompact('walrus audit log');
    const src = spawnSync(process.execPath, [HOOK], {
      input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: 's-inst' }),
      env: { ...env, CLAUDE_PROJECT_DIR: proj }, encoding: 'utf8', timeout: 8000,
    });
    const srcPrev = (src.stdout || '').split('\n').find((l) => l.startsWith('- Previous context:'));
    expect(installed.previous).toContain('ninety days');
    expect(installed.previous).toBe(srcPrev);
  });

  // V5-17 #290
  it('installed PreCompact chain and packaged CLI both follow the latest active decision', async () => {
    const old = await add('okapi release branch is develop');
    const fresh = await add('okapi release branch is main', { supersedes: [old.id] });
    const hook = installedPreCompact('okapi release branch');
    expect(hook.status).toBe(0);
    expect(hook.previous).toContain('okapi release branch is main');
    expect(hook.stdout).not.toContain('branch is develop');
    const ids = memIds(ukit(['memory', 'search', 'okapi', 'release', 'branch']).stdout);
    expect(ids).toContain(fresh.id);
    expect(ids).not.toContain(old.id);
  });

  // V5-17 #336
  it('packaged forget removes the record from the installed hook and the packaged search', async () => {
    const gone = await add('lemur nightly backup goes to bucket alpha');
    expect(installedPreCompact('lemur nightly backup').previous).toContain('bucket alpha');
    const f = ukit(['memory', 'forget', gone.id]);
    expect(f.status).toBe(0);
    expect(f.stdout).toContain(`Forgot ${gone.id}`);
    expect(memIds(ukit(['memory', 'search', 'lemur', 'backup']).stdout)).not.toContain(gone.id);
    const hook = installedPreCompact('lemur nightly backup');
    expect(hook.status).toBe(0);
    expect(hook.stdout).not.toContain('bucket alpha');
  });

  // V5-17 #359
  // V5-17 #313
  it('packaged search builds the derived index in the consumer and prunes a purged record from it', async () => {
    const keep = await add('heron cache ttl is five minutes');
    const purged = await add('heron cache key includes tenant');
    const first = memIds(ukit(['memory', 'search', 'heron', 'cache']).stdout);
    expect(first).toEqual(expect.arrayContaining([keep.id, purged.id]));
    const idxFile = bm25IndexPath(proj);
    expect(fs.existsSync(idxFile)).toBe(true);
    expect(Object.keys(JSON.parse(fs.readFileSync(idxFile, 'utf8')).entries)).toContain(purged.id);
    const p = ukit(['memory', 'purge', purged.id]);
    expect(p.stdout).toContain(`Purged ${purged.id}`);
    const second = memIds(ukit(['memory', 'search', 'heron', 'cache']).stdout);
    expect(second).toEqual([keep.id]);
    expect(Object.keys(JSON.parse(fs.readFileSync(idxFile, 'utf8')).entries)).not.toContain(purged.id);
  });

  // V5-17 #425
  it('re-running install (the ukit update project refresh) keeps memory and current retrieval', async () => {
    const r = await add('ibis feature flags live in launch config');
    const again = ukit(['install', '--tools=none']);
    expect(again.status).toBe(0);
    expect(memIds(ukit(['memory', 'search', 'ibis', 'feature', 'flags']).stdout)).toContain(r.id);
    expect(installedPreCompact('ibis feature flags').previous).toContain('launch config');
  });
});
