export type TaxCalculationMode = 'exclusive' | 'inclusive';
export type RoundingStep = 0.01 | 0.05 | 0.1 | 0.25 | 0.5 | 1;
export type ServiceChargeScope = 'dine-in' | 'all';

export interface BusinessRulesConfig {
  taxCalculationMode: TaxCalculationMode;
  roundingStep: RoundingStep;
  serviceChargeRate: number; // 0 to 30%
  serviceChargeAppliesTo: ServiceChargeScope;
  deliveryFee: number; // 0 to 50 USD
  maxCashierDiscountPercent: number; // 0 to 100%
  cashierRequireShiftOpen: boolean;
  autoClosePaidTables: boolean;
  allowNegativeStock: boolean;
  tipEnabled: boolean;
  creditPaymentsEnabled: boolean;
}

export const ALLOWED_ROUNDING_STEPS: readonly RoundingStep[] = [0.01, 0.05, 0.1, 0.25, 0.5, 1];

export const DEFAULT_BUSINESS_RULES: BusinessRulesConfig = {
  taxCalculationMode: 'exclusive',
  roundingStep: 0.01,
  serviceChargeRate: 0,
  serviceChargeAppliesTo: 'dine-in',
  deliveryFee: 2,
  maxCashierDiscountPercent: 50,
  cashierRequireShiftOpen: true,
  autoClosePaidTables: true,
  allowNegativeStock: true,
  tipEnabled: true,
  creditPaymentsEnabled: true,
};

export function normalizeBusinessRules(raw?: Partial<BusinessRulesConfig> | null): BusinessRulesConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BUSINESS_RULES };
  }
  const roundingStep = ALLOWED_ROUNDING_STEPS.includes(raw.roundingStep as RoundingStep)
    ? (raw.roundingStep as RoundingStep)
    : DEFAULT_BUSINESS_RULES.roundingStep;

  const serviceChargeRate =
    typeof raw.serviceChargeRate === 'number' && Number.isFinite(raw.serviceChargeRate)
      ? Math.min(30, Math.max(0, Number(raw.serviceChargeRate.toFixed(2))))
      : DEFAULT_BUSINESS_RULES.serviceChargeRate;

  const deliveryFee =
    typeof raw.deliveryFee === 'number' && Number.isFinite(raw.deliveryFee)
      ? Math.min(50, Math.max(0, Number(raw.deliveryFee.toFixed(2))))
      : DEFAULT_BUSINESS_RULES.deliveryFee;

  const maxCashierDiscountPercent =
    typeof raw.maxCashierDiscountPercent === 'number' && Number.isFinite(raw.maxCashierDiscountPercent)
      ? Math.min(100, Math.max(0, Number(raw.maxCashierDiscountPercent.toFixed(2))))
      : DEFAULT_BUSINESS_RULES.maxCashierDiscountPercent;

  return {
    taxCalculationMode: raw.taxCalculationMode === 'inclusive' ? 'inclusive' : 'exclusive',
    roundingStep,
    serviceChargeRate,
    serviceChargeAppliesTo: raw.serviceChargeAppliesTo === 'all' ? 'all' : 'dine-in',
    deliveryFee,
    maxCashierDiscountPercent,
    cashierRequireShiftOpen:
      typeof raw.cashierRequireShiftOpen === 'boolean'
        ? raw.cashierRequireShiftOpen
        : DEFAULT_BUSINESS_RULES.cashierRequireShiftOpen,
    autoClosePaidTables:
      typeof raw.autoClosePaidTables === 'boolean'
        ? raw.autoClosePaidTables
        : DEFAULT_BUSINESS_RULES.autoClosePaidTables,
    allowNegativeStock:
      typeof raw.allowNegativeStock === 'boolean'
        ? raw.allowNegativeStock
        : DEFAULT_BUSINESS_RULES.allowNegativeStock,
    tipEnabled:
      typeof raw.tipEnabled === 'boolean' ? raw.tipEnabled : DEFAULT_BUSINESS_RULES.tipEnabled,
    creditPaymentsEnabled:
      typeof raw.creditPaymentsEnabled === 'boolean'
        ? raw.creditPaymentsEnabled
        : DEFAULT_BUSINESS_RULES.creditPaymentsEnabled,
  };
}

export function roundToStep(amount: number, step: RoundingStep = 0.01): number {
  if (!Number.isFinite(amount)) return 0;
  const safeStep = ALLOWED_ROUNDING_STEPS.includes(step) ? step : 0.01;
  const rounded = Math.round(amount / safeStep) * safeStep;
  return Number(rounded.toFixed(2));
}

export interface CalculateOrderTotalsInput {
  subtotal: number;
  taxRate: number; // percentage, e.g. 5 for 5%
  discount?: number;
  orderType?: 'dine-in' | 'takeaway' | 'delivery';
  serviceChargeOverride?: number;
  deliveryFeeOverride?: number;
  tip?: number;
}

export interface CalculatedOrderTotals {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  tax: number;
  taxMode: TaxCalculationMode;
  serviceCharge: number;
  deliveryFee: number;
  tip: number;
  totalBeforeRounding: number;
  roundingAdjustment: number;
  total: number;
}

/**
 * Single authoritative calculation engine for POS Ordering, Payment Modal,
 * and Order/Payment persistence. Updating `businessRules` deploys new math
 * across all terminals immediately without manual republishing.
 */
export function calculateOrderTotals(
  input: CalculateOrderTotalsInput,
  rulesInput?: Partial<BusinessRulesConfig> | null
): CalculatedOrderTotals {
  const rules = normalizeBusinessRules(rulesInput);
  const subtotal = Math.max(0, Number.isFinite(input.subtotal) ? input.subtotal : 0);
  const safeTaxRate = Math.min(50, Math.max(0, Number.isFinite(input.taxRate) ? input.taxRate : 0));
  const rawDiscount = Math.max(0, Number.isFinite(input.discount) ? input.discount! : 0);
  const discount = Number(Math.min(subtotal, rawDiscount).toFixed(2));
  const taxableAmount = Number(Math.max(0, subtotal - discount).toFixed(2));

  let tax = 0;
  let baseAfterTaxSplit = taxableAmount;
  if (safeTaxRate > 0 && taxableAmount > 0) {
    if (rules.taxCalculationMode === 'inclusive') {
      tax = Number((taxableAmount - taxableAmount / (1 + safeTaxRate / 100)).toFixed(2));
      baseAfterTaxSplit = taxableAmount;
    } else {
      tax = Number((taxableAmount * (safeTaxRate / 100)).toFixed(2));
      baseAfterTaxSplit = Number((taxableAmount + tax).toFixed(2));
    }
  }

  const appliesService =
    rules.serviceChargeAppliesTo === 'all' || input.orderType === 'dine-in' || !input.orderType;
  const computedService =
    appliesService && rules.serviceChargeRate > 0
      ? Number((taxableAmount * (rules.serviceChargeRate / 100)).toFixed(2))
      : 0;
  const serviceCharge =
    typeof input.serviceChargeOverride === 'number' && Number.isFinite(input.serviceChargeOverride)
      ? Math.max(0, Number(input.serviceChargeOverride.toFixed(2)))
      : computedService;

  const computedDelivery = input.orderType === 'delivery' ? rules.deliveryFee : 0;
  const deliveryFee =
    typeof input.deliveryFeeOverride === 'number' && Number.isFinite(input.deliveryFeeOverride)
      ? Math.max(0, Number(input.deliveryFeeOverride.toFixed(2)))
      : computedDelivery;

  const tip =
    rules.tipEnabled && typeof input.tip === 'number' && Number.isFinite(input.tip)
      ? Math.max(0, Number(input.tip.toFixed(2)))
      : 0;

  const totalBeforeRounding = Number((baseAfterTaxSplit + serviceCharge + deliveryFee + tip).toFixed(2));
  const total = Math.max(0, roundToStep(totalBeforeRounding, rules.roundingStep));
  const roundingAdjustment = Number((total - totalBeforeRounding).toFixed(2));

  return {
    subtotal: Number(subtotal.toFixed(2)),
    discount,
    taxableAmount,
    tax,
    taxMode: rules.taxCalculationMode,
    serviceCharge,
    deliveryFee,
    tip,
    totalBeforeRounding,
    roundingAdjustment,
    total,
  };
}

export interface DiscountValidationResult {
  allowed: boolean;
  maxAllowedAmount: number;
  appliedAmount: number;
  reason?: string;
}

export function validateDiscountAgainstRules(
  requestedDiscount: number,
  subtotal: number,
  actorRole: string | undefined,
  rulesInput?: Partial<BusinessRulesConfig> | null
): DiscountValidationResult {
  const rules = normalizeBusinessRules(rulesInput);
  const safeSubtotal = Math.max(0, Number.isFinite(subtotal) ? subtotal : 0);
  const safeRequested = Math.max(0, Number.isFinite(requestedDiscount) ? requestedDiscount : 0);

  if (safeRequested === 0) {
    return { allowed: true, maxAllowedAmount: safeSubtotal, appliedAmount: 0 };
  }

  // Admins and Managers can apply up to 100% of subtotal
  if (actorRole === 'admin' || actorRole === 'manager') {
    const capped = Math.min(safeSubtotal, Number(safeRequested.toFixed(2)));
    return { allowed: true, maxAllowedAmount: safeSubtotal, appliedAmount: capped };
  }

  const maxAllowedAmount = Number(((safeSubtotal * rules.maxCashierDiscountPercent) / 100).toFixed(2));
  if (safeRequested > maxAllowedAmount + 0.001) {
    return {
      allowed: false,
      maxAllowedAmount,
      appliedAmount: maxAllowedAmount,
      reason: `Live policy limits ${actorRole || 'cashier'} discounts to ${rules.maxCashierDiscountPercent}% ($${maxAllowedAmount.toFixed(2)} max).`,
    };
  }

  return {
    allowed: true,
    maxAllowedAmount,
    appliedAmount: Number(safeRequested.toFixed(2)),
  };
}

export interface RuleValidationResult {
  valid: boolean;
  errors: string[];
  sanitized: Partial<BusinessRulesConfig>;
}

/**
 * Strictly validates candidate business rule patches before deployment.
 * Rejects invalid, negative, NaN, or out-of-range values so broken rules never publish.
 */
export function validateBusinessRulesPatch(patch: Record<string, unknown>): RuleValidationResult {
  const errors: string[] = [];
  const sanitized: Partial<BusinessRulesConfig> = {};

  if ('taxCalculationMode' in patch && patch.taxCalculationMode !== undefined) {
    if (patch.taxCalculationMode === 'exclusive' || patch.taxCalculationMode === 'inclusive') {
      sanitized.taxCalculationMode = patch.taxCalculationMode;
    } else {
      errors.push(`Invalid taxCalculationMode "${String(patch.taxCalculationMode)}". Must be "exclusive" or "inclusive".`);
    }
  }

  if ('roundingStep' in patch && patch.roundingStep !== undefined) {
    if (
      typeof patch.roundingStep === 'number' &&
      ALLOWED_ROUNDING_STEPS.includes(patch.roundingStep as RoundingStep)
    ) {
      sanitized.roundingStep = patch.roundingStep as RoundingStep;
    } else {
      errors.push(
        `Invalid roundingStep "${String(patch.roundingStep)}". Allowed steps: ${ALLOWED_ROUNDING_STEPS.join(', ')}.`
      );
    }
  }

  if ('serviceChargeRate' in patch && patch.serviceChargeRate !== undefined) {
    if (
      typeof patch.serviceChargeRate === 'number' &&
      Number.isFinite(patch.serviceChargeRate) &&
      patch.serviceChargeRate >= 0 &&
      patch.serviceChargeRate <= 30
    ) {
      sanitized.serviceChargeRate = Number(patch.serviceChargeRate.toFixed(2));
    } else {
      errors.push('serviceChargeRate must be a finite number between 0 and 30.');
    }
  }

  if ('serviceChargeAppliesTo' in patch && patch.serviceChargeAppliesTo !== undefined) {
    if (patch.serviceChargeAppliesTo === 'dine-in' || patch.serviceChargeAppliesTo === 'all') {
      sanitized.serviceChargeAppliesTo = patch.serviceChargeAppliesTo;
    } else {
      errors.push('serviceChargeAppliesTo must be "dine-in" or "all".');
    }
  }

  if ('deliveryFee' in patch && patch.deliveryFee !== undefined) {
    if (
      typeof patch.deliveryFee === 'number' &&
      Number.isFinite(patch.deliveryFee) &&
      patch.deliveryFee >= 0 &&
      patch.deliveryFee <= 50
    ) {
      sanitized.deliveryFee = Number(patch.deliveryFee.toFixed(2));
    } else {
      errors.push('deliveryFee must be a finite number between 0 and 50.');
    }
  }

  if ('maxCashierDiscountPercent' in patch && patch.maxCashierDiscountPercent !== undefined) {
    if (
      typeof patch.maxCashierDiscountPercent === 'number' &&
      Number.isFinite(patch.maxCashierDiscountPercent) &&
      patch.maxCashierDiscountPercent >= 0 &&
      patch.maxCashierDiscountPercent <= 100
    ) {
      sanitized.maxCashierDiscountPercent = Number(patch.maxCashierDiscountPercent.toFixed(2));
    } else {
      errors.push('maxCashierDiscountPercent must be a finite number between 0 and 100.');
    }
  }

  const boolFields = [
    'cashierRequireShiftOpen',
    'autoClosePaidTables',
    'allowNegativeStock',
    'tipEnabled',
    'creditPaymentsEnabled',
  ] as const;

  for (const field of boolFields) {
    if (field in patch && patch[field] !== undefined) {
      if (typeof patch[field] === 'boolean') {
        sanitized[field] = patch[field];
      } else {
        errors.push(`${field} must be a boolean.`);
      }
    }
  }

  // Also check optional taxRate if included inside rule patch for testing guard
  if ('taxRate' in patch && patch.taxRate !== undefined) {
    if (
      typeof patch.taxRate !== 'number' ||
      !Number.isFinite(patch.taxRate) ||
      patch.taxRate < 0 ||
      patch.taxRate > 50
    ) {
      errors.push('taxRate must be a finite number between 0 and 50.');
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitized,
  };
}

export interface LiveTestCheckResult {
  name: string;
  passed: boolean;
  detail: string;
}

export interface LiveUpdateTestSuiteResult {
  passed: boolean;
  checks: LiveTestCheckResult[];
  summary: string;
}

/**
 * Automated pre-deployment test gate executed before ANY live release is published.
 * Verifies schema validity, payment calculation invariants, bounds safety, and admin access safety.
 */
export function runLiveUpdateTestSuite(input: {
  candidateRules?: Partial<BusinessRulesConfig> & Record<string, unknown>;
  candidateTaxRate?: number;
  candidateDelayedOrderMinutes?: number;
  hiddenScreens?: string[];
  hasChanges?: boolean;
}): LiveUpdateTestSuiteResult {
  const checks: LiveTestCheckResult[] = [];

  // Check 1: Non-empty change set
  checks.push({
    name: 'Change Payload Integrity',
    passed: input.hasChanges !== false,
    detail: input.hasChanges !== false ? 'Proposal contains valid declarative updates.' : 'No deployable changes found.',
  });

  // Check 2: Business Rules Schema & Bounds
  const rulesPatch = input.candidateRules || {};
  const ruleCheck = validateBusinessRulesPatch(rulesPatch);
  checks.push({
    name: 'Business Rules Schema & Bounds',
    passed: ruleCheck.valid,
    detail: ruleCheck.valid
      ? 'All rounding, service charge, delivery, discount, and policy bounds are valid.'
      : ruleCheck.errors.join(' | '),
  });

  // Check 3: Tax Rate Safety
  const taxRate = input.candidateTaxRate ?? (typeof rulesPatch.taxRate === 'number' ? rulesPatch.taxRate : 5);
  const taxOk = typeof taxRate === 'number' && Number.isFinite(taxRate) && taxRate >= 0 && taxRate <= 50;
  checks.push({
    name: 'Tax Rate Sanity Check',
    passed: taxOk,
    detail: taxOk ? `Tax rate ${taxRate}% is within safe bounds (0%–50%).` : `Unsafe taxRate "${String(taxRate)}".`,
  });

  // Check 4: Live Payment Math Invariant Test (Sample $100 dine-in + $50 delivery)
  const mergedRules = normalizeBusinessRules(ruleCheck.valid ? ruleCheck.sanitized : undefined);
  const dineInSample = calculateOrderTotals(
    { subtotal: 100, taxRate: taxOk ? taxRate : 5, discount: 10, orderType: 'dine-in', tip: 5 },
    mergedRules
  );
  const deliverySample = calculateOrderTotals(
    { subtotal: 50, taxRate: taxOk ? taxRate : 5, discount: 0, orderType: 'delivery', tip: 0 },
    mergedRules
  );
  const mathOk =
    Number.isFinite(dineInSample.total) &&
    dineInSample.total >= 0 &&
    Number.isFinite(deliverySample.total) &&
    deliverySample.total >= 0 &&
    dineInSample.tax >= 0 &&
    deliverySample.deliveryFee >= 0 &&
    ruleCheck.valid;
  checks.push({
    name: 'Payment Calculation Invariants',
    passed: mathOk,
    detail: mathOk
      ? `Dine-in $100 (-$10 disc, $${dineInSample.tax.toFixed(2)} ${dineInSample.taxMode} tax) = $${dineInSample.total.toFixed(2)}; Delivery $50 = $${deliverySample.total.toFixed(2)}.`
      : 'Payment simulation failed invariant or bounds verification.',
  });

  // Check 5: Discount Enforcement Check
  const cashierDiscCheck = validateDiscountAgainstRules(100, 100, 'cashier', mergedRules);
  const adminDiscCheck = validateDiscountAgainstRules(100, 100, 'admin', mergedRules);
  const discOk =
    adminDiscCheck.allowed &&
    (mergedRules.maxCashierDiscountPercent < 100 ? !cashierDiscCheck.allowed : cashierDiscCheck.allowed);
  checks.push({
    name: 'Discount Cap Enforcement',
    passed: discOk,
    detail: `Cashier discount cap set to ${mergedRules.maxCashierDiscountPercent}% (Admin override intact).`,
  });

  // Check 6: Delayed Order Alert Check
  const delayedMins = input.candidateDelayedOrderMinutes;
  const delayOk =
    delayedMins === undefined || (typeof delayedMins === 'number' && Number.isFinite(delayedMins) && delayedMins >= 1 && delayedMins <= 180);
  checks.push({
    name: 'Operational Timer Bounds',
    passed: delayOk,
    detail: delayOk
      ? delayedMins !== undefined
        ? `Delayed order alert timer ${delayedMins} min is valid.`
        : 'Existing operational timers preserved.'
      : `Invalid delayedOrderMinutes "${String(delayedMins)}".`,
  });

  // Check 7: Admin Lockout Protection
  const hidesAdmin = (input.hiddenScreens || []).includes('admin');
  checks.push({
    name: 'Admin Lockout Protection',
    passed: !hidesAdmin,
    detail: !hidesAdmin
      ? 'Admin Dashboard remains accessible and protected.'
      : 'Blocked: update attempted to hide Admin Dashboard.',
  });

  const passedCount = checks.filter((c) => c.passed).length;
  const passed = passedCount === checks.length;
  return {
    passed,
    checks,
    summary: passed
      ? `All ${passedCount}/${checks.length} automated live checks passed.`
      : `${checks.length - passedCount} of ${checks.length} checks failed — deployment blocked to protect live terminals.`,
  };
}
