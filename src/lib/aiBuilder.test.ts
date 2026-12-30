import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyProposalChanges,
  buildSafeAppContextSnapshot,
  bumpPatchVersion,
  rollbackToSnapshot,
  validateAIProposal,
  AIBuilderStateSlice,
} from './aiBuilder';
import { DEFAULT_ROLE_PERMISSIONS } from '../types/pos';
import { INITIAL_CATEGORIES, INITIAL_MENU, INITIAL_SETTINGS, INITIAL_STAFF } from './seedData';

function makeSlice(): AIBuilderStateSlice {
  return {
    settings: { ...INITIAL_SETTINGS },
    categories: INITIAL_CATEGORIES.map((c) => ({ ...c })),
    menu: INITIAL_MENU.map((m) => ({ ...m })),
    staff: INITIAL_STAFF.map((s) => ({
      ...s,
      permissions: { ...DEFAULT_ROLE_PERMISSIONS[s.role], allowedDepartments: [...DEFAULT_ROLE_PERMISSIONS[s.role].allowedDepartments] },
    })),
    customModules: [],
    navigationOverrides: {},
    appVersion: '2.4.0',
    appVersions: [],
  };
}

test('buildSafeAppContextSnapshot strictly excludes PIN hashes, passwords, and phone numbers', () => {
  const slice = makeSlice();
  const safe = buildSafeAppContextSnapshot(slice);
  const serialized = JSON.stringify(safe);
  assert.equal(serialized.includes('pinHash'), false);
  assert.equal(serialized.includes('centralPinHash'), false);
  assert.equal(serialized.includes('viewPrintPinHash'), false);
  assert.equal(serialized.includes(slice.staff[0].pinHash), false);
  assert.equal(serialized.includes(slice.settings.phone), false);
  assert.equal(safe.restaurantName, slice.settings.restaurantName);
});

test('validateAIProposal flags financial mutations and bumps patch version', () => {
  assert.equal(bumpPatchVersion('2.4.0'), '2.4.1');
  const proposal = validateAIProposal(
    {
      summary: 'Allow waiter refunds',
      reasoning: 'Requested by user',
      riskLevel: 'low',
      changes: [
        {
          id: 'c1',
          kind: 'staff_permission',
          title: 'Enable refund access',
          description: 'Grant canRefund permission to waiter role',
          targetKey: 'waiter',
          payload: { role: 'waiter', canRefund: true },
        },
      ],
    },
    '2.4.0'
  );
  assert.equal(proposal.touchesFinancialData, true);
  assert.equal(proposal.riskLevel, 'high');
  assert.equal(proposal.newVersionTag, '2.4.1');
});

test('applyProposalChanges enforces Admin and explicit financial authorization', () => {
  const slice = makeSlice();
  const finProposal = validateAIProposal(
    {
      summary: 'Update refund permission',
      reasoning: 'Test guard',
      riskLevel: 'high',
      changes: [
        {
          id: 'c1',
          kind: 'staff_permission',
          title: 'Refund permission',
          description: 'Modify canRefund',
          targetKey: 'cashier',
          payload: { role: 'cashier', canRefund: true },
        },
      ],
    },
    slice.appVersion
  );

  const nonAdminRes = applyProposalChanges(slice, finProposal, 'Waiter', { isAdmin: false });
  assert.equal(nonAdminRes.ok, false);

  const noFinAuthRes = applyProposalChanges(slice, finProposal, 'Admin', { isAdmin: true, financialAuthorized: false });
  assert.equal(noFinAuthRes.ok, false);

  const okRes = applyProposalChanges(slice, finProposal, 'Admin', { isAdmin: true, financialAuthorized: true });
  assert.equal(okRes.ok, true);
  assert.ok(okRes.backupSnapshot);
  assert.equal(okRes.nextStaff?.find((s) => s.role === 'cashier')?.permissions.canRefund, true);
  // Admin permissions remain protected
  assert.equal(okRes.nextStaff?.find((s) => s.role === 'admin')?.permissions.canRefund, true);
});

test('applyProposalChanges creates backup and rollbackToSnapshot restores cleanly', () => {
  const slice = makeSlice();
  const proposal = validateAIProposal(
    {
      summary: 'Apply emerald branding and add KPI module',
      reasoning: 'Matches user request for modern teal branding',
      riskLevel: 'low',
      changes: [
        {
          id: 'c-theme',
          kind: 'theme',
          title: 'Switch primary color to Teal',
          description: 'Update primary accent color',
          targetKey: 'settings.customPrimary',
          payload: { customPrimary: '#0D9488', darkMode: true },
        },
        {
          id: 'c-mod',
          kind: 'custom_module',
          title: 'Add Daily Specials widget',
          description: 'Displays chef specials note card in Admin Overview',
          targetKey: 'admin',
          payload: { title: 'Daily Specials', description: 'Check fresh catch inventory', target: 'admin', kind: 'note_card' },
        },
        {
          id: 'c-nav',
          kind: 'navigation',
          title: 'Prevent hiding Admin',
          description: 'Attempt to hide admin nav',
          targetKey: 'admin',
          payload: { screenId: 'admin', hidden: true, label: 'Admin' },
        },
      ],
    },
    '2.4.0'
  );

  const applied = applyProposalChanges(slice, proposal, 'Hamdaan', { isAdmin: true });
  assert.equal(applied.ok, true);
  assert.equal(applied.nextSettings?.customPrimary, '#0D9488');
  assert.equal(applied.nextCustomModules?.length, 1);
  assert.equal(applied.nextNavigationOverrides?.admin?.hidden, false);

  const rolledBack = rollbackToSnapshot(
    {
      ...slice,
      settings: applied.nextSettings!,
      customModules: applied.nextCustomModules!,
      navigationOverrides: applied.nextNavigationOverrides!,
      appVersion: applied.nextVersion!,
    },
    applied.backupSnapshot!
  );
  assert.equal(rolledBack.nextSettings.customPrimary, INITIAL_SETTINGS.customPrimary);
  assert.equal(rolledBack.nextCustomModules.length, 0);
  assert.equal(rolledBack.nextVersion, '2.4.0');
});

test('applyProposalChanges supports business_rule updates, rejects invalid rules, and rolls back cleanly', () => {
  const slice = makeSlice();
  const badProposal = validateAIProposal(
    {
      summary: 'Broken rounding rule',
      reasoning: 'Test rejection',
      riskLevel: 'high',
      changes: [
        {
          id: 'c-bad',
          kind: 'business_rule',
          title: 'Set invalid rounding step',
          description: 'Should fail validation',
          targetKey: 'businessRules.roundingStep',
          payload: { roundingStep: 99 },
        },
      ],
    },
    '2.4.0'
  );
  const badRes = applyProposalChanges(slice, badProposal, 'Hamdaan', { isAdmin: true, financialAuthorized: true });
  assert.equal(badRes.ok, false);

  const validProposal = validateAIProposal(
    {
      summary: 'Switch to tax-inclusive rounding to 0.25 with 5% dine-in service charge',
      reasoning: 'Live payment calculation update',
      riskLevel: 'high',
      changes: [
        {
          id: 'c-rule',
          kind: 'business_rule',
          title: 'Update live payment calculation rules',
          description: 'Inclusive tax, $0.25 rounding, 5% dine-in service charge, 15% cashier discount cap',
          targetKey: 'businessRules',
          payload: {
            taxCalculationMode: 'inclusive',
            roundingStep: 0.25,
            serviceChargeRate: 5,
            serviceChargeAppliesTo: 'dine-in',
            maxCashierDiscountPercent: 15,
          },
        },
      ],
    },
    '2.4.0'
  );
  assert.equal(validProposal.touchesFinancialData, true);
  assert.equal(
    applyProposalChanges(slice, validProposal, 'Hamdaan', { isAdmin: true, financialAuthorized: false }).ok,
    false
  );

  const applied = applyProposalChanges(slice, validProposal, 'Hamdaan', {
    isAdmin: true,
    financialAuthorized: true,
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.nextBusinessRules?.taxCalculationMode, 'inclusive');
  assert.equal(applied.nextBusinessRules?.roundingStep, 0.25);
  assert.equal(applied.nextBusinessRules?.serviceChargeRate, 5);
  assert.equal(applied.nextBusinessRules?.maxCashierDiscountPercent, 15);

  const rolledBack = rollbackToSnapshot(
    {
      ...slice,
      businessRules: applied.nextBusinessRules,
      appVersion: applied.nextVersion!,
    },
    applied.backupSnapshot!
  );
  assert.equal(rolledBack.nextBusinessRules.taxCalculationMode, 'exclusive');
  assert.equal(rolledBack.nextBusinessRules.roundingStep, 0.01);
  assert.equal(rolledBack.nextBusinessRules.serviceChargeRate, 0);
  assert.equal(rolledBack.nextBusinessRules.maxCashierDiscountPercent, 50);
});

