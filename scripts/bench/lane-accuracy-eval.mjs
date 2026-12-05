#!/usr/bin/env node
// Lane/playbook accuracy on the HELD-OUT corpus (labels written from lane definitions, never tuned
// against router code). Deterministic: real deriveTaskRoute on a seeded fixture project.
// Usage: node scripts/bench/lane-accuracy-eval.mjs [--json] [--corpus held-out|v3]
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { HELD_OUT_ROUTE_CORPUS } from '../../tests/fixtures/heldOutRouteCorpus.js';
import { V3_ROUTE_CORPUS } from '../../tests/fixtures/v3RouteCorpus.js';

const FILES = {
  'src/core/fileOps.js': 'export function writeFileAtomic(input) { return input; }\n',
  'src/core/applyPlan.js': 'export function applyPlan(plan) { return plan; }\n',
  'src/core/runInstallPipeline.js': 'export function runInstallPipeline() { return true; }\n',
  'src/pages/AdminHome.js': 'export function AdminHome() { return true; }\n',
  'src/utils/format.js': 'export function format(v) { return String(v); }\n',
  'src/api/auth/login.js': 'export async function login() { return { ok: true }; }\n',
  'src/db/migrations/001_init.sql': 'CREATE TABLE sessions (id text);\n',
  'src/db/migrations/002_drop_sessions.sql': 'DROP TABLE sessions;\n',
  '.claude/hooks/skill-router.sh': '#!/bin/bash\necho skill-router\n',
  'template_project/.claude/ukit/index/route-task.mjs': 'export function routeTask() { return true; }\n',
  'template_project/ukit/storage/config.json': '{ "version": "1.4.2" }\n',
};

export async function seedFixture(extraPaths = []) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lane-eval-'));
  await fs.mkdir(path.join(dir, '.claude', 'skills'), { recursive: true });
  await fs.writeFile(path.join(dir, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest', lint: 'eslint .' } }));
  const all = { ...FILES };
  for (const p of extraPaths) if (p && !all[p]) all[p] = 'export default true;\n';
  for (const [rel, body] of Object.entries(all)) {
    await fs.mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await fs.writeFile(path.join(dir, rel), body);
  }
  await buildCodeIndex({ rootDir: dir });
  return dir;
}

export async function evaluateLanes(corpus = HELD_OUT_ROUTE_CORPUS) {
  const dir = await seedFixture(corpus.map((c) => c.targetFile));
  const rows = [];
  try {
    for (const c of corpus) {
      const route = await deriveTaskRoute({ rootDir: dir, promptText: c.prompt, commandText: c.commandText ?? '', targetFile: c.targetFile, commandNamespace: '.codex' });
      const mode = route.routingContext?.executionMode ?? null;
      const playbook = route.routeSummary?.playbookId ?? route.playbookId ?? null;
      rows.push({ id: c.id ?? c.name, lang: c.lang, expectedMode: c.expectedMode, mode, ok: mode === c.expectedMode,
        expectedPlaybook: c.expectedPlaybook, playbook, playbookOk: c.expectedPlaybook === undefined ? null : (c.expectedPlaybook ?? null) === playbook });
    }
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const byLane = {};
  for (const r of rows) {
    byLane[r.expectedMode] ??= { n: 0, ok: 0 };
    byLane[r.expectedMode].n += 1; byLane[r.expectedMode].ok += r.ok ? 1 : 0;
  }
  const pb = rows.filter((r) => r.playbookOk !== null);
  return {
    cases: rows.length, laneAccuracy: pct(rows.filter((r) => r.ok).length, rows.length),
    vi: pct(rows.filter((r) => r.lang === 'vi' && r.ok).length, rows.filter((r) => r.lang === 'vi').length),
    playbookAccuracy: pct(pb.filter((r) => r.playbookOk).length, pb.length),
    byLane, misses: rows.filter((r) => !r.ok).map(({ id, expectedMode, mode }) => ({ id, expectedMode, mode })), rows,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const corpus = process.argv.includes('v3') ? V3_ROUTE_CORPUS : HELD_OUT_ROUTE_CORPUS;
  const res = await evaluateLanes(corpus);
  const { rows, ...summary } = res;
  console.log(JSON.stringify(process.argv.includes('--json') ? res : summary, null, process.argv.includes('--json') ? 2 : 0));
}
