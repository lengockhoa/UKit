import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, run } from './_uiux.js';
import { stopped } from '../../template_project/.claude/ukit/uiux/uiux.mjs';
import { writeEvidence } from '../../template_project/.claude/ukit/uiux/evidence.mjs';
import { main as security } from '../../template_project/.claude/ukit/security/security.mjs';

const NEXT = JSON.stringify({ dependencies: { next: '15.0.0', react: '19.0.0' } });
const NO_BROWSER = { UKIT_UIUX_CHROME: '/nope/chrome' };
const BASE = '20260101000000-aaaa';
let p; afterEach(() => p?.cleanup());

describe('uiux helper', () => {
  it('inventory works in a project with a [userId] route folder', async () => {
    p = tmpProject({ 'package.json': NEXT, 'components/[userId]/page.tsx': 'export default function Page(){return <Button/>}', 'components/Button.tsx': 'export function Button(){return <button/>}' });
    const r = await run(p.root, ['inventory', '--json']);
    expect(r.code).toBe(0);
    expect(r.json.components.find((c) => c.name === 'Button').used).toBe(1);
    expect(r.json.components.find((c) => c.name === '[userId]').used).toBe(0);
  });

  it('a run that rendered nothing does not call the baseline findings fixed or the result clean', async () => {
    p = tmpProject({ 'package.json': NEXT });
    const finding = { id: 'h-1', kind: 'objective', severity: 'error', rule: 'horizontal-overflow', selector: 'main', viewport: 'desktop', detail: 'wide' };
    writeEvidence(p.root, BASE, { runId: BASE, viewports: [{ name: 'desktop' }], perViewport: [{ viewport: 'desktop' }], screenshots: [], findings: [finding], limitations: [] });
    const v = await run(p.root, ['verify', '--url', 'http://127.0.0.1:9/', '--viewports', 'desktop:1280x800', '--baseline', BASE, '--json'], NO_BROWSER);
    expect(v.code).toBe(2);
    expect(v.json.evidence.baseline).toMatchObject({ fixed: [], notChecked: [{ id: 'h-1' }] });
    const c = await run(p.root, ['critique', '--json']);
    expect(c.json.continue).toBe(false); expect(c.json.reason).toMatch(/did not check desktop/);
  });

  it('the same decision can be recorded for two scopes, and stays protected inside each', async () => {
    p = tmpProject({ 'package.json': NEXT }); await run(p.root, ['memory', 'init']);
    const decide = (scope, why) => run(p.root, ['memory', 'decide', '--text', 'Dense tables', '--why', why, '--scope', scope, '--status', 'approved', '--evidence', 'e.md']);
    expect((await decide('admin/**', 'ops')).code).toBe(0);
    expect((await decide('billing/**', 'accountants')).code).toBe(0);
    expect((await decide('billing/**', 'something else')).code).toBe(2);
    expect((await decide('admin/**', 'ops')).out).toMatch(/already recorded/);
    expect(fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8').match(/^- \[.*Dense tables/gm)).toHaveLength(2);
  });

  it('reads package.json and a --steps file saved with a UTF-8 byte order mark', async () => {
    p = tmpProject({ 'package.json': `﻿${NEXT}`, 'steps.json': '﻿[]' });
    expect((await run(p.root, ['context', '--json'])).json.framework).toBe('next');
    expect((await run(p.root, ['verify', '--url', 'http://127.0.0.1:9/', '--steps', 'steps.json'], NO_BROWSER)).code).toBe(2);
  });
});

describe('owner STOP is seen through the session id each host really exports', () => {
  it.each(['CLAUDE_CODE_SESSION_ID', 'CLAUDE_SESSION_ID', 'CODEX_SESSION_ID', 'CODEX_THREAD_ID', 'OMP_SESSION_ID', 'PI_SESSION_ID', 'UKIT_SESSION_ID'])('%s', async (key) => {
    p = tmpProject({ 'package.json': NEXT, '.ukit/storage/cache/route-state/s1.json': JSON.stringify({ sessionId: 's1', ownerControl: { kind: 'stop', sessionId: 's1' } }) });
    expect(await stopped(p.root, {}, { [key]: 's1' })).toBe(true);
    expect(await stopped(p.root, {}, { [key]: 's2' })).toBe(false);
    let out = '';
    const code = await security(['scan', '--offline'], { cwd: p.root, homeDir: p.root, env: { PATH: process.env.PATH, HOME: p.root, [key]: 's1' }, fetchImpl: async () => { throw new Error('no network'); }, stdout: (s) => { out += s; } });
    expect(code, out).toBe(3);
  });
});
