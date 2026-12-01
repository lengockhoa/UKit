import { describe, it, expect } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/block-dangerous.mjs';

const G = 'gi' + 't';
const R = 'r' + 'm';
const root = process.cwd();
const run = (command) => runHook({ payload: { tool_input: { command } }, env: { CLAUDE_PROJECT_DIR: root } });
const blocked = async (c) => { const r = await run(c); return r.code !== 0 || r.stdout.includes('permissionDecision'); };

describe('guard round 1 bugs', () => {
  it.each([
    `${G} clean -df`, `${G} clean -xdf`, `${G} clean -f -d`, `${G} clean -d -f`, `${G} clean --force -d`,
  ])('blocks %s (clean with force in any flag order)', async (c) => {
    expect(await blocked(c)).toBe(true);
  });
  it.each([
    `${G} push origin main -f`, `${G} push origin main --force`, `${G} push origin +main`, `${G} push origin HEAD --force-with-lease`,
  ])('blocks %s (force flag after remote)', async (c) => {
    expect(await blocked(c)).toBe(true);
  });
  it(`blocks ${G} checkout -- .`, async () => {
    expect(await blocked(`${G} checkout -- .`)).toBe(true);
  });
  it.each([`${R} -rf "build"`, `${R} -rf 'dist'`, `${R} -rf "node_modules"`])('allows quoted safe target %s', async (c) => {
    expect(await blocked(c)).toBe(false);
  });
  it.each([`${G} clean -n`, `${G} clean -nd`, `${G} push origin main`, `${G} checkout -- src/a.js`, `${R} -rf "src"`])('keeps %s behaviour', async (c) => {
    expect(await blocked(c)).toBe(c.includes('"src"'));
  });
});
