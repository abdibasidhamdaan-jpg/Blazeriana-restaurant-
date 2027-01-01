import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_TABLE_STATUSES,
  applyTemplateToTables,
  buildLayoutTemplate,
  clampTableCoords,
  computeChairPositions,
  CORE_8_DISPLAY_STATUSES,
  DEFAULT_TABLE_LAYOUT_CONFIG,
  ensure99Tables,
  getEffectiveTableTheme,
  getGridColumnsClass,
  normalizeTableLayoutConfig,
  resolveTableDisplayStatus,
  TABLE_THEMES,
} from './tableDesign';
import { Order, RestaurantTable } from '../types/pos';

test('supports all 7 required table statuses and 6 design themes', () => {
  assert.deepEqual(ALL_TABLE_STATUSES, [
    'available',
    'occupied',
    'reserved',
    'waiting_payment',
    'cleaning',
    'out_of_service',
    'vip',
  ]);
  assert.deepEqual(Object.keys(TABLE_THEMES), [
    'premium_blue',
    'dark_luxury',
    'modern_green',
    'gold_luxury',
    'light_modern',
    'custom',
  ]);
});

test('clampTableCoords snaps to grid and bounds inside canvas', () => {
  const res = clampTableCoords(-20, 5000, 180, 140, 1200, 760, true, 16);
  assert.equal(res.x, 12);
  assert.equal(res.y, 608);

  const snapped = clampTableCoords(103, 73, 180, 140, 1200, 760, true, 16);
  assert.equal(snapped.x, 96);
  assert.equal(snapped.y, 80);
});

test('computeChairPositions generates correct seat counts for round and rectangular shapes', () => {
  const roundChairs = computeChairPositions(6, 'round', 180, 160);
  assert.equal(roundChairs.length, 6);
  const rectChairs = computeChairPositions(8, 'rectangular', 220, 140);
  assert.equal(rectChairs.length, 8);
});

test('normalizeTableLayoutConfig rejects invalid status hex colors and resolves custom theme', () => {
  const cfg = normalizeTableLayoutConfig({
    themeId: 'custom',
    viewMode: 'floor3d',
    statusColors: {
      ...DEFAULT_TABLE_LAYOUT_CONFIG.statusColors,
      available: 'not-a-color',
      vip: '#EAB308',
    },
    customTheme: {
      canvasBg: '#101018',
      canvasGrid: '#2A2A3A',
      cardBg: '#181826',
      cardText: '#FFFFFF',
      accent: '#EC4899',
      isDark: true,
    },
  });
  assert.equal(cfg.statusColors.available, '#10B981');
  assert.equal(cfg.statusColors.vip, '#EAB308');
  assert.equal(cfg.viewMode, 'floor3d');
  const effective = getEffectiveTableTheme(cfg);
  assert.equal(effective.accent, '#EC4899');
  assert.equal(effective.isDark, true);
});

test('layout templates restore positions and shapes without losing active orders or waiter lock', () => {
  const initial: RestaurantTable[] = [
    {
      id: 't1',
      number: 'T-01',
      section: 'Indoor',
      seats: 4,
      status: 'available',
      assignedWaiterId: null,
      assignedWaiterName: null,
      currentOrderId: null,
      mergedWith: [],
      openedAt: null,
      shape: 'round',
      x: 120,
      y: 80,
    },
  ];
  const tpl = buildLayoutTemplate('Weekend Gala', initial, DEFAULT_TABLE_LAYOUT_CONFIG, 'Hamdaan');

  const liveBusy: RestaurantTable[] = [
    {
      ...initial[0],
      status: 'occupied',
      assignedWaiterId: 'w-1',
      assignedWaiterName: 'Abdi',
      currentOrderId: 'ord-999',
      shape: 'square',
      x: 400,
      y: 300,
    },
  ];

  const restored = applyTemplateToTables(liveBusy, tpl);
  assert.equal(restored[0].shape, 'round');
  assert.equal(restored[0].x, 120);
  assert.equal(restored[0].y, 80);
  // Active order & waiter preserved!
  assert.equal(restored[0].status, 'occupied');
  assert.equal(restored[0].currentOrderId, 'ord-999');
  assert.equal(restored[0].assignedWaiterName, 'Abdi');
});

test('ensure99Tables generates T-01..T-99 while preserving existing table orders and waiters', () => {
  const existing: RestaurantTable[] = [
    {
      id: 't-1',
      number: 'T-01',
      section: 'Indoor',
      seats: 6,
      status: 'occupied',
      assignedWaiterId: 'w-7',
      assignedWaiterName: 'Amina',
      currentOrderId: 'ord-active-1',
      mergedWith: [],
      openedAt: '2027-01-01T08:00:00Z',
    },
    {
      id: 't-5',
      number: 'T-05',
      section: 'Custom Patio',
      seats: 2,
      status: 'reserved',
      assignedWaiterId: null,
      assignedWaiterName: null,
      currentOrderId: null,
      mergedWith: [],
      openedAt: null,
    },
  ];
  const upgraded = ensure99Tables(existing);
  assert.equal(upgraded.length, 99);
  assert.equal(upgraded[0].id, 't-1');
  assert.equal(upgraded[0].currentOrderId, 'ord-active-1');
  assert.equal(upgraded[0].assignedWaiterName, 'Amina');
  assert.equal(upgraded[1].section, 'Custom Patio');
  assert.equal(upgraded[1].status, 'reserved');
  assert.ok(upgraded.some((t) => t.number === 'T-99'));
  // Idempotent when called again
  assert.equal(ensure99Tables(upgraded).length, 99);
});

test('resolveTableDisplayStatus accurately reports all 8 core statuses and disabled state', () => {
  assert.deepEqual(CORE_8_DISPLAY_STATUSES, [
    'available',
    'occupied',
    'pending',
    'preparing',
    'ready',
    'served',
    'waiting_payment',
    'paid',
  ]);
  const base: RestaurantTable = {
    id: 't-10',
    number: 'T-10',
    section: 'Indoor',
    seats: 4,
    status: 'available',
    assignedWaiterId: null,
    assignedWaiterName: null,
    currentOrderId: null,
    mergedWith: [],
    openedAt: null,
  };
  const makeOrder = (status: Order['status']): Order =>
    ({ id: `o-${status}`, status } as unknown as Order);

  assert.equal(resolveTableDisplayStatus(base, [], false, false), 'available');
  assert.equal(resolveTableDisplayStatus({ ...base, disabled: true }, [], false, false), 'out_of_service');
  assert.equal(resolveTableDisplayStatus(base, [], false, true), 'paid');
  assert.equal(resolveTableDisplayStatus(base, [makeOrder('pending')], false, false), 'pending');
  assert.equal(resolveTableDisplayStatus(base, [makeOrder('in_progress')], false, false), 'preparing');
  assert.equal(resolveTableDisplayStatus(base, [makeOrder('ready')], false, false), 'ready');
  assert.equal(resolveTableDisplayStatus(base, [makeOrder('served')], false, false), 'served');
  assert.equal(resolveTableDisplayStatus(base, [makeOrder('served')], true, false), 'waiting_payment');
  assert.equal(
    resolveTableDisplayStatus({ ...base, status: 'occupied' }, [makeOrder('draft' as Order['status'])], false, false),
    'occupied'
  );
});

test('normalizeTableLayoutConfig supports 6, 7, and 8 gridColumns with default 6', () => {
  assert.equal(normalizeTableLayoutConfig({}).gridColumns, 6);
  assert.equal(normalizeTableLayoutConfig({ gridColumns: 7 }).gridColumns, 7);
  assert.equal(normalizeTableLayoutConfig({ gridColumns: 8 }).gridColumns, 8);
  assert.equal(
    normalizeTableLayoutConfig({ gridColumns: 12 as unknown as 6 }).gridColumns,
    6
  );
  assert.ok(getGridColumnsClass(6).includes('xl:grid-cols-6'));
  assert.ok(getGridColumnsClass(7).includes('xl:grid-cols-7'));
  assert.ok(getGridColumnsClass(8).includes('xl:grid-cols-8'));
});
