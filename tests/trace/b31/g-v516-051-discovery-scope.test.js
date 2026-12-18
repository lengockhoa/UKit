// @test-size small
// b31 lane g16 — ledger row V5-16:051. Master sentence (sha-verified against the untracked master
// capture docs/UKit-v5-ALL-PROMPTS.txt, "BEGIN V5-16" line 051; row text-sha 0248c90224edac34):
//   "Reassess the chosen change for real project and workspace discovery if it expands affected
//    callers, supported behavior, or owner authority."
// The real project/workspace discovery entry points are `discoverProjectFiles`
// (template_project/.claude/ukit/index/lib/index-core.mjs — git-tracked/file-tree + native-backend
// project discovery) and `deriveCargoCommands` (template_project/.claude/ukit/index/
// verification-plan.mjs — cargo project/workspace discovery incl. the mixed-language repo case
// proven by the batch-15-era w101 tests). This test records the REASSESSMENT VERDICT mechanically:
// (1) the shipped caller set of both entry points is enumerated by scanning every shipped module and
// is exactly the recorded bounded set; (2) real drives of both entry points over a temp mixed
// project write nothing and read no config (no new owner authority); (3) the discovery contract
// keeps its bounded shape (mixed-language --manifest-path resolution, bounded command plan, file
// record shape). No recorded pre-change caller baseline exists in the row's evidence or the batch
// closure evidence (checked mechanically in the basis case), so this test IS the recorded
// reassessment: the bounded sets asserted below reopen the row if any future change widens them.
// Cases: 6 (identity + affected callers incl. shipped-surface scan + owner authority + supported behavior + basis + dev-script exclusion)
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const REPO = path.resolve(import.meta.dirname, '../../..');
const SHIPPED = path.join(REPO, 'template_project/.claude/ukit');
const INDEX_CORE = 'template_project/.claude/ukit/index/lib/index-core.mjs';
const VERIFICATION_PLAN = 'template_project/.claude/ukit/index/verification-plan.mjs';
const { discoverProjectFiles } = await import(pathToFileURL(path.join(REPO, INDEX_CORE)).href);
const { deriveCargoCommands, cargoTestCommandFor } = await import(pathToFileURL(path.join(REPO, VERIFICATION_PLAN)).href);

const SENTENCE = 'Reassess the chosen change for real project and workspace discovery if it expands affected callers, supported behavior, or owner authority.';
const SENTENCE_SHA = createHash('sha256').update(SENTENCE.replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);

// RECORDED REASSESSMENT VERDICT — the bounded caller set of the real discovery entry points on the
// current shipped tree. discoverProjectFiles is called only inside its own module (buildCodeIndex
// and the staleness/ensure path); deriveCargoCommands only inside its own module (the cargo plan
// branch and the bug-triage command picker). Outside the shipped runtime exactly one SHIPPED-PACKAGE
// module touches them: the installer's source-parity re-export (src/index/buildIndex.js imports the
// name from the shipped module). Three dev-only scripts also call the entries; none ships — package
// files-globs exclude them, asserted mechanically below. A new caller on the shipped surface (src/,
// bin/, shipped template runtime) outside this set = a widened affected-caller set = this test fails.
const RECORDED_CALLERS = [
  { module: 'template_project/.claude/ukit/index/lib/index-core.mjs', entry: 'discoverProjectFiles', callSites: 2, definition: true },
  { module: 'template_project/.claude/ukit/index/verification-plan.mjs', entry: 'deriveCargoCommands', callSites: 2, definition: true },
];
const RECORDED_OUTSIDE_SHIPPED = [
  { module: 'src/index/buildIndex.js', entry: 'discoverProjectFiles', callSites: 0, importOnly: true },
];
const RECORDED_DEV_SCRIPT_CALLERS = [
  { module: 'scripts/bench/native-parity.mjs', entry: 'discoverProjectFiles', excludedBy: '!scripts/bench/**' },
  { module: 'scripts/native/bench-discover.mjs', entry: 'discoverProjectFiles', excludedBy: '!scripts/native/bench-*.mjs' },
  { module: 'scripts/e2e/v5-rust-installed.mjs', entry: 'deriveCargoCommands', excludedBy: '!scripts/e2e/v5-*-installed.mjs' },
];

const shippedModules = (dir, acc = []) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) shippedModules(p, acc);
    else if (e.name.endsWith('.mjs')) acc.push(p);
  }
  return acc;
};
const callSitesOf = (src, entry) => {
  const defRe = new RegExp(`(export\\s+)?(async\\s+)?function\\s+${entry}\\s*\\(`);
  return [...src.matchAll(new RegExp(`\\b${entry}\\s*\\(`, 'g'))]
    .filter((m) => {
      const lineStart = src.lastIndexOf('\n', m.index) + 1;
      const line = src.slice(lineStart, src.indexOf('\n', m.index)).trim();
      if (defRe.test(line)) return false; // the definition itself is not a caller
      return !/^(\/\/|\*|\/\*)/.test(line); // a doc-comment mention is not a caller
    }).map((m) => src.slice(0, m.index).split('\n').length);
};

// the mixed-language project the discovery change is about (batch-15-era w101 #422 shape)
const pkg = (name) => `[package]\nname = "${name}"\nversion = "0.1.0"\n`;
const MIXED = {
  'package.json': '{"name":"web"}\n',
  'web/a.js': 'export const a = 1;\n',
  'native/Cargo.toml': pkg('accel'),
  'native/src/lib.rs': 'pub fn lib() {}\n',
  'native/src/hot.rs': 'pub fn hot() {}\n',
};
let fx;
const snapshot = (root) => {
  const out = {};
  const walk = (dir, rel = '') => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = `${rel}${rel ? '/' : ''}${e.name}`;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else out[r] = createHash('sha256').update(fs.readFileSync(path.join(dir, e.name))).digest('hex');
    }
  };
  walk(root);
  return out;
};

beforeEach(() => {
  fx = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b31-g16-')));
  for (const [rel, body] of Object.entries(MIXED)) {
    fs.mkdirSync(path.dirname(path.join(fx, rel)), { recursive: true });
    fs.writeFileSync(path.join(fx, rel), body);
  }
});
afterEach(() => fs.rmSync(fx, { recursive: true, force: true }));

describe('b31 lane g16: the real project/workspace discovery change did not widen callers, behaviour or owner authority', () => {
  it('[V5-16:051 sentence identity] the pinned sentence hashes to the ledger text-sha recorded in docs/release/v5-trace/V5-16.json id 051', () => {
    const row = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/v5-trace/V5-16.json'), 'utf8'));
    const item = row.requirements.find((r) => r.id === '051');
    expect(item).toBeTruthy();
    expect(SENTENCE_SHA).toBe(item.textSha);
  });

  it('[V5-16:051 affected callers] the shipped caller set of both discovery entry points is exactly the recorded bounded set (no widening)', () => {
    const modules = shippedModules(SHIPPED).map((f) => path.relative(REPO, f));
    const seen = [];
    for (const rel of modules) {
      const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
      for (const entry of ['discoverProjectFiles', 'deriveCargoCommands']) {
        const sites = callSitesOf(src, entry);
        const isDef = new RegExp(`function\\s+${entry}\\s*\\(`).test(src);
        if (sites.length || isDef) seen.push({ module: rel, entry, callSites: sites.length, definition: isDef });
      }
    }
    expect(seen).toEqual(RECORDED_CALLERS);
    // outside the shipped runtime: only the installer's source-parity import surface, never a new caller
    for (const rec of RECORDED_OUTSIDE_SHIPPED) {
      const src = fs.readFileSync(path.join(REPO, rec.module), 'utf8');
      expect(callSitesOf(src, rec.entry), `${rec.module} ${rec.entry} call sites`).toHaveLength(rec.callSites);
      expect(src, `${rec.module} ${rec.entry} import-only`).toContain(rec.entry);
    }
    // the WHOLE shipped package surface (src/**/*.js, bin/*) is scanned: any module mentioning either
    // entry must be a recorded import-only surface — a new shipped caller reopens the row
    const shippedSrc = [];
    const scanJs = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) scanJs(p);
        else if (/\.(js|mjs|cjs)$/.test(e.name)) shippedSrc.push(path.relative(REPO, p));
      }
    };
    scanJs(path.join(REPO, 'src'));
    if (fs.existsSync(path.join(REPO, 'bin'))) scanJs(path.join(REPO, 'bin'));
    const shippedMentions = [];
    for (const rel of shippedSrc) {
      const src = fs.readFileSync(path.join(REPO, rel), 'utf8');
      for (const entry of ['discoverProjectFiles', 'deriveCargoCommands']) {
        if (src.includes(entry)) shippedMentions.push({ module: rel, entry, callSites: callSitesOf(src, entry).length, importOnly: !callSitesOf(src, entry).length });
      }
    }
    expect(shippedMentions).toEqual(RECORDED_OUTSIDE_SHIPPED);
  });

  it('[V5-16:051 dev-script callers] the three dev-only call sites exist but the npm package excludes every one of them (files globs asserted)', () => {
    const pkgJson = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    const files = pkgJson.files ?? [];
    // exact recorded globs: the string must be present in package.json files AND actually cover the module
    const globCovers = {
      '!scripts/bench/**': (m) => m.startsWith('scripts/bench/'),
      '!scripts/native/bench-*.mjs': (m) => /^scripts\/native\/bench-[^/]*\.mjs$/.test(m),
      '!scripts/e2e/v5-*-installed.mjs': (m) => /^scripts\/e2e\/v5-[^/]*-installed\.mjs$/.test(m),
    };
    for (const rec of RECORDED_DEV_SCRIPT_CALLERS) {
      const src = fs.readFileSync(path.join(REPO, rec.module), 'utf8');
      expect(src, `${rec.module} still calls ${rec.entry}`).toContain(rec.entry); // recorded, not vanished
      expect(files, `${rec.module}'s exclusion glob "${rec.excludedBy}" must be listed verbatim in package.json files`).toContain(rec.excludedBy);
      expect(globCovers[rec.excludedBy](rec.module), `"${rec.excludedBy}" must cover ${rec.module}`).toBe(true);
    }
    expect(files.length).toBeGreaterThan(0);
  });

  it('[V5-16:051 owner authority] real drives of both entry points over a mixed project write nothing and the shipped bodies carry no write/config authority', async () => {
    const before = snapshot(fx);
    const files = await discoverProjectFiles(fx);
    expect(files.length).toBeGreaterThan(3);
    const plan = await deriveCargoCommands({ rootDir: fx, targets: ['native/src/hot.rs', 'web/a.js'], rootManifest: false });
    expect(plan.commands[0]).toContain('--manifest-path native/Cargo.toml');
    expect(await cargoTestCommandFor(fx, 'native/src/hot.rs')).toContain('--manifest-path');
    expect(snapshot(fx)).toEqual(before); // discovery is read-only: zero bytes written, created or removed
    // the shipped entry-point bodies themselves name no write/mutation/config authority
    const bodies = [
      ['discoverProjectFiles', INDEX_CORE],
      ['deriveCargoCommands', VERIFICATION_PLAN],
    ].map(([entry, file]) => {
      const src = fs.readFileSync(path.join(REPO, file), 'utf8');
      const start = src.indexOf(`function ${entry}(`);
      const next = src.indexOf('\nexport ', start);
      return src.slice(start, next === -1 ? undefined : next);
    });
    for (const body of bodies) {
      for (const banned of ['writeFile', 'appendFile', 'rmSync', 'rm(', 'unlink', 'rename', 'mkdir', 'chmod', 'copyFile', 'config.json', 'storage/']) {
        expect(body.includes(banned), `discovery body carries no "${banned}"`).toBe(false);
      }
    }
  });

  it('[V5-16:051 supported behavior] the discovery contract keeps its bounded shape: mixed-language --manifest-path resolution, bounded plan, file-record shape', async () => {
    // mixed-language repo with no root manifest still resolves the nested crate by manifest path
    const plan = await deriveCargoCommands({ rootDir: fx, targets: ['native/src/hot.rs'], rootManifest: false });
    expect(plan.commands).toEqual(['cargo test -p accel --manifest-path native/Cargo.toml hot']);
    expect(plan.fallbackCommands).toEqual([]); // not risky: no whole-workspace fallback added
    // the plan stays bounded: at most 2 default runs, 1 feature-gated run, 2 dependent runs
    const src = fs.readFileSync(path.join(REPO, VERIFICATION_PLAN), 'utf8');
    expect(src).toContain('[...new Set(commands)].slice(0, 2)');
    expect(src).toContain('[...new Set(featureCommands)].slice(0, 1)');
    expect(src).toContain('depCmds.slice(0, 2)');
    // file discovery returns the same bounded record shape (no new per-record authority fields)
    const files = await discoverProjectFiles(fx);
    expect(files.length).toBeGreaterThan(3);
    for (const f of files) expect(Object.keys(f).sort()).toEqual(['absolutePath', 'mtimeMs', 'sha256', 'size']);
  });

  it('[V5-16:051 basis] no recorded pre-change caller baseline exists in the row evidence or batch closure evidence — this test records the reassessment verdict and basis', () => {
    // the row's original evidence ref (r224) is the batch-23 re-triage record: it names the need but carries no caller set;
    // the batch-31 closure record (r286) is the recorded reassessment this test pins
    const row = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/v5-trace/V5-16.json'), 'utf8'));
    const item = row.requirements.find((r) => r.id === '051');
    expect(item.evidence).toContain('r224');
    expect(item.evidence).toContain(Object.keys(row.refs).find((k) => row.refs[k] === 'doc:docs/release/evidence/v5-batch31-closures.json'));
    expect(row.refs.r224).toBe('doc:docs/release/evidence/v5-batch23-na-decisions.json');
    const triage = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-batch23-na-decisions.json'), 'utf8'));
    const decision = triage.decisions.find((d) => d.key === 'V5-16:051');
    expect(decision.need).toContain('did not widen affected callers, supported behaviour or owner authority');
    expect(JSON.stringify(decision).includes('caller set') || JSON.stringify(decision).includes('callers:')).toBe(false);
    // and no batch-15 closure evidence file exists to supply a pre-change baseline
    expect(fs.existsSync(path.join(REPO, 'docs/release/evidence/v5-batch15-closures.json'))).toBe(false);
    // verdict: the bounded caller set asserted above IS the recorded reassessment (no invented baseline);
    // the basis is RECORDED_CALLERS + the zero-write/zero-config real drives + the bounded contract shapes.
  });
});

// the temp fixtures are removed per test; nothing persists
afterAll(() => { /* fixtures already torn down in afterEach */ });
