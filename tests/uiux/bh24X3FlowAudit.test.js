import { afterEach, describe, expect, it } from 'vitest';
import { auditInPage, paletteInPage } from '../../template_project/.claude/ukit/uiux/audit-script.mjs';

const KEYS = ['window', 'document', 'getComputedStyle', 'CSS'];
const saved = KEYS.map((k) => Object.getOwnPropertyDescriptor(globalThis, k));
afterEach(() => KEYS.forEach((k, i) => { if (saved[i]) Object.defineProperty(globalThis, k, saved[i]); else delete globalThis[k]; }));

const style = (o) => ({ display: 'block', visibility: 'visible', opacity: '1', backgroundImage: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', color: 'rgb(0, 0, 0)', overflow: 'visible', overflowX: 'visible', fontSize: '16px', fontWeight: '400', outlineStyle: 'solid', outlineWidth: '2px', outlineColor: 'rgb(255, 255, 255)', boxShadow: 'none', ...o });
const node = (tagName, attrs = {}, parentElement = null, css = {}) => ({
  tagName, nodeType: 1, id: attrs.id || '', className: '', type: attrs.type || '', value: attrs.value || '', alt: '', parentElement, children: [], childNodes: [], textContent: '', scrollWidth: 50, clientWidth: 50, css: style(css),
  contains: () => false, querySelectorAll: () => [], matches: () => ['INPUT', 'BUTTON'].includes(tagName), getAttribute: (n) => attrs[n] ?? null, hasAttribute: (n) => n in attrs, blur() {}, focus() {},
  getBoundingClientRect: () => ({ x: 0, y: 0, left: 0, top: 0, width: 50, height: 50, right: 50, bottom: 50 }),
});
const html = node('HTML', { lang: 'en' });
const body = node('BODY', {}, html);
const page = (el) => {
  body.querySelectorAll = () => [el];
  const set = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  set('window', { innerWidth: 390, scrollTo() {} });
  set('getComputedStyle', (e) => e.css);
  set('CSS', { escape: (s) => s });
  set('document', { documentElement: html, body, activeElement: body, styleSheets: [], getElementById: () => null, querySelector: () => ({}), querySelectorAll: (q) => (q === 'img' ? (el.tagName === 'IMG' ? [el] : []) : q.startsWith('a[href]') ? [el] : []) });
};
const rules = (el) => { page(el); return auditInPage({}).findings.map((f) => f.rule).filter((r) => r === 'control-name' || r === 'image-alt'); };

describe('uiux audit: names the browser supplies, decorative images, focus contrast', () => {
  it.each(['submit', 'reset'])('accepts <input type=%s> without a value, which the browser labels itself', (type) => {
    expect(rules(node('INPUT', { type }))).toEqual([]);
    expect(rules(node('INPUT', { type, value: '' }))).toEqual(['control-name']);
  });

  it('still reports <input type=button> without a value', () => {
    expect(rules(node('INPUT', { type: 'button' }))).toEqual(['control-name']);
  });

  it('treats role=none like role=presentation', () => {
    expect(rules(node('IMG', { role: 'none' }))).toEqual([]);
    expect(rules(node('IMG', { role: 'presentation' }))).toEqual([]);
    expect(rules(node('IMG'))).toEqual(['image-alt']);
  });

  it.each([
    ['an image', { backgroundImage: 'linear-gradient(#000,#000)' }, null],
    ['a colour it cannot read', { backgroundColor: 'color(display-p3 0 0 0)' }, null],
    ['plain white', { backgroundColor: 'rgb(255, 255, 255)' }, 1],
    ['plain black', { backgroundColor: 'rgb(0, 0, 0)' }, 21],
  ])('gives a focus contrast only for a known background: %s', (_name, css, contrast) => {
    page(node('BUTTON', { id: 'b' }, node('DIV', {}, body, css)));
    expect(paletteInPage().focusIndicator[0].contrast).toBe(contrast);
  });
});
