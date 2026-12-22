// @test-size light
// The closure audit tells the user to bind an unbound receipt and verify again; doing exactly that must work
// (observed live: the second record was dropped as a duplicate while the CLI printed "verified"). Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf } from '../trace/b25/_e-helpers.js';
import { gitRepo } from '../trace/b28/_p-helpers.js';
import { loadGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const REF = 'slow suite passed, see tasks/b1.output';
const start = async () => {
  const root = mkRoot(); gitRepo(root); fs.mkdirSync(path.join(root, 'test'), { recursive: true }); fs.writeFileSync(path.join(root, 'test/slow.js'), '1;\n');
  const cli = cliAs(root, 's1'); await cli('capture', 'implement the export feature in src/export.js'); await cli('verify', 'AC-1', 'receipt', REF);
  const check = () => closureCheck({ projectRoot: root, missionId: missionOf(root), sessionKey: 's1' });
  const evidence = async () => (await loadGraph({ projectRoot: root, missionId: missionOf(root) })).state.acs['AC-1'].evidence;
  expect((await check()).unverified[0]).toEqual({ id: 'R-1', reason: 'receipt-without-run-proof' });
  return { root, cli, check, evidence };
};

describe('binding a receipt that was first recorded without provenance', () => {
  it('the same receipt with --files is recorded and closes the requirement', async () => {
    const x = await start(); await x.cli('verify', 'AC-1', 'receipt', REF, '--files', 'test/slow.js');
    expect((await x.evidence()).at(-1).files).toEqual(['test/slow.js']); expect((await x.check()).verdict).toBe('closable');
  });
  it('the new binding still goes stale when the file changes', async () => {
    const x = await start(); await x.cli('verify', 'AC-1', 'receipt', REF, '--files', 'test/slow.js');
    fs.writeFileSync(path.join(x.root, 'test/slow.js'), '2;\n'); expect((await x.check()).verdict).toBe('not-closable');
  });
  it('a job id nobody recorded does not bind it', async () => {
    const x = await start(); await x.cli('verify', 'AC-1', 'receipt', REF, '--job', 'ghost');
    expect((await x.check()).unverified[0].reason).toBe('receipt-without-run-proof');
  });
  it('a plain or repeated bound replay is still credited once', async () => {
    const x = await start(); await x.cli('verify', 'AC-1', 'receipt', REF); expect(await x.evidence()).toHaveLength(1);
    for (let i = 0; i < 2; i += 1) await x.cli('verify', 'AC-1', 'receipt', REF, '--files', 'test/slow.js');
    expect(await x.evidence()).toHaveLength(2);
  });
});
