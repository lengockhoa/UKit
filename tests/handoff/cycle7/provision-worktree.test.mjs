#!/usr/bin/env node
/**
 * provision-worktree.test.mjs — TASK-002 cases 1–8b.
 *
 * Plain node:assert/strict script per tests/handoff/cycle4/vision-gate.test.mjs
 * (vitest excludes the tests/handoff glob). Every case gets its own fs.mkdtempSync
 * sandbox; case 8 creates a REAL throwaway git worktree at an mkdtemp-derived
 * unique path + unique branch and removes it (worktree remove --force + branch -D)
 * in a finally block. Prints "provision-worktree OK" on success.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../../..'); // the worktree running this test
const SCRIPT = path.join(repoRoot, '.claude', 'ukit', 'index', 'provision-worktree.mjs');

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  ok - ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  FAIL - ${name}`);
    console.error(err && err.stack ? err.stack : err);
  }
}

function makeMainRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-main-'));
  fs.mkdirSync(path.join(root, 'node_modules', '.bin'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', 'marker.txt'), 'x');
  fs.mkdirSync(path.join(root, '.claude', 'hooks'), { recursive: true });
  for (const h of ['skill-router.sh', 'vision-gate.sh']) {
    const f = path.join(root, '.claude', 'hooks', h);
    fs.writeFileSync(f, '#!/bin/bash\necho ok\n');
    fs.chmodSync(f, 0o755);
  }
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), '{}');
  fs.mkdirSync(path.join(root, '.cache', 'index'), { recursive: true });
  fs.writeFileSync(path.join(root, '.cache', 'index', 'meta.json'), '{}');
  fs.writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'main', dependencies: { a: '1.0.0' }, devDependencies: { b: '1.0.0' } }),
  );
  return root;
}

function makeWtRoot(mainRoot) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-wt-'));
  fs.writeFileSync(path.join(root, 'package.json'), fs.readFileSync(path.join(mainRoot, 'package.json')));
  return root;
}

function runProv(wtPath, mainRoot) {
  const result = spawnSync('node', [SCRIPT, wtPath, '--main-root', mainRoot], { encoding: 'utf8', timeout: 60000 });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

// Shared, sequentially-built state for cases 1–4 and 8b ("after case 1").
const main1 = makeMainRoot();
const wt1 = makeWtRoot(main1);
const res1 = runProv(wt1, main1);

// ---------------------------------------------------------------------------
check('1: provisions all four items', () => {
  assert.equal(res1.status, 0, `stderr=${res1.stderr}`);
  const link = fs.lstatSync(path.join(wt1, 'node_modules'));
  assert.ok(link.isSymbolicLink(), 'node_modules must be a symlink');
  assert.equal(fs.realpathSync(path.join(wt1, 'node_modules')), fs.realpathSync(path.join(main1, 'node_modules')));
  for (const f of ['.claude/hooks/skill-router.sh', '.ukit/storage/config.json', '.cache/index/meta.json']) {
    assert.ok(fs.statSync(path.join(wt1, f)).isFile(), `missing ${f}`);
  }
});

// ---------------------------------------------------------------------------
check('2: .claude is a real copy, not a symlink', () => {
  assert.equal(fs.lstatSync(path.join(wt1, '.claude')).isSymbolicLink(), false);
  const probe = path.join(wt1, '.claude', 'hooks', 'x.sh');
  fs.writeFileSync(probe, 'write-through probe\n');
  fs.chmodSync(probe, 0o755); // keep case 8b's "every *.sh is 755" invariant intact
  assert.ok(!fs.existsSync(path.join(main1, '.claude', 'hooks', 'x.sh')), 'main .claude must be untouched');
});

// ---------------------------------------------------------------------------
check('3: prints one summary line per provisioned item', () => {
  const lines = res1.stdout.split('\n').filter((l) => l.trim().length > 0);
  assert.ok(lines.length >= 4, `expected >=4 summary lines, got ${lines.length}: ${JSON.stringify(lines)}`);
  for (const item of ['node_modules', '.claude', '.ukit', '.cache']) {
    assert.ok(lines.some((l) => l.includes(item)), `no summary line names ${item}`);
  }
});

// ---------------------------------------------------------------------------
check('4: second run is a clean no-op', () => {
  const targetBefore = fs.readlinkSync(path.join(wt1, 'node_modules'));
  const res2 = runProv(wt1, main1);
  assert.equal(res2.status, 0, `stderr=${res2.stderr}`);
  assert.equal(fs.readlinkSync(path.join(wt1, 'node_modules')), targetBefore);
  assert.ok(!fs.existsSync(path.join(wt1, '.claude', '.claude')), 'no nested .claude/.claude');
});

// ---------------------------------------------------------------------------
check('5: refuses to symlink when deps differ', () => {
  const main = makeMainRoot();
  const wt = makeWtRoot(main);
  fs.writeFileSync(
    path.join(wt, 'package.json'),
    JSON.stringify({ name: 'wt', dependencies: { a: '1.0.0', c: '2.0.0' }, devDependencies: { b: '1.0.0' } }),
  );
  const res = runProv(wt, main);
  assert.notEqual(res.status, 0, 'must exit non-zero on dependency drift');
  assert.match(res.stderr, /package\.json/);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'no node_modules may be created');
});

// ---------------------------------------------------------------------------
check('6: clear error on unwritable worktree dir', () => {
  const main = makeMainRoot();
  const wt = makeWtRoot(main);
  fs.chmodSync(wt, 0o555);
  let res;
  try {
    res = runProv(wt, main);
  } finally {
    fs.chmodSync(wt, 0o755);
  }
  assert.notEqual(res.status, 0, 'must exit non-zero on unwritable worktree');
  const errLines = res.stderr.split('\n').filter((l) => l.trim().length > 0);
  assert.equal(errLines.length, 1, `stderr must be one line, got: ${JSON.stringify(res.stderr)}`);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'no partial symlink left behind');
});

// ---------------------------------------------------------------------------
check('7: fails loudly when main tree has no node_modules', () => {
  const main = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-nomod-'));
  fs.mkdirSync(path.join(main, '.claude', 'hooks'), { recursive: true });
  fs.writeFileSync(path.join(main, 'package.json'), JSON.stringify({ name: 'main', dependencies: {} }));
  const wt = makeWtRoot(main);
  const res = runProv(wt, main);
  assert.notEqual(res.status, 0);
  assert.match(res.stderr, /node_modules/);
  assert.ok(!fs.existsSync(path.join(wt, 'node_modules')), 'must not create a dangling symlink');
});

// ---------------------------------------------------------------------------
check('8: provisioned worktree can run the existing mirror-parity test', () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-realwt-'));
  const suffix = path.basename(parent).slice('ukit-prov-realwt-'.length);
  const branch = `handoff/prov-test-${suffix}`;
  const wtPath = path.join(parent, 'wt');
  try {
    const add = spawnSync('git', ['worktree', 'add', '-b', branch, wtPath], { cwd: repoRoot, encoding: 'utf8' });
    assert.equal(add.status, 0, `git worktree add failed: ${add.stderr}`);
    const prov = runProv(wtPath, repoRoot);
    assert.equal(prov.status, 0, `stderr=${prov.stderr}`);
    const vg = spawnSync('node', ['tests/handoff/cycle4/vision-gate.test.mjs'], { cwd: wtPath, encoding: 'utf8', timeout: 120000 });
    assert.equal(vg.status, 0, `vision-gate failed in provisioned worktree:\n${vg.stdout}\n${vg.stderr}`);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', wtPath], { cwd: repoRoot, encoding: 'utf8' });
    spawnSync('git', ['branch', '-D', branch], { cwd: repoRoot, encoding: 'utf8' });
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
check('8b: copied hooks keep mode 755', () => {
  const hooks = fs.readdirSync(path.join(wt1, '.claude', 'hooks')).filter((h) => h.endsWith('.sh'));
  assert.ok(hooks.length >= 2, 'fixture hooks expected');
  for (const h of hooks) {
    const f = path.join(wt1, '.claude', 'hooks', h);
    assert.equal((fs.statSync(f).mode & 0o777).toString(8), '755', `${h} lost its exec bit`);
  }
});

// cleanup shared sandboxes
for (const root of [main1, wt1]) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ }
}

// ---------------------------------------------------------------------------

if (failures > 0) {
  console.error(`\n${failures} test(s) failed.`);
  process.exit(1);
}

console.log('provision-worktree OK');
