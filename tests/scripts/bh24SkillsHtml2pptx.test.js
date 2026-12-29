// html2pptx.js text extraction (bug hunt 24). playwright and sharp are not installed here: the script
// is loaded with stand-ins and its in-page functions run against a minimal DOM.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pptx/scripts/html2pptx.js');
const dirs = [];
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const STYLE = { width: '960px', height: '540px', backgroundColor: 'rgba(0, 0, 0, 0)', backgroundImage: 'none', color: 'rgb(0, 0, 0)', fontFamily: 'Arial', fontSize: '16px', fontWeight: '400', textDecoration: 'none', textAlign: 'left', textTransform: 'none', whiteSpace: 'normal', transform: 'none', boxShadow: 'none', paddingLeft: '40px' };

const text = (value) => ({ nodeType: 3, textContent: value });
function el(tagName, children = [], style = {}) {
  const all = () => node.childNodes.filter((c) => c.tagName).flatMap((c) => [c, ...c.querySelectorAll('*')]);
  const node = {
    nodeType: 1, tagName, className: '', style, childNodes: children.map((c) => (typeof c === 'string' ? text(c) : c)),
    get textContent() { return this.childNodes.map((c) => c.textContent).join(''); },
    getBoundingClientRect: () => ({ left: 10, top: 10, width: 200, height: 20 }),
    querySelectorAll: (sel) => all().filter((c) => sel === '*' || c.tagName === sel.toUpperCase()),
    querySelector: () => null,
    getAttribute: (name) => node.attributes?.[name] ?? null,
  };
  for (const c of node.childNodes) c.parentElement = node;
  return node;
}

async function convert(...elements) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bh24-h2p-'));
  dirs.push(dir);
  for (const [name, code] of [['sharp', 'module.exports = {};'], ['playwright', 'exports.chromium = { launch: () => globalThis.__h2pBrowser };']]) {
    fs.mkdirSync(path.join(dir, 'node_modules', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'node_modules', name, 'index.js'), code);
  }
  fs.copyFileSync(SCRIPT, path.join(dir, 'html2pptx.js'));
  const body = el('BODY', elements);
  Object.assign(body, { scrollWidth: 960, scrollHeight: 540 });
  const globals = { Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, window: { getComputedStyle: (n) => ({ ...STYLE, ...n.style }) }, document: { body, querySelectorAll: (s) => body.querySelectorAll(s) } };
  const saved = Object.fromEntries(Object.keys(globals).map((k) => [k, globalThis[k]]));
  const page = { on() {}, goto: async () => {}, setViewportSize: async () => {}, evaluate: async (fn) => fn() };
  globalThis.__h2pBrowser = { newPage: async () => page, close: async () => {} };
  Object.assign(globalThis, globals);
  const calls = [];
  const slide = { addText: (value) => calls.push(value), addShape() {}, addImage() {} };
  try {
    await createRequire(path.join(dir, 'x.js'))('./html2pptx.js')('slide.html', { ShapeType: {}, addSlide: () => slide });
  } finally {
    Object.assign(globalThis, saved);
    delete globalThis.__h2pBrowser;
  }
  return calls;
}

const list = (tag, ...items) => el(tag, items.map((i) => el('LI', [i])));

describe('html2pptx.js text', () => {
  it('keeps an ordered list numbered', async () => {
    const [ol, ul] = await convert(list('OL', 'Collect', 'Review'), list('UL', 'Note'));
    expect(ol.map((r) => r.options.bullet.type)).toEqual(['number', 'number']);
    expect(ul[0].options.bullet.type).toBeUndefined();
  });

  it('keeps a leading minus sign or asterisk in a list item', async () => {
    const [items] = await convert(list('UL', '-5% churn', '*.log files', '- dash bullet'));
    expect(items.map((r) => r.text)).toEqual(['-5% churn', '*.log files', 'dash bullet']);
  });

  it('starts an ordered list where the HTML says and keeps its numbering style', async () => {
    const ol = list('OL', 'Five', 'Nine', 'Ten');
    ol.attributes = { start: '5' };
    ol.childNodes[1].attributes = { value: '9' };
    for (const li of ol.childNodes) li.style = { listStyleType: 'lower-alpha' };
    const [items] = await convert(ol);
    expect(items.map((r) => r.options.bullet.numberStartAt)).toEqual([5, 9, 9]);
    expect(items.map((r) => r.options.bullet.style)).toEqual(['alphaLcPeriod', 'alphaLcPeriod', 'alphaLcPeriod']);
  });

  it('does not number a list whose numbers are turned off', async () => {
    const ol = list('OL', '1. typed by hand');
    ol.childNodes[0].style = { listStyleType: 'none' };
    const [items] = await convert(ol);
    expect(items[0].options.bullet.type).toBeUndefined();
  });

  it('removes a typed marker that is a run of its own', async () => {
    const [items] = await convert(el('UL', [el('LI', [el('B', ['-']), ' item'])]));
    expect(items.map((r) => r.text)).toEqual(['item']);
  });

  it('keeps the line breaks of white-space: break-spaces', async () => {
    const calls = await convert(el('P', ['one\ntwo'], { whiteSpace: 'break-spaces' }));
    expect(calls).toEqual(['one\ntwo']);
  });

  it('does not turn source line wrapping into line breaks', async () => {
    const calls = await convert(el('P', ['\n  Revenue grew\n      this quarter.']), el('P', ['one\ntwo'], { whiteSpace: 'pre-line' }));
    expect(calls).toEqual(['Revenue grew this quarter.', 'one\ntwo']);
  });
});
