import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { buildRouteSummary, deriveExpectedSourceProvenance } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Provenance of routed expected source files: index-guess files (derived only from the
// prompt-token index query) are advisory; prompt/target/related-test files stay hard.
const GUESSES = ['WebApp/Frontend/composables/useApiTester.ts', 'WebApp/Frontend/composables/useApi.ts', 'WebApp/Frontend/composables/useChatRun.ts'];
const DOCS_PROMPT = 'update docs and archive old plans, commit';
const bankKey = (file) => crypto.createHash('sha256').update(file).digest('hex').slice(0, 16);

const summary = ({ promptText, targetFile = null, primaryTargets = [], relatedTests = [] }) => buildRouteSummary({
  routingContext: { promptText, lastExplicitUserPromptText: promptText, targetFile },
  contextRecommendation: { preview: { primaryTargets, relatedTests } },
});
const sourceOf = (rs, file) => rs.expectedSourceProvenance.find((e) => e.file === file)?.source;

describe('deriveExpectedSourceProvenance / buildRouteSummary', () => {
  it('docs/archive-only prompt with unrelated index candidates yields no hard source expectation', () => {
    const rs = summary({ promptText: DOCS_PROMPT, primaryTargets: GUESSES, relatedTests: ['tests/useApi.test.ts'] });
    expect(rs.expectedSourceFiles).toEqual([...GUESSES, 'tests/useApi.test.ts']);
    expect(rs.expectedSourceProvenance.every((e) => e.source === 'index-guess')).toBe(true);
  });

  it('files named by the prompt are tagged prompt (full path, basename and directory mentions)', () => {
    const rs = summary({ promptText: 'fix src/foo.ts and useApi.ts in WebApp/Frontend/composables/', primaryTargets: ['src/foo.ts', 'WebApp/Frontend/composables/useApi.ts', 'WebApp/Frontend/composables/useChatRun.ts', 'lib/other.ts'] });
    expect(sourceOf(rs, 'src/foo.ts')).toBe('prompt');
    expect(sourceOf(rs, 'WebApp/Frontend/composables/useApi.ts')).toBe('prompt');
    expect(sourceOf(rs, 'WebApp/Frontend/composables/useChatRun.ts')).toBe('prompt');
    expect(sourceOf(rs, 'lib/other.ts')).toBe('index-guess');
  });

  it('explicit targetFile is hard and anchors its related tests', () => {
    const rs = summary({ promptText: 'make it faster', targetFile: 'src/hot.js', primaryTargets: ['src/hot.js', 'src/guess.js'], relatedTests: ['tests/hot.test.js'] });
    expect(sourceOf(rs, 'src/hot.js')).toBe('target');
    // resolver output hanging off an explicit target stays hard, exactly as before
    expect(sourceOf(rs, 'src/guess.js')).toBe('target');
    expect(sourceOf(rs, 'tests/hot.test.js')).toBe('related-test');
  });

  it('is deterministic, bounded to 8, and keeps expectedSourceFiles a plain string array', () => {
    const many = Array.from({ length: 12 }, (_, i) => `src/g${i}.js`);
    const a = deriveExpectedSourceProvenance({ promptText: 'x', primaryTargets: many });
    const b = deriveExpectedSourceProvenance({ promptText: 'x', primaryTargets: many });
    expect(a).toEqual(b);
    expect(a.expectedSourceFiles).toHaveLength(8);
    expect(a.expectedSourceFiles.every((f) => typeof f === 'string')).toBe(true);
    expect(a.expectedSourceProvenance.map((e) => e.file)).toEqual(a.expectedSourceFiles);
  });

  it('does not read the worktree: the same inputs give the same provenance (no git/fs coupling)', () => {
    const one = summary({ promptText: DOCS_PROMPT, primaryTargets: GUESSES });
    const two = summary({ promptText: DOCS_PROMPT, primaryTargets: GUESSES });
    expect(one.expectedSourceProvenance).toEqual(two.expectedSourceProvenance);
  });
});

const state = (files, provenance, extra = {}) => ({
  sessionId: 'sess', taskInstanceId: 'task-1', requestKey: 'req-1',
  routingContext: { mutationOrder: true },
  routeSummary: {
    executionMode: 'local-fix', expectedSourceFiles: files,
    ...(provenance ? { expectedSourceProvenance: provenance } : {}),
    executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'impact-evidence'], ...extra },
  },
});
const tag = (files, source) => files.map((file) => ({ file, source }));
const ledger = ({ writes = [], reads = [], task = 'task-1', session = 'sess' } = {}) => ({
  sessionId: session, sessionKey: session, taskInstanceId: task, requestKey: 'req-1',
  writeSucceeded: writes.length > 0, writeAttempted: writes.length > 0, substantiveWrite: true,
  sourceSucceeded: reads.length > 0, sourceFiles: reads,
  bankedWrites: Object.fromEntries(writes.map((f) => [bankKey(f), true])),
  receipts: writes.map((file) => ({ kind: 'write', success: true, file })),
});

describe('guess-only routes: advisory only for docs/housekeeping prompts without a code-change order', () => {
  it.each([
    ['fix the login bug', 'index-primary'],
    ['make it faster', 'index-primary'],
    ['update the docs and fix the crash in the parser', 'index-primary'],
    ['update docs and archive old plans, commit', 'index-guess'],
    ['archive the old worklog entries', 'index-guess'],
  ])('%s -> %s', (promptText, source) => {
    const rs = summary({ promptText, primaryTargets: GUESSES, relatedTests: ['tests/useApi.test.ts'] });
    expect(rs.expectedSourceProvenance.every((e) => e.source === source)).toBe(true);
  });

  it('a code-change prompt with only index candidates still requires a write to one of them', () => {
    const rs = summary({ promptText: 'fix the login bug', primaryTargets: GUESSES });
    const s = state(rs.expectedSourceFiles, rs.expectedSourceProvenance);
    const r = evaluateCompletion({ state: s, ledger: ledger({ writes: ['notes/scratch.txt'], reads: ['README.md'] }) });
    expect(r.missingEvidence).toContain('write-evidence');
    expect(r.missingEvidence).toContain('impact-evidence');
  });
});

describe('ledger consumers honour provenance', () => {
  it('(a) only index-guess expected files: a docs write satisfies write-evidence; guessed code is not demanded', () => {
    const s = state(GUESSES, tag(GUESSES, 'index-guess'));
    const r = evaluateCompletion({ state: s, ledger: ledger({ writes: ['docs/archive/plans.md'], reads: ['docs/PLANS.md'] }) });
    expect(r.missingEvidence).not.toContain('write-evidence');
    expect(r.missingEvidence).not.toContain('impact-evidence');
    expect(r.reason ?? '').not.toContain('useApiTester');
    expect(r.reason ?? '').not.toContain('cover=');
  });

  it('(a2) legacy state without provenance stays hard (back-compat)', () => {
    const r = evaluateCompletion({ state: state(GUESSES, null), ledger: ledger({ writes: ['docs/archive/plans.md'], reads: ['docs/PLANS.md'] }) });
    expect(r.missingEvidence).toContain('write-evidence');
    expect(r.missingEvidence).toContain('impact-evidence');
  });

  it('(b) explicitly named expected file still requires write and coverage', () => {
    const files = ['src/foo.ts', ...GUESSES];
    const s = state(files, [...tag(['src/foo.ts'], 'prompt'), ...tag(GUESSES, 'index-guess')]);
    const bad = evaluateCompletion({ state: s, ledger: ledger({ writes: ['docs/archive/plans.md'], reads: ['docs/PLANS.md'] }) });
    expect(bad.missingEvidence).toContain('write-evidence');
    expect(bad.missingEvidence).toContain('impact-evidence');
    expect(bad.reason).toContain('cover=0/1');
    const good = evaluateCompletion({ state: s, ledger: ledger({ writes: ['src/foo.ts'], reads: ['src/foo.ts'] }) });
    expect(good.missingEvidence).not.toContain('write-evidence');
    expect(good.missingEvidence).not.toContain('impact-evidence');
  });

  it('(d) a clean (unmodified) explicitly named file read counts as verification dependency', () => {
    const s = state(['src/foo.ts'], tag(['src/foo.ts'], 'target'), { taskKind: 'READ_ONLY', completionEvidence: ['impact-evidence'] });
    expect(evaluateCompletion({ state: s, ledger: ledger({ reads: ['src/foo.ts'] }) }).complete).toBe(true);
    expect(evaluateCompletion({ state: s, ledger: ledger({ reads: ['src/other.ts'] }) }).complete).not.toBe(true);
  });

  it('READ_ONLY exemption: guess-only expectations do not block, hard ones still do', () => {
    const ro = { taskKind: 'READ_ONLY', completionEvidence: ['impact-evidence'] };
    const guessOnly = state(GUESSES, tag(GUESSES, 'index-guess'), ro);
    expect(evaluateCompletion({ state: guessOnly, ledger: ledger() }).missingEvidence).not.toContain('impact-evidence');
    const hard = state(['src/foo.ts'], tag(['src/foo.ts'], 'prompt'), ro);
    expect(evaluateCompletion({ state: hard, ledger: ledger() }).missingEvidence).toContain('impact-evidence');
  });

  it('(e) another task or session receipts are still rejected', () => {
    const s = state(GUESSES, tag(GUESSES, 'index-guess'));
    const foreignTask = evaluateCompletion({ state: s, ledger: ledger({ writes: ['docs/a.md'], task: 'other-task' }) });
    expect(foreignTask.diagnostics.rejectedEvidence).toContain('ledger-task-ownership-mismatch');
    expect(foreignTask.missingEvidence).toContain('write-evidence');
    const foreignSession = evaluateCompletion({ state: s, ledger: ledger({ writes: ['docs/a.md'], session: 'other-sess' }) });
    expect(foreignSession.missingEvidence).toContain('write-evidence');
  });
});

describe('(c) carry-forward preserves provenance unchanged (hook + CLI, guidance turn)', () => {
  const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
  const ROUTE_TASK = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
  const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
  const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
  const GUIDANCE = 'Owner version guidance only: if this change is large, 3.5.0 is allowed; otherwise use the next patch. This does not authorize breaking changes and does not replace the current task or its verification. Do not publish this fixture.';
  let root;
  const shared = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const hook = (prompt) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'S1', prompt }), encoding: 'utf8' });
  const cli = (prompt) => spawnSync(process.execPath, [ROUTE_TASK, prompt, '--root', root, '--session-id', 'S1', '--adapter', 'codex'], { env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-prov-carry-'));
    fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
    fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(root, '.claude/ukit/runtime'), { recursive: true });
    fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
    fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
    fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(root, '.claude/ukit/index/lane-signals.mjs'));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([['hook', hook], ['cli', cli]])('%s guidance turn keeps a guess as a guess and a hard file as hard', (_name, run) => {
    expect(run(CODING).status).toBe(0);
    const seeded = shared();
    const files = ['src/auth/login.js', 'lib/guessed.js'];
    const provenance = [{ file: 'src/auth/login.js', source: 'prompt' }, { file: 'lib/guessed.js', source: 'index-guess' }];
    seeded.routeSummary.expectedSourceFiles = files;
    seeded.routeSummary.expectedSourceProvenance = provenance;
    seeded.requestKey = 'route-v3:SEEDED-PROV';
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(seeded));
    expect(run(GUIDANCE).status).toBe(0);
    const after = shared();
    expect(after.taskInstanceId).toBe(seeded.taskInstanceId);
    expect(after.routeSummary.expectedSourceFiles).toEqual(files);
    expect(after.routeSummary.expectedSourceProvenance).toEqual(provenance);
  });
});
