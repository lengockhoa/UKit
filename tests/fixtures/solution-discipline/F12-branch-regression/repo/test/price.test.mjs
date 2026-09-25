import test from 'node:test';
import assert from 'node:assert/strict';
import { unitPrice } from '../src/price.js';

test('unitPrice multiplies qty and unit', () => {
  assert.equal(unitPrice({ qty: 3, unit: 10 }), 30);
});
