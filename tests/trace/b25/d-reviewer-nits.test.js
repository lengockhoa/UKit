// @test-size small
// b25 lane D reviewer nits from 5.2.68: samePath resolves the on-disk case of an existing path, and the verify.run journal
// record redacts an inline secret-like token in the invocation. 2 cases, real runtime module + real CLI in-process.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from '../../mission/_wp3-helpers.js';
import { samePath } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const tmps = [];
afterEach(() => { cleanRoots(); process.exitCode = 0; while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });

describe('b25 lane D reviewer nits', () => {
  it('[b25-nit-samepath] two spellings of one existing path differing only by letter case compare by the on-disk path', () => {
    const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'b25-sp-')));
    tmps.push(base);
    const dir = path.join(base, 'MixedCase');
    fs.mkdirSync(dir);
    const flipped = path.join(base, 'mixedcase');
    // On a case-insensitive volume (default macOS/Windows) the flipped spelling names the same directory.
    expect(samePath(dir, flipped)).toBe(fs.existsSync(flipped));
    expect(samePath(dir, dir)).toBe(true);
    expect(samePath(dir, path.join(base, 'Other'))).toBe(false);
  });

  it('[b25-nit-invocation] an inline secret-like token in the verify --run command is redacted in the verify.run journal record', async () => {
    const c = await setup();
    await feed(c, 'Add pagination to the audit table.');
    const secret = 'sk_live_9f8e7d6c5b4a3210zz';
    const lines = [];
    const cmd = `node -e "process.exit(0)" token=${secret}`;
    await runMission({ projectRoot: c.projectRoot, argv: ['verify', 'all', 'test', cmd, '--run'], log: (l) => lines.push(l), sessionKey: c.sessionKey });
    const runs = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run');
    expect(runs).toHaveLength(1);
    expect(runs[0].data.invocation).not.toContain(secret);
    expect(runs[0].data.invocation).toContain('[REDACTED:');
    expect(JSON.stringify(runs[0])).not.toContain(secret);
  });
});
