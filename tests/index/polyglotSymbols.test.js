import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex, extractSymbols, extractScriptContent } from '../../src/index/buildIndex.js';
import { getFileOutline } from '../../src/index/queryIndex.js';
import { isLikelyTestFilePath } from '../../src/index/paths.js';
import * as runtime from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

// Each fixture is an array of lines so the expected line numbers can be read straight off it.
// Row format: `name|type|line|parent`.
const FIXTURES = {
  'svc/app.py': {
    lines: [
      '"""Module docstring.',
      'def not_a_function():',
      '"""',
      'import os',
      '',
      'def top_level(a, b):',
      '    def nested_helper():',
      '        return 1',
      '    return nested_helper()',
      '',
      'async def fetch_all(url):',
      '    pass',
      '',
      'def _private_helper():',
      '    pass',
      '',
      'class Widget(Base):',
      '    """Doc with def fake_in_doc(self): inline"""',
      '    def __init__(self, name):',
      '        self.name = name',
      '',
      '    @property',
      '    def label(self):',
      '        return self.name',
      '',
      '    async def refresh(self,',
      '                      force=False):',
      '        def inner_closure():',
      '            pass',
      '        return inner_closure',
      '',
      'class _Hidden:',
      '    pass',
    ],
    expected: [
      'top_level|function|6|', 'fetch_all|function|11|', '_private_helper|local-function|14|',
      'Widget|class|17|', '__init__|method|19|Widget', 'label|method|23|Widget', 'refresh|method|26|Widget',
      '_Hidden|local-class|32|',
    ],
  },
  'svc/server.go': {
    lines: [
      'package main',
      '',
      'import "fmt"',
      '',
      'type Server struct {',
      '\tName string',
      '}',
      '',
      'type Handler interface {',
      '\tServe(req string) error',
      '}',
      '',
      'func NewServer(name string) *Server {',
      '\treturn &Server{Name: name}',
      '}',
      '',
      'func (s *Server) Start(port int) error {',
      '\tfn := func(x int) int { return x }',
      '\t_ = fn',
      '\treturn nil',
      '}',
      '',
      'func helper[T any](v T) T {',
      '\treturn v',
      '}',
      '',
      'func (s Server) stop() {}',
    ],
    expected: [
      'Server|type|5|', 'Handler|type|9|', 'NewServer|function|13|', 'Start|method|17|Server',
      'helper|local-function|23|', 'stop|method|27|Server',
    ],
  },
  'svc/OrderService.java': {
    lines: [
      'package com.example;',
      '',
      'import java.util.List;',
      '',
      '/**',
      ' * class FakeInComment {',
      ' */',
      '@Service',
      'public class OrderService extends Base {',
      '    private int count = compute(1);',
      '',
      '    public OrderService(int count) {',
      '        this.count = count;',
      '    }',
      '',
      '    @Override',
      '    public <T> Map<String, T> findAll(Class<T> type) throws Exception {',
      '        if (type == null) {',
      '            return helper(type);',
      '        }',
      '        return null;',
      '    }',
      '',
      '    static int compute(int n)',
      '    {',
      '        return n;',
      '    }',
      '}',
      '',
      'interface Repo {',
      '    Order load(String id);',
      '}',
      '',
      'enum Status {',
      '    ACTIVE(1),',
      '    DONE(2);',
      '}',
      '',
      'public record Point(int x, int y) {',
      '}',
    ],
    expected: [
      'OrderService|class|9|', 'OrderService|method|12|OrderService', 'findAll|method|17|OrderService',
      'compute|method|24|OrderService', 'Repo|type|30|', 'load|method|31|Repo', 'Status|type|34|', 'Point|type|39|',
    ],
  },
  'svc/OrderService.cs': {
    lines: [
      'using System;',
      '',
      'namespace Shop.Orders',
      '{',
      '    public class OrderService : IService',
      '    {',
      '        public string Name { get; set; }',
      '',
      '        public OrderService(string name)',
      '        {',
      '            Name = name;',
      '        }',
      '',
      '        public async Task<int> CountAsync(int limit)',
      '        {',
      '            return await Helper(limit);',
      '        }',
      '',
      '        private static T Convert<T>(object o) => (T)o;',
      '    }',
      '',
      '    internal struct Money',
      '    {',
      '        public decimal Amount;',
      '    }',
      '',
      '    public interface IService',
      '    {',
      '        void Run();',
      '    }',
      '}',
    ],
    expected: [
      'OrderService|class|5|', 'OrderService|method|9|OrderService', 'CountAsync|method|14|OrderService',
      'Convert|method|19|OrderService', 'Money|type|22|', 'IService|type|27|', 'Run|method|29|IService',
    ],
  },
  'svc/lib.rs': {
    lines: [
      'use std::fmt;',
      '',
      'pub struct Config {',
      '    pub name: String,',
      '}',
      '',
      'pub trait Runner {',
      '    fn run(&self) -> i32;',
      '    fn name(&self) -> String {',
      '        String::new()',
      '    }',
      '}',
      '',
      'impl Config {',
      '    pub fn new(name: &str) -> Self {',
      '        fn inner() {}',
      '        Config { name: name.to_string() }',
      '    }',
      '}',
      '',
      'impl Runner for Config {',
      '    fn run(&self) -> i32 {',
      '        0',
      '    }',
      '}',
      '',
      'pub(crate) async fn serve(cfg: Config) {}',
      '',
      'fn helper() {}',
      '',
      'mod tests {',
      '    fn in_mod() {}',
      '}',
      '',
      'pub enum Mode { A, B }',
      'type Alias = u32;',
    ],
    expected: [
      'Config|type|3|', 'Runner|type|7|', 'run|method|8|Runner', 'name|method|9|Runner', 'new|method|15|Config',
      'run|method|22|Config', 'serve|function|27|', 'helper|local-function|29|', 'in_mod|local-function|32|',
      'Mode|type|35|', 'Alias|type|36|',
    ],
  },
  'svc/shapes.php': {
    lines: [
      '<?php',
      'namespace App;',
      '',
      'interface Shape {',
      '    public function area(): float;',
      '}',
      '',
      'abstract class Base implements Shape {',
      '    public function __construct(private int $x) {}',
      '    protected static function make(): static {',
      '        $f = function ($a) { return $a; };',
      '        return new static();',
      '    }',
      '}',
      '',
      'function helper(int $n): int {',
      '    return $n;',
      '}',
      '',
      'trait Loggable {',
      '    public function log() {}',
      '}',
      '',
      'enum Suit {',
      '    case Hearts;',
      '}',
    ],
    expected: [
      'Shape|type|4|', 'area|method|5|Shape', 'Base|class|8|', '__construct|method|9|Base', 'make|method|10|Base',
      'helper|function|16|', 'Loggable|type|20|', 'log|method|21|Loggable', 'Suit|type|24|',
    ],
  },
  'svc/billing.rb': {
    lines: [
      'module Billing',
      '  class Invoice < Base',
      '    def initialize(amount)',
      '      @amount = amount',
      '    end',
      '',
      '    def total?',
      '      helper = lambda { 1 }',
      '      def nested; end',
      '    end',
      '',
      '    def self.build(x)',
      '      new(x)',
      '    end',
      '  end',
      'end',
      '',
      'def top_helper',
      'end',
    ],
    expected: [
      'Billing|class|1|', 'Invoice|class|2|Billing', 'initialize|method|3|Invoice', 'total?|method|7|Invoice',
      'build|method|12|Invoice', 'top_helper|function|18|',
    ],
  },
};

const SCRIPT_BLOCK_FIXTURES = {
  'ui/Form.vue': {
    lines: [
      '<template>',
      '  <button @click="submit">Go</button>',
      '</template>',
      '',
      '<script setup lang="ts">',
      'interface Props { label: string }',
      'function submit() {}',
      'const onClose = () => {}',
      '</script>',
    ],
    expected: ['Props|type|6|', 'submit|local-function|7|', 'onClose|callable|8|'],
  },
  'ui/Panel.svelte': {
    lines: [
      '<script context="module">',
      '  export const VERSION = 1;',
      '</script>',
      '<script>',
      '  export let label;',
      '  function handleClick() {}',
      '  const double = (n) => n * 2;',
      '</script>',
      '',
      '<button on:click={handleClick}>{label}</button>',
    ],
    expected: ['handleClick|local-function|6|', 'double|callable|7|'],
  },
};

const row = (s) => `${s.name}|${s.type}|${s.line}|${s.parent ?? ''}`;
const lined = (symbols) => symbols.filter((s) => s.line !== null).sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));

describe('3.5.5 multi-language symbol extraction', () => {
  for (const [label, api] of [['src', { extractSymbols, extractScriptContent }], ['runtime', runtime]]) {
    for (const [file, fixture] of Object.entries({ ...FIXTURES, ...SCRIPT_BLOCK_FIXTURES })) {
      it(`${label}: ${file} finds its functions, classes, methods and types with correct lines`, () => {
        const content = fixture.lines.join('\n');
        const symbols = lined(api.extractSymbols(file, api.extractScriptContent(file, content)));
        const rows = symbols.map(row);
        if (file in FIXTURES) {
          expect(rows).toEqual([...fixture.expected].sort((a, b) => Number(a.split('|')[2]) - Number(b.split('|')[2]) || a.localeCompare(b)));
        } else {
          for (const expected of fixture.expected) {
            expect(rows).toContain(expected);
          }
        }
        for (const symbol of symbols) {
          expect(symbol.signature).toBeTruthy();
        }
      });
    }
  }

  it('indexes the new extensions end to end: files tracked, symbols stored, outline readable', async () => {
    const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-poly-home-'));
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-poly-'));
    const realHome = process.env.HOME;
    process.env.HOME = home;
    try {
      await fs.writeFile(path.join(root, 'package.json'), '{"name":"poly","type":"module"}\n');
      for (const [file, fixture] of Object.entries({ ...FIXTURES, ...SCRIPT_BLOCK_FIXTURES })) {
        await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
        await fs.writeFile(path.join(root, file), fixture.lines.join('\n'));
      }
      await buildCodeIndex({ rootDir: root });
      const readJson = async (name) => JSON.parse(await fs.readFile(path.join(root, '.cache', 'index', name), 'utf8')).items;
      const files = (await readJson('files.json')).map((item) => item.filePath);
      const symbols = await readJson('symbols.json');
      for (const [file, fixture] of Object.entries(FIXTURES)) {
        expect(files).toContain(file);
        const stored = lined(symbols.filter((s) => s.filePath === file)).map(row);
        for (const expected of fixture.expected) {
          expect(stored).toContain(expected);
        }
      }
      const outline = await getFileOutline({ rootDir: root, filePath: 'svc/app.py', limit: Infinity });
      expect(outline.map((item) => `${item.name}:${item.line}`)).toEqual(
        expect.arrayContaining(['top_level:6', 'Widget:17', 'label:23']),
      );
    } finally {
      process.env.HOME = realHome;
      await fs.rm(root, { recursive: true, force: true });
      await fs.rm(home, { recursive: true, force: true });
    }
  });

  it('treats the usual test-file names of these languages as tests', () => {
    for (const file of ['pkg/server_test.go', 'app/test_models.py', 'app/models_test.py', 'spec/billing_spec.rb', 'src/OrderServiceTest.java', 'src/OrderServiceTests.cs']) {
      expect(isLikelyTestFilePath(file)).toBe(true);
    }
    for (const file of ['pkg/server.go', 'app/models.py', 'src/Latest.java', 'src/Contest.cs', 'app/contest_utils.py']) {
      expect(isLikelyTestFilePath(file)).toBe(false);
    }
  });
});

describe('3.5.5 callable kind is only for function values', () => {
  const SRC = [
    'const total = (a ?? [])',
    'const flag = (x > 1 && y < 2)',
    'const plain = (1 + 2) * 3',
    'const arrow = (a, b) => a + b',
    'const withDefault = (a = f(1)) => a',
    'const asyncArrow = async (a) => a',
    'const typed = (cb: (n: number) => void): void => cb(1)',
    'const single = x => x',
    'const wrapped = (fn)',
    'function named() {}',
    'const fnExpr = function () {}',
  ].join('\n');

  for (const [label, api] of [['src', { extractSymbols }], ['runtime', runtime]]) {
    it(`${label}: parenthesised expressions are not callable, arrows and function expressions are`, () => {
      const callable = api.extractSymbols('x.ts', SRC).filter((s) => s.type === 'callable').map((s) => s.name).sort();
      expect(callable).toEqual(['arrow', 'asyncArrow', 'fnExpr', 'single', 'typed', 'withDefault'].sort());
    });
  }
});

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
  for (const [label, impl] of [['src', { extractSymbols }], ['runtime', runtime]]) {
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
  }
});
