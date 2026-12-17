// @test-size small
// b29 lane D3 (ER row): the closure evaluator keeps an EXACT recovery or fallback condition for a
// material failure of the integrated validation and report — steering that revises a task makes the
// proof proven at the old revision stop counting (the drift report names the stale AC), a bare
// replay of the old proof is REFUSED with the typed reason instead of being silently reused, and
// the named recovery (re-EXECUTE the check now) records fresh proof at the current revision; and
// hash-bound file proof names the EXACT changed file in the report and releases again once the
// bytes match the recorded hash. Real mission CLI over a real master capture, journal and graph in
// a temp project. 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs } from '../b25/_e-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const PASSING = 'node -e "process.exit(0)"';
const close = async (cli) => {
  const r = await cli('close-check', '--json');
  return { code: r.code, out: r.out, rep: JSON.parse(r.out) };
};

describe('b29 D3: exact recovery condition for material failure of integrated validation and report', () => {
  it('[V5-17:240] a revised task keeps old proof from counting with the exact recovery named (bare replay refused, re-execution restores), and hash-bound file proof names the exact changed file and re-closes when the bytes match again', async () => {
    const root = mkRoot();
    const cli = cliAs(root, 's1');
    fs.writeFileSync(path.join(root, 'master.md'), 'Implement the CSV exporter in src/export.js.\n');
    expect((await cli('capture', '--master', 'master.md')).out).toContain('prompt captured');
    fs.writeFileSync(path.join(root, 'src-export.js'), 'module.exports = {};\n');
    expect((await cli('dispatch', 'start', 'd0', 'work the exporter', '--task', 'T-1')).code).toBe(0);
    expect((await cli('verify', 'AC-1', 'receipt', 'receipt: exporter review passed', '--files', 'src-export.js')).out).toContain('verified AC-1');
    let r = await close(cli);
    expect(r.rep.verdict).toBe('closable');
    // material failure of the integrated validation: the owner steering revises T-1, so the proof
    // recorded at revision 1 no longer counts — the drift report names exactly which AC went stale.
    const steer = await cli('capture', 'fix the CSV exporter in src/export.js');
    expect(steer.out).toContain('drift: stale-ac AC-1');
    r = await close(cli);
    expect(r.rep.verdict).toBe('not-closable');
    expect(r.rep.audit.find((x) => x.id === 'R-1').outcome).toBe('unverified');
    // the EXACT recovery condition for the revised task: a bare replay of the same old proof is
    // refused with the typed reason (the recorded revision is not reused), never accepted as-is.
    const bare = await cli('verify', 'AC-1', 'receipt', 'receipt: exporter review passed');
    expect(bare.code).toBe(1);
    expect(bare.out).toContain('refused AC-1 (replayed-stale-evidence)');
    r = await close(cli);
    expect(r.rep.audit.find((x) => x.id === 'R-1').outcome).toBe('unverified');
    // executing the named condition — re-run the check NOW: fresh proof at the CURRENT revision is
    // recorded and the requirement is satisfied again (the steering's own corrective requirement
    // stays honestly open until it has its own proof).
    expect((await cli('verify', 'AC-1', 'test', PASSING, '--run', '--files', 'src-export.js')).out).toContain('verified AC-1');
    r = await close(cli);
    expect(r.rep.stale).toHaveLength(0);
    expect(r.rep.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
    // fallback condition for hash-bound evidence: the bound file changes and the report names the
    // exact file whose recorded hash no longer matches.
    fs.writeFileSync(path.join(root, 'src-export.js'), 'module.exports = { v: 2 };\n');
    r = await close(cli);
    expect(r.rep.stale.map((x) => x.id)).toContain('R-1');
    expect(r.rep.items.join('\n')).toContain('R-1: stale evidence (src-export.js)');
    expect(r.rep.verdict).toBe('not-closable');
    // the bytes matching the recorded hash again release the same evidence — nothing stays stale.
    fs.writeFileSync(path.join(root, 'src-export.js'), 'module.exports = {};\n');
    r = await close(cli);
    expect(r.rep.stale).toHaveLength(0);
    expect(r.rep.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
  });
});
