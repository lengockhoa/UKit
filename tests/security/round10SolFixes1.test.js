import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as B from '../../template_project/.claude/ukit/security/batch.mjs';
import { classifyPath, classifyDetail, isManifest } from '../../template_project/.claude/ukit/security/protect.mjs';
import { changedFiles } from '../../template_project/.claude/ukit/security/discover.mjs';
import { assessIncident } from '../../template_project/.claude/ukit/security/incident.mjs';
import { makeRepo, rm, wr, git } from './_fixture.js';

let root; const tmps = [];
afterEach(() => { vi.restoreAllMocks(); if (root) rm(root); root = null; for (const t of tmps.splice(0)) fs.rmSync(t, { recursive: true, force: true }); });
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'r10s1-'))); tmps.push(d); return d; };
const FIXED = 'export function getUser(db, id) {\n  return db.query("SELECT * FROM users WHERE id=?", [id]);\n}\n';

function setup(findings = [{ id: 'F1', file: 'src/routes/user.js', title: 'SQL injection', status: 'open' }]) {
  root = makeRepo();
  const p = B.proposeBatches(findings, { root });
  const saved = B.saveBatch(root, p.batches[0]);
  B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash });
  expect(B.startBatch(root, saved.id).ok).toBe(true);
  return saved.id;
}

describe('R-e43250d4 rollback symlink rm failure', () => {
  it('does not write through a detected link when rm fails; reports error', () => {
    const id = setup();
    const outside = path.join(tmp(), 'victim.txt'); fs.writeFileSync(outside, 'VICTIM');
    const target = path.join(root, 'src/routes/user.js');
    fs.rmSync(target); fs.symlinkSync(outside, target);
    B.validateBatch(root, id);
    const real = fs.rmSync;
    vi.spyOn(fs, 'rmSync').mockImplementation((p, o) => { if (p === target) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); return real(p, o); });
    const r = B.rollbackBatch(root, id);
    expect(fs.readFileSync(outside, 'utf8')).toBe('VICTIM');
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r.errors || r.conflicts)).toContain('src/routes/user.js');
  });
});

describe('R-65b7a0c4 unprotected globs are case-sensitive', () => {
  const reg = { version: 1, protected: ['src/core/**'], businessLogic: [], unprotected: ['src/routes/**'] };
  it('exact case unprotected', () => expect(classifyPath('src/routes/a.js', reg)).toBe('unprotected'));
  it('different case is not unprotected', () => expect(classifyPath('SRC/Routes/a.js', reg)).not.toBe('unprotected'));
  it('protected still case-insensitive', () => expect(classifyPath('SRC/Core/x.js', reg)).toBe('protected'));
});

describe('R-df65287b requirements/ dir is a manifest', () => {
  it.each(['requirements/dev.txt', 'requirements.txt', 'svc/requirements/base.txt'])('isManifest %s', (f) => expect(isManifest(f)).toBe(true));
  it('classify requirements/dev.txt like requirements.txt', () => {
    const reg = { version: 1, protected: [], businessLogic: [], unprotected: ['**'] };
    expect(classifyPath('requirements/dev.txt', reg)).toBe(classifyPath('requirements.txt', reg));
    expect(classifyPath('requirements/dev.txt', reg)).toBe('protected');
  });
  it('validateBatch flags integration removal in requirements/dev.txt', () => {
    root = makeRepo(); wr(root, 'requirements/dev.txt', 'flask==1\nrequests==2\n'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'r');
    const b = { id: 'x', title: 't', files: { modify: ['requirements/dev.txt'], create: [] }, findings: [], depOps: [{ name: 'flask', from: '1', to: '2' }], requirements: 'r' };
    const p = B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', title: 'SQL injection', status: 'open' }], { root });
    const saved = B.saveBatch(root, { ...p.batches[0], files: { modify: ['requirements/dev.txt'], create: [] }, depOps: b.depOps });
    B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash });
    expect(B.startBatch(root, saved.id).ok).toBe(true);
    wr(root, 'requirements/dev.txt', 'flask==2\n');
    const v = B.validateBatch(root, saved.id);
    expect(v.violations.map((x) => x.type)).toContain('integration-removed');
  });
  it('validateBatch flags integration removal in a -r include target (svc/common.txt)', () => {
    root = makeRepo(); wr(root, 'svc/api/requirements.txt', '-r ../common.txt\n'); wr(root, 'svc/common.txt', 'flask==1\nrequests==2\n'); git(root, 'add', '-A'); git(root, 'commit', '-qm', 'r');
    const depOps = [{ name: 'flask', from: '1', to: '2' }];
    const p = B.proposeBatches([{ id: 'F1', file: 'src/routes/user.js', title: 'SQL injection', status: 'open' }], { root });
    const saved = B.saveBatch(root, { ...p.batches[0], files: { modify: ['svc/common.txt'], create: [] }, depOps });
    B.approveBatch(root, saved.id, { by: 'owner', hash: saved.hash });
    expect(B.startBatch(root, saved.id).ok).toBe(true);
    wr(root, 'svc/common.txt', 'flask==2\n');
    expect(B.validateBatch(root, saved.id).violations.map((x) => x.type)).toContain('integration-removed');
  });
  it('a truncated include scan fails closed for .txt files (201 manifests, include only in the last)', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo();
    for (let i = 0; i < 201; i++) wr(root, `m${String(i).padStart(3, '0')}/requirements.txt`, i === 200 ? '-r ../common.txt\n' : 'x==1\n');
    wr(root, 'common.txt', 'flask==1\n');
    const set = P.requirementIncludeTargets(root);
    expect(set.has('common.txt') || set.truncated === true).toBe(true);
    expect(P.classifyDetail('common.txt', { unprotected: ['**'] }, { root }).class).toBe('protected');
    expect(P.isRequirementsFile('common.txt', root)).toBe(true);
  });
  it('truncated scan also protects non-.txt include targets; deep requirements are discovered', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    const deep = Array.from({ length: 14 }, (_, i) => `d${i}`).join('/');
    root = makeRepo(); wr(root, `${deep}/requirements.txt`, '-c ../pins.in\n'); wr(root, `${deep.split('/').slice(0, -1).join('/')}/pins.in`, 'x==1\n');
    expect(P.requirementIncludeTargets(root).has(`${deep.split('/').slice(0, -1).join('/')}/pins.in`)).toBe(true);
  });
  it('quoted include targets with spaces are followed; an unparseable include directive fails closed', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo();
    wr(root, 'requirements.txt', '-r "deps/constraints file.txt"\n-c \'pins.in\'\n');
    wr(root, 'deps/constraints file.txt', 'x==1\n'); wr(root, 'pins.in', 'y==1\n');
    const set = P.requirementIncludeTargets(root);
    expect(set.has('deps/constraints file.txt')).toBe(true);
    expect(set.has('pins.in')).toBe(true);
    expect(set.truncated).not.toBe(true);
    expect(P.isRequirementsFile('deps/constraints file.txt', root)).toBe(true);
    wr(root, 'requirements.txt', '-r "unterminated file.txt\n');
    expect(P.requirementIncludeTargets(root).truncated).toBe(true);
  });
  it('backslash-continued includes are joined; ${VAR} include targets fail closed', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo();
    wr(root, 'requirements.txt', '-r \\\ndeps/pins.txt\n'); wr(root, 'deps/pins.txt', 'x==1\n');
    const set = P.requirementIncludeTargets(root);
    expect(set.has('deps/pins.txt')).toBe(true);
    expect(set.truncated).not.toBe(true);
    wr(root, 'requirements.txt', '-r ${CONSTRAINT_FILE}\n');
    expect(P.requirementIncludeTargets(root).truncated).toBe(true);
    expect(P.classifyDetail('deps/pins.txt', { unprotected: ['**'] }, { root }).class).toBe('protected');
  });
  it.each([
    ['option before include', '--no-index -r deps.in\n'],
    ['abbreviated long option', '--require deps.in\n'],
    ['attached short option with escape', '-rdeps\\ file.in\n'],
    ['env var as the whole directive', '${INCLUDE}\n'],
    ['env var after an option', '--no-index ${OPT}\n'],
  ])('ambiguous include form fails closed: %s', async (_n, body) => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo(); wr(root, 'requirements.txt', body); wr(root, 'deps.in', 'x==1\n');
    expect(P.requirementIncludeTargets(root).truncated).toBe(true);
    expect(P.classifyDetail('deps.in', { unprotected: ['**'] }, { root }).class).toBe('protected');
  });
  it('file: URLs, in-repo absolute paths and comment-ending-in-backslash are handled like pip', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    const { pathToFileURL } = await import('node:url');
    root = makeRepo();
    wr(root, 'requirements.txt', `-r ${pathToFileURL(path.join(root, 'a.in')).href}\n-c ${path.join(root, 'b.in')}\n# note \\\n-r c.in\nflask==1 --hash=sha256:abc\npkg @ https://\${TOKEN}@host/p.whl\n`);
    for (const f of ['a.in', 'b.in', 'c.in']) wr(root, f, 'x==1\n');
    const set = P.requirementIncludeTargets(root);
    expect([...set].sort()).toEqual(['a.in', 'b.in', 'c.in']);
    expect(set.truncated).not.toBe(true);
  });
  it('bare CR line endings split like Python splitlines', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo(); wr(root, 'requirements.txt', 'requests\r-r secret.txt\r'); wr(root, 'secret.txt', 'x==1\n');
    expect(P.requirementIncludeTargets(root).has('secret.txt')).toBe(true);
  });
  it('symlinked requirements file and non-UTF-8 requirements fail closed', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo(); wr(root, 'real.txt', '-r deps.in\n'); fs.symlinkSync('real.txt', path.join(root, 'requirements.txt'));
    expect(P.requirementIncludeTargets(root).truncated).toBe(true);
    const root2 = makeRepo(); tmps.push(root2); fs.writeFileSync(path.join(root2, 'requirements.txt'), Buffer.from([0xff, 0xfe, 0x2d, 0x00, 0x72, 0x00]));
    expect(P.requirementIncludeTargets(root2).truncated).toBe(true);
  });
  it('a truncated scan (>200 include targets) fails closed for every path, including constraints.in and constraints.py', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    root = makeRepo();
    wr(root, 'requirements.txt', Array.from({ length: 205 }, (_, i) => `-r r${i}.txt`).join('\n') + '\n');
    wr(root, 'constraints.in', 'x==1\n'); wr(root, 'src/app.js', 'x\n');
    expect(P.requirementIncludeTargets(root).truncated).toBe(true);
    expect(P.classifyDetail('constraints.in', { unprotected: ['**'] }, { root }).class).toBe('protected');
    wr(root, 'constraints.py', 'requests==2.32.0\n');
    expect(P.classifyDetail('constraints.py', { unprotected: ['**'] }, { root }).class).toBe('protected');
    expect(P.classifyDetail('src/app.js', { unprotected: ['**'] }, { root }).class).toBe('protected');
    // a declared dep op must not unlock an unproven path on a truncated scan
    expect(P.classifyDetail('src/app.js', { unprotected: ['**'] }, { root, depOps: [{ op: 'update', name: 'x' }] })).toEqual({ class: 'protected', reason: 'include-scan-truncated' });
  });
});

describe('R-9d4c10be filenames', () => {
  it('changedFiles keeps leading/trailing spaces', () => {
    root = makeRepo(); wr(root, ' sp ace .js', 'x'); wr(root, 'a -> b.js', 'x');
    const r = changedFiles(root);
    expect(r.files).toContain(' sp ace .js');
    expect(r.files).toContain('a -> b.js');
  });
  it('incident: name containing " -> " is not truncated; rename takes new path', async () => {
    root = makeRepo(); wr(root, 'x -> evil.php', 'x');
    git(root, 'mv', 'src/unrelated.js', 'src/renamed.sh');
    const r = await assessIncident(root, { write: false });
    const files = r.evidence.filter((e) => e.kind === 'uncommitted-sensitive-change').map((e) => e.file);
    expect(files).toContain('x -> evil.php');
    expect(files).toContain('src/renamed.sh');
    expect(files).not.toContain('evil.php');
  });
  it('incident: filename with leading/trailing spaces preserved', async () => {
    root = makeRepo(); wr(root, ' pad .php', 'x');
    const r = await assessIncident(root, { write: false });
    expect(r.evidence.map((e) => e.file)).toContain(' pad .php');
  });
});

describe('R-ab4f84a0 absolute line numbers for tail-read logs', () => {
  it('reports the absolute line in the original file', async () => {
    root = makeRepo();
    const filler = 'x'.repeat(98) + '\n'; const n = Math.ceil((9 * 1024 * 1024) / 99);
    const tail = '1.2.3.4 cmd output uid=0(root)\n';
    fs.writeFileSync(path.join(root, 'big.log'), filler.repeat(n) + tail);
    const r = await assessIncident(root, { logs: ['big.log'], write: false });
    const e = r.evidence.find((x) => x.kind === 'log-indicator');
    expect(e.line).toBe(n + 1);
  });
});

describe('reviewer: TESTLIKE class-name rule stays case-sensitive', () => {
  it('latest.php / Contest.java are not test files; UserTest.php is', async () => {
    const { isTestLike } = await import('../../template_project/.claude/ukit/security/protect.mjs');
    expect(isTestLike('src/latest.php')).toBe(false);
    expect(isTestLike('app/Contest.java')).toBe(false);
    expect(isTestLike('src/Attest.java')).toBe(false);
    expect(isTestLike('tests/UserTest.php')).toBe(true);
    expect(isTestLike('src/UserTests.java')).toBe(true);
    expect(isTestLike('SRC/Foo.TEST.js')).toBe(true);
  });
});

describe('R-df65287b requirements include targets are manifests', () => {
  const reg = { version: 1, protected: [], unprotected: ['**'], businessLogic: [] };
  it('an included base.txt is protected as a manifest; non-included notes.txt stays unprotected', () => {
    const d = tmp();
    fs.mkdirSync(path.join(d, 'deps'));
    fs.writeFileSync(path.join(d, 'requirements.txt'), '-r deps/base.txt\n--constraint=cons.txt\nflask==1.0\n');
    fs.writeFileSync(path.join(d, 'deps/base.txt'), 'requests==2.0\n');
    fs.writeFileSync(path.join(d, 'cons.txt'), 'x==1\n');
    fs.writeFileSync(path.join(d, 'notes.txt'), 'hello\n');
    expect(classifyDetail('deps/base.txt', reg, { root: d })).toMatchObject({ class: 'protected', reason: 'manifest' });
    expect(classifyDetail('cons.txt', reg, { root: d })).toMatchObject({ class: 'protected', reason: 'manifest' });
    expect(classifyPath('notes.txt', reg, { root: d })).toBe('unprotected');
    expect(classifyPath('deps/base.txt', reg, { root: d, depOps: ['npm-install'] })).toBe('unprotected');
  });
  it('a cycle a<->b terminates and both are manifests', () => {
    const d = tmp();
    fs.writeFileSync(path.join(d, 'requirements.txt'), '-r a.txt\n');
    fs.writeFileSync(path.join(d, 'a.txt'), '-r b.txt\n');
    fs.writeFileSync(path.join(d, 'b.txt'), '-c a.txt\n-r requirements.txt\n');
    expect(classifyPath('a.txt', reg, { root: d })).toBe('protected');
    expect(classifyPath('b.txt', reg, { root: d })).toBe('protected');
  });
  it('proposeBatches (root-aware) does not put an included file in an editable batch', () => {
    root = makeRepo();
    wr(root, 'requirements.txt', '-r src/routes/base.txt\n');
    wr(root, 'src/routes/base.txt', 'x==1\n');
    const p = B.proposeBatches([{ id: 'F9', file: 'src/routes/base.txt', title: 'dep', status: 'open' }], { root });
    expect(JSON.stringify(p.batches.map((b) => b.files))).not.toContain('base.txt');
  });
});

describe('Sol r3: requirements includes from nested manifests and validator parity', () => {
  it('include from a subdirectory requirements.txt is a manifest; validateBatch checks removals in it', async () => {
    const P = await import('../../template_project/.claude/ukit/security/protect.mjs');
    const fs = (await import('node:fs')).default; const os = (await import('node:os')).default; const path = (await import('node:path')).default;
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'r10s3-'));
    fs.mkdirSync(path.join(root, 'svc/api'), { recursive: true });
    fs.writeFileSync(path.join(root, 'svc/api/requirements.txt'), '-r ../common.txt\nflask==2.0\n');
    fs.writeFileSync(path.join(root, 'svc/common.txt'), 'requests==2.31\n');
    fs.writeFileSync(path.join(root, 'svc/notes.txt'), 'hello\n');
    expect(P.requirementIncludeTargets(root).has('svc/common.txt')).toBe(true);
    expect(P.classifyDetail('svc/common.txt', { unprotected: ['**'] }, { root })).toMatchObject({ class: 'protected', reason: 'manifest' });
    expect(P.classifyDetail('svc/notes.txt', { unprotected: ['**'] }, { root }).class).toBe('unprotected');
    expect(P.isRequirementsFile('svc/common.txt', root)).toBe(true);
    expect(P.isRequirementsFile('svc/notes.txt', root)).toBe(false);
    // a newly added include is seen immediately (no stale cache)
    fs.writeFileSync(path.join(root, 'svc/api/requirements.txt'), '-r ../common.txt\n-c ../notes.txt\n');
    expect(P.isRequirementsFile('svc/notes.txt', root)).toBe(true);
  });
});
