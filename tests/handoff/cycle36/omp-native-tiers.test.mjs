#!/usr/bin/env node
/**
 * omp-native-tiers.test.mjs — TASK-001 / cycle36
 *
 * Manifest test for the omp native-tier re-seat: `template_project/.omp/config.yml`
 * must pin omp's native roles `smol`/`default`/`slow` (+ `vision`) with
 * back-compat aliases `lite`/`code`/`smart`, and all six `.omp/agents/*`
 * frontmatter must bind the native `@smol`/`@default`/`@slow`/`@vision` roles.
 *
 * Plain node:test script — vitest.config.js excludes tests/handoff/**, so run via:
 *   node --test tests/handoff/cycle36/omp-native-tiers.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const abs = (p) => path.join(ROOT, p);

const CONFIG_PATH = abs('template_project/.omp/config.yml');
const AGENTS_DIR = abs('template_project/.omp/agents');

// Neutralize the {{compact.autoCompactWindow}} placeholder before parsing, same as
// tests/consistency/ompAgentParity.test.js — raw, it parses as a nested flow mapping
// whose inner map becomes a KEY. modelRoles is unaffected.
function parseConfig() {
  const raw = fs.readFileSync(CONFIG_PATH, 'utf8').replace(/\{\{[^}]+\}\}/g, '0');
  return YAML.parse(raw);
}

function readFrontmatter(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  assert.ok(match, `no frontmatter block found in ${filePath}`);
  return YAML.parse(match[1]) || {};
}

test('case 1 — template modelRoles maps native roles to unic-* labels', () => {
  const config = parseConfig();
  assert.equal(config.modelRoles.smol, 'unic-lite');
  assert.equal(config.modelRoles.default, 'unic-code');
  assert.equal(config.modelRoles.slow, 'unic-smart');
  assert.equal(config.modelRoles.vision, 'unic-vision');
});

test('case 2 — compat aliases lite/code/smart still resolve to unic-* labels', () => {
  const config = parseConfig();
  assert.equal(config.modelRoles.lite, 'unic-lite');
  assert.equal(config.modelRoles.code, 'unic-code');
  assert.equal(config.modelRoles.smart, 'unic-smart');
});

test('case 3 — no plan/task/advisor keys and no modelRoleStorage top-level key', () => {
  const config = parseConfig();
  for (const key of ['plan', 'task', 'advisor']) {
    assert.ok(!(key in config.modelRoles), `modelRoles must not define "${key}"`);
  }
  assert.ok(!('modelRoleStorage' in config), 'config must not define top-level modelRoleStorage');
});

test('case 4 — each of the seven agents binds the expected native @role', () => {
  const expected = {
    'ukit-small-task-maintainer': '@smol',
    'feature-implementer': '@default',
    'bug-debugger': '@default',
    'handoff-planner': '@slow',
    'code-reviewer': '@slow',
    'ukit-vision-analyst': '@vision',
    'ukit-deep-reasoner': '@slow',
  };
  for (const [name, role] of Object.entries(expected)) {
    const filePath = path.join(AGENTS_DIR, `${name}.md`);
    assert.ok(fs.existsSync(filePath), `missing agent file ${name}.md`);
    const frontmatter = readFrontmatter(filePath);
    const model = String(frontmatter.model ?? '').replace(/^"|"$/g, '');
    assert.equal(model, role, `${name} must bind ${role}, got ${model}`);
  }
});
