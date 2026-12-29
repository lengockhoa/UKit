import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { inspectUnattendedMode } from '../../src/core/unattendedDoctor.js';

let projectRoot;

afterEach(() => {
  fs.rmSync(projectRoot, { recursive: true, force: true });
});

describe('unattended doctor runtime config', () => {
  it('reads a config.json saved with a BOM', async () => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-hosts-doctor-'));
    fs.mkdirSync(path.join(projectRoot, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(projectRoot, '.ukit', 'storage', 'config.json'),
      '﻿{"orchestration":{"permissionMode":"interactive"}}',
    );
    const report = await inspectUnattendedMode({ projectRoot, ompPath: path.join(projectRoot, 'no-omp') });
    expect(report.summary.permissionMode).toBe('interactive');
    expect(report.checks[0].failed).toBe(false);
  });
});
