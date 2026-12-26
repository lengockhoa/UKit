// The end of a turn on an installed copy: work that was changed and tested may end, an unproven or half-proven one may not.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classifyTaskSemantics, declaredReadOnly } from '../../../template_project/.claude/ukit/index/publication-intent.mjs';
import { restsOnOneOrder } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { install } from './_stop-drive.mjs';

const WRITE = "cat > src/price.js <<'EOF'\nexport const a = 2;\nEOF";
const NAMED = 'Set a in src/price.js to 2. The work is done when node check.js passes.';
const TWO = 'Two things please. 1) bin/top.js prints the highest number in data/orders.json; no dependencies. 2) out/summary.csv with one line per number.';
let h; let n = 0;
beforeAll(() => {
  h = install({
    'src/price.js': 'export const a = 1;\n', 'check.js': "import { a } from './src/price.js';\nif (a !== 2) { console.error('no'); process.exit(1); }\n", 'data/orders.json': '[1,2]\n', 'NOTES.md': 'two ideas\n',
    'test/a.test.js': "import { test } from 'node:test'; import assert from 'node:assert'; import { a } from '../src/price.js'; test('a', () => assert.equal(a, 2));\n",
  });
}, 300_000);
afterAll(() => h?.remove());
beforeEach(() => h.reset());

/** Runs the steps in a session of its own; gives the blocks at the end and the receipts UKit kept. */
function drive(prompt, steps, reply) {
  const id = `s-${n += 1}`; const s = h.session(id); s.say(prompt); const ran = steps.map((x) => s.sh(...[x].flat()));
  const blocks = s.end(reply); let receipts = [];
  try { receipts = JSON.parse(fs.readFileSync(path.join(h.proj, '.ukit/storage/cache/exec-ledger', `${id}.json`), 'utf8')).receipts ?? []; } catch { /* nothing was recorded */ }
  return { ran, blocks, receipts, kinds: receipts.map((r) => r.verdict?.kind ?? r.kind) };
}

describe('a finished small task ends', () => {
  it('a check named by the owner counts as the test of that request', () => {
    const r = drive(NAMED, [WRITE, 'node check.js'], 'a is 2 now, node check.js passes.');
    expect(r.ran.map((x) => x.status)).toEqual([0, 0]); expect(r.kinds).toEqual(['write', 'test-verified']); expect(r.blocks).toEqual([]);
  }, 120_000);
  it('one order, repaired and tested, needs no progress report of its own', () => {
    const r = drive('Run the test script of this project and repair what fails.', ['node --test', WRITE, 'node --test', 'UKIT_EVIDENCE="class=root-cause;claim=a was 1 while the test expects 2" true'], 'Repaired: a is 2, the test passes.');
    expect(r.kinds.slice(0, 3)).toEqual(['failed', 'write', 'test-verified']); expect(r.blocks).toEqual([]);
  }, 120_000);
  it('a question with a ban on every change ends with the answer', () => {
    expect(drive('NOTES.md has two ideas. Which one first, and why? Do not change files of the project.', ['cat NOTES.md'], 'The first one.').blocks).toEqual([]);
    expect(drive('Do not fix anything yet, just tell me why test/a.test.js fails.', ['node --test'], 'a is 1, the test expects 2.').blocks).toEqual([]);
  }, 120_000);
});

describe('a task that is not proven does not end', () => {
  it.each([
    ['the check ran before the last write', NAMED, [WRITE, 'node check.js', "echo '// more' >> src/price.js"]],
    ['the check was never run', NAMED, [WRITE]],
    ['the exit status of the check is masked', NAMED, [WRITE, 'node check.js || true']],
    ['the program that ran is not the one the owner named', NAMED, [WRITE, 'node src/price.js']],
    ['the owner mentions the program without making it the check', 'Set a in src/price.js to 2. node check.js is an old script.', [WRITE, 'node check.js']],
    ['the ban covers other things only', 'Set a in src/price.js to 2. Do not change anything else.', [WRITE]],
  ])('%s', (_, prompt, steps) => { expect(drive(prompt, steps, 'Done, a is 2.').blocks.join()).toMatch(/UKit (?:completion gate|mission continuity)/); }, 120_000);
  it('two orders are not closed by one passing test', () => {
    const r = drive(`${TWO} 3) a in src/price.js becomes 2.`, [`${WRITE}\nmkdir -p bin && echo 'console.log(2)' > bin/top.js`, 'node --test'], 'All done.');
    expect(r.kinds).toEqual(['write', 'test-verified']); expect(r.blocks.join()).toContain('UKit mission continuity');
  }, 120_000);
});

describe('files made by a shell step are credited', () => {
  const make = "mkdir -p bin && cat > bin/top.js <<'EOF'\nconsole.log(2);\nEOF\n";
  it('in the first command of the task', () => {
    const r = drive('Create bin/top.js that prints the highest number in data/orders.json.', [`${make}node bin/top.js`], 'bin/top.js prints 2.');
    expect(r.receipts.map((x) => x.kind)).toContain('write');
  }, 120_000);
  it('when the command goes to / afterwards and the host reports that folder', () => {
    const r = drive('Create bin/top.js that prints the highest number in data/orders.json.', [[`${make}R=$PWD; cd / && node "$R/bin/top.js"`, { endsIn: path.parse(h.proj).root }]], 'bin/top.js prints 2.');
    expect(r.ran[0]).toMatchObject({ status: 0, out: '2\n' }); expect(r.receipts.map((x) => x.kind)).toContain('write');
  }, 120_000);
  it('a command that only reads is credited with nothing, also when files of an earlier task lie there', () => {
    fs.mkdirSync(path.join(h.proj, 'bin'), { recursive: true }); fs.writeFileSync(path.join(h.proj, 'bin/old.js'), '//\n');
    const r = drive('Create bin/top.js that prints the highest number in data/orders.json.', ['cat data/orders.json; node --version'], 'Done.');
    expect(r.receipts.map((x) => x.kind)).not.toContain('write'); expect(r.blocks.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('the words that decide it', () => {
  it.each([
    'Two ideas: (A) a lock file, (B) write to a temporary file and rename. Which one should we take? Do not change anything yet.', 'What do you suggest? Do not change anything before I have decided.',
    'Nên chọn cách nào? Khoan sửa gì nhé.', 'Cách nào tốt hơn? Đừng thay đổi gì cho tới khi tôi chọn.', "Don't touch the code yet, which one is safer?",
    'Do not fix anything yet, just tell me why bin/a.js crashes.', 'Đừng sửa gì vội, chỉ cho tôi biết vì sao bin/a.js lỗi.',
  ])('read only: %s', (p) => { expect(declaredReadOnly(p)).toBe(true); expect(classifyTaskSemantics({ promptText: p }).taskKind).toBe('READ_ONLY'); });
  it.each([
    'Fix the bug in a.js. Do not change anything else.', 'Which one is safer? Implement it. Do not change any files except src/a.js.', 'Do not change anything until the test fails, then fix it. Which test is it?',
    'Lỗi gì vậy? Sửa giúp tôi, đừng sửa file khác.', 'What broke? Repair it, but do not touch files outside src.',
    'Do not change any files. Run the migration and tell me what happened.', 'Do not touch the code, tell me why it fails and fix the config.',
  ])('work with a limit: %s', (p) => { expect(declaredReadOnly(p)).toBe(false); });
  it.each([
    [true, ['Run the test script of this project and repair what fails']], [true, ['Set a to 2', 'The work is done when node check.js passes']], [true, ['node --test fails', 'Find out which side is wrong and repair that one']],
    [false, ['Set a to 2', 'Rename b to c']], [false, ['1) print the highest number']], [false, ['Set a to 2; also rename b']], [false, []], [false, ['']], [false, ['Fix a\nFix b']],
  ])('one order is %s for %j', (want, texts) => { expect(restsOnOneOrder(texts)).toBe(want); });
});
