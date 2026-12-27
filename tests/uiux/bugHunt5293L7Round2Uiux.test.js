import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { tmpProject } from './_uiux.js';
import { detectUiTask } from '../../template_project/.claude/ukit/uiux/detect.mjs';
import { analyzeFile, buildInventory, computeUsage } from '../../template_project/.claude/ukit/uiux/inventory.mjs';
import { auditInPage } from '../../template_project/.claude/ukit/uiux/audit-script.mjs';
import { scanDebt, scanFile } from '../../template_project/.claude/ukit/uiux/debt.mjs';
import { uiuxStopReminder } from '../../template_project/.claude/ukit/uiux/stop-reminder.mjs';

let p; afterEach(() => { p?.cleanup(); p = null; });

describe('uiux round 2 bugs', () => {
  it('the English article "the" is not the Vietnamese word for card', () => {
    expect(detectUiTask({ prompt: 'fix the memory leak in the parser' }).isUi).toBe(false);
    expect(detectUiTask({ prompt: 'sửa lại thẻ sản phẩm' }).isUi).toBe(true);
  });

  it('native elements are not counted as usage of a same-named component', () => {
    p = tmpProject({ 'src/components/Button.tsx': 'export const Button = () => null;', 'src/components/DataTable.tsx': 'export const DataTable = () => null;', 'src/pages/a.tsx': 'export default () => <button>x</button>;', 'src/pages/b.vue': '<template><data-table/></template>' });
    const inv = buildInventory(p.root, { componentDirs: [{ path: 'src/components' }] });
    const { counts } = computeUsage(p.root, inv.components);
    expect(counts.get('src/components/Button.tsx')).toBe(0);
    expect(counts.get('src/components/DataTable.tsx')).toBe(1);
  });

  it('commented Vue props are still listed', () => {
    const src = '<script setup>\nconst props = defineProps({\n  // the label\n  label: String,\n  /** size */\n  size: String,\n  tone: String, // trailing, with comma\n  icon: String\n})\n</script>';
    expect(analyzeFile(src, 'vue', 'A').props).toEqual(['label', 'size', 'tone', 'icon']);
  });

  it('a union written with a leading pipe yields its variant values', () => {
    const src = "interface Props {\n  variant?:\n    | 'primary'\n    | 'ghost';\n}\nexport const B = ({ variant }: Props) => null";
    expect(analyzeFile(src, 'react', 'B').variants.variant).toEqual(['primary', 'ghost']);
  });

  it.each([
    ['rgb(255, 255, 255)', 'oklch(0.21 0.034 264.665)', 0],
    ['rgb(255, 255, 255)', 'color(srgb 0.05 0.05 0.1)', 0],
    ['rgb(255, 255, 255)', 'oklab(0.2 0 0)', 0],
    ['oklch(0.9 0.01 264)', 'rgb(255, 255, 255)', 1],
  ])('contrast reads computed colour %s on %s', (fg, bg, expected) => {
    const node = (tagName, color, backgroundColor, parentElement) => ({ tagName, nodeType: 1, id: '', className: '', parentElement, children: [], childNodes: tagName === 'P' ? [{ nodeType: 3, textContent: 'hi' }] : [], cs: { display: 'block', visibility: 'visible', opacity: '1', color, backgroundColor, backgroundImage: 'none', fontSize: '16px', fontWeight: '400', overflow: 'visible', overflowX: 'visible', animationName: 'none' }, getBoundingClientRect: () => ({ x: 0, y: 0, width: 10, height: 10, right: 10, bottom: 10 }), matches: () => false, getAttribute: () => 'x' });
    const html = node('HTML', 'rgb(0,0,0)', 'rgba(0, 0, 0, 0)', null); const body = node('BODY', fg, bg, html); const text = node('P', fg, 'rgba(0, 0, 0, 0)', body);
    html.scrollWidth = 10; body.querySelectorAll = () => [text];
    const saved = { window: globalThis.window, document: globalThis.document, getComputedStyle: globalThis.getComputedStyle, CSS: globalThis.CSS };
    Object.assign(globalThis, { window: { innerWidth: 800 }, getComputedStyle: (e) => e.cs, CSS: { escape: (s) => s }, document: { documentElement: html, body, querySelector: () => 1, querySelectorAll: () => [], styleSheets: [] } });
    try { expect(auditInPage({}).findings.filter((f) => f.rule === 'low-contrast')).toHaveLength(expected); } finally { Object.assign(globalThis, saved); }
  });

  it('raw colours are reported in files whose name only contains "graph" or "viz" inside a word', () => {
    for (const f of ['src/Typography.css', 'src/Paragraph.css', 'src/Vizier.css']) expect(scanFile(f, '.a{color:#ff0000}')).toHaveLength(1);
    for (const f of ['src/SalesChart.css', 'src/data-viz.css', 'src/boxplot.css', 'src/treegraph.css', 'src/plotly-theme.css']) expect(scanFile(f, '.a{color:#ff0000}')).toHaveLength(0);
  });

  it('SFC style findings keep the file line and cover every style block', () => {
    p = tmpProject({ 'src/A.vue': '<template>\n <div/>\n</template>\n<script>\nexport default {}\n</script>\n<style>\n.a{width:13px}\n.b{width:13px}\n.c{width:13px}\n</style>\n<style scoped>\n.x .y .z .w{color:red}\n</style>\n' });
    const { findings } = scanDebt(p.root, {});
    expect(findings.find((f) => f.rule === 'magic-number').line).toBe(8);
    expect(findings.find((f) => f.rule === 'deep-selector').line).toBe(13);
  });

  it('each selector of a list gets its own line and at-rules are not selectors', () => {
    const src = '<template>\n <div/>\n</template>\n<style>\n.a,\n.x .y .z .w{color:red}\n@media (min-width: 3px) and (max-width: 9px){.q{color:red}}\n</style>\n';
    expect(scanFile('src/A.vue', src, {}, ['deep-selector']).map((f) => f.line)).toEqual([6]);
  });

  it('a large template next to a style block is scanned quickly', () => {
    const src = `<template>${'x'.repeat(60000)}</template><style>@use "a";\n.a{color:red}</style>`;
    const started = performance.now(); scanFile('src/Big.vue', src, {});
    expect(performance.now() - started).toBeLessThan(400);
  });

  it.each(['redesign the checkout', 'polish the app', 'make the app nicer', 'sua cai the san pham', 'sua lai the'])('"%s" is interface work', (prompt) => {
    expect(detectUiTask({ prompt }).isUi).toBe(true);
  });
  it.each(['fix the bug', 'redesign the database schema', 'sua the nao', 'sửa thế nào', 'polish the docs'])('"%s" is not interface work', (prompt) => {
    expect(detectUiTask({ prompt }).isUi).toBe(false);
  });

  it('only the exact token selectors are masked', () => {
    expect(scanFile('src/a.css', '.dark-button{color:#ff0000}\n.darken{color:#00ff00}\n.dark .x{color:#111}').map((f) => f.detail)).toEqual(['#ff0000', '#00ff00']);
  });

  it('absolute --files paths are scanned; unreadable ones are not counted as scanned', () => {
    p = tmpProject({ 'src/a.css': '.a{color:#ff0000}' });
    const r = scanDebt(p.root, {}, { files: [path.join(p.root, 'src/a.css')] });
    expect(r.findings.map((f) => f.file)).toContain('src/a.css');
    expect(scanDebt(p.root, {}, { files: ['src/nope.css'] }).scanned).toBe(0);
  });

  it.each([['', 'src/Thẻ.vue'], ['web', 'src/Card.vue']])('stop reminder sees a changed UI file (project subdir "%s", %s)', async (sub, file) => {
    p = tmpProject({ readme: 'x', [path.join(sub, '.claude/skills/uiux/SKILL.md')]: 'x' });
    const git = (...a) => spawnSync('git', a, { cwd: p.root });
    git('init', '-q'); git('add', '-A'); git('-c', 'user.email=a@b', '-c', 'user.name=a', 'commit', '-qm', 'i');
    const root = path.join(p.root, sub);
    fs.mkdirSync(path.join(root, 'src'), { recursive: true }); fs.writeFileSync(path.join(root, file), '<template/>');
    expect(await uiuxStopReminder({ projectRoot: root, payload: { session_id: 's' }, budgetMs: 5000 })).toContain(file);
  });
});
