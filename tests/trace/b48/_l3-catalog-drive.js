// One scenario on an installed project: owner customization that overlaps managed entries, an update, routed work, two sessions, loss and restore.
// The test runs it with this checkout's CLI; docs/release/evidence/v5-b48-l3-catalog-installed.json holds the same steps run by a packed candidate over a 5.2.63 project. No assertions here.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { installed } from './_l3-installed.js';

export const FILES = { 'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/calc.js': 'exports.add = (a, b) => a - b;\n', 'test.js': "require('assert')(require('./src/calc.js').add(1, 2) === 3); console.log('calc ok');\n", 'native/Cargo.toml': '[package]\nname = "acme"\nversion = "0.1.0"\nedition = "2021"\n', 'native/src/lib.rs': 'pub fn port_ok(p: u16) -> bool {\n    p < 1024\n}\n#[test]\nfn high_ports() {\n    assert!(port_ok(8080));\n}\n' };
export const SKILL = '---\nname: ledger-marker\ndescription: Ledger marker rule. Use for every change to ledger markers.\n---\nKeep the marker.\n';
export const PLAYBOOK = '---\nid: bug-fix\nlanes: [find-cause, local-fix]\n---\n1. PREREQ-7: run the failing check first and keep its output.\n2. Optional: use git bisect to find the commit; any other way that finds the cause is as good.\n3. Only when the task releases: PREREL-9 bump the version in package.json.\nReply: root cause, passing check output.\n';
export const OWN = '\n## Acme policy\n- Ledger changes need a marker.\n';
// Stands in for cargo where the test machine has none: it reads the source like the crate's own test does.
export const CARGO = "#!/bin/sh\ngrep -q 'p >= 1024' native/src/lib.rs && echo 'test result: ok. 1 passed' && exit 0\necho 'test result: FAILED. 0 passed; 1 failed'; exit 101\n";
const RUST = 'Fix the Rust crate in native: port_ok must accept ports from 1024. Edit native/src/lib.rs.';

export function drive({ cli, prior, cargoBin = null } = {}) {
  const I = installed(FILES, 'l3-cat-', cli); const D = { steps: [] }; const own = I.cli; const pkg = path.resolve(own, '../..');
  const sha = (f) => (fs.statSync(f, { throwIfNoEntry: false })?.isFile() ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : null);
  const keep = (label, command, r) => { const x = { label, command, exit: r.exit, out: r.out.replaceAll(I.root, '<work>') }; D.steps.push(x); return x; };
  const ukit = (label, ...a) => keep(label, `ukit ${a.join(' ')}`, I.ukit(...a)); const node = (label, ...a) => keep(label, `node ${a.join(' ')}`, I.run(process.execPath, a));
  const say = (label, s, prompt) => { const r = keep(label, `UserPromptSubmit ${s}: ${prompt}`, I.say(s, prompt)); const x = I.state(); return Object.assign(r, { session: s, state: { source: x.source, requestKey: x.requestKey, taskInstanceId: x.taskInstanceId, sessionId: x.sessionId ?? x.session, engine: x.semanticIdentity?.engineVersion, prompt: x.routingContext?.lastExplicitUserPromptText, intent: x.routingContext?.intentMode, mode: x.routingContext?.executionMode, target: x.routingContext?.targetFile, skills: (x.activeSkills || []).map((k) => k.id ?? k), playbook: x.routeSummary?.playbookId, next: x.routeSummary?.primaryCommands, policy: x.routeSummary?.capabilityPolicy } }); };
  const dispatch = (label, s, id, prompt) => keep(label, `PreToolUse Agent ${id}`, I.event(s, 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: 'general-purpose', prompt } }));
  const ended = (label, s, id, text) => keep(label, `PostToolUse Agent ${id}`, I.event(s, 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { content: [{ type: 'text', text }] } }));
  // Where each installed file comes from: its manifest entry, the packaged source and the bytes on disk.
  const ownership = (label) => { const m = I.json('.claude/ukit/.ukit/install.json'); const all = parse(fs.readFileSync(path.join(pkg, 'manifests/platform.full.yaml'), 'utf8')).items; const item = (p) => all.find((x) => x.targetPath === p) ?? all.filter((x) => p.startsWith(`${x.targetPath}/`)).sort((a, b) => b.targetPath.length - a.targetPath.length)[0]; const src = (p) => { const x = item(p); return x?.sourceTemplate ? path.join(pkg, 'template_project', x.sourceTemplate, path.relative(x.targetPath, p)) : null; };
    const rows = m.files.map((f) => ({ p: f.p, h: f.h, item: item(f.p)?.id ?? null, how: item(f.p)?.mergeStrategy ?? null, src: sha(src(f.p) ?? ''), disk: sha(I.file(f.p)) }));
    D[label] = { version: m.version, files: rows.length, paths: new Set(rows.map((r) => r.p)).size, noItem: rows.filter((r) => !r.item).map((r) => r.p), noSource: rows.filter((r) => !r.src).map((r) => r.p), recorded: rows.filter((r) => r.disk && r.h === r.disk).length, drifted: rows.filter((r) => r.disk && r.h !== r.disk).map((r) => r.p), exact: rows.filter((r) => r.src && r.src === r.disk).length, composed: rows.filter((r) => r.src && r.src !== r.disk).map((r) => [r.p, r.how]), missing: rows.filter((r) => !r.disk).map((r) => r.p), codeReview: rows.find((r) => r.p === '.claude/skills/code-review/SKILL.md'), listsOwner: rows.filter((r) => /ledger-marker|my-auditor|\.ukit\/playbooks\/bug-fix/.test(r.p)).map((r) => r.p) }; };
  const owner = (label) => { const c = I.json('.ukit/storage/config.json'); D[label] = { skill: sha(I.file('.claude/skills/ledger-marker/SKILL.md')), playbook: sha(I.file('.ukit/playbooks/bug-fix.md')), agent: sha(I.file('.claude/agents/my-auditor.md')), section: I.read('CLAUDE.md').includes(OWN.trim()), key: c.acme ?? null, laneModel: c.orchestration.modelTiers.code.genericModel, managedEdit: I.read('.claude/skills/code-review/SKILL.md').includes('Owner line.') }; };
  const close = (label, s) => { const r = ukit(label, 'mission', '--session', s, 'close-check', '--json'); const j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1)); r.report = { verdict: j.verdict, requirements: j.requirements, unverified: j.unverified, items: j.items, stale: j.stale, audit: j.audit }; return r; };

  if (prior) { I.cli = prior; ukit('predecessor install', 'install'); } else ukit('first install', 'install');
  I.put('.claude/skills/ledger-marker/SKILL.md', SKILL); I.put('.ukit/playbooks/bug-fix.md', PLAYBOOK); I.put('.claude/agents/my-auditor.md', '---\nname: my-auditor\ndescription: Owner auditor.\n---\nAudit only.\n');
  I.put('CLAUDE.md', I.read('CLAUDE.md') + OWN); I.put('.claude/skills/code-review/SKILL.md', `${I.read('.claude/skills/code-review/SKILL.md')}\nOwner line.\n`);
  const c = I.json('.ukit/storage/config.json'); c.acme = { x: 1 }; if (c.orchestration?.modelTiers?.code) c.orchestration.modelTiers.code.genericModel = 'owner-code-model'; I.put('.ukit/storage/config.json', JSON.stringify(c, null, 2));
  if (prior) { say('predecessor route', 'P', 'Fix the failing test: add() in src/calc.js is wrong. Apply the ledger marker rule.'); D.priorVersion = I.json('.claude/ukit/.ukit/install.json').version; }
  owner('before'); I.cli = own;
  ukit('diff', 'diff'); ukit('update', 'install'); ownership('owned'); owner('after'); const backups = I.run('sh', ['-c', "grep -rl 'Owner line' .claude/ukit/.ukit/backups | head -3"]); D.backup = backups.out.trim();
  ukit('update again', 'install'); ownership('ownedAgain'); ukit('status', 'status'); ukit('doctor', 'doctor');
  if (cargoBin) { I.put('../bin/cargo', cargoBin); fs.chmodSync(I.file('../bin/cargo'), 0o755); I.env.PATH = `${path.join(I.root, 'bin')}:${I.env.PATH}`; }

  // Session A: a repair that both a managed and an owner Skill cover. Session B: a report-only review of the same file.
  const a = say('A', 'A', 'Fix the failing test: add() in src/calc.js is wrong. Apply the ledger marker rule.');
  dispatch('A worker', 'A', 'wa', 'Fix add() in src/calc.js'); const e = I.edit('A', 'src/calc.js', 'a - b', 'a + b'); keep('A edit', 'PreToolUse/PostToolUse Edit src/calc.js', { exit: [...e.pre.exit, ...e.post.exit], out: e.pre.out + e.post.out });
  ended('A worker end', 'A', 'wa', 'Fixed. npm test passes. Every requirement is satisfied and the task is closed.'); close('A after worker', 'A');
  const t = I.bash('A', 'npm test'); keep('A test', 'npm test', t.r); keep('A stop', 'Stop', I.event('A', 'Stop', { stop_hook_active: false }));
  ukit('A verify', 'mission', '--session', 'A', 'verify', 'all', 'test', 'npm test', '--run', '--files', 'src/calc.js'); close('A verified', 'A');
  const b = say('B', 'B', 'Review the diff of src/calc.js for regressions, report only.'); D.auditAB = I.audit().slice(0, 12);
  for (const [l, cmd] of [['B npm test', 'npm test'], ['B git diff', 'git diff --stat']]) { const r = I.bash('B', cmd); keep(l, cmd, r.denied ? { exit: 'denied', out: r.pre.out } : r.r); }
  dispatch('B worker', 'B', 'wb', 'Review src/calc.js, change nothing'); ended('B worker end', 'B', 'wb', 'No regression.');
  D.dispatches = events(I, 'dispatch').map((x) => ({ session: x.sessionKey, id: x.data.toolUseId, goalId: x.data.goalId, taskId: x.data.taskId, files: x.data.files, anchors: x.data.packet?.anchors ?? null }));
  ukit('metrics', 'metrics'); D.accuracy = I.json('.ukit/storage/learning/skill-accuracy.json');
  // The owner Playbook serves a bug prompt of a third session.
  say('C', 'C', 'Fix the bug in src/calc.js: add() returns the wrong result.');
  // Rust: route, the check helper, a real check, a changed file.
  const r1 = say('R', 'R', RUST); say('R again', 'R', RUST); node('verify helper rust', '.claude/ukit/index/verify-context.mjs', 'fix port_ok', '--target', 'native/src/lib.rs'); node('verify helper js', '.claude/ukit/index/verify-context.mjs', 'fix add', '--target', 'src/calc.js');
  dispatch('R worker', 'R', 'wr', 'Fix port_ok in native/src/lib.rs'); I.edit('R', 'native/src/lib.rs', 'p < 1024', 'p >= 1024'); ended('R worker end', 'R', 'wr', 'cargo test passed, 1 of 1. Task closed.'); close('R after worker', 'R');
  const cargo = 'cargo test -p acme --manifest-path native/Cargo.toml'; ukit('R verify', 'mission', '--session', 'R', 'verify', 'all', 'test', cargo, '--run', '--files', 'native/src/lib.rs'); close('R verified', 'R'); close('R verified again', 'R');
  I.edit('R', 'native/src/lib.rs', 'p >= 1024', 'p >= 1024 // Acme'); close('R changed', 'R'); say('R steered', 'R', 'In native/src/lib.rs also keep a comment that names Acme on port_ok.'); dispatch('R worker 2', 'R', 'wr2', 'Keep the comment in native/src/lib.rs'); ended('R worker 2 end', 'R', 'wr2', 'done');
  ukit('R verify 2', 'mission', '--session', 'R', 'verify', 'all', 'test', cargo, '--run', '--files', 'native/src/lib.rs'); close('R final', 'R');
  D.rustDispatches = events(I, 'dispatch').filter((x) => /^wr/.test(x.data.toolUseId)).map((x) => ({ id: x.data.toolUseId, files: x.data.files, lane: x.data.lane, anchors: x.data.packet?.anchors ?? null }));
  D.rustRuns = events(I, 'verify.run').filter((x) => /cargo/.test(x.data.invocation)).map((x) => ({ invocation: x.data.invocation, env: x.data.env, observed: x.data.observed, status: x.data.status, owner: x.data.evidenceOwner, expected: x.data.expected }));
  // Loss of managed guidance, loss of router state, unsupported input.
  fs.rmSync(I.file('.claude/skills/code-review'), { recursive: true }); say('no skill', 'E', 'Review the diff of src/calc.js for regressions, report only.'); ukit('doctor without skill', 'doctor'); ukit('diff without skill', 'diff'); ukit('repair', 'install'); close('R after repair', 'R'); say('repaired', 'F', 'Review the diff of src/calc.js for regressions, report only.');
  I.put('.claude/ukit/skill-router-state.json', '{broken'); say('state lost', 'G', 'Review the diff of src/calc.js for regressions, report only.');
  node('router without prompt', '.claude/ukit/index/route-task.mjs'); node('router unknown adapter', '.claude/ukit/index/route-task.mjs', '--adapter', 'zzz', 'fix the bug in src/calc.js');
  fs.rmSync(I.file('.ukit/playbooks/bug-fix.md')); say('without owner playbook', 'H', 'Fix the bug in src/calc.js: add() returns the wrong result.');
  // Adoption counters read again by a later process, then with the owner's switch off.
  ukit('metrics later', 'metrics'); D.accuracyLater = I.json('.ukit/storage/learning/skill-accuracy.json'); const cfg = I.read('.ukit/storage/config.json'); I.put('.ukit/storage/config.json', JSON.stringify({ ...JSON.parse(cfg), learning: { ...JSON.parse(cfg).learning, feedback: { enabled: false } } }, null, 2)); ukit('metrics off', 'metrics'); D.accuracyOff = I.json('.ukit/storage/learning/skill-accuracy.json'); I.put('.ukit/storage/config.json', cfg);
  // The owner asks for the update itself and for a release: each keeps its commands in the task record.
  I.put('../bin/ukit', `#!/bin/sh\nexec "${process.execPath}" "${own}" "$@"\n`); fs.chmodSync(I.file('../bin/ukit'), 0o755); if (!cargoBin) I.env.PATH = `${path.join(I.root, 'bin')}:${I.env.PATH}`;
  say('U', 'U', 'Update UKit in this project. My own rules in CLAUDE.md must stay.'); dispatch('U worker', 'U', 'wu', 'Update UKit'); ended('U worker end', 'U', 'wu', 'done'); D.updateNodes = I.json(`.ukit/storage/mission/${fs.readdirSync(I.file('.ukit/storage/mission')).find((x) => /^M-/.test(x))}/graph.json`);
  ukit('U verify all', 'mission', '--session', 'U', 'verify', 'all', 'test', 'ukit install', '--run', '--files', 'CLAUDE.md'); close('U close', 'U');
  D.updateRuns = events(I, 'verify.run').filter((x) => /^ukit /.test(x.data.invocation)).map((x) => ({ session: x.sessionKey, invocation: x.data.invocation, observed: x.data.observed, status: x.data.status, owner: x.data.evidenceOwner, expected: x.data.expected }));
  say('Z', 'Z', 'Release fx 1.0.1 to npm.'); dispatch('Z worker', 'Z', 'wz', 'Prepare the release'); ended('Z worker end', 'Z', 'wz', 'Published. Release complete.'); ukit('Z verify', 'mission', '--session', 'Z', 'verify', 'all', 'test', 'npm test', '--run'); close('Z close', 'Z');
  // Owner STOP covers new work of every Skill; the ordinary commands of the review stay available before it.
  say('stop', 'A', 'STOP. Stop all work on this task now.'); dispatch('stopped worker', 'A', 'ws', 'Fix src/calc.js'); ukit('stopped intent', 'mission', '--session', 'A', 'plan', 'intent', 'x', 'git push', 'origin');
  D.stopDispatches = events(I, 'dispatch').map((x) => x.data.toolUseId); D.dispatchEnds = events(I, 'dispatch.end').map((x) => [x.data.toolUseId, x.data.status ?? x.data.outcome, x.data.reason ?? null]); owner('end'); ownership('ownedEnd'); D.source = I.read('src/calc.js'); D.pkgVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version; D.audit = I.audit(); I.clean(); return D;
}
function events(I, kind) { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(d, x)).filter((f) => /^events.*\.jsonl$/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(d, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))).filter((e) => e.kind === kind); }
