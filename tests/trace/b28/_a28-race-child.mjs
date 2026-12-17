// Child for the b28 lane A race tests (no test cases). Signals readiness on a barrier dir,
// blocks on the barrier file, then runs the REAL index CLI module (query or refresh) so
// separate OS processes hit the index scope controls at the same instant.
// argv: <barrierDir> <mode: "query <text>" | "refresh"> <cliName> <root>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [barrierDir, mode, cliName, root] = process.argv.slice(2);
fs.writeFileSync(path.join(barrierDir, `ready-${process.pid}`), '1');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const deadline = Date.now() + 20000;
while (!fs.existsSync(path.join(barrierDir, 'go')) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 1);
const cliPath = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', 'template_project', '.claude', 'ukit', 'index', cliName);
process.argv = [process.argv[0], cliPath, ...(mode === 'refresh' ? [] : [mode.replace(/^query\s+/, '')]), '--root', root];
await import(pathToFileURL(cliPath).href);
