import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installIndexRefreshHooks, removeIndexRefreshHooks } from '../../src/index/gitHooks.js';

const BEGIN = '# UKit index auto-refresh (begin)';

describe('index refresh git hooks next to the owner\'s own hook', () => {
  let root;
  let hook;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-hooks-'));
    execFileSync('git', ['init', '-q'], { cwd: root });
    hook = path.join(root, '.git', 'hooks', 'post-commit');
  });

  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const read = () => fs.readFile(hook, 'utf8');
  const blocks = async () => (await read()).split(BEGIN).length - 1;
  const run = () => spawnSync('sh', [hook], { cwd: root }).status;
  const install = () => installIndexRefreshHooks({ projectRoot: root });
  const remove = () => removeIndexRefreshHooks({ projectRoot: root });

  it.each([
    ['exit 0', '#!/bin/sh\n# mine\nexit 0\n'],
    ['exec', '#!/bin/sh\nexec true\n'],
    ['errexit', '#!/bin/sh\nset -e\nfalse\n'],
    ['husky wrapper', '#!/usr/bin/env sh\n. "$(dirname "$0")/h"\n'],
  ])('puts the block where a hook ending with %s still reaches it', async (_name, own) => {
    await fs.writeFile(hook, own);
    await install();

    const lines = (await read()).split('\n');
    expect(lines[1]).toBe(BEGIN);
    expect(await blocks()).toBe(1);

    await remove();
    expect(await read()).toBe(own);
  });

  it.each([
    ['trailing blank lines', '#!/bin/sh\necho a\n\n\n\necho b\n\n'],
    ['no final newline', '#!/bin/sh\necho a'],
    ['CRLF', '#!/bin/sh\r\n\r\n\r\n\r\necho a\r\n'],
    ['non-UTF-8 bytes', Buffer.from('#!/bin/sh\n# caf\xe9\n', 'latin1')],
  ])('restores the exact bytes on removal (%s)', async (_name, own) => {
    await fs.writeFile(hook, own);
    await install();
    expect((await install()).installed).toBe(0);
    await remove();

    expect(await fs.readFile(hook)).toEqual(Buffer.from(own));
  });

  it.runIf(process.platform !== 'win32')('keeps the owner\'s exit status', async () => {
    for (const own of ['#!/bin/sh\nfalse\n', '#!/bin/sh\nexit 3\n']) {
      await fs.writeFile(hook, own, { mode: 0o755 });
      const before = run();
      await install();
      expect(run()).toBe(before);
    }
  });

  it('upgrades a block appended after exit 0 without leaving a duplicate', async () => {
    const old = `${BEGIN}\nROOT=x || exit 0\n# UKit index auto-refresh (end)`;
    await fs.writeFile(hook, `#!/bin/sh\nexit 0\n\n${old}\n`);
    await install();

    expect(await blocks()).toBe(1);
    expect((await read()).split('\n')[1]).toBe(BEGIN);
    await remove();
    expect(await read()).toBe('#!/bin/sh\nexit 0\n');
  });

  it('does not duplicate the block after the file was saved with CRLF', async () => {
    await install();
    await fs.writeFile(hook, (await read()).replace(/\n/g, '\r\n'));
    await install();

    expect(await blocks()).toBe(1);
  });

  it('keeps the owner\'s script when the end marker of a top block is lost', async () => {
    await fs.writeFile(hook, '#!/bin/sh\necho mine\nexit 0\n');
    await install();
    await fs.writeFile(hook, (await read()).replace('# UKit index auto-refresh (end)\n', ''));
    await install();

    expect(await blocks()).toBe(1);
    expect(await read()).toContain('echo mine\nexit 0\n');
  });

  it.each(['\n', '\r\n'])('keeps the owner\'s assignments below a block that lost its end marker (%j)', async (eol) => {
    await install();
    const block = (await read()).slice((await read()).indexOf(BEGIN)).split('\n').slice(0, -2);
    const own = ['ROOT=/srv/app', 'export UKIT_MINE=1', 'SCRIPT=deploy.sh', 'UKIT_OTHER=2'];
    await fs.writeFile(hook, ['#!/bin/sh', ...block, ...own, ''].join(eol));

    // Removal alone leaves a hook that holds no complete block; a new install cleans the damaged one first.
    await install();
    await remove();
    expect((await read()).split(/\r?\n/).filter(Boolean)).toEqual(['#!/bin/sh', ...own]);
  });

  it('keeps the owner\'s subshell below a block that lost its end marker', async () => {
    await install();
    const block = (await read()).slice((await read()).indexOf(BEGIN)).split('\n').slice(0, -2);
    const own = ['(', '  cd web && make', ')'];
    await fs.writeFile(hook, ['#!/bin/sh', ...block, ...own, ''].join('\n'));

    await install();
    await remove();
    expect((await read()).split('\n').filter(Boolean)).toEqual(['#!/bin/sh', ...own]);
  });

  // The hook gets a PATH without node: the refresh runs only if the owner's own PATH line is above the block.
  it.runIf(process.platform !== 'win32').each([
    ['a PATH line then exit 0', 'export PATH="NODE_DIR:$PATH"\nexit 0\n'],
    ['PATH set inside if', 'if true; then\n  PATH="NODE_DIR:$PATH"\nfi\nexit 0\n'],
    ['errexit and PATH', 'set -e\nexport PATH="NODE_DIR:$PATH"\nfalse\n'],
    ['nounset', 'set -u\nPATH="NODE_DIR:$PATH"\ntrue\n'],
    ['husky 8', '. "$(dirname -- "$0")/husky.sh"\ntrue\n'],
  ])('starts the refresh exactly once with %s', async (name, body) => {
    const nodeDir = path.dirname(process.execPath);
    const script = path.join(root, '.claude', 'ukit', 'index');
    await fs.mkdir(script, { recursive: true });
    await fs.writeFile(path.join(script, 'refresh-index.mjs'),
      "import fs from 'node:fs';\nfs.appendFileSync(new URL('../../../ran', import.meta.url), 'x');\n");
    // husky 8's wrapper runs the hook again and exits.
    await fs.writeFile(path.join(root, '.git', 'hooks', 'husky.sh'),
      'if [ -z "${husky_skip_init:-}" ]; then\n  export husky_skip_init=1\n  sh -e "$0" "$@"\n  exit $?\nfi\n');
    await fs.writeFile(hook, `#!/bin/sh\n${body.replace('NODE_DIR', nodeDir)}`, { mode: 0o755 });
    await install();

    const env = { ...process.env, PATH: `${name === 'husky 8' ? `${nodeDir}:` : ''}/usr/bin:/bin` };
    delete env.UKIT_HOOK_DEADLINE_MS;
    spawnSync(hook, [], { cwd: root, env });
    await vi.waitFor(() => fs.access(path.join(root, 'ran')), { timeout: 15_000, interval: 50 });
    // Every refresh this hook started has ended, a second one included.
    await vi.waitFor(() => expect(spawnSync('pgrep', ['-f', `${path.basename(root)}/.*refresh-index`]).status).toBe(1), { timeout: 15_000, interval: 50 });

    expect(await fs.readFile(path.join(root, 'ran'), 'utf8')).toBe('x');
  });

  it('keeps the owner\'s line between a block without its end marker and a complete block', async () => {
    await install();
    const block = (await read()).slice((await read()).indexOf(BEGIN));
    const damaged = block.split('\n').slice(0, 4).join('\n');
    await fs.writeFile(hook, `#!/bin/sh\n${damaged}\necho mine\n${block}`);

    await install();
    expect(await read()).toContain('echo mine\n');
    expect(await blocks()).toBe(1);

    await fs.writeFile(hook, `#!/bin/sh\n${damaged}\necho mine\n${block}`);
    await remove();
    expect(await read()).toBe('#!/bin/sh\necho mine\n');
  });
});
