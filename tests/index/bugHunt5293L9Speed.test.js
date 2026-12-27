// Bug hunt 5.2.93 lane 9: test-speed-audit.
import { describe, expect, it } from 'vitest';
import { scanSource, stripComments } from '../../template_project/.claude/ukit/index/test-speed-audit.mjs';

describe('test-speed-audit comment stripping', () => {
  it('does not take /* inside a string for a comment', () => {
    const src = "const inputs = ['src/*'];\nit('one', () => {});\nit('two', () => {});\nconst out = 'dist/**/x';\n";
    expect(scanSource('test/a.test.js', src, 'js').cases).toBe(2);
  });

  it('still removes comments', () => {
    const out = stripComments("a(); // it('x')\n/* it('y') */ b('http://host'); // don't\n", 'js');
    expect(out).toBe("a(); \n b('http://host'); \n");
  });
});
