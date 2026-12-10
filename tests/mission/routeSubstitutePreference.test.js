// V5-05: an owner-preferred substitute tier is honoured, but never over a prohibited or unavailable tier.
import { describe, expect, it } from 'vitest';
import { resolveWorkerRoute } from '../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';

const tiers = { lite: { claudeModel: 'claude-haiku-4-5', genericModel: 'unic-lite', ompRole: 'smol' }, code: { claudeModel: 'claude-sonnet-5', genericModel: 'unic-code', ompRole: 'default' }, smart: { claudeModel: 'claude-opus-5', genericModel: 'unic-smart', ompRole: 'slow' } };
const cfg = (rf) => ({ orchestration: { modelTiers: tiers, routeFallback: rf } });

describe('owner-preferred route substitute', () => {
  it('without a preference the nearest higher tier substitutes', () => {
    expect(resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' } }), tier: 'code' }).tier).toBe('smart');
  });
  it('an owner-preferred substitute wins over the nearest higher tier', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, substitute: { code: 'lite' } }), tier: 'code' });
    expect(r).toMatchObject({ ok: true, tier: 'lite', substituted: true, fallback: { from: 'code', to: 'lite', reason: 'capacity' } });
  });
  it('a prohibited preferred substitute is skipped', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, substitute: { code: 'lite' }, prohibited: ['lite'] }), tier: 'code' });
    expect(r.tier).toBe('smart');
  });
  it('a malformed preference is ignored', () => {
    const r = resolveWorkerRoute({ config: cfg({ unavailable: { code: 'capacity' }, substitute: ['lite'] }), tier: 'code' });
    expect(r.tier).toBe('smart');
  });
});
