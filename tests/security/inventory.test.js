import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildInventory, toCycloneDX, importSbom, purlOf, parsePurl } from '../../template_project/.claude/ukit/security/inventory.mjs';

let dir;
const w = (rel, text) => { const p = path.join(dir, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, typeof text === 'string' ? text : JSON.stringify(text)); };
const find = (inv, name, kind) => inv.components.filter((c) => c.name === name && (!kind || c.versionKind === kind));
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-inv-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

describe('purl', () => {
  it('builds purls per ecosystem', () => {
    expect(purlOf('npm', '@scope/name', '1.0.0')).toBe('pkg:npm/%40scope/name@1.0.0');
    expect(purlOf('Packagist', 'vendor/name', '2.1.0')).toBe('pkg:composer/vendor/name@2.1.0');
    expect(purlOf('Maven', 'org.apache:core', '1.2')).toBe('pkg:maven/org.apache/core@1.2');
    expect(purlOf('Ubuntu', 'openssl', '1.1.1f-1ubuntu2.20')).toBe('pkg:deb/ubuntu/openssl@1.1.1f-1ubuntu2.20');
    expect(purlOf('runtime', 'node', '20.1.0')).toBe('pkg:generic/node@20.1.0');
  });
  it('parses purls back', () => {
    expect(parsePurl('pkg:npm/%40scope/name@1.0.0')).toMatchObject({ ecosystem: 'npm', name: '@scope/name', version: '1.0.0' });
    expect(parsePurl('pkg:deb/ubuntu/openssl@1.1.1f-1ubuntu2.20?distro=ubuntu-20.04')).toMatchObject({ ecosystem: 'Ubuntu', name: 'openssl', distro: 'ubuntu-20.04' });
    expect(parsePurl('garbage')).toBeNull();
  });
});

describe('lockfiles', () => {
  it('package-lock v3 incl transitive, dev and installed version', () => {
    w('package.json', { dependencies: { react: '^19.0.0' }, devDependencies: { vitest: '^1' }, engines: { node: '>=20' } });
    w('package-lock.json', { lockfileVersion: 3, packages: { '': { dependencies: { react: '^19.0.0' }, devDependencies: { vitest: '^1' } }, 'node_modules/react': { version: '19.0.0' }, 'node_modules/loose-envify': { version: '1.4.0' }, 'node_modules/vitest': { version: '1.0.0', dev: true } } });
    w('node_modules/react/package.json', { name: 'react', version: '19.0.1' });
    const inv = buildInventory(dir);
    expect(find(inv, 'react', 'resolved')[0]).toMatchObject({ direct: true, scope: 'prod', purl: 'pkg:npm/react@19.0.0', source: 'package-lock.json' });
    expect(find(inv, 'react', 'installed')[0].version).toBe('19.0.1');
    expect(find(inv, 'loose-envify')[0].direct).toBe(false);
    expect(find(inv, 'vitest')[0].scope).toBe('dev');
    expect(find(inv, 'node')[0]).toMatchObject({ ecosystem: 'runtime', range: true });
    expect(inv.gaps.some((g) => g.kind === 'deployed-unknown')).toBe(true);
  });
  it('package-lock v1', () => {
    w('package.json', { dependencies: { a: '1' } });
    w('package-lock.json', { lockfileVersion: 1, dependencies: { a: { version: '1.2.3', dependencies: { b: { version: '0.1.0' } } } } });
    const inv = buildInventory(dir);
    expect(find(inv, 'a')[0].version).toBe('1.2.3'); expect(find(inv, 'b')[0].direct).toBe(false);
  });
  it('yarn v1 and berry', () => {
    w('package.json', { dependencies: { lodash: '^4' } });
    w('yarn.lock', '# yarn\n\nlodash@^4.17.0, lodash@^4.17.10:\n  version "4.17.21"\n\n"@babel/core@^7.0.0":\n  version "7.1.0"\n');
    w('b/package.json', {}); w('b/yarn.lock', '__metadata:\n  version: 6\n\n"left-pad@npm:^1.3.0":\n  version: 1.3.0\n  resolution: "left-pad@npm:1.3.0"\n');
    const inv = buildInventory(dir);
    expect(find(inv, 'lodash')[0]).toMatchObject({ version: '4.17.21', direct: true });
    expect(find(inv, '@babel/core')[0].version).toBe('7.1.0');
    expect(find(inv, 'left-pad')[0].version).toBe('1.3.0');
  });
  it('pnpm and bun', () => {
    w('p/package.json', {}); w('p/pnpm-lock.yaml', "lockfileVersion: '9.0'\npackages:\n  '@scope/x@1.0.0':\n    resolution: {}\n  foo@2.3.4(bar@1.0.0):\n    resolution: {}\nsnapshots:\n  zzz@9.9.9:\n");
    w('q/package.json', {}); w('q/bun.lock', '{\n "packages": {\n  "hono": ["hono@4.0.1", "", {}, "sha"],\n }\n}');
    const inv = buildInventory(dir);
    expect(find(inv, '@scope/x')[0].version).toBe('1.0.0'); expect(find(inv, 'foo')[0].version).toBe('2.3.4');
    expect(find(inv, 'zzz')).toHaveLength(0); expect(find(inv, 'hono')[0].version).toBe('4.0.1');
  });
  it('composer.lock + php runtime', () => {
    w('composer.json', { require: { php: '^8.2', 'laravel/framework': '^11' } });
    w('composer.lock', { packages: [{ name: 'laravel/framework', version: 'v11.0.0' }], 'packages-dev': [{ name: 'phpunit/phpunit', version: '10.0.0' }] });
    const inv = buildInventory(dir);
    expect(find(inv, 'laravel/framework')[0]).toMatchObject({ purl: 'pkg:composer/laravel/framework@11.0.0', direct: true });
    expect(find(inv, 'phpunit/phpunit')[0].scope).toBe('dev'); expect(find(inv, 'php')[0].ecosystem).toBe('runtime');
  });
  it('python: poetry, requirements, uv, Pipfile.lock', () => {
    w('py/poetry.lock', '[[package]]\nname = "Django"\nversion = "4.2.1"\n');
    w('req/requirements.txt', 'flask==2.0.1 --hash=sha256:abc\nrequests>=2\n# c\n');
    w('uv/uv.lock', '[[package]]\nname = "httpx"\nversion = "0.27.0"\nsource = { registry = "https://pypi.org/simple" }\n');
    w('pf/Pipfile.lock', { default: { click: { version: '==8.0.0' } }, develop: {} });
    const inv = buildInventory(dir);
    expect(find(inv, 'Django')[0].purl).toBe('pkg:pypi/django@4.2.1'); expect(find(inv, 'flask')[0].version).toBe('2.0.1');
    expect(find(inv, 'requests')).toHaveLength(0); expect(inv.gaps.some((g) => g.kind === 'unresolved-declared' && g.path === 'req/requirements.txt')).toBe(true);
    expect(find(inv, 'httpx')[0].version).toBe('0.27.0'); expect(find(inv, 'click')[0].version).toBe('8.0.0');
  });
  it('go, cargo, gem, nuget, gradle, pom', () => {
    w('go/go.mod', 'module x\n\ngo 1.22\n\nrequire (\n\tgithub.com/a/b v1.2.3\n\tgolang.org/x/net v0.1.0 // indirect\n)\n');
    w('rs/Cargo.lock', '[[package]]\nname = "serde"\nversion = "1.0.1"\nsource = "registry+https://x"\n\n[[package]]\nname = "self"\nversion = "0.1.0"\n');
    w('rb/Gemfile.lock', 'GEM\n  specs:\n    rails (7.0.1)\n      rack (>= 2)\n    rack (2.2.3)\n\nPLATFORMS\n  ruby\n');
    w('net/packages.lock.json', { version: 1, dependencies: { 'net8.0': { 'Newtonsoft.Json': { type: 'Direct', resolved: '13.0.1' } } } });
    w('gr/gradle.lockfile', '# c\ncom.google.guava:guava:31.0=compileClasspath\n');
    w('mv/pom.xml', '<project><properties><v>2.0</v></properties><dependencies><dependency><groupId>g</groupId><artifactId>a</artifactId><version>${v}</version></dependency><dependency><groupId>g</groupId><artifactId>b</artifactId></dependency></dependencies></project>');
    const inv = buildInventory(dir);
    expect(find(inv, 'github.com/a/b')[0]).toMatchObject({ purl: 'pkg:golang/github.com/a/b@v1.2.3', direct: true });
    expect(find(inv, 'golang.org/x/net')[0].direct).toBe(false); expect(find(inv, 'go')[0].version).toBe('1.22');
    expect(find(inv, 'serde')).toHaveLength(1); expect(find(inv, 'self')).toHaveLength(0);
    expect(find(inv, 'rack')[0].version).toBe('2.2.3'); expect(find(inv, 'Newtonsoft.Json')[0].purl).toBe('pkg:nuget/Newtonsoft.Json@13.0.1');
    expect(find(inv, 'com.google.guava:guava')[0].purl).toBe('pkg:maven/com.google.guava/guava@31.0');
    expect(find(inv, 'g:a')[0].version).toBe('2.0'); expect(inv.gaps.some((g) => /g:b/.test(g.detail))).toBe(true);
  });
});

describe('runtimes, docker, scope', () => {
  it('runtime files and .tool-versions', () => {
    w('.nvmrc', 'v20.11.1\n'); w('.python-version', '3.12.1\n'); w('.tool-versions', 'nodejs 18.0.0\nruby 3.2.0\n');
    const inv = buildInventory(dir);
    expect(inv.components.filter((c) => c.ecosystem === 'runtime').map((c) => c.purl)).toEqual(expect.arrayContaining(['pkg:generic/node@20.11.1', 'pkg:generic/python@3.12.1', 'pkg:generic/node@18.0.0', 'pkg:generic/ruby@3.2.0']));
  });
  it('Dockerfile base image, digest, apt/apk declared and gaps', () => {
    w('Dockerfile', 'FROM node:18.12-alpine AS build\nFROM ubuntu:20.04@sha256:abcd\nRUN apt-get update && apt-get install -y openssl=1.1.1f-1ubuntu2.20 curl\nFROM build\n');
    const inv = buildInventory(dir);
    expect(find(inv, 'node')[0]).toMatchObject({ purl: 'pkg:docker/node@18.12-alpine', versionKind: 'image' });
    expect(find(inv, 'ubuntu')[0].purl).toBe('pkg:oci/ubuntu@sha256%3Aabcd');
    expect(find(inv, 'openssl')[0]).toMatchObject({ ecosystem: 'Ubuntu', version: '1.1.1f-1ubuntu2.20' });
    expect(inv.gaps.map((g) => g.kind)).toEqual(expect.arrayContaining(['os-packages-unknown', 'unresolved-declared']));
  });
  it('monorepo walk skips node_modules and honors components filter; never throws on garbage', () => {
    w('a/package-lock.json', '{not json'); w('b/composer.lock', { packages: [{ name: 'v/p', version: '1.0.0' }] });
    w('node_modules/x/package-lock.json', { packages: { 'node_modules/evil': { version: '1.0.0' } } });
    const all = buildInventory(dir); expect(find(all, 'evil')).toHaveLength(0); expect(find(all, 'v/p')).toHaveLength(1);
    const only = buildInventory(dir, { components: ['a'] }); expect(find(only, 'v/p')).toHaveLength(0);
    expect(buildInventory(path.join(dir, 'nope')).components).toEqual([]);
  });
});

describe('sbom', () => {
  it('CycloneDX 1.6 round trip and SPDX import', () => {
    w('composer.lock', { packages: [{ name: 'v/p', version: '1.0.0' }] });
    const bom = toCycloneDX(buildInventory(dir));
    expect(bom).toMatchObject({ bomFormat: 'CycloneDX', specVersion: '1.6' });
    const imp = importSbom(JSON.stringify(bom)); expect(imp.ok).toBe(true);
    expect(imp.components[0]).toMatchObject({ purl: 'pkg:composer/v/p@1.0.0', versionKind: 'sbom' }); // a build SBOM is not deployment evidence
    expect(importSbom(JSON.stringify(bom), { deployed: true }).components[0].versionKind).toBe('deployed');
    const sp = importSbom(JSON.stringify({ spdxVersion: 'SPDX-2.3', packages: [{ name: 'x', versionInfo: '1', externalRefs: [{ referenceType: 'purl', referenceLocator: 'pkg:npm/x@1' }] }] }));
    expect(sp.components[0].ecosystem).toBe('npm');
    expect(importSbom('not json').ok).toBe(false); expect(importSbom('{"a":1}').ok).toBe(false);
  });
});

describe('inventory never hides what it could not read', () => {
  it('corrupt lockfile -> parse-error gap; symlinked manifest out of root -> unreadable gap, not read', () => {
    w('package.json', { dependencies: { a: '^1' } }); w('package-lock.json', '{ broken');
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-inv-out-'));
    fs.writeFileSync(path.join(out, 'composer.lock'), JSON.stringify({ packages: [{ name: 'sentinel/leak', version: '9.9.9' }] }));
    fs.symlinkSync(path.join(out, 'composer.lock'), path.join(dir, 'composer.lock'));
    const inv = buildInventory(dir);
    expect(inv.gaps.some((g) => g.kind === 'parse-error' && g.path === 'package-lock.json')).toBe(true);
    w('package-lock.json', '{}');
    expect(buildInventory(dir).gaps.some((g) => g.kind === 'unresolved-declared' && g.path === 'package-lock.json')).toBe(true);
    expect(inv.gaps.some((g) => g.kind === 'unreadable' && g.path === 'composer.lock')).toBe(true);
    expect(find(inv, 'sentinel/leak')).toEqual([]);
    fs.rmSync(out, { recursive: true, force: true });
  });
  it('installed copy with the same version stays a separate observation from the lockfile', () => {
    w('package.json', { dependencies: { react: '^19.0.0' } });
    w('package-lock.json', { lockfileVersion: 3, packages: { '': { dependencies: { react: '^19.0.0' } }, 'node_modules/react': { version: '19.0.0' } } });
    w('node_modules/react/package.json', { name: 'react', version: '19.0.0' });
    const inv = buildInventory(dir);
    expect(find(inv, 'react', 'resolved')).toHaveLength(1); expect(find(inv, 'react', 'installed')).toHaveLength(1);
  });
});
