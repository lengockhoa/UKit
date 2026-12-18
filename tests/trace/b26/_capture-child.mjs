// Child process for a-concurrent-processes.test.js (no test cases). Loads the real mission-capture hook, signals readiness,
// blocks on a barrier file, then runs one UserPromptSubmit payload through the hook so N processes contend at once.
// argv: <projectRoot> <barrierDir> <index> <payloadJson>
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [projectRoot, barrierDir, index, payloadJson] = process.argv.slice(2);
const hookUrl = pathToFileURL(path.join(process.cwd(), 'template_project', '.claude', 'hooks', 'mission-capture.mjs')).href;
const { runHook } = await import(hookUrl);
await import(pathToFileURL(path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'runtime', 'mission', 'hooks.mjs')).href); // warm the module graph
fs.writeFileSync(path.join(barrierDir, `ready-${index}`), '1');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const deadline = Date.now() + 20000;
while (!fs.existsSync(path.join(barrierDir, 'go')) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 1);
const res = await runHook({ projectRoot, deadlineMs: 8000, env: {}, payload: JSON.parse(payloadJson) });
process.stdout.write(JSON.stringify({ code: res.code }));
