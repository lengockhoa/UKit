import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { areSourceFingerprintsEqual, createSourceFingerprint } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const roots = [];
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

describe('a Python path setting and index freshness', () => {
  it('counts an added or removed pyproject.toml as a change although no code file changed', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pathcfg-'));
    roots.push(root);
    const files = [{ absolutePath: path.join(root, 'impl', 'm.py'), mtimeMs: 1, size: 1 }];
    const before = createSourceFingerprint(root, files);

    fs.writeFileSync(path.join(root, 'pyproject.toml'), '[tool.setuptools.package-dir]\nmypkg = "impl"\n');
    expect(areSourceFingerprintsEqual(before, createSourceFingerprint(root, files))).toBe(false);

    fs.rmSync(path.join(root, 'pyproject.toml'));
    expect(areSourceFingerprintsEqual(before, createSourceFingerprint(root, files))).toBe(true);
  });
});
