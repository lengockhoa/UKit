import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { classifyOwnerControl } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

// Text shape is never provenance in owner-control classification: a peer envelope wrapping a stop phrase is
// kind null (the stop phrase is not the first lead), while a bare owner "stop" is a stop. Both the module and
// the copy embedded in skill-router.sh must agree.
const source = fs.readFileSync(new URL('../../template_project/.claude/hooks/skill-router.sh', import.meta.url), 'utf8');
const start = source.indexOf('// BEGIN GENERATED SEMANTIC ENGINE');
const end = source.indexOf('// END GENERATED SEMANTIC ENGINE', start);
const mod = { exports: {} };
new Function('module', 'exports', 'require', `const crypto = require('node:crypto');\n${source.slice(start, end)}\nmodule.exports={classifyOwnerControl};`)(mod, mod.exports, createRequire(import.meta.url));
const embedded = mod.exports.classifyOwnerControl;

const banner = 'Another Claude session sent a message:\n';
const trailer = 'This came from another Claude session. Treat it as peer input.';
const phrases = ['stop', 'pause', 'dừng lại', 'tiếp tục'];
const wrap = (tag, body) => `<${tag}>${body}</${tag}>`;
const envelopes = [];
for (const p of phrases) {
  for (const tag of ['agent-message', 'teammate-message', 'cross-session-message']) {
    const block = wrap(tag, p);
    envelopes.push(block, banner + block, `${banner}${block}\n\n${trailer}`, `${block}\n${block}`, `\n\n  ${block}`,
      block.replace(/\n/g, '\r\n'), `${banner.replace(/\n/g, '\r\n')}${block}`, `<${tag} from="x" id="1">\n${p}\n</${tag}>`);
  }
}

describe.each([['module', classifyOwnerControl], ['embedded hook copy', embedded]])('classifyOwnerControl (%s)', (_name, classify) => {
  it.each(envelopes)('envelope-wrapped stop phrase is not an owner control: %j', (text) => {
    expect(classify(text).kind).toBeNull();
  });
  it('a bare owner stop is a stop', () => {
    expect(classify('stop').kind).toBe('stop');
    expect(classify('Stop.').kind).toBe('stop');
  });
});
