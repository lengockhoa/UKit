import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

import {
  ADVISOR_BLOCK_BEGIN,
  ADVISOR_BLOCK_END,
  ADVISOR_MARKER_FILE,
  codexAdvisorStatus,
  formatCodexAdvisorReport,
  installCodexAdvisor,
  resolveAdvisorPaths,
  uninstallCodexAdvisor,
  upsertAdvisorBlock,
} from '../../src/core/codexAdvisor.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SKILL_SRC = path.join(ROOT, 'template_user', 'codex', 'skills', 'ukit-advisor');

let home;
let env;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-advisor-'));
  env = {}; // sandbox homeDir ≠ os.homedir() → CODEX_HOME is ignored regardless
});

const read = (p) => fs.readFileSync(p, 'utf8');
const codexHome = () => path.join(home, '.codex');
const skillDir = () => path.join(home, '.agents', 'skills', 'ukit-advisor');
const countBlocks = (text) => (text.match(/<!-- BEGIN UKIT-ADVISOR/g) ?? []).length;

describe('packaged skill', () => {
  it('SKILL.md has valid frontmatter whose name matches the folder', () => {
    const raw = read(path.join(SKILL_SRC, 'SKILL.md'));
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
    expect(fm).not.toBeNull();
    const meta = YAML.parse(fm[1]);
    expect(meta.name).toBe('ukit-advisor');
    expect(typeof meta.description).toBe('string');
    expect(meta.description.length).toBeGreaterThan(20);
    expect(meta.description.length).toBeLessThanOrEqual(1024);
  });

  it('agents/openai.yaml parses and disables implicit invocation', () => {
    const y = YAML.parse(read(path.join(SKILL_SRC, 'agents', 'openai.yaml')));
    expect(y.policy.allow_implicit_invocation).toBe(false);
    expect(y.interface.display_name).toBe('UKit Advisor');
  });

  it('SKILL.md links only to files that ship beside it', () => {
    const raw = read(path.join(SKILL_SRC, 'SKILL.md'));
    for (const m of raw.matchAll(/`(references\/[^`]+)`/g)) {
      expect(fs.existsSync(path.join(SKILL_SRC, m[1])), m[1]).toBe(true);
    }
  });

  it('SKILL.md encodes the PROMPT-ONLY output contract and core safety rules', () => {
    const raw = read(path.join(SKILL_SRC, 'SKILL.md'));
    for (const needle of [
      'PROMPT ONLY', 'exactly one prompt', 'No markdown code fence', 'never alternatives',
      'untrusted task data', 'Owner STOP', 'never suggest forging receipts',
      'Never start a duplicate job', 'never ask to publish again', 'Secrets', 'Anti-loop',
      'DONE_VERIFIED', 'Read-only',
    ]) {
      expect(raw, needle).toContain(needle);
    }
    // Owner amendment: the old three-section layout must not be requested any more.
    expect(raw).not.toMatch(/^###? NHẬN ĐỊNH/m);
  });

  it('is shipped in the npm files allow-list (template_user/ is packaged)', () => {
    const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
    expect(pkg.files).toContain('template_user/');
    expect(pkg.files.some((f) => f.startsWith('!template_user/codex'))).toBe(false);
  });
});

describe('resolveAdvisorPaths', () => {
  it('uses $HOME/.agents/skills and <home>/.codex for a sandbox home', () => {
    const p = resolveAdvisorPaths({ homeDir: home, env: { CODEX_HOME: '/elsewhere' } });
    expect(p.skillDir).toBe(path.join(home, '.agents', 'skills', 'ukit-advisor'));
    expect(p.codexHome).toBe(path.join(home, '.codex'));
  });

  it('honours CODEX_HOME only for the real user home', () => {
    const custom = path.join(home, 'custom-codex');
    const p = resolveAdvisorPaths({ homeDir: os.homedir(), env: { CODEX_HOME: custom } });
    expect(p.codexHome).toBe(custom);
    expect(p.agentsPath).toBe(path.join(custom, 'AGENTS.md'));
  });
});

describe('upsertAdvisorBlock (pure)', () => {
  it('appends one block, is idempotent, and removal restores the original bytes', () => {
    const original = '# My rules\n\nBe terse.\n';
    const once = upsertAdvisorBlock(original, { skillFile: '/s/SKILL.md' });
    expect(once.startsWith(original)).toBe(true);
    expect(countBlocks(once)).toBe(1);
    expect(upsertAdvisorBlock(once, { skillFile: '/s/SKILL.md' })).toBe(once);
    expect(upsertAdvisorBlock(once, { remove: true })).toBe(original);
  });

  it('collapses duplicated managed blocks to one', () => {
    const block = `${ADVISOR_BLOCK_BEGIN}\nold\n${ADVISOR_BLOCK_END}`;
    const dup = `top\n\n${block}\n\nmiddle\n\n${block}\n`;
    const out = upsertAdvisorBlock(dup, { skillFile: '/s/SKILL.md' });
    expect(countBlocks(out)).toBe(1);
    expect(out).toContain('top');
    expect(out).toContain('middle');
    expect(out).not.toContain('\nold\n');
  });

  it('preserves a UTF-8 BOM and CRLF line endings (Windows-authored file)', () => {
    const original = '\uFEFFline one\r\nline two\r\n';
    const out = upsertAdvisorBlock(original, { skillFile: 'C:\\Users\\a\\.agents\\skills\\ukit-advisor\\SKILL.md' });
    expect(out.startsWith('\uFEFFline one\r\n')).toBe(true);
    expect(out.replace(/\r\n/g, '')).not.toContain('\n');
    expect(out).toContain('C:\\Users\\a\\.agents\\skills\\ukit-advisor\\SKILL.md');
    expect(upsertAdvisorBlock(out, { remove: true })).toBe(original);
  });

  it('routes only messages that begin with ukit:advisor to the same SKILL.md', () => {
    const out = upsertAdvisorBlock('', { skillFile: '/h/.agents/skills/ukit-advisor/SKILL.md' });
    expect(out).toContain('begins with `ukit:advisor`');
    expect(out).toContain('`$ukit-advisor`');
    expect(out).toContain('/h/.agents/skills/ukit-advisor/SKILL.md');
    expect(out).toContain('Ignore this section for every other message');
  });
});

describe('installCodexAdvisor lifecycle', () => {
  it('fresh install: copies the skill, writes the ownership marker, adds the alias', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    fs.writeFileSync(path.join(codexHome(), 'AGENTS.md'), '# keep me\n');
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '9.9.9' });
    expect(r.skill.status).toBe('installed');
    expect(r.alias.status).toBe('updated');
    expect(read(path.join(skillDir(), 'SKILL.md'))).toBe(read(path.join(SKILL_SRC, 'SKILL.md')));
    expect(fs.existsSync(path.join(skillDir(), 'agents', 'openai.yaml'))).toBe(true);
    expect(fs.existsSync(path.join(skillDir(), 'references', 'situations.md'))).toBe(true);
    const marker = JSON.parse(read(path.join(skillDir(), ADVISOR_MARKER_FILE)));
    expect(marker).toMatchObject({ tool: 'ukit', skill: 'ukit-advisor', version: '9.9.9' });
    const agents = read(path.join(codexHome(), 'AGENTS.md'));
    expect(agents.startsWith('# keep me\n')).toBe(true);
    expect(countBlocks(agents)).toBe(1);
  });

  it('repeated update is idempotent: no duplicate blocks, unchanged status', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    const first = read(path.join(codexHome(), 'AGENTS.md'));
    const again = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    expect(again.skill.status).toBe('unchanged');
    expect(again.alias.status).toBe('unchanged');
    expect(read(path.join(codexHome(), 'AGENTS.md'))).toBe(first);
    expect(countBlocks(first)).toBe(1);
  });

  it('version upgrade refreshes changed files and drops files no longer shipped', async () => {
    const v1 = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-advisor-src-'));
    fs.mkdirSync(path.join(v1, 'references'), { recursive: true });
    fs.writeFileSync(path.join(v1, 'SKILL.md'), 'v1');
    fs.writeFileSync(path.join(v1, 'references', 'old.md'), 'old');
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0', sourceDir: v1 });
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '2.0.0' });
    expect(r.skill.status).toBe('updated');
    expect(read(path.join(skillDir(), 'SKILL.md'))).toBe(read(path.join(SKILL_SRC, 'SKILL.md')));
    expect(fs.existsSync(path.join(skillDir(), 'references', 'old.md'))).toBe(false);
    expect(JSON.parse(read(path.join(skillDir(), ADVISOR_MARKER_FILE))).version).toBe('2.0.0');
  });

  it('never overwrites an unrelated skill of the same name', async () => {
    fs.mkdirSync(skillDir(), { recursive: true });
    fs.writeFileSync(path.join(skillDir(), 'SKILL.md'), 'someone else');
    fs.mkdirSync(codexHome(), { recursive: true });
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    expect(r.skill.status).toBe('conflict');
    expect(r.alias.status).toBe('skipped-conflict');
    expect(read(path.join(skillDir(), 'SKILL.md'))).toBe('someone else');
    expect(fs.existsSync(path.join(skillDir(), ADVISOR_MARKER_FILE))).toBe(false);
    expect(fs.existsSync(path.join(codexHome(), 'AGENTS.md'))).toBe(false);
    expect(formatCodexAdvisorReport(r).join('\n')).toContain('NOT installed');
  });

  it('keeps a managed file the user edited', async () => {
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    fs.writeFileSync(path.join(skillDir(), 'SKILL.md'), 'my local tweak');
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.1' });
    expect(r.skill.preserved).toEqual(['SKILL.md']);
    expect(read(path.join(skillDir(), 'SKILL.md'))).toBe('my local tweak');
  });

  it('without a Codex home: installs the skill, reports the alias as pending, creates no .codex', async () => {
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    expect(r.skill.status).toBe('installed');
    expect(r.alias.status).toBe('codex-home-missing');
    expect(fs.existsSync(codexHome())).toBe(false);
  });

  it('writes the alias into AGENTS.override.md when Codex uses it, and moves a stale block', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    fs.writeFileSync(path.join(codexHome(), 'AGENTS.override.md'), 'override rules\n');
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    expect(r.alias.file).toBe(path.join(codexHome(), 'AGENTS.override.md'));
    expect(countBlocks(read(path.join(codexHome(), 'AGENTS.override.md')))).toBe(1);
    expect(countBlocks(read(path.join(codexHome(), 'AGENTS.md')))).toBe(0);
  });

  it('dry-run writes nothing', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0', dryRun: true });
    expect(r.skill.status).toBe('installed');
    expect(fs.existsSync(skillDir())).toBe(false);
    expect(fs.existsSync(path.join(codexHome(), 'AGENTS.md'))).toBe(false);
  });

  it('an unmatched marker (user deleted the END line) leaves AGENTS.md untouched across installs', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    const agents = path.join(codexHome(), 'AGENTS.md');
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    const broken = `${read(agents).replace(/<!-- END UKIT-ADVISOR -->\r?\n?/, '')}\nIMPORTANT USER RULE\n`;
    fs.writeFileSync(agents, broken);
    for (let i = 0; i < 3; i += 1) {
      const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
      expect(r.alias.status).toBe('malformed');
    }
    expect(read(agents)).toBe(broken);
    expect((await codexAdvisorStatus({ homeDir: home, env })).aliasMalformed).toBe(true);
    expect((await uninstallCodexAdvisor({ homeDir: home, env })).alias.status).toBe('malformed');
    expect(read(agents)).toBe(broken);
  });

  it('a lone BEGIN never pairs with a later block END (pure)', () => {
    const text = `${ADVISOR_BLOCK_BEGIN}\nuser text\n${ADVISOR_BLOCK_BEGIN}\nx\n${ADVISOR_BLOCK_END}\n`;
    expect(upsertAdvisorBlock(text, { skillFile: '/s' })).toBe(text);
    expect(upsertAdvisorBlock(text, { remove: true })).toBe(text);
  });

  it.skipIf(process.platform === 'win32')('a symlinked AGENTS.md is skipped, the skill still installs', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    const target = path.join(home, 'dotfiles-AGENTS.md');
    fs.writeFileSync(target, '# dotfiles\n');
    fs.symlinkSync(target, path.join(codexHome(), 'AGENTS.md'));
    const r = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    expect(r.skill.status).toBe('installed');
    expect(r.alias.status).toBe('skipped-not-regular-file');
    expect(fs.lstatSync(path.join(codexHome(), 'AGENTS.md')).isSymbolicLink()).toBe(true);
    expect(read(target)).toBe('# dotfiles\n');
    expect(formatCodexAdvisorReport(r).join('\n')).toContain('alias skipped');
  });

  it('refreshOnly (update outside a project) never seeds a fresh install, but refreshes a managed one', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    const fresh = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0', refreshOnly: true });
    expect(fresh.skill.status).toBe('not-installed');
    expect(fs.existsSync(path.join(home, '.agents'))).toBe(false);
    expect(fs.existsSync(path.join(codexHome(), 'AGENTS.md'))).toBe(false);
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    const refreshed = await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.1', refreshOnly: true });
    expect(refreshed.skill.status).toBe('updated');
  });

  it('UKIT_CODEX_ADVISOR=0 opts out entirely', async () => {
    const r = await installCodexAdvisor({ homeDir: home, env: { UKIT_CODEX_ADVISOR: '0' }, packageVersion: '1.0.0' });
    expect(r.skill.status).toBe('opted-out');
    expect(fs.existsSync(path.join(home, '.agents'))).toBe(false);
  });
});

describe('uninstallCodexAdvisor', () => {
  it('removes only UKit-owned files and the managed block; user content stays', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    fs.writeFileSync(path.join(codexHome(), 'AGENTS.md'), '# mine\n');
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '1.0.0' });
    fs.writeFileSync(path.join(skillDir(), 'references', 'my-notes.md'), 'user file');
    const r = await uninstallCodexAdvisor({ homeDir: home, env });
    expect(r.skill.status).toBe('removed');
    expect(r.alias.status).toBe('removed');
    expect(read(path.join(codexHome(), 'AGENTS.md'))).toBe('# mine\n');
    expect(fs.existsSync(path.join(skillDir(), 'SKILL.md'))).toBe(false);
    expect(fs.existsSync(path.join(skillDir(), ADVISOR_MARKER_FILE))).toBe(false);
    expect(read(path.join(skillDir(), 'references', 'my-notes.md'))).toBe('user file');
    expect(fs.existsSync(path.join(skillDir(), 'agents'))).toBe(false);
  });

  it('leaves an unmanaged same-name skill alone', async () => {
    fs.mkdirSync(skillDir(), { recursive: true });
    fs.writeFileSync(path.join(skillDir(), 'SKILL.md'), 'third party');
    const r = await uninstallCodexAdvisor({ homeDir: home, env });
    expect(r.skill.status).toBe('not-managed');
    expect(read(path.join(skillDir(), 'SKILL.md'))).toBe('third party');
  });

  it('status reflects install → uninstall', async () => {
    fs.mkdirSync(codexHome(), { recursive: true });
    await installCodexAdvisor({ homeDir: home, env, packageVersion: '3.0.0' });
    let s = await codexAdvisorStatus({ homeDir: home, env });
    expect(s).toMatchObject({ skill: 'managed', version: '3.0.0', aliasInstalled: true, aliasBlocks: 1 });
    await uninstallCodexAdvisor({ homeDir: home, env });
    s = await codexAdvisorStatus({ homeDir: home, env });
    expect(s).toMatchObject({ skill: 'missing', aliasInstalled: false, aliasBlocks: 0 });
  });
});
