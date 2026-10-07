#!/usr/bin/env node
// TASK-C97-003 execution artifact (SPEC §5 FR-003 format): matched
// before/after benchmark for the FR-004 render-vars isolated-checkout prune
// under identical disposable fixtures. Never touches real exploration
// worktrees — all fixtures are fresh tmp dirs.
//
// Usage (from repo root):
//   node docs/AI_HANDOFF/benchmark/C97-003-measure.mjs \
//     --baseline <baseline-docContracts.mjs> --fixed src/core/docContracts.js \
//     --label <name> --base-sha <sha> --out docs/AI_HANDOFF/benchmark/C97-003-samples.json
//
// For each of the two fixtures below it spawns a child runner that imports the
// implementation under test and runs runDocContractChecks({rootDir}) on the
// same fixture root — one unrecorded warmup, then five recorded samples — and
// records per-sample: exit code, elapsed ms (spawn-to-exit wall), stdout/stderr
// UTF-8 byte counts, plus medians and the environment fingerprint.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

function arg(name) {
  const index = process.argv.indexOf(`--${name}`);
  return index !== -1 ? process.argv[index + 1] : null;
}

const repoRoot = process.cwd();
const baselinePath = path.resolve(arg('baseline'));
const fixedPath = path.resolve(arg('fixed'));
const label = arg('label') || 'unlabelled';
const baseSha = arg('base-sha');
const outPath = arg('out') ? path.resolve(arg('out')) : null;

const SAMPLES = 5;
const REGISTRY_YAML = `version: 1
generated: false
description: c97-003 render scope fixture
entries:
  - id: mirror-claude-dir
    path: .claude/
    class: derived
    audience: [agent]
    owner: adapter
    source_of_truth: .claude/
    merge_strategy: skip
    load_policy: always
    validation: [manual]
    archive_policy: never
`;

function writeFixture(rootDir) {
  fs.mkdirSync(rootDir, { recursive: true });
  const write = (rel, content) => {
    const p = path.join(rootDir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content, 'utf8');
  };
  write('manifests/documentation.yaml', REGISTRY_YAML);
  write('CLAUDE.md', '# CLAUDE\nrendered instructions, fully resolved\n');
  write('AGENTS.md', '# AGENTS\nrendered agent instructions, fully resolved\n');
  write('.claude/commands/ukit/active.md', '# ukit active\nukit is up to date\n');
  // Isolated nested checkout with raw template literals (wave-evidence shape).
  write('.claude/worktrees/agent-bench/CHANGELOG.md', '# Changelog\n{{constructor}} unreleased\n');
  write('.claude/worktrees/agent-bench/docs/ARCHIVE.md', '# Archive\n{{token}} placeholder\n');
  for (let i = 0; i < 40; i++) {
    write(`.claude/worktrees/agent-bench/docs/notes/note-${String(i).padStart(2, '0')}.md`, `# note ${i}\nbody only, no placeholders\n`);
  }
  return rootDir;
}

// Child runner: imports the implementation under test, runs the check, prints
// one compact JSON verdict line. Written next to the baseline snapshot so the
// bare 'yaml' import resolves against the repo's node_modules.
function writeRunner(dir) {
  const runnerPath = path.join(dir, 'c97-003-run-check.mjs');
  fs.writeFileSync(
    runnerPath,
    `import { pathToFileURL } from 'node:url';
import process from 'node:process';
const implPath = process.argv[2];
const rootDir = process.argv[3];
const mod = await import(pathToFileURL(implPath).href);
const result = await mod.runDocContractChecks({ rootDir });
const render = result.checks.find((c) => c.id === 'render-vars');
process.stdout.write(JSON.stringify({
  passed: render.passed,
  detailBytes: Buffer.byteLength(render.detail ?? '', 'utf8'),
  errors: result.summary.errors,
  namesActive: (render.detail ?? '').includes('.claude/commands/ukit/active.md'),
}) + '\\n');
`,
    'utf8',
  );
  return runnerPath;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Scratch dir INSIDE the repo so the baseline snapshot's bare 'yaml' import
// resolves; unique mkdtemp under gitignored node_modules/.cache — never wipes
// caller-supplied paths — and removed at the end.
const scratchDir = fs.mkdtempSync(path.join(repoRoot, 'node_modules', '.cache', 'c97-003-measure-'));
const runnerPath = writeRunner(scratchDir);

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-003-bench-'));
writeFixture(fixtureRoot);
const fixtureShaBefore = sha256(path.join(fixtureRoot, '.claude/worktrees/agent-bench/CHANGELOG.md'));

const IMPLS = [
  { side: 'before', implPath: baselinePath },
  { side: 'after', implPath: fixedPath },
];

const FIXTURES = [
  {
    name: 'nested-claude-worktree-contamination',
    // FR-004 happy target: nested raw literals must NOT fail the checkout.
    expectPassed: true,
  },
  {
    name: 'active-artifact-unresolved-plus-noise',
    // Same fixture, negative surface: activate an unresolved variable in the
    // REAL active artifact; it must keep failing on both sides.
    activate: () => {
      fs.writeFileSync(
        path.join(fixtureRoot, '.claude/commands/ukit/active.md'),
        '# active\n{{ukit.version}}\n',
        'utf8',
      );
    },
    expectPassed: false,
  },
];

const results = {
  label,
  command: `node docs/AI_HANDOFF/benchmark/C97-003-measure.mjs --baseline <baseline> --fixed src/core/docContracts.js (child runner: runDocContractChecks on fixture root ${path.basename(fixtureRoot)})`,
  baselineSha256: sha256(baselinePath),
  fixedSha256: sha256(fixedPath),
  baseSha: baseSha || null,
  fixtures: [],
};

try {
  for (const fixture of FIXTURES) {
    if (fixture.activate) fixture.activate();
    const sides = {};
    for (const impl of IMPLS) {
      // one unrecorded warmup
      spawnSync(process.execPath, [runnerPath, impl.implPath, fixtureRoot], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 60000,
      });
      const samples = [];
      for (let i = 0; i < SAMPLES; i++) {
        const startedAt = process.hrtime.bigint();
        const run = spawnSync(process.execPath, [runnerPath, impl.implPath, fixtureRoot], {
          cwd: repoRoot,
          encoding: 'utf8',
          timeout: 60000,
        });
        const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        samples.push({
          exitCode: Number.isFinite(run.status) ? run.status : 1,
          elapsedMs: Math.round(elapsedMs * 1000) / 1000,
          stdoutBytes: Buffer.byteLength(run.stdout ?? '', 'utf8'),
          stderrBytes: Buffer.byteLength(run.stderr ?? '', 'utf8'),
          verdict: (run.stdout ?? '').trim(),
          stderrExcerpt: (run.stderr ?? '').slice(0, 300),
        });
      }
      sides[impl.side] = {
        samples,
        medianElapsedMs: median(samples.map((s) => s.elapsedMs)),
        maxElapsedMs: Math.max(...samples.map((s) => s.elapsedMs)),
        medianStdoutBytes: median(samples.map((s) => s.stdoutBytes)),
        medianStderrBytes: median(samples.map((s) => s.stderrBytes)),
        verdicts: samples.map((s) => JSON.parse(s.verdict)),
        exitCodes: samples.map((s) => s.exitCode),
      };
    }
    results.fixtures.push({
      fixture: fixture.name,
      expectPassed: fixture.expectPassed,
      before: sides.before,
      after: sides.after,
      verdictParity: {
        beforePassed: sides.before.verdicts[0].passed,
        afterPassed: sides.after.verdicts[0].passed,
        afterNamesActive: sides.after.verdicts[0].namesActive,
      },
    });
  }
  // Fixture preservation: the checker never mutates the nested worktree fixture.
  results.fixturePreserved =
    fixtureShaBefore === sha256(path.join(fixtureRoot, '.claude/worktrees/agent-bench/CHANGELOG.md')) &&
    fs.existsSync(path.join(fixtureRoot, '.claude/worktrees/agent-bench/docs/ARCHIVE.md'));

  results.environment = {
    node: process.version,
    platform: `${os.platform()} ${os.release()} ${os.arch()}`,
    measuredAt: new Date().toISOString(),
  };

  if (outPath) fs.writeFileSync(outPath, `${JSON.stringify(results, null, 2)}\n`, 'utf8');
  console.log(JSON.stringify(results, null, 2));
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
  fs.rmSync(scratchDir, { recursive: true, force: true });
}
