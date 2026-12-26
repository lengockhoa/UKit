#!/usr/bin/env node
// Fills a Maven repository with what the JUnit contract test needs, so the test itself can stay offline.
//   node .github/ci/full-suite/maven-kit.mjs <repository folder>
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { KITS } from '../../../tests/trace/b48/l1-adapter-contract.js';

const repo = path.resolve(process.argv[2]);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-maven-kit-'));
try {
  for (const [file, text] of Object.entries(KITS.junit.files)) { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); }
  spawnSync('mvn', ['--batch-mode', '--no-transfer-progress', `-Dmaven.repo.local=${repo}`, 'test'], { cwd: dir, stdio: 'inherit', timeout: 300_000 });
  // One case of the kit is wrong on purpose, so Maven ends red; what counts is that the cases ran.
  if (!fs.existsSync(path.join(dir, 'target/surefire-reports'))) { console.error('Maven ran no test'); process.exitCode = 1; }
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
