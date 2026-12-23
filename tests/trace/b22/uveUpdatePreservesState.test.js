// @test-size large
// Batch 22 lane 5 (UVE-P2 §20): the update refresh (`ukit update` re-runs `ukit install` in the project)
// must not discard UVE/UKit state. Real CLI install -> real product writers seed the state -> the install
// metadata is set back to an older version -> real CLI install again (the update refresh) -> compare.
// 8 cases; isolated HOME, temp project, no network.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const BIN = path.join(REPO, 'bin', 'ukit');
let tmp; let proj; let fresh; let env;
let before = {}; let after = {}; let freshFiles = {};
let checkpointCommitted = false;
let installed = null; // installed uve.mjs / test-batches.mjs, imported after the update

const ukit = (cwd, args) => spawnSync(process.execPath, [BIN, ...args], { cwd, env, encoding: 'utf8', timeout: 180_000 });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
function snapshot(root, dirs) {
  const out = {};
  const walk = (rel) => {
    const abs = path.join(root, rel);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const r = path.posix.join(rel, e.name);
      if (e.isDirectory()) walk(r); else out[r] = sha(fs.readFileSync(path.join(root, r)));
    }
  };
  for (const d of dirs) walk(d);
  return out;
}
const pick = (snap, prefix) => Object.fromEntries(Object.entries(snap).filter(([k]) => k.startsWith(prefix)));
const PLAN_ARGS = (root, index) => ({ root, universe: ['tests/a.test.js'], changed: ['src/leaf.js'], index, lastEnv: null });

function makeProject(dir) {
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'tests'), { recursive: true });
  spawnSync('git', ['init', '-q'], { cwd: dir });
  fs.writeFileSync(path.join(dir, 'package.json'), `${JSON.stringify({ name: 'b22-update-fixture', version: '1.0.0', private: true })}\n`);
  fs.writeFileSync(path.join(dir, 'src', 'leaf.js'), 'export const leaf = 1;\n');
  fs.writeFileSync(path.join(dir, 'tests', 'a.test.js'), "import { leaf } from '../src/leaf.js';\n");
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b22-upd-'));
  const home = path.join(tmp, 'home'); fs.mkdirSync(home);
  env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex'), CI: '1' };
  delete env.CLAUDE_PROJECT_DIR;
  proj = path.join(tmp, 'proj'); fresh = path.join(tmp, 'fresh');
  makeProject(proj); makeProject(fresh);
  for (const root of [proj, fresh]) {
    const r = ukit(root, ['install']);
    if (r.status !== 0) throw new Error(`install failed: ${(r.stdout + r.stderr).slice(-600)}`);
  }

  // Seed state with the INSTALLED product code (what a real session would have produced).
  const idx = pathToFileURL(path.join(proj, '.claude', 'ukit', 'index')).href;
  const uve = await import(`${idx}/uve.mjs`);
  const tb = await import(`${idx}/test-batches.mjs`);
  const index = uve.loadIndex(proj);
  if (!index.ok) throw new Error(`installed index not loadable: ${index.reason}`);
  // verified results (+ env fingerprint)
  const p1 = uve.buildPlan(PLAN_ARGS(proj, index));
  const rec = uve.recordEvidence(proj, p1, { runId: 'run-b22', fileResults: { 'tests/a.test.js': { count: 1, passed: 1, failed: 0, batchComplete: true, batchExit: 0, durationMs: 3 } } }, ['tests/a.test.js'], { index });
  if (rec.written !== 1) throw new Error('evidence not written');
  // dependency evidence: the impact checkpoint UVE persists for the next warm plan
  const cold = await uve.planWithUve({ root: proj, universe: ['tests/a.test.js'], changed: [], index, lastEnv: null, semanticEnabled: false });
  checkpointCommitted = (await uve.commitImpactCheckpoint(cold)).committed === true;
  // test history (what a completed single-file batch records)
  const storage = path.join(proj, '.ukit', 'storage', 'test-batches');
  fs.mkdirSync(storage, { recursive: true });
  fs.writeFileSync(path.join(storage, 'history.json'), JSON.stringify(tb.updateHistory(tb.readHistory(storage), [{ files: ['tests/a.test.js'], complete: true, peakRss: 80 * 1048576, durationMs: 120, fileMs: { 'tests/a.test.js': 110 }, results: [] }])));
  // release records: shadow ledger + gate record
  fs.mkdirSync(path.join(proj, 'docs/release/uve-evidence'), { recursive: true }); // committed-ledger layout
  fs.mkdirSync(uve.ledgerDir(proj), { recursive: true });
  const results = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, category: 'x', kind: 'x-edit', file: `src/f${i}.js`, authority: 'native-impact', universe: 2, accountingEqual: true, selected: 1, detected: i % 2 === 0, failingTests: [], falseNegatives: [] }));
  fs.writeFileSync(path.join(uve.ledgerDir(proj), 'shadow-b22.json'), JSON.stringify({ schema: 2, kind: 'uve-shadow', platform: uve.prebuildKey(), rulesHash: uve.rulesHash(), missRule: uve.SHADOW_MISS_RULE, snapshot: { head: 'a'.repeat(40), tree: 'b'.repeat(40), clean: true }, universe: 2, results }));
  uve.writeGate(proj, { seeded: 4, missed: 0 });
  // user configuration
  const cfgPath = path.join(proj, '.ukit', 'storage', 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  cfg.autonomy = { ...cfg.autonomy, level: 'free-run' };
  cfg.compact = { ...cfg.compact, bestTokens: 90000 };
  fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
  fs.writeFileSync(path.join(proj, '.ukit', 'storage', 'test-batches.json'), JSON.stringify({ budgets: { unit: { file: 50 } } }));
  // project state: a captured mission
  const cap = ukit(proj, ['mission', 'capture', 'ship the b22 widget with tests']);
  if (cap.status !== 0) throw new Error(`mission capture failed: ${cap.stderr}`);

  before = snapshot(proj, ['.ukit', '.cache', 'docs/release']);
  // Pretend the project was installed by an older UKit, then run the update refresh.
  const metaPath = path.join(proj, '.claude', 'ukit', '.ukit', 'install.json');
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  fs.writeFileSync(metaPath, JSON.stringify({ ...meta, version: '5.0.0' }));
  const upd = ukit(proj, ['install']);
  if (upd.status !== 0) throw new Error(`update refresh failed: ${(upd.stdout + upd.stderr).slice(-600)}`);
  after = snapshot(proj, ['.ukit', '.cache', 'docs/release']);
  freshFiles = snapshot(fresh, ['.ukit', '.cache', 'docs/release']);
  installed = {
    uve: await import(`${idx}/uve.mjs?after=1`),
    tb: await import(`${idx}/test-batches.mjs?after=1`),
  };
}, 600_000);

afterAll(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); });

describe('the update refresh keeps UVE/UKit state (UVE-P2 §20)', () => {
  // UVE-P2 L429
  it('user configuration: edited UKit config values and the test-batches override survive the update', () => {
    expect(after['.ukit/storage/config.json']).toBe(before['.ukit/storage/config.json']);
    expect(after['.ukit/storage/test-batches.json']).toBe(before['.ukit/storage/test-batches.json']);
    const cfg = JSON.parse(fs.readFileSync(path.join(proj, '.ukit', 'storage', 'config.json'), 'utf8'));
    expect(cfg.autonomy.level).toBe('free-run');
    expect(cfg.compact.bestTokens).toBe(90000);
    expect(installed.tb.loadProjectConfig(proj)).toMatchObject({ budgets: { unit: { file: 50 } } });
  });

  // UVE-P2 L430
  it('project state: the captured mission survives byte-identical and is still the active mission', () => {
    const missionBefore = pick(before, '.ukit/storage/mission/');
    expect(Object.keys(missionBefore).length).toBeGreaterThan(0);
    expect(pick(after, '.ukit/storage/mission/')).toEqual(missionBefore);
    const st = ukit(proj, ['mission', 'status']);
    expect(st.stdout).toContain('ship the b22 widget with tests');
  });

  // UVE-P2 L431
  it('dependency evidence: the env fingerprint and the persisted impact checkpoint survive byte-identical', () => {
    expect(before['.ukit/storage/uve/env.json']).toBeTruthy();
    expect(after['.ukit/storage/uve/env.json']).toBe(before['.ukit/storage/uve/env.json']);
    const impactBefore = pick(before, '.ukit/storage/uve/impact/');
    if (checkpointCommitted) expect(Object.keys(impactBefore).some((k) => /checkpoint-/.test(k))).toBe(true);
    expect(pick(after, '.ukit/storage/uve/impact/')).toEqual(impactBefore);
  });

  // UVE-P2 L432
  it('test history: per-file peak memory and duration survive and are read back by the installed runner', () => {
    expect(after['.ukit/storage/test-batches/history.json']).toBe(before['.ukit/storage/test-batches/history.json']);
    const h = installed.tb.readHistory(path.join(proj, '.ukit', 'storage', 'test-batches'));
    expect(h.files['tests/a.test.js']).toMatchObject({ isolatedPeakMb: 80, ms: 110 });
  });

  // UVE-P2 L433
  it('verified results: recorded evidence survives and the updated UVE still reuses it as cached', () => {
    const evBefore = pick(before, '.ukit/storage/uve/evidence/');
    expect(Object.keys(evBefore)).toHaveLength(1);
    expect(pick(after, '.ukit/storage/uve/evidence/')).toEqual(evBefore);
    const { uve } = installed;
    const plan = uve.buildPlan(PLAN_ARGS(proj, uve.loadIndex(proj)));
    expect(plan.files['tests/a.test.js'].status).toBe('cached');
    expect(plan.files['tests/a.test.js'].reasons[0]).toContain('run run-b22');
  });

  // UVE-P2 L434
  it('managed indexes: the index stays loadable and its unchanged artifacts are kept byte-identical', () => {
    for (const f of ['imports.json', 'symbols.json', 'calls.json']) expect(after[`.cache/index/${f}`], f).toBe(before[`.cache/index/${f}`]);
    const idx = installed.uve.loadIndex(proj);
    expect(idx.ok).toBe(true);
    expect(idx.files.map((f) => f.filePath)).toContain('src/leaf.js');
  });

  // UVE-P2 L435
  it('release records: the UVE shadow ledger and gate record survive byte-identical', () => {
    const recBefore = pick(before, 'docs/release/uve-evidence/');
    expect(Object.keys(recBefore).sort()).toEqual(['docs/release/uve-evidence/gate.json', 'docs/release/uve-evidence/shadow-b22.json']);
    expect(pick(after, 'docs/release/uve-evidence/')).toEqual(recBefore);
    expect(installed.uve.readLedger(proj).length).toBe(1);
  });

  // UVE-P2 L429-L435 counterfactual
  it('a fresh install carries none of this state: it was preserved by the update, not regenerated by install', () => {
    for (const k of ['.ukit/storage/uve/env.json', '.ukit/storage/test-batches/history.json', '.ukit/storage/test-batches.json']) expect(freshFiles[k], k).toBeUndefined();
    expect(Object.keys(pick(freshFiles, '.ukit/storage/uve/evidence/'))).toHaveLength(0);
    expect(Object.keys(pick(freshFiles, '.ukit/storage/mission/'))).toHaveLength(0);
    expect(Object.keys(pick(freshFiles, 'docs/release/'))).toHaveLength(0);
    const cfg = JSON.parse(fs.readFileSync(path.join(fresh, '.ukit', 'storage', 'config.json'), 'utf8'));
    expect(cfg.autonomy.level).not.toBe('free-run');
  });
});
