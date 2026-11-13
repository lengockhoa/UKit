import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// Binary resolution of auto-allow-bash.sh: leading env assignments (quoted values,
// $(...) / backtick substitutions with spaces) are whole shell words, and an
// undeterminable first word mints nothing. Every run uses a temp project dir via
// CLAUDE_PROJECT_DIR; the repo's own settings.local.json is never touched.

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-allow-bash.sh');
const SANITIZER = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-auto-bin-'));
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function mintedFor(command) {
  const res = spawnSync(HOOK, [], {
    cwd: tmpDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
    input: JSON.stringify({ tool_input: { command } }),
    encoding: 'utf8',
  });
  expect(res.status).toBe(0);
  try {
    const settings = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'settings.local.json'), 'utf8'));
    return settings.permissions.allow;
  } catch {
    return [];
  }
}

describe('auto-allow-bash binary resolution', () => {
  const cases = [
    ["UKIT_EVIDENCE='class=repro-before;claim=pre-fix HEAD 112788b1 fails the tests' yarn --cwd /tmp/x -s vitest run a.test.js", ['Bash(yarn:*)']],
    ['MSG="two words here" yarn test', ['Bash(yarn:*)']],
    ['d=$(ls -td $CLAUDE_JOB_DIR/tmp/x-* | head -1); cat $d/file', []],
    ['d=$(ls -td /tmp/x-* | head -1) cat $d/file', ['Bash(cat:*)']],
    ['d=`ls -td /tmp/x-*` cat $d/file', ['Bash(cat:*)']],
    ['R="$(git rev-parse --show-toplevel)" ls "$R"', ['Bash(ls:*)']],
    ["A='it is' B=\"x y\" C=$(echo a b) time env pnpm test", ['Bash(pnpm:*)']],
    ['FOO=1 BAR=2 yarn test', ['Bash(yarn:*)']],
    ['pnpm test', ['Bash(pnpm:*)']],
    ['ls | grep x', ['Bash(ls:*)']],
    // indeterminate or exotic first word: mint nothing
    ["FOO='unterminated yarn test", []],
    ['FOO="unterminated yarn test', []],
    ['FOO=$(unterminated yarn test', []],
    ['FOO=`unterminated yarn test', []],
    ['"quoted" arg', []],
    ['command -v node', []],
    ['env -i FOO=1 ls', []],
    ['-td foo', []],
    ['(cd /tmp && ls)', []],
    // constructs the scanner cannot delimit reliably: mint nothing (review 3.4.83)
    ["X=$'\\' curl ' ls", []],
    ["X=$(echo $'\\') curl ') ls", []],
    ['X=$"a b" ls', []],
    ['X=$(echo a # ) curl\n) ls', []],
    ['X=$(case a in a) echo;; esac; curl x) ls', []],
    ['X=$(cat <<E\n) curl\nE\n) ls', []],
    ['X="$\'a b" ls', ['Bash(ls:*)']],
    ['X=$((1 + 2)) ls', ['Bash(ls:*)']],
    ['ls \\', ['Bash(ls:*)']],
    // ${...} / $[...]: only a simple ${NAME} is understood (review 3.4.83 round 2)
    ['A=${x:- curl } ls', []],
    ['A=${x//"/"/ curl } ls', []],
    ['A="${x:-" curl "}" ls', []],
    ['A=$(echo ${x:-)} curl ) ls', []],
    ['A=$[ curl ] ls', []],
    ['A=${x:-a b} ls', []],
    ['P="${HOME}/bin" Q=${HOME} R=$HOME ls', ['Bash(ls:*)']],
    ['A=$(echo "${HOME}" $HOME) ls', ['Bash(ls:*)']],
    ['X="$\'a b\'" ls', ['Bash(ls:*)']],
  ];
  for (const [command, expected] of cases) {
    it(`${JSON.stringify(command)} -> ${JSON.stringify(expected)}`, async () => {
      expect(await mintedFor(command)).toEqual(expected);
    });
  }

  it('bounds the scan: a very long command resolves fast or mints nothing', async () => {
    const big = 'a'.repeat(100000);
    const started = Date.now();
    // first word fully inside the scan window: still minted
    expect(await mintedFor(`ls ${big}`)).toEqual(['Bash(ls:*)']);
    // first command word lies beyond (or straddles) the window: nothing new is minted
    expect(await mintedFor(`X=${big} curl x`)).toEqual(['Bash(ls:*)']);
    expect(await mintedFor(`X=1 ${' '.repeat(4090)}curlywurly x`)).toEqual(['Bash(ls:*)']);
    expect(Date.now() - started).toBeLessThan(15000);
  });

  it('does not treat a non-ASCII name as an assignment', async () => {
    const res = spawnSync(HOOK, [], {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, LC_ALL: 'en_US.UTF-8' },
      input: JSON.stringify({ tool_input: { command: 'É=a ls' } }),
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    expect(await mintedFor('true')).toEqual(['Bash(true:*)']);
  });

  it('never mints a rule whose token starts with a dash', async () => {
    for (const c of ['-n foo', 'x=$(a -p b) -I y']) {
      const allow = await mintedFor(c);
      expect(allow.filter((r) => /^Bash\(-/.test(r))).toEqual([]);
    }
  });
});

describe('reset-auto-permissions --sanitize on junk shapes', () => {
  it('removes proven junk rules whose token starts with a dash', async () => {
    const usageDir = path.join(tmpDir, '.claude', 'ukit');
    await fs.mkdir(usageDir, { recursive: true });
    const junk = ['Bash(-td:*)', 'Bash(-rlE:*)'];
    const keep = 'Bash(yarn:*)';
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'settings.local.json'),
      JSON.stringify({ permissions: { allow: [...junk, keep] } }, null, 2) + '\n',
    );
    const managed = {};
    for (const r of [...junk, keep]) managed[r] = { firstSeen: 'x', lastSeen: 'x', added: true };
    await fs.writeFile(path.join(usageDir, 'permission-usage.json'), JSON.stringify({ managedRules: managed }));
    const res = spawnSync('node', [SANITIZER, '--sanitize'], {
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir },
      encoding: 'utf8',
    });
    expect(res.status).toBe(0);
    const settings = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude', 'settings.local.json'), 'utf8'));
    expect(settings.permissions.allow).toEqual([keep]);
  });
});
