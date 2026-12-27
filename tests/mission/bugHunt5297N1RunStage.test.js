// `ukit mission verify --run` may only count a command whose exit status is the check's. Shell blocks used to be misread both ways:
// a block that only prepares was refused, and a check inside an `if` that may be skipped was accepted.
import { describe, expect, it } from 'vitest';
import { maskedRunStage } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const PROVES = [
  'if [ -d node_modules ]; then echo ok; fi; npm test',
  'if [ -d node_modules ]; then echo ok; else npm ci; fi; npm test',
  'if [ -f a ]; then . ./env; fi; npm test',
  'if [ -f a ]; then\n  echo ok\nfi\nnpm test',
  'if [ -f a ]; then npm test; else exit 1; fi',
  'if [ -f yarn.lock ]; then yarn test; else npm test; fi',
  'if [ -f yarn.lock ]; then yarn lint; else npm run lint; fi',
  'if [ -f a ]; then npm ci; npm test; else npm test; fi',
  'if ! npm test; then echo bad; exit 1; fi; echo done',
  'for f in a b; do node $f || exit 1; done',
  'for f in a b; do npm test && echo ok || exit 1; done; echo done',
  'echo "if [ -f a ]; then"; npm test',
  "npx vitest run -t 'if a; then b'",
];
const HIDES = [
  'set -e; if [ -f a ]; then npm test; fi',
  'if [ -f a ]; then npm test; fi',
  'set -e; if [ -f a ]\nthen\n  npm test\nfi',
  'set -e; (if [ -f a ]; then npm test; fi)',
  "bash -ec 'if [ -f a ]; then npm test; fi'",
  'if [ -f a ]; then npm test; else echo skipped; fi',
  'if [ -f a ]; then npm test; else [ -f b ] || exit 1; fi',
  'if [ -f a ]; then exit 0; fi; npm test',
  'if [ -f a ]; then npm test; else node -v; fi',
  'if [ -f a ]; then npm test; else ./notify.sh; fi',
  'if [ -f a ]; then ./prep.sh; else npm test; fi',
  'if [ -f a ]; then npm test; else npm run lint; fi',
  'if npm test; then echo ok; fi',
  'set -e; for f in $LIST; do npm test; done',
  'for f in a b; do if [ ! -f $f ]; then continue; fi; npm test || exit 1; done',
  'case $X in 1) npm test;; *) echo skipped;; esac',
  'set -e; exit 0 && npm test',
  'set -e; exit 0; npm test',
  '(! npm test)',
  'set -e; t() { npm test; }; echo ok',
  'set -e; npm test && echo ok; echo done',
  'set -e; if true; then npm test && echo ok; else false; fi; echo done',
];

describe('shell blocks in a verification command', () => {
  it.each(PROVES)('counts %j', (command) => { expect(maskedRunStage(command)).toBeNull(); });
  it.each(HIDES)('refuses %j', (command) => { expect(maskedRunStage(command)).not.toBeNull(); });

  it('names the check and what hides it', () => {
    expect(maskedRunStage('set -e; if [ -f a ]; then npm test; fi')).toEqual({ stage: 'npm test', by: 'an if without an else' });
    expect(maskedRunStage('for f in a b; do node $f; done')).toEqual({ stage: 'do node $f', by: '; done' });
  });

  it('survives unfinished and very long input', () => {
    for (const command of ['if', 'for', 'if ; then fi fi', '} fi done', 'case x in a) npm test', `${'if [ -f a ]; then echo ok; fi; '.repeat(3000)}npm test`]) {
      expect(() => maskedRunStage(command)).not.toThrow();
    }
  });
});
