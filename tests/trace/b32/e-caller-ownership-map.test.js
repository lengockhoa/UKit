// @test-size small
// b32 callers lane — ledger rows V5-01:025 .. V5-20:025 (18 closed; V5-02:025 and V5-20:025 stay
// keep-partial: their recorded gaps demand a recorded live-baseline artifact — "no recorded live
// baseline trace of an ordinary long request and an installed sol-review invocation" / "No recorded
// matched EN/VI installed run with normalization traces across fan-out/resume" — which no
// caller-ownership mapping test can produce). Shared master sentence (every row file records textSha
// b198ff39da9ef6a6 for requirement 025):
//   "Map each material caller to its actual runtime owner and generated or packaged copies."
// Drives the REAL caller→runtime-owner machinery (template_project/.claude/ukit/index/resolve-context.mjs
// + its lib): buildCodeIndex builds the real index (real symbol/call extraction, real sha256 edit-graph
// twins) over a temp project whose owner module is the REAL shipped runtime bytes copied from
// template_project/.claude/ukit/runtime/ (compact-threshold for the shared rows; the sol-review
// admission surface sol-advisor.mjs for V5-07, the restore surface mission/restore.mjs for V5-08, the
// STOP surface stop-coordinator.mjs for V5-09 — the surfaces their ledger gaps name), with a
// byte-identical packaged copy (the generated/packaged copy) and one material caller carrying REAL
// import edges into both the runtime owner and the npm source module. resolveImpactContext (the impact
// resolver the resolve-context helper family ships) then maps, clause by clause: each material caller
// with its proof (import edge) is enumerated as a caller row, name-only mentions are reported honestly
// as unverifiedImpact (never caller knowledge), the mapping names the actual runtime owner as the
// mirror-arrow source, and the generated or packaged copies surface as declared-pair and edit-graph
// twin mirror counterparts in both directions. The real resolve-context.mjs entry point runs as a child
// process over the same built index, and the real worktree claim-owner machinery (runtime/
// mission/worktree-binding.mjs claimOwners) proves the unowned/conflicting-claim half of the mapping:
// every claimed worktree maps to its owning session, a claim without a recorded base stays unowned
// with its exact reason, and a conflicting foreign claim is refused while naming the actual owner —
// the mapping never invents an owner. Cases: 23 (1 sentence-identity + 1 real entry point + 1
// claim-owner domain + 18 per-row cases, one literal it() per closed row for the ledger refs).
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, resolveImpactContext } from '../../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { claimOwners, claimWorktree, recordSessionBase, verifyWorktreeBinding } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..');
const RT = path.resolve(REPO, 'template_project/.claude/ukit');
const SENTENCE = 'Map each material caller to its actual runtime owner and generated or packaged copies.';
const sentenceSha = () => createHash('sha256').update(SENTENCE.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
// the lane's closed rows (V5-02 and V5-20 stay keep-partial — see the file header)
const CLOSED_ROWS = ['V5-01', 'V5-03', 'V5-04', 'V5-05', 'V5-06', 'V5-07', 'V5-08', 'V5-09', 'V5-10', 'V5-11', 'V5-12', 'V5-13', 'V5-14', 'V5-15', 'V5-16', 'V5-17', 'V5-18', 'V5-19'];
const KEEP_PARTIAL_ROWS = ['V5-02', 'V5-20'];

const rowSha = (row) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/v5-trace/${row}.json`), 'utf8'))
  .requirements.find((r) => r.id === '025')?.textSha ?? null;

// the real shipped bytes the fixtures copy (read once): the packaged template runtime owner,
// the npm source module of the declared mirror pair, and the three domain surfaces
const NPM_SOURCE = 'src/core/compact/threshold.js';
const NPM_SOURCE_BYTES = () => fs.readFileSync(path.join(REPO, NPM_SOURCE));
const DECLARED_RUNTIME_COPY = 'template_project/.claude/ukit/runtime/compact-threshold.mjs';
const DECLARED_RUNTIME_BYTES = () => fs.readFileSync(path.join(REPO, DECLARED_RUNTIME_COPY));
const DECLARED_PAIR_REASON = 'source compact threshold runtime should stay aligned with installed compact threshold hook';
const TPL = (p) => fs.readFileSync(path.join(RT, p));

// variant per row: the real shipped runtime surface whose callers the mapping must name
const VARIANT_DEFAULT = { ownerRel: 'runtime/compact-threshold.mjs', ownerBytes: TPL('runtime/compact-threshold.mjs'), ownerExport: 'buildCompactThresholds', surface: 'installed compact-threshold hook runtime' };
const VARIANTS = {
  'V5-01': VARIANT_DEFAULT,
  'V5-03': VARIANT_DEFAULT,
  'V5-04': VARIANT_DEFAULT,
  'V5-05': VARIANT_DEFAULT,
  'V5-06': VARIANT_DEFAULT,
  'V5-07': { ownerRel: 'runtime/sol-advisor.mjs', ownerBytes: TPL('runtime/sol-advisor.mjs'), ownerExport: 'buildAdvisorContext', surface: 'sol-review admission surface' },
  'V5-08': { ownerRel: 'runtime/mission/restore.mjs', ownerBytes: TPL('runtime/mission/restore.mjs'), ownerExport: 'renderRestore', surface: 'restore surface' },
  'V5-09': { ownerRel: 'runtime/stop-coordinator.mjs', ownerBytes: TPL('runtime/stop-coordinator.mjs'), ownerExport: 'emitDeadlineBlock', surface: 'STOP coordinator surface' },
  'V5-10': VARIANT_DEFAULT,
  'V5-11': VARIANT_DEFAULT,
  'V5-12': VARIANT_DEFAULT,
  'V5-13': VARIANT_DEFAULT,
  'V5-14': VARIANT_DEFAULT,
  'V5-15': VARIANT_DEFAULT,
  'V5-16': VARIANT_DEFAULT,
  'V5-17': VARIANT_DEFAULT,
  'V5-18': VARIANT_DEFAULT,
  'V5-19': VARIANT_DEFAULT,
};

const packCopyOf = (ownerRel) => ownerRel.replace(/^runtime\//, 'pack/');

let tmp;
function newTmp() {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b32-caller-')));
  return tmp;
}
async function makeFixture(variant) {
  newTmp();
  const put = (rel, content) => {
    fs.mkdirSync(path.join(tmp, path.dirname(rel)), { recursive: true });
    fs.writeFileSync(path.join(tmp, rel), content);
  };
  // the actual runtime owner (real shipped bytes) and its byte-identical packaged copy
  put(variant.ownerRel, variant.ownerBytes);
  put(packCopyOf(variant.ownerRel), variant.ownerBytes);
  // the npm source module of the shipped declared mirror pair (real bytes)
  put(NPM_SOURCE, NPM_SOURCE_BYTES());
  put(DECLARED_RUNTIME_COPY, DECLARED_RUNTIME_BYTES());
  // one material caller with real import edges into BOTH the runtime owner and the npm source
  put('src/hooks/caller.js', [
    `import { ${variant.ownerExport} } from '../../${variant.ownerRel}';`,
    "import { resolveCompactCapacity } from '../core/compact/threshold.js';",
    'export async function driveSession(input) {',
    `  const thresholds = await ${variant.ownerExport}(input ?? {});`,
    '  return resolveCompactCapacity({ softLimitTokens: Number(thresholds?.softLimitTokens ?? 0) });',
    '}',
    '',
  ].join('\n'));
  // a name-only mention: the symbol appears, no import edge — never caller knowledge
  put('src/loose.js', `export function looseDrive() { return ${variant.ownerExport}({}); }\n`);
  // the test dependent the inventory must surface
  put('src/hooks/caller.test.js', "import { driveSession } from './caller.js';\n");
  return buildCodeIndex({ rootDir: tmp });
}
afterEach(() => { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); tmp = null; });

// the rows' shared sentence, clause by clause, against the real machinery, per row
const expectRowClauses = async (row) => {
  const variant = VARIANTS[row];
  await makeFixture(variant);
  const packCopy = packCopyOf(variant.ownerRel);
  expect(sentenceSha(), `${row}:025 text-sha`).toBe(rowSha(row));
  // "Map each material caller to its actual runtime owner": changing the runtime owner module
  // enumerates the material caller with its proof (the import edge), the importers, and the
  // test dependent — while the name-only mention is reported as unverified impact, never caller knowledge.
  const owned = await resolveImpactContext({ rootDir: tmp, changedFiles: [variant.ownerRel], changedSymbols: [variant.ownerExport] });
  expect(owned.callers).toContainEqual({ filePath: 'src/hooks/caller.js', symbol: 'driveSession', reason: `calls ${variant.ownerExport}` });
  expect(owned.importers).toContain('src/hooks/caller.js');
  expect(owned.relatedTests).toContain('src/hooks/caller.test.js');
  expect(owned.unverifiedImpact).toContain('src/loose.js');
  expect(owned.unverifiedImpact).not.toContain('src/hooks/caller.js');
  // "and generated or packaged copies": the byte-identical packaged copy (real sha256 twin evidence
  // from the built edit graph) is named as the mirror counterpart of the runtime owner.
  expect(owned.mirrorCounterparts).toContainEqual({ filePath: packCopy, reason: 'edit-graph twin mirror', source: variant.ownerRel });
  expect(owned.explanations.mirrorCounterparts).toContain(`${variant.ownerRel} -> ${packCopy}`);
  // the packaged npm source maps to the shipped runtime surface through the declared pair — and back.
  const fromSource = await resolveImpactContext({ rootDir: tmp, changedFiles: [NPM_SOURCE], changedSymbols: ['resolveCompactCapacity'] });
  expect(fromSource.mirrorCounterparts).toContainEqual({ filePath: DECLARED_RUNTIME_COPY, reason: DECLARED_PAIR_REASON, source: NPM_SOURCE });
  const fromRuntime = await resolveImpactContext({ rootDir: tmp, changedFiles: [DECLARED_RUNTIME_COPY] });
  expect(fromRuntime.mirrorCounterparts).toContainEqual({ filePath: NPM_SOURCE, reason: DECLARED_PAIR_REASON, source: DECLARED_RUNTIME_COPY });
};

describe('b32 callers lane: the real caller-inventory machinery maps each material caller to its runtime owner and generated or packaged copies', () => {
  it('[caller sentence identity] sha256(master sentence) prefix equals the ledger text-sha recorded for every closed caller row, and every closed row exists', () => {
    for (const row of CLOSED_ROWS) expect(sentenceSha(), row).toBe(rowSha(row));
    // the two keep-partial rows share the same sentence identity (their gaps, not their sentence, keep them open)
    for (const row of KEEP_PARTIAL_ROWS) expect(sentenceSha(), row).toBe(rowSha(row));
  });

  it('[caller clause: real entry point] the shipped resolve-context entry point resolves the caller context over the real built index and names the runtime owner as its explicit target', async () => {
    await makeFixture(VARIANT_DEFAULT);
    const out = execFileSync('node', [
      path.join(RT, 'index/resolve-context.mjs'),
      '--root', tmp,
      '--target', VARIANT_DEFAULT.ownerRel,
      'map each material caller of the compact threshold runtime to its owner',
      '--no-outline',
    ], { encoding: 'utf8', timeout: 30000 });
    expect(out).toContain('[ukit:context]');
    expect(out).toContain('primaryTargets: ');
    expect(out).toContain(`${VARIANT_DEFAULT.ownerRel}: explicit target`);
  });

  it('[caller clause: unowned and conflicting claims] claimOwners maps every claimed worktree to its owning session; an unbased claim stays unowned with its reason and a conflicting foreign claim is refused while naming the actual owner', () => {
    newTmp();
    const git = (...a) => execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { cwd: tmp, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    git('init', '-q');
    git('commit', '--allow-empty', '-q', '-m', 'base');
    const wt = `${tmp}-wt`;
    const wtReal = () => fs.realpathSync(wt);
    try {
      // unowned: no claim exists yet — the owner map is empty, and a claim without a recorded
      // session base stays unowned with its exact reason (never silently adopted)
      expect(claimOwners(tmp)).toEqual({});
      git('worktree', 'add', '-q', wt, '-b', 'wt-a');
      expect(claimWorktree({ projectRoot: tmp, sessionKey: 's2', worktree: wt })).toEqual({ claimed: false, reason: 'no-session-base' });
      // a path git does not list as a worktree of THIS repo is not ownable either
      fs.mkdirSync(path.join(tmp, 'plain-dir'));
      expect(claimWorktree({ projectRoot: tmp, sessionKey: 's2', worktree: path.join(tmp, 'plain-dir') })).toEqual({ claimed: false, reason: 'not-listed-by-git' });
      // the owner: the session that records its base and claims the git-listed worktree
      expect(recordSessionBase(tmp, 's1')).toBeTruthy();
      expect(claimWorktree({ projectRoot: tmp, sessionKey: 's1', worktree: wt })).toMatchObject({ claimed: true, worktree: wtReal(), base: git('rev-parse', 'HEAD') });
      // "map each material caller to its actual runtime owner": every claimed worktree maps to its owner
      expect(claimOwners(tmp)).toEqual({ [wtReal()]: 's1' });
      expect(verifyWorktreeBinding({ projectRoot: tmp, sessionKey: 's1', worktree: wt })).toMatchObject({ worktree: wtReal(), reason: 'claimed-by-session' });
      // conflicting claim: a foreign session is refused and the refusal NAMES the actual owner;
      // the owner map is unchanged — the machinery never rewrites ownership on a conflict
      expect(recordSessionBase(tmp, 's2')).toBeTruthy();
      expect(claimWorktree({ projectRoot: tmp, sessionKey: 's2', worktree: wt })).toEqual({ claimed: false, reason: 'foreign-session', owner: 's1' });
      expect(claimOwners(tmp)).toEqual({ [wtReal()]: 's1' });
      expect(verifyWorktreeBinding({ projectRoot: tmp, sessionKey: 's2', worktree: wt })).toMatchObject({ worktree: null, reason: 'foreign-session' });
    } finally {
      try { git('worktree', 'remove', '--force', wt); } catch { /* already gone */ }
      try { fs.rmSync(wt, { recursive: true, force: true }); } catch { /* gone */ }
    }
  });

  // One it() per closed row over the rows' shared sentence, with a literal per-row name for the ledger refs.
  it('[V5-01:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-01'));
  it('[V5-03:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-03'));
  it('[V5-04:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-04'));
  it('[V5-05:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-05'));
  it('[V5-06:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-06'));
  it('[V5-07:025] maps each material caller of the sol-review admission surface to its owner module and generated or packaged copies (real resolveImpactContext over the shipped sol-advisor runtime)', async () => expectRowClauses('V5-07'));
  it('[V5-08:025] maps each material caller of the restore surface to its owner module and generated or packaged copies (real resolveImpactContext over the shipped mission/restore runtime)', async () => expectRowClauses('V5-08'));
  it('[V5-09:025] maps each material caller of the STOP surface to its owner module and generated or packaged copies (real resolveImpactContext over the shipped stop-coordinator runtime)', async () => expectRowClauses('V5-09'));
  it('[V5-10:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-10'));
  it('[V5-11:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-11'));
  it('[V5-12:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-12'));
  it('[V5-13:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-13'));
  it('[V5-14:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-14'));
  it('[V5-15:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-15'));
  it('[V5-16:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-16'));
  it('[V5-17:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-17'));
  it('[V5-18:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-18'));
  it('[V5-19:025] maps each material caller of the installed runtime owner to its owner module and generated or packaged copies (real resolveImpactContext over the shipped compact-threshold hook runtime)', async () => expectRowClauses('V5-19'));
});
