// @test-size small
// shell-watch kills a wait loop only when its pgrep pattern provably matches the loop's own command line.
import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { classifyShells } = await import(pathToFileURL(path.resolve('template_project/.claude/ukit/runtime/shell-watch.mjs')).href);
// every loop row is shown asleep inside its loop unless `asleep` is off
const napping = (r) => ({ pid: 100000 + r.pid, ppid: r.pid, uid: 501, ageMin: 0, command: 'sleep 5' });
const classify = (rows, platform = 'linux', { asleep = true, mine } = {}) => classifyShells(
  asleep ? [...rows, ...rows.filter((r) => r.command.includes('pgrep')).map(napping)] : rows,
  { staleMinutes: 20, uid: 501, selfPid: 999999, platform, mine },
);
const row = (pid, command, ppid = 1) => ({ pid, ppid, uid: 501, ageMin: 90, command });
const kills = (command, platform) => classify([row(500, command)], platform).map((s) => s.deterministic);

describe('self-matching pgrep -f loops', () => {
  it.each([
    'bash -c until ! pgrep -f "vitest run"; do sleep 5; done',
    'zsh -c while pgrep -f server.js >/dev/null; do sleep 5; done',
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
    const found = classify([row(500, command, 777)]);
    expect(found.map((s) => s.deterministic)).toEqual([false]);
  });

  it('reads the value of a pgrep option as a value, not as the pattern', () => {
    expect(kills('bash -c while pgrep -f -u 501 "vitest run" >/dev/null; do sleep 5; done')).toEqual([false]);
    expect(kills('bash -c while pgrep -f -u 501 "[n]ode server.js" >/dev/null; do sleep 5; done')).toEqual([false]);
  });
});

describe('waits that end on their own are reported, never killed', () => {
  it.each([
    'bash -c while ! pgrep -f "vitest run"; do sleep 5; done',
    'bash -c until pgrep -f "vitest run"; do sleep 5; done',
    'bash -c while [ -z "$(pgrep -f \'vitest\')" ]; do sleep 5; done',
    'bash -c while true; do pgrep -f "vitest" && break; sleep 5; done',
    'bash -c while :; do if pgrep -f "vitest" >/dev/null 2>&1; then break; fi; sleep 5; done',
    'bash -c while pgrep -f "vitest run\\b"; do sleep 5; done',
    'bash -c while pgrep -fx "vitest"; do sleep 5; done',
  ])('%s', (command) => {
    expect(kills(command)).toEqual([false]);
  });
});

describe('macOS pgrep skips its own ancestors', () => {
  const loop = 'bash -c while pgrep -f "vitest run" >/dev/null; do sleep 5; done';
  const verdicts = (rows) => classify(rows, 'darwin').map((s) => [s.pid, s.deterministic]);

  it('reports a single loop and kills it where pgrep counts ancestors', () => {
    expect(verdicts([row(500, loop)])).toEqual([[500, false]]);
    expect(kills('bash -c while pgrep -af "vitest run"; do sleep 5; done', 'darwin')).toEqual([true]);
  });

  it('kills one of two loops that hold each other', () => {
    expect(verdicts([row(500, loop), row(600, loop)])).toEqual([[500, true], [600, false]]);
  });

  it('kills nothing while an ordinary process still matches', () => {
    expect(verdicts([row(400, 'node node_modules/.bin/vitest run', 7), row(500, loop), row(600, loop)])).toEqual([[500, false], [600, false]]);
  });

  it('counts a forked subshell as the same loop', () => {
    expect(verdicts([row(500, loop), row(501, loop, 500)])).toEqual([[500, false], [501, false]]);
  });

  it('kills the half of a deadlock that belongs to this project', () => {
    expect(classify([row(500, loop), row(600, loop)], 'darwin', { mine: new Set([600]) }).map((s) => s.deterministic)).toEqual([false, true]);
  });
});

describe('kill only a shell proven inside a never-ending loop', () => {
  const loop = 'bash -c while pgrep -f "vitest run"; do sleep 5; done';

  it('reports a loop whose shell is between commands or runs something else', () => {
    expect(classify([row(500, loop)], 'linux', { asleep: false }).map((s) => s.deterministic)).toEqual([false]);
    const building = [row(500, loop), row(501, 'node build.js', 500)];
    expect(classify(building, 'linux', { asleep: false }).map((s) => s.deterministic)).toEqual([false]);
  });

  it.each([
    'bash -c i=0; while pgrep -f "vitest" >/dev/null; do i=$((i+1)); [ $i -gt 10 ] && break; sleep 5; done',
    'bash -c while kill -0 $p && pgrep -f "vitest"; do sleep 5; done',
    'bash -c while pgrep -f -P $$ "vitest"; do sleep 5; done',
    'bash -c sleep 9; while pgrep -f "vitest"; do sleep 5; done',
  ])('%s', (command) => {
    expect(kills(command, 'linux')).toEqual([false]);
    expect(kills(command, 'darwin')).toEqual([false]);
  });
});

describe('anything but the loop and the agent wrapper means report', () => {
  const loop = 'while pgrep -f "vitest" >/dev/null; do sleep 5; done';
  const snap = 'source /h/.claude/shell-snapshots/snapshot-zsh-1-ab.sh 2>/dev/null || true';

  it('kills through the wrapper the agent really uses', () => {
    const real = `/bin/zsh -c ${snap} && export A_ID='1'\\012export B_DIR='/x y'\\012: && \\builtin setopt NO_EXTENDED_GLOB NO_EQUALS 2>/dev/null || true`
      + ` && { \\builtin unalias -- 'which'; \\builtin unset -f -- 'which'; } >/dev/null 2>&1 || true && eval '${loop}' < /dev/null && pwd -P >| /tmp/claude-1-cwd`;
    expect(kills(real, 'linux')).toEqual([true]);
    expect(kills(`bash -c ${loop}; echo ok`, 'linux')).toEqual([true]);
  });

  it.each([
    `bash -c ${loop}\\012sleep 5\\012npm run build`,
    `bash -c echo a\\012sleep 5; ${loop}`,
    `bash -c . h.sh; pause; npm run build; ${loop}`,
    `bash -c ${loop}; . h.sh; pause`,
    `bash -c ${loop} & npm run build; kill $!`,
    `zsh -c ${snap} && pause && eval '${loop}'`,
    `zsh -c ${snap} && eval '${loop}' && npm run build`,
  ])('%s', (command) => {
    expect(kills(command, 'linux')).toEqual([false]);
    expect(kills(command, 'darwin')).toEqual([false]);
  });

  it('sees a timeout above the direct parent', () => {
    const rows = [row(50, 'timeout 2h npm run wait'), row(51, 'npm run wait', 50), row(52, `sh -c ${loop}`, 51)];
    expect(classify(rows).map((s) => s.deterministic)).toEqual([false]);
  });
});
