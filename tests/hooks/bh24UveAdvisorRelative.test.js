// @test-size small
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildAdvisorContext } from '../../template_project/.claude/ukit/runtime/sol-advisor.mjs';

let top;
afterEach(() => { if (top) fs.rmSync(top, { recursive: true, force: true }); top = undefined; });

describe('advisor packet under diff.relative', () => {
  it('keeps a changed secret file of a subfolder project out of the packet', async () => {
    top = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-adv-rel-'));
    const git = (...a) => execFileSync('git', ['-C', top, ...a], { encoding: 'utf8' });
    const put = (file, content) => { fs.mkdirSync(path.dirname(path.join(top, file)), { recursive: true }); fs.writeFileSync(path.join(top, file), content); };
    git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'a'); git('config', 'diff.relative', 'true');
    put('pkg/.env', 'DB_HOST=old\n'); put('pkg/a.js', '1\n'); git('add', '-A', '-f'); git('commit', '-qm', 'i');
    put('pkg/.env', 'DB_HOST=internal-marker-value\n'); put('pkg/a.js', '2\n');

    const packet = await buildAdvisorContext({ projectRoot: path.join(top, 'pkg'), sessionId: 's1', stage: 'review', question: 'q', ledger: {} });

    expect(JSON.stringify(packet)).not.toContain('internal-marker-value');
  });
});
