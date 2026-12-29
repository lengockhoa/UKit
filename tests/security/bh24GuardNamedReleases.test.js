import { describe, it, expect } from 'vitest';
import { matchInventory } from '../../template_project/.claude/ukit/security/intel.mjs';

const found = (ecosystem, distro, release) => matchInventory(
  { components: [{ name: 'openssl', ecosystem, version: '1.0.0-1', purl: `pkg:rpm/x/openssl@1.0.0-1?distro=${distro}`, distro }] },
  [{ id: 'X-1', ids: ['X-1'], source: 'osv', affected: [{ package: { ecosystem: release, name: 'openssl' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '2.0.0-1' }] }] }] }],
).length;

describe('advisory releases that are not named by their number', () => {
  it.each([
    ['openSUSE', 'opensuse-leap-15.5', 'openSUSE:Leap 15.5', 1], ['openSUSE', 'opensuse-15.5', 'openSUSE:Leap 15.5', 1],
    ['openSUSE', 'opensuse-leap-15.6', 'openSUSE:Leap 15.5', 0], ['openSUSE', 'opensuse-tumbleweed', 'openSUSE:Leap 15.5', 0],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Module for Basesystem 15 SP5', 1], ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 15 SP5-LTSS', 1],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Module for Python 3 15 SP5', 1], ['SUSE', 'sles-12.5', 'SUSE:Linux Enterprise Module for Containers 12', 1],
    ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15 SP5', 1], ['SUSE', 'sles-15', 'SUSE:Linux Enterprise Server 15 SP5-LTSS', 0],
    ['SUSE', 'sles-15.4', 'SUSE:Linux Enterprise Module for Basesystem 15 SP5', 0], ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 12 SP5', 0],
    ['SUSE', 'sles-15.5', 'SUSE:Linux Enterprise Server 15', 0], ['SUSE', 'sle-micro-5.5', 'SUSE:Linux Enterprise Micro 5.5', 0],
    ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:Pro:18.04:LTS', 1], ['Ubuntu', 'ubuntu-20.04', 'Ubuntu:Pro:18.04:LTS', 0],
    ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:18.04:LTS', 1], ['Ubuntu', 'ubuntu-18.04', 'Ubuntu:Pro:FIPS:18.04:LTS', 0],
  ])('%s %s against %s gives %i finding(s)', (ecosystem, distro, release, count) => {
    expect(found(ecosystem, distro, release)).toBe(count);
  });
});
