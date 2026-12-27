import { describe, expect, it } from 'vitest';
import { stripCommentsStringAware } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { STRIP_SAMPLES } from '../native/helpers/stripSamples.js';

describe('comments after JSX text', () => {
  it('an apostrophe in JSX text ends with its line', () => {
    const out = stripCommentsStringAware(STRIP_SAMPLES['jsx.jsx']);
    expect(out).not.toContain('dead');
    expect(out).toContain("import b from './b.js'");
    expect(out).toContain("import c from './c.js'");
  });
  it('an address in JSX text is no comment', () => {
    const out = stripCommentsStringAware(STRIP_SAMPLES['jsx-url.jsx']);
    expect(out).toContain("https://x.y/z</a>; import('./d.js'); \n");
    expect(out).toContain('<i>http://q</i>;  const e = 1;');
  });
  it('a string continued with a backslash goes on, also with Windows line ends', () => {
    expect(stripCommentsStringAware(STRIP_SAMPLES['continued.js'])).toBe("const a = 'x\\\n// in'; \nconst b = 'y\\\r\n// in'; \n");
  });
});
