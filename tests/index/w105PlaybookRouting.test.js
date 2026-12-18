// @test-size small
// V5-06 wave 10: the router selects a rule from the actual prompt, resolves it to the owning playbook source, degrades
// honestly when the file is missing, and a project override changes which file is delivered. Temp dirs only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolvePlaybookId, resolvePlaybookRoute, loadRegistry } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { resolveModelRoles, formatModelRolesBlock, DEFAULT_MODEL_ROLES } from '../../template_project/.claude/ukit/index/route-task.mjs';

const BUILTIN = path.resolve(import.meta.dirname, '../../template_user/playbooks');
const tmps = [];
const tmp = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w105rt-'))); tmps.push(d); return d; };
afterEach(() => { while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true }); });
const rid = (promptText, executionMode, extra = {}) => resolvePlaybookId({ promptText, executionMode, builtinDir: BUILTIN, homeDir: null, ...extra });

describe('V5-06 deterministic rule selection by normal routing', () => {
  // V5-06 #488 #81
  it('different prompts select different playbooks and a plain prompt selects none', async () => {
    expect((await rid('fix the crash bug in login', 'local-fix')).playbookId).toBe('bug-fix');
    expect((await rid('add a new feature to export csv', 'local-build')).playbookId).toBe('small-feature');
    expect((await rid('why does this error happen, investigate', 'find-cause')).playbookId).toBe('investigation');
    expect(await rid('', 'local-fix')).toMatchObject({ playbookId: null, reason: 'no-route-match' });
  });

  // V5-06 #489
  it('a trivial lane applies no playbook ceremony while the same prompt in a fix lane applies one', async () => {
    expect(await rid('typo in label', 'tiny-fix')).toMatchObject({ playbookId: null, reason: 'trivial-lane', fastPath: 'none' });
    expect((await rid('fix the crash bug in login', 'local-fix')).fastPath).toBe('bug-fix');
  });

  // V5-06 #488
  it('the same input always resolves to the same record so selection is deterministic', async () => {
    const a = await rid('fix the crash bug in login', 'local-fix');
    const b = await rid('fix the crash bug in login', 'local-fix');
    expect(b).toEqual(a);
  });

  // V5-06 #109 #140
  it('the resolved record names the file and source that own the playbook', async () => {
    const r = await rid('fix the crash bug in login', 'local-fix');
    expect(r).toMatchObject({ source: 'builtin', file: path.join(BUILTIN, 'bug-fix.md') });
  });

  // V5-06 #109
  it('a project override of the matched playbook is the file the router hands to the caller', async () => {
    const proj = tmp(); const d = path.join(proj, '.ukit', 'playbooks'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'bug-fix.md'), '---\nid: bug-fix\nlanes: [find-cause]\n---\n1. mine\nReply: what changed.\n');
    const r = await resolvePlaybookRoute({ promptText: 'fix the crash bug in login', executionMode: 'local-fix', projectRoot: proj, homeDir: null, builtinDir: BUILTIN });
    expect(r).toMatchObject({ playbookId: 'bug-fix', file: path.join(d, 'bug-fix.md') });
  });

  // V5-06 #225
  it('a deleted playbook file degrades to plain mode naming the group instead of failing', async () => {
    const r = await resolvePlaybookRoute({ promptText: 'fix the crash bug in login', executionMode: 'local-fix', registry: [] });
    expect(r).toMatchObject({ playbookId: null, workGroup: 'bug-fix', playbookLoad: 'missing', reason: 'playbook-missing' });
  });

  // V5-06 #123
  it('an unreadable registry never throws and reports a route error', async () => {
    const r = await rid('fix the crash bug in login', 'local-fix', { registry: 'not-an-array' });
    expect(r.playbookId).toBeNull();
    expect(r.reason).toBe('registry-error');
  });

  // V5-06 #101 #110
  it('worker roles resolve to tiers by default and an invalid override warns and falls back', () => {
    expect(resolveModelRoles(null).roles).toEqual(DEFAULT_MODEL_ROLES);
    const r = resolveModelRoles({ modelRoles: { code: 'bogus', 'fast-worker': 'inherit-parent', ghost: 'lite' } });
    expect(r.roles.code).toBe('code');
    expect(r.roles['fast-worker']).toBe('inherit-parent');
    expect(r.warnings).toHaveLength(2);
    expect(r.warnings.join(' ')).toMatch(/modelRoles\.code.*using default/);
    expect(r.warnings.join(' ')).toMatch(/ghost.*not a known role/);
  });

  // V5-06 #490
  it('the roles block is byte stable for unchanged config and reflects an override', () => {
    const a = formatModelRolesBlock(resolveModelRoles(null).roles);
    expect(formatModelRolesBlock(resolveModelRoles(null).roles)).toBe(a);
    expect(a).toContain('fast-worker→lite');
    expect(formatModelRolesBlock(resolveModelRoles({ modelRoles: { 'fast-worker': 'code' } }).roles)).toContain('fast-worker→code');
  });

  // V5-06 #225
  it('a malformed user playbook is flagged invalid in the registry rather than served', async () => {
    const home = tmp(); const d = path.join(home, '.ukit', 'playbooks'); fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'broken.md'), '---\nlanes: []\n---\nbody\n');
    const recs = await loadRegistry({ homeDir: home, builtinDir: BUILTIN });
    expect(recs.find((r) => r.file === path.join(d, 'broken.md'))).toMatchObject({ frontmatterValid: false, playbookId: null, source: 'user' });
  });
});
