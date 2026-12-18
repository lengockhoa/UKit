// Child process for a-identity-concurrency.test.js (no test cases). Signals readiness, blocks on a barrier file, then runs the
// real query-index CLI module so N processes hit the stale-index check at the same instant.
// argv: <barrierDir> <index> <queryIndexPath> <root> <queryText>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [barrierDir, index, cliPath, root, queryText] = process.argv.slice(2);
fs.writeFileSync(path.join(barrierDir, `ready-${index}`), '1');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const deadline = Date.now() + 20000;
while (!fs.existsSync(path.join(barrierDir, 'go')) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 1);
process.argv = [process.argv[0], cliPath, queryText, '--root', root];
await import(pathToFileURL(cliPath).href);
