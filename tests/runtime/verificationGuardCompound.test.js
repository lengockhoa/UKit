import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const corePath = path.resolve(__dirname, '..', '..', 'template_project', '.claude', 'ukit', 'runtime', 'verification-guard-core.mjs');
const core = await import(pathToFileURL(corePath).href);

describe('verification guard compound command detection', () => {
  it('detects tests after a leading cd', () => {
    expect(core.isBroadTestCommand("cd 'app' && yarn test")).toBe(true);
    expect(core.isVerificationCommand('cd app; vitest run')).toBe(true);
  });
  it('detects lint in a later part', () => {
    expect(core.isVerificationCommand('echo hi || yarn lint')).toBe(true);
  });
  it('does not flag plain non-test compounds', () => {
    expect(core.isVerificationCommand('cd app && ls -la | wc -l')).toBe(false);
  });
  it('ignores test text inside quotes', () => {
    expect(core.isVerificationCommand('echo "a && yarn test"')).toBe(false);
  });
  it('splits on newlines and collapses extra spaces', () => {
    expect(core.isBroadTestCommand('cd app\nyarn test')).toBe(true);
    expect(core.isBroadTestCommand('cd app  &&  yarn   test 2>&1 | tail')).toBe(true);
  });
  it('flags a broad run next to a targeted one', () => {
    expect(core.isBroadTestCommand('yarn test tests/a.test.js && yarn test')).toBe(true);
    expect(core.isBroadTestCommand('yarn test tests/a.test.js')).toBe(false);
  });
  it('still detects a plain command', () => {
    expect(core.isBroadTestCommand('yarn test')).toBe(true);
  });
});
