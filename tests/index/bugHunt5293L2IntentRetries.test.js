import { describe, expect, it } from 'vitest';
import {
  classifyTaskSemantics, ordersPublication, publicationScope,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('5.2.93 lane 2: publication intent, retries and objects', () => {
  it.each(['publish failed, retry the login test', 'publish failed, do not retry', 'publish failed, try again to find out why'])('a failure report that asks for something else is none: %s', (prompt) => {
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['phát hành lên npm đi, bản trước chưa phát hành', 'bản 1.2 chưa phát hành, publish it'])('the status of another version is no ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
    expect(ordersPublication(prompt)).toBe(true);
  });
  it.each(['đừng commit rồi publish', 'không được commit rồi release', 'đừng merge sau đó publish', 'publish without my ok', 'publish without my go-ahead',
    'publish with no tests is banned', 'không sao, cấm publish', 'khoan publish đã', 'cam publish', 'publish thì cấm'])('keeps the ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });
  it.each(['cấm publish à?', 'user bị cấm publish, xem giúp', 'cam on, publish it'])('a question, a banned user or thanks is no ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
  });
  it.each(['commit rồi push', 'commit sau đó push', 'commit, rồi push lên origin', 'commit xong push',
    'fix lỗi rồi commit và push'])('keeps both git operations: %s', (promptText) => {
    expect([...classifyTaskSemantics({ promptText }).operationGoal.requiredTargets].sort()).toEqual(['commit', 'push']);
  });
});
