import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject, run } from './_uiux.js';
import { detectUiTask } from '../../template_project/.claude/ukit/uiux/detect.mjs';
import { routeDesign } from '../../template_project/.claude/ukit/uiux/route.mjs';
import { researchStatus, skeleton } from '../../template_project/.claude/ukit/uiux/memory.mjs';

let p; afterEach(() => p?.cleanup());
const r = (prompt, ctx = {}) => routeDesign(detectUiTask({ prompt }), { prompt, ...ctx });
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
const add = (root, extra = []) => run(root, ['memory', 'research', 'add', '--topic', 'Data table patterns', '--sources', 'https://a.example/x,https://b.example/y', '--date', ago(10), '--summary', 'sticky toolbar wins', ...extra, '--json']);

describe('design brief skeleton', () => {
  it('has the Design brief section with all fields and unknown markers', () => {
    const s = skeleton({});
    expect(s).toContain('## Design brief');
    for (const f of ['Product purpose', 'Target users', 'Key workflows', 'Brand/identity', 'Palette source', 'Typography', 'Density', 'Themes', 'Preserve', 'Refine', 'Constraints']) expect(s).toContain(`- ${f}:`);
    expect(s).toContain('_unknown — confirm from evidence_');
  });
  it('prefills Palette source from detected token files', () => {
    expect(skeleton({ tokenFiles: ['src/tokens.css'] })).toMatch(/Palette source: `src\/tokens\.css`/);
  });
});

describe('memory research add/show', () => {
  it('creates memory when missing, appends under Research log, default verdict candidate', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const a = await add(p.root); expect(a.code).toBe(0);
    const text = fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8');
    expect(text).toMatch(/## Research log[\s\S]*Data table patterns — sources: https:\/\/a\.example\/x, https:\/\/b\.example\/y — verdict: candidate/);
    expect(text).not.toMatch(/Decisions log[\s\S]*Data table patterns[\s\S]*## Research log/);
  });
  it('adds the section to an existing memory file that lacks it, without touching other content', async () => {
    p = tmpProject({ 'package.json': '{}', 'DESIGN.md': '# D\n\n## Decisions log\n- [2026-01-01] keep Inter — why: brand — status: approved\n' });
    expect((await add(p.root)).code).toBe(0);
    const text = fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8');
    expect(text.startsWith('# D\n\n## Decisions log\n- [2026-01-01] keep Inter')).toBe(true); expect(text).toContain('## Research log');
  });
  it.each([['--date', '2026-13-45'], ['--date', 'yesterday'], ['--verdict', 'maybe']])('invalid %s %s exits 4', async (k, v) => {
    p = tmpProject({ 'package.json': '{}' });
    const args = ['memory', 'research', 'add', '--topic', 't', '--date', ago(1), '--summary', 's']; const i = args.indexOf(k); if (i >= 0) args[i + 1] = v; else args.push(k, v);
    expect((await run(p.root, args)).code).toBe(4);
  });
  it('show lists age and flags stale > 180 days; topic filter is case-insensitive', async () => {
    p = tmpProject({ 'package.json': '{}' });
    await add(p.root);
    await run(p.root, ['memory', 'research', 'add', '--topic', 'Old Palette Study', '--date', ago(200), '--summary', 'x', '--verdict', 'adopted']);
    const all = await run(p.root, ['memory', 'research', 'show', '--json']);
    expect(all.json.entries).toHaveLength(2);
    const old = all.json.entries.find((e) => /Old/.test(e.topic)); expect(old.stale).toBe(true); expect(old.ageDays).toBeGreaterThanOrEqual(200);
    expect(all.json.entries.find((e) => /Data/.test(e.topic)).stale).toBe(false);
    const f = await run(p.root, ['memory', 'research', 'show', '--topic', 'PALETTE', '--json']); expect(f.json.entries.map((e) => e.topic)).toEqual(['Old Palette Study']);
  });
  it('never promotes into decisions', async () => {
    p = tmpProject({ 'package.json': '{}' }); await add(p.root, ['--verdict', 'adopted']);
    const text = fs.readFileSync(path.join(p.root, 'DESIGN.md'), 'utf8'); const dec = text.split('## Decisions log')[1].split('## Research log')[0];
    expect(dec).not.toMatch(/Data table/);
  });
  it('researchStatus: fresh match by topic substring; none for unrelated or stale', async () => {
    p = tmpProject({ 'package.json': '{}' }); await add(p.root);
    expect(researchStatus(p.root, ['TABLE']).freshMatch.topic).toBe('Data table patterns');
    expect(researchStatus(p.root, ['chat']).freshMatch).toBeNull();
    expect(researchStatus(p.root, ['table'], Date.now() + 400 * 86400000).freshMatch).toBeNull();
  });
});

describe('route research field', () => {
  it('light-depth edit: skip, no design-research module', () => {
    const x = r('tweak the button padding', { maturity: 'established', designMemory: 'DESIGN.md' });
    expect(x.research.level).toBe('skip'); expect(x.phaseModules.build).not.toContain('design-research');
  });
  it('deep redesign: focused, module added outside the cap with exception', () => {
    const x = r('redesign the whole admin dashboard', { maturity: 'established', designMemory: 'DESIGN.md', framework: 'react' });
    expect(x.research.level).toBe('focused'); expect(x.phaseModules.build).toContain('design-research');
    expect(x.supporting).not.toContain('design-research'); expect(x.supporting.length).toBeLessThanOrEqual(3);
    expect(x.exceptions.some((e) => e.module === 'design-research')).toBe(true);
    expect(x.research.seeds.length).toBeGreaterThanOrEqual(2); expect(x.research.seeds.length).toBeLessThanOrEqual(3);
  });
  it('greenfield with explicit brand/palette intent: focused', () => {
    expect(r('choose a brand palette for the app form', { maturity: 'none' }).research.level).toBe('focused');
  });
  it('visual-direction intent on an established project: focused', () => {
    expect(r('explore a new visual direction for the settings form', { maturity: 'established', designMemory: 'DESIGN.md' }).research.level).toBe('focused');
  });
  it('new significant screen on established project: light', () => {
    const x = r('add a new reports dashboard page', { maturity: 'established', designMemory: 'DESIGN.md' });
    expect(x.research.level).toBe('light'); expect(x.phaseModules.build).toContain('design-research');
  });
  it('fresh matching entry: reuse, no design-research module', () => {
    const fresh = { topic: 'Data table patterns', date: ago(5), ageDays: 5 };
    const x = r('add a new orders table page', { maturity: 'established', designMemory: 'DESIGN.md', researchStatus: { freshMatch: fresh } });
    expect(x.research).toMatchObject({ level: 'reuse', reuse: { topic: 'Data table patterns', date: fresh.date } }); expect(x.phaseModules.build).not.toContain('design-research');
  });
  it('colour prompt adds the color module (also vietnamese)', () => {
    expect(r('fix the dark mode contrast in the card', { maturity: 'established', designMemory: 'DESIGN.md' }).phaseModules.build).toContain('color');
    expect(r('đổi màu nút bấm', { maturity: 'established', designMemory: 'DESIGN.md' }).phaseModules.build).toContain('color');
    expect(r('fix the card spacing', { maturity: 'established', designMemory: 'DESIGN.md' }).phaseModules.build).not.toContain('color');
  });
  it('seeds never contain prompt codenames, project names, paths or urls', () => {
    const prompt = 'Redesign the Project Falcon for AcmeCorp dashboard table at https://acme.example/falcon src/falcon/Board.tsx';
    const x = r(prompt, { maturity: 'established', designMemory: 'DESIGN.md', framework: 'react', componentLibraries: ['shadcn', 'acme-internal-ui'] });
    const seeds = x.research.seeds.join(' | ').toLowerCase();
    expect(x.research.level).toBe('focused');
    for (const w of ['falcon', 'acme', 'project', 'http', 'src/', 'board.', '.tsx']) expect(seeds).not.toContain(w);
    expect(seeds).toMatch(/design patterns|best practices/);
  });
  it('non-UI task has a skip research field', () => { expect(r('migrate the database schema').research.level).toBe('skip'); });
});

describe('route CLI research output', () => {
  it('prints Research/Seeds lines and json field', async () => {
    p = tmpProject({ 'package.json': '{}' });
    const t = await run(p.root, ['route', 'redesign the analytics dashboard table']);
    expect(t.out).toMatch(/Research: focused — /); expect(t.out).toMatch(/Seeds: /); expect(t.out).toMatch(/design-research\.md/);
    const j = await run(p.root, ['route', 'redesign the analytics dashboard table', '--json']);
    expect(j.json.route.research.level).toBe('focused');
  });
  it('reuse is reported after a fresh matching research entry was logged', async () => {
    p = tmpProject({ 'package.json': '{}' });
    await run(p.root, ['memory', 'research', 'add', '--topic', 'dashboard layouts', '--date', ago(3), '--summary', 's']);
    const j = await run(p.root, ['route', 'add a new analytics dashboard page', '--json']);
    expect(j.json.route.research.level).toBe('reuse');
  });
});
