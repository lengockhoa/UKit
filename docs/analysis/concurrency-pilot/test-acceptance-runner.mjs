import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const control = process.env.UKIT_PILOT_CONTROL || fs.readFileSync('/tmp/ukit-pilot-control-path', 'utf8').trim();
const python = path.join(control, 'venv/bin/python');

test('frozen missing-module baseline is genuinely red under isolated Python', () => {
  const result = spawnSync(python, ['-I', path.join(here, 'run-acceptance.py'), path.join(control, 'arm2')], { encoding: 'utf8' });
  assert.equal(result.status, 2, result.stderr);
  assert.match(result.stdout, /No module named 'fixtures\.a\.slug'/);
  assert.match(result.stdout, /No module named 'fixtures\.b\.ratelimit'/);
  assert.match(result.stdout, /No module named 'fixtures\.c\.parse'/);
  assert.match(result.stdout, /No module named 'fixtures\.d\.merge'/);
});

test('runner rejects a target outside its explicit root', () => {
  const result = spawnSync(python, ['-I', path.join(here, 'run-acceptance.py'), path.join(control, 'arm2'), '../arm4'], { encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /acceptance target must be inside arm root/);
});
