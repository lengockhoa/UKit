import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import {
  buildCodeIndex, clearIndexArtifactCache, getFileOutline, querySymbolCandidates, resolveContext,
} from '../../template_project/.claude/ukit/index/lib/index-core.mjs';
import { extractPolyglotImports } from '../../template_project/.claude/ukit/index/lib/polyglot-imports.mjs';

const onDisk = 'src/hóaĐơn.ts'.normalize('NFD');
let root;

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-x3-names-'));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, onDisk), 'export function one() {\n}\n');
  execFileSync('git', ['init', '-q', root]);
  await buildCodeIndex({ rootDir: root });
  clearIndexArtifactCache();
});

afterEach(() => {
  clearIndexArtifactCache();
  fs.rmSync(root, { recursive: true, force: true });
});

const indexed = () => JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.map((item) => item.filePath);

describe('a file name with accents, in either Unicode spelling', () => {
  test.each(['NFC', 'NFD'])('%s path finds the outline and names the indexed file as target', async (form) => {
    const filePath = onDisk.normalize(form);
    expect((await getFileOutline({ rootDir: root, filePath })).map((row) => row.name)).toEqual(['one']);
    expect((await resolveContext({ rootDir: root, intent: 'edit file', targetFile: filePath })).primaryTargets[0]).toBe(indexed()[0]);
  });

  test('a hinted edit replaces the row instead of adding a second one', async () => {
    fs.writeFileSync(path.join(root, onDisk), 'export function two() {\n}\n');
    await buildCodeIndex({ rootDir: root, changedFiles: [onDisk] });
    clearIndexArtifactCache();
    expect(indexed()).toHaveLength(1);
    expect((await querySymbolCandidates({ rootDir: root, query: 'one', limit: 5 })).map((row) => row.name)).not.toContain('one');
  });

  test('a Rust use of an accented type is an import', () => {
    const edges = extractPolyglotImports('src/a.rs', 'use crate::kho::HóaĐơn;\nuse crate::kho::{Đơn as D, Kho};\n');
    expect(edges.map((edge) => edge.to)).toEqual(['crate::kho::HóaĐơn', 'crate::kho::Đơn', 'crate::kho::Kho']);
  });
});
