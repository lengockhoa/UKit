import { describe, it, expect } from 'vitest';

import {
  compilePermissionPolicy,
  PERMISSION_HOSTS,
  PERMISSION_MODES,
  PERMISSION_PRECEDENCE,
  CANONICAL_DENY,
} from '../../src/core/permissionPolicy.js';
import { VALID_PERMISSION_MODES } from '../../src/core/runtimeConfig.js';

describe('permissionPolicy exports', () => {
  it('exposes hosts, modes (reusing VALID_PERMISSION_MODES), precedence, canonical deny', () => {
    expect([...PERMISSION_HOSTS].sort()).toEqual(['claude', 'codex', 'omp']);
    expect(PERMISSION_MODES).toBe(VALID_PERMISSION_MODES);
    expect(PERMISSION_PRECEDENCE).toEqual([
      'hard-deny',
      'protected-guard',
      'host-deny',
      'explicit-allow',
      'mode-fallback',
    ]);
    expect(CANONICAL_DENY.length).toBeGreaterThan(0);
  });
});

describe('compilePermissionPolicy', () => {
  it('unattended + eval-false → zero promptReachable, evalPosture deny', () => {
    for (const host of ['claude', 'omp']) {
      const policy = compilePermissionPolicy({
        permissionMode: 'unattended',
        allowUnsafeEval: false,
        host,
      });
      expect(policy.promptReachable).toEqual([]);
      expect(policy.evalPosture).toBe('deny');
      expect(policy.allowsPrompts).toBe(false);
    }
  });

  it('precedence order: entry in two tiers resolves to the higher', () => {
    // host-deny beats explicit-allow
    let policy = compilePermissionPolicy({
      permissionMode: 'interactive',
      host: 'omp',
      surfaces: { deny: ['shared-entry'], allow: ['shared-entry'] },
    });
    const denied = policy.rules.find((r) => r.entry === 'shared-entry');
    expect(denied.tier).toBe('host-deny');
    expect(denied.action).toBe('deny');
    expect(policy.deny).toContain('shared-entry');
    expect(policy.allow).not.toContain('shared-entry');

    // protected-guard beats host-deny
    policy = compilePermissionPolicy({
      permissionMode: 'interactive',
      host: 'omp',
      surfaces: { protect: ['guarded-entry'], deny: ['guarded-entry'] },
    });
    const guarded = policy.rules.find((r) => r.entry === 'guarded-entry');
    expect(guarded.tier).toBe('protected-guard');
    expect(guarded.action).toBe('deny');

    // explicit-allow beats mode-fallback
    policy = compilePermissionPolicy({
      permissionMode: 'unattended',
      host: 'omp',
      surfaces: { allow: ['custom-safe'] },
    });
    const allowed = policy.rules.find((r) => r.entry === 'custom-safe');
    expect(allowed.tier).toBe('explicit-allow');
    expect(allowed.action).toBe('allow');

    // hard-deny beats everything: canonical catastrophic entry even when surface allows it
    const catastrophic = CANONICAL_DENY.find((e) => e.hardDeny === true);
    policy = compilePermissionPolicy({
      permissionMode: 'interactive',
      host: 'omp',
      surfaces: { allow: [catastrophic.omp] },
    });
    const hard = policy.rules.find((r) => r.entry === catastrophic.omp);
    expect(hard.tier).toBe('hard-deny');
    expect(hard.action).toBe('deny');
  });

  it('interactive mode → prompts allowed, reported not failed', () => {
    const policy = compilePermissionPolicy({
      permissionMode: 'interactive',
      host: 'claude',
      surfaces: { ask: ['Bash(gh pr create:*)'] },
    });
    expect(policy.promptReachable.length).toBeGreaterThan(0);
    expect(policy.allowsPrompts).toBe(true);
    expect(policy.warnings).not.toContain('prompt-reachable-under-unattended');
  });

  it('unknown mode/host → throws UKIT_EPOLICY', () => {
    expect(() =>
      compilePermissionPolicy({ permissionMode: 'bogus', host: 'claude' })
    ).toThrowError(/^UKIT_EPOLICY/);
    expect(() =>
      compilePermissionPolicy({ permissionMode: 'unattended', host: 'bogus' })
    ).toThrowError(/^UKIT_EPOLICY/);
  });

  it('all three hosts compile; codex is report-only posture', () => {
    for (const host of PERMISSION_HOSTS) {
      const policy = compilePermissionPolicy({ permissionMode: 'unattended', host });
      expect(policy.mode).toBe('unattended');
      expect(policy.effectiveMode).toBe('unattended');
      expect(Array.isArray(policy.deny)).toBe(true);
      expect(Array.isArray(policy.allow)).toBe(true);
      expect(Array.isArray(policy.protections)).toBe(true);
      expect(Array.isArray(policy.warnings)).toBe(true);
      expect(policy.deny).toEqual(
        expect.arrayContaining(CANONICAL_DENY.map((e) => e[host]))
      );
    }
    const codex = compilePermissionPolicy({ permissionMode: 'unattended', host: 'codex' });
    expect(codex.enforcement).toBe('report-only');
    const claude = compilePermissionPolicy({ permissionMode: 'unattended', host: 'claude' });
    expect(claude.enforcement).toBe('enforced');
  });

  it('eval allow only when knob true; mismatch surfaces warn unsafe-eval-mismatch', () => {
    // surface requests allow but knob false → deny + warning
    let policy = compilePermissionPolicy({
      permissionMode: 'unattended',
      allowUnsafeEval: false,
      host: 'omp',
      surfaces: { evalApproval: 'allow' },
    });
    expect(policy.evalPosture).toBe('deny');
    expect(policy.warnings).toContain('unsafe-eval-mismatch');

    // knob true but surface deny → allow + warning
    policy = compilePermissionPolicy({
      permissionMode: 'unattended',
      allowUnsafeEval: true,
      host: 'omp',
      surfaces: { evalApproval: 'deny' },
    });
    expect(policy.evalPosture).toBe('allow');
    expect(policy.warnings).toContain('unsafe-eval-mismatch');

    // knob true + surface allow → no warning
    policy = compilePermissionPolicy({
      permissionMode: 'unattended',
      allowUnsafeEval: true,
      host: 'omp',
      surfaces: { evalApproval: 'allow' },
    });
    expect(policy.evalPosture).toBe('allow');
    expect(policy.warnings).not.toContain('unsafe-eval-mismatch');
  });

  it('generic rm catch-all removed: no host deny contains rm -rf:* / rm -rf * / bare rm -rf (cycle-41 TASK-001)', () => {
    // The static catch-all used to outrank the block-dangerous hook's
    // safe-cleanup allowlist. Generic `rm -rf <dir>` is now owned solely by
    // the fail-closed hook; CANONICAL_DENY keeps only the hard rm entries.
    expect(CANONICAL_DENY.some((e) => e.id === 'rm-rf-any')).toBe(false);
    for (const host of PERMISSION_HOSTS) {
      const policy = compilePermissionPolicy({ permissionMode: 'unattended', host });
      expect(policy.deny).not.toContain('Bash(rm -rf:*)');
      expect(policy.deny).not.toContain('rm -rf *');
      expect(policy.deny).not.toContain('rm -rf');
    }
    // Every other canonical id is still present on every host surface.
    const expectedIds = CANONICAL_DENY.map((e) => e.id);
    expect(expectedIds).toEqual([
      'git-reset-hard', 'git-push-force', 'git-push-force-short',
      'git-push-force-with-lease', 'git-clean-fd', 'git-checkout-dot',
      'git-restore-dot', 'rm-rf-root', 'rm-rf-home', 'rm-rf-parent',
      'rm-rf-dot', 'dd-raw-device', 'write-raw-device', 'mkfs', 'fork-bomb',
    ]);
  });

  it('deterministic: same input → deep-equal output across calls', () => {
    const input = {
      permissionMode: 'safe-auto',
      allowUnsafeEval: true,
      host: 'omp',
      surfaces: { deny: ['x'], allow: ['y', 'x'], ask: ['z'], evalApproval: 'allow' },
    };
    const a = compilePermissionPolicy(input);
    const b = compilePermissionPolicy(input);
    expect(a).toEqual(b);
  });
});
