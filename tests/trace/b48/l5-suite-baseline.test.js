// b48 lane 5: existing regression, integration, migration, security and release suites run again on this tree and compared
// case by case with their recorded run on the published 5.2.83 commit (docs/release/evidence/v5-b48-l5-suites-5.2.83.json).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { REPO, hostless, mkBase, readJson } from './l5-installed.js';

it.skipIf(process.platform === 'win32')('V5-13:333 every case the published version passed in five kinds of suite still exists and passes', () => {
  const record = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-suites-5.2.83.json'));
  expect(Object.keys(record.suites)).toEqual(['regression', 'integration', 'migration', 'security', 'release']);
  expect([record.version, record.exit]).toEqual(['5.2.83', 0]);
  const files = Object.values(record.suites).flatMap((s) => Object.keys(s));
  const base = mkBase('suites'); const out = path.join(base, 'r.json');
  const env = { ...hostless(), HOME: base, CODEX_HOME: path.join(base, '.codex') };
  for (const k of Object.keys(env)) if (/^VITEST/.test(k)) delete env[k];
  const r = spawnSync(process.execPath, [path.join(REPO, 'node_modules/vitest/vitest.mjs'), 'run', '--maxWorkers=2', '--testTimeout=60000', '--reporter=json', `--outputFile=${out}`, ...files], { cwd: REPO, env, encoding: 'utf8', timeout: 420_000, maxBuffer: 32 * 1024 * 1024 });
  const seen = readJson(out);
  fs.rmSync(base, { recursive: true, force: true });
  const lost = [];
  for (const suite of Object.values(record.suites)) for (const [file, { cases }] of Object.entries(suite)) {
    const now = Object.fromEntries((seen.testResults.find((t) => t.name.endsWith(`/${file}`))?.assertionResults ?? []).map((a) => [a.fullName, a.status]));
    expect(Object.values(cases).every((s) => s === 'passed') && Object.keys(cases).length > 0, file).toBe(true);
    for (const c of Object.keys(cases)) if (now[c] !== 'passed') lost.push(`${file}: ${c}: ${now[c] ?? 'gone'}`);
  }
  expect(lost).toEqual([]);
  expect(r.status, r.stderr.slice(-500)).toBe(0);
}, 440_000);
