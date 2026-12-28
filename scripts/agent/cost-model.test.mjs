// Offline tests for the seller agent's private cost model. Run: node --test scripts/agent/cost-model.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { CostModelError, MICRO, parseCostModel, planBid } from './cost-model.mjs';

const example = {
  baseCost: 520,
  perDayCost: 6,
  capitalCostPerDay: 2,
  marginBps: 2000,
  days: 18,
  maxDays: 45,
  reservePrice: 760,
  walkAwayPrice: 985,
};

test('example model prices 797 cUSDC for 18 days', () => {
  const plan = planBid(example);
  // cost = 520 + (6 + 2) * 18 = 664; target = ceil(664 * 1.20) = 797 (rounded up to whole cUSDC)
  assert.equal(plan.cost, 664n * MICRO);
  assert.equal(plan.targetPrice, 797n * MICRO);
  assert.equal(plan.price, 797n * MICRO);
  assert.equal(plan.days, 18n);
  assert.equal(plan.floorApplied, false);
});

test('private reserve price is a floor, never crossed downward', () => {
  const plan = planBid({ ...example, reservePrice: 820 });
  assert.equal(plan.price, 820n * MICRO);
  assert.equal(plan.floorApplied, true);
});

test('walk-away ceiling refuses the bid instead of overbidding', () => {
  assert.throws(() => planBid({ ...example, walkAwayPrice: 780 }), CostModelError);
  assert.throws(() => planBid({ ...example, reservePrice: 990 }), CostModelError);
});

test('delivery beyond the model maximum refuses the bid', () => {
  assert.throws(() => planBid({ ...example, days: 46 }), CostModelError);
  assert.throws(() => planBid({ ...example, days: 0 }), CostModelError);
  assert.throws(() => planBid({ ...example, days: 1.5 }), CostModelError);
});

test('zero margin with decimal costs rounds up to a whole cUSDC', () => {
  const plan = planBid({
    ...example,
    baseCost: '10.10',
    perDayCost: '0.20',
    capitalCostPerDay: 0,
    marginBps: 0,
    days: 3,
    reservePrice: 1,
    walkAwayPrice: 100,
  });
  // 10.10 + 0.60 = 10.70, rounded up to 11
  assert.equal(plan.price, 11n * MICRO);
  assert.equal(plan.days, 3n);
});

test('malformed amounts and negative values are rejected', () => {
  assert.throws(() => parseCostModel({ ...example, baseCost: '-1' }), CostModelError);
  assert.throws(() => parseCostModel({ ...example, baseCost: '1.1234567' }), CostModelError);
  assert.throws(() => parseCostModel({ ...example, marginBps: -5 }), CostModelError);
  assert.throws(() => parseCostModel(null), CostModelError);
});
