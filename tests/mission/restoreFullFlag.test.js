import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { runMission } from '../../src/cli/commands/mission.js';

// Codex has no hooks: after a context reset in the same conversation `mission restore` must be able to
// print the whole state again (`--full`), not only the "context unchanged" pointer. Category: unit (1 case).
afterEach(cleanRoots);
const cli = async (root, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: root, argv, log: (l) => lines.push(l), sessionKey: 'codex' }); return lines.join('\n'); };

describe('mission restore --full', () => {
  it('a repeat restore is the short pointer, --full prints the whole state again', async () => {
    const c = await setup('codex');
    await feed(c, 'Add a CSV export to reports; do not touch billing');
    const first = await cli(c.projectRoot, 'restore');
    expect(first).not.toMatch(/context unchanged/);
    expect(await cli(c.projectRoot, 'restore')).toMatch(/context unchanged since last restore/);
    const full = await cli(c.projectRoot, 'restore', '--full');
    expect(full).not.toMatch(/context unchanged/);
    expect(full).toContain('CSV export');
  });
});
