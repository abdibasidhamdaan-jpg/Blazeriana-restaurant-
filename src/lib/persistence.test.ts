import assert from 'node:assert/strict';
import test from 'node:test';
import {
  clearDraftCart,
  clearSession,
  DRAFT_CART_STORAGE_KEY,
  fitArrayToFirestoreSize,
  isSafeFirestorePayloadSize,
  loadDraftCart,
  loadPaymentKeys,
  loadSession,
  loadSyncMeta,
  mergeByIdUpdatedAt,
  resolveRestoredSession,
  saveDraftCart,
  savePaymentKeys,
  saveSession,
  saveSyncMeta,
  SESSION_STORAGE_KEY,
  shouldApplyRemoteBundle,
} from './persistence';
import type { StaffMember } from '../types/pos';
import { DEFAULT_ROLE_PERMISSIONS } from '../types/pos';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
}

const sampleStaff: StaffMember[] = [
  {
    id: 'st-admin',
    name: 'Hamdaan Gurey',
    initials: 'HG',
    role: 'admin',
    title: 'General Admin',
    pinHash: 'hash',
    avatarColor: 'from-violet-600 to-indigo-600',
    active: true,
    online: true,
    lastActiveAt: '2026-12-30T10:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.admin,
  },
  {
    id: 'st-inactive',
    name: 'Inactive User',
    initials: 'IU',
    role: 'waiter',
    title: 'Waiter',
    pinHash: 'hash',
    avatarColor: 'from-slate-500 to-slate-700',
    active: false,
    online: false,
    lastActiveAt: '2026-12-30T10:00:00.000Z',
    permissions: DEFAULT_ROLE_PERMISSIONS.waiter,
  },
];

test('session persists and restores active staff member and current screen across reload', () => {
  const storage = createMemoryStorage();
  saveSession(
    {
      sessionId: 'sess-123',
      staffId: 'st-admin',
      staffName: 'Hamdaan Gurey',
      staffRole: 'admin',
      screen: 'cashier',
      selectedTableId: 'tb-1',
      centralUnlocked: true,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-30T09:00:00.000Z',
      lastActiveAt: '2026-12-30T10:00:00.000Z',
    },
    storage
  );

  const loaded = loadSession(storage);
  assert.ok(loaded);
  assert.equal(loaded.staffId, 'st-admin');
  assert.equal(loaded.screen, 'cashier');

  const restored = resolveRestoredSession(loaded, sampleStaff, new Set(['tb-1', 'tb-2']));
  assert.equal(restored.staff?.id, 'st-admin');
  assert.equal(restored.staff?.name, 'Hamdaan Gurey');
  assert.equal(restored.screen, 'cashier');
  assert.equal(restored.selectedTableId, 'tb-1');
  assert.equal(restored.centralUnlocked, true);
});

test('clearSession removes session only when user logs out', () => {
  const storage = createMemoryStorage();
  saveSession(
    {
      sessionId: 'sess-123',
      staffId: 'st-admin',
      staffName: 'Hamdaan Gurey',
      staffRole: 'admin',
      screen: 'tables',
      selectedTableId: null,
      centralUnlocked: false,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-30T09:00:00.000Z',
      lastActiveAt: '2026-12-30T10:00:00.000Z',
    },
    storage
  );
  assert.ok(storage.getItem(SESSION_STORAGE_KEY));
  clearSession(storage);
  assert.equal(loadSession(storage), null);
});

test('resolveRestoredSession rejects deactivated or missing staff accounts', () => {
  const inactive = resolveRestoredSession(
    {
      sessionId: 'sess-x',
      staffId: 'st-inactive',
      staffName: 'Inactive User',
      staffRole: 'waiter',
      screen: 'tables',
      selectedTableId: null,
      centralUnlocked: false,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-30T09:00:00.000Z',
      lastActiveAt: '2026-12-30T10:00:00.000Z',
    },
    sampleStaff
  );
  assert.equal(inactive.staff, null);
  assert.equal(inactive.screen, 'login');
});

test('resolveRestoredSession preserves unlocked standalone Central Station session', () => {
  const restored = resolveRestoredSession(
    {
      sessionId: 'sess-central',
      staffId: null,
      staffName: null,
      staffRole: null,
      screen: 'central_station',
      selectedTableId: null,
      centralUnlocked: true,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-30T09:00:00.000Z',
      lastActiveAt: '2026-12-30T10:00:00.000Z',
    },
    sampleStaff
  );
  assert.equal(restored.staff, null);
  assert.equal(restored.screen, 'central_station');
  assert.equal(restored.centralUnlocked, true);
});

test('resolveRestoredSession clears stale selectedTableId if table no longer exists', () => {
  const restored = resolveRestoredSession(
    {
      sessionId: 'sess-1',
      staffId: 'st-admin',
      staffName: 'Hamdaan Gurey',
      staffRole: 'admin',
      screen: 'pos',
      selectedTableId: 'tb-deleted',
      centralUnlocked: false,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-30T09:00:00.000Z',
      lastActiveAt: '2026-12-30T10:00:00.000Z',
    },
    sampleStaff,
    new Set(['tb-1'])
  );
  assert.equal(restored.selectedTableId, null);
  assert.equal(restored.screen, 'pos');
});

test('mergeByIdUpdatedAt preserves offline orders and newer local status over stale cloud data', () => {
  const local = [
    { id: 'ord-1', status: 'paid', updatedAt: '2026-12-30T12:05:00.000Z' },
    { id: 'ord-offline', status: 'pending', updatedAt: '2026-12-30T12:06:00.000Z' },
  ];
  const remote = [
    { id: 'ord-1', status: 'pending', updatedAt: '2026-12-30T12:01:00.000Z' },
    { id: 'ord-2', status: 'ready', updatedAt: '2026-12-30T12:07:00.000Z' },
  ];
  const merged = mergeByIdUpdatedAt(
    local,
    remote,
    (o) => o.id,
    (o) => o.updatedAt
  );
  assert.equal(merged.length, 3);
  assert.equal(merged.find((o) => o.id === 'ord-1')?.status, 'paid');
  assert.equal(merged.find((o) => o.id === 'ord-offline')?.status, 'pending');
  assert.equal(merged.find((o) => o.id === 'ord-2')?.status, 'ready');
});

test('shouldApplyRemoteBundle protects dirty offline local edits from stale remote overwrite', () => {
  const meta = {
    bundleUpdatedAt: { orders_bundle: 2000 },
    dirtyBundles: ['orders_bundle'],
  };
  assert.equal(shouldApplyRemoteBundle('orders_bundle', 1500, meta), false);
  assert.equal(shouldApplyRemoteBundle('orders_bundle', 2000, meta), false);
  assert.equal(shouldApplyRemoteBundle('orders_bundle', 2500, meta), true);
  assert.equal(shouldApplyRemoteBundle('tables_bundle', 1500, meta), true);
});

test('sync meta, draft cart, and payment idempotency keys round-trip in storage', () => {
  const storage = createMemoryStorage();
  saveSyncMeta({ bundleUpdatedAt: { shifts_bundle: 1234 }, dirtyBundles: ['shifts_bundle', 'shifts_bundle'] }, storage);
  const meta = loadSyncMeta(storage);
  assert.equal(meta.bundleUpdatedAt.shifts_bundle, 1234);
  assert.deepEqual(meta.dirtyBundles, ['shifts_bundle']);

  saveDraftCart(
    {
      orderType: 'dine-in',
      cart: [],
      orderNotes: 'No onions',
      discountInput: '2',
      deliveryAddress: '',
      customerId: 'c1',
      selectedTableId: 'tb-1',
      updatedAt: 100,
    },
    storage
  );
  assert.ok(storage.getItem(DRAFT_CART_STORAGE_KEY));
  assert.equal(loadDraftCart(storage)?.orderNotes, 'No onions');
  clearDraftCart(storage);
  assert.equal(loadDraftCart(storage), null);

  savePaymentKeys(['k1', 'k2', 'k3'], storage);
  assert.deepEqual(loadPaymentKeys(storage), ['k1', 'k2', 'k3']);
});

test('fitArrayToFirestoreSize trims oversized payloads below Firestore limit', () => {
  const bigStr = 'x'.repeat(100_000);
  const bigItems = Array.from({ length: 12 }, (_, idx) => ({ id: `${idx}`, data: bigStr }));
  assert.equal(isSafeFirestorePayloadSize(bigItems), false);
  const fitted = fitArrayToFirestoreSize(bigItems, 12);
  assert.ok(fitted.length > 0 && fitted.length < bigItems.length);
  assert.equal(isSafeFirestorePayloadSize(fitted), true);
});

test('resolveRestoredSession expires sessions idle longer than 30 days', () => {
  const nowMs = Date.parse('2026-12-30T12:00:00.000Z');
  const stale = resolveRestoredSession(
    {
      sessionId: 'sess-stale',
      staffId: 'st-admin',
      staffName: 'Hamdaan Gurey',
      staffRole: 'admin',
      screen: 'tables',
      selectedTableId: null,
      centralUnlocked: false,
      viewPrintUnlocked: false,
      loggedInAt: '2026-11-01T09:00:00.000Z',
      lastActiveAt: '2026-11-15T09:00:00.000Z',
    },
    sampleStaff,
    undefined,
    nowMs
  );
  assert.equal(stale.staff, null);
  assert.equal(stale.screen, 'login');

  const recent = resolveRestoredSession(
    {
      sessionId: 'sess-recent',
      staffId: 'st-admin',
      staffName: 'Hamdaan Gurey',
      staffRole: 'admin',
      screen: 'tables',
      selectedTableId: null,
      centralUnlocked: false,
      viewPrintUnlocked: false,
      loggedInAt: '2026-12-20T09:00:00.000Z',
      lastActiveAt: '2026-12-29T09:00:00.000Z',
    },
    sampleStaff,
    undefined,
    nowMs
  );
  assert.equal(recent.staff?.id, 'st-admin');
  assert.equal(recent.screen, 'tables');
});
