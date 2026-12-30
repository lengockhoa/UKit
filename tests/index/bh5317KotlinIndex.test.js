// @test-size small
// Kotlin sources are indexed: their declarations become symbols and FooTest.kt links to Foo.kt, as for Java.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildCodeIndex, clearIndexArtifactCache, extractSymbols, resolveContext } from '../../template_project/.claude/ukit/index/lib/index-core.mjs';

const rows = (src) => extractSymbols('src/main/kotlin/ex/Calc.kt', src).map((s) => [s.line, s.type, s.name, s.parent ?? null]);

describe('Kotlin symbols', () => {
  it('types, members, companion members, extension and top-level functions', () => {
    const src = [
      'package ex', '', 'data class Point(val x: Int, val y: Int)', '',
      'class Calc(', '    private val base: Int,', ') : Base(), Runnable {',
      '    fun add(a: Int, b: Int): Int = a + b + base',
      '    private fun helper(s: String) { println("{ not a brace }") }',
      '    override fun run() {', '        fun local() = 1', '    }',
      '    companion object {', '        fun create() = Calc(0)', '    }', '}', '',
      'enum class Color { RED, GREEN }', 'interface Repo<T> {', '    suspend fun find(id: Long): T?', '}',
      'fun String.slug(): String = lowercase()', 'private fun hidden() = 2', 'fun `works with spaces`() {}', '',
    ].join('\n');
    expect(rows(src)).toEqual([
      [3, 'class', 'Point', null], [5, 'class', 'Calc', null], [8, 'method', 'add', 'Calc'], [9, 'method', 'helper', 'Calc'],
      [10, 'method', 'run', 'Calc'], [14, 'method', 'create', 'Calc'], [18, 'type', 'Color', null], [19, 'type', 'Repo', null],
      [20, 'method', 'find', 'Repo'], [22, 'function', 'slug', null], [23, 'local-function', 'hidden', null], [24, 'function', 'works with spaces', null],
    ]);
  });

  it('a body-less class does not swallow the functions after it', () => {
    expect(rows('class Empty : Base()\nfun after() = 1\n')).toEqual([[1, 'class', 'Empty', null], [2, 'function', 'after', null]]);
  });
});

describe('a Gradle/Kotlin project', () => {
  let root;
  afterEach(() => { if (root) fs.rmSync(root, { recursive: true, force: true }); root = null; });

  it('indexes the .kt files and links CalcTest.kt to Calc.kt', async () => {
    root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'bh5317-kt-')));
    const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
    write('build.gradle.kts', 'plugins { kotlin("jvm") version "2.0.0" }\n');
    write('src/main/kotlin/ex/Calc.kt', 'package ex\n\nclass Calc {\n    fun add(a: Int, b: Int): Int = a + b\n}\n');
    write('src/test/kotlin/ex/CalcTest.kt', 'package ex\n\nimport kotlin.test.Test\n\nclass CalcTest {\n    @Test fun adds() {}\n}\n');
    clearIndexArtifactCache();
    await buildCodeIndex({ rootDir: root });
    const files = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.map((x) => x.filePath);
    expect(files).toEqual(expect.arrayContaining(['src/main/kotlin/ex/Calc.kt', 'src/test/kotlin/ex/CalcTest.kt']));
    const ctx = await resolveContext({ rootDir: root, targetFile: 'src/main/kotlin/ex/Calc.kt', taskType: 'simple' });
    expect(ctx.relatedTests).toContain('src/test/kotlin/ex/CalcTest.kt');
  });
});
