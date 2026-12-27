import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../../template_project/.claude/ukit/security/security.mjs';
import { buildInventory } from '../../template_project/.claude/ukit/security/inventory.mjs';

let dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7r2-')); dirs.push(d); return d; };
const put = (root, rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
let root; let home;
beforeEach(() => { root = tmp(); home = tmp(); });
afterEach(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); dirs = []; });

const cli = async (argv, PATH = '/usr/bin:/bin') => {
  let out = '';
  const code = await main([...argv, '--offline'], { cwd: root, env: { PATH, HOME: home }, homeDir: home, fetchImpl: async () => { throw new Error('no network'); }, stdout: (s) => { out += s; } });
  return { code, out };
};
const goNames = () => buildInventory(root).components.filter((c) => c.ecosystem === 'Go').map((c) => `${c.name}@${c.version}`).sort();

describe('security round 2 bugs', () => {
  it.skipIf(process.platform === 'win32')('an advisory provider is not served from cache when the files are unchanged', async () => {
    const bin = tmp();
    put(root, 'package.json', '{"name":"a","version":"1.0.0","dependencies":{"lodash":"1.0.0"}}');
    put(root, 'package-lock.json', JSON.stringify({ name: 'a', lockfileVersion: 3, packages: { '': { dependencies: { lodash: '1.0.0' } }, 'node_modules/lodash': { version: '1.0.0' } } }));
    const fake = (json) => fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\nif [ "$1" = "--version" ]; then echo 10.0.0; exit 0; fi\necho '${json}'\n`, { mode: 0o755 });
    const audit = async () => JSON.parse((await cli(['scan', '--json', '--allow-network', '--no-acquire'], `${bin}:/usr/bin:/bin`)).out).providers.find((x) => x.id === 'npm-audit');
    fake('{"vulnerabilities":{}}');
    expect(await audit()).toMatchObject({ status: 'ok', count: 0 });
    fake('{"vulnerabilities":{"lodash":{"severity":"critical","range":"<4"}}}');
    expect(await audit()).toMatchObject({ status: 'ok', count: 1 });
  });

  it('verify reports the finding that its own re-scan finds fixed', async () => {
    put(root, 'a.js', 'const password = "q8Zr2LmX9vTn4KpW7yBd";\n');
    await cli(['scan']);
    put(root, 'a.js', 'const password = process.env.PASSWORD;\n');
    const r = await cli(['verify']);
    expect(r.out).toMatch(/Verify: .*: verified/);
  });

  it('go.mod replace directives decide the module and version that are reported', () => {
    put(root, 'go.mod', 'module x\n\ngo 1.22\n\nrequire (\n\tgolang.org/x/net v0.1.0\n\tgithub.com/a/b v1.0.0\n\tgithub.com/c/d v1.0.0\n)\n\nreplace golang.org/x/net => golang.org/x/net v0.33.0\n\nreplace (\n\tgithub.com/a/b v1.0.0 => github.com/fork/b v1.5.0\n\tgithub.com/c/d => ../d\n)\n');
    expect(goNames()).toEqual(['github.com/fork/b@v1.5.0', 'golang.org/x/net@v0.33.0']);
    expect(buildInventory(root).gaps.map((g) => g.detail).join(' ')).toContain('github.com/c/d => ../d');
  });

  it('go.sum history is not reported for a module go.mod names', () => {
    put(root, 'go.mod', 'module x\n\ngo 1.22\n\nrequire golang.org/x/net v0.33.0\n');
    put(root, 'go.sum', 'golang.org/x/net v0.1.0 h1:old=\ngolang.org/x/net v0.1.0/go.mod h1:old=\ngolang.org/x/net v0.33.0 h1:new=\ngolang.org/x/net v0.33.0/go.mod h1:new=\n');
    expect(goNames()).toHaveLength(1);
    expect(goNames()[0]).toContain('0.33.0');
  });
});
