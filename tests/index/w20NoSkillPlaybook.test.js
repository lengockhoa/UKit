// @test-size medium
// Batch 19 C8: a prompt that activates no skill still resolves and injects its playbook; informational,
// greeting and delivery-only prompts do not. C5: custom skills with `triggers:` route through the hook.
import { describe, expect, it } from 'vitest';
import { body, pb, useInstalledProject, write } from './w97PlaybookCallersHarness.js';

const p = useInstalledProject();
const REL = 'release version 1.0.1 and publish to npm';

describe('no-skill prompt playbook injection (C8)', () => {
  it('a release/publish prompt with no active skill gets the release playbook body', async () => {
    write(p.home, '.ukit/playbooks/release.md', pb('release', '1. SHIP-STEP', '[review-release]'));
    const h = await p.hook(REL);
    expect(h.exitCode).toBe(0);
    expect(body(h.stdout)).toBe('1. SHIP-STEP');
  });

  it.each(['what does the release playbook do?', 'hello', 'push luôn', 'git push'])('"%s" injects no playbook', async (prompt) => {
    write(p.home, '.ukit/playbooks/release.md', pb('release', '1. SHIP-STEP', '[review-release]'));
    const h = await p.hook(prompt);
    expect(h.stdout).not.toContain('<ukit-playbook');
  });
});

describe('custom skill routing (C5)', () => {
  const skill = (name, fm) => write(p.root, `.claude/skills/${name}/SKILL.md`, `---\nname: ${name}\n${fm}---\nbody\n`);

  it('routes a custom skill that declares triggers, and not one without', async () => {
    skill('acme-billing', 'description: billing helper\ntriggers:\n  - invoice export\n  - ledger sync\n');
    skill('acme-quiet', 'description: handles invoice export and ledger sync\n');
    const hit = await p.hook('please fix the invoice export bug now');
    expect(hit.stdout).toContain('.claude/skills/acme-billing/SKILL.md');
    expect(hit.stdout).not.toContain('acme-quiet');
    const miss = await p.hook('rename the button label');
    expect(miss.stdout).not.toContain('acme-billing');
  });

  it('does not match a trigger inside a longer word', async () => {
    skill('acme-billing', 'triggers: [ledger sync]\n');
    const h = await p.hook('explain ledger synchronization theory');
    expect(h.stdout).not.toContain('acme-billing');
  });

  it('a short single-word skill id is not a trigger by itself; a compound id still routes by name', async () => {
    skill('api', 'triggers:\n  - openapi schema\n');
    expect((await p.hook('add an api endpoint for invoices')).stdout).not.toContain('.claude/skills/api/SKILL.md');
    expect((await p.hook('regenerate the openapi schema')).stdout).toContain('.claude/skills/api/SKILL.md');
    skill('acme-billing', 'triggers:\n  - invoice export\n');
    expect((await p.hook('use acme-billing for this')).stdout).toContain('.claude/skills/acme-billing/SKILL.md');
  });

  it('route-task (Codex path) reaches the same custom skill', async () => {
    skill('acme-billing', 'triggers:\n  - invoice export\n');
    const r = p.codex('fix the invoice export bug');
    expect(r.out).toMatch(/skills:.*acme-billing/);
  });
});
