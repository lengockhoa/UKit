import { describe, expect, it, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { querySymbolCandidates } from '../../src/index/queryIndex.js';
import { INDEX_ARTIFACTS } from '../../src/index/paths.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-sql-symbols-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function buildSqlFixture() {
  await fs.mkdir(path.join(tmpDir, 'db'), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, 'db/qas_schema.sql'),
    [
      'CREATE TABLE qas.customer (',
      '  customer_code VARCHAR(20) NOT NULL,',
      '  so_create_date DATETIME,',
      '  PRIMARY KEY (customer_code)',
      ');',
      'CREATE TABLE dwh.customer (',
      '  customer_code VARCHAR(20),',
      '  region_code VARCHAR(10)',
      ');',
      'CREATE VIEW qas.v_customer AS',
      '  SELECT c.customer_code AS cust_code, c.so_create_date AS created_date',
      '  FROM qas.customer c;',
      'CREATE OR REPLACE FUNCTION qas.fn_amount(x INT) RETURNS INT AS $$',
      '  SELECT x * (SELECT MAX(region_code) FROM dwh.customer);',
      '$$;',
    ].join('\n'),
  );
  await buildCodeIndex({ rootDir: tmpDir });
}

async function readArtifact(name) {
  return JSON.parse(await fs.readFile(path.join(tmpDir, '.cache', 'index', name), 'utf8'));
}

describe('SQL column extraction', () => {
  it('extracts columns with parent object and schema qualifier', async () => {
    await buildSqlFixture();
    const symbols = await readArtifact(INDEX_ARTIFACTS.symbols);

    expect(symbols.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'customer_code', type: 'column', parent: 'customer', schema: 'qas' }),
      expect.objectContaining({ name: 'so_create_date', type: 'column', parent: 'customer', schema: 'qas' }),
      expect.objectContaining({ name: 'region_code', type: 'column', parent: 'customer', schema: 'dwh' }),
    ]));
    // PRIMARY KEY constraint rows are not columns.
    expect(symbols.items.filter((item) => item.parent === 'customer' && item.schema === 'qas'))
      .toHaveLength(2);
  });

  it('keeps same-named columns in different schemas as distinct records', async () => {
    await buildSqlFixture();
    const symbols = await readArtifact(INDEX_ARTIFACTS.symbols);
    const customerCodeRows = symbols.items.filter((item) => item.name === 'customer_code' && item.type === 'column');

    expect(customerCodeRows).toHaveLength(2);
    expect(customerCodeRows.map((row) => row.schema).sort()).toEqual(['dwh', 'qas']);
  });

  it('extracts view output aliases as columns of the view', async () => {
    await buildSqlFixture();
    const symbols = await readArtifact(INDEX_ARTIFACTS.symbols);

    expect(symbols.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'cust_code', type: 'column', parent: 'v_customer', schema: 'qas' }),
      expect.objectContaining({ name: 'created_date', type: 'column', parent: 'v_customer', schema: 'qas' }),
    ]));
  });
});

describe('SQL reference records', () => {
  it('records FROM/JOIN/function-call references per created object', async () => {
    await buildSqlFixture();
    const calls = await readArtifact(INDEX_ARTIFACTS.calls);

    const viewRecord = calls.items.find((item) => item.symbol === 'v_customer');
    expect(viewRecord).toBeTruthy();
    expect(viewRecord.calls).toContain('customer');

    const functionRecord = calls.items.find((item) => item.symbol === 'fn_amount');
    expect(functionRecord).toBeTruthy();
    expect(functionRecord.calls).toContain('customer');
    // SQL type names used as VARCHAR( are not references.
    expect(functionRecord.calls).not.toContain('INT');
  });

  it('resolves a misspelt SQL field to the real column across schemas without collapsing them', async () => {
    await buildSqlFixture();

    const misspelt = await querySymbolCandidates({ rootDir: tmpDir, query: 'custmer_code' });
    expect(misspelt.length).toBeGreaterThanOrEqual(2);
    expect(misspelt.every((candidate) => candidate.name === 'customer_code')).toBe(true);
    expect(misspelt.every((candidate) => candidate.needsConfirmation)).toBe(true);
    expect(new Set(misspelt.map((candidate) => candidate.schema))).toEqual(new Set(['dwh', 'qas']));

    const alias = await querySymbolCandidates({ rootDir: tmpDir, query: 'cust_code' });
    expect(alias[0]).toMatchObject({ name: 'cust_code', parent: 'v_customer', confidence: 'exact' });
  });
});
