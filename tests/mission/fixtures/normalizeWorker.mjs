// Child process for normalizeConcurrency.test.js: argv = projectRoot missionId sha [staleMs]
import fs from 'node:fs';
import path from 'node:path';
import { requestNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
const [projectRoot, missionId, sha, staleArg] = process.argv.slice(2);
const dir = path.join(missionDir(projectRoot, missionId), 'invocations');
const r = await requestNormalized({
  projectRoot, missionId, sha, waitMs: 8000, pollMs: 20, ...(staleArg ? { staleMs: Number(staleArg) } : {}),
  produce: async () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, `call-${process.pid}`), '1'); await new Promise((x) => setTimeout(x, 400)); return 'English representation.'; },
});
process.stdout.write(JSON.stringify({ status: r.status, english: r.record?.english, produced: !!r.produced }));
