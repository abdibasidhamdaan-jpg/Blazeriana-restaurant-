import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeSharedState,
  mergeOrders,
  mergeTables,
  mergeCustomers,
  mergeShifts,
  SHARED_WORKSPACE_ID,
} from './sharedSync';

test('SHARED_WORKSPACE_ID is always the single canonical workspace main', () => {
  assert.equal(SHARED_WORKSPACE_ID, 'main');
});

test('mergeOrders keeps concurrent orders from two devices and deduplicates idempotencyKey', () => {
  const deviceA = [
    { id: 'ord-1', orderNumber: '#1001', idempotencyKey: 'idem-A', status: 'pending', createdAt: '2026-12-31T08:00:00Z', updatedAt: '2026-12-31T08:00:00Z' },
  ];
  const deviceB = [
    { id: 'ord-2', orderNumber: '#1002', idempotencyKey: 'idem-B', status: 'pending', createdAt: '2026-12-31T08:00:05Z', updatedAt: '2026-12-31T08:00:05Z' },
    // Duplicate submission of Device A's order from retry
    { id: 'ord-1-dup', orderNumber: '#1001', idempotencyKey: 'idem-A', status: 'pending', createdAt: '2026-12-31T08:00:06Z', updatedAt: '2026-12-31T08:00:06Z' },
  ];
  const merged = mergeOrders(deviceA, deviceB);
  assert.equal(merged.length, 2);
  assert.deepEqual(new Set(merged.map((o) => o.idempotencyKey)), new Set(['idem-A', 'idem-B']));
});

test('mergeOrders never allows stale unpaid status to overwrite a paid order', () => {
  const paid = [
    { id: 'ord-9', status: 'paid', paidAt: '2026-12-31T08:10:00Z', updatedAt: '2026-12-31T08:10:00Z', payment: { method: 'cash', amount: 25 } },
  ];
  const staleUnpaid = [
    { id: 'ord-9', status: 'served', updatedAt: '2026-12-31T08:12:00Z' },
  ];
  const merged = mergeOrders(paid, staleUnpaid);
  assert.equal(merged[0].status, 'paid');
  assert.ok(merged[0].payment);
});

test('mergeTables preserves active order reference when admin moves table layout', () => {
  const existing = [
    { id: 't-1', number: 'T-01', status: 'occupied', currentOrderId: 'ord-live', x: 20, y: 20, updatedAt: '2026-12-31T08:00:00Z' },
  ];
  const adminLayoutEdit = [
    { id: 't-1', number: 'T-01', status: 'available', currentOrderId: null, x: 240, y: 120, shape: 'round', updatedAt: '2026-12-31T08:05:00Z' },
  ];
  const merged = mergeTables(existing, adminLayoutEdit, [
    { id: 'ord-live', tableId: 't-1', status: 'in_progress' },
  ]);
  assert.equal(merged[0].x, 240);
  assert.equal(merged[0].shape, 'round');
  assert.equal(merged[0].status, 'occupied');
  assert.equal(merged[0].currentOrderId, 'ord-live');
});

test('mergeCustomers deduplicates credit payments by idempotencyKey', () => {
  const prev = [
    {
      id: 'c-1',
      creditBalance: 50,
      creditHistory: [
        { id: 'ch-1', idempotencyKey: 'pay-idem-1', type: 'payment', amount: 20, createdAt: '2026-12-31T08:00:00Z' },
      ],
      updatedAt: '2026-12-31T08:00:00Z',
    },
  ];
  const inc = [
    {
      id: 'c-1',
      creditBalance: 30,
      creditHistory: [
        { id: 'ch-1-retry', idempotencyKey: 'pay-idem-1', type: 'payment', amount: 20, createdAt: '2026-12-31T08:00:02Z' },
        { id: 'ch-2', idempotencyKey: 'pay-idem-2', type: 'payment', amount: 20, createdAt: '2026-12-31T08:02:00Z' },
      ],
      updatedAt: '2026-12-31T08:02:00Z',
    },
  ];
  const merged = mergeCustomers(prev, inc);
  assert.equal(merged[0].creditHistory?.length, 2);
});

test('mergeShifts refuses to reopen a closed shift from a stale device', () => {
  const closed = [{ id: 'sh-1', status: 'closed', closedAt: '2026-12-31T09:00:00Z', updatedAt: '2026-12-31T09:00:00Z' }];
  const staleOpen = [{ id: 'sh-1', status: 'open', updatedAt: '2026-12-31T09:05:00Z' }];
  const merged = mergeShifts(closed, staleOpen);
  assert.equal(merged[0].status, 'closed');
});

test('mergeSharedState prevents empty device from wiping populated database and keeps monotonic counters', () => {
  const server = {
    orders: [{ id: 'ord-1', status: 'pending', createdAt: '2026-12-31T08:00:00Z' }],
    tables: [{ id: 't-1', number: 'T-01', status: 'occupied', currentOrderId: 'ord-1' }],
    orderSeq: 1050,
    receiptSeq: 220,
    billSeq: 30,
  };
  const emptyNewDevice = {
    orders: [],
    tables: [],
    orderSeq: 1001,
    receiptSeq: 1,
    billSeq: 1,
  };
  const merged = mergeSharedState(server, emptyNewDevice);
  assert.equal(merged.orders?.length, 1);
  assert.equal(merged.tables?.length, 1);
  assert.equal(merged.orderSeq, 1050);
  assert.equal(merged.receiptSeq, 220);
  assert.equal(merged.billSeq, 30);
});

test('mergeSharedState prevents stale empty logo from wiping saved logo, but honors explicit newer removal', () => {
  const existing = {
    settings: {
      restaurantName: 'THE VILLAGE',
      logoDataUrl: '/api/media/logo/file/logo-v1.png',
      logoStoragePath: 'logo-v1.png',
      logoUpdatedAt: '2027-01-01T10:00:00.000Z',
      updatedAt: '2027-01-01T10:00:00.000Z',
    },
  };

  // A different phone updates darkMode with an empty logoDataUrl and newer settings timestamp
  const staleEmptyLogo = {
    settings: {
      restaurantName: 'THE VILLAGE',
      darkMode: true,
      logoDataUrl: '',
      updatedAt: '2027-01-01T10:05:00.000Z',
    },
  };
  const preserved = mergeSharedState(existing, staleEmptyLogo);
  assert.equal(preserved.settings?.logoDataUrl, '/api/media/logo/file/logo-v1.png');
  assert.equal(preserved.settings?.logoStoragePath, 'logo-v1.png');
  assert.equal(preserved.settings?.darkMode, true);

  // Explicit Admin removal with newer logoRemovedAt clears it cleanly
  const explicitRemoval = {
    settings: {
      restaurantName: 'THE VILLAGE',
      logoDataUrl: '',
      logoRemovedAt: '2027-01-01T10:10:00.000Z',
      updatedAt: '2027-01-01T10:10:00.000Z',
    },
  };
  const cleared = mergeSharedState(existing, explicitRemoval);
  assert.equal(cleared.settings?.logoDataUrl, '');
  assert.equal(cleared.settings?.logoRemovedAt, '2027-01-01T10:10:00.000Z');
});

test('mergeSharedState isolates per-table draft carts and keeps the newest update per table', () => {
  const prev = {
    tableDrafts: {
      't-1': {
        tableId: 't-1',
        items: [{ id: 'ci-1', qty: 2, name: 'Tea' }],
        updatedAt: '2027-01-01T10:00:00.000Z',
      },
      't-2': {
        tableId: 't-2',
        items: [{ id: 'ci-2', qty: 1, name: 'Coffee' }],
        updatedAt: '2027-01-01T10:05:00.000Z',
      },
    },
  };
  const inc = {
    tableDrafts: {
      't-1': {
        tableId: 't-1',
        items: [{ id: 'ci-1', qty: 3, name: 'Tea' }],
        updatedAt: '2027-01-01T10:06:00.000Z',
      },
      't-2': {
        tableId: 't-2',
        items: [{ id: 'ci-2-old', qty: 9, name: 'Stale' }],
        updatedAt: '2027-01-01T10:01:00.000Z',
      },
      't-3': {
        tableId: 't-3',
        items: [{ id: 'ci-3', qty: 1, name: 'Burger' }],
        updatedAt: '2027-01-01T10:07:00.000Z',
      },
    },
  };
  const merged = mergeSharedState(prev, inc);
  assert.equal((merged.tableDrafts?.['t-1']?.items as Array<{ qty: number }>)[0].qty, 3);
  assert.equal((merged.tableDrafts?.['t-2']?.items as Array<{ name: string }>)[0].name, 'Coffee');
  assert.equal((merged.tableDrafts?.['t-3']?.items as Array<{ name: string }>)[0].name, 'Burger');
});
