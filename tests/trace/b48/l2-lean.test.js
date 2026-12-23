// @test-size small
// Part 2 section 17: the lean scan. Every run reads the SHIPPED code again and names each place that starts a test framework,
// lists tests, stores verdicts, makes a private checkout, is a shell script, a dependency, a leftover file, an adapter or a
// configuration reader. The reviewed answer is the literal list in the case; anything new or orphaned fails with its path.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADAPTERS } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { REPO } from './l2-project.mjs';

const walk = (d) => fs.readdirSync(path.join(REPO, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(`${d}/${e.name}`)) : [`${d}/${e.name}`]));
const TREES = ['src', 'bin', 'template_project', 'template_user'];
const shipped = TREES.flatMap(walk).sort();
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const code = shipped.filter((f) => (/\.(mjs|cjs|js)$/.test(f) || f.startsWith('bin/')) && !f.includes('/skills/'));
// comments are not behaviour
const text = Object.fromEntries(code.map((f) => [f, read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')]));
const holds = (re) => code.filter((f) => re.test(text[f]));
const ENGINE = 'template_project/.claude/ukit/index/'; const at = (...n) => n.map((x) => ENGINE + x);

describe('UVE part 2: lean scan of the shipped code', () => {
  it('UVE-P2:L449 every place that starts a test framework is known: the engine\'s adapters and one named single-file check', () => {
    const starts = /'-m',\s*'pytest'|'vitest',\s*'run'|vitest\.mjs|'--runTestsByPath'|\.pre,\s*'run'|spawnSync\('cargo'/;
    expect(holds(starts)).toEqual(at('ci-check.mjs', 'test-batches-adapters.mjs'));
    // the second one checks one documentation registry before asking CI; it selects nothing and records no verdict
    expect(text[at('ci-check.mjs')[0]].match(/'vitest',\s*'run',[^\]]*/g)).toEqual(["'vitest', 'run', 'tests/consistency/docRegistry.test.js'"]);
  });
  it('UVE-P2:L450 one implementation asks the frameworks which tests exist', () => {
    expect(holds(/--collect-only|--listTests|--filesOnly/)).toEqual(at('test-batches-adapters.mjs'));
  });
  it('UVE-P2:L451 one implementation writes reusable verdicts and one caller asks for them', () => {
    expect(holds(/['"]storage['"],\s*['"]uve['"],\s*['"]evidence['"]/)).toEqual(at('uve-shadow.mjs', 'uve.mjs'));
    expect(text[at('uve-shadow.mjs')[0]].split('\n').filter((l) => /'uve',\s*'evidence'/.test(l)).every((l) => l.trim().startsWith('fs.rmSync('))).toBe(true); // calibration only empties its own clone
    expect(holds(/\breadEvidence\(root, key/)).toEqual(at('uve.mjs'));
    expect(holds(/\buve\.recordEvidence\(/)).toEqual(at('test-batches.mjs'));
  });
  it('UVE-P2:L452 every place that prepares a private checkout is known: parallel sessions, isolated runs and calibration', () => {
    // sessions keep their work in one; an isolated run freezes the candidate, uncommitted edits included, and removes it afterwards
    expect(holds(/['"]worktree['"],\s*['"]add['"]/)).toEqual([...at('uve-candidate.mjs'), 'template_project/.claude/ukit/runtime/worktree-allocation.mjs']);
    expect(holds(/['"]clone['"],\s*['"]-|git\(\[?['"]clone['"]/)).toEqual(at('uve-shadow.mjs')); // planted faults for calibration
  });
  it('UVE-P2:L453 no shipped shell script is a copy of another, and the only one nothing refers to is named', () => {
    const sh = shipped.filter((f) => f.endsWith('.sh')); expect(sh.length).toBeGreaterThan(15);
    const sums = new Map(); for (const f of sh) { const h = crypto.createHash('sha256').update(read(f)).digest('hex'); sums.set(h, [...(sums.get(h) ?? []), f]); }
    expect([...sums.values()].filter((l) => l.length > 1)).toEqual([]);
    const callers = shipped.filter((f) => /\.(json|sh|mjs|js|md)$/.test(f)).map((f) => [f, read(f)]);
    expect(sh.filter((f) => !callers.some(([c, t]) => c !== f && t.includes(path.posix.basename(f))))).toEqual(['template_project/.claude/skills/docs-manager/init-project-docs.sh']);
  });
  it('UVE-P2:L454 every declared runtime dependency is imported by shipped code', () => {
    const pkg = JSON.parse(read('package.json')); const names = Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies });
    expect(names.length).toBeGreaterThan(0);
    expect(names.filter((n) => !holds(new RegExp(`(from|import\\(|require\\()\\s*['"]${n}['"/]`)).length)).toEqual([]);
    const crates = execFileSync('git', ['ls-files', '--', 'native/*Cargo.toml'], { cwd: REPO, encoding: 'utf8' }).trim().split('\n').filter((f) => f && !/\/(tests|spikes)\//.test(f));
    const unused = crates.flatMap((f) => { const dir = path.posix.dirname(f); const deps = /^\[dependencies\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(read(f))?.[1] ?? ''; const rs = walk(dir).filter((x) => x.endsWith('.rs') && !x.includes('/target/')).map(read).join('\n');
      return [...deps.matchAll(/^([\w-]+)(?:\.workspace)?\s*=/gm)].map((m) => m[1]).filter((n) => !new RegExp(`\\b${n.replace(/-/g, '_')}\\b`).test(rs)).map((n) => `${f}: ${n}`); });
    expect(crates.length).toBeGreaterThan(0); expect(unused).toEqual([]);
  });
  it('UVE-P2:L455 no temporary, backup or log file is tracked, except the dated benchmark records of cycle 97', () => {
    const tracked = execFileSync('git', ['ls-files'], { cwd: REPO, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n');
    expect(tracked.length).toBeGreaterThan(1000);
    expect(tracked.filter((f) => /\.(tmp|temp|bak|orig|rej|swp|log|old)$|~$|\.DS_Store$/.test(f) && !/^docs\/AI_HANDOFF\/benchmark\/C97-[\w-]+\.log$/.test(f))).toEqual([]);
  });
  it('UVE-P2:L456 every adapter is selectable, and every engine module is reached from the one entry point', () => {
    expect(Object.keys(ADAPTERS)).toEqual(['pytest', 'vitest', 'jest', 'cargo', 'go', 'junit', 'playwright']);
    for (const a of Object.values(ADAPTERS)) for (const k of ['discover', 'run']) if (k in a) expect(typeof a[k]).toBe('function');
    const engine = code.filter((f) => /\/index\/(uve|test-batches)[\w-]*\.mjs$/.test(f)); const seen = new Set(); const queue = [`${ENGINE}test-batches.mjs`];
    while (queue.length) { const f = queue.pop(); if (seen.has(f)) continue; seen.add(f); for (const m of text[f].matchAll(/['"]\.\/((?:uve|test-batches)[\w-]*\.mjs)['"]/g)) queue.push(ENGINE + m[1]); }
    expect(engine.length).toBeGreaterThan(8); expect(engine.filter((f) => !seen.has(f))).toEqual([]); // a module only tests keep alive is dead for users
  });
  it('UVE-P2:L448 after integration the scan covers the merged tree: the modules of both halves are in it, and the plan, the list of tests, the refusal and the cancellation each have one implementation, and there is one way to start a batch', () => {
    expect(shipped).toEqual(expect.arrayContaining(at('uve-candidate.mjs', 'uve-evidence-inputs.mjs', 'uve-preflight.mjs', 'uve-shadow.mjs', 'uve-test-index.mjs', 'uve-worker-protocol.mjs', 'uve.mjs', 'test-batches.mjs')));
    const engine = code.filter((f) => /\/index\/(uve|test-batches|verification-plan)[\w-]*\.mjs$/.test(f)); const owners = (re) => engine.flatMap((f) => (text[f].match(re) ?? []).map(() => f));
    expect(owners(/function buildPlan\(/g)).toEqual(at('uve.mjs')); expect(owners(/\bbuildPlan\(\{(?! root, universe, changed, base = )/g)).toEqual(at('uve.mjs')); // planWithUve is its only caller
    expect(owners(/test-index-\$|function discoverIndexed\(/g).every((f) => f === at('uve-test-index.mjs')[0])).toBe(true); expect(owners(/openCaseIndex|listCases/g)).toEqual([]);
    expect(owners(/(?<![.\w])spawn\((?!\?)/g)).toEqual(at('test-batches-junit.mjs', 'test-batches.mjs', 'uve-shadow.mjs')); // the Java command inside its batch; the batches; and the calibration, which starts the same runner in its clone
    expect(holds(/\b(?:executeRequest|executeWithPolicy|runProcess|assembleResponse)\b/)).toEqual([]); // the earlier worker, removed once its callers used the runner
    expect(owners(/taskkill/g).filter((f, i, all) => all.indexOf(f) === i)).toEqual(at('uve-worker-hygiene.mjs')); // one way to end a process tree
    expect(owners(/\brunPreflight\(ctx\.root/g)).toEqual(at('test-batches.mjs')); expect(owners(/function (?:runPreflight|missingNeeds|checkRequirements)\(/g)).toEqual(at('uve-preflight.mjs', 'uve-preflight.mjs', 'uve-preflight.mjs'));
    expect(owners(/new AbortController/g)).toEqual(at('test-batches.mjs')); expect(owners(/'SIGINT'/g).every((f) => at('test-batches.mjs', 'uve-shadow.mjs', 'uve-slots.mjs').includes(f))).toBe(true);
  });
  it('UVE-P2:L457 the engine has one configuration file, and no key of it is read by two owners', () => {
    const files = holds(/storage(?:\/|',\s*')test-batches\.json/); // the candidate only hashes it
    expect(files).toEqual(at('test-batches.mjs', 'uve-candidate.mjs', 'uve-evidence-inputs.mjs', 'uve-file-access.mjs', 'uve-preflight.mjs'));
    const keys = files.flatMap((f) => [...new Set([...text[f].matchAll(/(?:\bconfig|test-batches\.json'\)\))\??\.(?!(?:json|[cm]?[jt]s)\b)(\w+)/g)].map((m) => m[1]))]);
    expect(keys).toEqual(expect.arrayContaining(['budgets', 'candidateInputs', 'evidenceContracts', 'relations', 'needs', 'requires']));
    expect(keys.filter((k, i) => keys.indexOf(k) !== i)).toEqual([]);
  });
});
