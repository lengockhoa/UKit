/**
 * provision.js (TASK-010, SPEC §5 DF2-FR10, §8) — install-time
 * `Documents/UKit Support` provisioning.
 *
 *   provisionSupportDir({ homeDir?, env?, platform?, now? })
 *     → { status: 'created'|'exists'|'degraded', dir?, reason? }
 *
 * Called once per `ukit install` (see src/cli/commands/install.js). It
 * resolves the OS-native Documents folder via paths.js, creates the
 * `UKit Support` directory when absent, and lays down the two skeleton
 * files the support view needs before any projection has ever run:
 *
 *   README.md      — human stub: what the folder is, how to zip+send it.
 *   manifest.json  — minimal skeleton `{format, provisioned: true,
 *                    redaction_version, created_at, files:{}}` marking the
 *                    dir as UKit-owned. Written last — the manifest is the
 *                    commit point, same convention as the projector.
 *
 * Safety invariants (shared with projector.js):
 *   - Never overwrites: existing regular files are left byte-for-byte
 *     intact — foreign files AND earlier skeleton files alike. A second
 *     provision therefore reports `exists` with zero writes.
 *   - Never follows symlinks: `UKit Support` or a skeleton file being a
 *     symlink degrades with a typed reason (`blocked_symlink` /
 *     `required_file_blocked`); the link is not traversed or replaced.
 *   - No raw fallback: an unresolvable Documents folder degrades with the
 *     resolver's `documents_*` reason — nothing is written anywhere else.
 *   - Never throws: every io failure maps to {status:'degraded',reason}.
 *
 * `ukit uninstall` is deliberately untouched: user-facing data stays.
 */

import fs from 'node:fs';
import path from 'node:path';

import { writeFileAtomic } from '../../fileOps.js';
import { ioReason } from '../segments/internal.js';
import { REDACTION_VERSION } from '../privacy/allowlist.js';
import { SUPPORT_FORMAT } from './manifest.js';
import { resolveSupportDir } from './paths.js';

/** Skeleton names provision may fill in; manifest is the commit point. */
const SKELETON_ORDER = ['README.md', 'manifest.json'];

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function renderReadmeStub() {
  return `# UKit Support

This folder is created by UKit (\`ukit install\`) for support diagnostics.
It is safe to share: every bundle is sanitized (IDs are bundle-local
pseudonyms) and each project keeps its own proj-* subdirectory.

## What lives here
- \`proj-*\` directories — one per project, holding README/SUMMARY,
  records, and per-trace digests when telemetry support projection runs.

## How to send it for support

1. Zip this whole folder (or just the proj-* subdirectory for the
   project in question).
2. Send the zip to whoever is helping you debug.
3. They can verify and inspect it with \`ukit telemetry import <path>\`.

You may delete this folder at any time — nothing depends on it
unconditionally. \`ukit uninstall\` deliberately leaves it in place.
`;
}

function skeletonManifest(createdAt) {
  return {
    format: SUPPORT_FORMAT,
    provisioned: true,
    redaction_version: REDACTION_VERSION,
    created_at: createdAt,
    files: {},
  };
}

/**
 * @param {{ homeDir?: string|null, env?: object, platform?: string, now?: number }} [opts]
 * @returns {Promise<{ status: 'created'|'exists'|'degraded', dir?: string, reason?: string }>}
 */
export async function provisionSupportDir(opts = {}) {
  const resolved = await resolveSupportDir({
    homeDir: opts.homeDir,
    env: opts.env,
    platform: opts.platform,
  });
  if (!resolved.ok) {
    return { status: 'degraded', reason: resolved.reason };
  }
  const dir = resolved.dir;

  // The support path itself must be a real directory — never a symlink
  // (nothing is followed) and never a foreign file (nothing replaced).
  let status = 'created';
  let existed = false;
  try {
    const st = await fs.promises.lstat(dir);
    if (st.isSymbolicLink()) {
      return { status: 'degraded', dir, reason: 'blocked_symlink' };
    }
    if (!st.isDirectory()) {
      return { status: 'degraded', dir, reason: 'support_path_not_directory' };
    }
    existed = true;
  } catch (err) {
    if (!err || err.code !== 'ENOENT') {
      return { status: 'degraded', dir, reason: ioReason(err) };
    }
  }
  if (existed) status = 'exists';
  else {
    try {
      await fs.promises.mkdir(dir, { recursive: true });
    } catch (err) {
      return { status: 'degraded', dir, reason: ioReason(err) };
    }
  }

  const now = Number.isFinite(opts.now) ? opts.now : Date.now();
  const files = {
    'README.md': renderReadmeStub(),
    'manifest.json': `${JSON.stringify(skeletonManifest(new Date(now).toISOString()), null, 2)}\n`,
  };

  // Fill in only missing skeleton files — an existing regular file wins,
  // whether it is foreign or one of ours from a previous install.
  let requiredBlocked = false;
  for (const name of SKELETON_ORDER) {
    const target = path.join(dir, name);
    let st;
    try {
      st = await fs.promises.lstat(target);
    } catch (err) {
      if (err && err.code === 'ENOENT') {
        st = null;
      } else {
        return { status: 'degraded', dir, reason: ioReason(err) };
      }
    }
    if (st) {
      if (!st.isFile() || st.isSymbolicLink()) requiredBlocked = true;
      continue; // foreign or owned: never overwritten either way
    }
    try {
      await writeFileAtomic(target, files[name]);
    } catch (err) {
      return { status: 'degraded', dir, reason: ioReason(err) };
    }
  }

  if (requiredBlocked) {
    return { status: 'degraded', dir, reason: 'required_file_blocked' };
  }
  return { status, dir };
}
