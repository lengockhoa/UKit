import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// TASK-014 meta-tests: the suite audits itself. These tests must never be
// orphans (they live under tests/audit, inside the vitest glob), and each one
// pins a defect class the audit found or verified clean:
//   1. every tests/**/*.test.{js,mjs} file is collected by a runner
//   2. no leftover static .skip/.todo without a dated reason
//   3. tests-map.json (or a direct test reference) covers every src/**/*.js
//   4. fixture manifests reference only paths that exist
//   5. regression: the stale-skip / stale-wiring defects fixed in this task
//      stay fixed

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

const ALL_TEST_FILES = walk(path.join(ROOT, 'tests'))
  .filter((f) => /\.test\.(js|mjs)$/.test(f))
  .map(rel)
  .sort();

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const vitestConfig = fs.readFileSync(path.join(ROOT, 'vitest.config.js'), 'utf8');

// Mirror of vitest.config.js `exclude` — keep in sync mechanically: parse the
// literal exclude entries out of the config so this test fails if a new exclude
// is added without updating the runner-wiring picture.
function vitestExcludes() {
  const m = vitestConfig.match(/exclude:\s*\[([\s\S]*?)\]/);
  if (!m) return [];
  return [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
}

function matchesGlob(file, glob) {
  // Minimal glob: `**/` crosses zero or more directories, `*` stays inside one
  // path segment. `**/` is rewritten before segment-joining so no double slash
  // appears (tests/handoff/**/*.test.js must match tests/handoff/c33/x.test.js).
  const re = new RegExp(
    '^' + glob
      .replace(/\*\*\//g, '__DS__')
      .split('/')
      .map((seg) => seg
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[^/]*'))
      .join('/')
      .replace(/__DS__/g, '(?:[^/]+/)*') + '$',
  );
  return re.test(file);
}

describe('test suite health — runner wiring (case 1)', () => {
  const HANDOFF_GLOBS = ['tests/handoff/**/*.test.mjs', 'tests/handoff/**/*.test.js'];
  // Fixture acceptance suites are node:test files spawned by the benchmark
  // scorer tests via spawnSync `node --test` — intentionally outside vitest.
  // Fixture repo/reference payloads (e.g. F12's test/price.test.mjs) are
  // solution-artifact samples, not suite tests — same spawned/fixture lane.
  const SPAWNED_GLOBS = ['tests/fixtures/**/*.test.mjs'];

  it('package.json test:handoff glob covers every tests/handoff file', () => {
    const script = pkg.scripts['test:handoff'];
    expect(script).toBeTruthy();
    // Either explicit globs, or the isolated runner, which recursively collects every
    // tests/handoff/**/*.test.{mjs,js} file inside a disposable copy.
    const RUNNER_REL = 'scripts/test/run-handoff-isolated.mjs';
    if (script.includes(RUNNER_REL)) {
      const runner = fs.readFileSync(path.join(ROOT, RUNNER_REL), 'utf8');
      expect(runner).toContain("'tests', 'handoff'");
      expect(runner).toContain(String.raw`\.test\.(mjs|js)`);
    } else {
      for (const g of HANDOFF_GLOBS) {
        expect(script, `test:handoff must include glob ${g}`).toContain(g);
      }
    }
    const handoffFiles = ALL_TEST_FILES.filter((f) => f.startsWith('tests/handoff/'));
    expect(handoffFiles.length).toBeGreaterThan(0);
    for (const f of handoffFiles) {
      const covered = HANDOFF_GLOBS.some((g) => matchesGlob(f, g));
      expect(covered, `handoff file not covered by test:handoff globs: ${f}`).toBe(true);
    }
  });

  it('zero orphan test files: every test file is vitest-collected, handoff-collected, or explicitly spawned', () => {
    const excludes = vitestExcludes();
    const orphans = [];
    for (const f of ALL_TEST_FILES) {
      const isHandoff = HANDOFF_GLOBS.some((g) => matchesGlob(f, g));
      const isSpawned = SPAWNED_GLOBS.some((g) => matchesGlob(f, g));
      const isExcluded = excludes.some((g) => matchesGlob(f, g));
      if (isHandoff || isSpawned) continue;
      // vitest collects *.test.{js,mjs} under tests/ unless excluded.
      if (isExcluded) orphans.push(`${f} (excluded from vitest but not wired into any runner)`);
    }
    expect(orphans).toEqual([]);
  });

  it('vitest exclude list only contains entries that still exist and are justified', () => {
    const excludes = vitestExcludes();
    for (const g of excludes) {
      if (g.includes('node_modules') || g.includes('dist') || g.includes('build')
          || g.includes('.cache') || g === '**/.ukit/**' /* run-time state, never sources */ || g.includes('worktrees')) continue;
      // Every tests/** exclude must correspond to a wired runner.
      if (g.includes('tests/handoff')) {
        expect(pkg.scripts['test:handoff']).toBeTruthy();
      } else if (g.includes('tests/fixtures')) {
        // Spawned by tests/benchmarks/solutionDisciplineScorers*.test.js.
        const scorer = fs.readFileSync(
          path.join(ROOT, 'tests/benchmarks/solutionDisciplineScorersSafety.test.js'), 'utf8');
        expect(scorer).toContain('acceptance.test.mjs');
      } else {
        throw new Error(`unjustified vitest exclude: ${g}`);
      }
    }
  });
});

describe('test suite health — stale skips (case 2)', () => {
  // Static skips only: dot-skip / xit / dot-todo call sites. Conditional skips
  // (skipIf, ctx.skip(), `cond ? it : it.skip` — no call site) are legitimate
  // platform/environment posture, not stale leftovers.
  const STATIC_SKIP = /(?:describe|it|test)\.skip\s*\(|(?:^|[^a-zA-Z_.])xit\s*\(|(?:it|test|describe)\.todo\s*\(/;

  it('no test file carries a static skip/todo without a dated reason comment', () => {
    const offenders = [];
    for (const f of ALL_TEST_FILES) {
      const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');
      lines.forEach((line, i) => {
        if (!STATIC_SKIP.test(line)) return;
        // A dated reason (YYYY-MM-DD) on the same or previous line justifies it.
        const context = `${lines[i - 1] || ''}\n${line}`;
        if (!/20\d\d-\d\d-\d\d/.test(context)) {
          offenders.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
        }
      });
    }
    expect(offenders).toEqual([]);
  });
});

describe('test suite health — tests-map coverage (case 3)', () => {
  // Source files with no dedicated suite, each with a recorded reason. A file
  // lands here only after the audit verified it is exercised transitively or
  // is a no-test-by-design surface (template payload, thin CLI wrapper).
  const NO_TEST_JUSTIFIED = new Map(Object.entries({
    'src/core/copyModes.js':
      'internal module; exercised through a real install over loose copies (tests/core/bh24CliOwnerCopies.test.js)',
    'src/core/memory/recordStore.js':
      'internal module; exercised transitively via storeV2/userMemory/migrate (memoryRetrieval, memoryMigration tests)',
    'src/index/importResolution.js':
      'internal module; exercised transitively via buildIndex/queryIndex (indexing, taskRouting tests)',
    'src/index/languageTools.js':
      'internal module; exercised transitively via taskRouting/queryIndex (taskRouting, indexTools tests)',
    'src/core/observability/adapters/common.js':
      'internal module; exercised transitively via route/decision/context adapters (adapters.test.js)',
    'src/core/observability/privacy/redaction.js':
      'internal module; exercised transitively via sanitizeObserved/sanitizeForSupport (privacy.test.js)',
  }));
  it('every src/**/*.js file has a tests-map entry, a direct test reference, or a documented justification', () => {
    const mapPath = path.join(ROOT, '.cache', 'index', 'tests-map.json');
    const mapped = new Set();
    if (fs.existsSync(mapPath)) {
      const items = JSON.parse(fs.readFileSync(mapPath, 'utf8')).items || [];
      for (const item of items) {
        if (Array.isArray(item.tests) && item.tests.length > 0) mapped.add(item.sourceFile);
      }
    }
    const testCorpus = ALL_TEST_FILES
      .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8'))
      .join('\n');
    const srcFiles = walk(path.join(ROOT, 'src'))
      .filter((f) => f.endsWith('.js'))
      .map(rel)
      .sort();
    expect(srcFiles.length).toBeGreaterThan(0);
    const gaps = [];
    for (const f of srcFiles) {
      if (mapped.has(f)) continue;
      if (NO_TEST_JUSTIFIED.has(f)) continue;
      // Direct reference: a test file names the module by path or basename.
      const base = path.basename(f, '.js');
      if (testCorpus.includes(f) || testCorpus.includes(`/${base}`) || testCorpus.includes(`'${base}'`)) continue;
      gaps.push(f);
    }
    expect(gaps).toEqual([]);
  });
});

describe('test suite health — fixture references (case 4)', () => {
  it('solution-discipline fixture.json manifests reference only existing paths', () => {
    const sdRoot = path.join(ROOT, 'tests/fixtures/solution-discipline');
    const dangling = [];
    for (const dir of fs.readdirSync(sdRoot)) {
      const manifestPath = path.join(sdRoot, dir, 'fixture.json');
      if (!fs.existsSync(manifestPath)) continue;
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const base = path.join(sdRoot, dir);
      for (const edit of manifest.allowedEdits || []) {
        // allowedEdits may name a file the candidate must CREATE (F01 adds
        // src/tags.js) — only the parent directory must already exist.
        const parent = path.join(base, 'repo', path.dirname(edit));
        if (!fs.existsSync(parent)) {
          dangling.push(`${dir}: allowedEdits ${edit} parent dir missing under repo/`);
        }
      }
      for (const ref of Object.values(manifest.references || {})) {
        if (!fs.existsSync(path.join(base, ref))) {
          dangling.push(`${dir}: reference ${ref} missing`);
        }
      }
      const runner = String(manifest.acceptanceRunner || '');
      const runnerFile = runner.split(/\s+/).find((t) => t.endsWith('.mjs') || t.endsWith('.js'));
      if (runnerFile && !fs.existsSync(path.join(base, runnerFile))) {
        dangling.push(`${dir}: acceptanceRunner ${runnerFile} missing`);
      }
    }
    expect(dangling).toEqual([]);
  });

  it('doc-benchmark corpus lists only existing task/host files and real expected_first_files', () => {
    const corpusDir = path.join(ROOT, 'tests/fixtures/doc-benchmark');
    const corpus = fs.readFileSync(path.join(corpusDir, 'corpus.yaml'), 'utf8');
    const listed = [...corpus.matchAll(/^\s+-\s+(\S+\.yaml)\s*$/gm)].map((m) => m[1]);
    const missing = [];
    for (const f of listed) {
      const taskPath = path.join(corpusDir, 'tasks', f);
      const hostPath = path.join(corpusDir, 'hosts', f);
      if (!fs.existsSync(taskPath) && !fs.existsSync(hostPath)) missing.push(f);
    }
    expect(missing).toEqual([]);
    // expected_first_files must point at real repo paths (stale after renames).
    const stale = [];
    for (const f of fs.readdirSync(path.join(corpusDir, 'tasks'))) {
      const text = fs.readFileSync(path.join(corpusDir, 'tasks', f), 'utf8');
      const block = text.match(/expected_first_files:\s*\n((?:\s+-\s+.+\n?)+)/);
      if (!block) continue;
      for (const m of block[1].matchAll(/^\s+-\s+(.+)$/gm)) {
        const p = m[1].trim();
        if (!fs.existsSync(path.join(ROOT, p))) stale.push(`${f}: ${p}`);
      }
    }
    expect(stale).toEqual([]);
  });
});

describe('test suite health — regression pins (case 5)', () => {
  it('ompContextLayer cross-file alias check is a live test, not a dead skip (TASK-002 landed)', () => {
    const text = fs.readFileSync(
      path.join(ROOT, 'tests/consistency/ompContextLayer.test.js'), 'utf8');
    expect(text).not.toMatch(/it\.skip\(\s*'template_project\/\.omp\/agents\/ does not exist yet/);
    expect(fs.existsSync(path.join(ROOT, 'template_project/.omp/agents'))).toBe(true);
  });

  it('taskWatchdog test asserts the stop-coordinator wiring, not the pre-TASK-025 direct Stop registration', () => {
    const text = fs.readFileSync(
      path.join(ROOT, 'tests/handoff/cycle12/taskWatchdog.test.mjs'), 'utf8');
    // The coordinator architecture: task-watchdog.sh on PostToolUse Edit|Write;
    // completion-gate.sh (→ stop-coordinator.mjs) owns Stop.
    expect(text).toContain('stop-coordinator');
    expect(text).not.toMatch(/Stop hooks array must reference task-watchdog\.sh/);
  });

  it('claudemd-unic test asserts the gateway rule where it actually lives (UKIT_INTERNALS.md)', () => {
    const text = fs.readFileSync(
      path.join(ROOT, 'tests/handoff/cycle4/claudemd-unic.test.mjs'), 'utf8');
    // unicjsc.com moved to UKIT_INTERNALS.md in the DOC-104 root shrink; the
    // assertion must follow the doc, not demand it in CLAUDE.md.
    expect(text).toContain('UKIT_INTERNALS');
    expect(text).not.toMatch(/CLAUDE\.md must mention "unicjsc\.com"/);
  });
});
