// @test-size light
// Component names and named-export lines: a component takes only its own `name`, and every exported name has its own line.
import { describe, expect, it } from 'vitest';
import { extractSymbols } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const found = (text, type) => extractSymbols('a.js', text).filter((s) => s.type === type).map((s) => [s.name, s.line]);

describe('component names', () => {
  it.each([
    ["export default {\n  data: () => ({\n    rows: [{ name: 'Close' }],\n  }),\n};\n", []],
    ["export default {\n  props: ['x'],\n};\nconst fields = [{ name: 'id_billing' }];\n", []],
    ["export default {\n  // name: 'Old'\n  data: () => ({ label: \"name: 'Text'\" }),\n  name: 'Real',\n};\n", [['Real', 4]]],
    ["export default defineComponent({\n  props: {\n    name: String,\n  },\n  name: 'Card',\n});\n", [['Card', 5]]],
  ])('reads %j', (text, want) => {
    expect(found(text, 'component-name')).toEqual(want);
  });
});

describe('named export lists', () => {
  it('gives each name its own line and keeps the name after a comment', () => {
    expect(found('export {\n  // first, the main one\n  A,\n  B as C,\n};\n', 'named-export')).toEqual([['A', 3], ['C', 4]]);
  });
});

describe('Vue options methods after a long blank stretch', () => {
  it.each([
    ['blank lines', '\n'.repeat(5000)],
    ['spaces', ' '.repeat(20000)],
  ])('are read in linear time (%s)', (_name, blank) => {
    const started = Date.now();
    const names = extractSymbols('a.vue', `<script>\nexport default { methods: {\n a${blank}b,\n c() {}\n} }\n</script>\n`)
      .filter((s) => s.type === 'method').map((s) => s.name);

    expect(names).toEqual(['c']);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});
