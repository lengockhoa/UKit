// Batch 22 lane 4: the post-publish verifier never reports a successful publication unless the registry was read
// and answered with this exact version — an unreachable registry is a failure, never a pass.
// Category: integration (spawns verify-release --post-publish with a fake npm on PATH, no network). 1 case.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const VERIFIER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'scripts/release/verify-release.mjs');
const VERSION = '7.7.7';
const dirs = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function postPublish(npmBody) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b22l4-pp-'));
  dirs.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@ngockhoale/ukit', version: VERSION }));
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\n${npmBody}\n`);
  fs.chmodSync(path.join(bin, 'npm'), 0o755);
  const r = spawnSync(process.execPath, [VERIFIER, '--post-publish'], { cwd: root, encoding: 'utf8', timeout: 30_000, env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}` } });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

describe.skipIf(process.platform === 'win32')('post-publish registry check (b22 l4)', () => {
  // UVE-P2 L605
  it('an unreachable registry fails post-publish verification and never prints the success line', () => {
    const down = postPublish('echo "npm ERR! network request failed" >&2\nexit 1');
    expect(down.status).toBe(1);
    expect(down.out).toContain('npm registry   = <unavailable>');
    expect(down.out).toContain(`FAILED: registry version <unavailable> !== package.json ${VERSION}`);
    expect(down.out).not.toContain('All release checks passed');
    // Counterfactual: the same verifier passes once the registry actually serves this exact candidate.
    const view = JSON.stringify({ 'dist-tags': { latest: VERSION }, 'dist.integrity': 'sha512-AAA' });
    const pack = JSON.stringify([{ version: VERSION, integrity: 'sha512-AAA' }]);
    const up = postPublish(`case "$*" in\n  *"view @ngockhoale/ukit version"*) echo '${VERSION}' ;;\n  *dist-tags*) echo '${view}' ;;\n  *pack*) echo '${pack}' ;;\nesac\nexit 0`);
    expect(up.status, up.out).toBe(0);
    expect(up.out).toContain('All release checks passed');
  });
});
