// DRIVE for l3-workflow-impact: one installed project; each part changes one input and then runs the very next hook command or CLI call that reads it. No assertions here.
import { installed } from './_l3-installed.js';

const CRATE = (n) => `[package]\nname = "${n}"\nversion = "0.1.0"\nedition = "2021"\n`;
const FILES = {
  'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/calc.js': 'export const add = (a, b) => a - b;\n', 'test.js': 'process.exit(0)\n',
  'Cargo.toml': '[workspace]\nmembers = ["crates/a", "crates/b"]\n', 'crates/a/Cargo.toml': CRATE('a'), 'crates/a/src/lib.rs': 'pub fn add(a: i32, b: i32) -> i32 { a - b }\n',
  'crates/b/Cargo.toml': CRATE('b'), 'crates/b/src/lib.rs': 'pub fn one() -> i32 { 1 }\n',
};
export function drive(cli) {
  const I = installed(FILES, 'l3-impact-', ...(cli ? [cli] : [])); const X = { I, install: I.ukit('install').exit }; let n = 0;
  const agent = (prompt = '[ukit-task T-1] Fix add() in src/calc.js') => { n += 1; const base = { tool_name: 'Agent', tool_use_id: `w${n}`, tool_input: { description: `w${n}`, subagent_type: 'feature-implementer', prompt } }; const pre = I.event('W', 'PreToolUse', base).out; return { pre, end: () => I.event('W', 'PostToolUse', { ...base, tool_response: { content: [{ type: 'text', text: 'done' }] } }) }; };
  const guide = () => { const a = agent(); const out = I.event('W', 'SubagentStart', { agent_type: 'feature-implementer', agent_id: `g${n}` }).out; a.end(); return out; };
  const skill = (id, extra) => I.put(`.claude/skills/${id}/SKILL.md`, `---\nname: ${id}\ndescription: Owner rules for the ledger export.\n${extra}---\nText\n`);
  // activation
  const ask = (s) => I.say(s, 'Apply the zebra ledger rules in src/calc.js').out; X.skill = { before: ask('A1') }; skill('zebra-ledger', 'triggers: [zebra ledger]\n'); X.skill.added = ask('A2'); skill('zebra-ledger', 'triggers: [walrus]\n'); X.skill.retuned = ask('A3');
  // nested work
  I.say('W', 'Fix the failing test: add() in src/calc.js is wrong.'); X.nested = { before: guide() }; I.say('W', 'Also for this fix: do not rename the export in src/calc.js.'); X.nested.after = guide();
  // roles and providers
  const CFG = '.ukit/storage/config.json'; const own = I.read(CFG); const set = (o) => { const c = JSON.parse(own); c.orchestration = { ...c.orchestration, ...o }; I.put(CFG, JSON.stringify(c)); };
  const once = () => { const a = agent(); a.end(); return a.pre; }; X.role = { before: once() }; set({ routeFallback: { prohibited: ['lite', 'code', 'smart'] } }); X.role.prohibited = once(); I.put(CFG, own); X.role.restored = once();
  // evidence
  const m = (...a) => I.ukit('mission', '--session', 'W', ...a); m('verify', 'all', 'test', 'npm test', '--run', '--files', 'src/calc.js'); X.evidence = { fresh: m('close-check').out }; I.put('src/calc.js', 'export const add = (a, b) => a + b;\n'); X.evidence.changed = m('close-check').out;
  // STOP and resume
  X.stop = { before: once() }; I.say('W', 'STOP. Stop all work on this task now.'); X.stop.stopped = once(); I.say('W', 'Resume the task: fix add() in src/calc.js.'); X.stop.resumed = once();
  // Rust
  const plan = () => (I.run(process.execPath, ['.claude/ukit/index/verify-context.mjs', 'crates/a/src/lib.rs']).out.match(/commands: (.*)/) || [])[1]; X.rust = { first: plan(), again: plan() }; I.put('crates/a/Cargo.toml', CRATE('adder')); X.rust.renamed = plan(); I.put('Cargo.lock', 'version = 3\n'); X.rust.locked = plan(); X.rust.lockedAgain = plan();
  return X;
}
