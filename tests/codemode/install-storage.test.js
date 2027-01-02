// @test-size medium
// Cap23 requirement 770: an update keeps the historical execution evidence. One real install into a temp project, Code Mode
// storage (journal, telemetry, registry, policy state) and the pre-existing history stores (execution ledger, hook latency)
// are filled, then a second install (the update) must leave every one of those files byte-equal. Cases: 3
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE'];
const EVIDENCE = {
  '.ukit/storage/codemode/journal/s1.jsonl': '{"op":"a","state":"SUCCEEDED"}\n{"op":"b","state":"STARTED"}\n',
  '.ukit/storage/codemode/telemetry/t-1-0.jsonl': '{"ts":1,"event":"run"}\n',
  '.ukit/storage/codemode/registry.json': '{"entries":{"k":{"n":3}}}',
  '.ukit/storage/codemode/policy-state.json': '{"circuits":[]}',
  '.ukit/storage/cache/exec-ledger/sess.json': '{"receipts":[{"toolName":"Bash","success":false}]}',
  '.ukit/storage/cache/hook-latency/sess.jsonl': '{"v":1,"outcome":"ok"}\n',
};
let base; let proj; let cfg; let savedEnv; let before;
const install = (version) => runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: path.join(base, 'home') });
const quiet = async (fn) => {
  const saved = { log: console.log, warn: console.warn };
  console.log = () => {}; console.warn = () => {};
  try { return await fn(); } finally { console.log = saved.log; console.warn = saved.warn; }
};
const snap = () => Object.fromEntries(Object.keys(EVIDENCE).map((r) => [r, fs.existsSync(path.join(proj, r)) ? fs.readFileSync(path.join(proj, r), 'utf8') : null]));

beforeAll(async () => {
  savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-cm-store-')));
  fs.mkdirSync(path.join(base, 'home'));
  Object.assign(process.env, { HOME: path.join(base, 'home'), USERPROFILE: path.join(base, 'home'), UKIT_CODEX_PLUGIN: 'off', UKIT_SELF_IMPROVE: '0' });
  proj = path.join(base, 'proj');
  fs.mkdirSync(proj);
  execFileSync('git', ['init', '-q'], { cwd: proj });
  cfg = { projectRoot: proj, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'), installMetaPath: path.join(proj, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(proj, '.claude/ukit/.ukit/backups') };
  await quiet(() => install('9.9.0-cm2'));
  for (const [rel, body] of Object.entries(EVIDENCE)) { fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true }); fs.writeFileSync(path.join(proj, rel), body); }
  before = snap();
  await quiet(() => install('9.9.1-cm2'));
}, 120000);

afterAll(() => {
  for (const [k, v] of Object.entries(savedEnv ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  if (base) fs.rmSync(base, { recursive: true, force: true });
});

describe('an update preserves historical execution evidence (770)', () => {
  it('the evidence files were written before the update', () => {
    expect(Object.values(before).every((v) => v !== null)).toBe(true);
  });

  it('.ukit/storage/codemode (journal, telemetry, registry, policy state) is byte-equal after the update', () => {
    const after = snap();
    for (const rel of Object.keys(EVIDENCE).filter((r) => r.includes('storage/codemode/'))) expect(after[rel], rel).toBe(before[rel]);
  });

  it('the existing execution ledger and hook-latency stores are byte-equal after the update', () => {
    const after = snap();
    for (const rel of Object.keys(EVIDENCE).filter((r) => r.includes('storage/cache/'))) expect(after[rel], rel).toBe(before[rel]);
  });
});
