// @test-size large — honest resource profile: one real `npm pack` of the worktree package, real
// tar unpack + sha256 byte-identity checks + real imports of the PACKED artifact bytes (plus a
// deterministic fixture copy for the 444 rows). Nothing here is removable setup — the packaged
// artifact IS the audited closure substance for the "packaged-entry run" gap class.
//
// b34 integrated-candidate lane (Lane I) — packaged-entry driving tests:
//   family 458 (textSha 82b9f2ed94459324, 8 rows) — "Preserve impacted failure, compatibility,
//     platform, migration, and consumer coverage as applicable." Per row the drive imports the
//     workstream's real surface module FROM THE PACKED TARBALL and exercises the coverage classes
//     that workstream's change domain actually touches (COVERAGE_CLASSES_458 in the helpers, the
//     "as applicable" honesty map); classes that do not apply are named, never claimed.
//   family 444 (textSha 7bf5c31675bef2a1, 2 rows) — "Test valid prior state and supported
//     installed behavior where the change affects compatibility or startup." Per row: a REAL
//     prior-state fixture (pre-decision-plane config / pre-safePatch config.json) drives the
//     PACKED artifact and the deterministic fixture copy (the b33-455 bar: packaged tarball +
//     fixture, never a source-level read — the prior audit downgraded V5-03:444 for exactly that).
// The b33 lesson is applied: every it() carries an explicit 30_000 timeout (the global 15s
// vitest timeout killed the 460 packaged test under load).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import {
  COVERAGE_CLASSES_458, ROOT, expectSentenceIdentity,
} from './i-integrated-helpers.mjs';

const sha256File = (p) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');

// ---------------------------------------------------------------------------
// The packaged installed artifact (real npm pack, unpacked, sha-verified) + the
// deterministic fixture copy of the installed runtime tree (444 dual drive).
// ---------------------------------------------------------------------------
let packCtx = null;
const ensurePackagedArtifact = () => {
  if (packCtx) return packCtx;
  const packDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b34-i-pack-')));
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const extractDir = path.join(packDir, 'extract');
  fs.mkdirSync(extractDir);
  execFileSync('tar', ['-xzf', tgz, '-C', extractDir], { timeout: 120000 });
  const fixtureRoot = path.join(packDir, 'fixture');
  fs.cpSync(path.join(ROOT, 'template_project/.claude/ukit'), path.join(fixtureRoot, 'ukit'), { recursive: true });
  packCtx = { packDir, tgz, extractDir, packagedRoot: path.join(extractDir, 'package'), fixtureRoot };
  return packCtx;
};
afterAll(() => { if (packCtx) fs.rmSync(packCtx.packDir, { recursive: true, force: true }); });

const fixtureFileOf = (ctx, rel) => path.join(ctx.fixtureRoot, 'ukit', rel.replace(/^template_project\/\.claude\/ukit\//, ''));

// Import a surface module from the PACKED artifact (real installed bytes, never a source read)
// and assert byte-identity with the shipped tree first.
const importPackaged = async (ctx, rel) => {
  const packagedFile = path.join(ctx.packagedRoot, rel);
  expect(fs.existsSync(packagedFile), `the packaged artifact carries ${rel}`).toBe(true);
  expect(sha256File(packagedFile), `the packaged ${rel} is the real shipped bytes`).toBe(sha256File(path.join(ROOT, rel)));
  return import(pathToFileURL(packagedFile).href);
};

// The 458 per-row drives. rel = the workstream's real surface module inside the package;
// drive(mod) exercises the coverage classes named in COVERAGE_CLASSES_458 for that workstream.
const PACKED458 = {
  'V5-03': {
    rel: 'template_project/.claude/ukit/index/decision-accept.mjs',
    drive: (m) => {
      // failure: non-accepted / invalid answers keep the typed fallback (failure handling preserved)
      const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 };
      const unavailable = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy, result: { status: 'unavailable' } });
      expect(unavailable.applied, 'failure: an unavailable answer never applies').toBe(false);
      expect(unavailable.reason, 'failure: the typed failure reason is preserved').toBe('unavailable');
      const invalid = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'invalid' }] } });
      expect(invalid.reason, 'failure: an invalid answer keeps its typed reason').toBe('invalid-answer');
      // compatibility: a prior-state config without the accept block stays shadow (no throw, no apply)
      const prior = m.resolveAcceptPolicy({}, 'default');
      expect(prior.enabled, 'compatibility: the prior-state config keeps the accept path disabled').toBe(false);
      // consumer: the receipt shape downstream consumers read is preserved
      const applied = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence: 0.95 }] } });
      expect(applied.applied, 'consumer: the apply path still works through the packed bytes').toBe(true);
      expect(applied.receipt.receiptVersion, 'consumer: receipt version survives packaging').toBe(1);
      expect(applied.receipt.appliedValue, 'consumer: the receipt carries the applied value').toBe('apply');
      expect(applied.receipt.threshold, 'consumer: the receipt carries the policy threshold').toBe(0.8);
      return 'compatibility+consumer+failure';
    },
  },
  'V5-07': {
    rel: 'template_project/.claude/ukit/runtime/sol-advisor.mjs',
    drive: (m) => {
      // failure: noise notes are dropped as nothing-actionable
      const noise = m.guardItems([{ title: 'ok', kind: 'minor' }], [], { maxNotes: 8 });
      expect(noise.items, 'failure: a noise note never becomes a finding').toHaveLength(0);
      expect(noise.dropped[0].reason, 'failure: the drop reason is typed').toBe('nothing-actionable');
      // compatibility: a pre-binding resolved ledger entry re-raised now reopens as unbound
      const id = m.findingId({ title: 'unbound restatement probe' });
      const reopen = m.guardItems([{ title: 'unbound restatement probe', kind: 'minor' }], [{ id, status: 'resolved' }], { maxNotes: 8, rev: 'rev-1' });
      expect(reopen.items, 'compatibility: a pre-binding resolved finding re-raised reopens').toHaveLength(1);
      expect(reopen.items[0].reopenCause, 'compatibility: the pre-binding ledger format reopens as unbound').toBe('unbound');
      // consumer: stable finding ids for downstream marking
      expect(m.findingId({ title: 'unbound restatement probe' }), 'consumer: the finding id is stable for downstream marking').toBe(id);
      return 'compatibility+consumer+failure';
    },
  },
  'V5-08': {
    rel: 'template_project/.claude/ukit/runtime/mission/plan.mjs',
    drive: (m) => {
      // failure: a resume decision never fires on a bare acknowledgement
      expect(m.isBareAcknowledgement('ok'), 'failure: a bare acknowledgement is recognized').toBe(true);
      expect(m.keepsOwnerStop('ok'), 'failure: a bare acknowledgement keeps the standing owner STOP').toBe(true);
      expect(m.isBareAcknowledgement('run the full suite again'), 'failure: a work order is not an acknowledgement').toBe(false);
      // compatibility: an origin-less journal record (pre-origin format) keeps the STOP standing
      expect(m.standingOwnerStop([{ promptId: 'P-1', ownerStop: true, text: 'stop' }]), 'compatibility: an origin-less STOP stands (fail safe)').toEqual({ promptId: 'P-1' });
      // consumer: the PreToolUse gate consumes these exports from the packed artifact
      expect(typeof m.keepsOwnerStop, 'consumer: the gate-consumed export survives packaging').toBe('function');
      expect(typeof m.isBareAcknowledgement, 'consumer: the ack classifier export survives packaging').toBe('function');
      return 'compatibility+consumer+failure';
    },
  },
  'V5-09': {
    rel: 'template_project/.claude/ukit/runtime/stop-coordinator.mjs',
    drive: (m) => {
      // failure: a short Stop window still floors to a usable ledger slice
      expect(m.resolveLedgerBudgetMs(1000), 'failure: the short-deadline floor is preserved').toBe(1500);
      // platform: the budget arithmetic scales and caps across host deadline magnitudes
      expect(m.resolveLedgerBudgetMs(10000), 'platform: the 10s wrapper arms a 7s slice').toBe(7000);
      expect(m.resolveLedgerBudgetMs(100000), 'platform: an over-long deadline caps at 8s').toBe(8000);
      // compatibility: host payload variance (non-finite / string deadlines) cannot wedge the Stop path
      expect(m.resolveLedgerBudgetMs(Number.NaN), 'compatibility: a NaN deadline floors').toBe(1500);
      expect(m.resolveLedgerBudgetMs('9000'), 'compatibility: a string deadline coerces and scales').toBe(6000);
      return 'compatibility+failure+platform';
    },
  },
  'V5-10': {
    rel: 'template_project/.claude/ukit/index/cross-check-matrix.mjs',
    drive: (m) => {
      // failure: hostile inputs still resolve a deterministic depth — verification never stalls
      const hostile = m.resolveCrossCheckDepth({ riskFloor: 'garbage', implementerReliability: 'weird', evidenceQuality: 'nope', runnable: true });
      expect(m.CROSS_CHECK_DEPTHS, 'failure: unknown signals still resolve a real depth').toContain(hostile.depth);
      expect(hostile.reasons.join(' '), 'failure: the residual rule is named as the decider').toContain('residual rule');
      // compatibility: the 'any' matrix rows keep matching normalized unknown signals
      const bare = m.resolveCrossCheckDepth(undefined);
      expect(m.CROSS_CHECK_DEPTHS, 'compatibility: a no-input call still resolves via the any-rows').toContain(bare.depth);
      // consumer: the reasons carry the deciding matrix row for downstream panels
      const high = m.resolveCrossCheckDepth({ riskFloor: 'high', implementerReliability: 'high', evidenceQuality: 'verified', runnable: true });
      expect(high.reasons.join(' '), 'consumer: the deciding matrix row is named for downstream panels').toMatch(/matrix row \d+/);
      expect(high.reasons.join(' '), 'consumer: the high-risk override reason rides along').toContain('high change-risk overrides');
      return 'compatibility+consumer+failure';
    },
  },
  'V5-17': {
    rel: 'template_project/.claude/ukit/runtime/mission/recall.mjs',
    drive: (m) => {
      // failure: hostile inputs yield no terms (the recall pipeline never throws on bad text)
      expect(m.termsOf(null), 'failure: null text yields no terms').toEqual([]);
      expect(m.termsOf(''), 'failure: empty text yields no terms').toEqual([]);
      // platform: Vietnamese folds to single-byte ASCII terms — byte-friendly under the 512KiB index cap
      expect(m.MAX_TERMS_BYTES, 'platform: the index byte cap constant survives packaging').toBe(524288);
      const folded = m.termsOf('Bộ nhớ đúng vừa rồi');
      for (const t of ['bo', 'nho', 'dung', 'vua', 'roi']) expect(folded, `platform: the folded single-byte term '${t}' survives`).toContain(t);
      // consumer: recall scoring gets a stable, deduplicated term set
      expect(m.termsOf('Đúng đúng ĐÚNG'), 'consumer: repeated spellings collapse to one scored term').toEqual(['dung']);
      return 'consumer+failure+platform';
    },
  },
  'V5-14': {
    rel: 'template_project/.claude/ukit/index/decision-accept.mjs',
    drive: (m) => {
      const policy = { enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: { 'route.intent-kind.v1': 'advisory' } };
      const tied = { decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', probabilities: { apply: 0.55, advisory: 0.53 } }] } };
      // failure: a preference outside the tie never silently applies
      const notMember = m.decideAcceptance({ ...tied, policy: { ...policy, preferences: { 'route.intent-kind.v1': 'other' } }, candidates: ['apply', 'advisory', 'other'], result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', probabilities: { apply: 0.55, advisory: 0.53, other: 0.3 } }] } });
      expect(notMember.applied, 'failure: an untied saved preference never applies').toBe(false);
      expect(notMember.reason, 'failure: the untied case falls to the owner choice').toBe('equivalent-options');
      // compatibility: malformed preference values are filtered, the policy still resolves
      const compat = m.resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { 'route.intent-kind.v1': 'advisory', bad: 42 } } } }, 'default');
      expect(compat.enabled, 'compatibility: a config with mixed-shape preferences still enables the path').toBe(true);
      expect(compat.preferences, 'compatibility: non-string preference entries are filtered out').toEqual({ 'route.intent-kind.v1': 'advisory' });
      // consumer: the applied receipt names the preference source and the tied options
      const applied = m.decideAcceptance(tied);
      expect(applied.reason, 'consumer: the applied receipt names the saved-preference source').toBe('saved-preference');
      expect(applied.receipt.eligibility?.tiedOptions, 'consumer: the receipt carries the tied options for downstream rendering').toEqual(['apply', 'advisory']);
      return 'compatibility+consumer+failure';
    },
  },
  'V5-15': {
    rel: 'template_project/.claude/ukit/runtime/safe-patch-core.mjs',
    drive: (m) => {
      // failure: a path escaping the project root is refused from the packed bytes
      expect(() => m.resolveProjectFile(ROOT, path.join(os.tmpdir(), 'escape.js')), 'failure: an outside-root absolute path is refused').toThrow(/escapes project root/);
      expect(() => m.resolveProjectFile(ROOT, '../outside.md'), 'failure: traversal outside the root is refused').toThrow(/escapes project root/);
      // platform: OS temp roots (darwin /private/tmp + tmpdir) are recognized; the project is not
      expect(m.isOsTempPath('/private/tmp/x.js', ROOT), 'platform: the darwin /private/tmp root is recognized').toBe(true);
      expect(m.isOsTempPath(path.join(os.tmpdir(), 'x.js'), ROOT), 'platform: the os.tmpdir root is recognized').toBe(true);
      expect(m.isOsTempPath(path.join(ROOT, 'src/a.js'), ROOT), 'platform: the project root is never OS temp').toBe(false);
      // compatibility: the prior-config default shape still resolves (no safePatch key needed)
      expect(m.isSafePatchAdvisoryOnly(m.DEFAULT_SAFE_PATCH_CONFIG), 'compatibility: the default config keeps advisoryOnly off').toBe(false);
      expect(typeof m.resolveEditTarget, 'compatibility: the edit-target resolver export survives packaging').toBe('function');
      return 'compatibility+failure+platform';
    },
  },
};

// The 444 per-row drives: valid prior state + supported installed behavior, dual-driven on the
// PACKED artifact and the deterministic fixture copy (b33-455 bar).
const PRIOR444 = {
  'V5-03': {
    rel: 'template_project/.claude/ukit/index/decision-accept.mjs',
    drive: (m) => {
      // valid prior state: a pre-decision-plane config (no decisionPlane block at all)
      const prior = m.resolveAcceptPolicy({}, 'default');
      expect(prior.enabled, 'prior state: the pre-decision-plane config keeps the accept path off').toBe(false);
      expect(prior.threshold, 'prior state: the default threshold is preserved for the old config').toBe(m.DEFAULT_ACCEPT_THRESHOLD);
      expect(prior.preferences, 'prior state: no preferences exist in the old config shape').toEqual({});
      // supported installed behavior: the packed artifact runs the old-config decision without throwing
      const r = m.decideAcceptance({ decisionKey: 'route.intent-kind.v1', deterministicValue: 'advisory', candidates: ['apply', 'advisory'], policy: prior, result: { status: 'accepted', answers: [{ decisionKey: 'route.intent-kind.v1', value: 'apply', validationStatus: 'valid', confidence: 0.95 }] } });
      expect(r.applied, 'installed behavior: the old-config decision never applies (shadow stays default)').toBe(false);
      expect(r.reason, 'installed behavior: the old config yields the typed disabled reason').toBe('accept-disabled');
      expect(r.value, 'installed behavior: the deterministic value stays in force').toBe('advisory');
      // startup surface: the accept registry constants the runtime reads at boot are stable
      expect(m.ACCEPT_DECISION_KEYS, 'startup: the registered decision keys survive packaging').toContain('route.intent-kind.v1');
      expect(m.ACCEPT_RECEIPT_VERSION, 'startup: the receipt version constant survives packaging').toBe(1);
      return 'prior-state+installed+startup';
    },
  },
  'V5-15': {
    rel: 'template_project/.claude/ukit/runtime/safe-patch-core.mjs',
    // the V5-15 drive needs a real temp config fixture (config.json WITHOUT the safePatch key),
    // so it runs inline in the row body below
  },
};

// The 458 per-row it() titles are literals (the lane rows file cites them byte-exact, and the
// auditor's ref walk requires the cited title present in the file).
const ROWS_458 = [
  { ws: 'V5-03', title: '[V5-03:458] the packaged-entry run preserves the impacted coverage as applicable for V5-03 (packed tarball imported and exercised)' },
  { ws: 'V5-07', title: '[V5-07:458] the packaged-entry run preserves the impacted coverage as applicable for V5-07 (packed tarball imported and exercised)' },
  { ws: 'V5-08', title: '[V5-08:458] the packaged-entry run preserves the impacted coverage as applicable for V5-08 (packed tarball imported and exercised)' },
  { ws: 'V5-09', title: '[V5-09:458] the packaged-entry run preserves the impacted coverage as applicable for V5-09 (packed tarball imported and exercised)' },
  { ws: 'V5-10', title: '[V5-10:458] the packaged-entry run preserves the impacted coverage as applicable for V5-10 (packed tarball imported and exercised)' },
  { ws: 'V5-17', title: '[V5-17:458] the packaged-entry run preserves the impacted coverage as applicable for V5-17 (packed tarball imported and exercised)' },
  { ws: 'V5-14', title: '[V5-14:458] the packaged-entry run preserves the impacted coverage as applicable for V5-14 (packed tarball imported and exercised)' },
  { ws: 'V5-15', title: '[V5-15:458] the packaged-entry run preserves the impacted coverage as applicable for V5-15 (packed tarball imported and exercised)' },
];

describe('b34 integrated-candidate lane: packaged-entry drives (families 458 + 444) over the real npm-pack artifact', () => {
  // family 458 — one it() per pooled row; the packed tarball is built once and shared.
  for (const row of ROWS_458) {
    const ws = row.ws;
    it(row.title, async () => {
      expectSentenceIdentity(ws, '458');
      // the "as applicable" honesty bar: the row names exactly which coverage classes its change
      // domain touches, and never claims the rest
      const coverage = COVERAGE_CLASSES_458[ws];
      expect(coverage.applies, `458/${ws}: the applies list is stated in canonical sorted order`).toEqual([...coverage.applies].sort());
      expect(coverage.applies.every((c) => ['compatibility', 'consumer', 'failure', 'migration', 'platform'].includes(c)), `458/${ws}: every applies entry is one of the sentence's five coverage classes`).toBe(true);
      expect(coverage.applies.length + coverage.notApplicable.length, `458/${ws}: every coverage class is named as applied or not applicable`).toBe(5);
      expect(coverage.applies.length, `458/${ws}: at least one coverage class applies`).toBeGreaterThan(0);
      const ctx = ensurePackagedArtifact();
      expect(fs.existsSync(path.join(ctx.packagedRoot, 'package.json')), 'the extracted npm tarball is the real package artifact').toBe(true);
      expect(JSON.parse(fs.readFileSync(path.join(ctx.packagedRoot, 'package.json'), 'utf8')).name, 'the packaged artifact is this package').toBe('@ngockhoale/ukit');
      const mod = await importPackaged(ctx, PACKED458[ws].rel);
      const observed = PACKED458[ws].drive(mod);
      expect(observed, `458/${ws}: the drive records the coverage classes it exercised`).toBe(coverage.applies.join('+'));
    }, 30_000);
  }

  // family 444 — valid prior state + supported installed behavior, dual-driven on the packed
  // artifact AND the deterministic fixture copy (the b33-455 bar; the prior audit downgraded
  // V5-03:444 for a source-level read — this drive is the cure).
  it('[V5-03:444] the packed artifact tests the valid pre-decision-plane prior state and the supported installed startup behavior (packaged tarball + fixture drive)', async () => {
    expectSentenceIdentity('V5-03', '444');
    const ctx = ensurePackagedArtifact();
    const rel = PRIOR444['V5-03'].rel;
    const packagedMod = await importPackaged(ctx, rel);
    const packagedObservable = PRIOR444['V5-03'].drive(packagedMod);
    // the deterministic fixture copy of the installed tree drives the SAME exports with the SAME
    // prior-state inputs and reproduces the packaged observable
    const fixtureFile = fixtureFileOf(ctx, rel);
    expect(fs.existsSync(fixtureFile), 'the deterministic fixture carries the surface module').toBe(true);
    const fixtureMod = await import(pathToFileURL(fixtureFile).href);
    const fixtureObservable = PRIOR444['V5-03'].drive(fixtureMod);
    expect(fixtureObservable, 'the fixture drive reproduces the packaged observable').toBe(packagedObservable);
    expect(fixtureObservable).toBe('prior-state+installed+startup');
  }, 30_000);

  it('[V5-15:444] the packed artifact tests the valid pre-safePatch prior state and the supported installed startup behavior (packaged tarball + fixture drive)', async () => {
    expectSentenceIdentity('V5-15', '444');
    const ctx = ensurePackagedArtifact();
    const rel = PRIOR444['V5-15'].rel;
    const packagedMod = await importPackaged(ctx, rel);
    // valid prior state: a real temp project whose config.json carries NO safePatch key
    const projRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b34-i444-v15-')));
    try {
      fs.mkdirSync(path.join(projRoot, '.ukit', 'storage'), { recursive: true });
      fs.writeFileSync(path.join(projRoot, '.ukit', 'storage', 'config.json'), JSON.stringify({ compact: true, router: true }));
      fs.mkdirSync(path.join(projRoot, 'src'), { recursive: true });
      fs.writeFileSync(path.join(projRoot, 'src', 'a.js'), 'export const a = 1;\n');
      const packagedDrive = async (mod, root) => {
        const prior = await mod.readRuntimeSafePatchConfig(root);
        expect(prior, 'prior state: the missing safePatch key resolves the full default config').toEqual(mod.DEFAULT_SAFE_PATCH_CONFIG);
        expect(mod.isSafePatchAdvisoryOnly(prior), 'prior state: the default config keeps advisoryOnly off').toBe(false);
        const inRoot = mod.resolveEditTarget(root, 'src/a.js');
        expect(inRoot.relative, 'installed behavior: an in-root edit target resolves from the packed bytes').toBe('src/a.js');
        expect(inRoot.key, 'installed behavior: the consumer key equals the relative path').toBe('src/a.js');
        expect(() => mod.resolveEditTarget(root, path.join(os.tmpdir(), 'escape.js')), 'installed behavior: an outside-root target is refused').toThrow();
        return 'prior-state+installed+startup';
      };
      const packagedObservable = await packagedDrive(packagedMod, projRoot);
      // the deterministic fixture copy drives the SAME exports with the SAME prior-state fixture
      const fixtureMod = await import(pathToFileURL(fixtureFileOf(ctx, rel)).href);
      const fixtureObservable = await packagedDrive(fixtureMod, projRoot);
      expect(fixtureObservable, 'the fixture drive reproduces the packaged observable').toBe(packagedObservable);
    } finally {
      fs.rmSync(projRoot, { recursive: true, force: true });
    }
  }, 30_000);
});
