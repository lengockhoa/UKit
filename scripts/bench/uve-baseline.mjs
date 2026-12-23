#!/usr/bin/env node
// What a checkout of this repository contains around testing, release, native code and agents, read from its files only.
// The record docs/release/evidence/v5-b48-l1-baseline.json was made with it from the last commit before UVE; running it on the
// same commit again must give the same facts. Usage: node scripts/bench/uve-baseline.mjs [checkout] (prints JSON)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const INDEX = 'template_project/.claude/ukit/index'; const HOOKS = 'template_project/.claude/hooks';
const tally = (list) => Object.fromEntries([...list.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map())].sort(([a], [b]) => (a < b ? -1 : 1)));

export async function inventory(root) {
  const at = (p) => path.join(root, p); const text = (p) => fs.readFileSync(at(p), 'utf8'); const json = (p) => JSON.parse(text(p));
  const walk = (dir, out = []) => { if (!fs.existsSync(at(dir))) return out; for (const e of fs.readdirSync(at(dir), { withFileTypes: true })) { if (e.name === 'node_modules' || e.name === '.git') continue; const p = `${dir}/${e.name}`; if (e.isDirectory()) walk(p, out); else out.push(p); } return out.sort(); };
  const names = (dir, re = /./) => (fs.existsSync(at(dir)) ? fs.readdirSync(at(dir)).filter((n) => re.test(n)).sort() : []);
  const grep = (files, re) => files.flatMap((f) => [...text(f).matchAll(re)].map((m) => m[1]));
  const pkg = json('package.json'); const tests = walk('tests'); const rust = walk('native').filter((f) => f.endsWith('.rs') && !f.includes('/target/'));
  const { releaseSteps } = await import(pathToFileURL(at('scripts/release/release-steps.mjs')).href);
  const batches = `${INDEX}/test-batches.mjs`; const adapters = text(`${INDEX}/test-batches-adapters.mjs`); const prebuilt = json('prebuilds/manifest.json').targets;
  const template = walk('template_project'); const settings = json('template_project/.claude/settings.json');
  return {
    identity: { name: pkg.name, version: pkg.version, node: pkg.engines.node, bin: pkg.bin },
    release: {
      phases: releaseSteps.map((s) => ({ label: s.label, command: [s.command, ...s.args.filter((a) => !path.isAbsolute(a))].join(' ') })),
      scripts: names('scripts/release', /\.mjs$/), beforePublish: pkg.scripts.prepublishOnly, workflows: names('.github/workflows'),
    },
    capabilities: grep(['docs/release/v5-acceptance-matrix.md'], /^\| (V5-\d+[^|]*?) \|/gm),
    tests: {
      frameworks: { vitest: pkg.devDependencies.vitest, cargo: rust.length > 0, pythonHarness: names('tests/python') },
      vitestFiles: tests.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f)).length, vitestDirectories: tally(tests.filter((f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f)).map((f) => f.split('/').slice(0, 2).join('/'))),
      rustTests: grep(rust, /^\s*(#\[test\])/gm).length, scripts: Object.fromEntries(Object.entries(pkg.scripts).filter(([k]) => /^test/.test(k))),
      selection: [...names(INDEX, /^(test-batches|verification-|verify-context|impact-context)/).map((f) => `${INDEX}/${f}`), ...names('src/index', /^(relatedTests|verification|impact)/).map((f) => `src/index/${f}`), 'scripts/release/run-core-batch.mjs', 'scripts/release/heavy-first.mjs'],
      runnerAdapters: [...adapters.matchAll(/^(?:export )?const (\w+) = \{\n\s+name: '/gm)].map((m) => m[1]), fixtures: names('tests/fixtures'),
    },
    index: { scripts: names(INDEX, /index|query|triage|resolve-context|graph/), runnerState: [...new Set(grep([batches], /'((?:history|manifest|inventory|summary|report)[\w-]*\.json)'/g))].sort(), runnerFunctions: grep([batches], /^export (?:async )?function (\w+)/gm).filter((n) => /history|inventory|discover|scan|plan/i.test(n)) },
    native: { crates: names('native/crates'), sources: rust, targets: Object.fromEntries(Object.entries(prebuilt).map(([k, v]) => [k, { triple: v.triple, size: v.size }])), optionalDependencies: pkg.optionalDependencies ?? null, loadedBy: walk('src/native').concat(walk('template_project/.claude/ukit').filter((f) => /native/i.test(path.basename(f)))) },
    agents: { agents: names('template_project/.claude/agents', /\.md$/), hooks: names(HOOKS), hookEvents: Object.fromEntries(Object.entries(settings.hooks).map(([k, v]) => [k, v.reduce((n, h) => n + h.hooks.length, 0)])), routing: names(INDEX, /^(route|tier|lane|playbook)/), lifecycle: walk('template_project/.claude/ukit/runtime').filter((f) => /mission\/|ledger|dispatch|handoff|decision-lease/.test(f)) },
    worktrees: names(INDEX, /worktree|source-snapshot/),
    generated: {
      mirrors: { instructions: names('template_project/instructions'), adapters: names('template_project').filter((n) => /^\.(claude|codex|omp)$/.test(n)), rootFiles: names('template_project', /\.md$/), manifests: names('manifests') },
      placeholders: Object.fromEntries(template.filter((f) => /\.(md|json|ya?ml|sh|template)$/.test(f)).map((f) => [f, [...new Set([...text(f).matchAll(/\{\{([A-Za-z_.]+)\}\}/g)].map((m) => m[1]))].sort()]).filter(([, l]) => l.length)),
      environmentFiles: template.concat(walk('template_user')).filter((f) => /(^|\/)\.env|settings[\w.]*\.json$|config\.ya?ml$/.test(f)),
    },
  };
}

const CASE = /\b(?:it|test)(?:\.(?:skipIf|runIf)\((?:[^()]|\([^()]*\))*\)|\.each\((?:[^()]|\([^()]*\))*\)|\.\w+)*\(\s*(['"`])((?:\\.|(?!\1)[\s\S])*)\1/g;
const isTest = (f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f);
/** Titles of test cases in the test files of `before` (path → text) whose words are in no script of `after` any more: [[file, title]].
 * Helpers count in `after`: a shared case may have moved into one. */
export function lostCases(before, after) {
  const now = Object.entries(after).map(([, t]) => t).join('\n'); const out = [];
  for (const [file, text] of Object.entries(before).filter(([f]) => isTest(f)).sort(([x], [y]) => (x < y ? -1 : 1))) for (const m of text.matchAll(CASE)) if (!now.includes(m[2])) out.push([file, m[2]]);
  return out;
}
// Checks of a case that kept its title: the statements with expect/assert that the later version of the case does not have.
export async function droppedChecks(before, after) {
  const { parseAst } = await import('rollup/parseAst');
  const read = (src) => {
    const found = new Map(); const text = (n) => src.slice(n.start, n.end); const each = (n, visit) => { if (Array.isArray(n)) n.forEach((x) => each(x, visit)); else if (n && typeof n === 'object' && visit(n) !== false) Object.values(n).forEach((x) => each(x, visit)); };
    const checks = (n) => { let any = false; each(n, (x) => { any ||= x.type === 'Identifier' && (x.name === 'expect' || x.name === 'assert'); return !any; }); return any; };
    const statements = (fn) => { const out = []; each(fn, (n) => { if (n.type !== 'ExpressionStatement' || !checks(n) || /=>\s*\{/.test(text(n))) return true; out.push(text(n).replace(/\s+/g, ' ')); return false; }); return out; };
    each(parseAst(src.replace(/^#!/, '//')), (n) => {
      if (n.type !== 'CallExpression' || !/^(it|test)(\W|$)/.test(text(n.callee)) || n.arguments.length < 2) return true;
      const body = n.arguments.filter((a) => /Function/.test(a.type)).at(-1); if (!body) return true;
      const title = text(n.arguments[0]); found.set(title, [...(found.get(title) ?? []), ...statements(body)]); return false;
    });
    return found;
  };
  const out = [];
  for (const file of Object.keys(before).filter((f) => isTest(f) && after[f] !== undefined && after[f] !== before[f]).sort()) {
    const now = read(after[file]);
    for (const [title, was] of read(before[file])) { const dropped = now.has(title) ? was.filter((s) => !now.get(title).includes(s)) : []; if (dropped.length) out.push({ file, title, dropped }); }
  }
  return out;
}
export const filesUnder = (dir, rel = '') => Object.assign({}, ...fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).map((e) => { const p = rel ? `${rel}/${e.name}` : e.name; return e.isDirectory() ? filesUnder(dir, p) : /\.[cm]?[jt]sx?$/.test(p) ? { [p]: fs.readFileSync(path.join(dir, p), 'utf8') } : {}; }));

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) console.log(JSON.stringify(await inventory(path.resolve(process.argv[2] ?? '.')), null, 1));
