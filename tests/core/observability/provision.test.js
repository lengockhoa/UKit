import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import { provisionSupportDir } from '../../../src/core/observability/support/provision.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';
import { SUPPORT_FORMAT } from '../../../src/core/observability/support/manifest.js';

const tmpRoots = [];

function tmp(prefix = 'ukit-prov-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function fakeHome({ documents = true } = {}) {
  const homeDir = tmp('ukit-home-');
  if (documents) fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  return homeDir;
}

function supportDirOf(homeDir) {
  return path.join(homeDir, 'Documents', 'UKit Support');
}

// Inject platform/env so resolution never depends on the host: env {} drops
// XDG and platform 'linux' resolves <homeDir>/Documents.
const INJECT = { env: {}, platform: 'linux' };

describe('provisionSupportDir (TASK-010)', () => {
  it('fresh install path → created; README + manifest skeleton parse', async () => {
    const homeDir = fakeHome();
    const now = 1_700_000_000_000;

    const res = await provisionSupportDir({ homeDir, ...INJECT, now });

    const dir = supportDirOf(homeDir);
    expect(res.status).toBe('created');
    expect(res.dir).toBe(dir);
    expect(fs.statSync(dir).isDirectory()).toBe(true);

    const readme = fs.readFileSync(path.join(dir, 'README.md'), 'utf8');
    expect(readme).toContain('UKit Support');
    expect(readme).toContain('ukit telemetry import');

    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.format).toBe(SUPPORT_FORMAT);
    expect(manifest.provisioned).toBe(true);
    expect(manifest.redaction_version).toBe(REDACTION_VERSION);
    expect(manifest.created_at).toBe(new Date(now).toISOString());
    expect(manifest.files).toEqual({});
  });

  it('second provision → exists; skeleton files byte- and mtime-identical', async () => {
    const homeDir = fakeHome();
    await provisionSupportDir({ homeDir, ...INJECT, now: 1000 });

    const dir = supportDirOf(homeDir);
    const before = ['README.md', 'manifest.json'].map((name) => ({
      name,
      buf: fs.readFileSync(path.join(dir, name)),
      mtimeMs: fs.statSync(path.join(dir, name)).mtimeMs,
    }));

    const res = await provisionSupportDir({ homeDir, ...INJECT, now: 2000 });

    expect(res.status).toBe('exists');
    for (const { name, buf, mtimeMs } of before) {
      const file = path.join(dir, name);
      expect(fs.readFileSync(file).equals(buf)).toBe(true);
      expect(fs.statSync(file).mtimeMs).toBe(mtimeMs);
    }
  });

  it('Documents unwritable → degraded documents_not_writable; nothing created', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      return; // uid 0 bypasses permission bits — chmod cannot model this case
    }
    const homeDir = fakeHome();
    const documents = path.join(homeDir, 'Documents');
    fs.chmodSync(documents, 0);
    try {
      const res = await provisionSupportDir({ homeDir, ...INJECT });
      expect(res.status).toBe('degraded');
      expect(res.reason).toBe('documents_not_writable');
      expect(fs.existsSync(supportDirOf(homeDir))).toBe(false);
    } finally {
      fs.chmodSync(documents, 0o700); // restore so tmp cleanup can descend
    }
  });

  it('no Documents dir → degraded documents_not_found; no fallback write elsewhere', async () => {
    const homeDir = fakeHome({ documents: false });

    const res = await provisionSupportDir({ homeDir, ...INJECT });

    expect(res.status).toBe('degraded');
    expect(res.reason).toBe('documents_not_found');
    expect(fs.readdirSync(homeDir)).toEqual([]);
  });

  it('existing dir with foreign files → exists; every foreign file untouched', async () => {
    const homeDir = fakeHome();
    const dir = supportDirOf(homeDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'my-notes.txt'), 'user content\n');
    fs.writeFileSync(path.join(dir, 'README.md'), 'user-owned readme\n');

    const res = await provisionSupportDir({ homeDir, ...INJECT });

    expect(res.status).toBe('exists');
    expect(fs.readFileSync(path.join(dir, 'my-notes.txt'), 'utf8')).toBe('user content\n');
    expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe('user-owned readme\n');
  });

  it('support path is a symlink → degraded blocked_symlink; target never touched', async () => {
    if (process.platform === 'win32') return; // dir symlinks need privileges
    const homeDir = fakeHome();
    const target = tmp('ukit-link-target-');
    fs.symlinkSync(target, supportDirOf(homeDir));

    const res = await provisionSupportDir({ homeDir, ...INJECT });

    expect(res.status).toBe('degraded');
    expect(res.reason).toBe('blocked_symlink');
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it('support path is a foreign file → degraded support_path_not_directory', async () => {
    const homeDir = fakeHome();
    fs.writeFileSync(supportDirOf(homeDir), 'not a directory\n');

    const res = await provisionSupportDir({ homeDir, ...INJECT });

    expect(res.status).toBe('degraded');
    expect(res.reason).toBe('support_path_not_directory');
    expect(fs.readFileSync(supportDirOf(homeDir), 'utf8')).toBe('not a directory\n');
  });
});
