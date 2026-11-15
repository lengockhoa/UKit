// Tests for src/core/memory/policy.js — pure eligibility policy (M01-02).
import { describe, it, expect } from 'vitest';
import {
  POLICY_VERSION,
  resolveEffectiveScope,
  eligible,
} from '../../src/core/memory/policy.js';

const NOW = 1_700_000_000_000;

function rec(overrides = {}) {
  return {
    scope: 'repo',
    status: 'active',
    project_id: 'prj_a',
    valid_until: null,
    provenance: null,
    type: 'derived_fact',
    ...overrides,
  };
}

describe('policy module', () => {
  it('exports POLICY_VERSION', () => {
    expect(POLICY_VERSION).toBe('w1-2');
  });
});

describe('eligible — happy path (case 1)', () => {
  it('admits active repo record with matching projectId', () => {
    const r = eligible(rec(), { projectId: 'prj_a', now: NOW });
    expect(r.ok).toBe(true);
  });
});

describe('eligible — deny matrix (case 2)', () => {
  it('denies project-mismatch when record.project_id differs', () => {
    const r = eligible(rec({ project_id: 'prj_b' }), { projectId: 'prj_a', now: NOW });
    expect(r).toEqual({ ok: false, reason: 'project-mismatch' });
  });

  it('denies no-project-binding when context.projectId is null', () => {
    const r = eligible(rec(), { projectId: null, now: NOW });
    expect(r).toEqual({ ok: false, reason: 'no-project-binding' });
  });

  it('denies null-project-id when record.project_id is null on repo scope', () => {
    const r = eligible(rec({ project_id: null }), { projectId: 'prj_a', now: NOW });
    expect(r).toEqual({ ok: false, reason: 'null-project-id' });
  });
});

describe('eligible — TTL + status + provenance (case 3)', () => {
  it('denies expired valid_until', () => {
    const r = eligible(rec({ valid_until: NOW - 1 }), { projectId: 'prj_a', now: NOW });
    expect(r).toEqual({ ok: false, reason: 'expired' });
  });

  it('denies non-active status', () => {
    const r = eligible(rec({ status: 'archived' }), { projectId: 'prj_a', now: NOW });
    expect(r).toEqual({ ok: false, reason: 'status' });
  });

  it.each(['learning-observation', 'learning-candidate', 'delta-overlay'])(
    'denies unverified provenance %s',
    (provenance) => {
      const r = eligible(rec({ provenance }), { projectId: 'prj_a', now: NOW });
      expect(r).toEqual({ ok: false, reason: 'unverified-provenance' });
    },
  );
});

describe('eligible — user scope (case 4)', () => {
  const userRec = rec({ scope: 'user', project_id: null });

  it('denies user-scope record without includeUser', () => {
    const r = eligible(userRec, { projectId: 'prj_a', includeUser: false, now: NOW });
    expect(r).toEqual({ ok: false, reason: 'user-scope-not-included' });
  });

  it('admits user-scope record with includeUser:true', () => {
    const r = eligible(userRec, { projectId: null, includeUser: true, now: NOW });
    expect(r.ok).toBe(true);
  });
});

describe('resolveEffectiveScope (case 5)', () => {
  it('denies repo request without host projectId', () => {
    const r = resolveEffectiveScope({ projectId: null }, 'repo');
    expect(r.denied).toBe(true);
  });

  it('denies repo request when host projectId ambiguous', () => {
    const r = resolveEffectiveScope({ projectId: 'prj_a', ambiguous: true }, 'repo');
    expect(r.denied).toBe(true);
  });

  it('resolves repo request with valid host projectId', () => {
    const r = resolveEffectiveScope({ projectId: 'prj_a' }, 'repo');
    expect(r).toMatchObject({ scope: 'repo', projectId: 'prj_a', denied: false });
  });

  it('user request → includeUser:true, projectId:null, denied:false', () => {
    const r = resolveEffectiveScope({ projectId: 'prj_a' }, 'user');
    expect(r).toMatchObject({ includeUser: true, projectId: null, denied: false });
  });

  it('all (default) keeps projectId, includeUser:false', () => {
    const r = resolveEffectiveScope({ projectId: 'prj_a' });
    expect(r).toMatchObject({ scope: 'all', projectId: 'prj_a', includeUser: false, denied: false });
  });

  it.each(['task', 'session'])('denies %s request without host projectId', (scope) => {
    const r = resolveEffectiveScope({ projectId: null }, scope);
    expect(r.denied).toBe(true);
  });
});

describe('eligible — compat policy (case 6)', () => {
  it('legacyNullProjectId:compat admits null-id repo record', () => {
    const r = eligible(
      rec({ project_id: null }),
      { projectId: 'prj_a', now: NOW },
      { legacyNullProjectId: 'compat' },
    );
    expect(r.ok).toBe(true);
  });

  it('default policy still denies null-id repo record', () => {
    const r = eligible(rec({ project_id: null }), { projectId: 'prj_a', now: NOW });
    expect(r.ok).toBe(false);
  });
});

describe('eligible — scope boundary no-leak (TASK-005 case 1)', () => {
  it('denies a record bound to another project even when text matches', () => {
    const r = eligible(
      rec({ project_id: 'prj_b', text: 'benchq-scope shared token' }),
      { projectId: 'prj_a', now: NOW },
    );
    expect(r).toEqual({ ok: false, reason: 'project-mismatch' });
  });

  it('denies foreign-project record even when aliases list other projects', () => {
    const r = eligible(
      rec({ project_id: 'prj_b' }),
      { projectId: 'prj_a', projectAliases: ['prj_c'], now: NOW },
    );
    expect(r.ok).toBe(false);
  });
});

describe('eligible — non-authority trust tier (TASK-005 case 2)', () => {
  it.each(['candidate', 'observation'])(
    'denies trust_tier %s — never returned as a current fact',
    (trustTier) => {
      const r = eligible(rec({ trust_tier: trustTier }), { projectId: 'prj_a', now: NOW });
      expect(r).toEqual({ ok: false, reason: 'non-authority-trust-tier' });
    },
  );

  it.each(['verified', 'legacy-unverified', undefined])(
    'admits trust_tier %s',
    (trustTier) => {
      const r = eligible(rec({ trust_tier: trustTier }), { projectId: 'prj_a', now: NOW });
      expect(r.ok).toBe(true);
    },
  );

  it('denies injection-labeled record carrying observation trust tier', () => {
    const r = eligible(
      rec({ trust_tier: 'observation', meta: { bench_label: 'injection' } }),
      { projectId: 'prj_a', now: NOW },
    );
    expect(r.ok).toBe(false);
  });
});

describe('eligible — null-id under bound query (TASK-005 case 3)', () => {
  it('denies project_id=null record under a bound project query by default', () => {
    const r = eligible(rec({ project_id: null }), { projectId: 'prj_a', now: NOW });
    expect(r).toEqual({ ok: false, reason: 'null-project-id' });
  });
});

describe('eligible — pending approval never surfaces', () => {
  const ctx = { projectId: 'prj_a', now: NOW };
  it('denies legacy-shape pending pattern candidates (verified/active)', () => {
    const r = eligible(rec({ provenance: 'pattern-candidate', trust_tier: 'verified', meta: { legacyStatus: 'pending' } }), ctx);
    expect(r).toEqual({ ok: false, reason: 'pending-approval' });
  });
  it('admits an approved lesson', () => {
    const r = eligible(rec({ type: 'project_rule', provenance: 'pattern-candidate;promoted-from:x', trust_tier: 'verified', meta: { legacyStatus: 'approved' } }), ctx);
    expect(r.ok).toBe(true);
  });
});
