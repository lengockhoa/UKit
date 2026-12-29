import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';

let root;
let home;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-mem-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-mem-home-'));
  await fs.mkdir(path.join(root, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(root, 'package.json'), '{"name":"bh24-proj"}');
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

const run = (argv) => runMemory({ projectRoot: root, homeDir: home, argv });
const TEXT = 'The zanzibar customer database lives on host alpha';

async function approvedRule() {
  // The first record of a fresh project is migrated, and promote skips migrated ones.
  await run(['propose', 'Seed record about penguins']);
  await run(['propose', TEXT]);
  const proposed = (await loadRecords(root, { homeDir: home })).find((record) => record.text === TEXT);
  await run(['approve', proposed.meta.id]);
  await run(['promote']);
  return { candidateId: proposed.meta.id, recordId: proposed.id };
}

const read = (...parts) => fs.readFile(path.join(root, ...parts), 'utf8');

describe('forgotten and purged rules', () => {
  it.each(['forget', 'purge'])('%s removes the rule from the ukit-learned block', async (op) => {
    const { recordId } = await approvedRule();
    expect(await read('docs', 'MEMORY.md')).toContain(TEXT);
    await run([op, recordId]);
    const md = await read('docs', 'MEMORY.md');
    expect(md).not.toContain(TEXT);
    expect(md).toContain('<!-- ukit-learned:end -->');
  });

  it('purge removes the text from the legacy project file', async () => {
    const { recordId } = await approvedRule();
    await run(['purge', recordId]);
    expect(await read('.ukit', 'storage', 'memory', 'projects', 'bh24-proj.json')).not.toContain('zanzibar');
  });

  it('approve of a forgotten candidate fails instead of reporting success', async () => {
    const { candidateId, recordId } = await approvedRule();
    await run(['forget', recordId]);
    await expect(run(['approve', candidateId])).rejects.toThrow(/was forgotten/);
  });

  it('purge of a project rule keeps the same rule in user.json', async () => {
    const { recordId } = await approvedRule();
    const userPath = path.join(root, '.ukit', 'storage', 'memory', 'user.json');
    await fs.writeFile(userPath, JSON.stringify({ rules: [TEXT] }));
    await run(['purge', recordId]);
    expect(JSON.parse(await fs.readFile(userPath, 'utf8')).rules).toEqual([TEXT]);
  });

  it('forget removes the text from the legacy project file', async () => {
    const { recordId } = await approvedRule();
    await run(['forget', recordId]);
    expect(await read('.ukit', 'storage', 'memory', 'projects', 'bh24-proj.json')).not.toContain('zanzibar');
  });

  it('purge removes a rule whose own lines look like bullets', async () => {
    const text = 'Release zanzibar steps:\n- [ ] run the checks\n- [ ] publish';
    await run(['propose', 'Seed record about penguins']);
    await run(['propose', text]);
    const proposed = (await loadRecords(root, { homeDir: home })).find((record) => record.text === text);
    await run(['approve', proposed.meta.id]);
    await run(['promote']);
    expect(await read('docs', 'MEMORY.md')).toContain('zanzibar');
    await run(['purge', proposed.id]);
    expect(await read('docs', 'MEMORY.md')).not.toContain('run the checks');
  });

  it.skipIf(process.platform === 'win32')('promote and forget write through a linked docs/MEMORY.md', async () => {
    const target = path.join(root, 'shared-memory.md');
    const link = path.join(root, 'docs', 'MEMORY.md');
    await fs.mkdir(path.dirname(link), { recursive: true });
    await fs.writeFile(target, '# Shared\n');
    await fs.symlink(target, link);
    const { recordId } = await approvedRule();
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(target, 'utf8')).toContain(TEXT);
    await run(['forget', recordId]);
    expect((await fs.lstat(link)).isSymbolicLink()).toBe(true);
    expect(await fs.readFile(target, 'utf8')).not.toContain(TEXT);
  });

  it.skipIf(process.platform === 'win32')('keeps the file mode and follows a relative link from a linked docs folder', async () => {
    const shared = path.join(root, 'shared', 'docs');
    const target = path.join(root, 'shared', 'memory.md');
    await fs.mkdir(shared, { recursive: true });
    await fs.symlink(shared, path.join(root, 'docs'));
    // Dangling on purpose: the first promote has to create the target.
    await fs.symlink('../memory.md', path.join(shared, 'MEMORY.md'));
    await approvedRule();
    expect(await fs.readFile(target, 'utf8')).toContain(TEXT);

    await fs.chmod(target, 0o600);
    await run(['propose', 'The narwhal queue drains every night']);
    const next = (await loadRecords(root, { homeDir: home })).find((record) => record.text.includes('narwhal'));
    await run(['approve', next.meta.id]);
    await run(['promote']);
    expect(await fs.readFile(target, 'utf8')).toContain('narwhal');
    expect((await fs.stat(target)).mode & 0o777).toBe(0o600);
  });
});
