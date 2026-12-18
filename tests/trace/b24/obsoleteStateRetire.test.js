// @test-size medium
// Proves V5-08:207: a real update retires obsolete managed state only when ownership (recorded managed hash
// still matches) and supersession (no longer shipped) are both proven. 2 cases (real runInstallPipeline).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const V3 = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests/fixtures/v3-settings/settings-v3.10.4.json'), 'utf8'));
const USER_HOOK = { hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] };
const OLD_SKILL = '.claude/skills/retired-skill/SKILL.md';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const CHECKPOINTS = ['intent', 'apply', 'prune', 'pruneIntent', 'pruneDone', 'complete'];

const USER_FILES = {
  '.claude/skills/my-custom/SKILL.md': '---\nname: my-custom\n---\nmine\n',
  'docs/notes.md': '# my docs\n',
  '.ukit/storage/missions/m1.json': '{"goal":"keep"}\n',
  '.ukit/storage/owner-stop.json': '{"stop":true}\n',
};

const dirs = [];
const mk = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
// Templates render the project dir name, so every compared project uses the same basename.
const mkProject = (p) => { const d = path.join(mk(p), 'proj'); fs.mkdirSync(d); return d; };
beforeEach(() => { vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.restoreAllMocks(); delete process.env.UKIT_TEST_FAULT_AT; for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const put = (project, rel, c) => { const a = path.join(project, rel); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, c); };

function seedV3(project) {
  const settings = structuredClone(V3);
  settings.hooks.Stop.push(USER_HOOK);
  settings.hooks.PreToolUse = [...(settings.hooks.PreToolUse || []), { matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$HOME/.vendor/guard.js"' }] }];
  put(project, '.claude/settings.json', JSON.stringify(settings, null, 2));
  put(project, 'CLAUDE.md', '# My project\n\nUser section: keep me.\n');
  for (const [r, c] of Object.entries(USER_FILES)) put(project, r, c);
  // An obsolete managed file recorded by the previous (v3) install, unmodified -> prune target.
  put(project, OLD_SKILL, 'old managed skill\n');
  put(project, '.claude/ukit/.ukit/install.json', JSON.stringify({
    tool: 'ukit', version: '3.10.4', files: [{ p: OLD_SKILL, t: 'f', h: sha('old managed skill\n') }],
  }));
}

const cfg = (project) => ({
  projectRoot: project,
  templatesRoot: path.join(ROOT, 'template_project'),
  manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(project, '.claude/ukit/.ukit/install.json'),
  backupRoot: path.join(project, '.claude/ukit/.ukit/backups'),
});
const run = (project, home) => runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig: cfg(project), dryRun: false, homeDir: home });

function walk(dir, base = dir, out = {}) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const a = path.join(dir, e.name);
    const rel = path.relative(base, a).split(path.sep).join('/');
    if (rel.startsWith('.claude/ukit/.ukit/backups') || rel === '.git') continue;
    if (e.isDirectory()) walk(a, base, out);
    else if (e.isFile()) out[rel] = sha(fs.readFileSync(a, 'utf8').split(base).join('<ROOT>'));
  }
  return out;
}
// Volatile per-run fields are dropped; managed file hashes + settings are compared exactly.
const VOLATILE = /install\.json$|install\.journal\.json$|(^|\/)\.ukit\/storage\/(?!missions|owner-stop)|cli-locator|project-id|\.cache\//;
const snapshot = (project) => Object.fromEntries(Object.entries(walk(project)).filter(([r]) => !VOLATILE.test(r)));
// install.json file records: order-insensitive; hashes of files that render the project path are root-dependent.
const ROOT_RENDERED = new Set(['CLAUDE.md', 'AGENTS.md']);
const records = (project) => meta(project).files
  .map((f) => (ROOT_RENDERED.has(f.p) ? { ...f, h: '<root-rendered>' } : f))
  .sort((a, b) => a.p.localeCompare(b.p));
const meta = (project) => JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/.ukit/install.json'), 'utf8'));
const hookCommands = (project) => Object.entries(JSON.parse(fs.readFileSync(path.join(project, '.claude/settings.json'), 'utf8')).hooks)
  .flatMap(([ev, gs]) => gs.flatMap((g) => g.hooks.map((h) => `${ev}:${g.matcher ?? ''}:${h.command}`)));


const journalOf = (project) => JSON.parse(fs.readFileSync(path.join(project, '.claude/ukit/.ukit/install.journal.json'), 'utf8'));



const OWNER_EDITED = '.claude/skills/retired-edited/SKILL.md';
const UNRECORDED = '.claude/skills/retired-unrecorded/SKILL.md';

describe('[b24-207] obsolete managed state is retired only under proven ownership and supersession', { timeout: 120_000 }, () => {
  it('[b24-207-retire] unmodified obsolete managed file is retired; owner-edited, unrecorded and owner state stay', async () => {
    const project = mkProject('ukit-ob-'); const home = mk('ukit-ob-home-');
    seedV3(project);
    put(project, OWNER_EDITED, 'owner edited this\n');
    put(project, UNRECORDED, 'never installed by ukit\n');
    const m = meta(project);
    m.files.push({ p: OWNER_EDITED, t: 'f', h: sha('original managed text\n') });
    fs.writeFileSync(path.join(project, '.claude/ukit/.ukit/install.json'), JSON.stringify(m));
    await run(project, home);
    // ownership proven (hash matches) + superseded (not shipped any more): retired
    expect(fs.existsSync(path.join(project, OLD_SKILL))).toBe(false);
    // ownership NOT proven: the owner changed it, or ukit never recorded it
    expect(fs.readFileSync(path.join(project, OWNER_EDITED), 'utf8')).toBe('owner edited this\n');
    expect(fs.readFileSync(path.join(project, UNRECORDED), 'utf8')).toBe('never installed by ukit\n');
    for (const [r, c] of Object.entries(USER_FILES)) expect(fs.readFileSync(path.join(project, r), 'utf8')).toBe(c);
    // retired files are not carried into the new managed record; the preserved ones are not claimed either
    const recorded = meta(project).files.map((f) => f.p);
    expect(recorded).not.toContain(OLD_SKILL);
    expect(recorded).not.toContain(UNRECORDED);
  });

  it('[b24-207-superseded] a managed file the new version still ships is not retired, even when recorded', async () => {
    const project = mkProject('ukit-ob-'); const home = mk('ukit-ob-home-');
    seedV3(project);
    await run(project, home);
    const shipped = meta(project).files.find((f) => f.h && f.p !== OLD_SKILL && fs.existsSync(path.join(project, f.p)));
    expect(shipped).toBeTruthy();
    // second run: nothing obsolete, nothing shipped is removed, and the file is still on disk and recorded
    await run(project, home);
    expect(fs.existsSync(path.join(project, shipped.p))).toBe(true);
    expect(meta(project).files.map((f) => f.p)).toContain(shipped.p);
  });
});
