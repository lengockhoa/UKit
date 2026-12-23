import fs from 'node:fs';
import path from 'node:path';

/** A native backend that accepts the request and never answers, so a deadline test cannot be won by a fast real reply.
 *  It ends by itself after 20 s. Windows cannot spawn a script as a program and node would run the request and exit, so
 *  the suites that need it are refused there with this reason instead of testing something else. */
export function silentNativeBin(dir) {
  if (process.platform === 'win32') throw new Error('silentNativeBin: no program on Windows ignores its stdin and waits; run this suite on macOS or Linux');
  const bin = path.join(dir, 'silent-native.sh');
  fs.writeFileSync(bin, '#!/bin/sh\nexec sleep 20\n', { mode: 0o755 });
  return bin;
}
