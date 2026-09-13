import fs from 'node:fs';
import path from 'node:path';

export class SandboxError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SandboxError';
  }
}

export function readMeta(rootDir, userPath) {
  const resolved = path.join(rootDir, userPath);
  if (!fs.existsSync(resolved)) return null;
  const stat = fs.statSync(resolved);
  return { size: stat.size, mtimeMs: stat.mtimeMs };
}
