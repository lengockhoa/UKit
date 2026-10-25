import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

// CR-13: docs/AI_HANDOFF/RULES.md and queued/README.md are UKit-managed templates.
// Unmodified installs refresh on update; owner-edited or legacy (no recorded hash) installs
// keep the file byte-identical and get a `<name>.ukit-new` sidecar. Every other AI_HANDOFF
// file is project-owned and must never change.

const REPO = path.resolve(process.cwd());
const UKIT_BIN = path.join(REPO, 'bin', 'ukit');
const TEMPLATE_DIR = path.join(REPO, 'template_project', 'docs', 'AI_HANDOFF');
const OWNER_FILES = ['SPEC.md', 'PLAN.md', 'INDEX.md', 'ACTIVE.md', 'HISTORY.md', 'tasks/TASK-900.md', 'queued/Q-1.md', 'archive/cycle-01/x.md'];

let sandbox;
let handoff;

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// `ukit update` runs `npm install -g` (a global side effect) and then the GLOBAL install, so the
// test drives the repo's own `install` for the refresh step. That is the same code the global
// install runs; the npm step is out of scope for these project-file tests.
function ukit(cmd) {
  const sub = cmd === 'update' ? 'install' : cmd;
  const r = spawnSync('node', [UKIT_BIN, sub, ...(sub === 'install' ? ['--tools=none'] : [])], {
    cwd: sandbox,
    encoding: 'utf8',
    timeout: 120_000,
  });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function writeOwnerFiles() {
  fs.writeFileSync(path.join(handoff, 'SPEC.md'), 'owner-spec\n');
  fs.writeFileSync(path.join(handoff, 'PLAN.md'), 'owner-plan\n');
  fs.writeFileSync(path.join(handoff, 'INDEX.md'), 'owner-index\n');
  fs.writeFileSync(path.join(handoff, 'ACTIVE.md'), 'owner-active\n');
  fs.writeFileSync(path.join(handoff, 'HISTORY.md'), 'owner-history\n');
  fs.mkdirSync(path.join(handoff, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(handoff, 'tasks', 'TASK-900.md'), 'owner-task\n');
  fs.mkdirSync(path.join(handoff, 'queued'), { recursive: true });
  fs.writeFileSync(path.join(handoff, 'queued', 'Q-1.md'), 'owner-queued\n');
  fs.mkdirSync(path.join(handoff, 'archive', 'cycle-01'), { recursive: true });
  fs.writeFileSync(path.join(handoff, 'archive', 'cycle-01', 'x.md'), 'owner-archive\n');
}

function snapshotOwners() {
  return Object.fromEntries(OWNER_FILES.map((f) => [f, fs.readFileSync(path.join(handoff, f), 'utf8')]));
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-managed-sidecar-'));
  handoff = path.join(sandbox, 'docs', 'AI_HANDOFF');
  expect(ukit('install').status).toBe(0);
  writeOwnerFiles();
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('managed AI_HANDOFF templates (RULES.md, queued/README.md)', () => {
  it('refreshes an unmodified managed template to the new template on update', () => {
    // Model a previous UKit install: the ledger recorded the hash of the OLD content UKit wrote,
    // and the file on disk is still exactly that content (unmodified by the owner).
    const stale = '# RULES stale-previous-version\n';
    fs.writeFileSync(path.join(handoff, 'RULES.md'), stale);
    const meta = path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json');
    const data = JSON.parse(fs.readFileSync(meta, 'utf8'));
    const entry = data.files.find((f) => (typeof f === 'object' ? f.p : f) === 'docs/AI_HANDOFF/RULES.md');
    expect(entry).toBeDefined();
    entry.h = crypto.createHash('sha256').update(stale).digest('hex');
    fs.writeFileSync(meta, JSON.stringify(data));
    const templateHash = sha(path.join(TEMPLATE_DIR, 'RULES.md'));
    expect(entry.h).not.toBe(templateHash);

    expect(ukit('update').status).toBe(0);

    expect(sha(path.join(handoff, 'RULES.md'))).toBe(templateHash);
    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(false);
  });

  it('keeps a hand-edited RULES.md byte-identical and writes a RULES.md.ukit-new sidecar', () => {
    ukit('install');
    const edited = `${fs.readFileSync(path.join(handoff, 'RULES.md'), 'utf8')}\nMY HAND EDIT\n`;
    fs.writeFileSync(path.join(handoff, 'RULES.md'), edited);

    const r = ukit('update');

    expect(r.status).toBe(0);
    expect(fs.readFileSync(path.join(handoff, 'RULES.md'), 'utf8')).toBe(edited);
    expect(sha(path.join(handoff, 'RULES.md.ukit-new'))).toBe(sha(path.join(TEMPLATE_DIR, 'RULES.md')));
    expect(r.out).toMatch(/RULES\.md\.ukit-new/);
  });

  it('treats a legacy install with no recorded hash and a differing file as owner-edited (sidecar)', () => {
    ukit('install');
    // Drop the recorded hash to model a legacy consumer whose ledger predates this field.
    const meta = path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json');
    const data = JSON.parse(fs.readFileSync(meta, 'utf8'));
    for (const f of data.files) if (typeof f === 'object') delete f.h;
    fs.writeFileSync(meta, JSON.stringify(data));
    fs.writeFileSync(path.join(handoff, 'RULES.md'), '# legacy differing content\n');

    expect(ukit('update').status).toBe(0);

    expect(fs.readFileSync(path.join(handoff, 'RULES.md'), 'utf8')).toBe('# legacy differing content\n');
    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(true);
  });

  it('is a no-op (no sidecar) when the installed file already equals the new template', () => {
    ukit('install');
    expect(ukit('update').status).toBe(0);
    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(false);
    expect(fs.existsSync(path.join(handoff, 'queued', 'README.md.ukit-new'))).toBe(false);
  });

  it('is idempotent: repeated updates do not duplicate or grow the sidecar', () => {
    ukit('install');
    fs.writeFileSync(path.join(handoff, 'RULES.md'), '# hand-edited once\n');

    ukit('update');
    const firstSidecar = fs.readFileSync(path.join(handoff, 'RULES.md.ukit-new'));
    ukit('update');
    ukit('update');

    expect(fs.readFileSync(path.join(handoff, 'RULES.md.ukit-new'))).toEqual(firstSidecar);
    expect(fs.readdirSync(handoff).filter((n) => n.startsWith('RULES.md.ukit-new'))).toEqual(['RULES.md.ukit-new']);
  });

  it('removes a stale sidecar once the installed file equals the new template', () => {
    ukit('install');
    fs.writeFileSync(path.join(handoff, 'RULES.md'), '# hand-edited\n');
    ukit('update');
    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(true);

    // Owner reverts to the shipped template: sidecar is now stale and must go.
    fs.copyFileSync(path.join(TEMPLATE_DIR, 'RULES.md'), path.join(handoff, 'RULES.md'));
    ukit('update');

    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(false);
  });


  it('records sidecar provenance in install.json only after UKit writes it', () => {
    ukit('install');
    fs.writeFileSync(path.join(handoff, 'RULES.md'), '# hand-edited\n');
    const r = ukit('update');
    expect(r.status).toBe(0);

    const meta = JSON.parse(fs.readFileSync(path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
    const recorded = meta.sidecars?.['docs/AI_HANDOFF/RULES.md.ukit-new'];
    expect(recorded).toBe(sha(path.join(handoff, 'RULES.md.ukit-new')));

    // Refresh still works because the recorded hash matches the sidecar on disk.
    fs.copyFileSync(path.join(TEMPLATE_DIR, 'RULES.md'), path.join(handoff, 'RULES.md.ukit-new'));
    // Owner now modifies the generated sidecar: provenance is dropped, not claimed.
    fs.writeFileSync(path.join(handoff, 'RULES.md.ukit-new'), '# owner merged\n');
    expect(ukit('update').status).toBe(0);
    const meta2 = JSON.parse(fs.readFileSync(path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'));
    expect(meta2.sidecars?.['docs/AI_HANDOFF/RULES.md.ukit-new']).toBeUndefined();
    expect(fs.readFileSync(path.join(handoff, 'RULES.md.ukit-new'), 'utf8')).toBe('# owner merged\n');
  });

  it('never changes project-owned AI_HANDOFF files (SPEC/PLAN/INDEX/ACTIVE/HISTORY/tasks/queued/archive)', () => {
    const before = snapshotOwners();
    ukit('update');
    expect(snapshotOwners()).toEqual(before);
    expect(fs.existsSync(path.join(handoff, 'SPEC.md.ukit-new'))).toBe(false);
    expect(fs.existsSync(path.join(handoff, 'PLAN.md.ukit-new'))).toBe(false);
  });
});
