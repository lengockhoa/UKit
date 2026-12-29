import { describe, it, expect } from 'vitest';
import { matchInventory } from '../../template_project/.claude/ukit/security/intel.mjs';

const found = (ecosystem, distro, release, id = 'X-1', opts) => matchInventory(
  { components: [{ name: 'openssl', ecosystem, version: '1.0.0-1', purl: `pkg:rpm/x/openssl@1.0.0-1?distro=${distro}`, distro }] },
  [{ id, ids: [id], source: 'osv', affected: [{ package: { ecosystem: release, name: 'openssl' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '2.0.0-1' }] }] }] }],
  opts,
).map((f) => (f.title.startsWith('Check the service pack: ') ? `check ${f.severity}` : f.severity));

describe('advisory releases that are not named by their number', () => {
  it.each([
    ['openSUSE', 'opensuse-leap-15.5', 'openSUSE:Leap 15.5', 'medium'],
    ['openSUSE', 'opensuse-15.5', 'openSUSE:Leap 15.5', 'medium'],
    ['openSUSE', 'opensuse-leap-15.6', 'openSUSE:Leap 15.5', null],
    ['openSUSE', 'opensuse-tumbleweed', 'openSUSE:Leap 15.5', null],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Module for Basesystem 15 SP5', 'medium'],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 15 SP5-LTSS', 'medium'],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Module for Python 3 15 SP5', 'medium'],
    ['SUSE', 'sles-12.5', 'SUSE:Linux Enterprise Module for Containers 12', 'medium'],
    ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Module for Basesystem 15', 'medium'],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Module for Basesystem 15', 'check low'],
    ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15', 'medium'],
    ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15 SP5', 'check low'],
    ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15 SP5-LTSS', 'check low'],
    ['SUSE', 'sles-15.4', 'SUSE:Linux Enterprise Module for Basesystem 15 SP5', null],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 12 SP5', null],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 15', null],
    ['SUSE', 'sle-micro-5.5', 'SUSE:Linux Enterprise Micro 5.5', null],
    ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:Pro:18.04:LTS', 'medium'],
    ['Ubuntu', 'ubuntu-18.04.6', 'Ubuntu:Pro:18.04:LTS', 'medium'],
    ['Ubuntu', 'ubuntu-20.04', 'Ubuntu:Pro:18.04:LTS', null],
    ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:18.04:LTS', 'medium'],
    ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:Pro:FIPS:18.04:LTS', null]
  ])('%s %s against %s gives %s', (ecosystem, distro, release, severity) => {
    expect(found(ecosystem, distro, release)).toEqual(severity ? [severity] : []);
  });

  it('keeps the severity of a known-exploited advisory whose service pack is unknown', () => {
    const kev = { enrichment: { kev: { 'CVE-2000-1': '2024-01-01' } } };
    expect(found('SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15 SP5', 'CVE-2000-1', kev)).toEqual(['check high']);
  });
});
