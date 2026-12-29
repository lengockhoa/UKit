import { describe, it, expect } from 'vitest';
import { matchInventory } from '../../template_project/.claude/ukit/security/intel.mjs';

const found = (distro, ecosystem) => matchInventory(
  { components: [{ name: 'openssl', ecosystem: 'Red Hat', version: '1:3.0.1-1.el9', purl: `pkg:rpm/redhat/openssl@1:3.0.1-1.el9?distro=${distro}`, distro }] },
  [{ id: 'X-1', ids: ['X-1'], source: 'osv', affected: [{ package: { ecosystem, name: 'openssl' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1:3.0.7-99.el9' }] }] }] }],
).length;

describe('Red Hat advisory releases name a product before the version', () => {
  it.each([
    ['rhel-9', 'Red Hat:enterprise_linux:9::baseos', 1],
    ['rhel-9.2', 'Red Hat:enterprise_linux:9::appstream', 1],
    ['redhat-8.8', 'Red Hat:enterprise_linux:8::appstream', 1],
    ['rhel-9.2', 'Red Hat:rhel_eus:9.2::baseos', 1],
    ['rhel-9.2', 'Red Hat:enterprise_linux:8::baseos', 0],
    ['rhel-9', 'Red Hat:rhel_eus:9.2::baseos', 0],
    ['rhel-9.4', 'Red Hat:rhel_eus:9.2::baseos', 0],
    ['rhel-9', 'Red Hat:openshift:4.12::el9', 0],
  ])('%s against %s gives %i finding(s)', (distro, ecosystem, count) => {
    expect(found(distro, ecosystem)).toBe(count);
  });
});
