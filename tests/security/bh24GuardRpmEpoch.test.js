import { describe, it, expect } from 'vitest';
import { evalAffected, matchInventory, normalizeVuln } from '../../template_project/.claude/ukit/security/intel.mjs';
import { parsePurl, importSbom } from '../../template_project/.claude/ukit/security/inventory.mjs';
import { normalize } from '../../template_project/.claude/ukit/security/findings.mjs';
import { evaluateGate } from '../../template_project/.claude/ukit/security/gate.mjs';

const pkg = { ecosystem: 'Rocky Linux:9', name: 'openssl', purl: 'pkg:rpm/rocky-linux/openssl' };
const aff = { package: pkg, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1:3.0.7-27.el9' }] }] };
const comp = (version) => ({ purl: `pkg:rpm/rocky-linux/openssl@${version}`, name: 'rocky-linux/openssl', version, ecosystem: 'rpm', versionKind: 'sbom', component: '.', source: 'sbom' });
const match = (version) => matchInventory({ components: [comp(version)] }, [normalizeVuln({ id: 'RLSA-1', affected: [aff] })]);

describe('rpm versions without an epoch', () => {
  it('reads a patched version that states no epoch as a check, not as affected', () => {
    expect(evalAffected('3.0.7-28.el9', aff)).toMatchObject({ affected: null, check: 'epoch' });
    expect(match('3.0.7-28.el9')[0]).toMatchObject({ confidence: 'low', severity: 'low' });
    expect(evaluateGate({ findings: normalize(match('3.0.7-28.el9')), profile: 'standard' }).openFindings).toEqual([]);
  });

  it('still answers when the epoch cannot change the result or is stated', () => {
    expect(evalAffected('3.0.7-20.el9', aff).affected).toBe(true);
    expect(evalAffected('1:3.0.7-28.el9', aff).affected).toBe(false);
    expect(evalAffected('0:3.0.7-28.el9', aff).affected).toBe(true);
    expect(match('3.0.7-20.el9')[0]).toMatchObject({ confidence: 'high' });
    expect(match('1:3.0.7-28.el9')).toHaveLength(0);
  });

  it('keeps the advisory severity when the numbers alone put the version in range', () => {
    for (const end of [{ fixed: '1:3.0.7-27.el9' }, { last_affected: '1:3.0.7-26.el9' }]) {
      const critical = normalizeVuln({ id: 'RLSA-2', database_specific: { severity: 'CRITICAL' }, affected: [{ package: pkg, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '1:3.0.0-1.el9' }, end] }] }] });
      const findings = matchInventory({ components: [comp('3.0.7-20.el9')] }, [critical]);
      expect(findings[0]).toMatchObject({ severity: 'critical', confidence: 'low' });
      expect(evaluateGate({ findings: normalize(findings), profile: 'standard' }).openFindings).toHaveLength(1);
    }
  });

  it('takes the epoch from the purl qualifier or the SBOM version field', () => {
    expect(parsePurl('pkg:rpm/redhat/openssl@3.0.7-28.el9?arch=x86_64&epoch=1').version).toBe('1:3.0.7-28.el9');
    const sbom = JSON.stringify({ bomFormat: 'CycloneDX', components: [{ name: 'openssl', version: '1:3.0.7-28.el9', purl: 'pkg:rpm/redhat/openssl@3.0.7-28.el9' }] });
    expect(importSbom(sbom).components[0].version).toBe('1:3.0.7-28.el9');
    expect(importSbom(sbom).components[0].priorVersion).toBe('3.0.7-28.el9');
  });
});
