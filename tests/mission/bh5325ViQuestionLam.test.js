// @test-size small
// "Hàm này làm gì?" / "Làm sao để chạy test?" ask what or how, like "What does it do?". The "làm" of "làm gì / làm sao /
// làm thế nào" was read as the order "làm" (do/make), so the question became a work item and the Stop gate asked for
// verification evidence of an answer.
import { describe, expect, it } from 'vitest';
import { classifyPrompt } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

const relation = (text) => classifyPrompt({ text }).relation?.type;

describe('Vietnamese how/what questions are questions', () => {
  it.each([
    'Hàm trong src/a.js làm gì?',
    'Hàm này dùng để làm gì?',
    'Làm sao để chạy test?',
    'Làm thế nào để build project này?',
    'Tại sao hàm sum lại làm tròn sai?',
    'What does src/a.js do?',
  ])('%s', (text) => {
    expect(relation(text)).toBe('question');
  });
});

describe('orders stay orders', () => {
  it.each([
    ['Làm lại trang login', 'independent'],
    ['Làm sao cho nút lưu chạy được, sửa giúp mình', 'independent'],
    ['Sửa lỗi này, tại sao nó sai?', 'defect'],
    ['Thêm nút export được không, làm sao?', 'independent'],
  ])('%s', (text, expected) => {
    expect(relation(text)).toBe(expected);
  });
});
