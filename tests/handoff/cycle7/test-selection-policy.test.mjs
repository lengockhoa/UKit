import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const RULES = 'docs/AI_HANDOFF/RULES.md';
const T_RULES = 'template_project/docs/AI_HANDOFF/RULES.md';
const PLANNER = 'template_project/.claude/agents/handoff-planner.md';
const M_PLANNER = '.claude/agents/handoff-planner.md';
const REVIEWER = 'template_project/.claude/agents/code-reviewer.md';
const M_REVIEWER = '.claude/agents/code-reviewer.md';

let failed = 0;
const cases = [];

function test(name, fn) {
  cases.push({ name, fn });
}

// Case 1 — happy: RULES.md documents all three steps in order
test('RULES.md documents all three steps in order', () => {
  for (const f of [RULES, T_RULES]) {
    const t = read(f);
    assert.ok(t.includes('tests-map.json'), `${f}: missing tests-map.json step`);
    assert.ok(/tests\/hooks/.test(t) && /tests\/manifest/.test(t), `${f}: missing path-convention step`);
    assert.ok(t.includes('test:release-core'), `${f}: missing fallback token`);
    assert.ok(t.indexOf('test:release-core') > t.indexOf('tests-map.json'), `${f}: fallback must come after step 1`);
  }
});

// Case 2 — happy: planner references the resolution order
test('planner agent references the resolution order', () => {
  const t = read(PLANNER);
  assert.ok(t.includes('tests-map.json'), 'planner missing tests-map.json');
  assert.ok(t.includes('test:release-core'), 'planner missing test:release-core');
});

// Case 3 — happy: reviewer scoping sentence replaced
test("reviewer agent scopes re-run to the task's own commands", () => {
  const old = 'Run the wider test suite if shared code was touched.';
  const rep = 'Run the wider suite only when the diff touched shared code';
  for (const f of [REVIEWER, M_REVIEWER]) {
    const t = read(f);
    assert.ok(!t.includes(old), `${f}: old sentence still present`);
    assert.ok(t.includes(rep), `${f}: replacement sentence missing`);
    assert.ok(/RULES\.md/.test(t), `${f}: no RULES.md reference`);
    assert.ok(t.includes("no trusting executor's output blindly"), `${f}: independence clause lost`);
  }
});

// Case 4 — edge: floor is mandatory
test('policy text makes the non-empty floor mandatory', () => {
  const t = read(T_RULES);
  const line = t.split('\n').find((l) => l.includes('test:release-core'));
  assert.ok(line, 'no test:release-core line');
  assert.ok(/MUST|BẮT BUỘC/.test(line), `floor not mandatory: ${line}`);
  assert.ok(!/\bmay\b|nên/.test(line), `floor is advisory: ${line}`);
});

// Case 5 — edge: fallback is last resort
test('fallback is specified as last resort, not first choice', () => {
  for (const f of [RULES, T_RULES]) {
    const t = read(f);
    assert.ok(t.indexOf('test:release-core') > t.indexOf('tests-map.json'), `${f}: ordering wrong`);
  }
});

// Case 6 — edge: regression guard on independence
test('reviewer independence clauses survive', () => {
  const t = read(REVIEWER);
  assert.ok(/MUST differ from the executor/i.test(t) || /model must differ/i.test(t), 'model-must-differ clause missing');
  assert.ok(t.includes("no trusting executor's output blindly"), 'no-trusting clause missing');
  assert.ok(/CRITICAL/.test(t) && /verification command/i.test(t), 'failed re-run => CRITICAL clause missing');
});

// Case 7 — edge: named dirs exist
test('path-convention step names a real existing test dir', () => {
  for (const d of ['tests/hooks', 'tests/manifest', 'tests/index']) {
    assert.ok(fs.existsSync(path.join(root, d)), `${d} does not exist`);
  }
});

// Case 8 — edge: mirror parity
test('dev mirrors are byte-identical', () => {
  const pairs = [
    [T_RULES, RULES],
    [PLANNER, M_PLANNER],
    [REVIEWER, M_REVIEWER],
  ];
  for (const [a, b] of pairs) {
    assert.equal(read(a), read(b), `${a} != ${b}`);
  }
});

// Case 9 — regression: wave/cycle boundary full-suite regression net is documented
test('wave/cycle boundary full-suite regression net is documented in both RULES.md copies', () => {
  for (const f of [RULES, T_RULES]) {
    const t = read(f);
    const sentence = t.split('\n').find((l) => /wave\/cycle boundary|wave-boundary/i.test(l));
    assert.ok(sentence, `${f}: no wave/cycle boundary sentence found`);
    assert.ok(/MUST|BẮT BUỘC/.test(sentence), `${f}: boundary full-suite run not mandatory: ${sentence}`);
    assert.ok(/yarn test\b(?!:)/.test(sentence), `${f}: boundary sentence does not name plain \`yarn test\`: ${sentence}`);
    assert.ok(/regression net/i.test(sentence), `${f}: boundary sentence missing "regression net": ${sentence}`);
  }
});

for (const c of cases) {
  try {
    c.fn();
    console.log(`ok   - ${c.name}`);
  } catch (e) {
    failed++;
    console.log(`FAIL - ${c.name}\n       ${e.message.split('\n')[0]}`);
  }
}
console.log(`\n${cases.length - failed}/${cases.length} passing`);
process.exit(failed ? 1 : 0);
