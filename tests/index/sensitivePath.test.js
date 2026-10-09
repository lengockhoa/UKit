import { describe, it, expect } from 'vitest';

import { isSensitivePath } from '../../src/index/sensitivePath.js';

describe('isSensitivePath', () => {
  it.each([
    '.env',
    'config/.env.production',
    'keys/server.pem',
    'a/b/tls.KEY',
    'credentials.json',
    'home/.npmrc',
    '.netrc',
    'id_ed25519',
    'id_rsa.pub',
    'repo/.ssh/config',
    'x/.aws/credentials',
    '.gnupg/pubring.kbx',
    'win\\.ssh\\known_hosts',
  ])('flags %s', (p) => {
    expect(isSensitivePath(p)).toBe(true);
  });

  it.each(['src/index/contextPack.js', 'README.md', 'docs/environment.md', 'src/keyboard.js', '', null, undefined])(
    'does not flag %s',
    (p) => {
      expect(isSensitivePath(p)).toBe(false);
    },
  );
});
