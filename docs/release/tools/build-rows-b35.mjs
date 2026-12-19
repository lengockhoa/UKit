// usage: node build-rows-b35.mjs <worktree>
// Mechanically builds the 4 lane rows maps (lane1-rows.json … lane4-rows.json) for apply-b35.mjs
// from the pool plan + the ledger. For every `#### V5-XX:NNN — <master sentence>` row it:
//   1. re-validates sha256(sentence) 16-hex prefix === ledger row textSha (refuses on mismatch),
//   2. confirms the ledger row is still 'partial' (already-done rows are excluded loudly),
//   3. finds the ONE driving it() literal title in that lane's tests/trace/b35/laneN-*.test.js
//      files that byte-contains the sentence (refuses on 0 or >1 matches),
// and emits {item, textSha, ref: "tests/trace/b35/<file>.test.js:<full title>"} rows.
// Verdicts are NOT decided here — audit-b35.json (built from the auditors' reports) carries them.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const wt = process.argv[2];
if (!wt) { console.error('usage: node build-rows-b35.mjs <worktree>'); process.exit(2); }
const B = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b35/';
const plan = readFileSync(`${B}pool-plan.md`, 'utf8');
const lanes = { lane1: [], lane2: [], lane3: [], lane4: [] };
// lane membership comes from the pool plan's `### Lane N —` sections
const laneSections = [...plan.matchAll(/^### (Lane \d) — ([^\n]*)$/gm)];
if (laneSections.length !== 4) { console.error(`build-rows: expected 4 lane sections, got ${laneSections.length}`); process.exit(1); }
const laneOf = (lineIdx) => {
  let cur = null;
  for (const s of laneSections) if (s.index <= lineIdx) cur = s[1].toLowerCase().replace(' ', '');
  return cur;
};
const rowRe = /^#### (V5-\d+:\d+) — (.+)$/gm;
const rowMatches = [...plan.matchAll(rowRe)];
if (rowMatches.length !== 75) { console.error(`build-rows: expected 75 pool rows, got ${rowMatches.length}`); process.exit(1); }
const testFiles = {};
for (const lane of Object.keys(lanes)) {
  testFiles[lane] = readdirSync(`${wt}/tests/trace/b35`)
    .filter((f) => f.startsWith(`${lane}-`) && f.endsWith('.test.js'))
    .map((f) => `tests/trace/b35/${f}`);
  if (!testFiles[lane].length) { console.error(`build-rows: no test files for ${lane}`); process.exit(1); }
}
const titleCache = new Map();
const titlesOf = (tf) => {
  if (!titleCache.has(tf)) {
    const src = readFileSync(`${wt}/${tf}`, 'utf8');
    titleCache.set(tf, [...src.matchAll(/\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs)].map((m) => m[2].replace(/\\(['"`])/g, '$1')));
  }
  return titleCache.get(tf);
};
const problems = [];
for (const m of rowMatches) {
  const item = m[1], sentence = m[2].trim();
  const lane = laneOf(m.index);
  if (!lane || !lanes[lane]) { problems.push(`row ${item} not under any lane section`); continue; }
  const [row, id] = item.split(':');
  const sha16 = createHash('sha256').update(sentence, 'utf8').digest('hex').slice(0, 16);
  let j;
  try { j = JSON.parse(readFileSync(`${wt}/docs/release/v5-trace/${row}.json`, 'utf8')); }
  catch { problems.push(`missing ledger file ${row}.json for ${item}`); continue; }
  const q = j.requirements.find((r) => r.id === id);
  if (!q) { problems.push(`missing ledger id ${item}`); continue; }
  if (q.textSha !== sha16) { problems.push(`textSha mismatch ${item}: ledger ${q.textSha} vs sentence ${sha16}`); continue; }
  if (q.status !== 'partial') { problems.push(`ledger ${item} status is '${q.status}', expected partial`); continue; }
  const hits = [];
  for (const tf of testFiles[lane]) for (const t of titlesOf(tf)) {
    if (t.includes(sentence) && t.includes(item)) hits.push({ tf, t });
  }
  if (hits.length !== 1) { problems.push(`row ${item}: ${hits.length} driving it() titles found in ${lane} files (need exactly 1)`); continue; }
  lanes[lane].push({ item, textSha: sha16, ref: `${hits[0].tf}:${hits[0].t}` });
}
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
for (const [lane, rows] of Object.entries(lanes)) {
  if (rows.length !== { lane1: 24, lane2: 20, lane3: 17, lane4: 14 }[lane]) {
    console.error(`build-rows: lane ${lane} resolved ${rows.length} rows (expected its pool size)`);
    process.exit(1);
  }
  writeFileSync(`${B}${lane}-rows.json`, JSON.stringify(rows, null, 2) + '\n');
  console.log(`${lane}: ${rows.length} rows`);
}
console.log('all 75 rows resolved with textSha identity + unique driving titles');
