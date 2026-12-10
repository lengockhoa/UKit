// Wave 6 (N=1): V5-05 seven seeded presets through the real install pipeline (clean consumer, repeat run, user customization).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const root = path.resolve(import.meta.dirname, '../..');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const PRESETS = ['bug-debugger', 'code-reviewer', 'feature-implementer', 'handoff-planner', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'ukit-vision-analyst'];
let tmp; let pc; let first; let second; let afterCustom; let customBody; let metaAfterCustom; let backups;
const agentDir = () => path.join(tmp, '.claude/agents');
const listAgents = async () => (await fs.readdir(agentDir())).filter((f) => f.endsWith('.md')).sort();
const walk = async (d) => { const out = []; for (const e of await fs.readdir(d, { withFileTypes: true })) { const p = path.join(d, e.name); out.push(...(e.isDirectory() ? await walk(p) : [p])); } return out; };
const run = () => runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });

beforeAll(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'w61-presets-'));
  pc = {
    projectRoot: tmp, templatesRoot: path.join(root, 'template_project'), manifestPath: path.join(root, 'manifests/platform.full.yaml'),
    installMetaPath: path.join(tmp, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(tmp, '.claude/ukit/.ukit/backups'),
  };
  first = await run();
  first.agents = await listAgents();
  first.hashes = Object.fromEntries(await Promise.all(first.agents.map(async (f) => [f, sha(await fs.readFile(path.join(agentDir(), f), 'utf8'))])));
  second = await run();
  second.agents = await listAgents();
  second.hashes = Object.fromEntries(await Promise.all(second.agents.map(async (f) => [f, sha(await fs.readFile(path.join(agentDir(), f), 'utf8'))])));
  customBody = 'USER CUSTOM PRESET BODY\n';
  await fs.writeFile(path.join(agentDir(), 'feature-implementer.md'), customBody);
  afterCustom = await run();
  metaAfterCustom = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
  backups = await walk(pc.backupRoot).catch(() => []);
});
afterAll(async () => { await fs.rm(tmp, { recursive: true, force: true }); });

describe('V5-05 seven seeded presets through the installed pipeline', () => {
  // V5-05 #281 #282
  it('a clean consumer holds exactly the seven canonical preset identities with no duplicates', () => {
    expect(first.agents).toEqual(PRESETS.map((p) => `${p}.md`));
    expect(new Set(first.agents).size).toBe(7);
  });

  // V5-05 #284
  it('running the install step twice leaves the seven entries byte-identical and creates nothing new', () => {
    expect(first.summary.create).toBeGreaterThan(0);
    expect(second.summary.create).toBe(0);
    expect(second.agents).toEqual(first.agents);
    expect(second.hashes).toEqual(first.hashes);
  });

  // V5-05 #84
  it('seed artifacts are regenerated from the packaged templates by the install step', async () => {
    for (const p of PRESETS) {
      const src = await fs.readFile(path.join(root, 'template_project/.claude/agents', `${p}.md`), 'utf8');
      expect(first.hashes[`${p}.md`]).toBe(sha(src));
    }
  });

  // V5-05 #87
  it('install metadata tracks a content hash and the agent type for each managed preset', async () => {
    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    for (const p of PRESETS) {
      const entry = meta.files.find((f) => f.p === `.claude/agents/${p}.md`);
      expect(entry, p).toMatchObject({ t: 'agent' });
      expect(entry.h).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  // V5-05 #285
  it('a same-name user customization is replaced by the managed seed and the user body is backed up', async () => {
    const cur = await fs.readFile(path.join(agentDir(), 'feature-implementer.md'), 'utf8');
    expect(cur).not.toBe(customBody);
    expect(sha(cur)).toBe(first.hashes['feature-implementer.md']);
    const found = await Promise.all(backups.map(async (b) => (await fs.readFile(b, 'utf8')) === customBody));
    expect(found).toContain(true);
    expect(afterCustom.summary.update).toBe(1);
  });

  // V5-05 #286
  it('retired managed preset duplication keeps one active owner per preset name in install metadata', () => {
    const owners = metaAfterCustom.files.filter((f) => f.t === 'agent' && f.p.startsWith('.claude/agents/')).map((f) => f.p);
    expect(owners.sort()).toEqual(PRESETS.map((p) => `.claude/agents/${p}.md`));
    expect(new Set(owners).size).toBe(owners.length);
  });

  // V5-05 #297
  it('valid unaffected presets stay untouched when one preset is customized', async () => {
    expect(afterCustom.summary.update).toBe(1);
    for (const p of PRESETS.filter((x) => x !== 'feature-implementer')) {
      expect(sha(await fs.readFile(path.join(agentDir(), `${p}.md`), 'utf8')), p).toBe(first.hashes[`${p}.md`]);
    }
  });
});
