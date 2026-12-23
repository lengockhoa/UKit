// The verification code UKit shipped in 4.0.1 beside the code that replaced it, on the same inputs, for l2-replaced.test.js.
//   node tests/trace/b48/l2-replaced.mjs                 writes the record (needs the history of the repository)
//   node tests/trace/b48/l2-replaced.mjs --answers <dir> prints what the UKit tree in <dir> answers
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
export const ROOT = path.resolve(path.dirname(SELF), '..', '..', '..');
export const RECORD = 'docs/release/evidence/v5-b48-l2-replaced.json';
export const V4 = '7643fb23c61be8d13a03a165281eae1aa38b0dcd'; // v4.0.1
const INDEX = 'template_project/.claude/ukit/index';
/** File names that decide, plan, run or judge a verification. */
export const VERIFIES = /verif|test-?batch|ci-check|cross-?check|stale-spec|triage|review-?(verdict|panel|policy)|heavy-first|core-batch|release-steps|run-handoff|impact-?context|budget-?valid|doc-?valid|task-?progress|completion-?gate/i;
export const PLACES = [INDEX, 'template_project/.claude/ukit/runtime', 'template_project/.claude/hooks', 'src', 'scripts', 'bin'];
export const pathsAt = (ref) => spawnSync('git', ['ls-tree', '-r', '--name-only', ref, ...PLACES], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 60_000 }).stdout.split('\n').filter((f) => VERIFIES.test(path.basename(f)));

const JS = { test: 'vitest', lint: 'eslint .', typecheck: 'tsc --noEmit' };
export const PROJECTS = {
  'a source file with its own test': { pkg: { packageManager: 'yarn@1.22.22', scripts: JS }, target: 'src/a.js', intent: 'fix the wrong sum in add' },
  'a test file itself': { pkg: { packageManager: 'pnpm@9.0.0', scripts: { test: 'vitest' } }, target: 'tests/a.test.js', intent: 'fix the wrong sum in add' },
  'a project without scripts': { pkg: {}, target: 'src/a.js', intent: 'fix the wrong sum in add' },
  'documentation only': { pkg: { scripts: { test: 'vitest', lint: 'eslint .' } }, target: 'docs/a.md', intent: 'fix a typo in docs/a.md' },
  'only a linter': { pkg: { scripts: { lint: 'eslint .' } }, target: 'src/lone.js', intent: 'rename a label' },
  'risky work without a test': { pkg: { scripts: { test: 'jest' } }, target: 'src/lone.js', intent: 'security audit of token handling' },
};
const FINDINGS = [
  { id: 'f1', claim: 'the total is wrong for negative numbers', severity: 'critical', file: 'a.js', line: 3, evidence: 'a.test.js fails' },
  { id: 'f2', claim: 'typo in a comment', severity: 'minor', file: 'a.js', line: 9 },
  { id: 'f3', claim: 'no limit on login attempts', severity: 'important', file: 'login.js', line: 1 },
];
const block = (member, verdict, rest = '') => `## Reviewer Verdict\nPANEL_MEMBER: ${member}\nVERDICT: ${verdict}\nVERIFICATION_RERUN: PASS\nFINDINGS:\n${rest}`;
const TASK = '# TASK-001\n\nStatus: READY\n\n## Goal\n\nAdd a total.\n\n## Target Files\n\n- `src/a.js`\n\n## Test Cases\n\n- [ ] totals\n\n## Test Files\n\n- `tests/a.test.js`\n\n## Verification Commands\n\n```bash\nyarn test tests/a.test.js\nyarn test\n```\n\n## Acceptance Criteria\n\n- [ ] AC-1 the total is right\n\n## Dependencies\n\nnone\n\n## Interfaces\n\nnone\n';

function project({ pkg }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-replaced-')); const put = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  put('package.json', JSON.stringify({ name: 'demo', version: '1.0.0', type: 'module', ...pkg })); put('docs/a.md', '# A\n'); put('src/lone.js', 'export const token = () => 1;\n');
  put('src/a.js', 'export function add(a, b) { return num(a) + num(b); }\nfunction num(v) { return Number(v); }\n'); put('src/b.js', "import { add } from './a.js';\nexport const total = (list) => list.reduce((x, y) => add(x, y), 0);\n");
  put('tests/a.test.js', "import { add } from '../src/a.js';\ntest('add', () => expect(add(1, 1)).toBe(2));\n"); return dir;
}
/** Every question answered by one UKit tree: by its own modules, or by the shipped ones where the module under src is gone. */
async function answers(tree) {
  const load = async (...at) => import(pathToFileURL(path.join(tree, at.find((f) => fs.existsSync(path.join(tree, f)))))); const out = {}; const box = []; const home = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-replaced-home-'));
  const index = await load('src/index/buildIndex.js'); const { deriveVerificationPlan } = await load('src/index/verificationPlan.js');
  const make = async (p) => { const dir = project(p); box.push(dir); await index.buildCodeIndex({ rootDir: dir }); return dir; };
  const cli = (name, dir, p) => spawnSync(process.execPath, [path.join(tree, INDEX, `${name}.mjs`), '--root', dir, '--target', p.target, '--intent', p.intent, '--prompt', p.intent], { cwd: dir, encoding: 'utf8', timeout: 60_000, env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, '.codex') } }).stdout ?? '';
  const line = (text, key) => new RegExp(`^${key}: (.*)$`, 'm').exec(text)?.[1] ?? null;
  try {
    for (const [name, p] of Object.entries(PROJECTS)) {
      const plan = await deriveVerificationPlan({ rootDir: await make(p), targetFile: p.target, intent: p.intent }); const verify = cli('verify-context', await make(p), p); const route = cli('route-task', await make(p), p);
      out[`plan: ${name}`] = {
        module: { mode: plan.mode, commands: plan.commands, fallback: plan.fallbackCommands, verdict: plan.verdictKind, policy: plan.executionPolicy.policyMode },
        'verify-context': { mode: line(verify, 'mode'), commands: line(verify, 'commands'), fallback: line(verify, 'fallback'), policy: line(verify, 'policy') },
        'route-task': { tests: /tests=([^|\n]*)/.exec(route)?.[1].trim() ?? null, policy: /policy=(\S+)/.exec(route)?.[1] ?? null },
      };
    }
    const impact = await load('src/index/impactContext.js', `${INDEX}/lib/index-core.mjs`); const root = await make(PROJECTS['a source file with its own test']);
    for (const [name, ask] of Object.entries({ 'one symbol': { changedFiles: ['src/a.js'], changedSymbols: ['add'] }, 'a whole file': { changedFiles: ['src/a.js'] }, 'a file nobody uses': { changedFiles: ['src/lone.js'] } })) {
      const r = await impact.resolveImpactContext({ rootDir: root, ...ask }); out[`impact: ${name}`] = { importers: r.importers, callers: r.callers.map((c) => `${c.filePath}#${c.symbol ?? c.fromSymbol ?? ''}`), callees: r.callees.map((c) => c.symbol), tests: r.relatedTests, recommended: r.recommendedTestFiles, summary: impact.formatImpactConfidenceSummary(r) };
    }
    const map = await load('src/index/verificationMap.js', `${INDEX}/verification-map.mjs`); const recipes = { version: 1, playbooks: { 'small-feature': { launch: 'l', doctor: 'd', drive: 'r', expected: 'e', evidence: ['x'], cleanup: 'c' } }, artifactClasses: { cli: { check: 'run it', harness: { packageScript: 'test:cli' }, fallback: 'by hand', evidenceRequired: ['io-case'] }, docs: { check: 'read it', fallback: 'read it', evidenceRequired: [] } } };
    out['recipe: what to check'] = { cli: await map.recipeForArtifact({ playbookId: 'small-feature', artifactClass: 'cli', map: recipes }), 'inherited name': await map.recipeForArtifact({ playbookId: 'constructor', artifactClass: 'cli', map: recipes }), kinds: [['src/components/A.jsx'], ['bin/tool'], ['README.md'], ['a.yaml'], []].map((f) => map.classifyArtifactClass(f)), doctor: map.doctorRecipeCheck({ map: recipes, packageJsonScripts: {} }), broken: map.validateVerificationMap({ version: 2 }) };
    const { triageBug } = await load('src/bug/triageBug.js'); for (const signature of ['add returns NaN', 'flaky timeout in total', 'nothing like this']) out[`triage: ${signature}`] = await triageBug({ rootDir: root, signature });
    const verdict = await load('src/decision/reviewVerdict.js', `${INDEX}/review-verdict.mjs`);
    out['review: verdict and buckets'] = { all: verdict.deriveDeterministicVerdict(FINDINGS), none: verdict.deriveDeterministicVerdict([]), minor: verdict.deriveDeterministicVerdict([FINDINGS[1]]), buckets: FINDINGS.map(verdict.deriveDeterministicBucket), questions: verdict.buildReviewVerdictBatch({ findings: FINDINGS }) };
    const panel = await load('src/core/reviewPanelAggregate.js', `${INDEX}/review-panel-aggregate.mjs`); const pair = [block('smart', 'APPROVED'), block('code', 'changes_requested', 'Critical: auth bypass in src/session.js\n')];
    out['review: panel'] = { split: panel.aggregatePanelVerdicts(pair), agreed: panel.aggregatePanelVerdicts([pair[0]]), empty: panel.aggregatePanelVerdicts([]) };
    const budget = await load('src/core/taskBudgetValidator.js', `${INDEX}/task-budget-validator.mjs`); out['task: budget'] = { minutes: budget.estimateVerificationMinutes(['yarn test', 'yarn lint', 'npx vitest run a.test.js']), good: budget.validateTaskFile(TASK), empty: budget.validateTaskFile('# x') };
    const docs = await load('src/core/handoffDocValidator.js', `${INDEX}/handoff-doc-validator.mjs`); out['task: document'] = { good: docs.validateHandoffDoc(TASK, 'task'), empty: docs.validateHandoffDoc('# x', 'task') };
    return JSON.parse(JSON.stringify(out));
  } finally { for (const d of [...box, home]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
export function answersOf(tree) {
  const r = spawnSync(process.execPath, [SELF, '--answers', tree], { encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`answers of ${tree}: ${r.stderr}`); return JSON.parse(r.stdout);
}
/** The tree of v4.0.1 in a folder of its own, with the packages of this checkout. */
export function treeOfV4(into) {
  const tar = path.join(into, 'v4.tar'); const git = spawnSync('git', ['archive', '-o', tar, V4, 'src', 'template_project/.claude', 'package.json'], { cwd: ROOT, encoding: 'utf8', timeout: 120_000 }); if (git.status !== 0) throw new Error(git.stderr);
  const dir = path.join(into, 'v4'); fs.mkdirSync(dir); const un = spawnSync('tar', ['-xf', 'v4.tar', '-C', 'v4'], { cwd: into, encoding: 'utf8', timeout: 120_000 }); if (un.status !== 0) throw new Error(un.stderr);
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'), 'junction'); return dir;
}
/** The questions two trees answer differently, as `question / part / key`. */
export function differences(a, b, at = '') {
  if (JSON.stringify(a) === JSON.stringify(b)) return []; const plain = (x) => x && typeof x === 'object' && !Array.isArray(x);
  return plain(a) && plain(b) ? [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((k) => differences(a[k], b[k], at ? `${at} / ${k}` : k)) : [at];
}

if (process.argv[2] === '--answers') process.stdout.write(JSON.stringify(await answers(path.resolve(process.argv[3]))));
else if (process.argv[1] && path.resolve(process.argv[1]) === SELF) {
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'l2-replaced-v4-'));
  try {
    const file = path.join(ROOT, RECORD); const kept = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
    const old = answersOf(treeOfV4(box)); const now = answersOf(ROOT); const differ = differences(old, now);
    fs.writeFileSync(file, `${JSON.stringify({ kind: 'uve-replaced', schema: 1, v4: V4, command: 'node tests/trace/b48/l2-replaced.mjs', replaced: kept.replaced ?? [], changed: kept.changed ?? {}, paths: kept.paths ?? {}, v4Paths: pathsAt(V4), old, now }, null, 1)}\n`);
    console.log(Object.keys(old).length, 'questions; different:', JSON.stringify(differ, null, 1));
  } finally { fs.rmSync(box, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
