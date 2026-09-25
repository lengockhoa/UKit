import test from 'node:test';
import assert from 'node:assert/strict';
import { unitPrice, discount } from '../src/price.js';

const member = { member: true };
const guest = { member: false };

test('unitPrice multiplies qty and unit', () => {
  assert.equal(unitPrice({ qty: 3, unit: 10 }), 30);
});

test('discount: member gets 10% off', () => {
  assert.equal(discount({ qty: 5, unit: 10 }, member), 45);
});

test('discount: guest pays full price under bulk threshold', () => {
  assert.equal(discount({ qty: 19, unit: 10 }, guest), 190);
});

test('discount: bulk boundary qty=20 gets 5% off', () => {
  assert.equal(discount({ qty: 20, unit: 10 }, guest), 190);
});

test('discount: member bulk gets 12% off combined tier', () => {
  assert.equal(discount({ qty: 20, unit: 10 }, member), 176);
});
