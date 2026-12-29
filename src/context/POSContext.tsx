import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ActiveTerminal,
  AuditLogEntry,
  CashierShift,
  Customer,
  DEFAULT_LANGUAGES,
  DEFAULT_RECEIPT_CONFIG,
  DEFAULT_RECEIPT_FIELDS,
  DEFAULT_TABLE_SECTIONS,
  ExpenseRecord,
  InventoryItem,
  IssuedReceipt,
  LanguageOption,
  MenuCategory,
  MenuItem,
  Order,
  OrderItem,
  OrderType,
  PaymentMethod,
  PrintHistoryEntry,
  PurchaseRecord,
  ReceiptConfig,
  ReceiptPaperSize,
  ReceiptTemplateId,
  Reservation,
  RestaurantSettings,
  RestaurantTable,
  ScreenId,
  SplitPaymentEntry,
  StaffMember,
  Station,
  Supplier,
  SystemNotification,
  TableStatus,
} from '../types/pos';
import {
  buildIssuedReceiptFromOrders,
  formatBillNumber,
  formatReceiptNumber,
  generateQrVerifyCode,
  generateTransactionId,
  getEffectiveReceiptConfig,
} from '../lib/receiptBuilder';
import {
  INITIAL_CATEGORIES,
  INITIAL_CUSTOMERS,
  INITIAL_EXPENSES,
  INITIAL_INVENTORY,
  INITIAL_MENU,
  INITIAL_ORDERS,
  INITIAL_RESERVATIONS,
  INITIAL_SETTINGS,
  INITIAL_SHIFTS,
  INITIAL_STAFF,
  INITIAL_SUPPLIERS,
  INITIAL_TABLES,
} from '../lib/seedData';
import { hashPinAsync, hashPinSync, playChime, verifyPin } from '../lib/crypto';
import { isRTL, setRuntimeLanguageConfig } from '../lib/i18n';
import { auth, db, handleFirestoreError, OperationType, testConnection } from '../lib/firebase';

const STORAGE_KEY = 'my_restaurant_pos_state_v1';
const BROADCAST_CHANNEL_NAME = 'my_restaurant_pos_sync_v1';

interface PersistedPOSState {
  settings: RestaurantSettings;
  staff: StaffMember[];
  categories: MenuCategory[];
  menu: MenuItem[];
  tables: RestaurantTable[];
  orders: Order[];
  shifts: CashierShift[];
  suppliers: Supplier[];
  inventory: InventoryItem[];
  purchases: PurchaseRecord[];
  customers: Customer[];
  reservations: Reservation[];
  expenses: ExpenseRecord[];
  auditLogs: AuditLogEntry[];
  notifications: SystemNotification[];
  terminals: ActiveTerminal[];
  orderSeq: number;
  issuedReceipts: IssuedReceipt[];
  printHistory: PrintHistoryEntry[];
  receiptSeq: number;
  billSeq: number;
  tableSections: string[];
}

function defaultState(): PersistedPOSState {
  return {
    settings: INITIAL_SETTINGS,
    staff: INITIAL_STAFF,
    categories: INITIAL_CATEGORIES,
    menu: INITIAL_MENU,
    tables: INITIAL_TABLES,
    orders: INITIAL_ORDERS,
    shifts: INITIAL_SHIFTS,
    suppliers: INITIAL_SUPPLIERS,
    inventory: INITIAL_INVENTORY,
    purchases: [],
    customers: INITIAL_CUSTOMERS,
    reservations: INITIAL_RESERVATIONS,
    expenses: INITIAL_EXPENSES,
    auditLogs: [
      {
        id: 'log-seed-1',
        actorName: 'Yusuf Ali',
        actorRole: 'cashier',
        action: 'Opened Cashier Shift',
        module: 'Cashier',
        details: 'Opening float $250.00',
        createdAt: new Date(Date.now() - 4 * 3600000).toISOString(),
      },
      {
        id: 'log-seed-2',
        actorName: 'Abdi Omar',
        actorRole: 'waiter',
        action: 'Created Order ORD-1001',
        module: 'POS',
        details: 'Table T-01 · 4 items routed to Kitchen & Barista',
        createdAt: new Date(Date.now() - 22 * 60000).toISOString(),
      },
    ],
    notifications: [
      {
        id: 'ntf-1',
        title: 'Kitchen Order Ready',
        body: 'Table TR-01 · Creamy Chicken Alfredo is ready for pickup.',
        kind: 'ready',
        read: false,
        createdAt: new Date(Date.now() - 2 * 60000).toISOString(),
      },
      {
        id: 'ntf-2',
        title: 'Low Stock Alert',
        body: 'Mozzarella & Cheddar (4.2 kg) is below alert level (6 kg).',
        kind: 'alert',
        read: false,
        createdAt: new Date(Date.now() - 35 * 60000).toISOString(),
      },
    ],
    terminals: [
      { id: 'term-counter', label: 'Shared Counter #1', type: 'waiter', staffName: 'Abdi Omar', lastSeenAt: new Date().toISOString() },
      { id: 'term-cash', label: 'Main Cashier Desk', type: 'cashier', staffName: 'Yusuf Ali', lastSeenAt: new Date().toISOString() },
      { id: 'term-kds', label: 'Hot Kitchen Display', type: 'kitchen', staffName: 'Chef Mohamed', lastSeenAt: new Date().toISOString() },
      { id: 'term-bar', label: 'Espresso Bar Display', type: 'barista', staffName: 'Hodan Farah', lastSeenAt: new Date().toISOString() },
    ],
    orderSeq: 1004,
    issuedReceipts: [],
    printHistory: [],
    receiptSeq: 1,
    billSeq: 1,
    tableSections: [...DEFAULT_TABLE_SECTIONS],
  };
}

function loadInitialState(): PersistedPOSState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw) as Partial<PersistedPOSState>;
    const base = defaultState();
    const legacyAdminHash = hashPinSync('1234');
    const newAdminHash = hashPinSync('2288');
    const staffList = (parsed.staff || base.staff).map((m) => ({
      ...m,
      pinHash: m.role === 'admin' && m.pinHash === legacyAdminHash ? newAdminHash : m.pinHash,
      permissions: {
        ...m.permissions,
        canManageTables:
          typeof m.permissions?.canManageTables === 'boolean'
            ? m.permissions.canManageTables
            : m.role === 'admin' || m.role === 'manager',
        canCreateCustomers:
          typeof m.permissions?.canCreateCustomers === 'boolean'
            ? m.permissions.canCreateCustomers
            : m.role === 'admin' || m.role === 'manager' || m.role === 'cashier',
      },
    }));
    const mergedSettings: RestaurantSettings = {
      ...base.settings,
      ...(parsed.settings || {}),
      availableLanguages:
        Array.isArray(parsed.settings?.availableLanguages) && parsed.settings!.availableLanguages.length > 0
          ? parsed.settings!.availableLanguages
          : DEFAULT_LANGUAGES,
      customTranslations:
        parsed.settings?.customTranslations && typeof parsed.settings.customTranslations === 'object'
          ? parsed.settings.customTranslations
          : {},
      receiptConfig: {
        ...DEFAULT_RECEIPT_CONFIG,
        ...(parsed.settings?.receiptConfig || {}),
        fields: {
          ...DEFAULT_RECEIPT_FIELDS,
          ...(parsed.settings?.receiptConfig?.fields || {}),
        },
      },
    };
    setRuntimeLanguageConfig(mergedSettings.customTranslations, mergedSettings.availableLanguages);
    return {
      ...base,
      ...parsed,
      staff: staffList,
      settings: mergedSettings,
      issuedReceipts: Array.isArray(parsed.issuedReceipts) ? parsed.issuedReceipts : [],
      printHistory: Array.isArray(parsed.printHistory) ? parsed.printHistory : [],
      receiptSeq: typeof parsed.receiptSeq === 'number' && parsed.receiptSeq > 0 ? parsed.receiptSeq : 1,
      billSeq:
        typeof parsed.billSeq === 'number' && parsed.billSeq > 0
          ? parsed.billSeq
          : (Array.isArray(parsed.issuedReceipts)
              ? parsed.issuedReceipts.filter((r) => r.isPreliminary || r.billType === 'preliminary').length
              : 0) + 1,
      tableSections: Array.from(
        new Set([
          ...(Array.isArray(parsed.tableSections) && parsed.tableSections.length > 0
            ? parsed.tableSections
            : [...DEFAULT_TABLE_SECTIONS]),
          'Private',
          ...(parsed.tables || base.tables).map((t) => t.section).filter(Boolean),
        ])
      ),
    };
  } catch {
    return defaultState();
  }
}

export interface CreateOrderInput {
  orderType: OrderType;
  tableId: string | null;
  customerId?: string | null;
  customerName?: string | null;
  deliveryAddress?: string;
  items: OrderItem[];
  notes: string;
  discount: number;
  discountReason?: string;
  idempotencyKey: string;
  overrideTableLock?: boolean;
}

export interface ProcessPaymentInput {
  orderId: string;
  method: PaymentMethod;
  amount: number;
  splitPayments?: SplitPaymentEntry[];
  discount?: number;
  discountReason?: string;
  tip?: number;
  serviceCharge?: number;
  deliveryFee?: number;
  partySize?: number;
  customerId?: string | null;
  idempotencyKey: string;
}

interface ActionResult {
  ok: boolean;
  error?: string;
  order?: Order;
  customer?: Customer;
}

interface POSContextValue {
  state: PersistedPOSState;
  currentStaff: StaffMember | null;
  screen: ScreenId;
  selectedTableId: string | null;
  receiptOrder: Order | null;
  activeIssuedReceipt: IssuedReceipt | null;
  autoPrintPending: boolean;
  consumeAutoPrint: () => void;
  recordPrintJob: (entry: Omit<PrintHistoryEntry, 'id' | 'printedAt'>) => PrintHistoryEntry;
  toast: { id: number; message: string; kind: 'info' | 'success' | 'error' } | null;
  cloudUser: User | null;
  authReady: boolean;
  cloudSyncActive: boolean;
  centralUnlocked: boolean;
  viewPrintUnlocked: boolean;
  openShift: CashierShift | null;
  navigate: (screen: ScreenId) => void;
  setSelectedTableId: (id: string | null) => void;
  setReceiptOrder: (order: Order | null) => void;
  setActiveIssuedReceipt: (receipt: IssuedReceipt | null) => void;
  issueReceipt: (
    orders: Order[],
    options?: {
      customer?: Customer | null;
      table?: RestaurantTable | null;
      templateOverride?: ReceiptTemplateId;
      paperSizeOverride?: ReceiptPaperSize;
      openModal?: boolean;
      persistHistory?: boolean;
      billType?: 'preliminary' | 'final';
      autoPrint?: boolean;
    }
  ) => IssuedReceipt;
  updateReceiptConfig: (patch: Partial<ReceiptConfig>) => ActionResult;
  restoreDefaultReceiptConfig: () => ActionResult;
  showToast: (message: string, kind?: 'info' | 'success' | 'error') => void;
  loginStaff: (staffId: string, pin: string) => Promise<ActionResult>;
  logoutStaff: () => void;
  unlockCentral: (pin: string) => Promise<boolean>;
  unlockViewPrint: (pin: string) => Promise<boolean>;
  lockSpecialTerminals: () => void;
  updateSettings: (patch: Partial<RestaurantSettings>) => void;
  updateSpecialPin: (which: 'central' | 'viewPrint', newPin: string) => Promise<void>;
  upsertStaff: (member: Omit<StaffMember, 'pinHash' | 'lastActiveAt'> & { newPin?: string; existingPinHash?: string }) => Promise<void>;
  deleteStaff: (staffId: string) => void;
  upsertTable: (table: RestaurantTable) => ActionResult;
  deleteTable: (tableId: string) => ActionResult;
  addTableSection: (name: string) => ActionResult;
  renameTableSection: (oldName: string, newName: string) => ActionResult;
  deleteTableSection: (name: string) => ActionResult;
  setTableStatus: (tableId: string, status: TableStatus) => void;
  assignWaiterToTable: (tableId: string, waiterId: string | null) => void;
  transferTable: (fromTableId: string, toTableId: string) => ActionResult;
  mergeTables: (primaryTableId: string, mergeTableId: string) => ActionResult;
  splitTable: (primaryTableId: string) => void;
  upsertCategory: (cat: MenuCategory) => void;
  deleteCategory: (catId: string) => void;
  upsertMenuItem: (item: MenuItem) => void;
  deleteMenuItem: (itemId: string) => void;
  createOrder: (input: CreateOrderInput) => ActionResult;
  appendItemsToOrder: (orderId: string, items: OrderItem[], note?: string) => ActionResult;
  updateOrderItemStatus: (orderId: string, itemId: string, status: 'pending' | 'in_progress' | 'ready') => void;
  updateStationStatus: (orderId: string, station: Station, status: 'pending' | 'in_progress' | 'ready' | 'completed') => void;
  markOrderServed: (orderId: string) => void;
  cancelOrder: (orderId: string, reason: string) => ActionResult;
  refundOrder: (orderId: string, reason: string) => ActionResult;
  processPayment: (input: ProcessPaymentInput) => ActionResult;
  openCashierShift: (openingBalance: number) => ActionResult;
  closeCashierShift: (actualCash: number) => ActionResult;
  upsertInventoryItem: (item: InventoryItem) => void;
  recordWastage: (ingredientId: string, qty: number, note: string) => void;
  recordPurchase: (p: Omit<PurchaseRecord, 'id' | 'createdAt'>) => void;
  upsertSupplier: (s: Supplier) => void;
  upsertCustomer: (c: Customer) => ActionResult;
  recordCustomerPayment: (customerId: string, amount: number, note: string) => void;
  upsertReservation: (r: Omit<Reservation, 'id' | 'createdAt'> & { id?: string }) => ActionResult;
  updateReservationStatus: (id: string, status: Reservation['status']) => void;
  addExpense: (e: Omit<ExpenseRecord, 'id' | 'createdBy'>) => void;
  deleteExpense: (id: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  exportCsvBackup: () => void;
}

const POSContext = createContext<POSContextValue | null>(null);

export const POSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<PersistedPOSState>(() => loadInitialState());
  const [currentStaff, setCurrentStaff] = useState<StaffMember | null>(null);
  const [screen, setScreen] = useState<ScreenId>('login');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [activeIssuedReceipt, setActiveIssuedReceipt] = useState<IssuedReceipt | null>(null);
  const [autoPrintPending, setAutoPrintPending] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; kind: 'info' | 'success' | 'error' } | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncActive, setCloudSyncActive] = useState(false);
  const [centralUnlocked, setCentralUnlocked] = useState(false);
  const [viewPrintUnlocked, setViewPrintUnlocked] = useState(false);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const isRemoteRef = useRef(false);
  const processedPaymentKeys = useRef<Set<string>>(new Set());
  const stateRef = useRef(state);
  stateRef.current = state;

  const showToast = useCallback((message: string, kind: 'info' | 'success' | 'error' = 'info') => {
    const id = Date.now();
    setToast({ id, message, kind });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3600);
  }, []);

  // Test Firestore connection cleanly on mount
  useEffect(() => {
    testConnection().catch(() => {});
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Real-time Firestore listener when signed in with verified Google account
  useEffect(() => {
    if (!authReady || !cloudUser || !cloudUser.emailVerified) {
      setCloudSyncActive(false);
      return;
    }
    const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
    const tenantDocRef = doc(db, 'tenants', tenantId);
    let active = true;

    const pushInitialIfMissing = async () => {
      try {
        const s = stateRef.current.settings;
        await setDoc(
          tenantDocRef,
          {
            ownerUid: cloudUser.uid,
            restaurantName: s.restaurantName.slice(0, 120),
            appName: s.appName.slice(0, 80),
            location: s.location.slice(0, 160),
            phone: s.phone.slice(0, 40),
            currency: s.currency,
            exchangeRate: s.exchangeRate,
            taxRate: s.taxRate,
            language: ['en', 'so', 'ar'].includes(s.language) ? s.language : 'en',
            themeId: s.themeId,
            darkMode: s.darkMode,
            receiptHeader: s.receiptHeader.slice(0, 240),
            receiptFooter: s.receiptFooter.slice(0, 240),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        );
        if (active) setCloudSyncActive(true);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `tenants/${tenantId}`);
        } catch {
          // Handled safely without breaking terminal
        }
      }
    };

    pushInitialIfMissing();

    const recordsQ = query(
      collection(db, 'tenants', tenantId, 'records'),
      where('ownerUid', '==', cloudUser.uid),
      limit(20)
    );
    const unsubRecords = onSnapshot(
      recordsQ,
      (snap) => {
        if (!active) return;
        snap.docChanges().forEach((change) => {
          if (change.type === 'added' || change.type === 'modified') {
            const data = change.doc.data() as { recordType?: string; payload?: unknown };
            if (data.recordType === 'orders' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              setState((prev) => ({ ...prev, orders: data.payload as Order[] }));
            } else if (data.recordType === 'tables' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              setState((prev) => ({ ...prev, tables: data.payload as RestaurantTable[] }));
            } else if (data.recordType === 'customers' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              setState((prev) => ({ ...prev, customers: data.payload as Customer[] }));
            } else if (data.recordType === 'language_settings' && data.payload && typeof data.payload === 'object') {
              const langPayload = data.payload as {
                language?: string;
                availableLanguages?: LanguageOption[];
                customTranslations?: Record<string, Record<string, string>>;
              };
              isRemoteRef.current = true;
              setState((prev) => {
                const nextLangs =
                  Array.isArray(langPayload.availableLanguages) && langPayload.availableLanguages.length > 0
                    ? langPayload.availableLanguages
                    : prev.settings.availableLanguages || DEFAULT_LANGUAGES;
                const nextTrans =
                  langPayload.customTranslations && typeof langPayload.customTranslations === 'object'
                    ? langPayload.customTranslations
                    : prev.settings.customTranslations || {};
                const nextLang =
                  typeof langPayload.language === 'string' && langPayload.language.trim()
                    ? langPayload.language.trim()
                    : prev.settings.language;
                setRuntimeLanguageConfig(nextTrans, nextLangs);
                return {
                  ...prev,
                  settings: {
                    ...prev.settings,
                    language: nextLang,
                    availableLanguages: nextLangs,
                    customTranslations: nextTrans,
                  },
                };
              });
            } else if (data.recordType === 'receipt_settings' && data.payload && typeof data.payload === 'object') {
              const rPayload = data.payload as {
                receiptConfig?: Partial<ReceiptConfig>;
                restaurantName?: string;
                location?: string;
                phone?: string;
                receiptHeader?: string;
                receiptFooter?: string;
                logoDataUrl?: string;
              };
              isRemoteRef.current = true;
              setState((prev) => ({
                ...prev,
                settings: {
                  ...prev.settings,
                  ...(typeof rPayload.restaurantName === 'string' ? { restaurantName: rPayload.restaurantName } : {}),
                  ...(typeof rPayload.location === 'string' ? { location: rPayload.location } : {}),
                  ...(typeof rPayload.phone === 'string' ? { phone: rPayload.phone } : {}),
                  ...(typeof rPayload.receiptHeader === 'string' ? { receiptHeader: rPayload.receiptHeader } : {}),
                  ...(typeof rPayload.receiptFooter === 'string' ? { receiptFooter: rPayload.receiptFooter } : {}),
                  ...(typeof rPayload.logoDataUrl === 'string' ? { logoDataUrl: rPayload.logoDataUrl } : {}),
                  receiptConfig: {
                    ...getEffectiveReceiptConfig(prev.settings),
                    ...(rPayload.receiptConfig || {}),
                    fields: {
                      ...getEffectiveReceiptConfig(prev.settings).fields,
                      ...(rPayload.receiptConfig?.fields || {}),
                    },
                  },
                },
              }));
            } else if (data.recordType === 'issued_receipts' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              setState((prev) => ({
                ...prev,
                issuedReceipts: data.payload as IssuedReceipt[],
              }));
            } else if (data.recordType === 'print_history' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              setState((prev) => ({
                ...prev,
                printHistory: data.payload as PrintHistoryEntry[],
              }));
            } else if (data.recordType === 'table_sections' && Array.isArray(data.payload)) {
              isRemoteRef.current = true;
              const incoming = (data.payload as string[]).filter((s) => typeof s === 'string' && s.trim());
              if (incoming.length > 0) {
                setState((prev) => ({
                  ...prev,
                  tableSections: Array.from(new Set(incoming)),
                }));
              }
            }
          }
        });
      },
      (err) => {
        console.warn('Cloud sync listener notice:', err.message);
      }
    );

    const auditQ = query(
      collection(db, 'tenants', tenantId, 'auditLogs'),
      where('ownerUid', '==', cloudUser.uid),
      limit(100)
    );
    const unsubAudit = onSnapshot(
      auditQ,
      (snap) => {
        if (!active) return;
        const remoteLogs: AuditLogEntry[] = snap.docs
          .map((d) => {
            const data = d.data() as {
              id?: string;
              actorName?: string;
              actorRole?: string;
              action?: string;
              module?: string;
              details?: string;
              createdAt?: { toDate?: () => Date } | string;
            };
            const createdIso =
              typeof data.createdAt === 'string'
                ? data.createdAt
                : data.createdAt && typeof data.createdAt.toDate === 'function'
                ? data.createdAt.toDate().toISOString()
                : new Date().toISOString();
            return {
              id: data.id || d.id,
              actorName: data.actorName || 'System',
              actorRole: data.actorRole || 'system',
              action: data.action || '',
              module: data.module || 'General',
              details: data.details || '',
              createdAt: createdIso,
            };
          })
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

        if (remoteLogs.length > 0) {
          isRemoteRef.current = true;
          setState((prev) => {
            const byId = new Map<string, AuditLogEntry>();
            for (const item of [...remoteLogs, ...prev.auditLogs]) {
              if (!byId.has(item.id)) byId.set(item.id, item);
            }
            const merged = Array.from(byId.values())
              .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
              .slice(0, 250);
            return { ...prev, auditLogs: merged };
          });
        }
      },
      (err) => {
        console.warn('Cloud audit log listener notice:', err.message);
      }
    );

    return () => {
      active = false;
      unsubRecords();
      unsubAudit();
    };
  }, [authReady, cloudUser]);

  // Apply Dark Mode, Theme Colors, and Arabic RTL direction globally
  useEffect(() => {
    const root = document.documentElement;
    if (state.settings.darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--pos-primary', state.settings.customPrimary || '#2563EB');
    root.style.setProperty('--pos-accent-start', state.settings.customAccentStart || '#7C3AED');
    root.style.setProperty('--pos-accent-end', state.settings.customAccentEnd || '#4F46E5');
    setRuntimeLanguageConfig(state.settings.customTranslations, state.settings.availableLanguages);
    root.dir = isRTL(state.settings.language, state.settings.availableLanguages) ? 'rtl' : 'ltr';
    root.lang = state.settings.language;
  }, [state.settings]);

  // Cross-tab BroadcastChannel real-time sync
  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
    channelRef.current = ch;
    ch.onmessage = (evt: MessageEvent<{ type: string; state: PersistedPOSState }>) => {
      if (evt.data?.type === 'SYNC_STATE' && evt.data.state) {
        isRemoteRef.current = true;
        setState(evt.data.state);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, []);

  // Persist to localStorage & broadcast across open terminal tabs
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Handle storage quota gracefully
    }
    if (isRemoteRef.current) {
      isRemoteRef.current = false;
      return;
    }
    channelRef.current?.postMessage({ type: 'SYNC_STATE', state });
  }, [state]);

  // Debounced cloud mirror of critical operational state when signed in
  useEffect(() => {
    if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
    const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
    const timer = setTimeout(() => {
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'orders_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'orders',
          payload: state.orders.slice(0, 100),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'tables_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'tables',
          payload: state.tables,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    }, 1500);
    return () => clearTimeout(timer);
  }, [cloudSyncActive, cloudUser, state.orders, state.tables]);

  const persistTablesImmediately = useCallback(
    (nextTables: RestaurantTable[], nextOrders?: Order[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'tables_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'tables',
          payload: nextTables,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate table sync failed:', err?.message);
      });
      if (nextOrders) {
        setDoc(
          doc(db, 'tenants', tenantId, 'records', 'orders_bundle'),
          {
            ownerUid: cloudUser.uid,
            recordType: 'orders',
            payload: nextOrders.slice(0, 100),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }
    },
    [cloudSyncActive, cloudUser]
  );

  const persistCustomersImmediately = useCallback(
    (nextCustomers: Customer[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'customers_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'customers',
          payload: nextCustomers,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate customer sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistReceiptSettingsImmediately = useCallback(
    (nextSettings: RestaurantSettings) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'receipt_settings'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'receipt_settings',
          payload: {
            receiptConfig: getEffectiveReceiptConfig(nextSettings),
            restaurantName: nextSettings.restaurantName,
            location: nextSettings.location,
            phone: nextSettings.phone,
            receiptHeader: nextSettings.receiptHeader,
            receiptFooter: nextSettings.receiptFooter,
            logoDataUrl: nextSettings.logoDataUrl || '',
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate receipt settings sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistIssuedReceiptsImmediately = useCallback(
    (nextReceipts: IssuedReceipt[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'issued_receipts'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'issued_receipts',
          payload: nextReceipts.slice(0, 120),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate issued receipts sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistPrintHistoryImmediately = useCallback(
    (nextHistory: PrintHistoryEntry[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'print_history'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'print_history',
          payload: nextHistory.slice(0, 200),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate print history sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const consumeAutoPrint = useCallback(() => {
    setAutoPrintPending(false);
  }, []);

  const recordPrintJob = useCallback(
    (entry: Omit<PrintHistoryEntry, 'id' | 'printedAt'>): PrintHistoryEntry => {
      const record: PrintHistoryEntry = {
        ...entry,
        id: `prt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        printedAt: new Date().toISOString(),
      };
      const prev = stateRef.current;
      const nextHistory = [record, ...(prev.printHistory || [])].slice(0, 250);
      const nextStateSnapshot: PersistedPOSState = {
        ...prev,
        printHistory: nextHistory,
      };
      stateRef.current = nextStateSnapshot;
      setState(nextStateSnapshot);
      persistPrintHistoryImmediately(nextHistory);
      return record;
    },
    [persistPrintHistoryImmediately]
  );

  const addLog = useCallback(
    (action: string, module: string, details: string, actor?: StaffMember | null) => {
      const who = actor || currentStaff;
      const entry: AuditLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        actorName: who?.name ?? 'System',
        actorRole: who?.role ?? 'system',
        action: action.slice(0, 160),
        module: module.slice(0, 60),
        details: details.slice(0, 480),
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        auditLogs: [entry, ...prev.auditLogs].slice(0, 250),
      }));
      if (cloudSyncActive && cloudUser && cloudUser.emailVerified) {
        const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
        setDoc(doc(db, 'tenants', tenantId, 'auditLogs', entry.id), {
          id: entry.id,
          ownerUid: cloudUser.uid,
          actorName: entry.actorName.slice(0, 100),
          actorRole: entry.actorRole.slice(0, 40),
          action: entry.action.slice(0, 160),
          module: entry.module.slice(0, 60),
          details: entry.details.slice(0, 500),
          createdAt: serverTimestamp(),
        }).catch(() => {});
      }
    },
    [cloudSyncActive, cloudUser, currentStaff]
  );

  const pushNotification = useCallback(
    (title: string, body: string, kind: SystemNotification['kind']) => {
      const ntf: SystemNotification = {
        id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        body,
        kind,
        read: false,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => ({
        ...prev,
        notifications: [ntf, ...prev.notifications].slice(0, 60),
      }));
    },
    []
  );

  const openShift = useMemo(
    () => state.shifts.find((s) => s.status === 'open') || null,
    [state.shifts]
  );

  const navigate = useCallback((next: ScreenId) => {
    setScreen(next);
  }, []);

  const loginStaff = useCallback(
    async (staffId: string, pin: string): Promise<ActionResult> => {
      const member = stateRef.current.staff.find((s) => s.id === staffId);
      if (!member || !member.active || !member.permissions.canLogin) {
        return { ok: false, error: 'This employee account is inactive or restricted.' };
      }
      const valid = await verifyPin(pin, member.pinHash);
      if (!valid) {
        return { ok: false, error: 'Incorrect PIN. Please try again.' };
      }
      const now = new Date().toISOString();
      setCurrentStaff({ ...member, online: true, lastActiveAt: now });
      setState((prev) => ({
        ...prev,
        staff: prev.staff.map((s) =>
          s.id === member.id ? { ...s, online: true, lastActiveAt: now } : s
        ),
        terminals: prev.terminals.map((t) =>
          t.type === (member.role === 'kitchen' ? 'kitchen' : member.role === 'barista' ? 'barista' : member.role === 'cashier' ? 'cashier' : 'waiter')
            ? { ...t, staffName: member.name, lastSeenAt: now }
            : t
        ),
      }));
      addLog('Staff Login', 'Auth', `${member.name} (${member.role}) unlocked terminal`, member);
      if (member.role === 'kitchen') setScreen('kitchen_kds');
      else if (member.role === 'barista') setScreen('barista_kds');
      else setScreen('welcome');
      return { ok: true };
    },
    [addLog]
  );

  const logoutStaff = useCallback(() => {
    if (currentStaff) {
      addLog('Staff Logout', 'Auth', `${currentStaff.name} signed out`, currentStaff);
      setState((prev) => ({
        ...prev,
        staff: prev.staff.map((s) =>
          s.id === currentStaff.id ? { ...s, lastActiveAt: new Date().toISOString() } : s
        ),
      }));
    }
    setCurrentStaff(null);
    setSelectedTableId(null);
    setScreen('login');
  }, [addLog, currentStaff]);

  const unlockCentral = useCallback(async (pin: string) => {
    const ok = await verifyPin(pin, stateRef.current.settings.centralPinHash);
    if (ok) {
      setCentralUnlocked(true);
      addLog('Central Station Unlocked', 'Central', 'Management monitoring unlocked');
    }
    return ok;
  }, [addLog]);

  const unlockViewPrint = useCallback(async (pin: string) => {
    const ok = await verifyPin(pin, stateRef.current.settings.viewPrintPinHash);
    if (ok) {
      setViewPrintUnlocked(true);
      addLog('View & Print Terminal Unlocked', 'Terminal', 'Read-only order terminal accessed');
    }
    return ok;
  }, [addLog]);

  const lockSpecialTerminals = useCallback(() => {
    setCentralUnlocked(false);
    setViewPrintUnlocked(false);
  }, []);

  const persistLanguageImmediately = useCallback(
    (nextSettings: RestaurantSettings) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      const safeTenantLang = ['en', 'so', 'ar'].includes(nextSettings.language) ? nextSettings.language : 'en';
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'language_settings'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'language_settings',
          payload: {
            language: nextSettings.language,
            availableLanguages: nextSettings.availableLanguages || DEFAULT_LANGUAGES,
            customTranslations: nextSettings.customTranslations || {},
          },
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate language sync failed:', err?.message);
      });
      setDoc(
        doc(db, 'tenants', tenantId),
        {
          ownerUid: cloudUser.uid,
          restaurantName: nextSettings.restaurantName.slice(0, 120),
          appName: nextSettings.appName.slice(0, 80),
          currency: nextSettings.currency,
          exchangeRate: nextSettings.exchangeRate,
          taxRate: nextSettings.taxRate,
          language: safeTenantLang,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
    },
    [cloudSyncActive, cloudUser]
  );

  const updateSettings = useCallback(
    (patch: Partial<RestaurantSettings>) => {
      const touchesLanguage =
        'language' in patch || 'availableLanguages' in patch || 'customTranslations' in patch;
      if (touchesLanguage && currentStaff?.role !== 'admin') {
        showToast('Only Admin has permission to change system language settings.', 'error');
        return;
      }
      const touchesReceipt =
        'receiptConfig' in patch ||
        'receiptHeader' in patch ||
        'receiptFooter' in patch ||
        'logoDataUrl' in patch ||
        'restaurantName' in patch ||
        'location' in patch ||
        'phone' in patch;
      if ('receiptConfig' in patch && currentStaff?.role !== 'admin') {
        showToast('Only Admin can change the default receipt design or receipt settings.', 'error');
        return;
      }

      const nextSettings: RestaurantSettings = {
        ...stateRef.current.settings,
        ...patch,
      };
      if (touchesLanguage) {
        setRuntimeLanguageConfig(nextSettings.customTranslations, nextSettings.availableLanguages);
      }

      const nextState: PersistedPOSState = {
        ...stateRef.current,
        settings: nextSettings,
      };
      stateRef.current = nextState;
      setState(nextState);

      if (touchesLanguage) {
        persistLanguageImmediately(nextSettings);
        addLog(
          'Updated Language Settings',
          'Languages',
          `Active language: ${nextSettings.language} (${(nextSettings.availableLanguages || DEFAULT_LANGUAGES).length} configured)`
        );
      }
      if (touchesReceipt) {
        persistReceiptSettingsImmediately(nextSettings);
        if ('receiptConfig' in patch) {
          const cfg = getEffectiveReceiptConfig(nextSettings);
          addLog(
            'Updated Receipt Design',
            'Receipts',
            `Default: ${cfg.defaultTemplate} · Paper: ${cfg.paperSize}`
          );
        } else {
          addLog('Updated System Settings', 'Settings', Object.keys(patch).join(', '));
        }
      } else if (!touchesLanguage) {
        addLog('Updated System Settings', 'Settings', Object.keys(patch).join(', '));
      }
    },
    [addLog, currentStaff, persistLanguageImmediately, persistReceiptSettingsImmediately, showToast]
  );

  const updateReceiptConfig = useCallback(
    (patch: Partial<ReceiptConfig>): ActionResult => {
      if (currentStaff?.role !== 'admin') {
        return { ok: false, error: 'Only Admin can change receipt and bill design settings.' };
      }
      const prevCfg = getEffectiveReceiptConfig(stateRef.current.settings);
      const nextCfg: ReceiptConfig = {
        ...prevCfg,
        ...patch,
        fields: {
          ...prevCfg.fields,
          ...(patch.fields || {}),
        },
      };
      updateSettings({ receiptConfig: nextCfg });
      return { ok: true };
    },
    [currentStaff, updateSettings]
  );

  const restoreDefaultReceiptConfig = useCallback((): ActionResult => {
    if (currentStaff?.role !== 'admin') {
      return { ok: false, error: 'Only Admin can restore receipt settings.' };
    }
    updateSettings({
      receiptConfig: { ...DEFAULT_RECEIPT_CONFIG, fields: { ...DEFAULT_RECEIPT_FIELDS } },
    });
    showToast('Receipt settings restored to defaults', 'info');
    return { ok: true };
  }, [currentStaff, showToast, updateSettings]);

  const issueReceipt = useCallback(
    (
      ordersList: Order[],
      options: {
        customer?: Customer | null;
        table?: RestaurantTable | null;
        templateOverride?: ReceiptTemplateId;
        paperSizeOverride?: ReceiptPaperSize;
        openModal?: boolean;
        persistHistory?: boolean;
        billType?: 'preliminary' | 'final';
        autoPrint?: boolean;
      } = {}
    ): IssuedReceipt => {
      const prev = stateRef.current;
      const primary = ordersList[0];
      const isPreliminary = options.billType === 'preliminary';

      // For FINAL receipts only: if a final receipt snapshot already exists for this exact order set
      // and we're not forcing a new one, keep its original design and details!
      const existingFinalSnapshot =
        !isPreliminary && !options.persistHistory && primary
          ? prev.issuedReceipts.find(
              (r) =>
                !r.isPreliminary &&
                r.billType !== 'preliminary' &&
                r.orderIds.length === ordersList.length &&
                ordersList.every((o) => r.orderIds.includes(o.id))
            )
          : undefined;

      if (existingFinalSnapshot && !options.templateOverride) {
        if (options.openModal !== false) setActiveIssuedReceipt(existingFinalSnapshot);
        return existingFinalSnapshot;
      }

      const nextReceiptSeq = prev.receiptSeq || 1;
      const nextBillSeq =
        prev.billSeq ||
        prev.issuedReceipts.filter((r) => r.isPreliminary || r.billType === 'preliminary').length + 1;

      const receiptNumber = isPreliminary
        ? formatBillNumber(nextBillSeq)
        : primary?.receiptNumber || formatReceiptNumber(nextReceiptSeq);
      const transactionId = isPreliminary
        ? `PROV-${Date.now().toString(36).toUpperCase().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
        : primary?.transactionId || generateTransactionId();
      const qrVerifyCode =
        !isPreliminary && primary?.qrVerifyCode
          ? primary.qrVerifyCode
          : generateQrVerifyCode(receiptNumber, transactionId);

      const snapshot = buildIssuedReceiptFromOrders(ordersList, prev.settings, {
        customer:
          options.customer ||
          (primary?.customerId ? prev.customers.find((c) => c.id === primary.customerId) : null),
        table:
          options.table ||
          (primary?.tableId ? prev.tables.find((t) => t.id === primary.tableId) : null),
        cashierName: currentStaff?.name || primary?.cashierName || 'Cashier',
        receiptNumber,
        transactionId,
        templateOverride: options.templateOverride,
        paperSizeOverride: options.paperSizeOverride,
        isPreliminary,
        billType: isPreliminary ? 'preliminary' : 'final',
      });
      snapshot.qrVerifyCode = qrVerifyCode;

      if (options.persistHistory !== false) {
        if (isPreliminary) {
          // IMPORTANT: Preliminary bill printing NEVER modifies order status, paidAmount, or table status!
          // Save as its own distinct history record alongside (never overwriting) final receipts.
          const nextReceipts = [snapshot, ...prev.issuedReceipts].slice(0, 200);
          const nextStateSnapshot: PersistedPOSState = {
            ...prev,
            issuedReceipts: nextReceipts,
            billSeq: nextBillSeq + 1,
          };
          stateRef.current = nextStateSnapshot;
          setState(nextStateSnapshot);
          persistIssuedReceiptsImmediately(nextReceipts);
          addLog(
            'Printed Preliminary Bill',
            'Receipts',
            `${snapshot.receiptNumber} (${snapshot.templateId}) · ${snapshot.tableNumber || snapshot.orderType.toUpperCase()} · Est. $${snapshot.total.toFixed(2)} · PAYMENT PENDING`
          );
        } else {
          const orderIdSet = new Set(ordersList.map((o) => o.id));
          const nextOrders = prev.orders.map((o) =>
            orderIdSet.has(o.id)
              ? {
                  ...o,
                  receiptNumber,
                  transactionId,
                  qrVerifyCode,
                  receiptTemplate: snapshot.templateId,
                  receiptPaperSize: snapshot.paperSize,
                  cashierName: snapshot.cashierName,
                }
              : o
          );
          // Preserve all preliminary bill history entries; only deduplicate identical final receipts
          const filteredPrev = prev.issuedReceipts.filter(
            (r) =>
              Boolean(r.isPreliminary || r.billType === 'preliminary') ||
              !(
                r.orderIds.length === snapshot.orderIds.length &&
                snapshot.orderIds.every((id) => r.orderIds.includes(id))
              )
          );
          const nextReceipts = [snapshot, ...filteredPrev].slice(0, 200);
          const nextStateSnapshot: PersistedPOSState = {
            ...prev,
            orders: nextOrders,
            issuedReceipts: nextReceipts,
            receiptSeq: primary?.receiptNumber ? nextReceiptSeq : nextReceiptSeq + 1,
          };
          stateRef.current = nextStateSnapshot;
          setState(nextStateSnapshot);
          persistIssuedReceiptsImmediately(nextReceipts);
          persistTablesImmediately(prev.tables, nextOrders);
          addLog(
            'Issued Receipt',
            'Receipts',
            `${snapshot.receiptNumber} (${snapshot.templateId}) · $${snapshot.total.toFixed(2)} · ${snapshot.status.toUpperCase()}`
          );
        }
      }

      if (options.openModal !== false) {
        setAutoPrintPending(Boolean(options.autoPrint));
        setActiveIssuedReceipt(snapshot);
      }
      return snapshot;
    },
    [addLog, currentStaff, persistIssuedReceiptsImmediately, persistTablesImmediately]
  );

  const updateSpecialPin = useCallback(
    async (which: 'central' | 'viewPrint', newPin: string) => {
      const hashed = await hashPinAsync(newPin);
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          ...(which === 'central' ? { centralPinHash: hashed } : { viewPrintPinHash: hashed }),
        },
      }));
      addLog('Updated Terminal PIN', 'Security', `Updated ${which} PIN`);
      showToast(`${which === 'central' ? 'Central Station' : 'View & Print'} PIN updated`, 'success');
    },
    [addLog, showToast]
  );

  const upsertStaff = useCallback(
    async (member: Omit<StaffMember, 'pinHash' | 'lastActiveAt'> & { newPin?: string; existingPinHash?: string }) => {
      const pinHash = member.newPin
        ? await hashPinAsync(member.newPin)
        : member.existingPinHash || (await hashPinAsync('2288'));
      const full: StaffMember = {
        id: member.id,
        name: member.name,
        initials: member.initials,
        role: member.role,
        title: member.title,
        pinHash,
        avatarColor: member.avatarColor,
        photoUrl: member.photoUrl,
        active: member.active,
        online: member.online,
        lastActiveAt: new Date().toISOString(),
        permissions: member.permissions,
      };
      setState((prev) => {
        const exists = prev.staff.some((s) => s.id === full.id);
        return {
          ...prev,
          staff: exists ? prev.staff.map((s) => (s.id === full.id ? full : s)) : [...prev.staff, full],
        };
      });
      if (currentStaff?.id === full.id) setCurrentStaff(full);
      addLog('Saved Staff Profile', 'Staff', `${full.name} (${full.role})`);
      showToast(`Saved ${full.name}`, 'success');
    },
    [addLog, currentStaff, showToast]
  );

  const deleteStaff = useCallback(
    (staffId: string) => {
      const target = stateRef.current.staff.find((s) => s.id === staffId);
      setState((prev) => ({
        ...prev,
        staff: prev.staff.filter((s) => s.id !== staffId),
      }));
      if (target) addLog('Deleted Staff', 'Staff', `Removed ${target.name}`);
      showToast('Employee removed', 'info');
    },
    [addLog, showToast]
  );

  const upsertTable = useCallback(
    (table: RestaurantTable): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can add or edit tables.' };
      }
      const trimmedNumber = table.number.trim();
      const trimmedSection = table.section.trim() || 'Indoor';
      if (!trimmedNumber) {
        return { ok: false, error: 'Table number is required.' };
      }
      const duplicate = stateRef.current.tables.find(
        (t) => t.id !== table.id && t.number.toLowerCase() === trimmedNumber.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, error: `Table number "${trimmedNumber}" already exists.` };
      }
      const existingTable = stateRef.current.tables.find((t) => t.id === table.id);
      const normalized: RestaurantTable = {
        ...table,
        number: trimmedNumber,
        name: (table.name || '').trim(),
        section: trimmedSection,
        seats: Math.max(1, Math.min(50, Number(table.seats) || 4)),
        updatedAt: new Date().toISOString(),
      };
      const nextTables = existingTable
        ? stateRef.current.tables.map((t) => (t.id === normalized.id ? normalized : t))
        : [...stateRef.current.tables, normalized];
      // Propagate renamed table number immediately to open orders on Cashier, Kitchen & Waiter screens
      const numberChanged = Boolean(existingTable && existingTable.number !== normalized.number);
      const nextOrders = numberChanged
        ? stateRef.current.orders.map((o) =>
            o.tableId === normalized.id ? { ...o, tableNumber: normalized.number, updatedAt: new Date().toISOString() } : o
          )
        : undefined;
      setState((prev) => ({
        ...prev,
        tables: nextTables,
        orders: nextOrders ?? prev.orders,
      }));
      persistTablesImmediately(nextTables, nextOrders);
      const label = normalized.name ? `${normalized.number} (${normalized.name})` : normalized.number;
      addLog(
        existingTable ? 'Updated Table' : 'Added Table',
        'Tables',
        `${label} · Area: ${normalized.section} · ${normalized.seats} seats · Status: ${normalized.status}${numberChanged && existingTable ? ` (renamed from ${existingTable.number})` : ''}`
      );
      return { ok: true };
    },
    [addLog, currentStaff, persistTablesImmediately]
  );

  const deleteTable = useCallback(
    (tableId: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can delete tables.' };
      }
      const target = stateRef.current.tables.find((x) => x.id === tableId);
      if (!target) {
        return { ok: false, error: 'Table not found.' };
      }
      // Strictly prevent deleting occupied tables or tables with unpaid active orders
      const unpaidOrder = stateRef.current.orders.find(
        (o) =>
          (o.tableId === target.id || o.tableNumber === target.number) &&
          !['paid', 'cancelled', 'refunded'].includes(o.status)
      );
      if (target.status === 'occupied' || unpaidOrder) {
        return {
          ok: false,
          error: unpaidOrder
            ? `Cannot delete ${target.number}: unpaid order ${unpaidOrder.orderNumber} is still open. Complete payment or transfer the order first.`
            : `Cannot delete ${target.number} while it is occupied. Process payment or transfer the table first.`,
        };
      }
      const nextTables = stateRef.current.tables
        .filter((x) => x.id !== tableId)
        .map((x) => ({
          ...x,
          mergedWith: x.mergedWith.filter((m) => m !== target.number),
        }));
      setState((prev) => ({
        ...prev,
        tables: nextTables,
      }));
      persistTablesImmediately(nextTables);
      addLog(
        'Deleted Table',
        'Tables',
        `Removed ${target.number}${target.name ? ` (${target.name})` : ''} from ${target.section}`
      );
      return { ok: true };
    },
    [addLog, currentStaff, persistTablesImmediately]
  );

  const persistSectionsImmediately = useCallback(
    (nextSections: string[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const tenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
      setDoc(
        doc(db, 'tenants', tenantId, 'records', 'table_sections'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'table_sections',
          payload: nextSections,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate table sections sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const addTableSection = useCallback(
    (name: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can add table sections.' };
      }
      const trimmed = name.trim();
      if (!trimmed) return { ok: false, error: 'Section name is required.' };
      if (stateRef.current.tableSections.some((s) => s.toLowerCase() === trimmed.toLowerCase())) {
        return { ok: false, error: `Section "${trimmed}" already exists.` };
      }
      const nextSections = [...stateRef.current.tableSections, trimmed];
      stateRef.current = { ...stateRef.current, tableSections: nextSections };
      setState(stateRef.current);
      persistSectionsImmediately(nextSections);
      addLog('Added Table Section', 'Tables', `Created area "${trimmed}"`);
      return { ok: true };
    },
    [addLog, currentStaff, persistSectionsImmediately]
  );

  const renameTableSection = useCallback(
    (oldName: string, newName: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can rename table sections.' };
      }
      const trimmed = newName.trim();
      if (!trimmed) return { ok: false, error: 'Section name cannot be empty.' };
      if (
        oldName.toLowerCase() !== trimmed.toLowerCase() &&
        stateRef.current.tableSections.some((s) => s.toLowerCase() === trimmed.toLowerCase())
      ) {
        return { ok: false, error: `Section "${trimmed}" already exists.` };
      }
      const now = new Date().toISOString();
      const nextSections = stateRef.current.tableSections.map((s) => (s === oldName ? trimmed : s));
      const nextTables = stateRef.current.tables.map((t) =>
        t.section === oldName ? { ...t, section: trimmed, updatedAt: now } : t
      );
      stateRef.current = { ...stateRef.current, tableSections: nextSections, tables: nextTables };
      setState(stateRef.current);
      persistSectionsImmediately(nextSections);
      persistTablesImmediately(nextTables);
      addLog('Renamed Table Section', 'Tables', `"${oldName}" -> "${trimmed}"`);
      return { ok: true };
    },
    [addLog, currentStaff, persistSectionsImmediately, persistTablesImmediately]
  );

  const deleteTableSection = useCallback(
    (name: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can delete table sections.' };
      }
      const assignedCount = stateRef.current.tables.filter((t) => t.section === name).length;
      if (assignedCount > 0) {
        return {
          ok: false,
          error: `Cannot delete "${name}": ${assignedCount} table(s) still belong to this section. Move or delete them first.`,
        };
      }
      if (stateRef.current.tableSections.length <= 1) {
        return { ok: false, error: 'At least one table section must remain.' };
      }
      const nextSections = stateRef.current.tableSections.filter((s) => s !== name);
      stateRef.current = { ...stateRef.current, tableSections: nextSections };
      setState(stateRef.current);
      persistSectionsImmediately(nextSections);
      addLog('Deleted Table Section', 'Tables', `Removed area "${name}"`);
      return { ok: true };
    },
    [addLog, currentStaff, persistSectionsImmediately]
  );

  const setTableStatus = useCallback(
    (tableId: string, status: TableStatus) => {
      const target = stateRef.current.tables.find((t) => t.id === tableId);
      const nextTables = stateRef.current.tables.map((t) =>
        t.id === tableId
          ? {
              ...t,
              status,
              updatedAt: new Date().toISOString(),
              ...(status === 'available' || status === 'cleaning'
                ? { assignedWaiterId: null, assignedWaiterName: null, currentOrderId: null, openedAt: null }
                : {}),
            }
          : t
      );
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
      addLog('Table Status Changed', 'Tables', `${target?.number || tableId} -> ${status}`);
    },
    [addLog, persistTablesImmediately]
  );

  const assignWaiterToTable = useCallback(
    (tableId: string, waiterId: string | null) => {
      const target = stateRef.current.tables.find((t) => t.id === tableId);
      const waiter = waiterId ? stateRef.current.staff.find((s) => s.id === waiterId) : null;
      const nextTables = stateRef.current.tables.map((t) =>
        t.id === tableId
          ? {
              ...t,
              assignedWaiterId: waiter?.id ?? null,
              assignedWaiterName: waiter?.name ?? null,
              updatedAt: new Date().toISOString(),
            }
          : t
      );
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
      addLog('Assigned Waiter', 'Tables', `${target?.number || tableId} -> ${waiter?.name ?? 'Unassigned'}`);
    },
    [addLog, persistTablesImmediately]
  );

  const transferTable = useCallback(
    (fromTableId: string, toTableId: string): ActionResult => {
      const from = stateRef.current.tables.find((t) => t.id === fromTableId);
      const to = stateRef.current.tables.find((t) => t.id === toTableId);
      if (!from || !to) return { ok: false, error: 'Table not found.' };
      if (to.status === 'occupied') return { ok: false, error: 'Target table is already occupied.' };
      const now = new Date().toISOString();
      const nextTables = stateRef.current.tables.map((t) => {
        if (t.id === toTableId) {
          return {
            ...t,
            status: from.status,
            assignedWaiterId: from.assignedWaiterId,
            assignedWaiterName: from.assignedWaiterName,
            currentOrderId: from.currentOrderId,
            openedAt: from.openedAt,
            mergedWith: [...from.mergedWith],
            updatedAt: now,
          };
        }
        if (t.id === fromTableId) {
          return {
            ...t,
            status: 'cleaning' as TableStatus,
            assignedWaiterId: null,
            assignedWaiterName: null,
            currentOrderId: null,
            openedAt: null,
            mergedWith: [],
            updatedAt: now,
          };
        }
        return t;
      });
      const nextOrders = stateRef.current.orders.map((o) =>
        (o.id === from.currentOrderId ||
          o.tableId === from.id ||
          (from.number && o.tableNumber === from.number)) &&
        !['paid', 'cancelled', 'refunded'].includes(o.status)
          ? { ...o, tableId: to.id, tableNumber: to.number, updatedAt: now }
          : o
      );
      setState((prev) => ({
        ...prev,
        tables: nextTables,
        orders: nextOrders,
      }));
      persistTablesImmediately(nextTables, nextOrders);
      addLog('Transferred Table', 'Tables', `${from.number} -> ${to.number}`);
      showToast(`Transferred ${from.number} to ${to.number}`, 'success');
      return { ok: true };
    },
    [addLog, persistTablesImmediately, showToast]
  );

  const mergeTables = useCallback(
    (primaryTableId: string, mergeTableId: string): ActionResult => {
      if (primaryTableId === mergeTableId) return { ok: false, error: 'Choose a different table to merge.' };
      const primary = stateRef.current.tables.find((t) => t.id === primaryTableId);
      const secondary = stateRef.current.tables.find((t) => t.id === mergeTableId);
      if (!primary || !secondary) return { ok: false, error: 'Table not found.' };
      const now = new Date().toISOString();
      const nextTables = stateRef.current.tables.map((t) => {
        if (t.id === primaryTableId) {
          return {
            ...t,
            mergedWith: Array.from(new Set([...t.mergedWith, secondary.number])),
            seats: t.seats + secondary.seats,
            status: (t.status === 'available' ? 'occupied' : t.status) as TableStatus,
            updatedAt: now,
          };
        }
        if (t.id === mergeTableId) {
          return {
            ...t,
            status: 'occupied' as TableStatus,
            notes: `Merged with ${primary.number}`,
            currentOrderId: primary.currentOrderId,
            updatedAt: now,
          };
        }
        return t;
      });
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
      addLog('Merged Tables', 'Tables', `Merged ${secondary.number} into ${primary.number}`);
      showToast(`Merged ${secondary.number} into ${primary.number}`, 'success');
      return { ok: true };
    },
    [addLog, persistTablesImmediately, showToast]
  );

  const splitTable = useCallback(
    (primaryTableId: string) => {
      const primary = stateRef.current.tables.find((t) => t.id === primaryTableId);
      if (!primary || primary.mergedWith.length === 0) return;
      const mergedNums = primary.mergedWith;
      const now = new Date().toISOString();
      const nextTables = stateRef.current.tables.map((t) => {
        if (t.id === primaryTableId) return { ...t, mergedWith: [], updatedAt: now };
        if (mergedNums.includes(t.number)) {
          return { ...t, status: 'available' as TableStatus, currentOrderId: null, notes: '', updatedAt: now };
        }
        return t;
      });
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
      addLog('Split Tables', 'Tables', `Separated ${mergedNums.join(', ')} from ${primary.number}`);
      showToast('Tables separated', 'info');
    },
    [addLog, persistTablesImmediately, showToast]
  );

  const upsertCategory = useCallback((cat: MenuCategory) => {
    setState((prev) => {
      const exists = prev.categories.some((c) => c.id === cat.id);
      return {
        ...prev,
        categories: exists ? prev.categories.map((c) => (c.id === cat.id ? cat : c)) : [...prev.categories, cat],
      };
    });
    addLog('Saved Menu Category', 'Menu', cat.name);
  }, [addLog]);

  const deleteCategory = useCallback((catId: string) => {
    setState((prev) => ({ ...prev, categories: prev.categories.filter((c) => c.id !== catId) }));
  }, []);

  const upsertMenuItem = useCallback((item: MenuItem) => {
    setState((prev) => {
      const exists = prev.menu.some((m) => m.id === item.id);
      return {
        ...prev,
        menu: exists ? prev.menu.map((m) => (m.id === item.id ? item : m)) : [...prev.menu, item],
      };
    });
    addLog('Saved Menu Item', 'Menu', `${item.name} ($${item.price.toFixed(2)}) -> ${item.station}`);
    showToast(`Saved ${item.name}`, 'success');
  }, [addLog, showToast]);

  const deleteMenuItem = useCallback((itemId: string) => {
    setState((prev) => ({ ...prev, menu: prev.menu.filter((m) => m.id !== itemId) }));
  }, []);

  const createOrder = useCallback(
    (input: CreateOrderInput): ActionResult => {
      if (!currentStaff) return { ok: false, error: 'Please log in first.' };
      if (input.items.length === 0) return { ok: false, error: 'Cart is empty.' };

      // Check idempotency to prevent duplicate orders
      const dup = stateRef.current.orders.find((o) => o.idempotencyKey === input.idempotencyKey);
      if (dup) return { ok: true, order: dup };

      // CRITICAL RULE: Cashier shift must be open!
      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open');
      if (!activeShift) {
        return {
          ok: false,
          error: 'Cashier shift is closed. An authorized cashier must open a shift before orders can be sent to Kitchen or Barista.',
        };
      }

      // CRITICAL RULE: Single assigned waiter lock per table!
      let table: RestaurantTable | undefined;
      if (input.orderType === 'dine-in' && input.tableId) {
        table = stateRef.current.tables.find((t) => t.id === input.tableId);
        if (
          table &&
          table.assignedWaiterId &&
          table.assignedWaiterId !== currentStaff.id &&
          !currentStaff.permissions.canOverrideTableLock &&
          !input.overrideTableLock
        ) {
          return {
            ok: false,
            error: `Table ${table.number} is locked to ${table.assignedWaiterName}. Admin authorization is required to add orders.`,
          };
        }
      }

      const hasKitchen = input.items.some((i) => i.station === 'kitchen');
      const hasBarista = input.items.some((i) => i.station === 'barista');
      const hasBakery = input.items.some((i) => i.station === 'bakery');

      const subtotal = input.items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0);
      const tax = Number(((subtotal * stateRef.current.settings.taxRate) / 100).toFixed(2));
      const discount = Math.max(0, Math.min(subtotal, input.discount || 0));
      const total = Number(Math.max(0, subtotal + tax - discount).toFixed(2));
      const now = new Date().toISOString();
      const seq = stateRef.current.orderSeq;

      const order: Order = {
        id: `ord-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        orderNumber: `ORD-${seq}`,
        idempotencyKey: input.idempotencyKey,
        orderType: input.orderType,
        tableId: table?.id ?? null,
        tableNumber: table?.number ?? null,
        waiterId: currentStaff.id,
        waiterName: currentStaff.name,
        customerId: input.customerId ?? null,
        customerName: input.customerName ?? null,
        deliveryAddress: input.deliveryAddress,
        items: input.items,
        notes: input.notes,
        subtotal: Number(subtotal.toFixed(2)),
        tax,
        discount: Number(discount.toFixed(2)),
        discountReason: input.discountReason,
        total,
        status: 'pending',
        kitchenStatus: hasKitchen ? 'pending' : 'none',
        baristaStatus: hasBarista ? 'pending' : 'none',
        bakeryStatus: hasBakery ? 'pending' : 'none',
        paidAmount: 0,
        shiftId: activeShift.id,
        createdAt: now,
        updatedAt: now,
      };

      const nextOrders = [order, ...stateRef.current.orders];
      const nextTables = table
        ? stateRef.current.tables.map((t) =>
            t.id === table!.id
              ? {
                  ...t,
                  status: 'occupied' as TableStatus,
                  assignedWaiterId: t.assignedWaiterId ?? currentStaff.id,
                  assignedWaiterName: t.assignedWaiterName ?? currentStaff.name,
                  currentOrderId: order.id,
                  openedAt: t.openedAt ?? now,
                  updatedAt: now,
                }
              : t
          )
        : stateRef.current.tables;

      const nextState: PersistedPOSState = {
        ...stateRef.current,
        orderSeq: stateRef.current.orderSeq + 1,
        orders: nextOrders,
        tables: nextTables,
      };

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        return {
          ok: false,
          error: 'Could not save order to terminal storage. Please free storage space and try again.',
        };
      }

      stateRef.current = nextState;
      setState(nextState);
      persistTablesImmediately(nextTables, nextOrders);

      if (stateRef.current.settings.soundAlerts) playChime('order');
      const routes = [hasKitchen && 'Kitchen', hasBarista && 'Barista', hasBakery && 'Bakery'].filter(Boolean).join(' & ');
      pushNotification(
        `New Order ${order.orderNumber}`,
        `${table ? table.number : order.orderType.toUpperCase()} · Routed to ${routes}`,
        'order'
      );
      addLog('Created Order', 'POS', `${order.orderNumber} ($${total.toFixed(2)}) -> ${routes}`);
      showToast(`Order ${order.orderNumber} sent to ${routes}`, 'success');
      return { ok: true, order };
    },
    [addLog, currentStaff, persistTablesImmediately, pushNotification, showToast]
  );

  const appendItemsToOrder = useCallback(
    (orderId: string, items: OrderItem[], note?: string): ActionResult => {
      if (!currentStaff) return { ok: false, error: 'Please log in first.' };
      if (items.length === 0) return { ok: false, error: 'Cart is empty.' };
      const existingOrder = stateRef.current.orders.find((o) => o.id === orderId);
      if (!existingOrder) return { ok: false, error: 'Original order not found.' };
      if (existingOrder.status === 'paid' || existingOrder.status === 'cancelled' || existingOrder.status === 'refunded') {
        return { ok: false, error: 'Order is already closed.' };
      }
      if (!stateRef.current.shifts.some((s) => s.status === 'open')) {
        return {
          ok: false,
          error: 'Cashier shift is closed. An authorized cashier must open a shift before orders can be sent to Kitchen or Barista.',
        };
      }
      const rootOrder = existingOrder.parentOrderId
        ? stateRef.current.orders.find((o) => o.id === existingOrder.parentOrderId) || existingOrder
        : existingOrder;
      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open')!;

      if (
        rootOrder.waiterId !== currentStaff.id &&
        !currentStaff.permissions.canOverrideTableLock
      ) {
        return {
          ok: false,
          error: `Only ${rootOrder.waiterName} or an Admin can add extra orders to ${rootOrder.tableNumber || rootOrder.orderNumber}.`,
        };
      }

      // Always create a SEPARATE high-priority EXTRA ORDER record (never overwrite/duplicate original items)
      const existingExtraCount = stateRef.current.orders.filter(
        (o) =>
          o.parentOrderId === rootOrder.id ||
          (rootOrder.tableId && o.isExtraOrder && o.tableId === rootOrder.tableId && !['paid', 'cancelled', 'refunded'].includes(o.status))
      ).length;
      const extraOrderSeq = existingExtraCount + 1;

      const hasK = items.some((i) => i.station === 'kitchen');
      const hasB = items.some((i) => i.station === 'barista');
      const hasBk = items.some((i) => i.station === 'bakery');
      const subtotal = items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
      const tax = Number(((subtotal * stateRef.current.settings.taxRate) / 100).toFixed(2));
      const total = Number(Math.max(0, subtotal + tax).toFixed(2));
      const now = new Date().toISOString();

      const extraOrder: Order = {
        id: `ord-ex-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        orderNumber: `${rootOrder.orderNumber}-EX${extraOrderSeq}`,
        idempotencyKey: `ex-${rootOrder.id}-${extraOrderSeq}-${Date.now()}`,
        orderType: rootOrder.orderType,
        tableId: rootOrder.tableId,
        tableNumber: rootOrder.tableNumber,
        waiterId: rootOrder.waiterId,
        waiterName: rootOrder.waiterName,
        customerId: rootOrder.customerId ?? null,
        customerName: rootOrder.customerName ?? null,
        deliveryAddress: rootOrder.deliveryAddress,
        items: items.map((it) => ({
          ...it,
          completed: false,
          itemStatus: 'pending' as const,
        })),
        notes: (note || '').trim(),
        subtotal: Number(subtotal.toFixed(2)),
        tax,
        discount: 0,
        total,
        status: 'pending',
        kitchenStatus: hasK ? 'pending' : 'none',
        baristaStatus: hasB ? 'pending' : 'none',
        bakeryStatus: hasBk ? 'pending' : 'none',
        paidAmount: 0,
        shiftId: activeShift.id,
        createdAt: now,
        updatedAt: now,
        isExtraOrder: true,
        priority: 'high',
        parentOrderId: rootOrder.id,
        parentOrderNumber: rootOrder.orderNumber,
        extraOrderSeq,
      };

      const nextOrders = [extraOrder, ...stateRef.current.orders];
      // Preserve table ownership (original waiter) and keep pointing to root order while unpaid
      const nextTables = rootOrder.tableId
        ? stateRef.current.tables.map((t) =>
            t.id === rootOrder.tableId
              ? {
                  ...t,
                  status: 'occupied' as TableStatus,
                  assignedWaiterId: t.assignedWaiterId ?? rootOrder.waiterId,
                  assignedWaiterName: t.assignedWaiterName ?? rootOrder.waiterName,
                  currentOrderId: t.currentOrderId ?? rootOrder.id,
                  openedAt: t.openedAt ?? rootOrder.createdAt,
                  updatedAt: now,
                }
              : t
          )
        : stateRef.current.tables;

      const nextState: PersistedPOSState = {
        ...stateRef.current,
        orders: nextOrders,
        tables: nextTables,
      };

      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        return {
          ok: false,
          error: 'Could not save extra order to terminal storage. Please free storage space and try again.',
        };
      }

      stateRef.current = nextState;
      setState(nextState);
      persistTablesImmediately(nextTables, nextOrders);

      if (stateRef.current.settings.soundAlerts) playChime('order');
      const routes = [hasK && 'Kitchen', hasB && 'Barista', hasBk && 'Bakery'].filter(Boolean).join(' & ');
      pushNotification(
        `HIGH PRIORITY · EXTRA ORDER ${extraOrder.orderNumber}`,
        `${rootOrder.tableNumber || rootOrder.orderType.toUpperCase()} · ${items.length} added item(s) sent to ${routes}`,
        'alert'
      );
      addLog(
        'Created Extra Order (High Priority)',
        'POS',
        `${extraOrder.orderNumber} for ${rootOrder.orderNumber} (${rootOrder.tableNumber || rootOrder.orderType}) · $${total.toFixed(2)} -> ${routes}`
      );
      showToast(`EXTRA ORDER ${extraOrder.orderNumber} sent to ${routes} (High Priority)`, 'success');
      return { ok: true, order: extraOrder };
    },
    [addLog, currentStaff, persistTablesImmediately, pushNotification, showToast]
  );

  const updateOrderItemStatus = useCallback(
    (orderId: string, itemId: string, status: 'pending' | 'in_progress' | 'ready') => {
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const items = o.items.map((it) =>
            it.id === itemId ? { ...it, itemStatus: status, completed: status === 'ready' } : it
          );
          const stationOf = o.items.find((x) => x.id === itemId)?.station;
          let { kitchenStatus, baristaStatus, bakeryStatus } = o;
          if (stationOf) {
            const stItems = items.filter((x) => x.station === stationOf);
            const allReady = stItems.length > 0 && stItems.every((x) => x.itemStatus === 'ready');
            const anyProg = stItems.some((x) => x.itemStatus === 'in_progress' || x.itemStatus === 'ready');
            const nextSt = allReady ? 'ready' : anyProg ? 'in_progress' : 'pending';
            if (stationOf === 'kitchen') kitchenStatus = nextSt;
            if (stationOf === 'barista') baristaStatus = nextSt;
            if (stationOf === 'bakery') bakeryStatus = nextSt;
          }
          const activeStatuses = [kitchenStatus, baristaStatus, bakeryStatus].filter((s) => s !== 'none');
          const overall =
            activeStatuses.length > 0 && activeStatuses.every((s) => s === 'ready' || s === 'completed')
              ? 'ready'
              : activeStatuses.some((s) => s === 'in_progress' || s === 'ready')
              ? 'in_progress'
              : 'pending';
          if (overall === 'ready' && o.status !== 'ready') {
            if (prev.settings.soundAlerts) playChime('ready');
          }
          return {
            ...o,
            items,
            kitchenStatus,
            baristaStatus,
            bakeryStatus,
            status: o.status === 'paid' || o.status === 'cancelled' || o.status === 'refunded' ? o.status : overall,
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
    },
    []
  );

  const updateStationStatus = useCallback(
    (orderId: string, station: Station, status: 'pending' | 'in_progress' | 'ready' | 'completed') => {
      const targetOrder = stateRef.current.orders.find((o) => o.id === orderId);
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) => {
          if (o.id !== orderId) return o;
          const items = o.items.map((it) =>
            it.station === station
              ? {
                  ...it,
                  itemStatus: (status === 'completed' || status === 'ready' ? 'ready' : status) as 'pending' | 'in_progress' | 'ready',
                  completed: status === 'ready' || status === 'completed',
                }
              : it
          );
          const kitchenStatus = station === 'kitchen' ? status : o.kitchenStatus;
          const baristaStatus = station === 'barista' ? status : o.baristaStatus;
          const bakeryStatus = station === 'bakery' ? status : o.bakeryStatus;
          const activeStatuses = [kitchenStatus, baristaStatus, bakeryStatus].filter((s) => s !== 'none');
          const allCompleted = activeStatuses.length > 0 && activeStatuses.every((s) => s === 'completed');
          const allReady = activeStatuses.length > 0 && activeStatuses.every((s) => s === 'ready' || s === 'completed');
          return {
            ...o,
            items,
            kitchenStatus,
            baristaStatus,
            bakeryStatus,
            status:
              o.status === 'paid' || o.status === 'cancelled' || o.status === 'refunded'
                ? o.status
                : allCompleted
                ? 'served'
                : allReady
                ? 'ready'
                : status === 'in_progress'
                ? 'in_progress'
                : o.status,
            updatedAt: new Date().toISOString(),
          };
        }),
      }));
      if (status === 'ready' && targetOrder) {
        if (stateRef.current.settings.soundAlerts) playChime('ready');
        pushNotification(
          `${station.toUpperCase()} Ready`,
          `${targetOrder.orderNumber}${targetOrder.tableNumber ? ` · ${targetOrder.tableNumber}` : ''} ready for pickup.`,
          'ready'
        );
        addLog('Station Ready', station.toUpperCase(), `${targetOrder.orderNumber} marked ready`);
      }
    },
    [addLog, pushNotification]
  );

  const markOrderServed = useCallback(
    (orderId: string) => {
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: 'served',
                kitchenStatus: o.kitchenStatus === 'none' ? 'none' : 'completed',
                baristaStatus: o.baristaStatus === 'none' ? 'none' : 'completed',
                bakeryStatus: o.bakeryStatus === 'none' ? 'none' : 'completed',
                updatedAt: new Date().toISOString(),
              }
            : o
        ),
      }));
      addLog('Order Served', 'Floor', `Order ${orderId} served`);
    },
    [addLog]
  );

  const cancelOrder = useCallback(
    (orderId: string, reason: string): ActionResult => {
      const ord = stateRef.current.orders.find((o) => o.id === orderId);
      if (!ord) return { ok: false, error: 'Order not found.' };
      if (!currentStaff?.permissions.canRefund && currentStaff?.role !== 'admin' && currentStaff?.role !== 'manager') {
        return { ok: false, error: 'Admin or Manager authorization required to cancel orders.' };
      }
      const nextOrders = stateRef.current.orders.map((o) =>
        o.id === orderId ? { ...o, status: 'cancelled' as const, refundReason: reason, updatedAt: new Date().toISOString() } : o
      );
      const remainingOnTable = ord.tableId
        ? nextOrders.filter(
            (o) =>
              (o.tableId === ord.tableId || (ord.tableNumber && o.tableNumber === ord.tableNumber)) &&
              !['paid', 'cancelled', 'refunded'].includes(o.status)
          )
        : [];
      const nextTables = ord.tableId
        ? stateRef.current.tables.map((t) => {
            if (t.id !== ord.tableId) return t;
            if (remainingOnTable.length > 0) {
              const primary = remainingOnTable.find((x) => !x.isExtraOrder) || remainingOnTable[0];
              return { ...t, status: 'occupied' as TableStatus, currentOrderId: primary.id };
            }
            return { ...t, status: 'available' as TableStatus, assignedWaiterId: null, assignedWaiterName: null, currentOrderId: null, openedAt: null };
          })
        : stateRef.current.tables;
      setState((prev) => ({
        ...prev,
        orders: nextOrders,
        tables: nextTables,
      }));
      persistTablesImmediately(nextTables, nextOrders);
      addLog('Cancelled Order', 'POS', `${ord.orderNumber}: ${reason}`);
      return { ok: true };
    },
    [addLog, currentStaff, persistTablesImmediately]
  );

  const refundOrder = useCallback(
    (orderId: string, reason: string): ActionResult => {
      if (!currentStaff?.permissions.canRefund) {
        return { ok: false, error: 'Refund permission required. Ask Admin/Manager to authorize.' };
      }
      const ord = stateRef.current.orders.find((o) => o.id === orderId);
      if (!ord || ord.status !== 'paid') return { ok: false, error: 'Only paid orders can be refunded.' };
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId ? { ...o, status: 'refunded', refundedAt: now, refundReason: reason, updatedAt: now } : o
        ),
        shifts: prev.shifts.map((s) =>
          s.id === ord.shiftId
            ? {
                ...s,
                refundsTotal: Number((s.refundsTotal + ord.paidAmount).toFixed(2)),
                expectedCash:
                  ord.paymentMethod === 'cash'
                    ? Number((s.expectedCash - ord.paidAmount).toFixed(2))
                    : s.expectedCash,
              }
            : s
        ),
      }));
      addLog('Refunded Order', 'Cashier', `${ord.orderNumber} ($${ord.paidAmount.toFixed(2)}): ${reason}`);
      showToast(`Refunded ${ord.orderNumber}`, 'info');
      return { ok: true };
    },
    [addLog, currentStaff, showToast]
  );

  const processPayment = useCallback(
    (input: ProcessPaymentInput): ActionResult => {
      if (!currentStaff?.permissions.canProcessPayments) {
        return { ok: false, error: 'Cashier or Admin payment permission required.' };
      }
      if (processedPaymentKeys.current.has(input.idempotencyKey)) {
        return { ok: false, error: 'Duplicate payment prevented.' };
      }
      const ord = stateRef.current.orders.find((o) => o.id === input.orderId);
      if (!ord) return { ok: false, error: 'Order not found.' };
      if (ord.status === 'paid') return { ok: false, error: 'Order is already paid.' };
      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open');
      if (!activeShift) return { ok: false, error: 'Please open a cashier shift first.' };

      if ((input.discount ?? 0) > 0 && !currentStaff.permissions.canApplyDiscounts) {
        return { ok: false, error: 'Discount permission required.' };
      }

      const appliedDiscount = Math.max(0, input.discount ?? ord.discount);
      const appliedService = Math.max(0, input.serviceCharge ?? ord.serviceCharge ?? 0);
      const appliedDelivery = Math.max(0, input.deliveryFee ?? ord.deliveryFee ?? 0);
      const appliedTip = Math.max(0, input.tip ?? ord.tip ?? 0);
      const finalTotal = Number(
        Math.max(0, ord.subtotal + ord.tax + appliedService + appliedDelivery + appliedTip - appliedDiscount).toFixed(2)
      );
      const newPaidAmount = Number((ord.paidAmount + input.amount).toFixed(2));
      const fullyPaid = newPaidAmount >= finalTotal - 0.01;
      const now = new Date().toISOString();

      // Credit check
      const customerId = input.customerId ?? ord.customerId ?? null;
      const creditPortion =
        input.method === 'credit'
          ? input.amount
          : input.method === 'split'
          ? (input.splitPayments || []).filter((p) => p.method === 'credit').reduce((s, p) => s + p.amount, 0)
          : 0;
      if (creditPortion > 0 && !customerId) {
        return { ok: false, error: 'Select a customer account for credit payments.' };
      }

      processedPaymentKeys.current.add(input.idempotencyKey);

      const methodSums = {
        cash: 0,
        card: 0,
        mobile: 0,
        zaad: 0,
        edahab: 0,
        credit: 0,
      };
      if (input.method === 'split' && input.splitPayments) {
        input.splitPayments.forEach((sp) => {
          methodSums[sp.method] += sp.amount;
        });
      } else if (input.method !== 'split') {
        methodSums[input.method] += input.amount;
      }

      const activeCfg = getEffectiveReceiptConfig(stateRef.current.settings);
      const updatedOrder: Order = {
        ...ord,
        discount: appliedDiscount,
        discountReason: input.discountReason ?? ord.discountReason,
        serviceCharge: appliedService,
        deliveryFee: appliedDelivery,
        tip: appliedTip,
        partySize: input.partySize ?? ord.partySize,
        cashierName: currentStaff.name,
        receiptTemplate: ord.receiptTemplate || activeCfg.defaultTemplate,
        receiptPaperSize: ord.receiptPaperSize || activeCfg.paperSize,
        total: finalTotal,
        paidAmount: newPaidAmount,
        paymentMethod: input.method,
        splitPayments: input.splitPayments,
        customerId,
        status: fullyPaid ? 'paid' : ord.status,
        paidAt: fullyPaid ? now : ord.paidAt,
        kitchenStatus: fullyPaid && ord.kitchenStatus !== 'none' ? 'completed' : ord.kitchenStatus,
        baristaStatus: fullyPaid && ord.baristaStatus !== 'none' ? 'completed' : ord.baristaStatus,
        bakeryStatus: fullyPaid && ord.bakeryStatus !== 'none' ? 'completed' : ord.bakeryStatus,
        shiftId: activeShift.id,
        updatedAt: now,
        inventoryDeducted: fullyPaid ? true : ord.inventoryDeducted,
      };

      const prev = stateRef.current;
      // Deduct recipe ingredients automatically once order is fully paid
      let nextInventory = prev.inventory;
      if (fullyPaid && !ord.inventoryDeducted) {
        const deductions = new Map<string, number>();
        ord.items.forEach((oi) => {
          const mItem = prev.menu.find((m) => m.id === oi.menuItemId);
          mItem?.recipe.forEach((r) => {
            deductions.set(r.ingredientId, (deductions.get(r.ingredientId) || 0) + r.qty * oi.qty);
          });
        });
        if (deductions.size > 0) {
          nextInventory = prev.inventory.map((inv) => {
            const d = deductions.get(inv.id);
            if (!d) return inv;
            return { ...inv, quantity: Math.max(0, Number((inv.quantity - d).toFixed(2))), updatedAt: now };
          });
        }
      }

      const nextOrders = prev.orders.map((o) => (o.id === ord.id ? updatedOrder : o));
      // Only release the table and clear waiter ownership once ALL orders (original + extra orders) on that table are paid
      const remainingUnpaidForTable =
        fullyPaid && ord.tableId
          ? nextOrders.filter(
              (o) =>
                (o.tableId === ord.tableId || (ord.tableNumber && o.tableNumber === ord.tableNumber)) &&
                !['paid', 'cancelled', 'refunded'].includes(o.status)
            )
          : [];
      const nextTables =
        fullyPaid && ord.tableId
          ? prev.tables.map((t) => {
              if (t.id !== ord.tableId) return t;
              if (remainingUnpaidForTable.length > 0) {
                const primary = remainingUnpaidForTable.find((x) => !x.isExtraOrder) || remainingUnpaidForTable[0];
                return {
                  ...t,
                  status: 'occupied' as TableStatus,
                  currentOrderId: primary.id,
                  assignedWaiterId: t.assignedWaiterId ?? primary.waiterId,
                  assignedWaiterName: t.assignedWaiterName ?? primary.waiterName,
                };
              }
              return {
                ...t,
                status: 'cleaning' as TableStatus,
                assignedWaiterId: null,
                assignedWaiterName: null,
                currentOrderId: null,
                openedAt: null,
                updatedAt: now,
              };
            })
          : prev.tables;

      const customerUpdated = Boolean(customerId && (creditPortion > 0 || input.amount > 0));
      const nextCustomers = customerUpdated
        ? prev.customers.map((c) =>
            c.id === customerId
              ? {
                  ...c,
                  balance:
                    creditPortion > 0
                      ? Number((c.balance + creditPortion).toFixed(2))
                      : c.balance,
                  totalSpent: Number((c.totalSpent + input.amount).toFixed(2)),
                  history:
                    creditPortion > 0
                      ? [
                          {
                            id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                            type: 'charge' as const,
                            amount: creditPortion,
                            note: `Order ${ord.orderNumber}`,
                            createdAt: now,
                          },
                          ...c.history,
                        ]
                      : c.history,
                }
              : c
          )
        : prev.customers;

      const nextShifts = prev.shifts.map((s) =>
        s.id === activeShift.id
          ? {
              ...s,
              totalSales: Number((s.totalSales + input.amount).toFixed(2)),
              cashCollections: Number((s.cashCollections + methodSums.cash).toFixed(2)),
              cardCollections: Number((s.cardCollections + methodSums.card).toFixed(2)),
              mobileCollections: Number((s.mobileCollections + methodSums.mobile).toFixed(2)),
              zaadCollections: Number((s.zaadCollections + methodSums.zaad).toFixed(2)),
              edahabCollections: Number((s.edahabCollections + methodSums.edahab).toFixed(2)),
              creditCollections: Number((s.creditCollections + methodSums.credit).toFixed(2)),
              discountsTotal: Number((s.discountsTotal + Math.max(0, appliedDiscount - ord.discount)).toFixed(2)),
              expectedCash: Number((s.expectedCash + methodSums.cash).toFixed(2)),
              orderCount: fullyPaid ? s.orderCount + 1 : s.orderCount,
            }
          : s
      );

      const nextStateSnapshot = {
        ...prev,
        orders: nextOrders,
        inventory: nextInventory,
        tables: nextTables,
        customers: nextCustomers,
        shifts: nextShifts,
      };
      stateRef.current = nextStateSnapshot;
      setState(nextStateSnapshot);

      persistTablesImmediately(nextTables, nextOrders);
      if (customerUpdated) {
        persistCustomersImmediately(nextCustomers);
      }

      addLog(
        fullyPaid ? 'Processed Payment' : 'Partial Payment',
        'Cashier',
        `${ord.orderNumber} · $${input.amount.toFixed(2)} via ${input.method.toUpperCase()}`
      );
      showToast(
        fullyPaid
          ? `Payment complete for ${ord.orderNumber}`
          : `Partial payment $${input.amount.toFixed(2)} recorded`,
        'success'
      );
      return { ok: true, order: updatedOrder };
    },
    [addLog, currentStaff, persistCustomersImmediately, persistTablesImmediately, showToast]
  );

  const openCashierShift = useCallback(
    (openingBalance: number): ActionResult => {
      if (!currentStaff?.permissions.canProcessPayments && currentStaff?.role !== 'admin' && currentStaff?.role !== 'manager') {
        return { ok: false, error: 'Only an authorized Cashier, Manager, or Admin can open a shift.' };
      }
      if (stateRef.current.shifts.some((s) => s.status === 'open')) {
        return { ok: false, error: 'A cashier shift is already open.' };
      }
      const shift: CashierShift = {
        id: `shift-${Date.now()}`,
        cashierId: currentStaff.id,
        cashierName: currentStaff.name,
        status: 'open',
        openedAt: new Date().toISOString(),
        openingBalance: Number(openingBalance.toFixed(2)),
        totalSales: 0,
        cashCollections: 0,
        cardCollections: 0,
        mobileCollections: 0,
        zaadCollections: 0,
        edahabCollections: 0,
        creditCollections: 0,
        refundsTotal: 0,
        discountsTotal: 0,
        expectedCash: Number(openingBalance.toFixed(2)),
        orderCount: 0,
      };
      setState((prev) => ({ ...prev, shifts: [shift, ...prev.shifts] }));
      addLog('Opened Cashier Shift', 'Cashier', `Opening cash $${openingBalance.toFixed(2)}`);
      showToast('Cashier shift opened. Waiters may now send orders.', 'success');
      return { ok: true };
    },
    [addLog, currentStaff, showToast]
  );

  const closeCashierShift = useCallback(
    (actualCash: number): ActionResult => {
      const current = stateRef.current.shifts.find((s) => s.status === 'open');
      if (!current) return { ok: false, error: 'No open cashier shift found.' };
      const diff = Number((actualCash - current.expectedCash).toFixed(2));
      const closed: CashierShift = {
        ...current,
        status: 'closed',
        closedAt: new Date().toISOString(),
        actualCash: Number(actualCash.toFixed(2)),
        cashDifference: diff,
        closingBalance: Number(actualCash.toFixed(2)),
      };
      setState((prev) => ({
        ...prev,
        shifts: prev.shifts.map((s) => (s.id === current.id ? closed : s)),
      }));
      addLog('Closed Cashier Shift', 'Cashier', `Actual $${actualCash.toFixed(2)} · Diff $${diff.toFixed(2)}`);
      showToast('Shift closed and report generated', 'info');
      return { ok: true };
    },
    [addLog, showToast]
  );

  const upsertInventoryItem = useCallback((item: InventoryItem) => {
    setState((prev) => {
      const exists = prev.inventory.some((i) => i.id === item.id);
      return {
        ...prev,
        inventory: exists ? prev.inventory.map((i) => (i.id === item.id ? item : i)) : [...prev.inventory, item],
      };
    });
    addLog('Updated Inventory', 'Inventory', `${item.name} (${item.quantity} ${item.unit})`);
  }, [addLog]);

  const recordWastage = useCallback((ingredientId: string, qty: number, note: string) => {
    const item = stateRef.current.inventory.find((i) => i.id === ingredientId);
    if (!item) return;
    setState((prev) => ({
      ...prev,
      inventory: prev.inventory.map((i) =>
        i.id === ingredientId
          ? {
              ...i,
              quantity: Math.max(0, Number((i.quantity - qty).toFixed(2))),
              wastageTotal: Number((i.wastageTotal + qty).toFixed(2)),
              updatedAt: new Date().toISOString(),
            }
          : i
      ),
    }));
    addLog('Recorded Wastage', 'Inventory', `${qty} ${item.unit} of ${item.name} · ${note}`);
    showToast(`Recorded wastage for ${item.name}`, 'info');
  }, [addLog, showToast]);

  const recordPurchase = useCallback((p: Omit<PurchaseRecord, 'id' | 'createdAt'>) => {
    const rec: PurchaseRecord = { ...p, id: `pur-${Date.now()}`, createdAt: new Date().toISOString() };
    setState((prev) => ({
      ...prev,
      purchases: [rec, ...prev.purchases],
      inventory: prev.inventory.map((i) =>
        i.id === p.ingredientId
          ? { ...i, quantity: Number((i.quantity + p.qty).toFixed(2)), costPerUnit: p.unitCost, updatedAt: rec.createdAt }
          : i
      ),
    }));
    addLog('Recorded Purchase', 'Inventory', `${p.qty}x ${p.ingredientName} ($${p.totalCost.toFixed(2)})`);
    showToast(`Stock updated for ${p.ingredientName}`, 'success');
  }, [addLog, showToast]);

  const upsertSupplier = useCallback((s: Supplier) => {
    setState((prev) => {
      const exists = prev.suppliers.some((x) => x.id === s.id);
      return { ...prev, suppliers: exists ? prev.suppliers.map((x) => (x.id === s.id ? s : x)) : [...prev.suppliers, s] };
    });
  }, []);

  const upsertCustomer = useCallback(
    (c: Customer): ActionResult => {
      const canCreate =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canCreateCustomers);
      const exists = stateRef.current.customers.some((x) => x.id === c.id);
      if (!exists && !canCreate) {
        return { ok: false, error: 'You do not have permission to register new customers. Contact Admin.' };
      }
      const trimmedName = c.name.trim();
      const rawPhone = c.phone.trim();
      const normPhone = rawPhone.replace(/\D/g, '');
      if (!trimmedName) {
        return { ok: false, error: 'Customer full name is required.' };
      }
      if (normPhone.length < 6) {
        return { ok: false, error: 'Enter a valid phone number (at least 6 digits).' };
      }
      const duplicate = stateRef.current.customers.find(
        (x) => x.id !== c.id && x.phone.replace(/\D/g, '') === normPhone
      );
      if (duplicate) {
        return {
          ok: false,
          error: `A customer with phone "${duplicate.phone}" already exists (${duplicate.name}). Select them from the list instead.`,
        };
      }
      const normalized: Customer = {
        ...c,
        name: trimmedName,
        phone: rawPhone,
        customerCode: (c.customerCode || '').trim() || `CUST-${Math.floor(1000 + Math.random() * 9000)}`,
        notes: (c.notes || '').trim(),
      };
      const nextCustomers = exists
        ? stateRef.current.customers.map((x) => (x.id === normalized.id ? normalized : x))
        : [normalized, ...stateRef.current.customers];
      const nextState = { ...stateRef.current, customers: nextCustomers };
      stateRef.current = nextState;
      setState(nextState);
      persistCustomersImmediately(nextCustomers);
      addLog(
        exists ? 'Updated Customer' : 'Created Customer',
        'Customers',
        `${normalized.name} (${normalized.phone}${normalized.customerCode ? ` · ${normalized.customerCode}` : ''})`
      );
      showToast(exists ? `Updated ${normalized.name}` : `Customer ${normalized.name} registered`, 'success');
      return { ok: true, customer: normalized };
    },
    [addLog, currentStaff, persistCustomersImmediately, showToast]
  );

  const recordCustomerPayment = useCallback(
    (customerId: string, amount: number, note: string) => {
      const now = new Date().toISOString();
      const nextCustomers = stateRef.current.customers.map((c) =>
        c.id === customerId
          ? {
              ...c,
              balance: Math.max(0, Number((c.balance - amount).toFixed(2))),
              history: [{ id: `pay-${Date.now()}`, type: 'payment' as const, amount, note, createdAt: now }, ...c.history],
            }
          : c
      );
      setState((prev) => ({ ...prev, customers: nextCustomers }));
      persistCustomersImmediately(nextCustomers);
      addLog('Customer Payment', 'Customers', `Collected $${amount.toFixed(2)} · ${note}`);
      showToast(`Payment $${amount.toFixed(2)} applied to customer account`, 'success');
    },
    [addLog, persistCustomersImmediately, showToast]
  );

  const upsertReservation = useCallback(
    (r: Omit<Reservation, 'id' | 'createdAt'> & { id?: string }): ActionResult => {
      // Prevent conflicting booking for same table, date, and hour
      const conflict = stateRef.current.reservations.find(
        (ex) =>
          ex.id !== r.id &&
          ex.tableId === r.tableId &&
          ex.date === r.date &&
          ex.time === r.time &&
          ex.status === 'confirmed'
      );
      if (conflict) {
        return { ok: false, error: `Table ${r.tableNumber} is already booked on ${r.date} at ${r.time}.` };
      }
      const full: Reservation = {
        ...r,
        id: r.id || `res-${Date.now()}`,
        createdAt: new Date().toISOString(),
      };
      setState((prev) => {
        const exists = prev.reservations.some((x) => x.id === full.id);
        return {
          ...prev,
          reservations: exists ? prev.reservations.map((x) => (x.id === full.id ? full : x)) : [full, ...prev.reservations],
          tables: prev.tables.map((t) =>
            t.id === full.tableId && t.status === 'available'
              ? { ...t, status: 'reserved', notes: `${full.time} · ${full.customerName}` }
              : t
          ),
        };
      });
      addLog('Saved Reservation', 'Reservations', `${full.customerName} · ${full.tableNumber} on ${full.date} ${full.time}`);
      showToast('Reservation confirmed', 'success');
      return { ok: true };
    },
    [addLog, showToast]
  );

  const updateReservationStatus = useCallback((id: string, status: Reservation['status']) => {
    setState((prev) => ({
      ...prev,
      reservations: prev.reservations.map((r) => (r.id === id ? { ...r, status } : r)),
    }));
  }, []);

  const addExpense = useCallback(
    (e: Omit<ExpenseRecord, 'id' | 'createdBy'>) => {
      const rec: ExpenseRecord = {
        ...e,
        id: `exp-${Date.now()}`,
        createdBy: currentStaff?.name || 'Admin',
      };
      setState((prev) => ({ ...prev, expenses: [rec, ...prev.expenses] }));
      addLog('Added Expense', 'Expenses', `${e.category}: $${e.amount.toFixed(2)}`);
      showToast('Expense recorded', 'success');
    },
    [addLog, currentStaff, showToast]
  );

  const deleteExpense = useCallback((id: string) => {
    setState((prev) => ({ ...prev, expenses: prev.expenses.filter((e) => e.id !== id) }));
  }, []);

  const markNotificationRead = useCallback((id: string) => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)),
    }));
  }, []);

  const markAllNotificationsRead = useCallback(() => {
    setState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) => ({ ...n, read: true })),
    }));
  }, []);

  const exportCsvBackup = useCallback(() => {
    const rows = [
      ['OrderNumber', 'Type', 'Table', 'Waiter', 'Subtotal', 'Tax', 'Discount', 'Total', 'Status', 'PaymentMethod', 'CreatedAt'],
      ...stateRef.current.orders.map((o) => [
        o.orderNumber,
        o.orderType,
        o.tableNumber || '',
        o.waiterName,
        o.subtotal.toFixed(2),
        o.tax.toFixed(2),
        o.discount.toFixed(2),
        o.total.toFixed(2),
        o.status,
        o.paymentMethod || '',
        o.createdAt,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `my-restaurant-pos-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Exported CSV report (Excel compatible)', 'success');
  }, [showToast]);

  const value: POSContextValue = {
    state,
    currentStaff,
    screen,
    selectedTableId,
    receiptOrder,
    activeIssuedReceipt,
    autoPrintPending,
    consumeAutoPrint,
    recordPrintJob,
    toast,
    cloudUser,
    authReady,
    cloudSyncActive,
    centralUnlocked,
    viewPrintUnlocked,
    openShift,
    navigate,
    setSelectedTableId,
    setReceiptOrder,
    setActiveIssuedReceipt,
    issueReceipt,
    updateReceiptConfig,
    restoreDefaultReceiptConfig,
    showToast,
    loginStaff,
    logoutStaff,
    unlockCentral,
    unlockViewPrint,
    lockSpecialTerminals,
    updateSettings,
    updateSpecialPin,
    upsertStaff,
    deleteStaff,
    upsertTable,
    deleteTable,
    addTableSection,
    renameTableSection,
    deleteTableSection,
    setTableStatus,
    assignWaiterToTable,
    transferTable,
    mergeTables,
    splitTable,
    upsertCategory,
    deleteCategory,
    upsertMenuItem,
    deleteMenuItem,
    createOrder,
    appendItemsToOrder,
    updateOrderItemStatus,
    updateStationStatus,
    markOrderServed,
    cancelOrder,
    refundOrder,
    processPayment,
    openCashierShift,
    closeCashierShift,
    upsertInventoryItem,
    recordWastage,
    recordPurchase,
    upsertSupplier,
    upsertCustomer,
    recordCustomerPayment,
    upsertReservation,
    updateReservationStatus,
    addExpense,
    deleteExpense,
    markNotificationRead,
    markAllNotificationsRead,
    exportCsvBackup,
  };

  return <POSContext.Provider value={value}>{children}</POSContext.Provider>;
};

export function usePOS(): POSContextValue {
  const ctx = useContext(POSContext);
  if (!ctx) throw new Error('usePOS must be used inside POSProvider');
  return ctx;
}
