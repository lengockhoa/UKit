// Test-only stand-in for the retired stale-spec-guard.sh: run the .mjs step's runHook against stdin.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const projectRoot = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const mod = await import(pathToFileURL(path.join(projectRoot, '.claude/hooks/stale-spec-guard.mjs')).href);
const out = await mod.runHook({ payloadText: fs.readFileSync(0, 'utf8'), projectRoot, env: process.env });
if (out.stdout) process.stdout.write(out.stdout);
if (out.stderr) process.stderr.write(out.stderr);
process.exitCode = out.code;
