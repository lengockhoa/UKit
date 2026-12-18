// V5-11 83/85: the journal holds intent and prior state BEFORE the first effect, and the recorded install
// version identity is unchanged until the supported completion boundary.
// Fault seam: UKIT_TEST_FAULT_AT=<checkpoint> (src/core/installJournal.js).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(import.meta.dirname, '../..');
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

describe('journal intent before effects and version identity until completion', { timeout: 300_000 }, () => {
  it('killed at the intent checkpoint: journal has intent, version and planned writes; no effect happened yet', async () => {
    const project = mkProject('ukit-jn-'); const home = mk('ukit-jn-home-');
    seedV3(project);
    const before = snapshot(project);
    process.env.UKIT_TEST_FAULT_AT = 'intent';
    await expect(run(project, home)).rejects.toThrow(/UKIT_TEST_FAULT/);
    const j = journalOf(project);
    expect(j).toMatchObject({ status: 'in-progress', phase: 'intent', version: '0.0.0-test' });
    expect(j.planned.length).toBeGreaterThan(0);
    expect(typeof j.startedAt).toBe('string');
    // No meaningful effect before the intent: managed/user tree is byte-identical to the seeded state.
    expect(snapshot(project)).toEqual(before);
    expect(fs.existsSync(path.join(project, OLD_SKILL))).toBe(true);
  });

  it('killed mid-prune: the previous install version identity is preserved, then replaced only on completion', async () => {
    const project = mkProject('ukit-jn-'); const home = mk('ukit-jn-home-');
    seedV3(project);
    process.env.UKIT_TEST_FAULT_AT = 'pruneIntent';
    await expect(run(project, home)).rejects.toThrow(/UKIT_TEST_FAULT/);
    expect(meta(project).version).toBe('3.10.4');
    const j = journalOf(project);
    const entry = j.pruned.find((e) => e.p === OLD_SKILL);
    // prune intent (path + prior content hash) is durable before the unlink
    expect(entry).toMatchObject({ p: OLD_SKILL, h: sha('old managed skill\n'), done: false });
    expect(fs.existsSync(path.join(project, OLD_SKILL))).toBe(true);
    delete process.env.UKIT_TEST_FAULT_AT;
    await run(project, home);
    expect(meta(project).version).toBe('0.0.0-test');
    expect(fs.existsSync(path.join(project, OLD_SKILL))).toBe(false);
  });
});
