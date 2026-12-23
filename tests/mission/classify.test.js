import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import {
  classifyPrompt, extractRequirements, foldText, registerReclassifier, reclassifyPrompt,
} from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { createGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';

const five = JSON.parse(fs.readFileSync(new URL('../fixtures/mission/git-scenario.json', import.meta.url), 'utf8')).prompts;
const reqs = [
  { id: 'R-1', text: 'Implement the git integration with branches and commit history', kind: 'feature', status: 'active' },
  { id: 'R-2', text: 'Show the login page layout', kind: 'feature', status: 'active' },
];

describe('classify', () => {
  it('folds Vietnamese', () => { expect(foldText('Đổi giao diện')).toBe('doi giao dien'); });

  it('question without imperative is a question', () => {
    expect(classifyPrompt({ text: 'How does the git integration work?', requirements: reqs }).relation.type).toBe('question');
  });

  it('system origin is never classified', () => {
    expect(classifyPrompt({ text: 'x', origin: 'system' })).toEqual({ relation: null, extracted: null });
  });

  it('supersede cue with strong overlap supersedes', () => {
    const r = classifyPrompt({ text: 'Instead of the git integration, implement the git integration via libgit', requirements: reqs });
    expect(r.relation.type).toBe('supersedes');
    expect(r.relation.targets).toEqual(['R-1']);
  });

  it('supersede cue with sub-threshold overlap is ambiguous', () => {
    const r = classifyPrompt({ text: 'Replace the git cache layer with something nicer', requirements: reqs });
    expect(r.relation.type).toBe('ambiguous');
  });

  it('Vietnamese supersede cue works', () => {
    const r = classifyPrompt({ text: 'thay vì login page layout, dùng login page layout mới', requirements: reqs });
    expect(['supersedes', 'ambiguous']).toContain(r.relation.type);
  });

  it('extracts constraints, prohibitions, files and priority', () => {
    const e = extractRequirements('Never touch src/core/a.js. Must keep API stable.\n- urgent: add tests for lib/x.mjs\n- Không được xóa dữ liệu');
    expect(e.prohibitions.length).toBe(2);
    expect(e.constraints.length).toBe(1);
    expect(e.files).toContain('src/core/a.js');
    expect(e.files).toContain('lib/x.mjs');
    expect(e.priority).toBe('high');
    expect(e.requirements.length).toBe(4);
  });

  it('a command quoted in backticks stays one requirement', () => {
    expect(extractRequirements('- Check it with `node build.mjs --root . && ls out; ls tmp`').requirements.map((r) => r.text)).toEqual(['Check it with `node build.mjs --root . && ls out; ls tmp`']);
    expect(extractRequirements('Fix `a.js`. Add `b.js`.').requirements).toHaveLength(2);
  });

  it('reclassifier hook can replace the result and failures are ignored', async () => {
    const off1 = registerReclassifier(() => { throw new Error('boom'); });
    const off2 = registerReclassifier(() => ({ relation: { type: 'priority', targets: [], score: 1, method: 'model' } }));
    const r = await reclassifyPrompt({ text: 'Add caching', requirements: [] });
    expect(r.relation.type).toBe('priority');
    off1(); off2();
    expect((await reclassifyPrompt({ text: 'Add caching', requirements: [] })).relation.method).not.toBe('model');
  });

  it('advisor section 9 scenario produces the expected relations', () => {
    const g = createGraph();
    const res = five.map((text, i) => g.applyPrompt({ promptId: `P-${i + 1}`, text }));
    const edges = g.edges();
    const has = (from, to, type) => edges.some((e) => e.from === from && e.to === to && e.type === type);
    expect(res[1].relation.type).toBe('extends');
    expect(has('R-2', 'R-1', 'RELATES_TO')).toBe(true);
    expect(res[2].relation.type).toBe('independent');
    expect(has('R-3', 'R-1', 'RELATES_TO')).toBe(true);
    expect(g.state.reqs['R-3'].kind).toBe('ui');
    expect(g.state.reqs['R-4'].kind).toBe('test');
    expect(has('R-4', 'R-1', 'RELATES_TO')).toBe(true);
    expect(res[4].relation.type).toBe('defect');
    expect(has('R-5', 'R-1', 'REGRESSES')).toBe(true);
    expect(g.state.reqs['R-5'].kind).toBe('defect');
    expect(g.state.reqs['R-1'].ws).toBe(g.state.reqs['R-2'].ws);
    expect(g.state.reqs['R-3'].ws).not.toBe(g.state.reqs['R-1'].ws);
  });
});

// R6-2 (live session): progress/status checks became requirements needing verified acceptance evidence.
describe('R6-2 status questions are questions, not requirements', () => {
  it.each([
    'rồi chạy nhiều vòng debug của tôi đã xong tới đâu rồi',
    'vậy là xong chưa, còn vẫn chờ shell?',
    'lên version là debug lại còn lỗi không',
    'đã fix chưa',
    'tiến độ thế nào rồi',
    'is it done yet',
    'giờ hết thứ để làm rồi sao',
    'sao vẫn chưa publish',
    'vẫn phải chờ tiếp đúng không',
    'vậy có cải tiến gì cho tôi không',
    'đã sửa và chạy test chưa',
    'ok, đã fix chưa',
    'đã xong rồi chưa',
  ])('%s', (text) => {
    expect(classifyPrompt({ text }).relation.type).toBe('question');
  });
  it.each([
    ['sửa lỗi login đi', 'defect'],
    ['không được xóa file config', 'independent'],
    ['thêm nút export CSV', 'independent'],
    ['sửa lại cho chạy được không cần hỏi', 'independent'],
    ['fix the login bug', 'defect'],
    ['sao chép file config sang thư mục mới', 'independent'],
    // review 3.5.20: a trailing status check must not swallow a work clause
    ['tai sao van loi, sua di', 'defect'],
    ['Fix login bug and run tests, xong chua', 'defect'],
    ['them nut export vao trang bao cao, chay test chua', 'independent'],
    ['them nut export va chay test chua', 'independent'],
    ['sua login roi chay test chua', 'independent'],
    ['tai sao van loi va sua di', 'defect'],
  ])('work request stays a requirement: %s', (text, type) => {
    expect(classifyPrompt({ text }).relation.type).toBe(type);
  });
});

describe('Vietnamese tail-particle questions (not requirements)', () => {
  it.each([
    'việc cải tiến bộ test cũng đã hoàn thành rồi chứ',
    'bộ test này đã xong rồi hả',
    'phần debug xong rồi à',
    'việc đó đã ổn rồi vậy',
    'cái này ổn rồi phải không',
  ])('%s', (text) => {
    expect(classifyPrompt({ text }).relation.type).toBe('question');
  });
  it('does not misfire on English or chủ/work orders', () => {
    expect(classifyPrompt({ text: 'add a' }).relation.type).not.toBe('question');
    expect(extractRequirements('thêm trường chủ').requirements[0].kind).not.toBe('question');
  });
  it('one real order plus a "...rồi chứ" clause mints exactly one requirement/task', () => {
    const g = createGraph();
    const res = g.applyPrompt({ promptId: 'p1', text: 'thêm nút export vào trang báo cáo. việc cải tiến bộ test cũng đã hoàn thành rồi chứ', origin: 'user' });
    expect(res.taskIds).toHaveLength(1);
    const live = Object.values(g.state.reqs).filter((r) => r.kind !== 'question');
    expect(live).toHaveLength(1);
  });
});

describe('R8 classifier field fixes', () => {
  const kind = (t) => extractRequirements(t).requirements[0].kind;
  it.each([
    'vậy còn vấn đề test cũng đã fix rồi chứ',
    'bug đó đã fix rồi phải không',
    'sau vài vòng giờ có thấy bớt bug chưa',
  ])('R8-4/5: status question stays a question: %s', (t) => { expect(kind(t)).toBe('question'); });
  it.each([
    'Fix lỗi đăng nhập đi chứ',
    'tạo file config đi hả',
    'Refactor lại hàm này đi chứ',
  ])('R8-4: imperative with tail particle is not a question: %s', (t) => { expect(kind(t)).not.toBe('question'); });
  it.each([
    'cảm ơn, làm tiếp phần export',
    'kết quả cần đúng nhé',
  ])('R8-5: folding collision is not a prohibition: %s', (t) => {
    expect(extractRequirements(t).prohibitions).toEqual([]);
  });
  it.each([
    'cấm xóa file này', 'đừng xóa file này', 'không được xoá file này', 'khong duoc xoa', 'dung xoa file',
  ])('R8-5: real prohibition still detected: %s', (t) => { expect(kind(t)).toBe('prohibition'); });
});
