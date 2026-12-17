// Child for the b28 lane A attribution test (no test cases). A REAL separate process that
// acquires the index-build lock exactly the way index-core's buildCodeIndex does — through
// the real async-lock module, same lock path and owner protocol — holds the critical
// section open while signalled, then releases. It stamps the acquired owner into readyDir
// so the test can attribute the in-flight section to this process.
// argv: <root> <readyDir>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, readyDir] = process.argv.slice(2);
const indexDirPath = path.join(root, '.cache', 'index');
fs.mkdirSync(indexDirPath, { recursive: true });
const { withAsyncLock } = await import(pathToFileURL(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', 'template_project', '.claude', 'ukit', 'runtime', 'async-lock.mjs')).href);

// Same lock base buildCodeIndex uses: getIndexDir(root) + 'index-build'.
const outcome = await withAsyncLock(path.join(indexDirPath, 'index-build'), { deadlineMs: 60000 }, async () => {
  // Inside the critical section: read the owner stamp the lock just wrote and hand it to
  // the test, then hold until released.
  const owner = JSON.parse(fs.readFileSync(path.join(indexDirPath, 'index-build.lock', 'owner'), 'utf8'));
  fs.writeFileSync(path.join(readyDir, 'owner.json'), JSON.stringify(owner));
  const deadline = Date.now() + 20000;
  while (!fs.existsSync(path.join(readyDir, 'go')) && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
  return 'held';
});
fs.writeFileSync(path.join(readyDir, 'done.json'), JSON.stringify(outcome));
