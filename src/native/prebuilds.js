// Native prebuild layout + install helper (maintainer + `ukit install/update`).
//
// npm ships `prebuilds/<key>/ukit-native[.exe]` plus `prebuilds/manifest.json`
// (protocol, per-key sha256/size) and `prebuilds/SHA256SUMS`. Install copies ONLY
// the binary matching the host, plus a generated `.claude/ukit/native/manifest.json`
// that the runtime loader (template_project/.claude/ukit/index/lib/native.mjs)
// verifies. Nothing here compiles anything; any miss is a skip with a reason and
// the JS implementation keeps working.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { hasSymlinkedParent } from '../core/fileOps.js';

export const NATIVE_PROTOCOL = 1;
export const PREBUILDS_DIR = 'prebuilds';
export const PREBUILDS_MANIFEST = 'manifest.json';
export const PREBUILDS_SUMS = 'SHA256SUMS';

// The 8 shipped targets. `key` is the prebuilds directory; `loaderPlatform` is what the
// installed loader compares against (`${process.platform}-${process.arch}`), so the
// libc split exists only on the packaging side.
export const NATIVE_TARGETS = Object.freeze([
  { key: 'darwin-arm64', platform: 'darwin', arch: 'arm64', libc: null, triple: 'aarch64-apple-darwin' },
  { key: 'darwin-x64', platform: 'darwin', arch: 'x64', libc: null, triple: 'x86_64-apple-darwin' },
  { key: 'linux-x64-gnu', platform: 'linux', arch: 'x64', libc: 'gnu', triple: 'x86_64-unknown-linux-gnu' },
  { key: 'linux-arm64-gnu', platform: 'linux', arch: 'arm64', libc: 'gnu', triple: 'aarch64-unknown-linux-gnu' },
  { key: 'linux-x64-musl', platform: 'linux', arch: 'x64', libc: 'musl', triple: 'x86_64-unknown-linux-musl' },
  { key: 'linux-arm64-musl', platform: 'linux', arch: 'arm64', libc: 'musl', triple: 'aarch64-unknown-linux-musl' },
  { key: 'win32-x64', platform: 'win32', arch: 'x64', libc: null, triple: 'x86_64-pc-windows-msvc' },
  { key: 'win32-arm64', platform: 'win32', arch: 'arm64', libc: null, triple: 'aarch64-pc-windows-msvc' },
]);

export const binaryNameFor = (platform) => (platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');

/** 'gnu' | 'musl' on linux (glibc runtime version absent from the node report => musl), else null. */
export function detectLibc(platform = process.platform, report = undefined) {
  if (platform !== 'linux') return null;
  try {
    const header = (report ?? process.report?.getReport?.())?.header;
    return header?.glibcVersionRuntime ? 'gnu' : 'musl';
  } catch {
    return 'gnu';
  }
}

export function findTarget(key) {
  return NATIVE_TARGETS.find((t) => t.key === key) ?? null;
}

/** Prebuild key for a host, or null when the host is not one of the 8 targets. */
export function prebuildKeyFor({ platform = process.platform, arch = process.arch, libc } = {}) {
  const effectiveLibc = platform === 'linux' ? (libc ?? detectLibc(platform)) : null;
  return NATIVE_TARGETS.find((t) => t.platform === platform && t.arch === arch && t.libc === effectiveLibc)?.key ?? null;
}

export async function sha256File(filePath) {
  return crypto.createHash('sha256').update(await fs.readFile(filePath)).digest('hex');
}

async function readJson(file) {
  try {
    return JSON.parse((await fs.readFile(file, 'utf8')).replace(/^﻿/, ''));
  } catch {
    return null;
  }
}

const TRANSIENT_RENAME = new Set(['EPERM', 'EBUSY', 'EACCES']);

// Write via a private temp file then rename over `dest`. Transient win32 rename refusals are retried; if they
// persist, a target that already holds the identical content (placed by a concurrent writer) counts as success.
async function placeAtomically(dest, writeTmp, alreadyIdentical) {
  const tmp = `${dest}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.ukit-tmp`;
  try {
    await writeTmp(tmp);
    for (let attempt = 0; ; attempt++) {
      try { await fs.rename(tmp, dest); return; } catch (error) {
        if (!TRANSIENT_RENAME.has(error?.code)) throw error;
        if (attempt >= 8) {
          let same = false;
          try { same = await alreadyIdentical(); } catch { /* absent or unreadable */ }
          if (same) return;
          throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1)));
      }
    }
  } finally {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * Copy the host's prebuilt binary + generated manifest into `<projectRoot>/.claude/ukit/native/`.
 * Never throws. Result: `{status: 'installed'|'unchanged'|'skipped', reason?, key, files: string[]}`.
 */
export async function installNativePrebuild({ packageRoot, projectRoot, platform = process.platform, arch = process.arch, libc, env = process.env, dryRun = false } = {}) {
  const skip = (reason, key = null, detail) => ({ status: 'skipped', reason, key, files: [], ...(detail ? { detail } : {}) });
  try {
    const toggle = String(env?.UKIT_NATIVE ?? '').trim().toLowerCase();
    if (['0', 'off', 'false'].includes(toggle)) return skip('disabled');
    if (typeof packageRoot !== 'string' || !packageRoot.trim()) return skip('package-root-missing', null, 'packageRoot was not provided');
    if (typeof projectRoot !== 'string' || !projectRoot.trim()) return skip('project-root-missing', null, 'projectRoot was not provided');
    const key = prebuildKeyFor({ platform, arch, libc });
    if (!key) return skip('unsupported-platform');
    try {
      if (!(await fs.stat(packageRoot)).isDirectory()) return skip('package-root-invalid', key, `packageRoot is not a directory: ${packageRoot}`);
    } catch {
      return skip('package-root-invalid', key, `packageRoot does not exist: ${packageRoot}`);
    }
    const root = path.join(packageRoot, PREBUILDS_DIR);
    const index = await readJson(path.join(root, PREBUILDS_MANIFEST));
    const record = index?.targets?.[key];
    const name = binaryNameFor(platform);
    const source = path.join(root, key, name);
    if (!index || !record) return skip('prebuild-missing', key);
    if (Number(index.protocol) !== NATIVE_PROTOCOL) return skip('protocol-mismatch', key, `prebuilds ${index.protocol}`);
    let actual;
    try { actual = await sha256File(source); } catch { return skip('prebuild-missing', key); }
    if (actual !== record.sha256) return skip('checksum-mismatch', key);

    const destDir = path.join(projectRoot, '.claude', 'ukit', 'native');
    const dest = path.join(destDir, name);
    const manifestPath = path.join(destDir, 'manifest.json');
    if (await hasSymlinkedParent(projectRoot, dest)) return skip('symlinked-parent', key);

    const manifest = {
      protocol: NATIVE_PROTOCOL,
      platform: `${platform}-${arch}`,
      target: key,
      sha256: actual,
      size: record.size ?? null,
      version: index.version ?? null,
      source: 'ukit-prebuilds',
    };
    const files = [dest, manifestPath];
    const current = await readJson(manifestPath);
    let unchanged = false;
    try { unchanged = (await sha256File(dest)) === actual && JSON.stringify(current) === JSON.stringify(manifest); } catch { /* absent */ }
    if (unchanged) return { status: 'unchanged', key, files };
    if (dryRun) return { status: 'installed', key, files };

    await fs.mkdir(destDir, { recursive: true });
    // Unique temp names: concurrent installs into one project must not share (and delete) one temp file.
    // win32 may refuse a rename over a target another installer is replacing (EPERM/EBUSY/EACCES): retry,
    // and accept the target when a concurrent writer already placed identical verified bytes.
    await placeAtomically(dest, (tmp) => fs.copyFile(source, tmp).then(() => fs.chmod(tmp, 0o755)),
      async () => (await sha256File(dest)) === actual);
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    await placeAtomically(manifestPath, (tmp) => fs.writeFile(tmp, manifestText),
      async () => (await fs.readFile(manifestPath, 'utf8')) === manifestText);
    return { status: 'installed', key, files };
  } catch (error) {
    return skip('error', null, String(error?.message ?? error).slice(0, 200));
  }
}
