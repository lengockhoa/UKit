import fs from 'node:fs';
import path from 'node:path';

export class SandboxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SandboxError';
  }
}

export function readMeta(rootDir, userPath) {
  const root = fs.realpathSync(rootDir);
  const candidate = path.resolve(root, userPath);
  let real;
  try {
    real = fs.realpathSync(candidate);
  } catch (err) {
    if (err && err.code === 'ENOENT') return null;
    throw err;
  }
  const rel = path.relative(root, real);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new SandboxError(`path escapes sandbox root: ${userPath}`);
  }
  const stat = fs.statSync(real);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}
