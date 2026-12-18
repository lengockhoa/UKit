// Child process for the b27 lane C safe-patch tests (no test cases). Loads the real safe-patch module, signals readiness,
// blocks on a barrier file, then applies ONE patch so N processes contend at the same instant.
// argv: <jsonSpec>  spec = { root, barrier, idx, file, anchor, old, new, delayMs?, expectSha?, contextLines?, module? (absolute safe-patch.mjs path; default = template copy) }
// stdout: one JSON line { ok, receipt | error, enter?, leave? } (enter/leave = ms inside the locked read->write section).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const spec = JSON.parse(process.argv[2]);
const { applySafePatch } = await import(pathToFileURL(spec.module ?? path.join(process.cwd(), 'template_project', '.claude', 'ukit', 'index', 'safe-patch.mjs')).href);
fs.writeFileSync(path.join(spec.barrier, `ready-${spec.idx}`), '1');
const sleeper = new Int32Array(new SharedArrayBuffer(4));
const deadline = Date.now() + 25000;
while (!fs.existsSync(path.join(spec.barrier, 'go')) && Date.now() < deadline) Atomics.wait(sleeper, 0, 0, 1);

let enter = null;
const beforeCommit = spec.delayMs
  ? async () => {
    enter = Date.now();
    if (spec.holdSignal) fs.writeFileSync(spec.holdSignal, '1');
    await new Promise((r) => setTimeout(r, spec.delayMs));
  }
  : undefined;
try {
  const receipt = await applySafePatch({
    projectRoot: spec.root,
    filePath: spec.file,
    anchor: spec.anchor,
    oldString: spec.old,
    newString: spec.new,
    contextLines: spec.contextLines ?? 50,
    expectSha: spec.expectSha,
    beforeCommit,
  });
  process.stdout.write(`${JSON.stringify({ ok: true, receipt, enter, leave: Date.now() })}\n`);
} catch (error) {
  process.stdout.write(`${JSON.stringify({ ok: false, error: String(error?.message || error), enter, leave: Date.now() })}\n`);
}
