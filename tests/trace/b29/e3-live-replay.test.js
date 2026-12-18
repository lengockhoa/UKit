// @test-size small
// b29 lane E3 CP row V5-10:411 — the reported verification of a claimed requirement is distinguished between a LIVE
// observation (`verify AC-n test <cmd> --run`: the command is executed here, the record carries the observed exit
// code) and a CONTROLLED REPLAY (a passing receipt recorded in a session execution ledger: accepted via the
// `ledger:<name>` source, never via 'run'), and a claim only matches the ACTUAL verification record: a stale replay
// (predating the current HEAD) is refused, a failing live run records `failed` and is never acceptance evidence.
// Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { mkRoot, cleanRoots, cliAs, events, missionOf } from '../b25/_e-helpers.js';
import { gitRepo } from '../b28/_p-helpers.js';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'implement the export feature in src/export.js. Also add the import dialog in src/import.js';
const PASSING = 'node -e "process.exit(0)"';
const LEDGER_DIR = (root) => path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');

function writeLedgerReceipt(root, name, command, ts) {
  fs.mkdirSync(LEDGER_DIR(root), { recursive: true });
  fs.writeFileSync(path.join(LEDGER_DIR(root), `${name}.json`), JSON.stringify({
    sessionId: name,
    receipts: [{ kind: 'verification', success: true, exitCode: 0, ts, command }],
  }));
}

describe('b29 E3 CP: claimed requirement vs actual verification record, live vs replay', () => {
  it('[e3-10-411] a live --run records the observed result, a recorded ledger receipt replays via its own source, a stale replay is refused, and a failing run is never acceptance evidence', async () => {
    const root = mkRoot();
    gitRepo(root);
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const mid = missionOf(root);

    // LIVE: the command is executed now; the record carries the real observed terminal result
    expect((await cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    const live = events(root, 'verify.run').find((e) => e.data.target === 'AC-1');
    expect(live.data.observed).toMatchObject({ exitCode: 0, timedOut: false });
    let g = await loadGraph({ projectRoot: root, missionId: mid });
    expect(g.state.acs['AC-1'].evidence[0]).toMatchObject({ status: 'passed', runBound: { exitCode: 0, via: 'run' } });

    // CONTROLLED REPLAY: a passing receipt in a real session execution ledger is accepted through its own source
    writeLedgerReceipt(root, 'sess-e3', PASSING, Date.now());
    expect((await cli('verify', 'AC-2', 'test', PASSING)).out).toContain('verified AC-2');
    g = await loadGraph({ projectRoot: root, missionId: mid });
    const replay = g.state.acs['AC-2'].evidence[0];
    expect(replay.runBound.via).not.toBe('run'); // distinguished from the live observation
    expect(replay.runBound.via).toMatch(/^ledger:sess-e3/);
    expect(replay).toMatchObject({ status: 'passed' });

    // the replay only proves the CURRENT candidate: a receipt predating HEAD is refused
    const oldCmd = 'node stale-spec.test.js';
    writeLedgerReceipt(root, 'sess-stale', oldCmd, 1000);
    const stale = await cli('verify', 'AC-1', 'test', oldCmd);
    expect(stale.code).toBe(1);
    expect(stale.out).toContain('no passing run');

    // a claimed requirement that its actual record contradicts: the failing live run records `failed` and verifies nothing
    const failed = await cli('verify', 'AC-2', 'test', 'node -e "process.exit(2)"', '--run');
    expect(failed.code).toBe(1);
    expect(failed.out).toContain('exited 2');
    expect(failed.out).toContain('no evidence recorded (the failed run is logged)');
    const failRec = events(root, 'verify.run').filter((e) => e.data.target === 'AC-2').at(-1);
    expect(failRec.data).toMatchObject({ status: 'failed', observed: { exitCode: 2 }, expected: [{ ac: 'AC-2' }] });
    g = await loadGraph({ projectRoot: root, missionId: mid });
    expect(g.state.acs['AC-2'].status).toBe('verified'); // the earlier real evidence stands; the failed run adds none
    expect(g.state.acs['AC-2'].evidence).toHaveLength(1);
  });
});
