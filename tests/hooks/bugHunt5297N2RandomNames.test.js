// A password made of random characters is a value even when it is written like a call or a config path.
import { describe, expect, it } from 'vitest';
import { redactText, scanText } from '../../src/core/sensitiveValueScanner.js';
import { redactText as redactInstalled } from '../../template_project/.claude/ukit/runtime/sensitive-value-scanner.mjs';
import { descriptorHasSecret } from '../../template_project/.claude/ukit/index/lib/semantic-lane.mjs';

const KEY = 'pass' + 'word';
const RANDOM = 'Zx9KqLmPw' + 'RtYbAaBbCc'; // one group of digits only
const verdicts = (text) => [scanText(text).hasSecret, redactText(text).redacted, redactInstalled(text).redacted, descriptorHasSecret(text)];

describe('random names in code form (5.2.97)', () => {
  it.each([`${KEY}=${RANDOM}(x)`, `${KEY}=${RANDOM}()`, `secret=config.${RANDOM}`, `${KEY.toUpperCase()}: ${RANDOM}(x)`, `Api_Key=aB3dEfGhI${'jKlMnOpQr'}(z)`, `${KEY}=QwErTyUiO${'pAsDfGhJk'}(1)`])('hides %s', (text) => {
    expect(verdicts(text)).toEqual([true, true, true, true]);
    expect(redactInstalled(text)).toEqual(redactText(text));
    expect(redactText(text).text).toContain('[REDACTED:generic-credential]');
  });
  it.each([
    'password=getPassword(user)', 'password: string', 'password = process.env.X', 'PASSWORD = PROCESS.ENV.DATABASE_PASSWORD_MAIN',
    'password = getPasswordFromVault()', 'password=getPasswordFromVaultV2(user)', 'secret=config.oauth2ClientSecret',
    'password=crypto.createHmacSHA256Digest(x)', 'apiKey = readUInt32LEFromBuffer(b)', 'api_key = SHA256_HEX_RE_FACTORY(x)',
    'access_token = response.data.accessTokenValue', 'password=isBrOrWsOrPunctuatorNotDot(x)', 'password = PASSWORD_HASH_FUNCTION(x)',
  ])('leaves code alone: %s', (text) => {
    expect(verdicts(text)).toEqual([false, false, false, false]);
  });
  it('stays quick on long hostile lines', () => {
    const from = performance.now();
    for (const part of ['Zx', 'a.', 'aB(', 'a1', 'ABCd']) redactText(`${KEY}=${part.repeat(100_000)}`);
    expect(performance.now() - from).toBeLessThan(3000);
  });
});
