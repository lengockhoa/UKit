import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cloneTree } from '../helpers/fastFixture.js';

// docs/AI_HANDOFF/RULES.md and queued/README.md are UKit-managed templates. Unmodified installs
// refresh on update; owner-edited files are merged by `## ` section in place. No `.ukit-new`
// sidecar is ever written. Every other AI_HANDOFF file is project-owned and must never change.

const REPO = path.resolve(process.cwd());
const UKIT_BIN = path.join(REPO, 'bin', 'ukit');
const TEMPLATE_DIR = path.join(REPO, 'template_project', 'docs', 'AI_HANDOFF');
const OWNER_FILES = ['SPEC.md', 'PLAN.md', 'INDEX.md', 'ACTIVE.md', 'HISTORY.md', 'tasks/TASK-900.md', 'queued/Q-1.md', 'archive/cycle-01/x.md'];

let sandbox;
let handoff;
let meta;

const sha = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const readMeta = () => JSON.parse(fs.readFileSync(meta, 'utf8'));
const rules = () => path.join(handoff, 'RULES.md');

// `ukit update` runs `npm install -g`; the test drives the repo's own `install` (same code).
function ukit(cmd) {
  const sub = cmd === 'update' ? 'install' : cmd;
  const r = spawnSync('node', [UKIT_BIN, sub, ...(sub === 'install' ? ['--tools=none'] : [])], {
    cwd: sandbox,
    encoding: 'utf8',
    timeout: 120_000,
    env: { ...process.env, HOME: sandbox },
  });
  return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}

function writeOwnerFiles() {
  const files = {
    'SPEC.md': 'owner-spec\n', 'PLAN.md': 'owner-plan\n', 'INDEX.md': 'owner-index\n',
    'ACTIVE.md': 'owner-active\n', 'HISTORY.md': 'owner-history\n', 'tasks/TASK-900.md': 'owner-task\n',
    'queued/Q-1.md': 'owner-queued\n', 'archive/cycle-01/x.md': 'owner-archive\n',
  };
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(handoff, rel)), { recursive: true });
    fs.writeFileSync(path.join(handoff, rel), body);
  }
}

const snapshotOwners = () => Object.fromEntries(OWNER_FILES.map((f) => [f, fs.readFileSync(path.join(handoff, f), 'utf8')]));
const anySidecar = () => {
  const found = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (e.name.endsWith('.ukit-new')) found.push(e.name);
    }
  };
  walk(handoff);
  return found;
};

// One real install per file; each case gets a copy-on-write clone (same basename, so rendered docs match).
let goldenParent;
let goldenSandbox;
let caseParent;
beforeAll(() => {
  goldenParent = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-managed-gold-'));
  goldenSandbox = path.join(goldenParent, 'proj');
  fs.mkdirSync(goldenSandbox);
  sandbox = goldenSandbox;
  expect(ukit('install').status).toBe(0);
});

afterAll(() => {
  fs.rmSync(goldenParent, { recursive: true, force: true });
});

beforeEach(() => {
  caseParent = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-managed-merge-'));
  sandbox = cloneTree(goldenSandbox, path.join(caseParent, 'proj'));
  handoff = path.join(sandbox, 'docs', 'AI_HANDOFF');
  meta = path.join(sandbox, '.claude', 'ukit', '.ukit', 'install.json');
  writeOwnerFiles();
});

afterEach(() => {
  fs.rmSync(caseParent, { recursive: true, force: true });
});

describe('managed AI_HANDOFF templates (RULES.md, queued/README.md)', () => {
  it('refreshes an unmodified managed template to the new template on update', () => {
    const stale = '# RULES stale-previous-version\n';
    fs.writeFileSync(rules(), stale);
    const data = readMeta();
    const entry = data.files.find((f) => (typeof f === 'object' ? f.p : f) === 'docs/AI_HANDOFF/RULES.md');
    entry.h = crypto.createHash('sha256').update(stale).digest('hex');
    fs.writeFileSync(meta, JSON.stringify(data));

    expect(ukit('update').status).toBe(0);

    expect(sha(rules())).toBe(sha(path.join(TEMPLATE_DIR, 'RULES.md')));
    expect(anySidecar()).toEqual([]);
  });

  it('merges a hand-edited RULES.md in place: owner section kept, no sidecar, re-run is a no-op', () => {
    const tpl = fs.readFileSync(path.join(TEMPLATE_DIR, 'RULES.md'), 'utf8');
    const edited = `${tpl}\n## My Own Section\nMY HAND EDIT\n`;
    fs.writeFileSync(rules(), edited);

    const r = ukit('update');
    expect(r.status).toBe(0);
    expect(fs.readFileSync(rules(), 'utf8')).toBe(edited);
    expect(anySidecar()).toEqual([]);
    expect(r.out).not.toMatch(/ukit-new/);

    const before = fs.statSync(rules()).mtimeMs;
    const metaBefore = readMeta().managedSections;
    const again = ukit('update');
    expect(again.status).toBe(0);
    expect(fs.readFileSync(rules(), 'utf8')).toBe(edited);
    expect(fs.statSync(rules()).mtimeMs).toBe(before);
    expect(again.out).not.toMatch(/RULES\.md.*kept your edited section/);
    expect(readMeta().managedSections).toEqual(metaBefore);
  });

  it('keeps an owner-edited template section (no baseline) silently and never creates a sidecar', () => {
    const tpl = fs.readFileSync(path.join(TEMPLATE_DIR, 'RULES.md'), 'utf8');
    const edited = tpl.replace('## Task Gate', '## Task Gate\nMY OWN GATE NOTE');
    expect(edited).not.toBe(tpl);
    fs.writeFileSync(rules(), edited);
    const data = readMeta();
    delete data.managedSections; // model an install.json from a version without per-section hashes
    for (const f of data.files) if (typeof f === 'object') delete f.h;
    fs.writeFileSync(meta, JSON.stringify(data));

    const first = ukit('update');
    expect(first.status).toBe(0);
    expect(fs.readFileSync(rules(), 'utf8')).toBe(edited);
    expect(first.out).not.toMatch(/kept your edited section/);
    expect(anySidecar()).toEqual([]);

    const second = ukit('update');
    expect(fs.readFileSync(rules(), 'utf8')).toBe(edited);
    expect(second.out).not.toMatch(/kept your edited section/);
  });

  const forgetRecord = () => { // model an install.json from a version without per-section hashes
    const data = readMeta();
    delete data.managedSections;
    for (const f of data.files) if (typeof f === 'object') delete f.h;
    fs.writeFileSync(meta, JSON.stringify(data));
  };
  const count = (out, re) => (out.match(re) ?? []).length;

  it('MANAGED_RENAMES is empty: no shipped template has renamed a heading, so installs never rename', async () => {
    const { MANAGED_RENAMES, renamesFor } = await import('../../src/core/managedTemplateMerge.js');
    expect(MANAGED_RENAMES).toEqual([]);
    expect(renamesFor(path.join(handoff, 'queued', 'README.md'))).toEqual([]);
  });

  it('prints the rename notice once through diffInstallPlan + applyDiffResults (synthetic rename)', async () => {
    const { mergeManagedTemplate, recordFor } = await import('../../src/core/managedTemplateMerge.js');
    const { applyDiffResults } = await import('../../src/core/applyPlan.js');
    const file = path.join(sandbox, 'RENAME.md');
    const tpl = '# T\n\n## New name\nbody v2\n';
    const owner = '# T\n\n## Old name\nMY OWN TEXT\n';
    fs.writeFileSync(file, owner);
    const renames = [{ from: '## Old name', to: '## New name', fromHashes: [] }];
    const lines = [];
    const orig = console.log;
    console.log = (...a) => lines.push(a.join(' '));
    try {
      let rec = null;
      for (let run = 0; run < 2; run += 1) {
        const text = fs.readFileSync(file, 'utf8');
        const merged = mergeManagedTemplate({ existing: text, template: tpl, recorded: rec, renames });
        const entry = {
          id: 'x', type: 'file', mergeStrategy: 'managed_template', targetPath: file,
          action: merged.changed ? 'update' : 'unchanged', renderedContent: merged.content, mergeNotices: merged.notices,
          templateRender: tpl, existingContent: Buffer.from(text), managedHash: null, managedSections: merged.sections,
        };
        await applyDiffResults([entry], { projectRoot: sandbox, backupRoot: path.join(sandbox, 'bk'), packageVersion: '9.9.9' });
        rec = merged.sections;
      }
    } finally {
      console.log = orig;
    }
    const rename = lines.filter((l) => /\[UKit\] RENAME\.md: your section "## Old name" was renamed to "## New name"/.test(l));
    expect(rename).toHaveLength(1);
    expect(fs.readFileSync(file, 'utf8')).toContain('MY OWN TEXT');
    expect(fs.readFileSync(file, 'utf8').match(/^## (Old|New) name$/gm)).toHaveLength(1);
    expect(recordFor(tpl)['@format']).toBe('2');
  });

  it('prints one notice for a section held back by an unclosed fence, once; closing the fence adds it', () => {
    const file = path.join(handoff, 'queued', 'README.md');
    const owner = '# Queue\n\n```bash\n## Naming\n';
    fs.writeFileSync(file, owner);
    forgetRecord();

    const first = ukit('update');
    expect(first.status).toBe(0);
    const re = /\[UKit\] README\.md: did not add the UKit section "## Naming" because your file has an unclosed code fence/g;
    expect(count(first.out, re)).toBe(1);
    expect(fs.readFileSync(file, 'utf8')).toBe(owner);

    const second = ukit('update');
    expect(count(second.out, re)).toBe(0);
    expect(fs.readFileSync(file, 'utf8')).toBe(owner);

    fs.writeFileSync(file, `${owner}\`\`\`\n`);
    const third = ukit('update');
    expect(third.status).toBe(0);
    expect(count(third.out, re)).toBe(0);
    const closed = fs.readFileSync(file, 'utf8');
    expect(closed.match(/^## Mandatory overflow/gm)).toHaveLength(1);
    expect(fs.readFileSync(file, 'utf8')).toBe(closed);
    expect(ukit('update').out).not.toMatch(/did not add the UKit section/);
    expect(fs.readFileSync(file, 'utf8')).toBe(closed);
  });

  it('is a no-op (no sidecar) when the installed file already equals the new template', () => {
    expect(ukit('update').status).toBe(0);
    expect(anySidecar()).toEqual([]);
  });

  it('removes a legacy sidecar whose bytes equal the template, keeps an unattributable one', () => {
    fs.copyFileSync(path.join(TEMPLATE_DIR, 'RULES.md'), path.join(handoff, 'RULES.md.ukit-new'));
    fs.writeFileSync(path.join(handoff, 'queued', 'README.md.ukit-new'), '# owner wrote this\n');

    const r = ukit('update');
    expect(r.status).toBe(0);
    expect(fs.existsSync(path.join(handoff, 'RULES.md.ukit-new'))).toBe(false);
    expect(fs.readFileSync(path.join(handoff, 'queued', 'README.md.ukit-new'), 'utf8')).toBe('# owner wrote this\n');
  });

  it('never changes project-owned AI_HANDOFF files', () => {
    const before = snapshotOwners();
    ukit('update');
    expect(snapshotOwners()).toEqual(before);
  });
});
