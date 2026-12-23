// The failures to build a test environment that earlier releases reported, each with the test that would notice it again.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { parse } from 'yaml';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { changedPaths } from '../../../scripts/bench/uve-shadow-select.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const record = JSON.parse(read('docs/release/evidence/v5-b48-l1-known-environment-failures.json'));
const logs = ['CHANGELOG.md', ...fs.readdirSync(path.join(ROOT, 'docs/archive')).filter((f) => /^CHANGELOG-.*\.md$/.test(f)).map((f) => `docs/archive/${f}`)].map(read);
const newer = (v) => { const a = v.split('.').map(Number); const b = record.through.split('.').map(Number); const i = a.findIndex((n, k) => n !== b[k]); return i >= 0 && a[i] > b[i]; };
let dir;
beforeAll(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-known-env-')); });
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
const git = (cwd, ...args) => spawnSync('git', args, { cwd, encoding: 'utf8' });

describe('known environment failures', () => {
  it('UVE:300 every line of the changelogs that names such a failure is mapped to a test or set aside with a reason', () => {
    const signals = new RegExp(record.signals); const aside = new Set(record.notEnvironment.map((n) => n.line)); const unknown = [];
    let hits = 0;
    for (const text of logs) {
      let skip = false;
      for (const line of text.split('\n')) {
        const head = /^## v?(\d+\.\d+\.\d+)/.exec(line); if (head) skip = newer(head[1]);
        if (skip || !signals.test(line)) continue;
        hits += 1;
        if (!record.failures.some((f) => line.includes(f.quote)) && !aside.has(createHash('sha256').update(line).digest('hex').slice(0, 16))) unknown.push(line.slice(0, 120));
      }
    }
    expect(unknown).toEqual([]);
    expect(hits).toBeGreaterThan(50);
    expect(record.notEnvironment.every((n) => n.reason.length > 20)).toBe(true);
  });

  it('UVE:300 every known failure is a sentence of a changelog and has a test that exists and is not skipped', () => {
    expect(record.failures).toHaveLength(21);
    for (const f of record.failures) {
      expect(logs.some((t) => t.includes(f.quote)), f.quote).toBe(true);
      const line = read(f.test).split('\n').find((l) => l.includes(f.title));
      expect(line, `${f.test}: ${f.title}`).toMatch(/^\s*it(\.skipIf\(process\.platform === 'win32'\))?\(/);
    }
  });

  it('UVE:300 the temporary copy of its configuration that the test runner writes does not change the candidate, a source of the same name does', () => {
    const repo = path.join(dir, 'candidate'); fs.mkdirSync(path.join(repo, 'src'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, '.gitignore'), path.join(repo, '.gitignore')); fs.writeFileSync(path.join(repo, 'src/a.js'), '1\n');
    git(repo, 'init', '-q'); git(repo, 'add', '-A');
    const before = candidateFingerprint(repo);
    fs.writeFileSync(path.join(repo, 'vitest.config.js.timestamp-1-a.mjs'), 'x');
    expect(candidateFingerprint(repo)).toBe(before);
    fs.writeFileSync(path.join(repo, 'src/vitest.config.js.timestamp-1-a.mjs'), 'x');
    expect(candidateFingerprint(repo)).not.toBe(before);
  });

  it.skipIf(process.platform === 'win32')('UVE:300 the queue folder of an outer verification does not reach the phases of an inner one', () => {
    const repo = path.join(dir, 'verify'); const bin = path.join(dir, 'bin'); const seen = path.join(dir, 'seen.txt');
    fs.mkdirSync(repo); fs.mkdirSync(bin); fs.writeFileSync(path.join(repo, 'a.js'), '1\n'); git(repo, 'init', '-q'); git(repo, 'add', '-A');
    for (const name of ['yarn', 'npm']) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\necho "[$UKIT_CORE_QUEUE_DIR]" >> "$SEEN"\nexit 1\n`, { mode: 0o755 });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/verify-release.mjs')], { cwd: repo, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, SEEN: seen, UKIT_CORE_QUEUE_DIR: path.join(dir, 'outer-queue') } });
    expect(r.status).toBe(1);
    const phases = fs.readFileSync(seen, 'utf8').trim().split('\n');
    expect(phases.length).toBeGreaterThan(0);
    expect(phases.filter((p) => p !== '[]')).toEqual([]);
  });

  it('UVE:300 the linked dependency folder of the comparison run is not a changed file', () => {
    expect(changedPaths('src/a.js\n', 'node_modules\n.ukit/x\n.cache/y\nsrc/node_modules.js\n')).toEqual(['src/a.js', 'src/node_modules.js']);
  });

  it('UVE:300 a test process works in the temporary folder of its run, not in the shared one', () => {
    expect(path.basename(path.dirname(os.tmpdir()))).toMatch(/^ukit-test-run-/);
    expect(path.resolve(os.tmpdir())).not.toBe(path.resolve(process.env.UKIT_REAL_TMPDIR));
    expect(path.resolve(process.env.HOME ?? process.env.USERPROFILE).startsWith(path.resolve(os.tmpdir()))).toBe(true);
  });

  it('UVE:300 every module the installed index imports is in the installation list', () => {
    const items = parse(read('manifests/platform.full.yaml')).items.filter((i) => i.type !== 'link').map((i) => String(i.sourceTemplate));
    const base = path.join(ROOT, 'template_project'); const missing = [];
    for (const folder of ['.claude/ukit/index', '.claude/ukit/runtime', '.claude/hooks']) {
      for (const f of fs.readdirSync(path.join(base, folder)).filter((n) => n.endsWith('.mjs'))) {
        for (const m of fs.readFileSync(path.join(base, folder, f), 'utf8').matchAll(/(?:^\s*(?:import|export)\b[^;'"]*|\bimport\()['"](\.{1,2}\/[^'"]+)['"]/gm)) {
          const target = path.posix.join(folder, m[1]);
          if (!items.some((i) => target === i || target.startsWith(`${i.replace(/\/$/, '')}/`))) missing.push(`${f} -> ${target}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('UVE:300 no shipped runtime module carries an unrendered token of the template', () => {
    const base = path.join(ROOT, 'template_project/.claude/ukit'); const found = [];
    for (const f of fs.readdirSync(base, { recursive: true }).filter((n) => /\.(mjs|js|sh)$/.test(n))) if (/\{\{\s*project\.\w+\s*\}\}/.test(fs.readFileSync(path.join(base, f), 'utf8'))) found.push(f);
    expect(found).toEqual([]);
  });
});
