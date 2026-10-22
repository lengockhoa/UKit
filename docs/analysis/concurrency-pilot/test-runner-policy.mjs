import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
// Guard the exact runner predicates without starting an arm/generation.
const source = fs.readFileSync(new URL('./run-pair.mjs', import.meta.url), 'utf8');
const acceptedExpression = source.match(/const accepted = (.*);/)[1];
const accept = new Function('finalMain', 'frozen', 'approvals', 'integrated', `return ${acceptedExpression}`);
test('missing/blocked final main never completes an arm', () => {
  for (const finalMain of [{ ok: false, text: '' }, { ok: false, text: 'ARM_ACCEPTED' }, { ok: true, text: 'ARM_INCOMPLETE' }]) assert.equal(accept(finalMain, true, true, { code: 0 }), false);
  assert.equal(accept({ ok: true, text: 'ARM_ACCEPTED' }, true, true, { code: 0 }), true);
});
test('acceptance cannot ignore tests, approvals or frozen drift', () => {
  const m = { ok: true, text: 'ARM_ACCEPTED' };
  assert.equal(accept(m, false, true, { code: 0 }), false);
  assert.equal(accept(m, true, false, { code: 0 }), false);
  assert.equal(accept(m, true, true, { code: 1 }), false);
});
test('exclusive pair claim and both setups precede arm start', () => {
  assert.ok(source.indexOf("'pair-started.json'") < source.indexOf('const pairStarted'));
  assert.match(source, /state !== 'NOT_STARTED'/);
  assert.match(source, /flag: 'wx'/);
  assert.match(source, /if \(!sup.state.admissionOpen\) return/);
  assert.match(source, /verifiedTasks: verified.length/);
  assert.match(source, /reviews\[t.id\].reviewedHash === sha/);
});
