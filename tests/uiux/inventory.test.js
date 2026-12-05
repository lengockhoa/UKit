import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { tmpProject } from './_uiux.js';
import { discoverDesignContext } from '../../template_project/.claude/ukit/uiux/context.mjs';
import { buildInventory, queryInventory, computeUsage } from '../../template_project/.claude/ukit/uiux/inventory.mjs';

let p; afterEach(() => p?.cleanup());
const inv = (refresh = false) => buildInventory(p.root, discoverDesignContext(p.root), { refresh });
const find = (i, n) => i.components.find((c) => c.name === n);
const VUE = `<script setup lang="ts">
const props = defineProps<{ variant?: 'primary' | 'ghost'; size?: 'sm' | 'lg'; label: string }>()
const emit = defineEmits<{ (e: 'close'): void }>()
</script>
<template><button role="button" aria-label="x" :style="{}"><slot /><slot name="icon" /></button></template>
<style>.a{color:var(--brand)}</style>`;
const REACT = `interface CardProps { title: string; tone?: 'info' | 'warn'; children: React.ReactNode }
export function Card({ title, tone, children }: CardProps) { return <div className="bg-primary">{children}</div> }`;

describe('inventory', () => {
  it('Vue SFC props, variants, slots, emits, a11y, token deps', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Button.vue': VUE });
    const b = find(inv(), 'Button');
    expect(b.props).toEqual(['variant', 'size', 'label']);
    expect(b.variants).toEqual({ variant: ['primary', 'ghost'], size: ['sm', 'lg'] });
    expect(b.slots).toEqual(expect.arrayContaining(['default', 'icon'])); expect(b.emits).toContain('close');
    expect(b.a11y).toEqual(expect.arrayContaining(['role', 'aria', 'button'])); expect(b.tokenDeps.cssVars).toBe(1);
  });
  it('React props from interface, children slot, theme classes', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Card.tsx': REACT });
    const c = find(inv(), 'Card');
    expect(c.props).toEqual(['title', 'tone', 'children']); expect(c.variants.tone).toEqual(['info', 'warn']);
    expect(c.slots).toContain('children'); expect(c.tokenDeps.themeClasses).toBe(1); expect(c.framework).toBe('react');
  });
  it('Vue defineProps object, Svelte export let', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/A.vue': '<script setup>defineProps({ size: String, open: { type: Boolean } })</script>', 'src/components/B.svelte': '<script>export let kind; export let size;</script>' });
    const i = inv(); expect(find(i, 'A').props).toEqual(['size', 'open']); expect(find(i, 'B').props).toEqual(['kind', 'size']);
  });
  it('usage counts update live without --refresh', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Card.tsx': REACT, 'src/pages/Home.tsx': "import { Card } from '../components/Card'\nexport const H = () => <Card />" });
    const i = inv(); expect(computeUsage(p.root, i.components).counts.get('src/components/Card.tsx')).toBe(1);
    fs.writeFileSync(path.join(p.root, 'src/pages/Two.tsx'), "import Card from '../components/Card'\n<Card/>");
    expect(computeUsage(p.root, i.components).counts.get('src/components/Card.tsx')).toBe(2);
    fs.rmSync(path.join(p.root, 'src/pages/Home.tsx'));
    expect(computeUsage(p.root, i.components).counts.get('src/components/Card.tsx')).toBe(1);
  });
  it('cache is incremental: unchanged reused, edited reparsed', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Card.tsx': REACT, 'src/components/Button.vue': VUE });
    expect(inv().parsed).toBe(2);
    const again = inv(); expect(again.parsed).toBe(0); expect(again.reused).toBe(2);
    fs.writeFileSync(path.join(p.root, 'src/components/Card.tsx'), `${REACT}\n// edited`);
    const third = inv(); expect(third.parsed).toBe(1); expect(third.reused).toBe(1);
    expect(inv(true).parsed).toBe(2);
  });
  it('duplicates: same name in two paths, similar name + identical props', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Button.vue': VUE, 'src/components/ui/Button.vue': VUE,
      'src/components/UserTable.vue': '<script setup>defineProps(["rows","sort"])</script>', 'src/components/UsersTable.vue': '<script setup>defineProps(["rows","sort"])</script>' });
    const d = queryInventory(inv()).duplicates;
    expect(d.some((x) => x.reason === 'same name in different paths')).toBe(true);
    expect(d.some((x) => x.names.includes('UserTable') && x.names.includes('UsersTable'))).toBe(true);
  });
  it('pattern classification, layouts and hooks kinds', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/DataTable.vue': '<template/>', 'src/components/Plain.vue': '<template/>', 'src/layouts/Default.vue': '<slot/>', 'src/composables/useX.ts': 'export const useX = () => 1' });
    const i = inv();
    expect(find(i, 'DataTable').kind).toBe('pattern'); expect(find(i, 'DataTable').pattern).toBe(true); expect(find(i, 'Plain').kind).toBe('component');
    expect(find(i, 'Default').kind).toBe('layout'); expect(find(i, 'useX').kind).toBe('composable');
  });
  it('detects sibling stories/docs and @limitation; query filters by name/kind/prop', () => {
    p = tmpProject({ 'package.json': '{}', 'src/components/Card.tsx': `// @limitation no RTL\n${REACT}`, 'src/components/Card.stories.tsx': 'x', 'src/components/Card.md': '#', 'src/components/Other.vue': '<script setup>defineProps(["zap"])</script>' });
    const i = inv(); expect(find(i, 'Card').docs).toHaveLength(2); expect(find(i, 'Card').limitations).toBe('no RTL');
    expect(queryInventory(i, 'card').components.map((c) => c.name)).toEqual(['Card']); expect(queryInventory(i, 'zap').components.map((c) => c.name)).toEqual(['Other']);
    expect(queryInventory(i, 'component').components).toHaveLength(2);
  });
});
