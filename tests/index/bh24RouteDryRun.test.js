// @test-size small
// Working on a --dry-run flag is not a publish ban; asking for a dry run is still not a publish order.
import { describe, expect, it } from 'vitest';
import { ordersPublication, publicationScope } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

describe('--dry-run', () => {
  it.each(['add a --dry-run flag to the publish command', 'thêm cờ --dry-run cho lệnh publish', 'fix the --dry-run output of release',
    'add --dry-run support to npm publish'])('as the thing worked on is no ban: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(false);
    expect(ordersPublication(prompt)).toBe(false);
  });

  it.each(['run npm publish --dry-run', 'npm publish --dry-run', 'publish with the --dry-run flag', 'publish it --dry-run first',
    'chạy npm publish --dry-run', 'add --dry-run when you publish'])('as how to publish still orders nothing: %s', (prompt) => {
    expect(publicationScope(prompt).prohibited).toBe(true);
    expect(ordersPublication(prompt)).toBe(false);
  });

  it('leaves a publish ordered after the flag work', () => {
    expect(ordersPublication('thêm cờ --dry-run rồi publish lên npm')).toBe(true);
  });
});
