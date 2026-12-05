import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, run } from './_uiux.js';
import { writeEvidence, readEvidence } from '../../template_project/.claude/ukit/uiux/evidence.mjs';

let p; afterEach(() => p?.cleanup());
const seed = (root) => {
  const d = `.ukit/storage/uiux/evidence/r1`; fs.mkdirSync(path.join(root, d), { recursive: true }); fs.writeFileSync(path.join(root, d, 'a.png'), 'png');
  writeEvidence(root, 'r1', { runId: 'r1', screenshots: [{ path: `${d}/a.png`, viewport: 'desktop', sha256: 'x', bytes: 3 }], findings: [], limitations: [], visualInspection: { status: 'pending-model', reviewedBy: null, reviewed: [] } });
};
const rec = (root, file) => run(root, ['review', 'record', '--run', 'r1', '--reviewer', 'claude-opus', '--screenshots', 'a.png', '--perspectives', file, '--json']);

describe('review record --perspectives', () => {
  it('stores perspectives in the review record', async () => {
    p = tmpProject({ 'p.json': JSON.stringify({ firstImpression: 'calm', hierarchy: 'clear', performance: 'ok' }) }); seed(p.root);
    const r = await rec(p.root, 'p.json'); expect(r.code).toBe(0);
    expect(readEvidence(p.root, 'r1').visualInspection.perspectives).toEqual({ firstImpression: 'calm', hierarchy: 'clear', performance: 'ok' });
  });
  it('unknown key exits 4 and records nothing', async () => {
    p = tmpProject({ 'p.json': JSON.stringify({ vibes: 'x' }) }); seed(p.root);
    const r = await rec(p.root, 'p.json'); expect(r.code).toBe(4); expect(r.json.error).toMatch(/unknown perspective key/);
    expect(readEvidence(p.root, 'r1').visualInspection.status).toBe('pending-model');
  });
  it('non-string value and non-object file exit 4', async () => {
    p = tmpProject({ 'a.json': JSON.stringify({ color: 3 }), 'b.json': '[]' }); seed(p.root);
    expect((await rec(p.root, 'a.json')).code).toBe(4); expect((await rec(p.root, 'b.json')).code).toBe(4);
  });
  it('still requires an existing named screenshot', async () => {
    p = tmpProject({ 'p.json': JSON.stringify({ color: 'ok' }) }); seed(p.root);
    const r = await run(p.root, ['review', 'record', '--run', 'r1', '--reviewer', 'h', '--screenshots', 'ghost.png', '--perspectives', 'p.json']);
    expect(r.code).toBe(4);
  });
});
