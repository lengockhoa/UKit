// @test-size small
// reconcile asks the destination the effect actually lands on: a pushed tag on the remote, a publish by the version
// the intent names, and never reads "present" as success for a removal. Real git, a real bare remote; the registry
// probe is recorded, not contacted.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { destinationFromProject, reconcile } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

let base; let repo; let dest;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-dest-'));
  repo = path.join(base, 'repo');
  execFileSync('git', ['init', '-q', '--bare', path.join(base, 'origin.git')]);
  execFileSync('git', ['init', '-q', '-b', 'main', repo]);
  git('remote', 'add', 'origin', path.join(base, 'origin.git'));
  git('-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '--allow-empty', '-m', 'seed');
  git('tag', 'v1.2.3');
  dest = destinationFromProject(repo, { registry: false });
});
afterEach(() => fs.rmSync(base, { recursive: true, force: true }));

const ask = (action, opts = {}) => {
  const st = {
    candidate: null, jobs: [], releases: [],
    mutations: [{ id: 'm1', action, target: null, status: 'unknown' }],
  };
  const r = reconcile(st, { destination: dest, ...opts });
  return `${r.mismatches.at(-1)} || ${r.actions.at(-1)}`;
};

describe('destination consulted for an unreceipted intent', () => {
  it('a tag push is judged by the remote, not by the local tag', () => {
    expect(ask('git push origin tag v1.2.3')).toContain('run ukit mission plan receipt m1 absent');
    git('push', '-q', 'origin', 'v1.2.3');
    expect(ask('git push origin tag v1.2.3')).toMatch(/origin has refs\/tags\/v1\.2\.3.*run ukit mission plan receipt m1 success;/);
  });

  it('an unreachable remote stays unknown: neither success nor absent is claimed', () => {
    git('remote', 'set-url', 'origin', path.join(base, 'gone.git'));
    const out = ask('git push origin tag v1.2.3');
    expect(out).not.toContain('it SHOWS the effect');
    expect(out).not.toContain('does NOT show the effect');
    expect(out).toContain('success|absent');
  });

  it('a removal is never confirmed because the target is still there', () => {
    for (const action of ['git tag -d v1.2.3', 'delete tag v1.2.3']) {
      expect(ask(action), action).not.toContain('it SHOWS the effect');
      expect(ask(action), action).toContain('success|absent');
    }
  });

  it('a publish is looked up by the version the intent names, not the one being reconciled', () => {
    const asked = [];
    dest = { packageName: 'pkg', registry: (spec) => { asked.push(spec); return { consulted: true, exists: spec === 'pkg@5.0.1', detail: spec }; } };
    expect(ask('npm publish 5.0.0', { version: '5.0.1' })).toContain('run ukit mission plan receipt m1 absent');
    expect(ask('npm publish other@2.0.0', { version: '5.0.1' })).toContain('run ukit mission plan receipt m1 absent');
    expect(ask('npm publish', { version: '5.0.1' })).toContain('run ukit mission plan receipt m1 success;');
    expect(asked).toEqual(expect.arrayContaining(['pkg@5.0.0', 'other@2.0.0', 'pkg@5.0.1']));
  });
});
