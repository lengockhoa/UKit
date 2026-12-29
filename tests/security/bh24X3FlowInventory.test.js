import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildInventory } from '../../template_project/.claude/ukit/security/inventory.mjs';
import { discoverProject } from '../../template_project/.claude/ukit/security/discover.mjs';

const made = [];
afterEach(() => { for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const project = (files) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24x3-inv-')); made.push(d);
  for (const [n, t] of Object.entries(files)) fs.writeFileSync(path.join(d, n), t);
  return d;
};
const read = (files) => {
  const i = buildInventory(project(files));
  return { packages: i.components.map((c) => `${c.name}@${c.version}`), gaps: i.gaps.map((g) => g.detail).join('\n') };
};

describe('lockfiles as the package managers write them', () => {
  it('uv.lock: keeps registry packages when the registry URL contains "virtual"', () => {
    const src = (n, s) => `[[package]]\nname = "${n}"\nversion = "1.0.0"\nsource = { ${s} }\n\n`;
    expect(read({ 'uv.lock': `version = 1\n\n${src('jinja2', 'registry = "https://x.example/api/pypi/pypi-virtual/simple"')}${src('app', 'virtual = "."')}${src('lib', 'editable = "lib"')}` }).packages).toEqual(['jinja2@1.0.0']);
  });
  it('requirements.txt: reads UTF-16LE with a BOM (PowerShell redirection)', () => {
    const r = read({ 'requirements.txt': Buffer.from('﻿Django==3.2.0\r\nrequests==2.19.0\r\n', 'utf16le') });
    expect(r.packages).toEqual(['Django@3.2.0', 'requests@2.19.0']);
    expect(r.gaps).not.toContain('not pinned');
  });
  it('pnpm-lock.yaml: reads a key over 1024 characters, written as "? key"', () => {
    const key = `/@nuxt/builder@3.0.0${Array.from({ length: 60 }, (_, i) => `(@babel/plugin-long-name-${i}@7.0.0)`).join('')}`;
    expect(read({ 'package.json': '{}', 'pnpm-lock.yaml': `lockfileVersion: '6.0'\n\npackages:\n\n  ? ${key}\n  : resolution: {integrity: sha512-x}\n    dev: true\n\n  /lodash@4.17.0:\n    resolution: {integrity: sha512-y}\n` }).packages.sort()).toEqual(['@nuxt/builder@3.0.0', 'lodash@4.17.0']);
  });
  it('yarn berry: does not list a workspace reached by a plain range', () => {
    expect(read({ 'package.json': '{}', 'yarn.lock': '__metadata:\n  version: 8\n\n"@acme/lib@npm:^1.0.0, @acme/lib@workspace:packages/lib":\n  version: 0.0.0-use.local\n  resolution: "@acme/lib@workspace:packages/lib"\n\n"lodash@npm:^4.17.0":\n  version: 4.17.20\n' }).packages).toEqual(['lodash@4.17.20']);
  });
  it('Gemfile.lock: does not list a local PATH gem, keeps GEM', () => {
    expect(read({ 'Gemfile.lock': 'PATH\n  remote: engines/acme\n  specs:\n    acme (0.1.0)\n\nGEM\n  remote: https://rubygems.org/\n  specs:\n    nokogiri (1.15.0-x86_64-linux)\n' }).packages).toEqual(['nokogiri@1.15.0']);
  });
  it('pom.xml: a commented-out property never overrides the live one', () => {
    expect(read({ 'pom.xml': '<project><properties><v>2.17.1</v>\n<!-- was: <v>2.14.1</v> --></properties><dependencies><dependency><groupId>g</groupId><artifactId>a</artifactId><version>${v}</version></dependency></dependencies></project>' }).packages).toEqual(['g:a@2.17.1']);
  });
});

it('discovery reads a package.json saved with a UTF-8 BOM', () => {
  const d = discoverProject(project({ 'package.json': '﻿{"dependencies":{"express":"4"}}' }));
  expect(d.frameworks).toEqual(['express']);
  expect(d.signals).toContain('http-server');
});
