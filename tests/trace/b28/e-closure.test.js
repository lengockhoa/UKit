// @test-size medium
// b28 lane E: the completion evaluator (close-check) and its gates over a real master capture, real evidence records and
// real files in a temp project. Proves: the closable/unverified baseline and the final audit links (V5-09:333), the
// release gates closing only on direct operation refs with applicability set by the ACCEPTED master scope (V5-10:354),
// clear status for what the evaluator cannot observe (unavailable evidence, incomplete source, redacted span; V5-10:217)
// and closing only on trustworthy evidence (hash-bound file proof goes stale on change; a standing owner STOP keeps the
// status stopped; V5-07:427). 4 cases.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, events, missionOf, writeJson } from '../b25/_e-helpers.js';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const PASSING = 'node -e "process.exit(0)"';
async function withMaster(masterText) {
  const root = mkRoot();
  const cli = cliAs(root, 's1');
  fs.writeFileSync(path.join(root, 'master.md'), masterText);
  expect((await cli('capture', '--master', 'master.md')).out).toContain('prompt captured');
  return { root, cli, mid: missionOf(root) };
}
const close = async (c, ...extra) => {
  const r = await c.cli('close-check', '--json', ...extra);
  return { code: r.code, out: r.out, rep: JSON.parse(r.out) };
};

describe('b28 E: completion evaluator baseline and final audit links', () => {
  it('[e-09-333] close-check matches the evaluator baseline: unverified requirements named with results [], verified ones linked to their exact evidence ref, and --close only after everything verifies', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\nAlso add the import dialog in src/import.js.\n');
    // a live goal so --close has something to close (its dispatch already ended)
    expect((await c.cli('dispatch', 'start', 'd0', 'implement the export feature')).code).toBe(0);
    expect((await c.cli('dispatch', 'end', 'd0', 'completed')).out).toContain('dispatch d0 completed');
    // baseline: two requirements, none verified, each audit row explicitly unverified with NO invented results
    let r = await close(c);
    expect(r.code).toBe(1);
    expect(r.rep).toMatchObject({ verdict: 'not-closable', status: 'unverified', requirements: { total: 2, satisfied: 0 } });
    expect(r.rep.unverified.map((x) => `${x.id}:${x.reason}`)).toEqual(['R-1:unverified-ac', 'R-2:unverified-ac']);
    expect(r.rep.audit).toHaveLength(2);
    for (const row of r.rep.audit) expect(row).toMatchObject({ outcome: 'unverified', results: [] });
    // no release scope is applicable: the accepted master asks for development only
    expect(r.rep.release).toBeUndefined();
    // verify R-1's AC: the audit row links the requirement to its exact verified result
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    r = await close(c);
    expect(r.rep.requirements).toMatchObject({ total: 2, satisfied: 1 });
    const row1 = r.rep.audit.find((x) => x.id === 'R-1');
    expect(row1.outcome).toBe('satisfied');
    expect(row1.results[0]).toMatchObject({ acId: 'AC-1', kind: 'test', ref: PASSING });
    expect(r.rep.audit.find((x) => x.id === 'R-2').outcome).toBe('unverified');
    // the second verification makes the mission closable and --close closes the goal
    expect((await c.cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    r = await close(c, '--close');
    expect(r.code).toBe(0);
    expect(r.rep).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 } });
    expect(r.rep.goalClosed).toBe(true);
    expect(goalStatus(c.root, c.mid, 's1')).toBeNull();
    expect(events(c.root, 'goal.close')).toHaveLength(1);
  });
});

describe('b28 E: release outcomes close on direct operation refs, scoped by the accepted master', () => {
  it('[e-10-354] the publish requirement from the master opens exactly the missing release gates in order; each closes only on its direct operation record, and the dev outcome closes on its verify ref', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\nThen publish the package to npm.\n');
    expect((await c.cli('plan', 'set', writeJson(c.root, 'plan.json', { objective: 'export + publish', milestones: [{ id: 'M1', title: 'ship' }] }))).code).toBe(0);
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run')).out).toContain('verified AC-1');
    expect((await c.cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    // the dev outcome closes with the operation ref; the release outcome stays open with its exact gate code
    let r = await close(c);
    expect(r.rep.audit.find((x) => x.id === 'R-1').outcome).toBe('satisfied');
    expect(r.rep.release).toMatchObject({ code: 'release-receipt-missing' });
    expect(r.rep.items.join('\n')).toContain('release-receipt-missing:');
    // an unreceipted intent is named: reconcile it before any retry
    expect((await c.cli('plan', 'intent', 'pub1', 'npm publish')).out).toContain('intent pub1 recorded');
    r = await close(c);
    expect(r.rep.release).toMatchObject({ code: 'release-receipt-missing' });
    expect(r.rep.items.join('\n')).toContain('publish intent pub1 is unreceipted');
    // the receipt alone is package proof only: registry proof is still missing
    expect((await c.cli('plan', 'receipt', 'pub1', 'success')).out).toContain('receipt pub1 success');
    r = await close(c);
    expect(r.rep.release).toMatchObject({ code: 'release-registry-proof-missing' });
    expect(r.rep.items.join('\n')).toContain('record registry proof');
    // registry + consumer proof recorded via recordRelease close the last gate
    expect((await c.cli('plan', 'release', '1.2.3', 'latest', '--verified-ref', 'npm view @demo/pkg version', '--consumer-ref', 'ukit update log')).out).toContain('release 1.2.3 recorded');
    r = await close(c);
    expect(r.rep.release).toBeUndefined();
    expect(r.rep.verdict).toBe('closable');
    const row2 = r.rep.audit.find((x) => x.id === 'R-2');
    expect(row2.outcome).toBe('satisfied');
    expect(row2.results.map((x) => x.acId)).toContain('AC-2');
  });
});

describe('b28 E: clear status for what the evaluator cannot observe', () => {
  it('[e-10-217] an UNKNOWN/unavailable run is refused as evidence and stays explicitly unverified; an unreadable source original and a redacted span are refused with their exact reason', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\nImplement the S3 uploader in src/uploader.js using [REDACTED:demo] as the credential.\n');
    // unavailable result: no evidence at all, refused with the graph reason and recorded as a rejection
    const un = await c.cli('verify', 'AC-1', 'test', 'UNKNOWN: gateway unavailable');
    expect(un.code).toBe(1);
    expect(un.out).toContain('refused AC-1');
    expect(un.out).toContain('unavailable-evidence');
    // the refusal is the graph's own verdict (lastRejection), not an evidence record: nothing was credited
    let r = await close(c);
    const audit1 = r.rep.audit.find((x) => x.outcome === 'unverified' && x.id === 'R-1');
    expect(audit1).toMatchObject({ outcome: 'unverified', results: [] });
    // the redacted span in the accepted source keeps its requirement refused with the exact reason
    // (the refusal is evaluated once the requirement carries an evidence attempt)
    expect((await c.cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    r = await close(c);
    expect(r.rep.refused.some((x) => x.reason === 'redacted-span')).toBe(true);
    expect(r.rep.status).toBe('refused');
    // failure injection: the stored original of a long master becomes unreadable -> its requirements are refused
    const long = `${'filler line for the long master body\n'.repeat(1200)}Implement the web dashboard in src/dashboard.js.\n`;
    fs.writeFileSync(path.join(c.root, 'long.md'), long);
    expect((await c.cli('capture', '--master', 'long.md')).out).toContain('prompt captured');
    expect((await c.cli('verify', 'AC-3', 'test', PASSING, '--run')).out).toContain('verified AC-3');
    r = await close(c);
    const longReq = r.rep.audit.find((x) => x.id === 'R-3');
    expect(longReq.outcome).toBe('satisfied');
    const side = path.join(c.root, '.ukit', 'storage', 'mission', c.mid, 'prompts');
    const sideFile = fs.readdirSync(side).find((f) => f.endsWith('.txt'));
    expect(sideFile).toBeTruthy();
    fs.unlinkSync(path.join(side, sideFile));
    r = await close(c);
    expect(r.rep.refused).toEqual(expect.arrayContaining([expect.objectContaining({ reason: 'source-prompt-incomplete' })]));
    expect(r.rep.items.join('\n')).toContain('source-prompt-incomplete');
    expect(r.rep.status).toBe('refused');
  });
});

describe('b28 E: close only on trustworthy evidence', () => {
  it('[e-07-427] hash-bound file evidence closes, stops closing when the file changes (the exact file is named), and a standing owner STOP keeps the mission stopped', async () => {
    const c = await withMaster('Implement the CSV exporter in src/export.js.\nAlso add the import dialog in src/import.js.\n');
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = {};\n');
    expect((await c.cli('verify', 'AC-1', 'test', PASSING, '--run', '--files', 'src-export.js')).out).toContain('verified AC-1');
    expect((await c.cli('verify', 'AC-2', 'test', PASSING, '--run')).out).toContain('verified AC-2');
    let r = await close(c);
    expect(r.rep.verdict).toBe('closable');
    // the bound file changes: the proof is no longer trustworthy and the exact file is named
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = { v: 2 };\n');
    r = await close(c);
    expect(r.rep.stale.map((x) => x.id)).toContain('R-1');
    expect(r.rep.items.join('\n')).toContain('R-1: stale evidence (src-export.js)');
    expect(r.rep.verdict).toBe('not-closable');
    // restore the file content: the same evidence is trustworthy again (hash matches)
    fs.writeFileSync(path.join(c.root, 'src-export.js'), 'module.exports = {};\n');
    r = await close(c);
    expect(r.rep.stale).toHaveLength(0);
    // a real owner STOP stands above the verified evidence: status stopped, never closable
    expect((await c.cli('capture', 'stop')).out).toContain('[owner STOP] state saved');
    r = await close(c);
    expect(r.rep.ownerStop.promptId).toMatch(/^P-\d+$/);
    expect(r.rep.items.join('\n')).toMatch(/standing owner STOP \(P-\d+\)/);
    expect(r.rep.status).toBe('stopped');
    expect(r.rep.verdict).toBe('not-closable');
  });
});
