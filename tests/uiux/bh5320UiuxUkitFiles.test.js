// uiux debt: UKit's own omp/Codex files are not project markup, so their words must not count as class usage.
import { describe, it, expect, afterEach } from 'vitest';
import { tmpProject } from './_uiux.js';
import { scanDebt } from '../../template_project/.claude/ukit/uiux/debt.mjs';
import { discoverDesignContext } from '../../template_project/.claude/ukit/uiux/context.mjs';

let p; afterEach(() => p?.cleanup());
// Stands in for the installed omp bridge: big (over the 64 KiB read limit) and full of common words.
const BRIDGE = `// pending warning\n${'const pending = "warning";\n'.repeat(4000)}`;

describe('uiux debt ignores UKit agent files', () => {
  it('reports unused classes whose names appear only in .omp/.codex files, without an INCOMPLETE note', () => {
    p = tmpProject({
      'src/components/Btn.vue': '<template>\n  <button class="btn">Go</button>\n</template>\n',
      'src/app.css': '.btn{color:red}\n.card{margin:7px}\n.pending{opacity:.5}\n.warning{color:red}\n',
      '.omp/hooks/pre/ukit-bridge.js': BRIDGE,
      '.codex/hooks/extra.js': 'export const card = 1;\n',
    });
    const r = scanDebt(p.root, discoverDesignContext(p.root));
    const unused = r.findings.filter((f) => f.rule === 'unused-class');
    expect(unused.map((f) => f.detail.split(':')[0]).sort()).toEqual(['.card', '.pending', '.warning']);
    expect(unused.some((f) => f.limited || /INCOMPLETE/.test(f.detail))).toBe(false);
  });

  it('a class used in project markup is still not reported', () => {
    p = tmpProject({
      'src/components/Btn.vue': '<template>\n  <div class="card pending">x</div>\n</template>\n',
      'src/app.css': '.card{margin:7px}\n.pending{opacity:.5}\n',
    });
    const r = scanDebt(p.root, discoverDesignContext(p.root));
    expect(r.findings.filter((f) => f.rule === 'unused-class')).toEqual([]);
  });
});
