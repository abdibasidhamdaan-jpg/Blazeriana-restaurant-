import test from 'node:test';
import assert from 'node:assert/strict';
import type { Customer, Order } from '../types/pos';
import {
  buildCashierCreditActivity,
  buildWaiterCreditPerformance,
  computeCreditTotals,
  computeCustomerCreditSummary,
  entryMatchesSearch,
  matchesCreditDateFilter,
  mergeCustomerRecords,
} from './creditReports';

const baseOrder: Order = {
  id: 'ord-99',
  orderNumber: 'ORD-1099',
  idempotencyKey: 'idem-ord-99',
  orderType: 'dine-in',
  tableId: 't-1',
  tableNumber: 'T-01',
  waiterId: 'st-w1',
  waiterName: 'Abdi Omar',
  cashierName: 'Yusuf Ali',
  customerId: 'cust-1',
  customerName: 'Dr. Farah Mohamed',
  items: [
    {
      id: 'it-1',
      menuItemId: 'm-1',
      name: 'Signature Burger',
      station: 'kitchen',
      unitPrice: 9.5,
      qty: 2,
      modifiers: [],
      notes: '',
      completed: true,
      itemStatus: 'ready',
    },
    {
      id: 'it-2',
      menuItemId: 'm-2',
      name: 'Mango Mojito',
      station: 'barista',
      unitPrice: 4.5,
      qty: 1,
      modifiers: [],
      notes: '',
      completed: true,
      itemStatus: 'ready',
    },
  ],
  notes: '',
  subtotal: 23.5,
  tax: 1.18,
  discount: 0,
  total: 24.68,
  status: 'paid',
  kitchenStatus: 'completed',
  baristaStatus: 'completed',
  bakeryStatus: 'none',
  paymentMethod: 'credit',
  paidAmount: 24.68,
  shiftId: 'shift-1',
  receiptNumber: 'RCP-0042',
  createdAt: '2026-12-30T10:00:00.000Z',
  updatedAt: '2026-12-30T10:15:00.000Z',
  paidAt: '2026-12-30T10:15:00.000Z',
};

const sampleCustomer: Customer = {
  id: 'cust-1',
  customerCode: 'CUST-1001',
  name: 'Dr. Farah Mohamed',
  phone: '+252 63 450 1122',
  email: 'farah@example.com',
  address: 'Hargeisa',
  creditLimit: 500,
  balance: 14.68,
  totalSpent: 24.68,
  createdAt: '2026-12-01T08:00:00.000Z',
  history: [
    {
      id: 'ch-1',
      type: 'charge',
      amount: 24.68,
      note: 'Order ORD-1099',
      orderId: 'ord-99',
      orderNumber: 'ORD-1099',
      invoiceNumber: 'RCP-0042',
      waiterId: 'st-w1',
      waiterName: 'Abdi Omar',
      cashierId: 'st-c1',
      cashierName: 'Yusuf Ali',
      balanceBefore: 0,
      balanceAfter: 24.68,
      createdAt: '2026-12-30T10:15:00.000Z',
    },
    {
      id: 'pay-1',
      type: 'payment',
      amount: 10,
      note: 'Partial settlement',
      paymentMethod: 'zaad',
      cashierId: 'st-c2',
      cashierName: 'Hodan Farah',
      balanceBefore: 24.68,
      balanceAfter: 14.68,
      createdAt: '2026-12-30T12:00:00.000Z',
    },
  ],
};

test('computeCustomerCreditSummary links itemized orders, balances, and partial status', () => {
  const summary = computeCustomerCreditSummary(sampleCustomer, [baseOrder]);
  assert.equal(summary.originalCredit, 24.68);
  assert.equal(summary.totalPaid, 10);
  assert.equal(summary.remainingBalance, 14.68);
  assert.equal(summary.status, 'partial');
  assert.equal(summary.chargeCount, 1);
  assert.equal(summary.paymentCount, 1);
  assert.equal(summary.charges[0].linkedItems.length, 2);
  assert.equal(summary.charges[0].linkedWaiterName, 'Abdi Omar');
  assert.equal(summary.charges[0].linkedCashierName, 'Yusuf Ali');
  assert.equal(summary.charges[0].linkedInvoiceNumber, 'RCP-0042');
  assert.equal(summary.payments[0].paymentMethod, 'zaad');
  assert.equal(summary.payments[0].computedBalanceAfter, 14.68);
});

test('computeCustomerCreditSummary marks fully settled account as paid and unpaid as unpaid', () => {
  const paidCust: Customer = {
    ...sampleCustomer,
    balance: 0,
    history: [
      { id: 'c1', type: 'charge', amount: 50, note: 'Tab', createdAt: '2026-12-20T10:00:00.000Z' },
      { id: 'p1', type: 'payment', amount: 50, note: 'Cash full', createdAt: '2026-12-21T10:00:00.000Z' },
    ],
  };
  assert.equal(computeCustomerCreditSummary(paidCust, []).status, 'paid');

  const unpaidCust: Customer = {
    ...sampleCustomer,
    balance: 80,
    history: [
      { id: 'c2', type: 'charge', amount: 80, note: 'Catering', createdAt: '2026-12-22T10:00:00.000Z' },
    ],
  };
  assert.equal(computeCustomerCreditSummary(unpaidCust, []).status, 'unpaid');
});

test('computeCreditTotals aggregates KPIs and collection rate correctly', () => {
  const s1 = computeCustomerCreditSummary(sampleCustomer, [baseOrder]);
  const s2 = computeCustomerCreditSummary(
    {
      ...sampleCustomer,
      id: 'cust-2',
      balance: 75.32,
      history: [{ id: 'c3', type: 'charge', amount: 75.32, note: 'Event', createdAt: '2026-12-29T10:00:00.000Z' }],
    },
    []
  );
  const totals = computeCreditTotals([s1, s2]);
  assert.equal(totals.totalCustomersWithCredit, 2);
  assert.equal(totals.totalCharged, 100);
  assert.equal(totals.totalCollected, 10);
  assert.equal(totals.totalOutstanding, 90);
  assert.equal(totals.partialCount, 1);
  assert.equal(totals.unpaidCount, 1);
  assert.equal(totals.collectionRate, 10);
});

test('waiter performance and cashier credit activity aggregate accurately', () => {
  const summary = computeCustomerCreditSummary(sampleCustomer, [baseOrder]);
  const waiters = buildWaiterCreditPerformance(summary.entries);
  assert.equal(waiters.length, 1);
  assert.equal(waiters[0].waiterName, 'Abdi Omar');
  assert.equal(waiters[0].ordersCount, 1);
  assert.equal(waiters[0].itemsCount, 3);
  assert.equal(waiters[0].totalCreditAmount, 24.68);

  const cashiers = buildCashierCreditActivity(summary.entries);
  const yusuf = cashiers.find((c) => c.cashierName === 'Yusuf Ali');
  const hodan = cashiers.find((c) => c.cashierName === 'Hodan Farah');
  assert.ok(yusuf && hodan);
  assert.equal(yusuf.chargesCount, 1);
  assert.equal(yusuf.totalCharged, 24.68);
  assert.equal(hodan.collectionsCount, 1);
  assert.equal(hodan.totalCollected, 10);
  assert.equal(hodan.byMethod.zaad, 10);
});

test('entryMatchesSearch matches customer, waiter, cashier, invoice, and item names', () => {
  const summary = computeCustomerCreditSummary(sampleCustomer, [baseOrder]);
  const charge = summary.charges[0];
  assert.equal(entryMatchesSearch(charge, 'farah'), true);
  assert.equal(entryMatchesSearch(charge, 'abdi'), true);
  assert.equal(entryMatchesSearch(charge, 'yusuf'), true);
  assert.equal(entryMatchesSearch(charge, 'RCP-0042'), true);
  assert.equal(entryMatchesSearch(charge, 'mojito'), true);
  assert.equal(entryMatchesSearch(charge, 'nonexistent-xyz'), false);
});

test('matchesCreditDateFilter supports all, daily, weekly, monthly, and custom ranges', () => {
  const nowMs = Date.parse('2026-12-30T14:00:00.000Z');
  assert.equal(matchesCreditDateFilter('2026-12-30T08:00:00.000Z', 'daily', '', '', nowMs), true);
  assert.equal(matchesCreditDateFilter('2026-12-28T08:00:00.000Z', 'daily', '', '', nowMs), false);
  assert.equal(matchesCreditDateFilter('2026-12-25T08:00:00.000Z', 'weekly', '', '', nowMs), true);
  assert.equal(matchesCreditDateFilter('2026-12-10T08:00:00.000Z', 'weekly', '', '', nowMs), false);
  assert.equal(matchesCreditDateFilter('2026-12-10T08:00:00.000Z', 'monthly', '', '', nowMs), true);
  assert.equal(matchesCreditDateFilter('2026-12-15T12:00:00.000Z', 'custom', '2026-12-14', '2026-12-16', nowMs), true);
  assert.equal(matchesCreditDateFilter('2026-12-18T12:00:00.000Z', 'custom', '2026-12-14', '2026-12-16', nowMs), false);
});

test('mergeCustomerRecords merges concurrent terminal charges and payments without duplicates', () => {
  const localCust: Customer = {
    ...sampleCustomer,
    balance: 40,
    updatedAt: '2026-12-30T11:00:00.000Z',
    history: [
      { id: 'c1', idempotencyKey: 'k-c1', type: 'charge', amount: 50, note: 'Order 1', createdAt: '2026-12-30T10:00:00.000Z' },
      { id: 'p-local', idempotencyKey: 'k-p1', type: 'payment', amount: 10, note: 'Cash', createdAt: '2026-12-30T11:00:00.000Z' },
    ],
  };
  const remoteCust: Customer = {
    ...sampleCustomer,
    balance: 35,
    updatedAt: '2026-12-30T11:05:00.000Z',
    history: [
      { id: 'c1-dup', idempotencyKey: 'k-c1', type: 'charge', amount: 50, note: 'Order 1', invoiceNumber: 'RCP-100', createdAt: '2026-12-30T10:00:00.000Z' },
      { id: 'p-remote', idempotencyKey: 'k-p2', type: 'payment', amount: 15, note: 'ZAAD', createdAt: '2026-12-30T11:05:00.000Z' },
    ],
  };

  const merged = mergeCustomerRecords([localCust], [remoteCust]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].history.length, 3);
  assert.equal(merged[0].balance, 25); // 50 - 10 - 15
  const c1 = merged[0].history.find((h) => h.idempotencyKey === 'k-c1');
  assert.equal(c1?.invoiceNumber, 'RCP-100');
});
