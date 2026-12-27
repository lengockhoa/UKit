import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../template_project/.claude/skills/pptx/scripts');

// Runs html2pptx.js in its own node process with a fake browser page: playwright and sharp are stubs.
const RUNNER = String.raw`
const Module = require('module');
const spec = JSON.parse(process.argv[2]);
const style = (extra) => ({ width: '960px', height: '540px', backgroundImage: 'none', backgroundColor: 'rgba(0, 0, 0, 0)', color: 'rgb(0, 0, 0)', fontSize: '16px', fontWeight: '400', fontFamily: 'Arial', fontStyle: 'normal', textDecoration: 'none', textTransform: 'none', textAlign: 'left', lineHeight: '19px', marginTop: '0px', marginBottom: '0px', marginLeft: '0px', marginRight: '0px', paddingTop: '0px', paddingBottom: '0px', paddingLeft: '0px', paddingRight: '0px', transform: 'none', writingMode: 'horizontal-tb', boxShadow: 'none', ...extra });
const make = (s) => {
  if (typeof s === 'string') return { nodeType: 3, textContent: s };
  const childNodes = (s.kids || []).map(make);
  const node = { nodeType: 1, tagName: s.tag, childNodes, css: s.css, src: s.src, className: s.className || '', get textContent() { return childNodes.map((c) => c.textContent).join(''); }, getBoundingClientRect: () => ({ left: 10, top: 10, width: 400, height: 20 }) };
  node.all = () => childNodes.filter((c) => c.nodeType === 1).flatMap((c) => [c, ...c.all()]);
  node.querySelectorAll = (sel) => node.all().filter((c) => sel.split(',').map((t) => t.trim().toUpperCase()).includes(c.tagName));
  node.querySelector = (sel) => node.querySelectorAll(sel)[0] || null;
  return node;
};
const body = make({ tag: 'BODY', kids: spec.body });
body.scrollWidth = 960; body.scrollHeight = 540;
global.document = { body, querySelectorAll: () => [body, ...body.all()] };
global.window = { getComputedStyle: (n) => style(n.css) };
global.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
let url;
const page = { on() {}, goto: async (u) => { url = u; }, setViewportSize: async () => {}, evaluate: async (fn) => fn() };
const load = Module._load;
Module._load = (req, ...rest) => (req === 'playwright' ? { chromium: { launch: async () => ({ newPage: async () => page, close: async () => {} }) } } : req === 'sharp' ? {} : load(req, ...rest));
const added = [];
const slide = { addText: (text) => added.push({ text }), addImage: (o) => added.push({ path: o.path }), addShape: () => {} };
require(spec.script)(spec.html, { addSlide: () => slide, ShapeType: {} }).then(() => process.stdout.write(JSON.stringify({ added, url })));
`;

let root;

beforeAll(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'l10-pptx-'));
  // The installed layout inside an ESM project.
  await fs.writeFile(path.join(root, 'package.json'), '{"type":"module"}');
  await fs.cp(SCRIPTS, path.join(root, 'scripts'), { recursive: true });
  await fs.writeFile(path.join(root, 'run.cjs'), RUNNER);
});

afterAll(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function convert(body, html = 'slide.html') {
  const spec = { body, html, script: path.join(root, 'scripts', 'html2pptx.js') };
  const out = execFileSync(process.execPath, [path.join(root, 'run.cjs'), JSON.stringify(spec)], { cwd: root, encoding: 'utf8', timeout: 20000 });
  return JSON.parse(out);
}

const plain = (runs) => runs.map((run) => run.text).join('');
const el = (tag, kids = [], extra = {}) => ({ tag, kids, ...extra });

describe('html2pptx', () => {
  it('loads in a "type": "module" project and keeps link text and word spacing', () => {
    const { added } = convert([
      el('UL', [el('LI', ['Read ', el('A', ['the docs']), ' now'])]),
      el('P', [el('B', ['Note: ']), 'ship ', el('EM', ['on ']), 'Friday']),
    ]);
    expect(added.map((entry) => plain(entry.text))).toEqual(['Read the docs now', 'Note: ship on Friday']);
  });

  it('decodes file URLs of images and encodes the page URL', () => {
    const image = path.join(root, 'My Deck', 'ảnh.png');
    const html = path.join(root, 'My Deck', 'slide #1.html');
    const { added, url } = convert([el('IMG', [], { src: pathToFileURL(image).href })], html);
    expect(added[0].path).toBe(image);
    expect(fileURLToPath(url)).toBe(html);
  });

  it('accepts an inline svg, whose className is not a string', () => {
    const { added } = convert([el('svg', [], { className: { baseVal: 'icon' } }), el('P', ['hello'])]);
    expect(added.map((entry) => entry.text)).toEqual(['hello']);
  });

  it('capitalizes whole words only', () => {
    const { added } = convert([el('P', ["tiếng việt: don't stop"], { css: { textTransform: 'capitalize' } })]);
    expect(added[0].text).toBe("Tiếng Việt: Don't Stop");
  });
});
