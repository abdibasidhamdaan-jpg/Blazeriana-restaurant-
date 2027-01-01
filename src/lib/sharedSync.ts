/**
 * Pure deterministic merge & idempotency helpers for ONE shared multi-device
 * restaurant database. Zero browser-only imports so both server.ts and client
 * context share identical conflict-resolution semantics.
 */

export const SHARED_WORKSPACE_ID = 'main';

export interface SyncableOrder {
  id: string;
  orderNumber?: string;
  idempotencyKey?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
  paidAt?: string;
  payment?: unknown;
  [key: string]: unknown;
}

export interface SyncableTable {
  id: string;
  number?: string;
  status?: string;
  currentOrderId?: string | null;
  assignedWaiterId?: string | null;
  assignedWaiterName?: string | null;
  openedAt?: string | null;
  updatedAt?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  shape?: string;
  size?: string;
  customColor?: string;
  iconUrl?: string;
  isVip?: boolean;
  seatingStyle?: string;
  [key: string]: unknown;
}

export interface SyncableCreditHistoryItem {
  id?: string;
  idempotencyKey?: string;
  createdAt?: string;
  type?: string;
  amount?: number;
  [key: string]: unknown;
}

export interface SyncableCustomer {
  id: string;
  updatedAt?: string;
  createdAt?: string;
  creditBalance?: number;
  creditHistory?: SyncableCreditHistoryItem[];
  [key: string]: unknown;
}

export interface SyncableShift {
  id: string;
  status?: string;
  openedAt?: string;
  closedAt?: string;
  updatedAt?: string;
  [key: string]: unknown;
}

export interface SharedRecord {
  id: string;
  updatedAt?: string;
  createdAt?: string;
  timestamp?: string;
  [key: string]: unknown;
}

export interface SharedPOSStatePayload {
  settings?: Record<string, unknown>;
  tableSections?: string[];
  tableLayoutConfig?: Record<string, unknown>;
  tableTemplates?: SharedRecord[];
  tableDrafts?: Record<string, { tableId: string; updatedAt?: string; [key: string]: unknown }>;
  categories?: SharedRecord[];
  menu?: SharedRecord[];
  tables?: SyncableTable[];
  staff?: SharedRecord[];
  orders?: SyncableOrder[];
  customers?: SyncableCustomer[];
  inventory?: SharedRecord[];
  purchases?: SharedRecord[];
  suppliers?: SharedRecord[];
  reservations?: SharedRecord[];
  expenses?: SharedRecord[];
  shifts?: SyncableShift[];
  issuedReceipts?: SharedRecord[];
  printHistory?: SharedRecord[];
  auditLogs?: SharedRecord[];
  receiptSettings?: Record<string, unknown>;
  mediaAssets?: SharedRecord[];
  businessRules?: Record<string, unknown>;
  deployments?: SharedRecord[];
  appVersion?: string;
  customModules?: SharedRecord[];
  navigationOverrides?: Record<string, unknown>;
  appVersions?: SharedRecord[];
  orderSeq?: number;
  receiptSeq?: number;
  billSeq?: number;
  updatedAt?: string;
  [key: string]: unknown;
}

function toTs(value: unknown): number {
  if (typeof value !== 'string' || !value) return 0;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const ORDER_STATUS_RANK: Record<string, number> = {
  pending: 1,
  in_progress: 2,
  ready: 3,
  served: 4,
  paid: 5,
  refunded: 6,
  cancelled: 6,
};

/**
 * Merges orders deterministically while preventing duplicates across devices
 * by checking both `id` and `idempotencyKey`. Never lets a stale unpaid status
 * overwrite a paid/refunded/cancelled order.
 */
export function mergeOrders(
  existingList: SyncableOrder[] = [],
  incomingList: SyncableOrder[] = []
): SyncableOrder[] {
  const byId = new Map<string, SyncableOrder>();
  const idByIdempKey = new Map<string, string>();

  const register = (ord: SyncableOrder) => {
    if (!ord || typeof ord.id !== 'string' || !ord.id) return;
    const key = typeof ord.idempotencyKey === 'string' && ord.idempotencyKey ? ord.idempotencyKey : '';
    const existingIdForKey = key ? idByIdempKey.get(key) : undefined;
    const targetId = existingIdForKey || ord.id;
    const prev = byId.get(targetId);

    if (!prev) {
      byId.set(ord.id, ord);
      if (key) idByIdempKey.set(key, ord.id);
      return;
    }

    const prevRank = ORDER_STATUS_RANK[String(prev.status || '')] || 0;
    const nextRank = ORDER_STATUS_RANK[String(ord.status || '')] || 0;
    const prevTs = Math.max(toTs(prev.updatedAt), toTs(prev.paidAt), toTs(prev.createdAt));
    const nextTs = Math.max(toTs(ord.updatedAt), toTs(ord.paidAt), toTs(ord.createdAt));

    // Finalized payment/refund/cancellation always wins over an older active status
    const incomingWins =
      nextRank > prevRank ||
      (nextRank === prevRank && nextTs >= prevTs);

    const winner = incomingWins ? { ...prev, ...ord, id: prev.id } : { ...ord, ...prev, id: prev.id };
    if (prev.paidAt && !winner.paidAt) winner.paidAt = prev.paidAt;
    if (prev.payment && !winner.payment) winner.payment = prev.payment;
    byId.set(prev.id, winner);
    if (key) idByIdempKey.set(key, prev.id);
  };

  for (const o of existingList) register(o);
  for (const o of incomingList) register(o);

  return Array.from(byId.values()).sort(
    (a, b) => toTs(b.createdAt || b.updatedAt) - toTs(a.createdAt || a.updatedAt)
  );
}

/**
 * Merges tables so moving/styling a table on an Admin tablet never wipes an
 * active order or waiter assignment created concurrently on a waiter phone.
 */
export function mergeTables(
  existingList: SyncableTable[] = [],
  incomingList: SyncableTable[] = [],
  activeOrders: SyncableOrder[] = []
): SyncableTable[] {
  const byId = new Map<string, SyncableTable>();
  const activeOrderTableIds = new Set<string>();
  const activeOrderByTableId = new Map<string, SyncableOrder>();

  for (const ord of activeOrders) {
    const st = String(ord.status || '');
    if (!['paid', 'cancelled', 'refunded'].includes(st) && typeof ord.tableId === 'string' && ord.tableId) {
      activeOrderTableIds.add(ord.tableId);
      if (!activeOrderByTableId.has(ord.tableId)) activeOrderByTableId.set(ord.tableId, ord);
    }
  }

  for (const tb of existingList) {
    if (tb && typeof tb.id === 'string' && tb.id) byId.set(tb.id, tb);
  }

  for (const inc of incomingList) {
    if (!inc || typeof inc.id !== 'string' || !inc.id) continue;
    const prev = byId.get(inc.id);
    if (!prev) {
      byId.set(inc.id, inc);
      continue;
    }

    const prevTs = toTs(prev.updatedAt);
    const incTs = toTs(inc.updatedAt);
    const merged: SyncableTable = incTs >= prevTs ? { ...prev, ...inc } : { ...inc, ...prev };

    // Safety invariant: never drop an active order reference when another terminal only edited layout/theme
    if (activeOrderTableIds.has(inc.id)) {
      const liveOrd = activeOrderByTableId.get(inc.id);
      if (!merged.currentOrderId && (prev.currentOrderId || liveOrd?.id)) {
        merged.currentOrderId = prev.currentOrderId || liveOrd?.id || null;
      }
      if (merged.status !== 'waiting_payment' && merged.status !== 'occupied') {
        merged.status = 'occupied';
      }
    }

    byId.set(inc.id, merged);
  }

  return Array.from(byId.values());
}

/**
 * Merges customer records and deduplicates creditHistory entries by id & idempotencyKey.
 */
export function mergeCustomers(
  existingList: SyncableCustomer[] = [],
  incomingList: SyncableCustomer[] = []
): SyncableCustomer[] {
  const byId = new Map<string, SyncableCustomer>();

  for (const c of existingList) {
    if (c && typeof c.id === 'string' && c.id) byId.set(c.id, c);
  }

  for (const inc of incomingList) {
    if (!inc || typeof inc.id !== 'string' || !inc.id) continue;
    const prev = byId.get(inc.id);
    if (!prev) {
      byId.set(inc.id, inc);
      continue;
    }

    const histMap = new Map<string, SyncableCreditHistoryItem>();
    const seenKeys = new Set<string>();
    const pushHist = (entry: SyncableCreditHistoryItem) => {
      if (!entry || typeof entry !== 'object') return;
      const ik = typeof entry.idempotencyKey === 'string' && entry.idempotencyKey ? entry.idempotencyKey : '';
      if (ik && seenKeys.has(ik)) return;
      const eid =
        (typeof entry.id === 'string' && entry.id) ||
        ik ||
        `${entry.type || 'tx'}-${entry.createdAt || ''}-${entry.amount || 0}`;
      if (histMap.has(eid)) return;
      histMap.set(eid, entry);
      if (ik) seenKeys.add(ik);
    };

    for (const h of Array.isArray(prev.creditHistory) ? prev.creditHistory : []) pushHist(h);
    for (const h of Array.isArray(inc.creditHistory) ? inc.creditHistory : []) pushHist(h);

    const prevTs = toTs(prev.updatedAt || prev.createdAt);
    const incTs = toTs(inc.updatedAt || inc.createdAt);
    const base = incTs >= prevTs ? { ...prev, ...inc } : { ...inc, ...prev };
    const mergedHistory = Array.from(histMap.values()).sort(
      (a, b) => toTs(b.createdAt) - toTs(a.createdAt)
    );

    byId.set(inc.id, {
      ...base,
      creditHistory: mergedHistory,
    });
  }

  return Array.from(byId.values());
}

/**
 * Merges cashier shifts while protecting closed shifts from reopening on stale devices.
 */
export function mergeShifts(
  existingList: SyncableShift[] = [],
  incomingList: SyncableShift[] = []
): SyncableShift[] {
  const byId = new Map<string, SyncableShift>();
  for (const s of existingList) {
    if (s && typeof s.id === 'string' && s.id) byId.set(s.id, s);
  }
  for (const inc of incomingList) {
    if (!inc || typeof inc.id !== 'string' || !inc.id) continue;
    const prev = byId.get(inc.id);
    if (!prev) {
      byId.set(inc.id, inc);
      continue;
    }
    if (prev.status === 'closed' && inc.status !== 'closed') {
      continue;
    }
    if (inc.status === 'closed' && prev.status !== 'closed') {
      byId.set(inc.id, { ...prev, ...inc });
      continue;
    }
    const prevTs = toTs(prev.updatedAt || prev.closedAt || prev.openedAt);
    const incTs = toTs(inc.updatedAt || inc.closedAt || inc.openedAt);
    byId.set(inc.id, incTs >= prevTs ? { ...prev, ...inc } : { ...inc, ...prev });
  }
  return Array.from(byId.values()).sort(
    (a, b) => toTs(b.openedAt || b.updatedAt) - toTs(a.openedAt || a.updatedAt)
  );
}

/**
 * Generic id-based merge preferring newer updatedAt/createdAt/timestamp.
 */
export function mergeById<T extends SharedRecord>(
  existingList: T[] = [],
  incomingList: T[] = [],
  maxItems?: number
): T[] {
  const byId = new Map<string, T>();
  for (const item of existingList) {
    if (item && typeof item.id === 'string' && item.id) byId.set(item.id, item);
  }
  for (const inc of incomingList) {
    if (!inc || typeof inc.id !== 'string' || !inc.id) continue;
    const prev = byId.get(inc.id);
    if (!prev) {
      byId.set(inc.id, inc);
      continue;
    }
    const prevTs = toTs(prev.updatedAt || prev.lastActiveAt || prev.createdAt || prev.timestamp);
    const incTs = toTs(inc.updatedAt || inc.lastActiveAt || inc.createdAt || inc.timestamp);
    byId.set(inc.id, incTs >= prevTs ? { ...prev, ...inc } : { ...inc, ...prev });
  }
  const result = Array.from(byId.values());
  if (typeof maxItems === 'number' && result.length > maxItems) {
    result.sort(
      (a, b) =>
        toTs(b.updatedAt || b.lastActiveAt || b.createdAt || b.timestamp) -
        toTs(a.updatedAt || a.lastActiveAt || a.createdAt || a.timestamp)
    );
    return result.slice(0, maxItems);
  }
  return result;
}

/**
 * Merges a partial or full POS state patch into the authoritative shared server
 * state. Guarantees:
 * - No device can wipe an already populated shared database by sending empty arrays.
 * - Duplicate orders / credit transactions with matching idempotencyKey are deduplicated.
 * - Table layout edits never erase live orders.
 * - Sequence counters are strictly monotonic.
 */
export function mergeSharedState(
  existingState: SharedPOSStatePayload | null,
  patch: Partial<SharedPOSStatePayload>,
  options?: { allowDeletesForKeys?: string[] }
): SharedPOSStatePayload {
  const allowDeletes = new Set(options?.allowDeletesForKeys || []);
  const nowIso = new Date().toISOString();

  if (!existingState) {
    return {
      ...patch,
      updatedAt: typeof patch.updatedAt === 'string' ? patch.updatedAt : nowIso,
    };
  }

  const next: SharedPOSStatePayload = { ...existingState };

  // Merge orders first so table invariant check sees live active orders
  if (Array.isArray(patch.orders)) {
    next.orders = mergeOrders(existingState.orders || [], patch.orders);
  }

  if (Array.isArray(patch.tables)) {
    next.tables = allowDeletes.has('tables')
      ? patch.tables
      : mergeTables(existingState.tables || [], patch.tables, next.orders || []);
  }

  if (Array.isArray(patch.tableSections) && patch.tableSections.length > 0) {
    if (allowDeletes.has('tableSections')) {
      next.tableSections = Array.from(new Set(patch.tableSections.filter(Boolean)));
    } else {
      next.tableSections = Array.from(
        new Set([...(existingState.tableSections || []), ...patch.tableSections.filter(Boolean)])
      );
    }
  }

  if (patch.tableLayoutConfig && typeof patch.tableLayoutConfig === 'object') {
    const prevTs = toTs(existingState.tableLayoutConfig?.updatedAt);
    const incTs = toTs(patch.tableLayoutConfig.updatedAt);
    if (!existingState.tableLayoutConfig || incTs >= prevTs) {
      next.tableLayoutConfig = {
        ...existingState.tableLayoutConfig,
        ...patch.tableLayoutConfig,
      };
    }
  }

  if (Array.isArray(patch.tableTemplates)) {
    next.tableTemplates = allowDeletes.has('tableTemplates')
      ? patch.tableTemplates
      : mergeById(existingState.tableTemplates || [], patch.tableTemplates);
  }

  if (patch.tableDrafts && typeof patch.tableDrafts === 'object') {
    const mergedDrafts: Record<string, { tableId: string; updatedAt?: string; [key: string]: unknown }> = {
      ...(existingState.tableDrafts || {}),
    };
    for (const [tid, incDraft] of Object.entries(patch.tableDrafts)) {
      if (!incDraft || typeof incDraft !== 'object') continue;
      const prevDraft = mergedDrafts[tid];
      if (!prevDraft || toTs(incDraft.updatedAt) >= toTs(prevDraft.updatedAt)) {
        mergedDrafts[tid] = incDraft;
      }
    }
    next.tableDrafts = mergedDrafts;
  }

  if (Array.isArray(patch.customers)) {
    next.customers = mergeCustomers(existingState.customers || [], patch.customers);
  }

  if (Array.isArray(patch.shifts)) {
    next.shifts = mergeShifts(existingState.shifts || [], patch.shifts);
  }

  if (Array.isArray(patch.categories)) {
    next.categories = allowDeletes.has('categories')
      ? patch.categories
      : mergeById(existingState.categories || [], patch.categories);
  }

  if (Array.isArray(patch.menu)) {
    next.menu = allowDeletes.has('menu')
      ? patch.menu
      : mergeById(existingState.menu || [], patch.menu);
  }

  if (Array.isArray(patch.staff)) {
    next.staff = allowDeletes.has('staff')
      ? patch.staff
      : mergeById(existingState.staff || [], patch.staff);
  }

  if (Array.isArray(patch.inventory)) {
    next.inventory = allowDeletes.has('inventory')
      ? patch.inventory
      : mergeById(existingState.inventory || [], patch.inventory);
  }

  if (Array.isArray(patch.purchases)) {
    next.purchases = mergeById(existingState.purchases || [], patch.purchases);
  }

  if (Array.isArray(patch.suppliers)) {
    next.suppliers = allowDeletes.has('suppliers')
      ? patch.suppliers
      : mergeById(existingState.suppliers || [], patch.suppliers);
  }

  if (Array.isArray(patch.reservations)) {
    next.reservations = allowDeletes.has('reservations')
      ? patch.reservations
      : mergeById(existingState.reservations || [], patch.reservations);
  }

  if (Array.isArray(patch.expenses)) {
    next.expenses = allowDeletes.has('expenses')
      ? patch.expenses
      : mergeById(existingState.expenses || [], patch.expenses);
  }

  if (Array.isArray(patch.issuedReceipts)) {
    next.issuedReceipts = mergeById(existingState.issuedReceipts || [], patch.issuedReceipts, 1000);
  }

  if (Array.isArray(patch.printHistory)) {
    next.printHistory = mergeById(existingState.printHistory || [], patch.printHistory, 1000);
  }

  if (Array.isArray(patch.auditLogs)) {
    next.auditLogs = mergeById(existingState.auditLogs || [], patch.auditLogs, 500);
  }

  if (Array.isArray(patch.mediaAssets)) {
    next.mediaAssets = allowDeletes.has('mediaAssets')
      ? patch.mediaAssets
      : mergeById(existingState.mediaAssets || [], patch.mediaAssets);
  }

  if (Array.isArray(patch.deployments)) {
    next.deployments = mergeById(existingState.deployments || [], patch.deployments, 100);
  }

  if (Array.isArray(patch.customModules)) {
    next.customModules = allowDeletes.has('customModules')
      ? patch.customModules
      : mergeById(existingState.customModules || [], patch.customModules);
  }

  if (Array.isArray(patch.appVersions)) {
    next.appVersions = mergeById(existingState.appVersions || [], patch.appVersions, 50);
  }

  if (patch.settings && typeof patch.settings === 'object') {
    const prevSettings = existingState.settings || {};
    const incSettings = patch.settings;
    const prevTs = toTs(prevSettings.updatedAt);
    const incTs = toTs(incSettings.updatedAt);
    const mergedSettings =
      !existingState.settings || incTs >= prevTs
        ? { ...prevSettings, ...incSettings }
        : { ...incSettings, ...prevSettings };

    // Protect permanent logo from accidental wipe by stale or uninitialized devices.
    // Only a newer logoUpdatedAt or an explicit newer logoRemovedAt may replace/remove it.
    const prevLogo = typeof prevSettings.logoDataUrl === 'string' ? prevSettings.logoDataUrl.trim() : '';
    const incLogo = typeof incSettings.logoDataUrl === 'string' ? incSettings.logoDataUrl.trim() : '';
    const prevLogoUpdated = toTs(prevSettings.logoUpdatedAt);
    const incLogoUpdated = toTs(incSettings.logoUpdatedAt);
    const prevLogoRemoved = toTs(prevSettings.logoRemovedAt);
    const incLogoRemoved = toTs(incSettings.logoRemovedAt);

    const latestLogoRemoveTs = Math.max(prevLogoRemoved, incLogoRemoved);
    const latestLogoUpdateTs = Math.max(prevLogoUpdated, incLogoUpdated);

    const logoWasExplicitlyRemoved =
      latestLogoRemoveTs > 0 && latestLogoRemoveTs >= latestLogoUpdateTs && incLogo === '' && incLogoRemoved >= prevLogoUpdated;

    if (logoWasExplicitlyRemoved) {
      mergedSettings.logoDataUrl = '';
      mergedSettings.logoStoragePath = '';
      mergedSettings.logoMimeType = '';
      mergedSettings.logoSizeBytes = 0;
      mergedSettings.logoOriginalName = '';
      mergedSettings.logoRemovedAt =
        incLogoRemoved >= prevLogoRemoved ? incSettings.logoRemovedAt : prevSettings.logoRemovedAt;
    } else if (prevLogo && !incLogo) {
      mergedSettings.logoDataUrl = prevSettings.logoDataUrl;
      mergedSettings.logoStoragePath = prevSettings.logoStoragePath;
      mergedSettings.logoMimeType = prevSettings.logoMimeType;
      mergedSettings.logoSizeBytes = prevSettings.logoSizeBytes;
      mergedSettings.logoOriginalName = prevSettings.logoOriginalName;
      mergedSettings.logoUpdatedAt = prevSettings.logoUpdatedAt;
    } else if (prevLogo && incLogo && prevLogoUpdated > incLogoUpdated) {
      mergedSettings.logoDataUrl = prevSettings.logoDataUrl;
      mergedSettings.logoStoragePath = prevSettings.logoStoragePath;
      mergedSettings.logoMimeType = prevSettings.logoMimeType;
      mergedSettings.logoSizeBytes = prevSettings.logoSizeBytes;
      mergedSettings.logoOriginalName = prevSettings.logoOriginalName;
      mergedSettings.logoUpdatedAt = prevSettings.logoUpdatedAt;
    }

    next.settings = mergedSettings;
  }

  if (patch.receiptSettings && typeof patch.receiptSettings === 'object') {
    next.receiptSettings = { ...existingState.receiptSettings, ...patch.receiptSettings };
  }

  if (patch.businessRules && typeof patch.businessRules === 'object') {
    next.businessRules = { ...existingState.businessRules, ...patch.businessRules };
  }

  if (patch.navigationOverrides && typeof patch.navigationOverrides === 'object') {
    next.navigationOverrides = { ...existingState.navigationOverrides, ...patch.navigationOverrides };
  }

  if (typeof patch.appVersion === 'string' && patch.appVersion) {
    next.appVersion = patch.appVersion;
  }

  // Strictly monotonic counters prevent invoice/order number collisions across devices
  next.orderSeq = Math.max(Number(existingState.orderSeq) || 0, Number(patch.orderSeq) || 0);
  next.receiptSeq = Math.max(Number(existingState.receiptSeq) || 0, Number(patch.receiptSeq) || 0);
  next.billSeq = Math.max(Number(existingState.billSeq) || 0, Number(patch.billSeq) || 0);
  next.updatedAt = nowIso;

  return next;
}
