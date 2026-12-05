import { describe, it, expect } from 'vitest';
import { detectUiTask } from '../../template_project/.claude/ukit/uiux/detect.mjs';
import { routeDesign, PRECEDENCE } from '../../template_project/.claude/ukit/uiux/route.mjs';

const r = (prompt, ctx = {}, files = []) => routeDesign(detectUiTask({ prompt, files }), { prompt, ...ctx });
const REACT_RE = /react|tailwind|shadcn/i;

describe('routeDesign', () => {
  it('enterprise dashboard with established DS: product-ui and keep Inter', () => {
    const x = r('improve the admin dashboard table', { maturity: 'established', designMemory: 'DESIGN.md', framework: 'vue', componentLibraries: ['antd'] });
    expect(x.primary).toBe('product-ui');
    expect(x.conflicts.find((c) => /font/.test(c.topic)).resolution).toMatch(/Inter/);
    expect(x.supporting.length).toBeLessThanOrEqual(2);
    expect(x.supporting).toContain('data-dense-patterns');
  });
  it('greenfield landing page: art-direction', () => {
    const x = r('build a landing page for our new product', { maturity: 'none', framework: 'plain-html' });
    expect(x.primary).toBe('art-direction');
  });
  it('design-system migration: design-system primary', () => {
    expect(r('migrate the app to a design system with tokens', { maturity: 'established' }).primary).toBe('design-system');
  });
  it('vue gets the vue skill hint; non-React repos never get React/shadcn/Tailwind hints', () => {
    const x = r('add a settings form', { framework: 'vue', componentLibraries: ['vuetify'], styling: 'scss' });
    expect(x.hints).toContain('.claude/skills/frontend-vue/SKILL.md');
    expect(x.hints.join(' ')).not.toMatch(/shadcn|tailwind|react/i);
    const y = r('add a settings form', { framework: 'plain-html' });
    expect(y.hints.join(' ')).not.toMatch(REACT_RE);
  });
  it('shadcn hint never auto-runs the CLI', () => {
    const x = r('add a settings form', { framework: 'next', componentLibraries: ['shadcn', 'tailwind'], hasComponentsJson: true });
    expect(x.hints.join(' ')).toMatch(/shadcn present — follow its registry conventions, never run npx shadcn@latest automatically/);
  });
  it('a11y-only task puts accessibility in supporting', () => {
    expect(r('fix keyboard focus and contrast accessibility on the login form').supporting).toContain('accessibility');
  });
  it('cap of 2 plus recorded exception only on strong evidence', () => {
    const plain = r('add a settings form with a modal animation and tabs', { maturity: 'emerging' });
    expect(plain.supporting.length).toBeLessThanOrEqual(2); expect(plain.exceptions.filter((e) => e.module !== 'design-research' && e.module !== 'color')).toEqual([]);
    const x = r('redesign the AI chat assistant with streaming, accessibility, keyboard and a data table', { maturity: 'emerging' });
    expect(x.supporting.length).toBe(3); const capEx = x.exceptions.filter((e) => e.module !== 'design-research' && e.module !== 'color'); expect(capEx).toHaveLength(1); expect(capEx[0].reason).toMatch(/accessibility/);
  });
  it('phase modules: verification always, critique-polish for non-light', () => {
    const x = r('add a new billing page');
    expect(x.phaseModules.verify[0]).toBe('verification'); expect(x.phaseModules.critique[0]).toBe('critique-polish'); expect(x.phaseModules.critique).toContain('visual-craft'); expect(x.phaseModules.verify).toContain('ui-debt');
    expect(x.phaseModules.build[0]).toBe(x.primary);
    expect(r('change button color').phaseModules.critique).toEqual([]);
  });
  it('precedence ladder is the exact 7 rules', () => {
    const x = r('add a page'); expect(x.precedence).toEqual(PRECEDENCE); expect(x.precedence).toHaveLength(7);
    expect(x.precedence[3]).toMatch(/design system/); expect(x.precedence[6]).toMatch(/generic aesthetic/);
  });
  it('reduced-motion and marketing/density conflicts are explicit', () => {
    const x = r('add hover animation and a modal to the dashboard landing hero', { maturity: 'emerging' });
    expect(x.conflicts.map((c) => c.topic).join(' ')).toMatch(/reduced-motion/);
  });
  it('non-UI detection routes to nothing', () => { const x = routeDesign({ isUi: false }, {}); expect(x.primary).toBeNull(); expect(x.supporting).toEqual([]); });
});

describe('stack + new modules', () => {
  it.each([
    [{ framework: 'vue' }, 'stack-vue-nuxt'], [{ framework: 'nuxt' }, 'stack-vue-nuxt'], [{ framework: 'unknown', componentLibraries: ['nuxt-ui'] }, 'stack-vue-nuxt'],
    [{ framework: 'react' }, 'stack-react'], [{ framework: 'next' }, 'stack-react'], [{ framework: 'unknown', componentLibraries: ['shadcn'] }, 'stack-react'],
    [{ framework: 'plain-html', componentLibraries: ['bootstrap'] }, 'stack-bootstrap'], [{ framework: 'plain-html' }, null],
  ])('stack for %j is %s', (ctx, stack) => {
    const x = r('add a settings form', ctx); expect(x.stack).toBe(stack);
    if (stack) { expect(x.phaseModules.build).toContain(stack); expect(x.supporting).not.toContain(stack); expect(x.supporting.length).toBeLessThanOrEqual(2); }
  });
  it('stack not counted in the supporting cap', () => {
    const x = r('add a settings form with a modal animation and tabs', { framework: 'vue', maturity: 'emerging' });
    expect(x.supporting.length).toBeLessThanOrEqual(2); expect(x.phaseModules.build.length).toBe(1 + x.supporting.length + 1);
  });
  it('"like Linear" adds design-references as a recorded exception beyond the cap', () => {
    const x = r('build a new issues dashboard like Linear with accessibility and a data table', { maturity: 'emerging' });
    expect(x.supporting).toContain('design-references'); expect(x.supporting.length).toBe(3);
    expect(x.exceptions.some((e) => e.module === 'design-references')).toBe(true);
  });
  it('theme / css / layout / typography prompts surface their modules', () => {
    expect(r('add dark mode theme tokens', { maturity: 'emerging' }).supporting).toContain('tokens-theming');
    expect(r('refactor the tailwind css styling', { maturity: 'emerging' }).supporting).toContain('css-architecture');
    expect(r('new CRUD resource list page', { maturity: 'emerging' }).supporting.concat(r('new CRUD resource list page').exceptions.map((e) => e.module))).toContain('layout-patterns');
  });
  it('ui-debt joins verify and visual-craft joins critique for standard/deep, not light', () => {
    const x = r('add a new billing page'); expect(x.phaseModules.verify).toContain('ui-debt'); expect(x.phaseModules.critique).toContain('visual-craft');
    const l = r('change button color'); expect(l.phaseModules.verify).not.toContain('ui-debt'); expect(l.phaseModules.critique).toEqual([]);
  });
});
