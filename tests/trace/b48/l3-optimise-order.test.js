// @test-size medium
// DRIVE: UKit installed in a disposable project; owner prompts sent through its registered prompt hooks, one fresh session each. Cases: 3
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const ORDERS = ['findDuplicates in src/dup.js is slow: 40000 rows take seconds. Optimize it.', 'findDuplicates takes seconds and it is slow. Please speed up src/dup.js.', 'src/dup.js chạy chậm, 40000 dòng mất vài giây. Tăng tốc hàm này đi.'];
const QUESTIONS = ['Why is findDuplicates in src/dup.js slow?', 'Is it worth it to optimize src/dup.js?', 'What does optimize mean in docs/dup.md?'];

describe('an optimisation order that follows a statement', { timeout: 170000 }, () => {
  let I; const out = {};
  beforeAll(() => {
    I = installed({ 'package.json': '{"name":"f","version":"1.0.0"}\n', 'src/dup.js': 'exports.findDuplicates = (rows) => rows;\n', 'docs/dup.md': '# dup\n' }, 'l3-opt-');
    expect(I.ukit('install').exit).toBe(0);
    [...ORDERS, ...QUESTIONS].forEach((p, n) => { out[p] = I.say(`s-${n}`, p).out; });
  }, 170000);
  afterAll(() => I.clean());

  it('V5-06:427 A13 "X is slow. Optimize it." reaches the performance Playbook through the installed prompt hook', () => {
    expect(out[ORDERS[0]]).toMatch(/<ukit-playbook[^>]*performance/);
  });
  it('other wordings of the same order reach it too', () => {
    for (const p of ORDERS.slice(1)) expect(out[p], p).toMatch(/<ukit-playbook[^>]*performance/);
  });
  it('a question about speed is still a question and gets no performance Playbook', () => {
    for (const p of QUESTIONS) expect(out[p], p).not.toMatch(/<ukit-playbook[^>]*performance/);
  });
});
