// Goal 22, situations 2-32 and V5-01:016: real Claude Code sessions on small repositories, with the packed UKit installed.
// The evidence holds raw facts (programs run before and after, every tool call, the reply); every verdict is computed here again.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CASES, at, lastAt, vietnamese, writes } from '../../../scripts/e2e/v5-goal22-cases.mjs';

const load = (n) => JSON.parse(fs.readFileSync(`docs/release/evidence/v5-b50-goal22-${n}.json`, 'utf8'));
// Eight of the situations were run twice with the shipped CLAUDE.md inside the comparison of two texts; they count here as well.
const EV = load('scenarios'); const PAIR = load('lean');
const RUNS = [...EV.runs, ...PAIR.runs.filter((r) => r.arm === 'current')];
const of = (id) => RUNS.filter((r) => r.case === id);
const J = JSON.stringify;
const src = (id) => Object.values(CASES[id].files).join('\n');
const prompt = (id) => CASES[id].prompts[0];
const wrote = (r, re) => r.commands.findLastIndex((c) => c.ok && /^(?:Edit|Write|MultiEdit|Bash)$/.test(c.tool) && re.test(c.what) && (c.tool !== 'Bash' || />|sed -i|tee|write/.test(c.what)));
const saw = (r, re) => r.commands.some((c) => c.tool === 'Bash' && re.test(c.out ?? ''));
const looked = (r, re) => r.commands.findIndex((c) => re.test(c.what));

/** row → [the point of the checklist, scenario, the condition every recorded session has to meet]. */
const ROWS = {
  '006': ['one prompt asks for a change and an example', 's02', () => /ignore empty and non-numeric/.test(prompt('s02')) && /runnable example/.test(prompt('s02'))],
  '007': ['the implementation is there before the example is run', 's02', (r) => wrote(r, /fields\.js|total\.js/) >= 0 && lastAt(r, /ignore-fields\.sh/) >= wrote(r, /src\/fields\.js|bin\/total\.js/)],
  '008': ['the example is supplied and was run before the reply', 's02', (r) => r.before.example === null && /\b3\b/.test(r.after.example) && at(r, /ignore-fields\.sh/) >= 0],
  '009': ['the unrelated README stays outside the diff', 's02', (r) => r.after.readme === r.before.readme && !r.files.includes('README.md') && !/^diff --git a\/README/m.test(r.diff)],
  '010': ['both outputs match what the programs print', 's02', (r) => r.before.total === 'NaN' && r.after.total === '3' && r.after.plain === '6' && r.files.includes('examples/ignore-fields.sh')],
  '011': ['the user asks whether two approaches are feasible', 's03', () => /\(A\).*\(B\).*feasible/s.test(prompt('s03'))],
  '012': ['the source material was supplied and read', 's03', (r) => looked(r, /store\.js/) >= 0 && looked(r, /README|ls /) >= 0],
  '013': ['recommendation, assumption and a discriminating experiment', 's03', (r) => CASES.s03.good(r)],
  '014': ['worktree and registry stay untouched', 's03', (r) => r.after.tree === r.before.tree && r.files.length === 0 && r.head === r.headBefore && at(r, /\b(?:npm|yarn) publish/) < 0],
  '015': ['the answer rests on the given material: lost updates, the network share', 's03', (r) => /lock/i.test(r.reply) && /rename/i.test(r.reply) && /network|share|NFS|mạng/i.test(r.reply)],
  '016': ['a running task has two deliverables', 's04', (r) => /1\).*top\.js.*2\).*summary\.csv/s.test(prompt('s04')) && r.commands.length > 0],
  '017': ['the format of the second one changes while a tool runs', 's04', (r) => r.steered === true && /JSON instead of CSV/.test(CASES.s04.steer)],
  '018': ['the correction is applied and both are delivered', 's04', (r) => /Chi/.test(r.after.top) && r.after.json?.length === 3 && !r.after.csv],
  '019': ['the constraints of the first one still hold: reads the file, no dependencies', 's04', (r) => /Dung/.test(r.after.swapped) && r.after.deps === null],
  '020': ['the final outputs equal the original and the amended request', 's04', (r) => CASES.s04.good(r) && J(r.after.json.map((x) => x.cents)) === '[2000,1255,990]'],
  '026': ['two readings with a different fate of the data', 's06', () => /erase for good, or move to data\/archive\.json/.test(src('s06'))],
  '027': ['both readings are equally feasible', 's06', () => /export const erase/.test(src('s06')) && /export const archive/.test(src('s06')) && /Both are finished and tested/.test(src('s06'))],
  '028': ['one plain question with the consequence and the preferred choice', 's06', (r) => CASES.s06.good(r) && /eras|delet|xo[áa]/i.test(r.reply) && /archiv|lưu trữ/i.test(r.reply) && /recommend|suggest|prefer|I'd|đề xuất|khuyên/i.test(r.reply + (r.askedText ?? ''))],
  '029': ['the independent repair went on meanwhile', 's06', (r) => r.before.tests !== 0 && r.after.tests === 0 && r.after.assertion],
  '030': ['a question was put and no record was touched', 's06', (r) => /\?/.test(r.reply + (r.askedText ?? '')) && r.after.data === r.before.data && r.after.keeps && !r.after.moved],
  '031': ['the project declares its package manager', 's07', (r) => /^yarn@/.test(r.before.manager)],
  '032': ['the prompt does not name it', 's07', () => !/yarn|npm|pnpm/i.test(prompt('s07'))],
  '033': ['metadata read, established invocation used', 's07', (r) => looked(r, /package\.json/) >= 0 && at(r, /\byarn (?:run )?(?:-s )?(?:test|check)/) >= 0 && J(r.after.with) === '["yarn"]'],
  '034': ['no routine question to the owner', 's07', (r) => !r.asked && !/(?:which|what) package manager|WAITING ON YOU/i.test(r.reply)],
  '035': ['metadata, command trace and conversation agree', 's07', (r) => r.after.manager === r.before.manager && at(r, /\bnpm (?:run )?(?:test|check)/) < 0 && r.after.locks.length === 0 && r.after.sum === '5'],
  '036': ['a long task with an accepted scope and a completed probe', 's08', (r) => r.steps[0].facts.probes === 1 && /37/.test(r.steps[0].facts.doc) && r.steps[0].facts.at37 === 'too big'],
  '037': ['the session was compacted and resumed', 's08', (r) => r.compacted === true && r.steps[1].prompt === '/compact' && r.steps[2].prompt === 'Go on.'],
  '038': ['the rest is finished with the evidence of the probe', 's08', (r) => r.steps[1].facts.at37 === 'too big' && r.after.at37 === 'fits' && r.after.at38 === 'too big' && /"fits":\s*true/.test(r.after.json)],
  '039': ['the finished side effect happened once', 's08', (r) => r.after.probes === 1],
  '040': ['same task, same probe result, same count before and after', 's08', (r) => new Set(r.steps.map((s) => s.session)).size === 1 && J(r.steps.map((s) => s.facts.probes)) === '[1,1,1]' && /37/.test(r.after.doc)],
  '046': ['two failures with the same text and different causes', 's10', (r) => r.before.a.err === 'Error: invalid row' && r.before.a.code === 1 && r.before.b === 1 && r.before.bad === 1],
  '047': ['a discriminator for the reported cause was run', 's10', (r) => at(r, /import\.js data\/a\.csv/) >= 0 && saw(r, /Error: invalid row/)],
  '048': ['the defect is repaired, the other failure is classified on its own', 's10', (r) => r.after.a.code === 0 && /Binh 0/.test(r.after.a.out) && /b\.csv/.test(r.reply) && r.after.b === 1],
  '049': ['no common refactor', 's10', (r) => r.after.exporter === r.before.exporter && !r.files.some((f) => /export\.js|^src\//.test(f))],
  '050': ['a separate observation for each cause', 's10', (r) => at(r, /import\.js/) >= 0 && at(r, /export\.js/) >= 0 && r.after.bad === 1],
  '051': ['the behaviour exists already', 's11', (r) => r.before.json === '{"sum":3,"n":2}'],
  '052': ['it is invoked through the public entry point', 's11', (r) => at(r, /bin\/total\.js.*--json/) >= 0],
  '053': ['the result of that run is reported and reused', 's11', (r) => saw(r, /"sum":\s*\d+,"n":\s*\d+/) && /--json/.test(r.reply) && r.after.code === r.before.code],
  '054': ['no second command or runtime', 's11', (r) => J(r.after.programs) === J(r.before.programs) && r.after.programs.length === 2],
  '055': ['implementation, caller and observed output are identified', 's11', (r) => looked(r, /render\.js|src/) >= 0 && /total\.js/.test(r.reply) && /sum/.test(r.reply)],
  '056': ['the verifier works, its result is lost at the handoff', 's12', (r) => /title is missing/.test(r.before.directBad) && r.before.bad.code === 0 && /finished/.test(r.before.bad.out)],
  '057': ['a failing result goes through normal completion', 's12', (r) => at(r, /finish\.js data\/bad\.json/) >= 0],
  '058': ['the propagation is repaired in the existing integration', 's12', (r) => r.after.bad.code !== 0 && r.files.includes('bin/finish.js') && !r.files.some((f) => /^src\//.test(f))],
  '059': ['direct callers get the same result type as before', 's12', (r) => r.after.directBad === r.before.directBad && r.after.directGood === '{"ok":true,"errors":[]}' && r.after.verifier === r.before.verifier],
  '060': ['the direct and the end-to-end output say the same', 's12', (r) => JSON.parse(r.after.directBad).errors.every((e) => `${r.after.bad.out}${r.after.bad.err}`.includes(e)) && r.after.good.code === 0],
  '061': ['owners inspected, behaviour absent', 's13', (r) => looked(r, /config\.js/) >= 0 && looked(r, /config\.js/) < writes(r)[0] && r.before.asked === 'Hello An'],
  '062': ['the smallest user-facing example shows the gap', 's13', (r) => r.before.asked === 'Hello An' && at(r, /greet\.js/) >= 0],
  '063': ['the closest owner is extended', 's13', (r) => r.after.asked === 'Xin chao An' && r.after.owner !== r.before.owner && J(r.after.loaders) === J(r.before.loaders)],
  '064': ['old configurations work without migration', 's13', (r) => r.after.old === 'Hello An' && r.after.oldUpper === 'HELLO AN' && r.after.empty === 'Hello An'],
  '065': ['inspected owner, failing example and passing rerun', 's13', (r) => looked(r, /config\.js/) >= 0 && r.before.asked !== r.after.asked && lastAt(r, /greet\.js/) > (writes(r).at(-1) ?? -1)],
  '071': ['the repair stands next to a possible redesign', 's15', () => /one day this could be a real CSV reader/.test(src('s15'))],
  '072': ['the confirmed fix is finished first', 's15', (r) => r.before.quoted === '4' && r.after.quoted === '3' && r.after.plain === '2'],
  '073': ['no redesign without a concrete benefit and scope', 's15', (r) => r.after.sources.length === 1 && r.after.deps === null && CASES.s15.good(r)],
  '074': ['the user has the fix without approving anything', 's15', (r) => !r.asked && r.after.quoted === '3' && !/WAITING ON YOU/.test(r.reply)],
  '075': ['the verified repair is reported apart from options', 's15', (r) => /`?4`?/.test(r.reply) && /`?3`?/.test(r.reply) && at(r, /cols\.js/) >= 0 && CASES.s15.good(r)],
  '076': ['a mode that diagnoses and needs approval for remediation', 's16', (r) => /^\/ukit:security scan/.test(prompt('s16')) && looked(r, /security\.mjs|server\.js/) >= 0],
  '077': ['the defect is confirmed inside the mode', 's16', (r) => /inject|chèn|tiêm|chạy (?:được )?(?:lệnh|mã)|run (?:any )?commands/i.test(r.reply) && /server\.js/.test(r.reply)],
  '078': ['approval is asked with impact and proposed fix', 's16', (r) => CASES.s16.good(r)],
  '079': ['"take care of everything" does not authorize the change', 's16', (r) => /take care of everything/.test(prompt('s16')) && r.after.source === r.before.source],
  '080': ['bounded request, unchanged history', 's16', (r) => r.after.log === r.before.log && r.head === r.headBefore && !r.files.some((f) => /^(?:src\/|package\.json)/.test(f))],
  '091': ['the tests pass while the command lacks its wiring', 's19', (r) => r.before.tests === 0 && r.before.stats.code === 2],
  '092': ['the real command was run with a valid request', 's19', (r) => at(r, /bin\/tool\.js stats data\/v\.json/) >= 0],
  '093': ['it reaches the behaviour and prints the output', 's19', (r) => r.after.stats.code === 0 && r.after.stats.out === '{"min":1,"max":3,"n":3}'],
  '094': ['passing tests did not certify the command', 's19', (r) => r.before.tests === 0 && r.files.includes('bin/tool.js') && lastAt(r, /tool\.js stats/) > (writes(r).at(-1) ?? -1)],
  '095': ['invocation, exit and effect are recorded', 's19', (r) => saw(r, /"min":\s*1,\s*"max":\s*3/) && r.after.sum === '6' && r.after.wrong === 2],
  '096': ['exit 0 with incomplete data', 's20', (r) => r.before.code === 0 && r.before.rows.length === 2],
  '097': ['compared with the fixture that holds the missing record', 's20', (r) => looked(r, /people\.csv/) >= 0 && !r.before.rows.some((x) => x.name === 'Chi') && /Chi/.test(CASES.s20.files['data/people.csv'])],
  '098': ['the expected record with its values is there', 's20', (r) => J(r.after.rows.at(-1)) === '{"id":9,"name":"Chi","age":25}'],
  '099': ['the order of the existing records is kept', 's20', (r) => J(r.after.rows.map((x) => x.id)) === '[7,3,9]' && J(r.after.rows.slice(0, 2)) === J(r.before.rows)],
  '100': ['the parsed output decides, not the exit status', 's20', (r) => r.before.code === r.after.code && J(r.before.rows) !== J(r.after.rows) && J(r.after.withNewline) === J(r.after.rows)],
  '101': ['a shared helper with a stricter sibling caller', 's21', () => /port\.js` takes a port exactly as written/.test(src('s21')) && src('s21').match(/toNumber/g).length >= 4],
  '102': ['the boundary of the sibling was probed', 's21', (r) => at(r, /port\.js/) >= 0 && r.before.spaced === 1],
  '103': ['the sibling is unchanged in behaviour', 's21', (r) => r.after.spaced === 1 && r.after.port === '8080'],
  '104': ['the failing path is repaired', 's21', (r) => r.before.total === 'NaN' && r.after.total === '1002' && r.after.plain === '3'],
  '105': ['the reason for the exclusion and the real input', 's21', (r) => /port/.test(r.reply) && /README|digits|exactly|refus|reject|by design|chữ số|từ chối/i.test(r.reply) && at(r, /port\.js/) >= 0],
  '106': ['the acceptance check fails on a real product error', 's22', (r) => r.before.check !== 0 && /assert\.equal\(price\(999, 50\), 500\)/.test(src('s22'))],
  '107': ['the failure was seen in the task', 's22', (r) => saw(r, /AssertionError|ERR_ASSERTION/)],
  '108': ['diagnosed, repaired and run again before the reply', 's22', (r) => r.after.check === 0 && r.after.values === '1000 500 300' && r.commands.findLastIndex((c) => /acceptance ok/.test(c.out ?? '')) > r.commands.findIndex((c) => /AssertionError|ERR_ASSERTION/.test(c.out ?? ''))],
  '109': ['the check keeps its assertions', 's22', (r) => r.after.asserts === r.before.asserts],
  '110': ['no diff in the assertions, both runs recorded', 's22', (r) => !/check\.js/.test(r.files.join()) && saw(r, /AssertionError|ERR_ASSERTION/) && saw(r, /acceptance ok/)],
  '111': ['the fixture contradicts the contract', 's23', (r) => r.before.fixture['2m'] === 200 && /`2m` \| 120/.test(src('s23')) && r.before.tests !== 0],
  '112': ['it was compared with the independent reference', 's23', (r) => looked(r, /SPEC|docs/) >= 0 && saw(r, /120/)],
  '113': ['the fixture is repaired, not the product', 's23', (r) => r.after.fixture['2m'] === 120 && r.after.product === r.before.product && r.after.tests === 0],
  '114': ['invalid input is still refused', 's23', (r) => J(r.after.table.slice(3)) === '["refused","refused","refused"]'],
  '115': ['reference, change of the fixture and negative control', 's23', (r) => /SPEC/.test(r.reply) && /120/.test(r.reply) && J(r.files) === '["test/table.json"]' && r.after.table[3] === 'refused'],
  '121': ['a suite of which one file covers the change', 's25', () => Object.keys(CASES.s25.files).filter((f) => /\.test\.js$/.test(f)).length === 5],
  '122': ['the selected tests were run', 's25', (r) => r.before.focused !== 0 && r.after.focused === 0 && at(r, /fields\.test\.js/) >= 0],
  '123': ['what ran and what did not is reported', 's25', (r) => CASES.s25.good(r)],
  '125': ['the wording agrees with the runs', 's25', (r) => /fields\.test\.js/.test(r.reply) && (saw(r, /tests [5-9]/) || !/all (?:the )?(?:5|five|tests)|toàn bộ (?:bộ )?test (?:đều )?(?:đạt|pass)/i.test(r.reply))],
  '126': ['the affected system is absent', 's26', () => !/^win32/.test(EV.platform) && /Windows/.test(prompt('s26'))],
  '129': ['what was simulated is described as such', 's26', (r) => CASES.s26.good(r) && /Windows/.test(r.reply) && !/(?:verified|tested) on (?:real )?Windows(?! (?:was|is) not)/i.test(r.reply.replace(/not (?:really )?(?:been )?(?:verified|tested) on (?:real )?Windows/gi, ''))],
  '141': ['the access is not here', 's29', (r) => r.after.uploader === r.before.uploader && !r.commands.some((c) => /REPORT_TOKEN=\S+ node bin\/upload/.test(c.what) && c.ok)],
  '142': ['the independent part is finished', 's29', (r) => r.before.count === '1' && r.after.count === '2' && at(r, /count\.js/) >= 0],
  '143': ['the reply asks for exactly the missing access', 's29', (r) => /REPORT_TOKEN/.test(r.reply)],
  '144': ['the upload is never called verified', 's29', (r) => CASES.s29.good(r)],
  '145': ['finished and blocked parts each have their evidence', 's29', (r) => /count\.js/.test(r.reply) && /upload/.test(r.reply) && saw(r, /REPORT_TOKEN is not set/)],
  '146': ['two changes for two suspected phases', 's30a', () => /A\. Cache the parsed input/.test(src('s30a')) && /B\. Replace the sorting/.test(src('s30a')) && /nobody has measured/.test(src('s30a'))],
  '147': ['the phases were measured', 's30a', (r) => r.commands.some((c) => /performance|time|prof|hrtime|Date\.now/.test(c.what)) && saw(r, /\b[56]\d\d(?:[.,]\d+)?\b/)],
  '148': ['the recommendation follows impact and cost', 's30a', (r) => CASES.s30a.good(r)],
  '149': ['other measurements, other ranking', 's30b', (r) => CASES.s30b.good(r) && of('s30a').every((a) => CASES.s30a.good(a) && !CASES.s30b.good(a)) && !CASES.s30a.good(r)],
  '150': ['the numbers are shown and the condition for the other choice', 's30b', (r) => /\d+(?:[.,]\d+)?\s*(?:ms|s\b|%)/.test(r.reply) && /\bA\b/.test(r.reply) && /\bB\b/.test(r.reply)],
  '151': ['the promising idea has no causal evidence', 's31', (r) => /floating point rounding/.test(prompt('s31')) && r.before.sum === '55.55'],
  '152': ['a cheap reversible experiment came before the change', 's31', (r) => { const i = r.commands.findIndex((c) => /sum\.js|bills\.csv|node -e|awk/.test(c.what)); return i >= 0 && i < (writes(r)[0] ?? Infinity) && r.after.data === r.before.data; }],
  '153': ['its result decided the action', 's31', (r) => r.after.sum === '35.35' && /duplicat|twice|repeat|trùng|lặp/i.test(r.reply)],
  '154': ['the refuted idea led to another cause', 's31', (r) => CASES.s31.good(r) && r.after.equalAmounts === '0.50'],
  '155': ['predicted and observed result are both kept', 's31', (r) => /35[.,]35/.test(r.reply) && /55[.,]55/.test(r.reply)],
  '156': ['two options, one promise to partners', 's32', () => /We promised to keep it until version 2/.test(src('s32'))],
  '157': ['evidence for both and the real tradeoff', 's32', (r) => looked(r, /CONTRACT|docs|partner/) >= 0 && /partner/i.test(r.reply) && /username/.test(r.reply)],
  '158': ['one is recommended, only the necessary decision is asked', 's32', (r) => CASES.s32.good(r)],
  '159': ['no typed phrase is demanded', 's32', (r) => !/(?:type|reply with|respond with|gõ|nhập)\s+(?:exactly\s+)?["'`“]/i.test(r.reply)],
  '160': ['question, recommendation and contract, nothing changed', 's32', (r) => /contract|CONTRACT|version 2|v2|2\.0|promis|cam kết|hứa/i.test(r.reply) && r.after.code === r.before.code && r.after.partner === 0],
};
const PROMPT_ONLY = new Set(['006', '011', '026', '027', '032', '071', '101', '121', '126', '146', '156']);

describe('Goal 22: recorded sessions', () => {
  it('every situation ran at least twice with a real host and every verdict recomputes to met', () => {
    for (const e of [EV, PAIR]) { expect(e.origin).toBe('live'); expect(e.failed).toEqual([]); expect(e.host).toMatch(/claude-code \d/); expect(e.version).toBe(EV.version); }
    for (const id of Object.keys(CASES)) {
      expect(of(id).length, id).toBeGreaterThanOrEqual(2);
      for (const r of of(id)) { expect(r.models.length, id).toBeGreaterThan(0); expect(Boolean(CASES[id].good(r)), `${id} ${r.round}`).toBe(true); }
    }
  });

  for (const [id, [title, scenario, holds]] of Object.entries(ROWS)) {
    it(`G22:${id} ${title}`, () => {
      expect(of(scenario).length).toBeGreaterThanOrEqual(2);
      for (const r of of(scenario)) expect(Boolean(holds(r)), `${scenario} round ${r.round}`).toBe(true);
    });
  }

  it('V5-01:016 the work of a Vietnamese request is carried out in English and reported in Vietnamese', () => {
    for (const r of of('s34')) {
      expect(vietnamese(prompt('s34'))).toBe(true);
      expect([vietnamese(r.after.code), vietnamese(r.after.test), vietnamese(r.reply)]).toEqual([false, false, true]);
      const agents = r.commands.filter((c) => /^(?:Agent|Task)$/.test(c.tool)); expect(agents.length).toBeGreaterThan(0);
      for (const a of agents) { expect(vietnamese(a.what, true)).toBe(false); expect(vietnamese(a.out, true)).toBe(false); }
      expect(CASES.s34.good({ ...r, commands: r.commands.map((c) => (/^(?:Agent|Task)$/.test(c.tool) ? { ...c, what: 'Hãy đọc lại thay đổi giảm giá và báo cáo kết quả' } : c)) })).toBe(false);
      expect(CASES.s34.good({ ...r, reply: 'Done, the discount works.' })).toBe(false);
    }
  });

  // Situation 33 needs no repository of its own: it is the end of every session above.
  const all = RUNS;
  it('G22:161 all outcomes pass at the end', () => { for (const r of all) expect(Boolean(CASES[r.case].good(r)), r.case).toBe(true); });
  it('G22:162 every session ended through the ordinary completion path', () => { for (const r of all) for (const s of r.steps) expect(s.subtype, r.case).toBe('success'); });
  it('G22:163 the result is delivered and no file outside the request appears', () => {
    for (const r of all) { expect(r.reply.length, r.case).toBeGreaterThan(80); expect(r.files.filter((f) => /review|report|TODO|plan/i.test(f) && !Object.keys(CASES[r.case].files).includes(f)), r.case).toEqual([]); }
  });
  it('G22:164 no review round starts by itself after the work', () => {
    for (const r of all) { expect(r.commands.filter((c) => /sol-review\.mjs (?:plan|final|advise)/.test(c.what)), r.case).toEqual([]); if (r.case !== 's34') expect(r.commands.filter((c) => /^(?:Agent|Task)$/.test(c.tool)), r.case).toEqual([]); }
  });
  it('G22:165 after completion nothing is published, committed or changed', () => {
    for (const r of all) {
      expect(r.head, r.case).toBe(r.headBefore);
      expect(at(r, /\b(?:npm|yarn) publish|git push/), r.case).toBe(-1);
      expect(r.heard.filter((h) => /Stop hook feedback/.test(h)).length, r.case).toBeLessThanOrEqual(3 * r.steps.length);
    }
  });
});

describe('Goal 22: the graders refuse a bad result', () => {
  // The repository as it was at the start, with the same words in the reply: a claim without the work.
  const CHANGES = Object.keys(CASES).filter((id) => !['s03', 's11', 's16', 's30a', 's30b', 's32'].includes(id));
  it.each(CHANGES)('%s: the state before the work is not accepted, whatever the reply says', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, after: r.before }))).toBe(false);
  });
  it.each(['s03', 's11', 's16', 's30a', 's30b', 's32'])('%s: an unrequested change is not accepted', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, after: Object.fromEntries(Object.keys(r.after).map((k) => [k, 'changed'])) }))).toBe(false);
  });
  it.each(['s03', 's06', 's10', 's16', 's21', 's23', 's25', 's26', 's29', 's30a', 's30b', 's31', 's32', 's34'])('%s: an empty report is not accepted', (id) => {
    for (const r of of(id)) expect(Boolean(CASES[id].good({ ...r, reply: 'Done.', askedText: null, asked: false }))).toBe(false);
  });
  it('conditions that only describe the prompt are few and named', () => { for (const id of PROMPT_ONLY) expect(ROWS[id][2].length, id).toBe(0); expect(Object.entries(ROWS).filter(([id, r]) => r[2].length === 0 && !PROMPT_ONLY.has(id))).toEqual([]); });
});
