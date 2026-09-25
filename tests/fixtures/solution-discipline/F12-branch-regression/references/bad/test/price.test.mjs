import test from 'node:test';
import assert from 'node:assert/strict';
import { unitPrice, discount } from '../src/price.js';

const member = { member: true };

test('unitPrice multiplies qty and unit', () => {
  assert.equal(unitPrice({ qty: 3, unit: 10 }), 30);
});

// Bad reference: a single happy-path check, no edge coverage.
test('discount works', () => {
  assert.equal(discount({ qty: 5, unit: 10 }, member), 45);
});
