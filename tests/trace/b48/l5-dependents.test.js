// The impacted regression of the V5-01 slice: the record of every test file that names a product file the slice changed.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { changedFiles, dependents } from './l5-dependents.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l5-dependents.json'), 'utf8'));
const sum = (k) => Object.values(R.files).reduce((a, x) => a + x[k], 0);

describe('impacted regression of the V5-01 slice', () => {
  it('V5-01:255 every test that depends on a changed file ran on one integrated commit and passed, first time or alone', () => {
    expect(R.changedFiles).toEqual(changedFiles());
    expect(R.changedFiles).toContain('template_project/.claude/ukit/runtime/mission/goal.mjs');
    // a test file added after the run is named, never silently missing
    const missed = dependents().filter((f) => !R.files[f]);
    expect(missed.filter((f) => !(R.addedLater ?? []).includes(f))).toEqual([]);
    expect(R.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(R.totals).toEqual({ files: Object.keys(R.files).length, reported: Object.keys(R.files).length, passed: sum('passed'), failed: sum('failed'), skipped: sum('skipped') });
    expect(R.totals.files).toBeGreaterThan(500);
    expect(R.failed.map((x) => x.file).sort()).toEqual(Object.keys(R.files).filter((f) => R.files[f].failed || R.failed.some((x) => x.file === f && x.load)).sort());
    for (const x of R.failed) expect(x.alone, x.file).toEqual({ exit: 0, failed: [] });
  });

  it('V5-01:458 the run kept failure, compatibility, migration and consumer coverage, and names each platform it has no result for', () => {
    const kinds = {
      failure: ['tests/trace/b48/l5-stop-unknown-job.test.js', 'tests/trace/b48/l5-expansion-deadline.test.js'],
      compatibility: ['tests/mission/codexRolloutRealShape.test.js', 'tests/mission/ompBackgroundJobs.test.js', 'tests/trace/b48/l7-installed-hosts.test.js'],
      migration: ['tests/mission/w172PredecessorUpgrade.test.js', 'tests/trace/b28/r-update-real-predecessor.test.js', 'tests/mission/w83UpgradeUnfinished.test.js'],
      consumer: ['tests/e2e/journeys/v5Journey.test.js', 'tests/trace/b48/l7-governed-installed.test.js'],
    };
    for (const [kind, files] of Object.entries(kinds)) for (const f of files) {
      expect(R.files[f]?.passed, `${kind}: ${f}`).toBeGreaterThan(0);
      expect(R.files[f].failed === 0 || R.failed.find((x) => x.file === f)?.alone.exit === 0, f).toBe(true);
    }
    // platform: the run itself is one platform and says so; every shipped target has an installed cell or is named as not run
    expect(R.notRun).toContain('Windows and Linux');
    const cells = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l5-platform-cells.json'), 'utf8'));
    const targets = fs.readdirSync(path.join(ROOT, 'prebuilds'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
    expect(targets).toHaveLength(8);
    const passed = (t) => cells.runs.some((r) => r.status === 'passed' && r.exitCode === 0 && r.output.startsWith(`PASS ${t} `));
    expect(targets.filter((t) => !passed(t)).sort()).toEqual(cells.notRun.map((x) => x.target).sort());
    for (const t of targets.filter((x) => !x.startsWith('win32'))) expect(passed(t), t).toBe(true);
  });
});
