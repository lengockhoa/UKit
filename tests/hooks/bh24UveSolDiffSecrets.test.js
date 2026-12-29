// @test-size small
// What the advisor packet takes from `git diff HEAD` must not carry a sensitive file or a key.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAdvisorContext, sensitivePath } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';

const VALUE = 'internal-marker-value';
const made = [];
const tmp = (prefix) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix))); made.push(d); return d; };
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

const git = (dir, ...args) => execFileSync('git', ['-C', dir, '-c', 'protocol.file.allow=always', '-c', 'user.email=a@b.c', '-c', 'user.name=a', ...args], { stdio: 'pipe', timeout: 20000 });
const put = (dir, rel, text) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), text); };
const repo = () => { const d = tmp('bh24-soldiff-'); git(d, 'init', '-q'); put(d, 'a.js', '1\n'); return d; };
const commit = (d) => { git(d, 'add', '-A', '-f'); git(d, 'commit', '-qm', 'c'); };
const packet = async (d) => JSON.stringify(await buildAdvisorContext({ projectRoot: d, sessionId: 's1', stage: 'review', question: 'q', ledger: {} }));

describe('advisor diff', () => {
  it('withholds a tracked .env renamed to an ordinary name', async () => {
    const d = repo();
    put(d, '.env', `DB_HOST=${VALUE}\n`);
    commit(d);
    git(d, 'mv', '.env', 'settings.txt');
    expect(await packet(d)).not.toContain(VALUE);
  });

  it.each([[[]], [[['diff.noprefix', 'true']]], [[['color.ui', 'always']]]])('omits a submodule .env shown inline, settings %j', async (extra) => {
    const sub = tmp('bh24-soldiff-sub-');
    git(sub, 'init', '-q');
    put(sub, '.env', 'DB_HOST=old\n');
    commit(sub);
    const d = repo();
    git(d, 'submodule', '--quiet', 'add', sub, 'sub');
    commit(d);
    git(d, 'config', 'diff.submodule', 'diff');
    for (const [k, v] of extra) git(d, 'config', k, v);
    put(d, 'sub/.env', `DB_HOST=${VALUE}\n`);
    git(path.join(d, 'sub'), 'commit', '-qam', 'x');
    expect(await packet(d)).not.toContain(VALUE);
  });

  it('omits a diff whose added line starts with an access key', async () => {
    const key = `AKIA${'QWERTYUIOPASDFGH'}`;
    const d = repo();
    commit(d);
    put(d, 'a.js', `${key}\n`);
    expect(await packet(d)).not.toContain(key);
  });

  it.each(['dev.env', 'config/env.local'])('treats %s as sensitive', (rel) => expect(sensitivePath(rel)).toBe(true));
});
