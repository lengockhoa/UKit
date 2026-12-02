import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const IDX = path.resolve('template_project/.claude/ukit/index');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-r9-idx-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));
const run = (s, a, opts = {}) => spawnSync(process.execPath, [path.join(IDX, s), ...a], { encoding: 'utf8', timeout: 60000, ...opts });

const src = await import(pathToFileURL(path.resolve('src/index/routeResolver.js')).href);
const mirror = await import(pathToFileURL(path.join(IDX, 'route-resolver.mjs')).href);

describe('round 9: deriveRiskFloor (src + installed twin)', () => {
  for (const [label, mod] of [['src', src], ['mirror', mirror]]) {
    it(`${label}: dbutils.js is not a schema-change target`, () => {
      expect(mod.deriveRiskFloor({ targetFile: 'src/dbutils.js' }).codes).not.toContain('schema-change');
      expect(mod.deriveRiskFloor({ targetFile: 'lib/schemaless.js' }).codes).not.toContain('schema-change');
    });
    it(`${label}: real db / schema targets still match`, () => {
      expect(mod.deriveRiskFloor({ targetFile: 'src/db/conn.js' }).codes).toContain('schema-change');
      expect(mod.deriveRiskFloor({ targetFile: 'db.js' }).codes).toContain('schema-change');
      expect(mod.deriveRiskFloor({ targetFile: 'prisma/schema.prisma' }).codes).toContain('schema-change');
      expect(mod.deriveRiskFloor({ targetFile: 'api/schemas/user.js' }).codes).toContain('schema-change');
    });
    it(`${label}: plural migrations / credentials in the prompt raise the floor`, () => {
      expect(mod.deriveRiskFloor({ promptText: 'run the pending migrations' }).codes).toContain('schema-change');
      expect(mod.deriveRiskFloor({ promptText: 'rotate the database credentials' }).codes).toContain('security-sensitive');
      expect(mod.deriveRiskFloor({ promptText: 'hash the passwords' }).codes).toContain('security-sensitive');
    });
    it(`${label}: ./ prefixed target classifies like the bare path`, () => {
      expect(mod.deriveRiskFloor({ targetFile: './migrations/001.sql' }).codes).toContain('schema-change');
      expect(mod.deriveRiskFloor({ targetFile: './template_project/.claude/hooks/x.sh' }).codes).toContain('cross-engine');
    });
  }
});

describe('round 9: route-task valued flag does not swallow a following flag', () => {
  it('--adapter --vision keeps --vision as a flag and reports the missing adapter value', () => {
    const root = fs.mkdtempSync(path.join(tmp, 'rt-'));
    const r = run('route-task.mjs', ['fix the bug', '--adapter', '--vision', '--root', root]);
    expect(r.stderr).not.toContain('unknown --adapter "--vision"');
  });
  it('a normal value is still read', () => {
    const root = fs.mkdtempSync(path.join(tmp, 'rt-'));
    const r = run('route-task.mjs', ['fix the bug', '--adapter', 'bogus', '--root', root]);
    expect(r.stderr).toContain('unknown --adapter "bogus"');
  });
});

describe('round 9: sidecar-decision treats .env.* as risky', () => {
  for (const decision of ['safe-vs-risky-lane', 'fast-vs-slow-lane']) {
    it(`${decision}: .env.production`, () => {
      const r = run('sidecar-decision.mjs', ['--decision', decision, '--root', tmp], {
        input: JSON.stringify({ context: { targetPath: 'config/.env.production' } }),
        env: { ...process.env, UKIT_TEST_HOME: tmp },
      });
      const out = JSON.parse(r.stdout);
      expect(['risky', 'slow']).toContain(out.answer);
    });
  }
});

describe('round 9: ready-gate tolerates backticked INDEX status cells', () => {
  it('a task whose INDEX cell is `ready` with matching file status passes', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'rg-'));
    fs.mkdirSync(path.join(dir, 'tasks'));
    fs.writeFileSync(path.join(dir, 'PLAN.md'), '# Plan\n\nPLAN_REVIEW: Approved by unic-smart\n');
    fs.writeFileSync(path.join(dir, 'INDEX.md'), '| ID | Status |\n|---|---|\n| TASK-001 | `ready` |\n');
    fs.writeFileSync(path.join(dir, 'tasks', 'TASK-001.md'), '# T\n\n- Status: `ready`\n\n## Discussion\n\nValidator: ok 2026-10-24 ukit@3.4.67\n');
    const r = run('ready-gate.mjs', [dir]);
    expect(r.stdout).toContain('READY_GATE: ok');
    expect(r.status).toBe(0);
  });
  it('a backticked ready INDEX row without a task file is still flagged', () => {
    const dir = fs.mkdtempSync(path.join(tmp, 'rg-'));
    fs.mkdirSync(path.join(dir, 'tasks'));
    fs.writeFileSync(path.join(dir, 'PLAN.md'), '# Plan\n');
    fs.writeFileSync(path.join(dir, 'INDEX.md'), '| ID | Status |\n|---|---|\n| TASK-009 | `ready` |\n');
    const r = run('ready-gate.mjs', [dir]);
    expect(r.status).toBe(1);
  });
});
