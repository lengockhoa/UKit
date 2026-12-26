// Asks the native program with a request the caller did not end with a line break, or one that is not JSON: the program then reads
// to the end of its input. A busy macOS now and then never delivers the end of a pipe (UKit itself ends every request with a line
// break for that reason); a file always ends, so the request comes from a file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function askNative(bin, args, input, opts = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ask-')); let fd = null;
  try {
    const file = path.join(dir, 'request'); fs.writeFileSync(file, input); fd = fs.openSync(file, 'r');
    return spawnSync(bin, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 1e8, ...opts, stdio: [fd, 'pipe', 'pipe'] });
  } finally { if (fd !== null) fs.closeSync(fd); fs.rmSync(dir, { recursive: true, force: true }); }
}
