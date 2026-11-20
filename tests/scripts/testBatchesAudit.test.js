import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  auditFileText, estimateCases, createGuard, snapshotTree, diffSnapshots, pruneRuns, updateHistory,
} from '../../template_project/.claude/ukit/index/test-batches.mjs';

const tmps = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-tb-')); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const codes = (r) => r.findings.map((f) => f.code).sort();

describe('test-batches audit (design-time guard)', () => {
  it('flags the incident pattern: per-test Sanic app, unique name, no teardown', () => {
    const src = 'import pytest\nfrom sanic import Sanic\n\n@pytest.fixture\ndef app():\n    return Sanic(f"app_{uuid4().hex}")\n';
    expect(codes(auditFileText('tests/conftest.py', src))).toEqual(['app-per-test', 'fixture-no-teardown', 'registry-growth']);
  });

  it('accepts a module-scoped yield fixture that tears the app down', () => {
    const src = [
      'import pytest', '', '@pytest.fixture(scope="module")', 'def app(tmp_path_factory):',
      '    app = create_app(data_dir=tmp_path_factory.mktemp("d"))', '    yield app',
      '    for t in app.background_tasks: t.cancel()', '    Sanic._app_registry.pop(app.name, None)', '    gc.collect()', '',
    ].join('\n');
    expect(auditFileText('tests/api/conftest.py', src).findings).toEqual([]);
  });

  it('flags a yield fixture with nothing after the yield', () => {
    const src = '@pytest.fixture(scope="module")\ndef client():\n    app = FastAPI()\n    yield app\n';
    expect(codes(auditFileText('tests/conftest.py', src))).toEqual(['fixture-weak-teardown']);
  });

  it('counts parametrized cases and enforces the per-category file budget', () => {
    const cases = Array.from({ length: 12 }, (_, i) => `def test_${i}(): pass`).join('\n');
    expect(estimateCases('@pytest.mark.parametrize("x", [1, (2, 3), "a,b"])\ndef test_p(x): pass\n', 'py')).toBe(3);
    expect(codes(auditFileText('tests/api/test_users.py', cases))).toEqual(['file-over-budget']);
    expect(auditFileText('tests/unit/test_math.py', cases).findings).toEqual([]);
    expect(auditFileText('tests/unit/test_math.py', '', { cases: 41 }).findings[0].message).toMatch(/41 cases > unit budget 40/);
  });

  it('flags JS servers without afterEach/afterAll and real user paths', () => {
    const js = 'import { beforeAll, test } from "vitest";\nlet s;\nbeforeAll(() => { s = express().listen(0); });\ntest("x", () => {});\n';
    expect(codes(auditFileText('tests/api.test.js', js))).toEqual(['fixture-no-teardown']);
    expect(codes(auditFileText('tests/a.test.js', 'const p = "/Users/me/project/data/auth.db";\n'))).toEqual(['real-path']);
  });
});

describe('test-batches real-data guard', () => {
  it('detects modified, created and deleted files under a guarded root', () => {
    const root = tmp();
    fs.mkdirSync(path.join(root, 'data'));
    fs.writeFileSync(path.join(root, 'data', 'auth.db'), 'a');
    fs.writeFileSync(path.join(root, 'data', 'gone.log'), 'g');
    const guard = createGuard(root, ['data']);
    expect(guard.check().changed).toEqual([]);
    fs.appendFileSync(path.join(root, 'data', 'auth.db'), 'b');
    fs.rmSync(path.join(root, 'data', 'gone.log'));
    fs.writeFileSync(path.join(root, 'data', 'new.json'), '{}');
    expect(guard.check().changed.sort()).toEqual(['data/auth.db modified', 'data/gone.log deleted', 'data/new.json created']);
  });

  it('treats creation of a previously absent guarded root as a change', () => {
    const root = tmp();
    const before = snapshotTree(path.join(root, 'logs'));
    fs.mkdirSync(path.join(root, 'logs'));
    expect(diffSnapshots('logs', before, snapshotTree(path.join(root, 'logs')))).toEqual(['logs created']);
  });
});

describe('test-batches cleanup and history', () => {
  it('prunes superseded run directories, keeping the newest N', () => {
    const storage = tmp();
    for (const n of ['run-1', 'run-2', 'run-3', 'plan-4', 'notes']) fs.mkdirSync(path.join(storage, 'runs', n), { recursive: true });
    expect(pruneRuns(storage, 2).sort()).toEqual(['run-1', 'run-2']);
    expect(fs.readdirSync(path.join(storage, 'runs')).sort()).toEqual(['notes', 'plan-4', 'run-3']);
  });

  it('records isolated per-file memory only from single-file batches', () => {
    const h = updateHistory({ files: {} }, [
      { files: ['a.py'], complete: true, peakRss: 700 * 1048576, durationMs: 10 },
      { files: ['b.py', 'c.py'], complete: true, peakRss: 2000 * 1048576, durationMs: 10 },
      { files: ['d.py'], complete: false, peakRss: 50 * 1048576, durationMs: 10 },
    ]);
    expect(Object.keys(h.files)).toEqual(['a.py']);
    expect(h.files['a.py'].isolatedPeakMb).toBe(700);
  });
});
