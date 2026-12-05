import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './_uiux.js';
import { scanDebt, scanFile } from '../../template_project/.claude/ukit/uiux/debt.mjs';
import { discoverDesignContext } from '../../template_project/.claude/ukit/uiux/context.mjs';

let p; afterEach(() => p?.cleanup());
const scan = (files, opts = {}) => scanDebt(p.root, discoverDesignContext(p.root), { files, ...opts });
const rules = (r) => r.findings.map((f) => f.rule);

describe('debt rules', () => {
  it('raw-color hit in a component; interpret text present', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/A.vue': '<style>.a{color:#ff0000;background:rgb(1,2,3)}</style>' });
    const r = scan(['src/components/A.vue']); expect(rules(r).filter((x) => x === 'raw-color')).toHaveLength(2);
    expect(r.findings[0].interpret).toMatch(/never delete CSS from one coverage run/); expect(r.findings[0].line).toBe(1);
  });
  it('raw-color exceptions: token file, :root, chart file, svg', () => {
    p = tmpProject({ 'package.json': '{}', 'src/tokens.css': '.x{color:#111}', 'src/a.css': ':root{--c:#123456}\n.dark{--d:#000}', 'src/components/SalesChart.vue': '<style>.a{color:#f00}</style>', 'src/icon.svg': '<svg fill="#fff"/>' });
    const r = scan(['src/tokens.css', 'src/a.css', 'src/components/SalesChart.vue']);
    expect(rules(r)).not.toContain('raw-color'); expect(scanFile('src/icon.svg', '<svg fill="#fff"/>')).toEqual([]);
  });
  it('arbitrary-tailwind, important, inline-static-style (static only)', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/B.tsx': 'export const B = () => <div className="w-[320px] bg-[#fff] p-4" style={{ margin: 8, color: "red" }} />;\nexport const C = (p) => <i style={{ width: p.w }} />' , 'src/s.css': '.a{color:red !important}', 'src/utilities.css': '.u{display:none !important}' });
    const r = scan(['src/components/B.tsx', 'src/s.css', 'src/utilities.css']);
    expect(rules(r).filter((x) => x === 'arbitrary-tailwind')).toHaveLength(2);
    expect(rules(r).filter((x) => x === 'inline-static-style')).toHaveLength(1);
    expect(r.findings.filter((f) => f.rule === 'important').map((f) => f.file)).toEqual(['src/s.css']);
  });
  it('deep-selector over 3 compound levels', () => {
    p = tmpProject({ 'package.json': '{}', 'src/d.css': '.a .b .c .d{x:1}\n.a .b{y:1}' });
    const r = scan(['src/d.css']); expect(r.findings.filter((f) => f.rule === 'deep-selector')).toHaveLength(1);
  });
  it('magic-number repeated 3x; 0/1px ignored', () => {
    p = tmpProject({ 'package.json': '{}', 'src/m.css': '.a{padding:13px}\n.b{margin:13px}\n.c{gap:13px;border:1px solid}\n.d{top:1px}' });
    const r = scan(['src/m.css']); expect(r.findings.filter((f) => f.rule === 'magic-number')).toHaveLength(1);
    expect(r.findings.find((f) => f.rule === 'magic-number').detail).toMatch(/13px repeated 3x/);
  });
  it('drift rules fire above thresholds', () => {
    const many = (prop, vals) => vals.map((v, i) => `.c${prop}${i}{${prop}:${v}}`).join('\n');
    p = tmpProject({ 'package.json': '{}', 'src/t.css': [many('font-size', ['10px', '11px', '12px', '13px', '14px', '15px', '16px', '18px', '20px']), many('border-radius', ['2px', '3px', '4px', '5px', '6px']), many('box-shadow', ['0 1px red', '0 2px red', '0 3px red', '0 4px red', '0 5px red']), many('z-index', ['1', '2', '3', '4', '5', '6'])].join('\n') + '\n' + ['30px', '32px', '34px', '36px', '38px'].map((h, i) => `.btn${i}{height:${h}}`).join('\n') });
    const r = scan(['src/t.css']);
    for (const x of ['type-scale-drift', 'radius-drift', 'shadow-drift', 'z-index-drift', 'control-height-drift']) expect(rules(r)).toContain(x);
  });
  it('competing-css and duplicate-component from context/inventory (full scan)', () => {
    p = tmpProject({ 'package.json': JSON.stringify({ dependencies: { tailwindcss: '^3', bootstrap: '^5' } }), 'src/components/Button.vue': '<template/>', 'src/components/ui/Button.vue': '<template/>' });
    const r = scan(null); expect(rules(r)).toEqual(expect.arrayContaining(['competing-css', 'duplicate-component']));
  });
  it('baseline saves then reports delta; bundle and css bytes', () => {
    p = tmpProject({ 'package.json': '{}', 'src/a.css': '.a{color:#abc}', 'dist/app.css': 'x'.repeat(100), 'dist/app.js': 'y'.repeat(50) });
    const first = scan(['src/a.css'], { baseline: 'b' }); expect(first.baseline.compared).toBe(false); expect(first.cssBytes).toBeGreaterThan(0);
    expect(first.bundle).toMatchObject({ css: 100, js: 50 }); expect(fs.existsSync(path.join(p.root, '.ukit/storage/uiux/debt-b.json'))).toBe(true);
    fs.writeFileSync(path.join(p.root, 'src/a.css'), '.a{color:#abc;background:#def}'); fs.writeFileSync(path.join(p.root, 'dist/app.css'), 'x'.repeat(150));
    const second = scan(['src/a.css'], { baseline: 'b' });
    expect(second.delta.rules['raw-color']).toBe(1); expect(second.delta.bundle.css).toBe(50); expect(second.delta.cssBytes).toBeGreaterThan(0);
  });
});

describe('unused-class rule', () => {
  const unused = (files, opts) => scan(files, opts).findings.filter((f) => f.rule === 'unused-class').map((f) => f.detail.split(/[: ]/)[0]);
  const base = { 'package.json': '{}', 'src/app.css': '.dead{margin:1px}\n.live{margin:2px}\n.viaJs{margin:3px}\n.btn-primary{margin:4px}\n.card .inner:hover{margin:5px}\n@keyframes spin{from{opacity:0}to{opacity:1}}' };
  it('flags defined-never-used; markup, classList.add, compound selectors and dynamic prefix suppress', () => {
    p = tmpProject({ ...base, 'index.html': '<div class="live card inner">x</div>', 'src/a.js': "el.classList.add('viaJs'.toLowerCase()); el.classList.add('viaJs'); const k = `btn-${kind}`;" });
    expect(unused(['src/app.css'])).toEqual(['.dead']);
  });
  it('class used via className / string concatenation prefix', () => {
    p = tmpProject({ ...base, 'src/B.jsx': "export const B = () => <i className=\"live card inner\" />; const c = 'btn-' + kind; const v = 'viaJs';" });
    expect(unused(['src/app.css'])).toEqual(['.dead']);
  });
  it('plain -prefix word boundary: btn-primary is not satisfied by btn', () => {
    p = tmpProject({ ...base, 'index.html': '<div class="btn live card inner viaJs">x</div>' });
    expect(unused(['src/app.css'])).toEqual(['.dead', '.btn-primary']);
  });
  it('ignores token/vendor files and keyframe names; <style> blocks are scanned; --files limits definitions only', () => {
    p = tmpProject({ 'package.json': '{}', 'src/tokens.css': '.t-dead{color:red}', 'src/vendor/lib.css': '.v-dead{color:red}', 'src/anim.css': '@keyframes spin{from{opacity:0}}\n.spin-user{animation:spin 1s}', 'src/C.vue': '<template><p class="x"></p></template><style>.x{a:b}.sfc-dead{a:b}</style>', 'src/other.css': '.other-dead{a:b}', 'index.html': '<i class="spin-user"></i>' });
    expect(unused(['src/tokens.css', 'src/vendor/lib.css', 'src/anim.css'])).toEqual([]);
    expect(unused(['src/C.vue'])).toEqual(['.sfc-dead']);
    expect(unused(null)).toEqual(expect.arrayContaining(['.sfc-dead', '.other-dead']));
    expect(unused(null)).not.toContain('.spin');
  });
  it('caps at 30 findings plus a summary row; @extend counts as use', () => {
    const css = Array.from({ length: 35 }, (_, i) => `.u${i}{a:b}`).join('\n') + '\n.ext{a:b}\n.%base{a:b}\n.z{@extend .ext;}';
    p = tmpProject({ 'package.json': '{}', 'src/s.scss': css });
    const r = scan(null); const f = r.findings.filter((x) => x.rule === 'unused-class');
    expect(f).toHaveLength(31); expect(f[30].detail).toMatch(/\+\d+ more/); expect(f[0].interpret).toMatch(/confirm before deleting/);
    expect(f.map((x) => x.detail).join()).not.toMatch(/\.ext:/);
  });
  it('reference beyond the 64 KiB read limit: not reported as plain unused (flagged incomplete)', () => {
    p = tmpProject({ 'package.json': '{}', 'src/a.css': '.far-away{a:b}', 'src/big.js': `${'/* pad */\n'.repeat(8000)}el.classList.add('far-away');` });
    const f = scan(null).findings.filter((x) => x.rule === 'unused-class');
    expect(f).toHaveLength(1); expect(f[0].limited).toBe(true); expect(f[0].detail).toMatch(/INCOMPLETE/); expect(f[0].detail).toMatch(/no reference found in scanned files \(\d+ files, limits: 400 files \/ 64 KiB each\)/);
  });
  it('detail states scope of the evidence when fully scanned', () => {
    p = tmpProject({ 'package.json': '{}', 'src/a.css': '.gone{a:b}', 'index.html': '<p></p>' });
    const f = scan(null).findings.find((x) => x.rule === 'unused-class');
    expect(f.detail).toMatch(/no reference found in scanned files \(1 files/); expect(f.detail).not.toMatch(/INCOMPLETE/); expect(f.limited).toBeUndefined();
  });
});

