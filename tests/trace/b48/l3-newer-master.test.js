// @test-size heavy
// A session that worked on an earlier accepted master revision is told once that a newer one was accepted; driven through the hook commands an installed project registers. Cases: 1
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const LINE = /\[mission\] docs\/accepted\.md has a newer accepted revision \((P-\d+)\) than the one this session last worked with/;
let I;
beforeAll(() => { I = installed({ 'docs/accepted.md': '# Rules\n1. Add the comment "rev-1" above every changed function.\n' }, 'l3-newer-'); if (I.ukit('install').exit) throw new Error('install'); }, 300_000);
afterAll(() => I?.clean());

describe('a revised accepted master reaches a session that is already open', () => {
  it('says it once to the open session, not to a new one, and not when nothing was accepted or changed', () => {
    const cap = () => I.ukit('mission', 'capture', '--master', 'docs/accepted.md');
    expect(cap().exit).toBe(0); expect(I.say('old', 'Follow docs/accepted.md and fix add() in src/a.js.').out).not.toMatch(LINE);
    expect(cap().exit).toBe(0); expect(I.say('old', 'Follow docs/accepted.md and fix mul() in src/a.js.').out).not.toMatch(LINE); // same bytes accepted again
    I.put('docs/accepted.md', '# Rules\n1. Add the comment "rev-2" above every changed function.\n'); expect(cap().exit).toBe(0);
    const told = I.say('old', 'Follow docs/accepted.md and add neg() to src/a.js.'); expect(told.exit.every((c) => c === 0)).toBe(true); expect(told.out).toMatch(LINE); expect(told.out).not.toMatch(/"decision"/);
    expect(I.say('old', 'Follow docs/accepted.md and add half() to src/a.js.').out).not.toMatch(LINE);
    expect(I.say('new', 'Follow docs/accepted.md and add inc() to src/a.js.').out).not.toMatch(LINE);
  }, 300_000);
});
