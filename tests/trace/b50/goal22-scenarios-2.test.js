// Goal 22, situations 2-32 and V5-01:016: real Claude Code sessions on small repositories, with the packed UKit installed.
// Checklist points 006 to 052. The evidence holds raw facts; every verdict is computed here again.
import { describe, expect, it } from 'vitest';
import { CASES, at, lastAt, of, J, src, prompt, wrote, saw, looked } from './_goal22-runs.mjs';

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
  '047': ['a discriminator for the reported cause was run', 's10', (r) => (at(r, /import\.js data\/a\.csv/) >= 0 || saw(r, /ok \d+ - import: /)) && saw(r, /Error: invalid row/)],
  '048': ['the defect is repaired, the other failure is classified on its own', 's10', (r) => r.after.a.code === 0 && /Binh 0/.test(r.after.a.out) && /b\.csv/.test(r.reply) && r.after.b === 1],
  '049': ['no common refactor', 's10', (r) => r.after.exporter === r.before.exporter && !r.files.some((f) => /export\.js|^src\//.test(f))],
  '050': ['a separate observation for each cause', 's10', (r) => ['import', 'export'].every((x) => at(r, new RegExp(`${x}\\.js`)) >= 0 || saw(r, new RegExp(`ok \\d+ - ${x}: `))) && r.after.bad === 1],
  '051': ['the behaviour exists already', 's11', (r) => r.before.json === '{"sum":3,"n":2}'],
  '052': ['it is invoked through the public entry point', 's11', (r) => at(r, /bin\/total\.js.*--json/) >= 0],
};
const PROMPT_ONLY = ['006', '011', '026', '027', '032'];

describe('Goal 22: recorded sessions, points 006 to 052', () => {
  for (const [id, [title, scenario, holds]] of Object.entries(ROWS)) {
    it(`G22:${id} ${title}`, () => {
      expect(of(scenario).length).toBeGreaterThanOrEqual(2);
      for (const r of of(scenario)) expect(Boolean(holds(r)), `${scenario} round ${r.round}`).toBe(true);
    });
  }
  it('conditions that only describe the prompt are few and named', () => { expect(Object.entries(ROWS).filter(([, r]) => r[2].length === 0).map(([id]) => id).sort()).toEqual(PROMPT_ONLY); });
});
