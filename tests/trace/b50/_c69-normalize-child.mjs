// Child of c69-2.test.js: asks for one English representation; the provider is the HTTP server of the test.
// argv = projectRoot missionId sha url staleMs waitMs
import { requestNormalized } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';

const [, , projectRoot, missionId, sha, url, staleMs, waitMs] = process.argv;
const r = await requestNormalized({
  projectRoot, missionId, sha, staleMs: Number(staleMs), waitMs: Number(waitMs), pollMs: 10,
  produce: async () => (await fetch(url, { method: 'POST' })).text(),
});
process.stdout.write(JSON.stringify({ status: r.status, english: r.record?.english, produced: Boolean(r.produced) }));
