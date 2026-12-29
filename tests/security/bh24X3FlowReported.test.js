import { it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { startIntel, makeProject, run } from './_cli.js';

let intel; let p;
beforeEach(async () => { intel = await startIntel(); p = makeProject(); });
afterEach(async () => { await intel.close(); p.cleanup(); });
const extra = () => path.join(p.root, '.ukit/storage/security/extra.json');
const stored = () => JSON.parse(fs.readFileSync(extra(), 'utf8')).findings;
const put = (n, o) => fs.writeFileSync(path.join(p.root, n), JSON.stringify(o));

it('importing the same report again keeps the triage and history of its finding', async () => {
  put('r.sarif', { version: '2.1.0', runs: [{ tool: { driver: { name: 'CorpScan', rules: [{ id: 'R1' }] } }, results: [{ ruleId: 'R1', level: 'error', message: { text: 'Open redirect' }, locations: [{ physicalLocation: { artifactLocation: { uri: 'src/routes/user.js' }, region: { startLine: 2 } } }] }] }] });
  await run(p, ['import', 'r.sarif']);
  await run(p, ['triage', stored()[0].id, 'accepted-risk', '--note', 'owner accepted: internal host only']);
  await run(p, ['import', 'r.sarif']);
  expect(stored()).toHaveLength(1);
  expect(stored()[0]).toMatchObject({ status: 'accepted-risk', triage: { note: 'owner accepted: internal host only' } });
  expect(stored()[0].history).toHaveLength(2);
});

it('recording a semantic finding that was marked fixed opens it again', async () => {
  put('rec.json', { scope: 'full', findings: [{ file: 'src/routes/user.js', line: 2, category: 'xss', title: 'x', severity: 'high', snippet: 'return x', message: 'm' }] });
  await run(p, ['record', 'rec.json']);
  const ex = JSON.parse(fs.readFileSync(extra(), 'utf8')); ex.findings[0].status = 'fixed'; fs.writeFileSync(extra(), JSON.stringify(ex));
  await run(p, ['record', 'rec.json']);
  expect(stored()).toHaveLength(1);
  expect(stored()[0].status).toBe('suspected');
});
