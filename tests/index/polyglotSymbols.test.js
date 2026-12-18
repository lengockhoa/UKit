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

