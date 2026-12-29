// @test-size small
// shell-watch kills a wait loop only when its pgrep pattern provably matches the loop's own command line.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { classifyShells } = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/shell-watch.mjs')).href);
const kills = (command) => classifyShells([{ pid: 500, ppid: 1, uid: 501, ageMin: 90, command }], { staleMinutes: 20, uid: 501, selfPid: 999999 })
  .map((s) => s.deterministic);

describe('self-matching pgrep -f loops', () => {
  it.each([
    'bash -c until ! pgrep -f "vitest run"; do sleep 5; done',
    'zsh -c while pgrep -f server.js >/dev/null; do sleep 1; done',
  ])('auto-kill: %s', (command) => {
    expect(kills(command)).toEqual([true]);
  });

  it.each([
    'bash -c while pgrep -f "[n]ode server.js" >/dev/null; do sleep 30; done',
    'bash -c while pgrep -f "^node server.js" >/dev/null; do sleep 30; done',
    'bash -c while pgrep -f worker | grep -qv "^$$\\$"; do sleep 30; done',
  ])('report only, the wait can end: %s', (command) => {
    expect(kills(command)).toEqual([false]);
  });

  // A wait that base2 killed and that cannot be proven here is never dropped: it is listed, even with a live parent.
  it.each([
    'bash -c P=worker; while pgrep -f "$P" >/dev/null; do sleep 30; done',
    'bash -c while pgrep -f "[n]ode server.js" >/dev/null; do sleep 30; done',
  ])('an unproven pgrep -f wait with a live parent is still reported: %s', (command) => {
    const found = classifyShells([{ pid: 500, ppid: 777, uid: 501, ageMin: 90, command }], { staleMinutes: 20, uid: 501, selfPid: 999999 });
    expect(found.map((s) => s.deterministic)).toEqual([false]);
  });

  it('reads the value of a pgrep option as a value, not as the pattern', () => {
    expect(kills('bash -c while pgrep -f -u 501 "vitest run" >/dev/null; do sleep 5; done')).toEqual([true]);
    expect(kills('bash -c while pgrep -f -u 501 "[n]ode server.js" >/dev/null; do sleep 5; done')).toEqual([false]);
  });
});
