import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadTiming } from '../../template_project/.claude/ukit/index/test-speed-audit.mjs';

const temps = [];
afterEach(() => { for (const dir of temps.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

// The default pytest junit report: a classname per class and no file attribute.
const testcase = (cls, name, time) => `<testcase classname="${cls}" name="${name}" time="${time}" />`;
function report() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-junit-'));
  temps.push(dir);
  const file = path.join(dir, 'junit.xml');
  fs.writeFileSync(file, `<testsuite>${testcase('tests.test_a.TestA', 'test_1', 30)}${testcase('tests.test_a.TestB', 'test_2', 20)}${testcase('tests.test_a', 'test_3', 10)}</testsuite>`);
  return file;
}

describe('measured time of a test file split over several junit classes', () => {
  it('adds the classes of one report together', () => {
    const timing = loadTiming([report()], ['tests/test_a.py']);
    expect(timing.get('tests/test_a.py')).toEqual({ ms: 60000, tests: 3, slowest: 30000 });
  });

  it('does not add two reports of the same file together', () => {
    const file = report();
    const timing = loadTiming([file, file], ['tests/test_a.py']);
    expect(timing.get('tests/test_a.py').ms).toBe(60000);
  });
});
