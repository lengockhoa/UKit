// E2E journeys I-K (docs/release/v4-acceptance-matrix.md section 9).
// Honest scope: I upgrades a legacy-shaped install (no network; a real published v3 tarball stays a manual/migration-e2e
// step), J smokes the host-platform native binary, K drives verify-release --post-publish against a stub `npm`.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeSandbox, cleanupAll, install, ukit, readSettings, ROOT, TIMEOUT } from './_harness.js';

afterEach(cleanupAll);

describe('Journey I: legacy install -> current upgrade', () => {
  it('re-running install over a settings.json that still registers retired Stop hooks removes them and keeps other hooks', () => {
    const s = makeSandbox();
    install(s);
    const file = path.join(s.project, '.claude/settings.json');
    const settings = readSettings(s);
    const retired = { hooks: [{ type: 'command', command: 'bash "$CLAUDE_PROJECT_DIR/.claude/hooks/completion-gate.sh"' }] };
    settings.hooks.Stop = [retired];
    settings.hooks.SubagentStop = [retired];
    fs.writeFileSync(file, JSON.stringify(settings, null, 2));
    const userMarker = path.join(s.project, 'docs', 'MEMORY.md');
    fs.mkdirSync(path.dirname(userMarker), { recursive: true });
    fs.writeFileSync(userMarker, '# my own notes\n');

    install(s);
    const after = readSettings(s);
    expect(JSON.stringify(after.hooks.Stop).match(/completion-gate/g)).toHaveLength(1); // legacy entry deduped, gate registered once
    expect(after.hooks.SubagentStop).toBeUndefined();
    expect(after.hooks.PreToolUse.length).toBeGreaterThan(0);
    expect(fs.readFileSync(userMarker, 'utf8')).toBe('# my own notes\n');
  }, TIMEOUT * 3);
});

describe('Journey J: native smoke on this platform', () => {
  it('the installed binary matches its manifest checksum/platform and answers a protocol call', () => {
    const s = makeSandbox();
    install(s);
    const dir = path.join(s.project, '.claude/ukit/native');
    const manifestPath = path.join(dir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) return; // host without a packaged prebuild: covered by Journey G fallback
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest.platform).toBe(`${process.platform}-${process.arch}`);
    const bin = path.join(dir, fs.readdirSync(dir).find((f) => f.startsWith('ukit-native')));
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', `
      const m = await import(${JSON.stringify(path.join(s.project, '.claude/ukit/index/lib/native.mjs'))});
      const b = m.resolveNativeBackend();
      console.log(JSON.stringify({ ok: b.ok, bin: b.bin ?? null, reason: b.reason ?? null }));`],
    { cwd: s.project, env: s.env, encoding: 'utf8', timeout: TIMEOUT });
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    expect(out.reason).toBeNull();
    expect(out.ok).toBe(true);
    expect(fs.realpathSync(out.bin)).toBe(fs.realpathSync(bin));
  }, TIMEOUT * 2);
});

describe('Journey K: release post-publish parity', () => {
  function stubNpm(s, version) {
    const bindir = path.join(s.base, 'bin');
    fs.mkdirSync(bindir, { recursive: true });
    // Registry version, then the post-publish dist-tag/integrity view and the local candidate pack (same integrity).
    const view = JSON.stringify({ 'dist-tags': { latest: version }, 'dist.integrity': 'sha512-J' });
    const pack = JSON.stringify([{ integrity: 'sha512-J' }]);
    fs.writeFileSync(path.join(bindir, 'npm'), `#!/bin/sh\ncase "$1 $3" in\n  "view dist-tags") echo '${view}' ;;\n  "pack --json") echo '${pack}' ;;\n  *) echo ${version} ;;\nesac\n`, { mode: 0o755 });
    return `${bindir}${path.delimiter}${s.env.PATH}`;
  }
  const verify = (s, version) => spawnSync(process.execPath, [path.join(ROOT, 'scripts/release/verify-release.mjs'), '--post-publish'], {
    cwd: ROOT, env: { ...s.env, PATH: stubNpm(s, version) }, encoding: 'utf8', timeout: TIMEOUT,
  });
  const localVersion = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

  it('passes when the registry version equals package.json', () => {
    const s = makeSandbox();
    const r = verify(s, localVersion());
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toMatch(/All release checks passed/);
  });

  it('fails when the registry lags behind package.json', () => {
    const s = makeSandbox();
    const r = verify(s, '0.0.1');
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/registry version 0\.0\.1 !== package\.json/);
  });
});
