/**
 * paths.js (TASK-009, SPEC §5 DF-FR10 / §8) — OS-native Documents resolver.
 *
 *   resolveSupportDir({ homeDir?, env?, platform? })
 *     → { ok: true, dir } | { ok: false, reason }
 *
 * Resolves the user-facing `UKit Support` directory under the OS-native
 * Documents folder:
 *   - linux/other: $XDG_DOCUMENTS_DIR, else ~/Documents
 *   - darwin:      ~/Documents
 *   - win32:       %USERPROFILE%\Documents, else <homeDir>\Documents
 *
 * The resolver NEVER assumes `~/Documents` exists: a candidate that is
 * absent, not a directory, or not writable produces an explicit typed
 * reason (`documents_not_found` | `documents_not_directory` |
 * `documents_not_writable` | `no_home` | `io_*`). There is no fallback to
 * a leakier location — unresolved stays unresolved and the projector
 * degrades instead of relocating.
 *
 * `dir` is the support directory path itself (Documents/UKit Support);
 * the directory is NOT created here — creation and symlink/foreign-file
 * safety are the projector's job.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ioReason } from '../segments/internal.js';

export const SUPPORT_DIR_NAME = 'UKit Support';

/**
 * Path operations follow the INJECTED platform, never the host: an
 * observability record replayed on a different OS must still produce the
 * target platform's separators and join semantics.
 */
function pathFor(platform) {
  return platform === 'win32' ? path.win32 : path.posix;
}

function candidates({ homeDir, env, platform }) {
  const list = [];
  const p = pathFor(platform);
  if (platform === 'win32') {
    const profile = env.USERPROFILE || homeDir;
    if (typeof profile === 'string' && profile.length > 0) {
      list.push(p.join(profile, 'Documents'));
    }
    return list;
  }
  if (platform !== 'darwin') {
    const xdg = env.XDG_DOCUMENTS_DIR;
    if (typeof xdg === 'string' && xdg.length > 0) list.push(xdg);
  }
  if (typeof homeDir === 'string' && homeDir.length > 0) {
    list.push(p.join(homeDir, 'Documents'));
  }
  return list;
}

/**
 * @param {{ homeDir?: string|null, env?: object, platform?: string }} [opts]
 * @returns {Promise<{ ok: true, dir: string } | { ok: false, reason: string }>}
 */
export async function resolveSupportDir(opts = {}) {
  const env = opts.env && typeof opts.env === 'object' ? opts.env : process.env;
  const platform = typeof opts.platform === 'string' ? opts.platform : process.platform;
  const homeDir = opts.homeDir === undefined ? os.homedir() : opts.homeDir;

  const list = candidates({ homeDir, env, platform });
  if (list.length === 0) return { ok: false, reason: 'no_home' };

  let reason = 'documents_not_found';
  for (const documents of list) {
    let stat;
    try {
      // stat (not lstat): a redirected/symlinked Documents folder is a
      // legitimate OS configuration — only the final support path component
      // is held to the no-symlink rule by the projector.
      stat = await fs.promises.stat(documents);
    } catch (err) {
      if (err && err.code === 'ENOENT') continue;
      if (err && (err.code === 'ENOTDIR' || err.code === 'ELOOP')) {
        reason = 'documents_not_directory';
        continue;
      }
      reason = ioReason(err);
      continue;
    }
    if (!stat.isDirectory()) {
      reason = 'documents_not_directory';
      continue;
    }
    try {
      await fs.promises.access(documents, fs.constants.W_OK);
    } catch (err) {
      reason = err && err.code === 'EACCES' ? 'documents_not_writable' : ioReason(err);
      continue;
    }
    return { ok: true, dir: pathFor(platform).join(documents, SUPPORT_DIR_NAME) };
  }
  return { ok: false, reason };
}
