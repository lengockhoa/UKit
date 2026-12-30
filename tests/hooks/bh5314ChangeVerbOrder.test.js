// @test-size small
// "Optimize ..." / "Extract ... into a helper" / "Tối ưu ..." are change orders. They were stamped read-only
// (mutationOrder=false), so the Stop gate released a turn that never made the change as "a read-only stop".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ordersAdditiveChange } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { routeInProcess } from '../helpers/routerInProcess.js';

const ORDERS = [
  'Extract the validation logic into a helper',
  'Improve the error message on login failure',
  'Optimize the home page load, it currently takes 4 seconds',
  'Split payment.js into smaller files',
  'Move the date helpers to src/utils/date.js',
  'Upgrade react to v19',
  'Tối ưu tốc độ load trang chủ, hiện tại mất 4 giây',
  'Tách file payment.js thành các file nhỏ hơn',
  'Nâng cấp react lên v19',
];
const NOT_ORDERS = [
  'How would you optimize the query?',
  'Explain how to optimize the query',
  'Should I upgrade react?',
  'Do not move anything, just explain',
  'Move on to the next question',
  'The move button is broken, why?',
  'Tối ưu được không?',
  'Không tối ưu gì cả, chỉ giải thích',
];

describe('canonical change-order predicate', () => {
  it.each(ORDERS)('order: %s', (prompt) => { expect(ordersAdditiveChange(prompt)).toBe(true); });
  it.each(NOT_ORDERS)('not an order: %s', (prompt) => { expect(ordersAdditiveChange(prompt)).toBe(false); });
});

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-change-verb-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const mutationOrder = async (prompt) => {
  await routeInProcess({ session_id: 'bh5314-change-verb', hook_event_name: 'UserPromptSubmit', cwd: root, prompt }, { root, home: root });
  return JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), 'utf8')).routingContext.mutationOrder;
};

describe('the prompt router stamps the order, so the Stop gate keeps it', () => {
  it.each([
    ['Extract the validation logic into a helper', true],
    ['Tối ưu tốc độ load trang chủ, hiện tại mất 4 giây', true],
    ['How does the auth middleware work?', false],
  ])('%s -> mutationOrder %s', async (prompt, expected) => {
    expect(await mutationOrder(prompt)).toBe(expected);
  });
});
