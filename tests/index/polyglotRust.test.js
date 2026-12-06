import { describe, it, expect } from 'vitest';
import { extractSymbols } from '../../src/index/buildIndex.js';
import * as runtime from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const LINES = [
  'use std::fmt;',                                  // 1
  'pub const MAX: usize = 4;',                      // 2
  'static mut COUNTER: u32 = 0;',                   // 3
  'macro_rules! shout {',                           // 4
  '    ($x:expr) => { $x };',                       // 5
  '}',                                              // 6
  'pub struct Config { pub n: u8 }',                // 7
  'pub enum Mode { A, B }',                         // 8
  'pub trait Runner {',                             // 9
  '    fn run(&self);',                             // 10
  '}',                                              // 11
  'impl Config {',                                  // 12
  '    pub fn new() -> Self { Config { n: 0 } }',   // 13
  '}',                                              // 14
  'impl<T: Clone> Runner for Wrapper<T> {',         // 15
  '    fn run(&self) {}',                           // 16
  '}',                                              // 17
  'pub fn top() {}',                                // 18
  'fn private() {}',                                // 19
  'pub mod inner {',                                // 20
  '    pub fn nested() {}',                         // 21
  '}',                                              // 22
];
const row = (s) => `${s.name}|${s.type}|${s.line}|${s.parent ?? ''}`;

for (const [label, api] of [['src', { extractSymbols }], ['runtime', runtime]]) {
  describe(`${label}: Rust symbol extraction`, () => {
    const rows = api.extractSymbols('lib.rs', LINES.join('\n')).filter((s) => s.line !== null).map(row);
    it.each([
      'MAX|const|2|', 'COUNTER|const|3|', 'shout|macro|4|', 'Config|type|7|', 'Mode|type|8|', 'Runner|type|9|',
      'run|method|10|Runner', 'new|method|13|Config', 'run|method|16|Wrapper', 'top|function|18|',
      'private|local-function|19|', 'nested|function|21|',
    ])('finds %s', (expected) => expect(rows).toContain(expected));

    // V5-16: brace/quote characters inside char literals and raw strings must not shift depth; lifetimes stay code.
    it('char literals, raw strings and lifetimes keep brace depth', () => {
      const src = [
        "impl Lexer {",                                         // 1
        "    fn open(&self) -> char { '{' }",                   // 2
        "    fn quote<'a>(&'a self) -> &'a str { r#\"}\"# }",   // 3
        "    fn esc(&self) -> char { '\\'' }",                  // 4
        "    fn after(&self) {}",                               // 5
        "}",                                                    // 6
        "pub fn tail() -> char { '\\u{7d}' }",                  // 7
        "pub fn last() {}",                                     // 8
      ].join('\n');
      const got = api.extractSymbols('lex.rs', src).filter((s) => s.line !== null).map(row);
      expect(got).toEqual(expect.arrayContaining([
        'open|method|2|Lexer', 'quote|method|3|Lexer', 'esc|method|4|Lexer', 'after|method|5|Lexer', 'tail|function|7|', 'last|function|8|',
      ]));
    });
  });
}
