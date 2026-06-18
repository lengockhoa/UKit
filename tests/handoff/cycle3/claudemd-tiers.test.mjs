/**
 * claudemd-tiers.test.mjs
 * Tests for TASK-002: "3-Tier Model Routing" section in CLAUDE.md template.
 * Reads templates/CLAUDE.md (relative to CWD = worktree root).
 * Uses node:assert/strict, exits non-zero on failure, prints "claudemd-tiers OK" on success.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const claudeMdPath = resolve(__dirname, '../../../templates/CLAUDE.md');

const rawText = readFileSync(claudeMdPath, 'utf8');

// Test 4a: "3-Tier Model Routing" section heading must be present
assert.ok(
  rawText.includes('3-Tier Model Routing'),
  'CLAUDE.md must contain "3-Tier Model Routing"'
);

// Test 4b: all three tier names must appear
assert.ok(
  rawText.includes('unic-lite'),
  'CLAUDE.md must contain "unic-lite"'
);
assert.ok(
  rawText.includes('unic-code'),
  'CLAUDE.md must contain "unic-code"'
);
assert.ok(
  rawText.includes('unic-smart'),
  'CLAUDE.md must contain "unic-smart"'
);

console.log('claudemd-tiers OK');
