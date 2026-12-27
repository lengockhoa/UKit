// Bug hunt 5.2.93 lane 9: a config saved with a byte order mark is still read.
import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadProjectConfig } from '../../template_project/.claude/ukit/index/test-batches.mjs';

let root;
afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

describe('loadProjectConfig', () => {
  it('reads a config that starts with a byte order mark', () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l9-config-'));
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'test-batches.json'), '﻿{"exclude":["slow/**"]}');
    expect(loadProjectConfig(root)).toEqual({ exclude: ['slow/**'] });
  });
});
