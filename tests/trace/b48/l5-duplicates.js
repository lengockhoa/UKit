// b48 lane 5: which shipped functions are really duplicates. Every implementation of a family is found in the shipped tree,
// executed on the same inputs and grouped by what it answers; names and file names only decide what is worth running.
import fs from 'node:fs';
import { builtinModules, createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SHIPPED = ['src', 'template_project/.claude/ukit', 'template_project/.claude/hooks'];
const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(dir, e.name))) : /\.m?js$/.test(e.name) ? [path.join(dir, e.name)] : []));
export const shipped = (root = REPO) => SHIPPED.flatMap((d) => (fs.existsSync(path.join(root, d)) ? walk(path.join(root, d)) : [])).map((f) => path.relative(root, f).split(path.sep).join('/')).sort();

const token = `sk-${'a1'.repeat(12)}`; const ghp = `ghp_${'Z9'.repeat(18)}`;
const set = (...x) => new Set(x);
const missing = path.join(REPO, 'no-such-file');
/** Family -> names that suggest it, and the inputs every implementation gets. `of` reads the part of the answer that is compared. */
export const FAMILIES = {
  similarity: { names: ['jaccard'], inputs: [[set(), set()], [set('a'), set()], [set('a', 'b'), set('b', 'c')], [set('a'), set('a')], [set('a', 'b', 'c'), set('c')]] },
  existence: { names: ['pathExists'], inputs: [[path.join(REPO, 'package.json')], [path.join(REPO, 'src')], [missing], ['']] },
  liveness: { names: ['pidAlive', 'pidIsAlive', 'isAlive', 'isProcessAlive', 'processAlive', 'alive'], inputs: [[process.pid], [0], [-1], [1.5], ['x'], [undefined], [99999999]] },
  failure: { names: ['classifyFailure'], inputs: [['HTTP 429 rate limit'], [{ timedOut: true }], [{ error: 'rate_limit', message: 'HTTP 429' }], [{}]] },
  masking: { names: ['redact', 'redactText'], inputs: [[`key ${token} end`], [`key ${ghp} end`], ['nothing here'], ['']] },
  record: { names: ['isPlainObject'], inputs: [[{}], [Object.create(null)], [[]], [null], [undefined], ['x'], [1], [new Date(0)], [new Map()], [() => 1]] },
};
const shown = (v) => (v === undefined ? 'undefined' : v instanceof Error ? `throws ${v.name}` : JSON.stringify(v) ?? String(v));
const declared = (text, name) => { const m = new RegExp(`^(export )?(?:async )?(?:function ${name}\\(|const ${name} = )`, 'm').exec(text); return m && { exported: Boolean(m[1]), at: m.index }; };
/** A function that a file keeps to itself is run in a copy of its module that exports it; imports still reach the shipped files. */
async function local(root, rel, text, name, work) {
  const req = createRequire(path.join(root, 'package.json'));
  const at = (q, spec) => (spec.startsWith('.') ? pathToFileURL(path.resolve(root, path.dirname(rel), spec)).href : spec.startsWith('node:') || builtinModules.includes(spec) ? spec : pathToFileURL(req.resolve(spec)).href);
  const body = text.replace(/^#!.*/, '').replace(/(^(?:import|export)\s(?:[^;'"`()=]*?\sfrom\s+)?|\bimport\()(['"])([\w@./:-]+)\2/gm, (m, head, q, spec) => `${head}${q}${at(q, spec)}${q}`).replaceAll('import.meta.url', JSON.stringify(pathToFileURL(path.join(root, rel)).href));
  const file = path.join(work, `${rel.replaceAll('/', '_').replace(/\.m?js$/, '')}-${name}.mjs`); fs.writeFileSync(file, `${body}\nexport { ${name} as l5Local };\n`);
  return (await import(pathToFileURL(file).href)).l5Local;
}

export async function inventory({ root = REPO, families = FAMILIES } = {}) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'l5-dup-')); const out = {}; const files = shipped(root).map((rel) => [rel, fs.readFileSync(path.join(root, rel), 'utf8')]);
  for (const [family, { names, inputs }] of Object.entries(families)) {
    const groups = new Map(); let n = 0;
    for (const [rel, text] of files) for (const name of names) {
      const d = declared(text, name); if (!d) continue;
      const fn = d.exported ? (await import(pathToFileURL(path.join(root, rel)).href))[name] : await local(root, rel, text, name, work);
      const answers = []; for (const args of inputs) { let v; try { v = await fn(...args); } catch (e) { v = e; } answers.push(shown(v)); }
      const key = answers.join(' | '); n += 1; if (!groups.has(key)) groups.set(key, { answers, members: [] }); groups.get(key).members.push(`${rel}#${name}`);
    }
    out[family] = { implementations: n, groups: [...groups.values()].sort((a, b) => b.members.length - a.members.length || (a.members[0] < b.members[0] ? -1 : 1)) };
  }
  fs.rmSync(work, { recursive: true, force: true }); return out;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) console.log(JSON.stringify(await inventory(), null, 1));
