import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import * as src from '../../src/index/verificationPlan.js';
import * as tpl from '../../template_project/.claude/ukit/index/verification-plan.mjs';

const INDEX_DIR = path.resolve('template_project/.claude/ukit/index');

describe('deriveVerificationPlan single source (V5-13)', () => {
  it('src re-exports the template module (same function identity)', () => {
    expect(src.deriveVerificationPlan).toBe(tpl.deriveVerificationPlan);
    expect(src.deriveCargoCommands).toBe(tpl.deriveCargoCommands);
    expect(src.parseCargoPackageName).toBe(tpl.parseCargoPackageName);
  });

  it.each(['verify-context.mjs', 'route-task.mjs'])('%s imports instead of redefining', async (file) => {
    const body = await fs.readFile(path.join(INDEX_DIR, file), 'utf8');
    expect(body).not.toMatch(/function\s+deriveVerificationPlan\s*\(/);
    expect(body).toMatch(/import\s*\{[^}]*\bderiveVerificationPlan\b[^}]*\}\s*from\s*'\.\/verification-plan\.mjs'/);
  });
});

describe('template path produces nested-crate cargo commands', () => {
  let root;
  beforeEach(async () => { root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-vp-parity-')); });
  afterEach(async () => { await fs.rm(root, { recursive: true, force: true }); });

  it('uses --manifest-path when there is no root Cargo.toml', async () => {
    await fs.mkdir(path.join(root, 'native/src'), { recursive: true });
    await fs.writeFile(path.join(root, 'native/Cargo.toml'), '[package]\nname = "hashlib"\nversion = "0.1.0"\n');
    await fs.writeFile(path.join(root, 'native/src/hash.rs'), 'pub fn h() {}\n');
    const plan = await tpl.deriveVerificationPlan({ rootDir: root, targetFile: 'native/src/hash.rs', taskType: 'simple' });
    expect(plan.commands.some((c) => c.includes('--manifest-path native/Cargo.toml'))).toBe(true);
  });
});
