import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { getUpdateNotice, markNoticeShown, cacheFileFor, MARKER } from '../../template_project/.claude/ukit/runtime/update-notice.mjs';

const NOW = 1_800_000_000_000;
let root; let home;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-upd-proj-'));
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24-upd-home-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit', '.ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', '.ukit', 'install.json'), JSON.stringify({ version: '5.2.30' }));
  fs.mkdirSync(path.dirname(cacheFileFor(home)), { recursive: true });
  fs.writeFileSync(cacheFileFor(home), JSON.stringify({ checkedAt: NOW, latest: '5.2.32' }));
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(home, { recursive: true, force: true }); });

const run = (sessionId, extra = {}) => getUpdateNotice({ projectRoot: root, config: {}, sessionId, now: NOW, homeDir: home, env: {}, spawnRefresh: () => {}, ...extra });

describe('update notice with two sessions side by side', () => {
  it('shows once to each session, however their prompts interleave', async () => {
    const shown = [];
    for (const s of ['a', 'b', 'a', 'b', 'a']) shown.push((await run(s)).includes(MARKER));
    expect(shown).toEqual([true, true, false, false, false]);
  });

  it('keeps the other session when delivery is recorded after output', async () => {
    for (const s of ['a', 'b']) await markNoticeShown({ projectRoot: root, sessionId: s, text: await run(s, { markShown: false }), now: NOW });
    expect(await run('a')).toBe('');
    expect(await run('b')).toBe('');
  });
});
