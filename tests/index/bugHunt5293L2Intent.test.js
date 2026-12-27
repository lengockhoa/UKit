import { describe, expect, it } from 'vitest';
import {
  classifyTaskSemantics, ordersPublication, publicationScope,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('5.2.93 lane 2: publication intent', () => {
  it.each(['release the lock when done', 'release the mutex after the write', 'release memory in the destructor',
    'release the connection back to the pool', 'publish the message to the queue', 'publish an event when the order is created',
    'publish nothing', 'release nothing yet', 'publish none of it'])('is not a package publication: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['release it', 'release the memory leak fix', 'sửa lỗi rồi phát hành lên npm', 'sửa lỗi xong phát hành lên npm',
    'sửa lỗi rồi đẩy lên npm', 'phát hành npm nhé'])('orders publication: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(true);
  });
  it.each(['đừng phát hành lên npm', 'không phát hành nhé', 'commit, push, nhưng đừng phát hành'])('records the Vietnamese release ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
  });
  it.each(['publish is broken, fix it', 'npm publish fails with E403', 'release failed with a 403, find out why',
    'npm publish keeps timing out, debug it', 'publish bị lỗi, sửa giúp mình', 'publish lên npm bị lỗi ENEEDAUTH'])('takes a failure report for no order: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['publish lên npm chưa?', 'đã publish lên npm chưa', 'có nên publish lên npm không?', 'release bản này được không?'])('takes a question for no ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
  });
  it.each(["don't forget to publish to npm", 'đừng quên publish lên npm', 'never mind, publish it', 'no problem, publish it',
    'publish it without asking', 'publish luôn không cần hỏi lại', "don't ask, just publish it", 'publish it with no changelog'])('keeps an order that only sounds negated: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
    expect(ordersPublication(prompt)).toBe(true);
  });
});
