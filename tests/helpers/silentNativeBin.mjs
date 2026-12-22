import fs from 'node:fs';
import path from 'node:path';

/** A native backend that accepts the request and never answers, so a deadline test cannot be won by a fast real reply.
 *  It ends by itself after 20 s. Windows has no shell script to spawn: node waiting for its stdin does the same there. */
export function silentNativeBin(dir) {
  if (process.platform === 'win32') return process.execPath;
  const bin = path.join(dir, 'silent-native.sh');
  fs.writeFileSync(bin, '#!/bin/sh\nexec sleep 20\n', { mode: 0o755 });
  return bin;
}
