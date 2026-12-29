// @test-serial compares real wall times: the release suite runs it alone
import { describe, it, expect } from 'vitest';
import * as I from '../../template_project/.claude/ukit/security/intel.mjs';

const cmp = (eco, a, b) => Math.sign(I.compareVersions(eco, a, b));

describe('advisory version comparison', () => {
  it.each([
    ['2.4.6', '2.4.6-p3', -1],
    ['2.4.6-p3', '2.4.6', 1],
    ['1.0.0-beta2', '1.0.0-beta10', -1],
    ['1.0.0-RC1', '1.0.0', -1],
    ['1.0.0-dev', '1.0.0-alpha1', -1],
    ['v2.0.0', '2.0.0.0', 0],
  ])('composer %s vs %s', (a, b, want) => {
    expect(cmp('Packagist', a, b)).toBe(want);
  });

  it('reports a composer install older than the patch release that fixes it', () => {
    const aff = { package: { ecosystem: 'Packagist', name: 'v/p' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '2.4.0' }, { fixed: '2.4.6-p3' }] }] };
    expect(I.evalAffected('2.4.6', aff).affected).toBe(true);
    expect(I.evalAffected('2.4.6-p3', aff).affected).toBe(false);
  });

  it('composer comparison of a long digit run that does not parse returns at once', () => {
    const started = Date.now();
    cmp('Packagist', `1.0-p${'1'.repeat(28)}x`, '1.0');
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it('rpm counts a missing epoch as 0, and caret sorts below the next release', () => {
    expect(cmp('Red Hat', '1:9.0', '2:8.0')).toBe(-1);
    expect(cmp('Red Hat', '1.1.1k-7.el8', '1:1.1.1k-7.el8')).toBe(-1);
    expect(cmp('Red Hat', '1:1.0-1', '2.0-1')).toBe(1);
    expect(cmp('Red Hat', '0:1.0-1', '1.0-1')).toBe(0);
    expect(cmp('Red Hat', '1.0^git1', '1.0.1')).toBe(-1);
    expect(cmp('Red Hat', '1.0^git1', '1.0')).toBe(1);
    // version and release are compared apart
    expect(cmp('Red Hat', '1.0-2.el9', '1.0^20240101git-3.el9')).toBe(-1);
    expect(cmp('Red Hat', '1.0^20240101git-3.el9', '1.0-2.el9')).toBe(1);
    expect(cmp('Red Hat', '1.0^20240101git-3.el9', '1.0.1-1.el9')).toBe(-1);
    expect(cmp('Red Hat', '1.0~rc1-9.el9', '1.0-1.el9')).toBe(-1);
    expect(cmp('Red Hat', '1.0-1.el9', '1.0')).toBe(1);
    expect(cmp('Red Hat', '1.0', '1.0-1.el9')).toBe(-1);
  });
});
