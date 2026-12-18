// Shared linearity/ReDoS probes for the 3.5.5 polyglot symbol extractors. Split per implementation into
// polyglotLinearity.src.test.js and polyglotLinearity.runtime.test.js (timing-heavy, kept out of the unit file).
import { describe, expect, it } from 'vitest';

export function defineLinearityProbes(label, impl) {
  describe('3.5.5 polyglot extractors stay linear on hostile input', () => {
  const N = 200000;
  const wide = (prefix, fill, suffix = '-') => `${prefix}${fill.repeat(1 << 18)}${suffix}`;
  const lines = (prefix, fill) => Array(400).fill(`${prefix}${fill.repeat(990)}-`).join('\n');
  const HOSTILE = {
    'rust impl + spaces': ['a.rs', `impl${' '.repeat(N)}-`],
    'rust impl 1 MB line': ['a.rs', wide('impl<', 'a')],
    'rust impl many long-ish lines': ['a.rs', lines('impl ', 'a: b ')],
    'go receiver + spaces': ['a.go', `func (${' '.repeat(N)}`],
    'go receiver + newlines': ['a.go', `func (${'\n'.repeat(N)}`],
    'java 1 MB line': ['A.java', wide('  public ', 'a ', '(')],
    'java many long-ish lines': ['A.java', `class A {\n${lines('  public ', 'static ')}\n}`],
    'c# keyword + spaces': ['A.cs', `class${' '.repeat(N)}-`],
    'php keyword + spaces': ['a.php', `function${' '.repeat(N)}`],
    'python def + spaces': ['a.py', `def${' '.repeat(N)}`],
    'ruby chained def': ['a.rb', `def ${'a.'.repeat(N)}`],
    'file over the size cap': ['a.go', 'func Real() {}\n'.repeat(60000)],
  };
    for (const [name, [file, content]] of Object.entries(HOSTILE)) {
      it(`${label}: ${name} finishes quickly`, () => {
        const started = Date.now();
        impl.extractSymbols(file, content);
        expect(Date.now() - started).toBeLessThan(2000);
      });
    }
    it(`${label}: a ~500 KB file of 1,990-char lines is fast and keeps its symbols`, () => {
      for (const [file, decl] of [['a.py', 'def f_%d(): pass'], ['a.rs', 'fn f_%d() {}'], ['a.php', 'function f_%d() {}']]) {
        const src = Array.from({ length: 250 }, (_, i) => `${decl.replace('%d', i)}${' '.repeat(1990 - decl.length)}#`).join('\n');
        const started = Date.now();
        const rows = impl.extractSymbols(file, src);
        expect(Date.now() - started).toBeLessThan(2000);
        expect(rows.length).toBe(250);
      }
    });
    it(`${label}: keyword + whitespace/class-fill/modifier-run probes scale linearly with line length`, () => {
      const KEYWORDS = {
        'a.py': ['def', 'async def', 'class'],
        'a.rb': ['def', 'module', 'def a.'],
        'a.go': ['func', 'type', 'func (', 'func (a', 'func (a *'],
        'A.java': ['class', 'record class', 'public', 'public static', 'public <', '@a', 'a<b>', 'static final'],
        'A.cs': ['class', 'struct', 'public', 'public static', 'a<b>', 'partial'],
        'a.php': ['function', 'function &', 'public function', 'abstract class', 'trait'],
        'a.rs': ['pub', 'pub(', 'pub fn', 'extern "C"', 'impl', 'impl<', 'unsafe impl', 'struct', 'pub mod'],
      };
      const FILLS = [' ', '\t', 'a.<>,? ', ' a'];
      const MODIFIER_RUNS = ['public ', 'static ', 'public static final ', 'private protected static abstract ', 'final synchronized '];
      const cases = [];
      for (const [file, keywords] of Object.entries(KEYWORDS)) {
        for (const keyword of keywords) {
          for (const fill of FILLS) {
            const head = /[ (<.]$/.test(keyword) ? keyword : `${keyword} `;
            cases.push({ file, name: `${JSON.stringify(keyword)} x ${JSON.stringify(fill)}`, line: (len) => `${head}${fill.repeat(Math.ceil(len / fill.length))}`.slice(0, len - 1) + '-' });
          }
        }
      }
      for (const file of ['A.java', 'A.cs']) {
        for (const run of MODIFIER_RUNS) {
          for (const tail of [';', '(', '-', ' x;', ' x(']) {
            cases.push({ file, name: `modifier run ${JSON.stringify(run)} tail ${JSON.stringify(tail)}`, line: (len) => `  ${run.repeat(Math.ceil(len / run.length))}`.slice(0, len - tail.length) + tail });
          }
        }
      }
      const timeIt = (file, line, len) => {
        const body = Array(120).fill(line(len)).join('\n');
        const src = /\.(?:java|cs)$/.test(file) ? `class A {\n${body}\n}` : body;
        let best = Infinity;
        for (let run = 0; run < 3; run += 1) {
          const started = performance.now();
          impl.extractSymbols(file, src);
          best = Math.min(best, performance.now() - started);
        }
        return best;
      };
      const offenders = [];
      // Linear work doubles (~2x), quadratic quadruples (~4x). Below the noise floor only an absolute bound applies.
      const isBad = (small, large) => (small >= 10 ? large / small >= 3 : large >= 100);
      for (const { file, name, line } of cases) {
        // A machine under load (parallel release lanes) can skew one pair; real superlinear growth fails every
        // re-measurement, so a case counts as an offender only when all three measurements agree.
        const samples = [];
        let ok = false;
        for (let attempt = 0; attempt < 3 && !ok; attempt += 1) {
          const small = timeIt(file, line, 900);
          const large = timeIt(file, line, 1800);
          samples.push(`${small.toFixed(1)} ms -> ${large.toFixed(1)} ms`);
          ok = !isBad(small, large);
        }
        if (!ok) offenders.push(`${file} ${name}: ${samples.join(', ')}`);
      }
      expect(offenders).toEqual([]);
    });
    it(`${label}: java/c# method names survive the modifier-free method pattern`, () => {
      const members = [
        '<T extends Comparable<T>> void sortAll(List<T> xs) {}',
        '@GetMapping("/x") public Foo get(int a) {}',
        'plain () {}',
        'public <T> generic <T>(int a) {}',
        'static <K,V> Map<K,V> zip(a b) {}',
        'static final synchronized int count() {}',
        'public override string ToString() {}',
      ];
      for (const file of ['A.java', 'A.cs']) {
        const names = impl.extractSymbols(file, `class A {\n${members.map((m) => `  ${m}`).join('\n')}\n}`).map((s) => s.name);
        expect(names).toEqual(['A', 'sortAll', 'get', 'plain', 'generic', 'zip', 'count', 'ToString']);
      }
    });
    it(`${label}: rust impl headers still resolve their type`, () => {
      const rows = impl.extractSymbols('a.rs', 'impl<T: Clone> Foo<T> for Bar<T> where T: X {\n  fn go(&self) {}\n}\nimpl Baz {\n  pub fn x() {}\n}\n');
      expect(rows.map((s) => `${s.name}:${s.parent}`)).toEqual(['go:Bar', 'x:Baz']);
    });
    it(`${label}: oversized files and over-long lines are skipped, normal lines kept`, () => {
      expect(impl.extractSymbols('a.go', 'func Real() {}\n'.repeat(60000))).toEqual([]);
      const rows = impl.extractSymbols('a.go', `func Keep() {}\nfunc Long${' '.repeat(3000)}() {}\nfunc Also() {}\n`);
      expect(rows.map((s) => s.name)).toEqual(['Keep', 'Also']);
    });
    });
}
