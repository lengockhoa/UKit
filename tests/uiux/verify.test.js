import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmpProject, run, chromiumPath, serveFixtures } from './_uiux.js';
import { authorizeTarget, parseViewports } from '../../template_project/.claude/ukit/uiux/verify.mjs';
import { recordReview, critiquePlan } from '../../template_project/.claude/ukit/uiux/review.mjs';
import { writeEvidence, readEvidence } from '../../template_project/.claude/ukit/uiux/evidence.mjs';

const chromium = chromiumPath();
let p; afterEach(() => p?.cleanup());

describe('target authorization', () => {
  it.each(['http://localhost:3000/', 'http://127.0.0.1:1/x', 'http://[::1]:8080/'])('allows %s', (u) => expect(authorizeTarget(u, { root: '/tmp' }).ok).toBe(true));
  it.each(['https://example.com/', 'http://192.168.1.5/', 'ftp://localhost/', 'javascript:alert(1)', 'not a url'])('refuses %s', (u) => expect(authorizeTarget(u, { root: '/tmp' }).ok).toBe(false));
  it('allow-host opts in explicitly', () => { expect(authorizeTarget('https://staging.example.com/', { root: '/tmp', allowHosts: ['staging.example.com'] }).ok).toBe(true); });
  it('file:// only inside the project root', () => {
    p = tmpProject({ 'a.html': '<html/>' });
    expect(authorizeTarget(`file://${p.root}/a.html`, { root: p.root }).ok).toBe(true);
    expect(authorizeTarget('file:///etc/hosts', { root: p.root }).ok).toBe(false);
    expect(authorizeTarget(`file://${p.root}/missing.html`, { root: p.root }).ok).toBe(false);
  });
  it('CLI exits 4 for an external host and writes no evidence', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const r = await run(p.root, ['verify', '--url', 'https://example.com/', '--json']);
    expect(r.code).toBe(4); expect(r.json.error).toMatch(/not allowed/);
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/uiux/evidence'))).toBe(false);
  });
  it('parseViewports: custom, named, bounds', () => {
    expect(parseViewports('320x568,tv:1920x1080')).toEqual([{ name: '320x568', width: 320, height: 568 }, { name: 'tv', width: 1920, height: 1080 }]);
    expect(parseViewports('abc').error).toBeTruthy(); expect(parseViewports('1x1,'.repeat(7)).error).toBeTruthy();
  });
});

describe('capabilities when chromium is missing', () => {
  it('env pointing to nothing: exit 2, limitation, evidence still written, no crash', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const env = { UKIT_UIUX_CHROME: '/nonexistent/chrome', PATH: '/nonexistent', PLAYWRIGHT_BROWSERS_PATH: '/nonexistent', HOME: p.root, LOCALAPPDATA: p.root };
    const cap = await run(p.root, ['capabilities', '--json'], env);
    expect(cap.json.limitations.join(' ')).toMatch(/UKIT_UIUX_CHROME/);
    const r = await run(p.root, ['verify', '--url', 'http://127.0.0.1:1/', '--json'], env);
    expect(r.code).toBe(2); expect(r.json.evidence.screenshots).toEqual([]); expect(r.json.evidence.limitations.join(' ')).toMatch(/UKIT_UIUX_CHROME/);
    expect(r.json.evidence.visualInspection.status).toBe('pending-model');
  });
  it('found executable that cannot launch is a distinct limitation', async () => {
    p = tmpProject({ 'package.json': '{}', 'fake-chrome': '#!/bin/sh\nexit 1\n' });
    fs.chmodSync(path.join(p.root, 'fake-chrome'), 0o755);
    const r = await run(p.root, ['verify', '--url', 'http://127.0.0.1:1/', '--json'], { UKIT_UIUX_CHROME: path.join(p.root, 'fake-chrome') });
    if (typeof WebSocket === 'function') { expect(r.code).toBe(2); expect(r.json.evidence.limitations.join(' ')).toMatch(/found executable but launch failed/); }
  });
});

describe.skipIf(!chromium)('real browser run', () => {
  let srv; let before;
  beforeAll(async () => { srv = await serveFixtures(); });
  afterAll(async () => { await srv.close(); });

  it('poor.html: objective findings, PNG screenshots, browser process gone', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const r = await run(p.root, ['verify', '--url', `${srv.url}/poor.html`, '--label', 'poor', '--json']);
    const ev = r.json.evidence; const rules = (vp) => ev.findings.filter((f) => f.viewport === vp).map((f) => f.rule);
    expect(r.code).toBe(0); expect(ev.screenshots).toHaveLength(3);
    for (const rule of ['horizontal-overflow', 'control-name', 'low-contrast', 'image-alt', 'form-label', 'clipped-text', 'missing-lang', 'heading-order']) expect(rules('desktop')).toContain(rule);
    expect(rules('desktop')).not.toContain('touch-target-size'); expect(rules('mobile')).toContain('touch-target-size');
    expect(ev.findings.some((f) => f.rule === 'clipped-text' && /srcap/.test(f.selector || ''))).toBe(false); // sr-only is not a defect
    expect(ev.findings.every((f) => f.kind === 'objective' && f.id)).toBe(true);
    expect(ev.console.some((c) => /deliberate console error/.test(c.text))).toBe(true);
    for (const s of ev.screenshots) { const b = fs.readFileSync(path.join(p.root, s.path)); expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]); expect(s.sha256).toMatch(/^[0-9a-f]{64}$/); expect(s.bytes).toBe(b.length); }
    expect(ev.visualInspection).toEqual({ status: 'pending-model', reviewedBy: null, reviewed: [] });
    expect(readEvidence(p.root, r.json.runId).runId).toBe(r.json.runId);
    const ps = spawnSync('ps', ['-p', String(ev.browser.pid)], { encoding: 'utf8' });
    expect(ps.status).not.toBe(0);
    expect(fs.existsSync(ev.browser.profile)).toBe(false);
  }, 60000);

  it('baseline comparison after a fix, dark theme + reduced motion accepted', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const a = await run(p.root, ['verify', '--url', `${srv.url}/poor.html`, '--viewports', '800x600', '--json']);
    const b = await run(p.root, ['verify', '--url', `${srv.url}/form.html`, '--viewports', '800x600', '--theme', 'dark', '--reduced-motion', '--baseline', a.json.runId, '--json']);
    const cmp = b.json.evidence.baseline;
    expect(cmp.fixed.length).toBeGreaterThan(0); expect(cmp.screenshots[0].status).toBe('changed');
    expect(b.json.evidence.theme).toBe('dark'); expect(b.json.evidence.findings.filter((f) => f.severity === 'error')).toEqual([]);
  }, 60000);

  it('keyboard + steps on a form: submit shows success, focus returns', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const steps = [{ action: 'type', selector: '#name', text: 'Ada' }, { action: 'click', selector: '#go' }, { action: 'expect', selector: '#ok', text: 'Thanks' }, { action: 'screenshot', label: 'success' }, { action: 'expect', selector: '#nope' }];
    fs.writeFileSync(path.join(p.root, 'steps.json'), JSON.stringify(steps));
    const r = await run(p.root, ['verify', '--url', `${srv.url}/form.html`, '--viewports', 'desktop:1000x700', '--keyboard=6', '--steps', 'steps.json', '--json']);
    const ev = r.json.evidence;
    expect(ev.keyboard.steps.some((s) => s.id === 'name')).toBe(true); expect(ev.keyboard.steps.some((s) => s.tag === 'button' && s.focusIndicator)).toBe(true);
    expect(ev.steps.map((s) => s.ok)).toEqual([true, true, true, true, false]);
    expect(ev.steps[1].active).toBe('#name');
    expect(ev.screenshots.some((s) => /success/.test(s.path))).toBe(true);
    expect(ev.findings.filter((f) => f.rule === 'step-failed')).toHaveLength(1);
  }, 60000);

  it('file:// page with a linked :focus-visible sheet: no focus-style-missing false positive', async () => {
    p = tmpProject({ 'package.json': '{}', 'f.css': ':focus-visible{outline:2px solid #000}', 'f.html': '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="f.css"><title>f</title></head><body><button>Go</button></body></html>' });
    const r = await run(p.root, ['verify', '--url', `file://${p.root}/f.html`, '--viewports', '800x600', '--json']);
    expect(r.code).toBe(0); expect(r.json.evidence.findings.map((f) => f.rule)).not.toContain('focus-style-missing');
  }, 60000);

  it('redirect to a non-allowed origin aborts the run (exit 4)', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const r = await run(p.root, ['verify', '--url', `${srv.url}/redirect`, '--viewports', '800x600', '--json']);
    expect(r.code).toBe(4); expect(r.json.evidence.aborted).toBe('redirect-to-disallowed-origin'); expect(r.json.evidence.screenshots).toEqual([]);
  }, 60000);
});

describe('review ledger + critique', () => {
  const seed = (root, runId, findings, shots = ['a.png']) => {
    fs.mkdirSync(path.join(root, `.ukit/storage/uiux/evidence/${runId}`), { recursive: true });
    for (const s of shots) fs.writeFileSync(path.join(root, `.ukit/storage/uiux/evidence/${runId}`, s), 'png');
    writeEvidence(root, runId, { runId, screenshots: shots.map((s) => ({ path: `.ukit/storage/uiux/evidence/${runId}/${s}`, viewport: 'desktop', sha256: 'x', bytes: 3 })), findings, limitations: [], visualInspection: { status: 'pending-model', reviewedBy: null, reviewed: [] } });
  };
  const F = (rule, sel = 'a', sev = 'error', kind = 'objective') => ({ id: `${rule}-${sel}`, kind, severity: sev, rule, selector: sel, viewport: 'desktop', detail: 'x' });

  it('refuses unknown screenshot and missing reviewer; stays pending', () => {
    p = tmpProject({}); seed(p.root, 'r1', []);
    expect(recordReview(p.root, 'r1', { reviewer: 'host', screenshots: ['/etc/passwd'] }).ok).toBe(false);
    expect(recordReview(p.root, 'r1', { reviewer: 'host', screenshots: ['nope.png'] }).ok).toBe(false);
    expect(recordReview(p.root, 'r1', { screenshots: ['a.png'] }).ok).toBe(false);
    expect(recordReview(p.root, 'missing', { reviewer: 'h', screenshots: ['a.png'] }).ok).toBe(false);
    expect(readEvidence(p.root, 'r1').visualInspection.status).toBe('pending-model');
  });
  it('records a review by basename, adds subjective findings, marks reviewed', () => {
    p = tmpProject({}); seed(p.root, 'r1', []);
    const r = recordReview(p.root, 'r1', { reviewer: 'claude-opus', screenshots: ['a.png'], verdict: 'ok', findings: [{ kind: 'subjective', detail: 'hierarchy weak' }] });
    expect(r).toMatchObject({ ok: true, status: 'reviewed', allScreenshotsReviewed: true });
    const ev = readEvidence(p.root, 'r1'); expect(ev.visualInspection).toMatchObject({ status: 'reviewed', reviewedBy: 'claude-opus' }); expect(ev.findings[0].kind).toBe('subjective');
  });
  it('partial review reports not all screenshots reviewed', () => {
    p = tmpProject({}); seed(p.root, 'r1', [], ['a.png', 'b.png']);
    expect(recordReview(p.root, 'r1', { reviewer: 'h', screenshots: ['a.png'] }).allScreenshotsReviewed).toBe(false);
  });
  it('critique: continue on first cycle with open errors; stop at cap', () => {
    p = tmpProject({}); seed(p.root, 'r1', [F('x'), F('y')]);
    expect(critiquePlan(p.root, { depth: 'standard', runs: ['r1'] })).toMatchObject({ cycle: 1, maxCycles: 2, continue: true });
    expect(critiquePlan(p.root, { depth: 'light', runs: ['r1'] }).continue).toBe(false);
  });
  it('critique: stops on unchanged objective set; continues when reduced; subjective never blocks', () => {
    p = tmpProject({}); seed(p.root, 'r1', [F('x'), F('y')]); seed(p.root, 'r2', [F('x'), F('y')]); seed(p.root, 'r3', [F('x')]);
    const same = critiquePlan(p.root, { depth: 'deep', runs: ['r1', 'r2'] }); expect(same.continue).toBe(false); expect(same.reason).toMatch(/no material improvement/);
    const less = critiquePlan(p.root, { depth: 'deep', runs: ['r1', 'r3'] }); expect(less).toMatchObject({ continue: true });
    seed(p.root, 'r4', [F('s', 'z', 'warn', 'subjective')]);
    expect(critiquePlan(p.root, { depth: 'deep', runs: ['r4'] }).continue).toBe(false);
    expect(critiquePlan(p.root, { depth: 'deep', runs: ['r1', 'r2', 'r3'] }).reason).toMatch(/cap/);
  });
  it('critique with no runs does not continue', () => { p = tmpProject({}); expect(critiquePlan(p.root, { runs: [] }).continue).toBe(false); });
});
