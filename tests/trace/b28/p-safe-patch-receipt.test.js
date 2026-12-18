// @test-size small
// Lane P safe-patch rows: the real safe-patch CLI --json receipt retains the command that produced it, its
// evidence owner (engine per detectHost semantics — CODEX_HOME alone never claims codex) and its exact status
// ('patched' / 'inapplicable'); refused patches keep exit-code semantics. Cases: 4.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAFE_PATCH, makeBase, dropBase, makeProject } from '../b27/_b-helpers.js';

let base; let n = 0;
beforeAll(() => { base = makeBase('b28p'); });
afterAll(() => dropBase(base));
const project = (files) => makeProject(base, `p${n++}`, files);
const run = (dir, env, args) => spawnSync(process.execPath, [SAFE_PATCH, ...args], {
  cwd: dir, env: { ...process.env, ...env, CLAUDE_PROJECT_DIR: dir }, encoding: 'utf8', timeout: 20_000,
});

describe('safe-patch receipt retains command, evidence owner and exact status', () => {
  it('[V5-18:329] a patched receipt names the allowed path, the one-occurrence content revision and the transformation, with command, owner and status', () => {
    const d = project({ 'src/t.js': 'const a = 1;\nconst b = 2;\n' });
    const r = run(d, { UKIT_HARNESS: 'omp' }, ['--file', 'src/t.js', '--anchor', 'const a', '--old', 'a = 1', '--new', 'a = 11', '--json']);
    expect(r.status).toBe(0);
    const rec = JSON.parse(r.stdout);
    expect(rec.file).toBe('src/t.js'); // allowed path, exactly the authorized target
    expect(rec.command).toBe('safe-patch --file src/t.js --anchor const a');
    expect(rec.evidenceOwner).toEqual({ engine: 'omp' });
    expect(rec.status).toBe('patched'); // exact resulting status
    expect(rec.sha256.before).not.toBe(rec.sha256.after); // content revision happened
    expect(fs.readFileSync(path.join(d, 'src', 't.js'), 'utf8')).toBe('const a = 11;\nconst b = 2;\n'); // one occurrence transformed
  });

  it('[V5-18:352] snapshot boundaries and writer ownership: expectSha accepted keeps owner/status; a stale snapshot is refused without a patched receipt', () => {
    const d = project({ 's.js': 'const one = 1;\n' });
    fs.writeFileSync(path.join(d, 's.js'), 'const one = 1;\n');
    const r = run(d, { UKIT_HARNESS: 'claude-code' }, ['--file', 's.js', '--anchor', 'const one', '--old', 'one = 1', '--new', 'one = 2', '--json']);
    expect(r.status).toBe(0);
    const rec = JSON.parse(r.stdout);
    expect(rec.command).toBe('safe-patch --file s.js --anchor const one');
    expect(rec.evidenceOwner).toEqual({ engine: 'claude-code' }); // the writer owns its engine identity
    expect(rec.status).toBe('patched');
    // snapshot boundary: the pre-edit digest no longer authorizes a second write on the changed bytes
    const staleSha = crypto.createHash('sha256').update('const one = 1;\n').digest('hex');
    const stale = run(d, { UKIT_HARNESS: 'claude-code' }, ['--file', 's.js', '--anchor', 'const one', '--old', 'one = 2', '--new', 'one = 3', '--expect-sha', staleSha, '--json']);
    expect(stale.status).toBe(1);
    expect(stale.stdout).toBe(''); // no patched receipt is minted for the refused writer
    expect(stale.stderr).toContain('Stale snapshot');
    expect(fs.readFileSync(path.join(d, 's.js'), 'utf8')).toBe('const one = 2;\n');
  });

  it('[V5-18:398] a refused partial edit keeps its diagnostic classification receipt with command, owner and exact inapplicable status', () => {
    const d = project({ 'bin.dat': '\x00\x01not utf8' });
    const r = run(d, { UKIT_HARNESS: 'omp' }, ['--file', 'bin.dat', '--anchor', 'x', '--old', 'x', '--new', 'y', '--json']);
    expect(r.status).toBe(1);
    const rec = JSON.parse(r.stdout);
    expect(rec.status).toBe('inapplicable'); // exact refused status
    expect(rec.reason).toBe('not-strict-utf8-text');
    expect(rec.command).toBe('safe-patch --file bin.dat --anchor x');
    expect(rec.evidenceOwner).toEqual({ engine: 'omp' });
    expect(fs.readFileSync(path.join(d, 'bin.dat'))).toEqual(Buffer.from('\x00\x01not utf8')); // untouched
  });

  it('[V5-15:352] a precise source read and edit on the current candidate keeps command, owner and exact status per invocation', () => {
    const d = project({ 'm.js': 'const cur = "v1";\nconst keep = true;\n' });
    const good = run(d, {}, ['--file', 'm.js', '--anchor', 'const keep', '--old', 'cur = "v1"', '--new', 'cur = "v2"', '--json']);
    expect(good.status).toBe(0);
    const rec = JSON.parse(good.stdout);
    expect(rec.command).toBe('safe-patch --file m.js --anchor const keep');
    expect(rec.evidenceOwner).toEqual({ engine: expect.any(String) }); // owner always named, never guessed from CODEX_HOME
    expect(rec.status).toBe('patched');
    // the same patch on the now-changed current candidate refuses with its exact status (occurrence 0)
    const again = run(d, {}, ['--file', 'm.js', '--anchor', 'const keep', '--old', 'cur = "v1"', '--new', 'cur = "v3"', '--json']);
    expect(again.status).toBe(1);
    expect(fs.readFileSync(path.join(d, 'm.js'), 'utf8')).toBe('const cur = "v2";\nconst keep = true;\n');
    expect(fs.readFileSync(path.join(d, 'm.js'), 'utf8')).not.toContain('v3');
  });
});
