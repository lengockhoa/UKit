// Barrier child: places the host's prebuilt native artifact through the real packaging
// selector (src/native/prebuilds.js installNativePrebuild) after every sibling is loaded.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [barrier, index, jobJson] = process.argv.slice(2);
const job = JSON.parse(jobJson);
fs.writeFileSync(path.join(barrier, `ready-${index}`), '1');
const end = Date.now() + 20000;
while (!fs.existsSync(path.join(barrier, 'go'))) {
  if (Date.now() > end) { console.log(JSON.stringify({ status: 'barrier-timeout' })); process.exit(0); }
  await new Promise((r) => setTimeout(r, 10));
}
const mod = await import(pathToFileURL(job.prebuildsModule).href);
const result = await mod.installNativePrebuild({ packageRoot: job.packageRoot, projectRoot: job.projectRoot });
console.log(JSON.stringify(result));
