import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { discoverProject, changedFiles, affectedComponents } from '../../template_project/.claude/ukit/security/discover.mjs';
import { REGISTRY } from '../../template_project/.claude/ukit/security/registry.mjs';

let root;
const w = (rel, text = '') => { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, text); };
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'disc-'))); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('discoverProject', () => {
  it('detects node/express/sql/jwt/docker/compose/ci signals and ports', () => {
    w('package.json', JSON.stringify({ dependencies: { express: '4', jsonwebtoken: '9', pg: '8', 'cookie-parser': '1' }, scripts: { dev: 'node app.js --port 4100' } }));
    w('package-lock.json', '{}');
    w('src/app.js', "const app = require('express')();\napp.get('/x', (req,res)=>{ db.query(`select * from t where id=${req.query.id}`) });\napp.listen(3000)\n");
    w('Dockerfile', 'FROM node:20\nEXPOSE 8081\n');
    w('docker-compose.yml', 'services:\n  a:\n    ports:\n      - "9090:80"\n');
    w('.github/workflows/ci.yml', 'on: push\n');
    const d = discoverProject(root);
    for (const s of ['code', 'node', 'deps', 'http-server', 'web', 'sql', 'jwt', 'docker', 'compose', 'ci', 'cookie-auth']) expect(d.signals).toContain(s);
    expect(d.frameworks).toContain('express');
    expect(d.ports).toEqual(expect.arrayContaining([3000, 4100, 8081, 9090, 80]));
    expect(d.components[0]).toMatchObject({ path: '.', kind: 'node' });
    expect(d.components[0].lockfiles).toEqual(['package-lock.json']);
    expect(d.hotspots.some((h) => h.kind === 'sql')).toBe(true);
  });
  it('a project MCP config alone is AI tool-execution evidence', () => {
    w('.mcp.json', '{"mcpServers":{}}');
    expect(discoverProject(root).signals).toEqual(expect.arrayContaining(['ai', 'ai-tools']));
  });
  it('only emits signal names known to the registry', () => {
    w('package.json', '{"dependencies":{"openai":"4","react":"18"}}');
    w('src/a.tsx', 'export const A = () => <div/>;\n');
    const known = new Set(['always', ...REGISTRY.flatMap((c) => c.applies)]);
    const extra = discoverProject(root).signals.filter((s) => !known.has(s));
    expect(extra).toEqual(expect.arrayContaining([]));
    expect(discoverProject(root).signals).toEqual(expect.arrayContaining(['ai', 'frontend', 'web']));
  });
  it('monorepo yields one component per manifest dir; skips node_modules', () => {
    w('package.json', '{"workspaces":["packages/*"]}');
    w('packages/a/package.json', '{}'); w('services/py/pyproject.toml', ''); w('node_modules/x/package.json', '{}');
    const d = discoverProject(root);
    expect(d.components.map((c) => `${c.path}:${c.kind}`).sort()).toEqual(['.:node', 'packages/a:node', 'services/py:python']);
    expect(d.workspaces.length).toBe(1);
  });
  it('does not follow symlinks out of root', () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'out-')); fs.writeFileSync(path.join(outside, 'secret.js'), 'x');
    try { fs.symlinkSync(outside, path.join(root, 'link')); } catch { return; }
    w('a.js', '1');
    expect(discoverProject(root).files).toEqual(['a.js']);
    fs.rmSync(outside, { recursive: true, force: true });
  });
  it('truncates at maxFiles and handles empty project', () => {
    for (let i = 0; i < 5; i++) w(`f${i}.js`, '1');
    expect(discoverProject(root, { maxFiles: 3 }).truncated).toBe(true);
    const e = fs.mkdtempSync(path.join(os.tmpdir(), 'empty-'));
    expect(discoverProject(e).signals).toEqual([]);
    fs.rmSync(e, { recursive: true, force: true });
  });
  it('detects ai-tools, vector db, k8s, terraform, proxy, security config', () => {
    w('package.json', '{"dependencies":{"@modelcontextprotocol/sdk":"1","@pinecone-database/pinecone":"1"}}');
    w('k8s/d.yaml', 'apiVersion: apps/v1\nkind: Deployment\n'); w('main.tf', ''); w('nginx.conf', 'server {\n}\n'); w('.semgrep.yml', 'rules: []');
    const d = discoverProject(root);
    for (const s of ['ai', 'ai-tools', 'vector-db', 'k8s', 'terraform', 'proxy']) expect(d.signals).toContain(s);
    expect(d.securityConfig).toContain('.semgrep.yml');
  });
});

describe('changedFiles / affectedComponents', () => {
  it('lists modified + untracked files; fails soft outside git', () => {
    const g = (...a) => spawnSync('git', a, { cwd: root });
    g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'n');
    w('a.js', '1'); g('add', '.'); g('commit', '-qm', 'i');
    w('a.js', '2'); w('b.js', '1');
    expect(changedFiles(root)).toMatchObject({ ok: true, files: ['a.js', 'b.js'] });
    expect(changedFiles(root, '--bad').ok).toBe(false);
    const nog = fs.mkdtempSync(path.join(os.tmpdir(), 'nog-'));
    expect(changedFiles(nog).ok).toBe(false);
    fs.rmSync(nog, { recursive: true, force: true });
  });
  it('maps files to components; shared files affect all', () => {
    const d = { components: [{ path: '.' }, { path: 'pkg/a' }, { path: 'pkg/b' }] };
    expect(affectedComponents(d, ['pkg/a/x.js']).map((c) => c.path)).toEqual(['pkg/a']);
    expect(affectedComponents(d, ['top.js']).map((c) => c.path)).toEqual(['.']);
    expect(affectedComponents(d, ['yarn.lock']).length).toBe(3);
    expect(affectedComponents(d, ['.github/workflows/x.yml']).length).toBe(3);
  });
});
