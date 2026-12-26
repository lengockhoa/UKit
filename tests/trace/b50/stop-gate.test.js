// The end of a turn on an installed copy: work that was changed and tested may end, an unproven or half-proven one may not.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { classifyTaskSemantics, declaredReadOnly } from '../../../template_project/.claude/ukit/index/publication-intent.mjs';
import { classifyKind, restsOnOneOrder } from '../../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { install } from './_stop-drive.mjs';

const WRITE = "cat > src/price.js <<'EOF'\nexport const a = 2;\nEOF";
const NAMED = 'Set a in src/price.js to 2. The work is done when node check.js passes.';
const TWO = 'Two things please. 1) bin/top.js prints the highest number in data/orders.json; no dependencies. 2) out/summary.csv with one line per number.';
let h; let n = 0;
beforeAll(() => {
  h = install({
    'src/price.js': 'export const a = 1;\n', 'check.js': "import { a } from './src/price.js';\nif (a !== 2) { console.error('no'); process.exit(1); }\n", 'data/orders.json': '[1,2]\n', 'NOTES.md': 'two ideas\n',
    'test/other.test.js': "import { test } from 'node:test'; test('b', () => {});\n",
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
  it('a test with no change before it, or one part of a joined order, closes nothing', () => {
    expect(drive('Set a in src/price.js to 2 for the July sale.', ['node --test test/other.test.js'], 'Done, a is 2.').blocks.join()).toContain('UKit mission continuity');
    expect(drive('Fix a in src/price.js so it is 2, and add a logout button in src/logout.js.', [WRITE, 'node --test test/a.test.js'], 'Done.').blocks.join()).toContain('UKit mission continuity');
    h.reset(); expect(drive('Set a in src/price.js to 2 because the shop asked for it.', [WRITE, 'node --test test/a.test.js'], 'Done, a is 2.').blocks).toEqual([]);
  }, 120_000);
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
  it('counts the orders of an item', () => {
    expect([
      [true, ['Run the test script of this project and repair what fails']], [true, ['Set a to 2', 'The work is done when node check.js passes']], [true, ['node --test fails', 'Find out which side is wrong and repair that one']],
      [false, ['Set a to 2', 'Rename b to c']], [false, ['1) print the highest number']], [false, ['Set a to 2; also rename b']], [false, []], [false, ['']], [false, ['Fix a\nFix b']],
    ].filter(([want, texts]) => restsOnOneOrder(texts) !== want)).toEqual([]);
  });
  it('several orders', () => { expect(['Fix a in src/price.js so it is 2, and add a logout button in src/logout.js.','Sửa a trong src/price.js thành 2 và thêm nút logout trong src/logout.js','Set a in src/price.js to 2, add a README.md, and create docs/x.md.','Create src/x.js, src/y.js and a README.md section about them','Set a to 2 and b to 3','Add a logout button and a search box','Update src/a.js and src/b.js','Fix the total. Add a page','Thêm nút xuất và một ô tìm kiếm'].filter((t) => restsOnOneOrder([t]) !== false)).toEqual([]); });
  it('one order', () => { expect(['Run the test script of this project and repair what fails','Find out which side is wrong and repair that one','Set a in src/price.js to 2.','Create bin/top.js that prints the highest number in data/orders.json.','Khắc phục giúp tôi: src/a.js trả sai tổng','Sửa lỗi tổng sai trong src/a.js','Fix src/a.js so node --test passes','Add a --json flag to bin/a.js and test it','node bin/import.js data/a.csv stops with an error although the file is fine. Repair what is broken'].filter((t) => restsOnOneOrder([t]) !== true)).toEqual([]); });
  it('several orders, second set', () => { expect(["Fix the total in src/a.js with a test for src/b.js.", "Sửa src/a.js kèm test cho src/b.js.", "Fix the total in src/a.js and add tests for the header.", "Add a page that lists users and buttons for admins.", "Add a helper that trims a line and a parser for dates.", "Add a retry helper with a test page.", "Fix login and signup so both reject empty passwords", "Fix the login bug and the logout bug", "Fix login, logout", "Fix login and logout", "Create src/x.js, src/y.js", "Create x.js and y.js", "Add dark mode, light mode and a toggle", "Add tests for a and b", "Add logout; add login", "Set a to 2, b to 5", "Set a = 2 and b = 3", "Fix a in src/price.js so it is 2, while adding a logout button", "Fix a, then deploy docs", "Fix a. Add b", "Sửa login và logout", "Sửa login, logout, signup", "Sửa nút A và nút B", "Tạo trang login với trang logout", "Thêm nút logout, đổi màu header", "Create a CLI with a web page", "Write docs/x.md plus tests", "Implement login, plus logout", "Create login page, logout page, profile page", "Create login page, logout page, profile page in src.", "Tạo trang login, trang logout, trang profile trong src.", "Create the pages: login, logout, profile.", "Fix the header; footer too", "Fix three bugs in src/a.js", "Implement all items in TODO.md", "Implement the plan in docs/plan.md", "Fix a and check the logout page works", "Login page, logout page: create them", "Rename foo to bar everywhere, as well as baz to qux", "Fix a and run the migration", "Sửa trang login, khi xong thêm nút logout.", "Fix the login page in src/login.js, when done add a logout button to src/nav.js.", "Fix the login page, but add a logout button too.", "Sửa src/a.js, nhưng thêm test cho src/b.js.", "Add login / signup pages in src.", "Fix src/a.js - src/b.js - src/c.js", "Add the page after fixing the header", "Fix the login page, if it works add a logout button", "Sửa trang login, nếu chạy được thì thêm nút logout", "Sửa trang login, khi xong làm trang logout.", "Sửa trang login xong thêm nút logout.", "Sửa trang login, nếu ổn thì làm luôn trang logout.", "Fix the login page, if you have time add a logout button.", "Fix the login page or the logout page.", "Sửa trang login lẫn trang logout.", "Fix the login page, make sure it has a new logout button.", "Update README.md after adding a logout button in src/nav.js.", "Fix the login page, don't forget to add a logout button.", "Sửa trang login, đừng quên thêm nút logout.", "Fix the page so it works then add a button", "Fix the page, once that is done rename the file", "Fix the login page, in case it is easy add a logout button", "Fix the bug in src/a.js, but src/b.js needs the same fix.", "Fix the total, if there is time do the tax page.", "Fix the login page before you do the logout page.", "Fix src/a.js src/b.js."].filter((t) => restsOnOneOrder([t]) !== false)).toEqual([]); });
  it('one order, second set', () => { expect(["Please add a test.", "Change 100 to 200 in src/a.js.", "Fix the total in src/a.js and add a test for it.", "Sửa src/a.js và thêm test.", "Fix src/a.js: it returns 3 instead of 2", "Set a in src/price.js to 2 for the July sale.", "Set a in src/price.js to 2 because the shop asked for it.", "Fix src/a.js, then run the tests", "Sửa lỗi trong src/a.js rồi chạy test", "In src/a.js, set a to 2", "Fix src/a.js and tell me what was wrong", "Fix the total in src/a.js, but do not change the test", "Sửa a trong src/price.js thành 2", "Sửa lỗi tổng sai khi thêm hàng trong src/a.js", "Fix the crash in src/a.js when adding a row", "Fix the crash after adding a row in src/a.js", "Fix src/a.js, but keep the change small", "Sửa src/a.js, nhưng đừng sửa test", "Fix src/a.js, if it fails tell me why", "Add a confirm dialog before deleting a user.", "Add a check before creating the account.", "Thêm bước kiểm tra trước khi tạo tài khoản.", "Update the counter after adding a row.", "Fix the list, which shows old rows after deleting one.", "Change the date format to dd / mm in src/date.js.", "Fix the total in src/price.js, it returns 3 instead of 2.", "Fix the save button, it does nothing when I click.", "Sửa src/a.js, xong thì báo anh.", "Set the price / unit label to 'USD / kg' in src/price.js.", "Fix the bug where the page does not update", "Fix the test so the build passes", "Sửa lỗi không thêm được sản phẩm trong src/cart.js", "Thêm nút xóa vào src/list.js.", "Thêm hàm cập nhật giá trong src/price.js.", "Sửa lỗi 500 khi đăng nhập.", "Fix the 500 error on login.", "Fix the form so it can create a user.", "Fix the login page so users can create an account.", "Fix the total in src/price.js, it should be 2.", "Sửa src/a.js, nhớ chạy test.", "Sửa trang login, đừng quên chạy test.", "Add a function parseFilled to src/cli.js that splits a line and skips empty fields, with a test.", "Add a retry helper to src/net.js with a unit test.", "Thêm hàm parse vào src/a.js, kèm test."].filter((t) => restsOnOneOrder([t]) !== true)).toEqual([]); });
  it('not forgetting is an order', () => { expect(["Fix the login page, don't forget to add a logout button.", "Sửa trang login, đừng quên thêm nút logout.", "Don't forget to add a test."].filter((t) => ['prohibition', 'question'].includes(classifyKind(t)))).toEqual([]); });
  it('a choice asked beside a ban is a question', () => { expect(['Do not change anything yet. Split or merge: which is better?', 'Do not change anything yet. Move or copy, which one?', 'Switch to dark mode. Do not change anything until I confirm. Which colour is best?', 'Đừng sửa gì. Gộp hay tách?'].filter((p) => declaredReadOnly(p) !== true)).toEqual([]); });
  it('asks for words only', () => { expect(['Set out your findings in a short report','Switch branches: explain how that works','Show me the repair status of order 12','Check the repair orders report'].filter((p) => classifyTaskSemantics({ promptText: p }).taskKind !== 'READ_ONLY')).toEqual([]); });
  it('orders work', () => { expect(['Set a in src/price.js to 2.','Repair src/a.js and check it','Switch the flag on in a.js: show the result','Repair what fails and report the result'].filter((p) => classifyTaskSemantics({ promptText: p }).taskKind === 'READ_ONLY')).toEqual([]); });
  it('an order beside the ban stays one', () => { expect(['Move the helpers into src/util.js. Do not change the code. What do you think about the name?','Optimize src/a.js. Do not change any files outside src. Which way is best?'].filter((p) => declaredReadOnly(p) !== false)).toEqual([]); });
});
