import type { OrderItem, OrderType, ScreenId, StaffMember } from '../types/pos';

export const STATE_STORAGE_KEY = 'my_restaurant_pos_state_v1';
export const SESSION_STORAGE_KEY = 'my_restaurant_pos_session_v1';
export const SYNC_META_STORAGE_KEY = 'my_restaurant_pos_sync_meta_v1';
export const DRAFT_CART_STORAGE_KEY = 'my_restaurant_pos_draft_cart_v1';
export const PAYMENT_KEYS_STORAGE_KEY = 'my_restaurant_pos_payment_keys_v1';

const MAX_FIRESTORE_BUNDLE_BYTES = 750_000;
const MAX_PAYMENT_KEYS = 300;
export const SESSION_MAX_IDLE_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export interface PersistedSession {
  sessionId: string;
  staffId: string | null;
  staffName: string | null;
  staffRole: StaffMember['role'] | null;
  screen: ScreenId;
  selectedTableId: string | null;
  centralUnlocked: boolean;
  viewPrintUnlocked: boolean;
  loggedInAt: string;
  lastActiveAt: string;
}

export interface ResolvedSession {
  staff: StaffMember | null;
  screen: ScreenId;
  selectedTableId: string | null;
  centralUnlocked: boolean;
  viewPrintUnlocked: boolean;
  sessionId: string | null;
  loggedInAt: string | null;
}

export interface SyncMeta {
  bundleUpdatedAt: Record<string, number>;
  dirtyBundles: string[];
}

export interface DraftCartState {
  orderType: OrderType;
  cart: OrderItem[];
  orderNotes: string;
  discountInput: string;
  deliveryAddress: string;
  customerId: string;
  selectedTableId: string | null;
  updatedAt: number;
}

const VALID_SCREENS: ReadonlySet<ScreenId> = new Set([
  'login',
  'welcome',
  'tables',
  'pos',
  'cashier',
  'kitchen_kds',
  'barista_kds',
  'view_print',
  'central_station',
  'admin',
]);

function getStorage(storage?: Storage): Storage | null {
  if (storage) return storage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export function safeStorageWrite(key: string, value: unknown, storage?: Storage): boolean {
  const store = getStorage(storage);
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(key: string, storage?: Storage): void {
  const store = getStorage(storage);
  if (!store) return;
  try {
    store.removeItem(key);
  } catch {
    // Ignore storage removal errors
  }
}

export function createSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID()}`;
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function loadSession(storage?: Storage): PersistedSession | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    if (!parsed || typeof parsed !== 'object') return null;
    const screen =
      parsed.screen && VALID_SCREENS.has(parsed.screen) ? parsed.screen : 'login';
    const hasStaff = typeof parsed.staffId === 'string' && parsed.staffId.trim().length > 0;
    const centralUnlocked = Boolean(parsed.centralUnlocked);
    const viewPrintUnlocked = Boolean(parsed.viewPrintUnlocked);
    if (!hasStaff && !centralUnlocked && !viewPrintUnlocked) return null;
    const now = new Date().toISOString();
    return {
      sessionId:
        typeof parsed.sessionId === 'string' && parsed.sessionId.trim()
          ? parsed.sessionId
          : createSessionId(),
      staffId: hasStaff ? parsed.staffId!.trim() : null,
      staffName: typeof parsed.staffName === 'string' ? parsed.staffName : null,
      staffRole: typeof parsed.staffRole === 'string' ? (parsed.staffRole as StaffMember['role']) : null,
      screen,
      selectedTableId:
        typeof parsed.selectedTableId === 'string' && parsed.selectedTableId.trim()
          ? parsed.selectedTableId
          : null,
      centralUnlocked,
      viewPrintUnlocked,
      loggedInAt: typeof parsed.loggedInAt === 'string' ? parsed.loggedInAt : now,
      lastActiveAt: typeof parsed.lastActiveAt === 'string' ? parsed.lastActiveAt : now,
    };
  } catch {
    return null;
  }
}

export function saveSession(session: PersistedSession | null, storage?: Storage): boolean {
  if (!session) {
    safeStorageRemove(SESSION_STORAGE_KEY, storage);
    return true;
  }
  if (!session.staffId && !session.centralUnlocked && !session.viewPrintUnlocked) {
    safeStorageRemove(SESSION_STORAGE_KEY, storage);
    return true;
  }
  return safeStorageWrite(
    SESSION_STORAGE_KEY,
    { ...session, lastActiveAt: new Date().toISOString() },
    storage
  );
}

export function clearSession(storage?: Storage): void {
  safeStorageRemove(SESSION_STORAGE_KEY, storage);
}

export function defaultScreenForStaff(staff: StaffMember): ScreenId {
  if (staff.role === 'kitchen') return 'kitchen_kds';
  if (staff.role === 'barista') return 'barista_kds';
  return 'welcome';
}

export function resolveRestoredSession(
  session: PersistedSession | null,
  staffList: StaffMember[],
  validTableIds?: ReadonlySet<string>,
  nowMs: number = Date.now()
): ResolvedSession {
  const empty: ResolvedSession = {
    staff: null,
    screen: 'login',
    selectedTableId: null,
    centralUnlocked: false,
    viewPrintUnlocked: false,
    sessionId: null,
    loggedInAt: null,
  };
  if (!session) return empty;

  const lastActiveMs = Date.parse(session.lastActiveAt || session.loggedInAt || '');
  if (Number.isFinite(lastActiveMs) && nowMs - lastActiveMs > SESSION_MAX_IDLE_MS) {
    return empty;
  }

  const selectedTableId =
    session.selectedTableId && (!validTableIds || validTableIds.has(session.selectedTableId))
      ? session.selectedTableId
      : null;

  if (session.staffId) {
    const matched = staffList.find((m) => m.id === session.staffId);
    if (!matched || !matched.active || !matched.permissions?.canLogin) {
      return empty;
    }
    const targetScreen =
      session.screen && VALID_SCREENS.has(session.screen) && session.screen !== 'login'
        ? session.screen
        : defaultScreenForStaff(matched);
    return {
      staff: { ...matched, online: true },
      screen: targetScreen,
      selectedTableId,
      centralUnlocked: session.centralUnlocked,
      viewPrintUnlocked: session.viewPrintUnlocked,
      sessionId: session.sessionId,
      loggedInAt: session.loggedInAt,
    };
  }

  if (session.centralUnlocked && session.screen === 'central_station') {
    return {
      ...empty,
      screen: 'central_station',
      centralUnlocked: true,
      viewPrintUnlocked: session.viewPrintUnlocked,
      sessionId: session.sessionId,
      loggedInAt: session.loggedInAt,
    };
  }

  if (session.viewPrintUnlocked && session.screen === 'view_print') {
    return {
      ...empty,
      screen: 'view_print',
      centralUnlocked: session.centralUnlocked,
      viewPrintUnlocked: true,
      sessionId: session.sessionId,
      loggedInAt: session.loggedInAt,
    };
  }

  return empty;
}

export function loadSyncMeta(storage?: Storage): SyncMeta {
  const store = getStorage(storage);
  if (!store) return { bundleUpdatedAt: {}, dirtyBundles: [] };
  try {
    const raw = store.getItem(SYNC_META_STORAGE_KEY);
    if (!raw) return { bundleUpdatedAt: {}, dirtyBundles: [] };
    const parsed = JSON.parse(raw) as Partial<SyncMeta>;
    return {
      bundleUpdatedAt:
        parsed.bundleUpdatedAt && typeof parsed.bundleUpdatedAt === 'object'
          ? parsed.bundleUpdatedAt
          : {},
      dirtyBundles: Array.isArray(parsed.dirtyBundles)
        ? parsed.dirtyBundles.filter((b): b is string => typeof b === 'string')
        : [],
    };
  } catch {
    return { bundleUpdatedAt: {}, dirtyBundles: [] };
  }
}

export function saveSyncMeta(meta: SyncMeta, storage?: Storage): boolean {
  return safeStorageWrite(
    SYNC_META_STORAGE_KEY,
    {
      bundleUpdatedAt: meta.bundleUpdatedAt,
      dirtyBundles: Array.from(new Set(meta.dirtyBundles)),
    },
    storage
  );
}

export function loadDraftCart(storage?: Storage): DraftCartState | null {
  const store = getStorage(storage);
  if (!store) return null;
  try {
    const raw = store.getItem(DRAFT_CART_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DraftCartState>;
    if (!parsed || typeof parsed !== 'object') return null;
    const validType: OrderType =
      parsed.orderType === 'takeaway' || parsed.orderType === 'delivery'
        ? parsed.orderType
        : 'dine-in';
    return {
      orderType: validType,
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      orderNotes: typeof parsed.orderNotes === 'string' ? parsed.orderNotes : '',
      discountInput: typeof parsed.discountInput === 'string' ? parsed.discountInput : '',
      deliveryAddress: typeof parsed.deliveryAddress === 'string' ? parsed.deliveryAddress : '',
      customerId: typeof parsed.customerId === 'string' ? parsed.customerId : '',
      selectedTableId: typeof parsed.selectedTableId === 'string' ? parsed.selectedTableId : null,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function saveDraftCart(draft: DraftCartState, storage?: Storage): boolean {
  const isEmpty =
    draft.cart.length === 0 &&
    !draft.orderNotes.trim() &&
    !draft.discountInput.trim() &&
    !draft.deliveryAddress.trim() &&
    !draft.customerId.trim();
  if (isEmpty) {
    safeStorageRemove(DRAFT_CART_STORAGE_KEY, storage);
    return true;
  }
  return safeStorageWrite(DRAFT_CART_STORAGE_KEY, draft, storage);
}

export function clearDraftCart(storage?: Storage): void {
  safeStorageRemove(DRAFT_CART_STORAGE_KEY, storage);
}

export function loadPaymentKeys(storage?: Storage): string[] {
  const store = getStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(PAYMENT_KEYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((k): k is string => typeof k === 'string').slice(-MAX_PAYMENT_KEYS)
      : [];
  } catch {
    return [];
  }
}

export function savePaymentKeys(keys: Iterable<string>, storage?: Storage): boolean {
  const arr = Array.from(keys).slice(-MAX_PAYMENT_KEYS);
  return safeStorageWrite(PAYMENT_KEYS_STORAGE_KEY, arr, storage);
}

export function parseTimestampMs(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  if (value && typeof value === 'object' && 'toMillis' in value) {
    const fn = (value as { toMillis?: () => number }).toMillis;
    if (typeof fn === 'function') {
      const ms = fn.call(value);
      if (Number.isFinite(ms)) return ms;
    }
  }
  return 0;
}

export function shouldApplyRemoteBundle(
  bundleKey: string,
  remoteUpdatedAtMs: number,
  meta: SyncMeta
): boolean {
  const isDirty = meta.dirtyBundles.includes(bundleKey);
  const localTs = meta.bundleUpdatedAt[bundleKey] || 0;
  if (!isDirty) {
    return remoteUpdatedAtMs === 0 || remoteUpdatedAtMs >= localTs;
  }
  // If local has unsynced offline edits, only accept remote if strictly newer
  return remoteUpdatedAtMs > localTs;
}

export function mergeByIdUpdatedAt<T>(
  localItems: T[],
  remoteItems: T[],
  getId: (item: T) => string,
  getUpdatedAt: (item: T) => unknown
): T[] {
  const merged = new Map<string, T>();
  const orderedIds: string[] = [];

  for (const item of localItems) {
    const id = getId(item);
    if (!id) continue;
    if (!merged.has(id)) orderedIds.push(id);
    merged.set(id, item);
  }

  for (const remoteItem of remoteItems) {
    const id = getId(remoteItem);
    if (!id) continue;
    const localItem = merged.get(id);
    if (!localItem) {
      orderedIds.push(id);
      merged.set(id, remoteItem);
      continue;
    }
    const localMs = parseTimestampMs(getUpdatedAt(localItem));
    const remoteMs = parseTimestampMs(getUpdatedAt(remoteItem));
    if (remoteMs > localMs) {
      merged.set(id, remoteItem);
    }
  }

  return orderedIds
    .map((id) => merged.get(id))
    .filter((item): item is T => item !== undefined);
}

export function isSafeFirestorePayloadSize(payload: unknown): boolean {
  try {
    const json = JSON.stringify(payload);
    // Approximate UTF-8 byte ceiling safely below Firestore's 1 MiB document limit
    return json.length * 1.1 < MAX_FIRESTORE_BUNDLE_BYTES;
  } catch {
    return false;
  }
}

export function fitArrayToFirestoreSize<T>(items: T[], maxItems = 250): T[] {
  let slice = items.slice(0, maxItems);
  while (slice.length > 0 && !isSafeFirestorePayloadSize(slice)) {
    slice = slice.slice(0, Math.floor(slice.length * 0.75));
  }
  return slice;
}
