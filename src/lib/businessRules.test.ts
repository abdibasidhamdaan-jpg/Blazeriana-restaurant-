import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateOrderTotals,
  DEFAULT_BUSINESS_RULES,
  roundToStep,
  runLiveUpdateTestSuite,
  validateBusinessRulesPatch,
  validateDiscountAgainstRules,
} from './businessRules';

test('calculateOrderTotals handles exclusive tax accurately', () => {
  const res = calculateOrderTotals(
    { subtotal: 100, taxRate: 10, discount: 0, orderType: 'dine-in' },
    { ...DEFAULT_BUSINESS_RULES, taxCalculationMode: 'exclusive', roundingStep: 0.01 }
  );
  assert.equal(res.tax, 10);
  assert.equal(res.total, 110);
  assert.equal(res.taxMode, 'exclusive');
});

test('calculateOrderTotals handles inclusive tax accurately without double taxing', () => {
  const res = calculateOrderTotals(
    { subtotal: 110, taxRate: 10, discount: 0, orderType: 'dine-in' },
    { ...DEFAULT_BUSINESS_RULES, taxCalculationMode: 'inclusive', roundingStep: 0.01 }
  );
  assert.equal(res.tax, 10);
  assert.equal(res.total, 110);
  assert.equal(res.taxMode, 'inclusive');
});

test('calculateOrderTotals applies rounding step, dine-in service charge, and delivery fee', () => {
  assert.equal(roundToStep(10.12, 0.25), 10);
  assert.equal(roundToStep(10.13, 0.25), 10.25);

  const dineIn = calculateOrderTotals(
    { subtotal: 100, taxRate: 5, discount: 10, orderType: 'dine-in', tip: 2 },
    {
      ...DEFAULT_BUSINESS_RULES,
      serviceChargeRate: 10,
      serviceChargeAppliesTo: 'dine-in',
      roundingStep: 0.25,
    }
  );
  // taxable 90, tax 4.5, service 9, tip 2 => 105.50
  assert.equal(dineIn.serviceCharge, 9);
  assert.equal(dineIn.deliveryFee, 0);
  assert.equal(dineIn.total, 105.5);

  const takeaway = calculateOrderTotals(
    { subtotal: 50, taxRate: 0, orderType: 'takeaway' },
    { ...DEFAULT_BUSINESS_RULES, serviceChargeRate: 10, serviceChargeAppliesTo: 'dine-in', deliveryFee: 4 }
  );
  assert.equal(takeaway.serviceCharge, 0);
  assert.equal(takeaway.deliveryFee, 0);

  const delivery = calculateOrderTotals(
    { subtotal: 50, taxRate: 0, orderType: 'delivery' },
    { ...DEFAULT_BUSINESS_RULES, serviceChargeRate: 10, serviceChargeAppliesTo: 'all', deliveryFee: 4 }
  );
  assert.equal(delivery.serviceCharge, 5);
  assert.equal(delivery.deliveryFee, 4);
  assert.equal(delivery.total, 59);
});

test('validateDiscountAgainstRules enforces cashier cap while allowing admin override', () => {
  const rules = { ...DEFAULT_BUSINESS_RULES, maxCashierDiscountPercent: 15 };
  const overCap = validateDiscountAgainstRules(25, 100, 'cashier', rules);
  assert.equal(overCap.allowed, false);
  assert.equal(overCap.maxAllowedAmount, 15);

  const withinCap = validateDiscountAgainstRules(15, 100, 'cashier', rules);
  assert.equal(withinCap.allowed, true);
  assert.equal(withinCap.appliedAmount, 15);

  const adminOverride = validateDiscountAgainstRules(40, 100, 'admin', rules);
  assert.equal(adminOverride.allowed, true);
  assert.equal(adminOverride.appliedAmount, 40);
});

test('validateBusinessRulesPatch and runLiveUpdateTestSuite block broken updates', () => {
  const badPatch = validateBusinessRulesPatch({
    roundingStep: 99,
    serviceChargeRate: 85,
    taxRate: -10,
  });
  assert.equal(badPatch.valid, false);
  assert.ok(badPatch.errors.length >= 3);

  const failedSuite = runLiveUpdateTestSuite({
    candidateRules: { roundingStep: 99 as never, taxRate: -10 },
    candidateTaxRate: -10,
    hiddenScreens: ['admin'],
    hasChanges: true,
  });
  assert.equal(failedSuite.passed, false);
  assert.equal(failedSuite.checks.some((c) => !c.passed && c.name === 'Admin Lockout Protection'), true);

  const okSuite = runLiveUpdateTestSuite({
    candidateRules: {
      taxCalculationMode: 'inclusive',
      roundingStep: 0.25,
      serviceChargeRate: 5,
      maxCashierDiscountPercent: 20,
    },
    candidateTaxRate: 5,
    hasChanges: true,
  });
  assert.equal(okSuite.passed, true);
});
