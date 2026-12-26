import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';

// Hooks may leave a detached child that writes one last note into the test's temp project. A test that removes the project at that
// moment fails with ENOTEMPTY although nothing is wrong. Only a removal written in a test file is tried again; the same error
// raised by product code still surfaces, because there it would be a real defect.
const TRIES = 40;
const PAUSE_MS = 100;
const RETRY = new Set(['ENOTEMPTY', 'EBUSY']);
// A stack line names the file as a path or as a file URL, with either slash and, on Windows, either drive-letter case.
const plain = (text) => { let t = String(text).replaceAll('\\', '/'); try { t = decodeURI(t); } catch { /* not a URL */ } return process.platform === 'win32' ? t.toLowerCase() : t; };
const OWN_TESTS = plain(fileURLToPath(new URL('..', import.meta.url)));
export const calledFromTest = (stack) => plain(String(stack).split('\n')[2] ?? '').includes(OWN_TESTS);

if (!globalThis.__ukitLateWriterCleanup) {
  globalThis.__ukitLateWriterCleanup = true;
  const { rmSync } = fs;
  const { rm } = fs.promises;
  fs.rmSync = function rmSyncRetried(target, options) {
    for (let left = TRIES; ; left -= 1) {
      try { return rmSync(target, options); } catch (error) {
        if (!options?.recursive || !RETRY.has(error?.code) || left <= 0 || !calledFromTest(new Error('caller').stack)) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);
      }
    }
  };
  fs.promises.rm = function rmRetried(target, options) {
    const { stack } = new Error('caller');
    const attempt = (left) => rm(target, options).catch(async (error) => {
      if (!options?.recursive || !RETRY.has(error?.code) || left <= 0 || !calledFromTest(stack)) throw error;
      await new Promise((resolve) => { setTimeout(resolve, PAUSE_MS); });
      return attempt(left - 1);
    });
    return attempt(TRIES);
  };
  syncBuiltinESMExports();
}
