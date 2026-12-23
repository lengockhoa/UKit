import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { checkMemorySources, formatCheckLine, CORE_MAX_LINES } from '../../src/core/memory/memoryCheck.js';
import { collapseTwins, expandMemorySources, matchesMemorySource, loadMarkdownDocs, normalizeMemorySources, parseMarkdownBullets, tokenize, dropSuperseded, resetMarkdownCacheForTests } from '../../src/core/memory/recallEngine.js';
import { runHook } from '../../template_project/.claude/hooks/edit-hint.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let root;
let home;
const target = () => ({ kind: 'project', projectRoot: root, homeDir: home });
const rec = (text, extra = {}) => ({
  type: 'derived_fact', scope: 'repo', text, createdBy: 'agent', provenance: 'test', ...extra,
});
const withFile = (locator = 'src/a.js') => ({ evidence: [{ kind: 'file', locator, observed_at: 1, fingerprint: null, trust_tier: 'verified' }] });
const add = (payload, extra = {}) => mutateMemory(target(), { op: 'add', payload, actor: 'agent', ...extra });

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'wgate-'));
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'wgate-home-'));
  await fs.mkdir(path.join(root, 'src'), { recursive: true });
  await fs.writeFile(path.join(root, 'src/a.js'), 'export {};\n');
  resetMarkdownCacheForTests();
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(home, { recursive: true, force: true });
});

describe('record write gate (agent writes)', () => {
  it('accepts a note with existing-file evidence', async () => {
    const res = await add(rec('The loader retries twice before it gives up on a locked store.', withFile()));
    expect(res.status).toBe('ok');
  });

  it('rejects a schema failure as invalid-record', async () => {
    const res = await add(rec('x', { type: 'bogus', ...withFile() }));
    expect(res).toMatchObject({ status: 'rejected', reason: 'invalid-record' });
  });

  it('rejects a note with no source evidence', async () => {
    const res = await add(rec('Some claim that points at nothing at all in the repo.'));
    expect(res.status).toBe('rejected');
    expect(res.code).toBe('no-evidence');
    expect(res.reason).toMatch(/^no-evidence:/);
  });

  it('rejects evidence naming a path that does not exist', async () => {
    const res = await add(rec('Claim about a file that was never created here.', withFile('src/missing.js')));
    expect(res.code).toBe('no-evidence');
  });

  it('accepts a commit sha as evidence and rejects traversal paths', async () => {
    const ok = await add(rec('Commit based note about the retry policy change.', {
      evidence: [{ kind: 'command', locator: 'commit:923a0360', observed_at: 1, fingerprint: null, trust_tier: 'verified' }],
    }));
    expect(ok.status).toBe('ok');
    const bad = await add(rec('Path traversal evidence must never count as a source.', withFile('../outside.js')));
    expect(bad.code).toBe('no-evidence');
  });

  it('rejects a lexical near-duplicate of a live note and names it', async () => {
    const text = 'The recall engine ranks markdown bullets with BM25 and breaks ties on id never on a timestamp.';
    const first = await add(rec(text, withFile()));
    expect(first.status).toBe('ok');
    const dup = await add(rec(`${text} Also.`, withFile()));
    expect(dup.status).toBe('rejected');
    expect(dup.code).toBe('near-duplicate');
    expect(dup.reason).toContain(first.record.id);
  });

  it('lets supersedes replace a near-duplicate', async () => {
    const text = 'The recall engine ranks markdown bullets with BM25 and breaks ties on id never on a timestamp.';
    const first = await add(rec(text, withFile()));
    const next = await add(rec(`${text} Revised.`, { ...withFile(), supersedes: [first.record.id] }));
    expect(next.status).toBe('ok');
  });

  it('rejects a secret', async () => {
    const res = await add(rec('Deploy key is AKIAIOSFODNN7EXAMPLE and the secret is wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', withFile()));
    expect(res.status).toBe('rejected');
    expect(res.reason).toBe('secret-detected');
  });

  it('rejects an oversize record even for a legacy caller', async () => {
    const res = await mutateMemory(target(), { op: 'add', payload: rec('word '.repeat(300), withFile()) });
    expect(res.status).toBe('rejected');
    expect(res.code).toBe('too-large');
  });

  it('gates update: oversize text is rejected, a small patch passes, stored items stay', async () => {
    const first = await add(rec('Small stored note about the lock timeout in the writer.', withFile()));
    const bad = await mutateMemory(target(), { op: 'update', actor: 'agent', payload: { id: first.record.id, patch: { text: 'word '.repeat(300) } } });
    expect(bad.code).toBe('too-large');
    const good = await mutateMemory(target(), { op: 'update', actor: 'agent', payload: { id: first.record.id, patch: { confidence: 0.5 } } });
    expect(good.status).toBe('ok');
  });

  it('legacy callers (no actor) and generated creators keep their old behaviour', async () => {
    const legacy = await mutateMemory(target(), { op: 'add', payload: rec('Bare legacy record with no evidence at all in it.', { createdBy: 'test' }) });
    expect(legacy.status).toBe('ok');
    const gen = await mutateMemory(target(), { op: 'add', actor: 'agent', payload: rec('Verification pattern x failed 3 times in the ledger here.', { createdBy: 'episode-hook' }) });
    expect(gen.status).toBe('ok');
  });
});

describe('markdown checker', () => {
  const engine = { tokenize, parseMarkdownBullets };
  const sources = ['docs/MEMORY.md', 'docs/memory/a.md'];
  const write = async (rel, text) => {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), text);
  };
  const run = (extra = {}) => checkMemorySources(root, { sources, engine, ...extra });

  it('passes a small core and warns (not violates) on a note naming no file', async () => {
    await write('docs/MEMORY.md', '# Memory\n\n- Retry policy lives in `src/a.js` and doubles each time.\n- The helper retryWithBackoff names no file anywhere in this note.\n');
    const res = await run();
    expect(res.ok).toBe(true);
    expect(res.warnings.map((w) => w.line)).toEqual([4]);
  });

  it('flags an over-cap core with an actionable message', async () => {
    const body = Array.from({ length: CORE_MAX_LINES + 5 }, (_, i) => `- item number ${i} about something distinct ${'x'.repeat(i % 7)}`).join('\n');
    await write('docs/MEMORY.md', `${body}\n`);
    const res = await run();
    expect(res.ok).toBe(false);
    expect(res.violations.find((v) => v.code === 'core-over-lines').message).toMatch(/merge items or move detail/);
  });

  it('flags a long core line, a secret and a near-duplicate', async () => {
    const dup = 'The recall engine ranks markdown bullets with BM25 and breaks ties on id never on a timestamp.';
    await write('docs/MEMORY.md', `- ${'long '.repeat(100)}\n- ${dup}\n- token AKIAIOSFODNN7EXAMPLE leaked in a note\n`);
    await write('docs/memory/a.md', `- ${dup} Again.\n`);
    const { scanText } = await import('../../src/core/sensitiveValueScanner.js');
    const res = await run({ scan: (t) => scanText(t, {}) });
    const codes = res.violations.map((v) => v.code);
    expect(codes).toEqual(expect.arrayContaining(['line-too-long', 'secret-detected', 'near-duplicate']));
  });

  it('honours [supersedes: slug]: no duplicate violation and unknown slugs are flagged', async () => {
    const dup = 'The recall engine ranks markdown bullets with BM25 and breaks ties on id never on a timestamp.';
    await write('docs/MEMORY.md', `- [id: old-rank] ${dup}\n- [supersedes: old-rank] ${dup} Revised.\n- [supersedes: ghost] some other replacement note text here\n`);
    const res = await run();
    expect(res.violations.map((v) => v.code)).toEqual(['unknown-supersedes']);
    expect(formatCheckLine(res)).toMatch(/^\[UKit memory\] docs\/MEMORY\.md:3 unknown-supersedes/);
  });

  it('the engine drops a superseded bullet and strips the tags from the text', async () => {
    await write('docs/MEMORY.md', '- [id: old-rank] The ranking uses a recency pre-cut before scoring anything.\n');
    await write('docs/memory/a.md', '- [supersedes: old-rank] The ranking scores every document with no recency pre-cut.\n');
    const docs = await loadMarkdownDocs(root, sources);
    const live = dropSuperseded(docs);
    expect(live).toHaveLength(1);
    expect(live[0].provenance).toBe('docs/memory/a.md:1');
    expect(live[0].text).not.toContain('supersedes');
  });

  it('ukit memory check: exit 1 with --json on a violation, 0 when clean', async () => {
    await write('docs/MEMORY.md', '- clean note naming `src/a.js` for the retry code path\n');
    const run1 = spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'memory', 'check', '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, UKIT_NO_UPDATE_CHECK: '1' } });
    expect(run1.status).toBe(0);
    expect(JSON.parse(run1.stdout).ok).toBe(true);
    await write('docs/MEMORY.md', `- ${'long '.repeat(100)}\n`);
    const run2 = spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'memory', 'check', '--json'], { cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, UKIT_NO_UPDATE_CHECK: '1' } });
    expect(run2.status).toBe(1);
    expect(JSON.parse(run2.stdout).violations[0].code).toBe('line-too-long');
  });

  it('PostToolUse advisory: one line on a violating memory source, exit 0, within budget', async () => {
    await write('docs/MEMORY.md', `- ${'long '.repeat(100)}\n`);
    const t0 = Date.now();
    const out = await runHook({
      payload: { tool_name: 'Edit', session_id: 's1', tool_input: { file_path: path.join(root, 'docs/MEMORY.md') }, tool_response: {} },
      projectRoot: root, env: {},
    });
    expect(Date.now() - t0).toBeLessThan(400);
    expect(out.code).toBe(0);
    expect(JSON.parse(out.stdout).hookSpecificOutput.additionalContext).toMatch(/line-too-long/);
    // A clean memory source stays silent; a non-source doc falls through to the normal hint.
    await write('docs/MEMORY.md', '- clean note naming `src/a.js` for the retry code path\n');
    const clean = await runHook({
      payload: { tool_name: 'Edit', session_id: 's1', tool_input: { file_path: path.join(root, 'docs/MEMORY.md') }, tool_response: {} },
      projectRoot: root, env: {},
    });
    expect(clean).toMatchObject({ code: 0, stdout: '' });
  });
});

describe('directory default, twins, mirror parity', () => {
  it('memory-check.mjs is the one implementation (memoryCheck.js only re-exports it) and imports only node: builtins', async () => {
    const a = await fs.readFile(path.join(REPO, 'src/core/memory/memoryCheck.js'), 'utf8');
    const b = await fs.readFile(path.join(REPO, 'template_project/.claude/ukit/runtime/memory-check.mjs'), 'utf8');
    expect(a.replace(/^\/\/.*\n/gm, '')).toBe("export * from '../../../template_project/.claude/ukit/runtime/memory-check.mjs';\n");
    expect([...b.matchAll(/^import .* from '([^']+)'/gm)].every((m) => m[1].startsWith('node:'))).toBe(true);
  });

  it('default sources cover docs/memory/*.md: a detail file of any name is recalled and checked', async () => {
    await fs.mkdir(path.join(root, 'docs/memory'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- core note about the retry policy in `src/a.js`\n');
    await fs.writeFile(path.join(root, 'docs/memory/zz-custom-topic.md'), '- The zebra scheduler drains its queue every eleven seconds.\n');
    await fs.writeFile(path.join(root, 'docs/memory/aaa.md'), '- Alpha detail note about the quartz cache eviction order.\n');
    await fs.writeFile(path.join(root, 'docs/memory/skip.txt'), '- not markdown at all in this file here\n');
    const entries = normalizeMemorySources({});
    expect(entries).toEqual(['docs/MEMORY.md', 'docs/memory/*.md']);
    expect(await expandMemorySources(root, entries)).toEqual(['docs/MEMORY.md', 'docs/memory/aaa.md', 'docs/memory/zz-custom-topic.md']);
    expect(matchesMemorySource(entries, 'docs/memory/zz-custom-topic.md')).toBe(true);
    expect(matchesMemorySource(entries, 'docs/memory/sub/x.md')).toBe(false);
    expect(matchesMemorySource(entries, 'docs/other.md')).toBe(false);
    const docs = await loadMarkdownDocs(root, entries);
    expect(docs.map((d) => d.provenance)).toEqual(['docs/MEMORY.md:1', 'docs/memory/aaa.md:1', 'docs/memory/zz-custom-topic.md:1']);
    // An explicit user list still wins exactly as before.
    expect(normalizeMemorySources({ memory: { sources: ['docs/MEMORY.md'] } })).toEqual(['docs/MEMORY.md']);
    // The advisory fires for the arbitrary detail file.
    await fs.writeFile(path.join(root, 'docs/memory/zz-custom-topic.md'), `- ${'long '.repeat(400)}\n`);
    const out = await runHook({
      payload: { tool_name: 'Write', session_id: 's2', tool_input: { file_path: path.join(root, 'docs/memory/zz-custom-topic.md') }, tool_response: {} },
      projectRoot: root, env: {},
    });
    expect(JSON.parse(out.stdout).hookSpecificOutput.additionalContext).toMatch(/bullet-too-long/);
  });

  it('a malformed glob entry is dropped; a missing directory contributes nothing', async () => {
    expect(normalizeMemorySources({ memory: { sources: ['docs/**/*.md', '*.md', 'docs/memory/*.md'] } })).toEqual(['docs/memory/*.md']);
    expect(await loadMarkdownDocs(root, ['docs/nope/*.md'])).toEqual([]);
  });

  it('collapseTwins keeps one of a core line and its own detail note, never an unrelated one', () => {
    const detail = { doc: { type: 'markdown', provenance: 'docs/memory/x.md:3', text: 'The scheduler drains its queue every eleven seconds because of the quartz cache.' }, score: 2 };
    const core = { doc: { type: 'markdown', provenance: 'docs/MEMORY.md:9', text: 'Scheduler drains queue every eleven seconds, quartz cache. Detail: docs/memory/x.md.' }, score: 3 };
    const other = { doc: { type: 'markdown', provenance: 'docs/memory/y.md:1', text: 'Completely different note about lock timeouts and owners.' }, score: 1 };
    expect(collapseTwins([core, other, detail]).map((e) => e.doc.provenance)).toEqual(['docs/memory/y.md:1', 'docs/memory/x.md:3']);
    expect(collapseTwins([core, other, detail], 'core').map((e) => e.doc.provenance)).toEqual(['docs/MEMORY.md:9', 'docs/memory/y.md:1']);
    expect(collapseTwins([core, other]).map((e) => e.doc.provenance)).toEqual(['docs/MEMORY.md:9', 'docs/memory/y.md:1']);
  });

  it('the checker warns only for code notes that name no file', async () => {
    const write = (rel, t) => fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true }).then(() => fs.writeFile(path.join(root, rel), t));
    await write('docs/MEMORY.md', '## Protocol\n\n- Owner prefers short answers and no emojis anywhere in output.\n\n## Notes\n\n- The retry helper retryWithBackoff doubles the delay on every attempt.\n- Owner decided that releases ship without asking for approval each time.\n');
    const res = await checkMemorySources(root, { sources: ['docs/MEMORY.md'], engine: { tokenize, parseMarkdownBullets } });
    expect(res.warnings.map((w) => w.line)).toEqual([7]);
  });
});

describe('strict by default on the CLI write path', () => {
  const ukit = (args, extraEnv = {}) => spawnSync(process.execPath, [path.join(REPO, 'bin/ukit'), 'memory', ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home, UKIT_NO_UPDATE_CHECK: '1', ...extraEnv },
  });
  const note = 'The scheduler drains its work queue every eleven seconds and then sleeps until the next tick.';

  it('defaults memory.writeGate to strict and validates its values', async () => {
    const { buildDefaultRuntimeConfig, validateRuntimeConfig } = await import('../../src/core/runtimeConfig.js');
    const cfg = buildDefaultRuntimeConfig();
    expect(cfg.memory.writeGate).toBe('strict');
    const bad = { ...cfg, memory: { ...cfg.memory, writeGate: 'loose' } };
    const res = validateRuntimeConfig(bad);
    expect(JSON.stringify(res)).toMatch(/memory\.writeGate/);
  });

  it('--user add: first write ok, near-duplicate rejected with one reason line + fix and exit 1, no file evidence needed', () => {
    const first = ukit(['--user', 'add', note]);
    expect(first.status).toBe(0);
    expect(first.stdout).toMatch(/Added user record/);
    const dup = ukit(['--user', 'add', `${note} Again.`]);
    expect(dup.status).toBe(1);
    const lines = dup.stdout.trim().split('\n').filter((l) => l.includes('rejected'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/near-duplicate: .*\(to pass: .*supersedes\)/);
  });

  it('--user add: oversize and secret are rejected with a non-zero exit', () => {
    const big = ukit(['--user', 'add', 'word '.repeat(300)]);
    expect(big.status).toBe(1);
    expect(big.stdout).toMatch(/too-large/);
    const sec = ukit(['--user', 'add', 'deploy key AKIAIOSFODNN7EXAMPLE and secret wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY']);
    expect(sec.stdout).toMatch(/secret-detected/);
  });

  it('--user add: a secret rejection exits non-zero', () => {
    const sec = ukit(['--user', 'add', 'deploy key AKIAIOSFODNN7EXAMPLE and secret wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY']);
    expect(sec.status).toBe(1);
  });

  describe('propose', () => {
    const text = 'Always run the migration dry run before applying a schema change to the shared database.';
    const propose = (t) => ukit(['propose', t, '--project', 'demo']);
    beforeEach(async () => { await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true }); });

    it('accepts a normal proposal', () => {
      const res = propose(text);
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/Proposed pc_/);
    });

    it('rejects an oversize proposal with a one-line reason and exit 1', () => {
      const res = propose('word '.repeat(300));
      expect(res.status).toBe(1);
      expect(res.stdout).toMatch(/^\[UKit\] rejected: too-large: .*\(to pass: /m);
    });

    it('rejects a secret and exits 1 without echoing it', () => {
      const res = propose('deploy key AKIAIOSFODNN7EXAMPLE and secret wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY');
      expect(res.status).toBe(1);
      expect(res.stdout).toMatch(/secret-detected/);
      expect(res.stdout).not.toContain('AKIAIOSFODNN7EXAMPLE');
    });

    it('rejects a near-duplicate of a pending candidate', () => {
      expect(propose(text).status).toBe(0);
      const res = propose(`${text} Thanks`);
      expect(res.status).toBe(1);
      expect(res.stdout).toMatch(/rejected: near-duplicate: .*\(to pass: /);
    });

    it('memory.writeGate "off" lets the duplicate through', async () => {
      await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
      await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memory: { writeGate: 'off' } }));
      expect(propose(text).status).toBe(0);
      expect(propose(`${text} Thanks`).status).toBe(0);
    });
  });

  it('memory.writeGate "off" lets the duplicate through', async () => {
    await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memory: { writeGate: 'off' } }));
    expect(ukit(['--user', 'add', note]).status).toBe(0);
    const dup = mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', actor: 'agent', payload: rec('Bare note with no evidence at all about nothing in particular.') });
    expect((await dup).status).toBe('ok');
  });

  it('user scope: writeGate "off" in the project config accepts a near-duplicate; the default rejects it', async () => {
    await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
    expect(ukit(['--user', 'add', note]).status).toBe(0);
    expect(ukit(['--user', 'add', `${note} Again.`]).status).toBe(1);
    await fs.writeFile(path.join(root, '.ukit/storage/config.json'), JSON.stringify({ memory: { writeGate: 'off' } }));
    const off = ukit(['--user', 'add', `${note} Once more.`]);
    expect(off.status).toBe(0);
    expect(off.stdout).not.toMatch(/rejected/);
  });

  it('user store with no actor is strict (library callers included); a project store with no actor gets the size cap only', async () => {
    const userTarget = { kind: 'user', homeDir: home };
    const first = await mutateMemory(userTarget, { op: 'add', payload: { type: 'derived_fact', scope: 'user', text: note, provenance: 'lib', createdBy: 'lib' } });
    expect(first.status).toBe('ok');
    const dup = await mutateMemory(userTarget, { op: 'add', payload: { type: 'derived_fact', scope: 'user', text: `${note} Again.`, provenance: 'lib', createdBy: 'lib' } });
    expect(dup).toMatchObject({ status: 'rejected', code: 'near-duplicate' });
    const bare = await mutateMemory(target(), { op: 'add', payload: { type: 'derived_fact', scope: 'repo', text: note, provenance: 'lib', createdBy: 'lib' } });
    expect(bare.status).toBe('ok');
  });
});

describe('memory check: Detail pointers', () => {
  const engine = { tokenize, parseMarkdownBullets };
  const run = async (core) => {
    await fs.mkdir(path.join(root, 'docs/memory'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), core);
    return checkMemorySources(root, { sources: ['docs/MEMORY.md'], engine });
  };

  it('passes when every pointer resolves', async () => {
    await fs.mkdir(path.join(root, 'docs/memory'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/memory/real.md'), '- x\n');
    const res = await run('- item one. Detail: `docs/memory/real.md`\n');
    expect(res.violations.filter((v) => v.code === 'missing-detail')).toEqual([]);
  });

  it('flags a missing file and a pointer that escapes the project root', async () => {
    const res = await run('- gone. Detail: `docs/memory/nope.md`\n- out. Detail: `../outside.md`\n- abs. Detail: `/etc/hosts.md`\n');
    const v = res.violations.filter((x) => x.code === 'missing-detail');
    expect(v.map((x) => x.line)).toEqual([1, 2, 3]);
    expect(v[0].message).toMatch(/does not exist/);
    expect(v[1].message).toMatch(/escapes the project root/);
    expect(res.ok).toBe(false);
  });
});

describe('edit-hint memory advisory dedupe', () => {
  it('shows the same finding once per task, shows it again for a new finding or a new task', async () => {
    const edit = (session) => runHook({
      payload: { tool_name: 'Edit', session_id: session, tool_input: { file_path: path.join(root, 'docs/MEMORY.md') }, tool_response: {} },
      projectRoot: root, env: {},
    });
    await fs.mkdir(path.join(root, 'docs'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), `- ${'long '.repeat(100)}\n`);
    expect((await edit('d1')).stdout).toMatch(/line-too-long/);
    expect(await edit('d1')).toMatchObject({ code: 0, stdout: '' });
    expect(await edit('d1')).toMatchObject({ code: 0, stdout: '' });
    // a different finding is new information
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), `- fine\n- ${'longer '.repeat(100)}\n`);
    expect((await edit('d1')).stdout).toMatch(/line-too-long/);
    // another session/task starts fresh
    expect((await edit('d2')).stdout).toMatch(/line-too-long/);
  });
});

describe('defaults', () => {
  it('memory.sources default includes the core and docs/memory/*; a core-only project still works', async () => {
    const sources = await expandMemorySources(root, normalizeMemorySources({}));
    expect(sources).toEqual(['docs/MEMORY.md']);
    await fs.mkdir(path.join(root, 'docs'), { recursive: true });
    await fs.writeFile(path.join(root, 'docs/MEMORY.md'), '- the only note in this installed project\n');
    const docs = await loadMarkdownDocs(root, sources);
    expect(docs.map((d) => d.provenance)).toEqual(['docs/MEMORY.md:1']);
  });

  it('this repo core stays inside the cap and every detail file exists', async () => {
    const res = await checkMemorySources(REPO, { sources: await expandMemorySources(REPO, normalizeMemorySources({})), engine: { tokenize, parseMarkdownBullets } });
    expect(res.violations).toEqual([]);
    expect(res.stats.coreBytes).toBeLessThanOrEqual(12000);
    expect(res.stats.coreLines).toBeLessThanOrEqual(CORE_MAX_LINES);
    expect(res.stats.files).toBe(8); // 3.5.13: + docs/memory/testing.md seed
  });
});
