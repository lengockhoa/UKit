// usage: node build-rows-b36.mjs <worktree>
// Mechanically builds the 6 lane rows maps (lane1-rows.json … lane6-rows.json) for apply-b36.mjs
// from the pool plan + the ledger. For every `| V5-XX:NNN | <master sentence> | …` table row it:
//   1. re-validates sha256(sentence) 16-hex prefix === plan textSha16 === ledger row textSha (refuses on mismatch),
//   2. confirms the ledger row is still 'partial' (already-done rows are excluded loudly),
//   3. finds the ONE driving it() literal title in that lane's tests/trace/b36/laneN-*.test.js
//      files that byte-contains the sentence AND the item id (bracket form `[V5-XX:NNN] …` and
//      colon form `V5-XX:NNN — "…"` both match — the check is containment, not a title grammar),
//      refusing on 0 or >1 matches,
// and emits {item, textSha, ref: "tests/trace/b36/<file>.test.js:<full title>"} rows.
// Verdicts are NOT decided here — audit-b36.json (built from the auditors' reports) carries them.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const wt = process.argv[2];
if (!wt) { console.error('usage: node build-rows-b36.mjs <worktree>'); process.exit(2); }
const B = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b36/';
const plan = readFileSync(`${B}pool-plan.md`, 'utf8');
const lanes = { lane1: [], lane2: [], lane3: [], lane4: [], lane5: [], lane6: [] };
// lane membership comes from the pool plan's `## Lane N —` sections
const laneSections = [...plan.matchAll(/^## (Lane \d) — ([^\n]*)$/gm)];
if (laneSections.length !== 6) { console.error(`build-rows: expected 6 lane sections, got ${laneSections.length}`); process.exit(1); }
const laneOf = (lineIdx) => {
  let cur = null;
  for (const s of laneSections) if (s.index <= lineIdx) cur = s[1].toLowerCase().replace(' ', '');
  return cur;
};
// table row: | V5-XX:NNN | sentence | `sha16` | gap | drive |
// the 6 POST-PUBLISH live rows carry a ` **POST-PUBLISH**` marker inside the id cell;
// cells are separated by ' | '; in-cell pipes are escaped as \| (unescaped before comparison)
const rowRe = /^\| (V5-\d+:\d+)(?: \*\*POST-PUBLISH\*\*)? \| (.+)$/gm;
const rowMatches = [...plan.matchAll(rowRe)];
const cellOf = (rest) => rest.split(' | ');
const problems = [];
// helper-built titles: lane1 wraps its titles via title('NNN', '<drive>') — the literal it() source
// does not contain the sentence, so fall back to the lane helper's SENTENCES table (byte-checked here)
const titleCallRe = (q) => new RegExp(`\\btitle\\((${'\\' + q})(\\d{3})${'\\' + q},\\s*`, 'g');
const sentencesOf = (lane) => {
  const src = readFileSync(`${wt}/tests/trace/b36/${lane}-helpers.mjs`, 'utf8');
  const table = src.match(/SENTENCES\s*=\s*\{([\s\S]*?)\n\}/);
  if (!table) return null;
  const map = {};
  for (const m of [...table[1].matchAll(/(['"])(\d{3})\1:\s*(['"])((?:\\.|(?!\3).)*?)\3/gs)]) {
    map[m[2]] = m[4].replace(/\\(['"`|])/g, '$1');
  }
  return map;
};
const helperCache = new Map();
for (const m of rowMatches) {
  const item = m[1];
  const lane = laneOf(m.index);
  if (!lane || !lanes[lane]) { problems.push(`row ${item} not under any lane section`); continue; }
  const cells = cellOf(m[2]);
  const sentence = cells[0].replace(/\\\|/g, '|').trim();
  const planSha = (cells[1] ?? '').replace(/[`]/g, '').trim();
  if (rowMatches.length !== 120) { /* checked after the loop */ }
  const sha16 = createHash('sha256').update(sentence, 'utf8').digest('hex').slice(0, 16);
  if (planSha && planSha !== sha16) { problems.push(`plan textSha16 mismatch ${item}: plan ${planSha} vs sentence ${sha16}`); continue; }
  const [row, id] = item.split(':');
  let j;
  try { j = JSON.parse(readFileSync(`${wt}/docs/release/v5-trace/${row}.json`, 'utf8')); }
  catch { problems.push(`missing ledger file ${row}.json for ${item}`); continue; }
  const q = j.requirements.find((r) => r.id === id);
  if (!q) { problems.push(`missing ledger id ${item}`); continue; }
  if (q.textSha !== sha16) { problems.push(`textSha mismatch ${item}: ledger ${q.textSha} vs sentence ${sha16}`); continue; }
  if (q.status !== 'partial') { problems.push(`ledger ${item} status is '${q.status}', expected partial`); continue; }
  const testFiles = readdirSync(`${wt}/tests/trace/b36`)
    .filter((f) => f.startsWith(`${lane}-`) && f.endsWith('.test.js'))
    .map((f) => `tests/trace/b36/${f}`);
  if (!testFiles.length) { problems.push(`no test files for ${lane} (row ${item})`); continue; }
  const hits = [];
  const stripped = sentence.replace(/^\[[^\]]+\]\s*/, '');
  for (const tf of testFiles) {
    const src = readFileSync(`${wt}/${tf}`, 'utf8');
    for (const t of [...src.matchAll(/\bit\((['"])((?:\\.|(?!\1).)*?)\1/gs)].map((x) => x[2].replace(/\\(['"`|])/g, '$1'))) {
      if (t.includes(item) && (t.includes(sentence) || t.includes(stripped))) hits.push({ tf, t });
    }
  }
  // helper-built title fallback (lane1 shape): it(title('NNN', '<drive>'), …) — the literal source
  // carries the id suffix, the sentence lives in the lane helper's SENTENCES table; accept only when
  // the helper sentence byte-equals the plan sentence and exactly one it(title(…) call exists for that id
  if (hits.length === 0) {
    const id3 = item.split(':')[1];
    if (!helperCache.has(lane)) helperCache.set(lane, sentencesOf(lane));
    const sent = helperCache.get(lane);
    if (!sent) problems.push(`row ${item}: no literal title and no parseable SENTENCES in ${lane}-helpers.mjs`);
    else if (sent[id3] !== sentence) problems.push(`row ${item}: helper SENTENCES[${id3}] does not byte-equal the plan sentence`);
    else {
      const calls = [];
      for (const tf of testFiles) {
        const src = readFileSync(`${wt}/${tf}`, 'utf8');
        for (const mm of [...src.matchAll(/\bit\(title\((['"])(\d{3})\1,\s*/g)]) calls.push({ tf, nnn: mm[2] });
      }
      const mine = calls.filter((c) => c.nnn === id3);
      if (mine.length === 1) hits.push({ tf: mine[0].tf, t: `title('${id3}', …) [helper-built, SENTENCES byte-checked]` });
    }
  }
  if (hits.length !== 1) { problems.push(`row ${item}: ${hits.length} driving it() titles found in ${lane} files (need exactly 1)`); continue; }
  lanes[lane].push({ item, textSha: sha16, ref: `${hits[0].tf}:${hits[0].t}` });
}
if (rowMatches.length !== 120) problems.unshift(`build-rows: expected 120 pool rows, got ${rowMatches.length}`);
if (problems.length) { console.error(problems.join('\n')); process.exit(1); }
for (const [lane, rows] of Object.entries(lanes)) {
  if (rows.length !== { lane1: 20, lane2: 18, lane3: 20, lane4: 20, lane5: 18, lane6: 24 }[lane]) {
    console.error(`build-rows: lane ${lane} resolved ${rows.length} rows (expected its pool size)`);
    process.exit(1);
  }
  writeFileSync(`${B}${lane}-rows.json`, JSON.stringify(rows, null, 2) + '\n');
  console.log(`${lane}: ${rows.length} rows`);
}
console.log('all 120 rows resolved with textSha identity + unique driving titles');
