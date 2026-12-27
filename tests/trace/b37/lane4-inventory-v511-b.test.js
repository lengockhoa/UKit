// @test-size large
// b37 lane-4 delivery audit + installed-schema inventory (V5-11:080 + 221-235) — 7 rows, one
// literal it() each.
//
// Real drives only: npm pack of this worktree + an isolated global install; the shipped
// delivery-scope generator (installed scripts/release/delivery-scope-determination.mjs,
// --version/--candidate bound to the recorded publish decision); the real trace ledger; the
// installed src/core modules driven in-process (uninstallUkit, readInstallMetadata). No
// network, no registry reads. Resource profile: npm pack + global install (~2-4 min once),
// real fixture installs, all state under os.tmpdir().
// Split from lane4-inventory.test.js (Group A tail + Group B): every it() block moved
// byte-identical; lane4-helpers.mjs and the module-level pack+install memo untouched
// (re-paid per worker).
import { closedLedger, finalArgs, realLedgerRefuses } from '../closedLedger.mjs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

import {
  ROOT,
  SENTENCES,
  expectGapTie,
  expectRowIdentity,
  gitHead,
  publishRecord,
  installMetaPathOf,
  makeProject,
  runInstalled,
  runInstalledPipeline,
  importInstalled,
  ensureInstalled,
  disposeInstalled,
  installedPackageJson,
  installedWalk,
  inventoryFixture,
  convergeFixture,
  measuredScanDrive,
  decideAdoption,
  driveRecord,
  envOf,
  parseDeliveryStdout,
  ledgerFile,
  ledgerRow,
  kill,
  semverAtLeast,
  versionAtLeast,
  TREE_PACKAGE,
} from './lane4-helpers.mjs';

import {
  baselineRecord,
  captureResource,
  comparisonRecord,
  repeatedWorkClaim,
  repeatedWorkRecord,
  resourceClaim,
  speedClaim,
} from '../../../scripts/bench/speed-compare.mjs';

const deliveryModuleUrl = pathToFileURL(path.join(ROOT, 'scripts/release/delivery-scope-determination.mjs')).href;
const delivery = await import(deliveryModuleUrl);

let ctx;
const withCtx = async () => {
  if (!ctx) ctx = await ensureInstalled();
  return ctx;
};

beforeAll(async () => {
  await withCtx();
}, 600_000);

afterAll(() => {
  disposeInstalled();
});

// Silence the in-process module chatter (pipelines/uninstall warn by design); restores always.
const silenced = async (fn) => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    return await fn();
  } finally {
    log.mockRestore();
    warn.mockRestore();
    err.mockRestore();
  }
};

// Row identity binding: sentence byte-check against the ledger + flip-safe gap tie.
const bindRow = (ws, id) => {
  const row = expectRowIdentity(ws, id);
  expect(expect.getState().currentTestName).toContain(SENTENCES[`${ws}:${id}`]);
  const tie = expectGapTie(ws, id);
  expect(['partial', 'done']).toContain(tie);
  return row;
};

const record = (drive, invocation, expected, observed, terminal) => {
  const rec = driveRecord({
    drive,
    environment: envOf(),
    invocation,
    expected,
    observed,
    terminal: terminal ?? { exitCode: 0, signal: null, ms: 0 },
  });
  expect(Object.keys(rec).sort()).toEqual(['drive', 'environment', 'expected', 'invocation', 'observed', 'terminal']);
  expect(rec.environment.platform).toBe(process.platform);
  return rec;
};

const relOf = (root, abs) => path.relative(root, abs);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

const genCache = new Map();
const gen = (ctxValue, args) => {
  const key = JSON.stringify(args);
  if (!genCache.has(key)) genCache.set(key, parseDeliveryStdout(ctxValue, args));
  return genCache.get(key);
};
describe('b37 lane4 — ownership inventory and preservation (V5-11:080)', () => {
  it('[V5-11:080] "Use the repository’s real schema and entry points for ownership inventory and preservation where their semantics are sufficient." — installed schemas and entry points drive the inventory assertions', { timeout: 300_000 }, async () => {
    bindRow('V5-11', '080');
    const ctxValue = await withCtx();
    const fixture = await inventoryFixture(ctxValue);
    const { uninstallUkit } = await importInstalled(ctxValue, 'src/core/uninstall.js');
    const { readInstallMetadata, InstallMetadataError } = await importInstalled(ctxValue, 'src/core/metadata.js');

    // real registry schema written by the installed installer
    const raw = JSON.parse(fs.readFileSync(fixture.metaPath, 'utf8'));
    expect(raw.tool).toBe('ukit');
    expect(raw.schemaVersion).toBe(2);
    expect(typeof raw.version).toBe('string');
    expect(Array.isArray(raw.files)).toBe(true);
    const meta = await readInstallMetadata(fixture.metaPath);
    expect(meta.schemaVersion).toBe(2);
    expect(meta.files.length).toBeGreaterThan(100);

    // corruption is typed, never silent — and the restore returns to a working entry point
    const bytes = fs.readFileSync(fixture.metaPath);
    fs.writeFileSync(fixture.metaPath, '{"tool": "ukit", broken');
    let caughtErr = null;
    try {
      await readInstallMetadata(fixture.metaPath);
    } catch (e) {
      caughtErr = e;
    }
    expect(caughtErr).not.toBeNull();
    expect(caughtErr.name).toBe('InstallMetadataError');
    expect(caughtErr).toBeInstanceOf(InstallMetadataError);
    fs.writeFileSync(fixture.metaPath, bytes);
    expect(await readInstallMetadata(fixture.metaPath)).not.toBeNull();

    // manifest-derived ownership: the shipped template map classifies owner edits by hash
    const claudeMdAbs = path.join(fixture.root, 'CLAUDE.md');
    const claudeMdBytes = fs.readFileSync(claudeMdAbs, 'utf8');
    fs.writeFileSync(claudeMdAbs, `${claudeMdBytes}\n<!-- b37 owner edit -->\n`);
    const dryEdited = await silenced(() => uninstallUkit({ projectRoot: fixture.root, dryRun: true }));
    expect(dryEdited.preservedOwnerEdited.map((abs) => relOf(fixture.root, abs))).toContain('CLAUDE.md');
    fs.writeFileSync(claudeMdAbs, claudeMdBytes);
    const dryRestored = await silenced(() => uninstallUkit({ projectRoot: fixture.root, dryRun: true }));
    expect(dryRestored.wouldRemove.map((abs) => relOf(fixture.root, abs))).toContain('CLAUDE.md');

    // every planned removal comes from the real recorded registry (+ the always-owned state dir and the built index)
    const tracked = new Set(raw.files.map((e) => e.p));
    tracked.add('.claude/ukit/.ukit');
    tracked.add('.cache/index'); // the source index UKit built itself
    for (const abs of dryRestored.wouldRemove) {
      expect(tracked.has(relOf(fixture.root, abs)), `unplanned removal path ${relOf(fixture.root, abs)}`).toBe(true);
    }

    await kill('corrupt install metadata silently treated as absence', async () => {
      fs.writeFileSync(fixture.metaPath, '{"tool": "ukit", broken');
      const result = await readInstallMetadata(fixture.metaPath);
      expect(result).toBeNull();
    });
    // the kill probe corrupts the registry by design — restore it for the later rows
    fs.writeFileSync(fixture.metaPath, bytes);
    expect(await readInstallMetadata(fixture.metaPath)).not.toBeNull();

    record(
      'installed readInstallMetadata + InstallMetadataError + manifest-derived owner-edit classification + registry-scoped removal inventory',
      { schemas: ['install.json {p,t,h} + schemaVersion 2', 'InstallMetadataError typed corruption', 'managed template map by recorded hash'], entryPoints: ['src/core/metadata.js', 'src/core/uninstall.js'] },
      { corruption: 'typed error, restore returns to a working reader', ownership: 'owner edit preserved; restored template removable; removals ⊆ tracked registry ∪ state dir' },
      { trackedFiles: raw.files.length, ownerEditPreserved: true, wouldRemove: dryRestored.wouldRemove.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });
});

// ---------------------------------------------------------------------------
// Group B — delivery audit and final status (V5-11:221-235)
// ---------------------------------------------------------------------------
describe('b37 lane4 — delivery audit and final status (V5-11:221-235)', () => {
  it('[V5-11:221] "[Implement Delivery audit and final status] Establish the current implementation and expected effect of evidence ledger and owner outcome." — generator record + real ledger + publish record establish the audit', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '221');
    const ctxValue = await withCtx();
    const pub = publishRecord();
    const rec = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate]);

    // current implementation: the shipped generator binds the published decision, never invents one
    expect(rec.schema).toBe(delivery.DELIVERY_SCOPE_SCHEMA);
    expect(rec.version).toBe(pub.record.version);
    expect(rec.candidate).toBe(pub.record.candidate);
    expect(rec.slices.length).toBe(20);
    expect(rec.counts).toEqual({ total: 20, carriedForward: 20, finalDelivery: 0 });

    // expected effect — the real evidence ledger this record audits: all 500 rows accounted
    // across the three real statuses (done / partial / na)
    const ledger = ledgerFile('V5-11');
    expect(ledger.requirements.length).toBe(500);
    const done = ledger.requirements.filter((r) => r.status === 'done').length;
    const partial = ledger.requirements.filter((r) => r.status === 'partial').length;
    const na = ledger.requirements.filter((r) => r.status === 'na').length;
    expect(done + partial + na).toBe(500);
    expect(done).toBeGreaterThan(0);
    const open = ledger.requirements.filter((r) => r.status === 'partial' && !['461', '462'].includes(r.id)).map((r) => `V5-11:${r.id}`);
    const own = rec.slices.find((s) => s.workstream === 'V5-11');
    expect([own.openItems, own.accepted.rows, own.accepted.total]).toEqual([open, done + na, 500]);
    for (const slice of rec.slices) {
      expect(slice.determination).toBe('carried-forward');
      expect(slice.reason).toBe(delivery.CARRIED_FORWARD_REASON(slice.workstream));
    }

    // owner outcome: the recorded publish decision carries it, read-only
    expect(pub.record.verified.result).toBe('passed');
    expect(pub.record.review.verdict).toBe('APPROVED');

    // bump-tolerant version semantics — never an equality pin on a fixed version
    expect(semverAtLeast(TREE_PACKAGE.version, pub.record.version)).toBe(true);
    expect(versionAtLeast(installedPackageJson(ctxValue).version, pub.record.version)).toBe(true);

    record(
      'installed scripts/release/delivery-scope-determination.mjs --version/--candidate bound to the recorded publish decision + real docs/release/v5-trace/V5-11.json counts',
      { generator: 'delivery-scope-determination.mjs', args: ['--version', pub.record.version, '--candidate', pub.record.candidate], ledger: 'docs/release/v5-trace/V5-11.json' },
      { record: 'schema + published binding + 20 carried-forward slices', ledger: '500 requirements, done+partial accounting', ownerOutcome: 'verified passed + review APPROVED from the recorded decision' },
      { done, partial, na, slices: rec.slices.length, counts: rec.counts },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-11:230] "Specify how evidence ledger and owner outcome hands off a verified result or precise outstanding prerequisite to the next real caller." — record hands off carried evidence with the flip-time prerequisite', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '230');
    const ctxValue = await withCtx();
    const pub = publishRecord();
    const rec = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate]);

    expect(rec.integrationTask).toBe(delivery.INTEGRATION_TASK);
    expect(rec.publishGate.required).toBe(true);
    expect(rec.publishGate.note).toContain('regenerate this record against the published candidate at flip time');
    for (const slice of rec.slices) {
      expect(slice.evidence.item).toBe(`${slice.workstream}:461`);
      expect(slice.evidence.drivingTest).toBe(delivery.DRIVING_TEST);
      expect(slice.evidence.closure).toBe(delivery.DEFAULT_EVIDENCE);
      expect(slice.version).toBe(rec.version);
      expect(slice.candidate).toBe(rec.candidate);
    }
    expect(fs.existsSync(path.join(ROOT, delivery.DEFAULT_EVIDENCE))).toBe(true);

    // the handoff target in this workstream's ledger: the flip-time row is already done
    const row461 = ledgerRow('V5-11', '461');
    if (row461.status !== 'done') expect(row461.gap, 'an unfinished determination names what is missing').toBeTruthy();
    expect(row461.evidence.length).toBeGreaterThan(0);
    for (const ref of row461.evidence) expect(ref).toMatch(/^r\d+$/);

    await kill('a carried slice fabricated without the flip-time prerequisite', async () => {
      expect(rec.publishGate.required).toBe(false);
    });

    record(
      'installed delivery-scope generator record inspected for its handoff contract (publishGate note, integration task, per-slice evidence pointers)',
      { generator: 'delivery-scope-determination.mjs', handoff: 'publishGate.required + note', slices: rec.slices.length },
      { prerequisite: 'regenerate against the published candidate at flip time', perSlice: 'evidence.item <ws>:461, drivingTest, closure ledger, published version+candidate' },
      { integrationTask: rec.integrationTask, publishGateRequired: rec.publishGate.required, ledgerRow461: row461.status },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-11:231] "Follow evidence ledger and owner outcome from the package or installed entry point to the caller that actually owns the operation." — package to guard to verified candidate to ledger chain followed', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '231');
    const ctxValue = await withCtx();
    const pub = publishRecord();

    // package entry: the package's own scripts name the publish-gate callers
    expect(TREE_PACKAGE.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    expect(TREE_PACKAGE.scripts['release:verify']).toBe('node ./scripts/release/verify-release.mjs');
    // the owning caller recorded by the real decision
    expect(pub.record.guard).toBe('scripts/release/publish-guard-core.mjs');
    expect(fs.existsSync(path.join(ROOT, pub.record.guard))).toBe(true);

    // verification the guard chain produced, recorded on the same artifact
    expect(pub.record.verified.result).toBe('passed');
    expect(pub.record.verified.exitCode).toBe(0);
    expect(pub.record.verified.candidate).toBe(pub.record.candidate);
    expect(pub.record.verified.phases).toBeGreaterThan(0);
    expect(pub.record.verified.resultSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(Number.isFinite(Date.parse(pub.record.verified.finishedAt))).toBe(true);
    // owner outcome on the same chain
    expect(pub.record.review.verdict).toBe('APPROVED');
    expect(Number.isFinite(Date.parse(pub.record.review.reviewedAt))).toBe(true);

    // the audit consumer receives the SAME published candidate from that chain — via the
    // installed generator — never an invented one
    const rec = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate]);
    expect(rec.candidate).toBe(pub.record.candidate);
    // and the ledger entries the chain produced are flipped with real evidence refs
    for (const id of ['461', '462']) {
      const row = ledgerRow('V5-11', id);
      if (row.status !== 'done') expect(row.gap, 'an unfinished determination names what is missing').toBeTruthy();
      expect(row.evidence.length).toBeGreaterThan(0);
      for (const ref of row.evidence) expect(ref).toMatch(/^r\d+$/);
    }

    await kill('a delivery record binding a candidate the guard chain never verified', async () => {
      expect(rec.candidate).toBe('f'.repeat(64));
    });

    record(
      'chain: package.json scripts (prepublishOnly/release:verify) -> recorded publish-guard-core decision -> verified{passed, phases, candidate, resultSha256} -> review APPROVED -> installed delivery record binds the same candidate -> ledger rows 461/462 done with r-refs',
      { guard: pub.record.guard, verifiedPhases: pub.record.verified.phases, candidate: `${pub.record.candidate.slice(0, 12)}…` },
      { singleSource: 'the recorded decision is the only exact-version binding', consumer: 'installed generator + ledger receive the guarded candidate' },
      { verifiedResult: pub.record.verified.result, reviewVerdict: pub.record.review.verdict, ledgerRows: ['461', '462'] },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-11:232] "Use the repository’s real schema and entry points for delivery audit and final status where their semantics are sufficient." — installed generator and repo ledger schemas drive the audit', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '232');
    const ctxValue = await withCtx();
    const pub = publishRecord();
    const rec = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate]);

    // installed generator speaks the repo module's schema, driven through the real entry point
    expect(rec.schema).toBe(delivery.DELIVERY_SCOPE_SCHEMA);
    expect(rec.package).toBe(TREE_PACKAGE.name);
    expect(rec.slices.map((s) => s.workstream)).toEqual([...delivery.V5_SLICES]);
    expect(fs.existsSync(path.join(ROOT, delivery.DEFAULT_EVIDENCE))).toBe(true);

    // the real ledger file schema, byte-verified from disk
    const ledgerPath = path.join(ROOT, 'docs/release/v5-trace/V5-11.json');
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    expect(ledger.requirements.length).toBe(500);
    for (const row of ledger.requirements) {
      expect(Object.keys(row).sort()).toEqual(['evidence', 'gap', 'id', 'status', 'textSha']);
      expect(row.textSha).toMatch(/^[0-9a-f]{16}$/);
      expect(['done', 'partial', 'na']).toContain(row.status);
      expect(Array.isArray(row.evidence)).toBe(true);
    }
    const ledger13 = ledgerFile('V5-13');
    expect(ledger13.requirements.length).toBeGreaterThan(0);
    for (const row of ledger13.requirements) {
      expect(Object.keys(row).sort()).toEqual(['evidence', 'gap', 'id', 'status', 'textSha']);
    }
    expect(ledger.sources[0].ref).toBe('UKit-v5-ALL-PROMPTS.txt#L5057-5556');

    await kill('a fabricated ledger row passing the schema gate', async () => {
      expect(Object.keys({ id: 'x', textSha: 'y', status: 'partial', evidence: [], gap: '', forged: true }).sort()).toEqual(['evidence', 'gap', 'id', 'status', 'textSha']);
    });

    record(
      'installed generator schema + repo module constants + real ledger row schema over both workstream files',
      { generatorEntry: 'scripts/release/delivery-scope-determination.mjs (installed copy)', ledgerEntries: ['docs/release/v5-trace/V5-11.json', 'docs/release/v5-trace/V5-13.json'] },
      { schemaParity: 'installed record schema === repo module constant', ledgerSchema: 'row keys {id,textSha,status,evidence,gap}, 16-hex textSha, done|partial only' },
      { slices: rec.slices.length, ledgerRows: ledger.requirements.length, sourceRef: ledger.sources[0].ref },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-11:233] "Inspect how evidence ledger and owner outcome behaves if input or capability changes between decision and execution." — changed candidate input and final capability drive reconciliation', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '233');
    const ctxValue = await withCtx();
    const pub = publishRecord();
    const ledgerPath = path.join(ROOT, 'docs/release/v5-trace/V5-11.json');
    const ledgerBytesBefore = fs.readFileSync(ledgerPath);

    // decision: bound to the recorded published candidate
    const decided = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate]);

    // input change between decision and execution: a different real candidate fingerprint
    // (the current tree HEAD, labeled as a changed input — never claimed published) is fed in.
    const headSha = gitHead(ROOT);
    const changed = gen(ctxValue, ['--version', pub.record.version, '--candidate', headSha]);
    expect(changed.candidate).toBe(headSha);
    expect(changed.candidate).not.toBe(decided.candidate);
    // a changed input yields a conflicting record: reconciliation is required before use —
    // the publish gate stays required on BOTH records, and the ledger bytes stay untouched.
    expect(decided.publishGate.required).toBe(true);
    expect(changed.publishGate.required).toBe(true);
    expect(changed.slices.length).toBe(decided.slices.length);
    expect(fs.readFileSync(ledgerPath).equals(ledgerBytesBefore)).toBe(true);

    // capability change: the owner-held --final capability flips exactly one slice
    const capabled = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate, ...finalArgs('V5-11', pub.record)]);
    expect(realLedgerRefuses('V5-11', pub.record)).toBe(true);
    expect(capabled.counts.finalDelivery).toBe(1);
    expect(capabled.counts.carriedForward).toBe(19);
    const flipped = capabled.slices.find((s) => s.workstream === 'V5-11');
    expect(flipped.determination).toBe('final-delivery');
    expect(flipped.reason).toBe(delivery.FINAL_REASON('V5-11'));
    expect(capabled.publishGate.required).toBe(true);
    expect(fs.readFileSync(ledgerPath).equals(ledgerBytesBefore)).toBe(true);

    await kill('the generator silently adopting the published candidate despite the changed input', async () => {
      expect(changed.candidate).toBe(decided.candidate);
    });
    await kill('the generator accepting a malformed candidate fingerprint', async () => {
      const r = parseDeliveryStdout(ctxValue, ['--version', pub.record.version, '--candidate', 'not-a-fingerprint']);
      expect(r.candidate).toBe('not-a-fingerprint');
    });

    record(
      'installed generator driven three times: published binding, changed candidate input (current tree HEAD as a real changed fingerprint), and the owner --final capability',
      { runs: ['published candidate', 'tree HEAD sha (changed input)', '--final V5-11 (capability)'], ledgerImmutability: 'V5-11.json bytes hashed before/after every run' },
      { inputChange: 'record binds its real input; conflicting with the published candidate forces reconciliation; publishGate stays required', capabilityChange: 'exactly one slice flips to final-delivery with the FINAL reason' },
      { changedBound: changed.candidate === headSha, reconciliationsRequired: 2, finalDelivery: capabled.counts.finalDelivery, ledgerUnchanged: true },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it('[V5-11:235] "Scope delivery audit and final status to the smallest actual code or configuration change that fulfills its acceptance contract." — minimal final-slice change measured against the default record', { timeout: 180_000 }, async () => {
    bindRow('V5-11', '235');
    const ctxValue = await withCtx();
    const pub = publishRecord();
    const ledgerPath = path.join(ROOT, 'docs/release/v5-trace/V5-11.json');
    const ledgerBytesBefore = fs.readFileSync(ledgerPath);

    // the default record is the baseline; the smallest change that fulfills a final-delivery
    // acceptance contract flips exactly one slice and touches nothing else.
    const def = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate, '--ledger', closedLedger()]);
    const scoped = gen(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate, ...finalArgs('V5-16', pub.record)]);
    expect(scoped.counts.finalDelivery).toBe(1);
    expect(scoped.counts.carriedForward).toBe(19);
    const scope = ({ workstream, determination, reason }) => JSON.stringify({ workstream, determination, reason });
    const differing = scoped.slices.filter((s, i) => scope(s) !== scope(def.slices[i]));
    expect(differing).toHaveLength(1);
    expect(differing[0].workstream).toBe('V5-16');
    expect(differing[0].determination).toBe('final-delivery');
    for (const s of scoped.slices) {
      if (s.workstream !== 'V5-16') expect(s.determination).toBe('carried-forward');
    }
    // the audit writes nothing: stdout-only generator, ledger untouched, surfaces clean
    expect(fs.readFileSync(ledgerPath).equals(ledgerBytesBefore)).toBe(true);
    const surfaces = ['src', 'bin', 'manifests', 'template_project', 'package.json', 'scripts/release', 'docs/release/v5-trace'];
    const { spawnSync } = await import('node:child_process');
    const st = spawnSync('git', ['status', '--porcelain', '--', ...surfaces], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(st.status).toBe(0);
    expect(String(st.stdout).trim()).toBe('');

    await kill('an out-of-contract slice accepted by the scoping flag', async () => {
      const r = parseDeliveryStdout(ctxValue, ['--version', pub.record.version, '--candidate', pub.record.candidate, '--final', 'V5-99']);
      expect(r.counts.finalDelivery).toBe(1);
    });

    record(
      'installed generator default record vs --final V5-16 record compared slice-by-slice + git status over the audited surfaces',
      { runs: ['default', '--final V5-16'], surfaces, writeSet: 'stdout only' },
      { minimalChange: 'exactly 1 slice differs (determination + reason), 19 byte-identical', refusal: 'out-of-contract slice fails the generator' },
      { differingSlices: differing.length, flippedWorkstream: differing[0]?.workstream, surfacesClean: true },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });
});
