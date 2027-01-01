import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import {
  applyBuildUpdateAndReload,
  BuildManifest,
  CacheHealthInfo,
  canSafelyAutoRefresh,
  fetchRemoteBuildManifest,
  getClientBuildInfo,
  inspectCacheAndSWHealth,
  isCheckoutModalOpen,
  isNewerBuildAvailable,
  purgeOutdatedAppCaches,
} from '../lib/liveUpdateClient';
import {
  ActiveTerminal,
  AIBuilderMessage,
  AIBuilderProposal,
  AppUpdateEntry,
  AppVersionSnapshot,
  AuditLogEntry,
  CashierShift,
  CreditPaymentMethod,
  CustomDashboardModule,
  Customer,
  CustomerCreditEntry,
  DEFAULT_LANGUAGES,
  DEFAULT_RECEIPT_CONFIG,
  DEFAULT_RECEIPT_FIELDS,
  DEFAULT_TABLE_SECTIONS,
  DeploymentRecord,
  ExpenseRecord,
  InventoryItem,
  IssuedReceipt,
  LanguageOption,
  MediaAsset,
  MenuCategory,
  MenuItem,
  NavigationOverrides,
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
  TableDraftCart,
  TableLayoutConfig,
  TableLayoutTemplate,
  TableStatus,
} from '../types/pos';
import {
  ADMIN_TAB_STORAGE_KEY,
  AppSharingConfig,
  getSystemLinkById,
  isSystemLinkActive,
  normalizeAppSharingConfig,
  PENDING_LINK_STORAGE_KEY,
} from '../lib/appSharing';
import {
  ConnectedDeviceRecord,
  detectDeviceInfo,
} from '../lib/deviceRegistry';
import {
  applyTemplateToTables,
  buildLayoutTemplate,
  DEFAULT_TABLE_LAYOUT_CONFIG,
  ensure99Tables,
  normalizeTableLayoutConfig,
} from '../lib/tableDesign';
import {
  mergeSharedState,
  SHARED_WORKSPACE_ID,
  type SharedPOSStatePayload,
} from '../lib/sharedSync';
import {
  buildIssuedReceiptFromOrders,
  formatBillNumber,
  formatReceiptNumber,
  generateQrVerifyCode,
  generateTransactionId,
  getEffectiveReceiptConfig,
} from '../lib/receiptBuilder';
import {
  canCollectCreditPayments,
  mergeCustomerRecords,
  roundMoney,
} from '../lib/creditReports';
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
import {
  clearDraftCart,
  clearSession,
  createSessionId,
  fitArrayToFirestoreSize,
  loadPaymentKeys,
  loadSession,
  loadSyncMeta,
  mergeByIdUpdatedAt,
  parseTimestampMs,
  resolveRestoredSession,
  safeStorageWrite,
  savePaymentKeys,
  saveSession,
  saveSyncMeta,
  shouldApplyRemoteBundle,
  STATE_STORAGE_KEY,
  SyncMeta,
} from '../lib/persistence';
import {
  chunkString,
  deleteMediaDataLocal,
  getMediaDataLocal,
  reassembleChunks,
  saveMediaDataLocal,
} from '../lib/mediaStorage';
import {
  applyProposalChanges,
  createVersionSnapshot,
  DEFAULT_APP_VERSION,
  rollbackToSnapshot,
} from '../lib/aiBuilder';
import {
  BusinessRulesConfig,
  calculateOrderTotals,
  DEFAULT_BUSINESS_RULES,
  normalizeBusinessRules,
  validateBusinessRulesPatch,
  validateDiscountAgainstRules,
} from '../lib/businessRules';

const STORAGE_KEY = STATE_STORAGE_KEY;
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
  tableLayoutConfig: TableLayoutConfig;
  tableTemplates: TableLayoutTemplate[];
  tableDrafts: Record<string, TableDraftCart>;
  mediaAssets: MediaAsset[];
  appVersion: string;
  customModules: CustomDashboardModule[];
  navigationOverrides: NavigationOverrides;
  aiHistory: AIBuilderMessage[];
  appVersions: AppVersionSnapshot[];
  businessRules: BusinessRulesConfig;
  deployments: DeploymentRecord[];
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
    tableLayoutConfig: { ...DEFAULT_TABLE_LAYOUT_CONFIG },
    tableTemplates: [],
    tableDrafts: {},
    mediaAssets: [],
    appVersion: DEFAULT_APP_VERSION,
    customModules: [],
    navigationOverrides: {},
    aiHistory: [],
    appVersions: [],
    businessRules: { ...DEFAULT_BUSINESS_RULES },
    deployments: [],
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
      businessRules: normalizeBusinessRules(parsed.businessRules),
      deployments: Array.isArray(parsed.deployments) ? parsed.deployments.slice(0, 40) : [],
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
      tableLayoutConfig: normalizeTableLayoutConfig(parsed.tableLayoutConfig),
      tableTemplates: Array.isArray(parsed.tableTemplates) ? parsed.tableTemplates.slice(0, 30) : [],
      tableDrafts:
        parsed.tableDrafts && typeof parsed.tableDrafts === 'object'
          ? (parsed.tableDrafts as Record<string, TableDraftCart>)
          : {},
      tables: (() => {
        const rawTables = Array.isArray(parsed.tables) ? parsed.tables : base.tables;
        if (mergedSettings.tables99Initialized || rawTables.length >= 99) return rawTables;
        mergedSettings.tables99Initialized = true;
        return ensure99Tables(rawTables);
      })(),
      mediaAssets: Array.isArray(parsed.mediaAssets) ? parsed.mediaAssets : [],
      appVersion: typeof parsed.appVersion === 'string' && parsed.appVersion.trim() ? parsed.appVersion : DEFAULT_APP_VERSION,
      customModules: Array.isArray(parsed.customModules) ? parsed.customModules : [],
      navigationOverrides:
        parsed.navigationOverrides && typeof parsed.navigationOverrides === 'object'
          ? parsed.navigationOverrides
          : {},
      aiHistory: Array.isArray(parsed.aiHistory) ? parsed.aiHistory.slice(-80) : [],
      appVersions: Array.isArray(parsed.appVersions) ? parsed.appVersions.slice(0, 30) : [],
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
  connectedTerminalsCount: number;
  connectedDevicesCount: number;
  connectedDevicesList: ConnectedDeviceRecord[];
  currentDeviceId: string;
  refreshDevices: () => Promise<void>;
  setDeviceBlocked: (deviceId: string, revoked: boolean) => Promise<boolean>;
  sharedWorkspaceId: string;
  sharedRevision: number;
  sharedSyncMode: 'cloud+live' | 'live-hub' | 'offline';
  realtimeStatus: 'online' | 'syncing' | 'offline';
  lastSyncedAt: string | null;
  logoMeta: {
    logoUrl: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    originalName: string;
    updatedAt: string;
    updatedBy?: string;
    removedAt?: string;
    maxLogoSizeMb: number;
  };
  uploadPermanentLogo: (
    file: File,
    onProgress?: (percent: number) => void
  ) => Promise<{ ok: boolean; error?: string; logoUrl?: string }>;
  removePermanentLogo: () => Promise<{ ok: boolean; error?: string }>;
  updateLogoStorageLimit: (maxMb: number) => Promise<{ ok: boolean; error?: string }>;
  liveUpdateBanner: { version: string; summary: string; at: string; isBuildUpdate?: boolean; buildId?: string } | null;
  dismissLiveUpdateBanner: () => void;
  liveUpdateStatus: {
    clientBuildId: string;
    clientBuiltAt: string;
    clientVersion: string;
    remoteManifest: BuildManifest | null;
    updateAvailable: boolean;
    checkState: 'idle' | 'checking' | 'up_to_date' | 'update_available' | 'error';
    lastCheckedAt: string | null;
    lastError: string | null;
    cacheHealth: CacheHealthInfo;
  };
  checkForLiveUpdates: () => Promise<void>;
  applyPendingBuildUpdate: (force?: boolean) => Promise<void>;
  broadcastCacheRefreshAllDevices: () => Promise<{ ok: boolean; error?: string; connectedTerminals?: number }>;
  restoreLastWorkingServerRelease: (reason?: string) => Promise<{ ok: boolean; error?: string; version?: string }>;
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
  updateTableLayoutConfig: (patch: Partial<TableLayoutConfig>) => ActionResult;
  saveTableLayoutTemplate: (name: string) => ActionResult;
  applyTableLayoutTemplate: (templateId: string) => ActionResult;
  deleteTableLayoutTemplate: (templateId: string) => ActionResult;
  updateTablePositionAndSize: (
    tableId: string,
    geom: { x?: number; y?: number; width?: number; height?: number; rotation?: number }
  ) => void;
  setTableStatus: (tableId: string, status: TableStatus) => void;
  assignWaiterToTable: (tableId: string, waiterId: string | null) => void;
  transferTable: (fromTableId: string, toTableId: string) => ActionResult;
  mergeTables: (primaryTableId: string, mergeTableId: string) => ActionResult;
  splitTable: (primaryTableId: string) => void;
  toggleTableDisabled: (tableId: string, disabled: boolean) => ActionResult;
  saveTableDraftCart: (tableId: string, draft: Omit<TableDraftCart, 'tableId' | 'updatedAt'>) => void;
  clearTableDraftCart: (tableId: string) => void;
  ensureAll99Tables: () => ActionResult;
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
  recordCustomerPayment: (
    customerId: string,
    amount: number,
    note: string,
    options?: { method?: CreditPaymentMethod; idempotencyKey?: string }
  ) => ActionResult;
  upsertReservation: (r: Omit<Reservation, 'id' | 'createdAt'> & { id?: string }) => ActionResult;
  updateReservationStatus: (id: string, status: Reservation['status']) => void;
  addExpense: (e: Omit<ExpenseRecord, 'id' | 'createdBy'>) => void;
  deleteExpense: (id: string) => void;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  exportCsvBackup: () => void;
  upsertMediaAsset: (
    asset: MediaAsset,
    fullDataUrl: string,
    onProgress?: (pct: number) => void
  ) => Promise<ActionResult>;
  deleteMediaAsset: (assetId: string) => Promise<ActionResult>;
  resolveMediaAssetUrl: (assetId: string) => Promise<string | null>;
  applyLogoFromMedia: (asset: MediaAsset) => ActionResult;
  assignMediaToMenuItem: (asset: MediaAsset, menuItemId: string) => ActionResult;
  assignMediaToCategory: (asset: MediaAsset, categoryId: string) => ActionResult;
  addAIHistoryMessage: (message: AIBuilderMessage) => void;
  applyAIProposal: (
    proposal: AIBuilderProposal,
    options?: { messageId?: string; financialAuthorized?: boolean }
  ) => ActionResult;
  deployAIProposalLive: (
    proposal: AIBuilderProposal,
    options?: {
      messageId?: string;
      financialAuthorized?: boolean;
      onStatusChange?: (deployment: DeploymentRecord) => void;
    }
  ) => Promise<{ ok: boolean; error?: string; deployment?: DeploymentRecord }>;
  rejectAIProposal: (messageId: string, proposalId: string) => void;
  createManualBackup: (label: string, summary?: string) => ActionResult;
  rollbackAppVersion: (versionId: string) => ActionResult;
  publishAppUpdate: (update: AppUpdateEntry) => ActionResult;
}

const POSContext = createContext<POSContextValue | null>(null);

export const POSProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bootstrap] = useState(() => {
    const initial = loadInitialState();
    const validTableIds = new Set(initial.tables.map((t) => t.id));
    const restored = resolveRestoredSession(loadSession(), initial.staff, validTableIds);
    return { initial, restored };
  });

  const [state, setStateRaw] = useState<PersistedPOSState>(bootstrap.initial);
  const [currentStaff, setCurrentStaff] = useState<StaffMember | null>(bootstrap.restored.staff);
  const [screen, setScreen] = useState<ScreenId>(bootstrap.restored.screen);
  const [selectedTableId, setSelectedTableIdRaw] = useState<string | null>(bootstrap.restored.selectedTableId);
  const [receiptOrder, setReceiptOrder] = useState<Order | null>(null);
  const [activeIssuedReceipt, setActiveIssuedReceipt] = useState<IssuedReceipt | null>(null);
  const [autoPrintPending, setAutoPrintPending] = useState(false);
  const [toast, setToast] = useState<{ id: number; message: string; kind: 'info' | 'success' | 'error' } | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudSyncActive, setCloudSyncActive] = useState(false);
  const [centralUnlocked, setCentralUnlocked] = useState(bootstrap.restored.centralUnlocked);
  const [viewPrintUnlocked, setViewPrintUnlocked] = useState(bootstrap.restored.viewPrintUnlocked);
  const [localSyncTick, setLocalSyncTick] = useState(0);
  const [connectedTerminalsCount, setConnectedTerminalsCount] = useState(1);
  const [connectedDevicesCount, setConnectedDevicesCount] = useState(1);
  const [connectedDevicesList, setConnectedDevicesList] = useState<ConnectedDeviceRecord[]>([]);
  const [sharedRevision, setSharedRevision] = useState(0);
  const [sharedHubConnected, setSharedHubConnected] = useState(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'online' | 'syncing' | 'offline'>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'syncing'
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [logoMeta, setLogoMeta] = useState<{
    logoUrl: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    originalName: string;
    updatedAt: string;
    updatedBy?: string;
    removedAt?: string;
    maxLogoSizeMb: number;
  }>({
    logoUrl: bootstrap.initial.settings.logoDataUrl || '',
    fileName: bootstrap.initial.settings.logoStoragePath || '',
    mimeType: bootstrap.initial.settings.logoMimeType || '',
    sizeBytes: bootstrap.initial.settings.logoSizeBytes || 0,
    originalName: bootstrap.initial.settings.logoOriginalName || '',
    updatedAt: bootstrap.initial.settings.logoUpdatedAt || '',
    removedAt: bootstrap.initial.settings.logoRemovedAt,
    maxLogoSizeMb: bootstrap.initial.settings.maxLogoSizeMb || 25,
  });
  const [liveUpdateBanner, setLiveUpdateBanner] = useState<{
    version: string;
    summary: string;
    at: string;
    isBuildUpdate?: boolean;
    buildId?: string;
  } | null>(null);
  const dismissLiveUpdateBanner = useCallback(() => setLiveUpdateBanner(null), []);
  const clientBuildRef = useRef(getClientBuildInfo());
  const [liveUpdateStatus, setLiveUpdateStatus] = useState<{
    clientBuildId: string;
    clientBuiltAt: string;
    clientVersion: string;
    remoteManifest: BuildManifest | null;
    updateAvailable: boolean;
    checkState: 'idle' | 'checking' | 'up_to_date' | 'update_available' | 'error';
    lastCheckedAt: string | null;
    lastError: string | null;
    cacheHealth: CacheHealthInfo;
  }>({
    clientBuildId: clientBuildRef.current.buildId,
    clientBuiltAt: clientBuildRef.current.builtAt,
    clientVersion: clientBuildRef.current.version,
    remoteManifest: null,
    updateAvailable: false,
    checkState: 'idle',
    lastCheckedAt: null,
    lastError: null,
    cacheHealth: { supported: false, cacheNames: [], cacheCount: 0, swStatus: 'unsupported' },
  });

  const deviceIdRef = useRef<string>('');
  if (!deviceIdRef.current) {
    try {
      const existing = localStorage.getItem('my_restaurant_pos_device_id');
      if (existing) {
        deviceIdRef.current = existing;
      } else {
        const created = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
        localStorage.setItem('my_restaurant_pos_device_id', created);
        deviceIdRef.current = created;
      }
    } catch {
      deviceIdRef.current = `dev-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
  }
  const sharedHubHydratedRef = useRef(false);
  const sharedHubRevisionRef = useRef(0);
  const sharedHubPushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allowDeletesForKeysRef = useRef<Set<string>>(new Set());

  const channelRef = useRef<BroadcastChannel | null>(null);
  const processedPaymentKeys = useRef<Set<string>>(new Set(loadPaymentKeys()));
  const syncMetaRef = useRef<SyncMeta>(loadSyncMeta());
  const sessionMetaRef = useRef<{ sessionId: string | null; loggedInAt: string | null }>({
    sessionId: bootstrap.restored.sessionId,
    loggedInAt: bootstrap.restored.loggedInAt,
  });
  const stateRef = useRef(state);
  const committedStateRef = useRef(state);
  const currentStaffRef = useRef(currentStaff);
  const screenRef = useRef(screen);
  const selectedTableIdRef = useRef(selectedTableId);
  const centralUnlockedRef = useRef(centralUnlocked);
  const viewPrintUnlockedRef = useRef(viewPrintUnlocked);
  stateRef.current = state;
  currentStaffRef.current = currentStaff;
  screenRef.current = screen;
  selectedTableIdRef.current = selectedTableId;
  centralUnlockedRef.current = centralUnlocked;
  viewPrintUnlockedRef.current = viewPrintUnlocked;

  const persistSessionNow = useCallback(
    (overrides?: {
      staff?: StaffMember | null;
      screen?: ScreenId;
      selectedTableId?: string | null;
      centralUnlocked?: boolean;
      viewPrintUnlocked?: boolean;
    }) => {
      const nextStaff = overrides && 'staff' in overrides ? overrides.staff! : currentStaffRef.current;
      const nextScreen = overrides?.screen ?? screenRef.current;
      const nextTableId =
        overrides && 'selectedTableId' in overrides ? overrides.selectedTableId! : selectedTableIdRef.current;
      const nextCentral = overrides?.centralUnlocked ?? centralUnlockedRef.current;
      const nextViewPrint = overrides?.viewPrintUnlocked ?? viewPrintUnlockedRef.current;

      if (!nextStaff && !nextCentral && !nextViewPrint) {
        sessionMetaRef.current = { sessionId: null, loggedInAt: null };
        clearSession();
        return;
      }

      const sessionId = sessionMetaRef.current.sessionId || createSessionId();
      const loggedInAt = sessionMetaRef.current.loggedInAt || new Date().toISOString();
      sessionMetaRef.current = { sessionId, loggedInAt };
      saveSession({
        sessionId,
        staffId: nextStaff?.id ?? null,
        staffName: nextStaff?.name ?? null,
        staffRole: nextStaff?.role ?? null,
        screen: nextScreen,
        selectedTableId: nextTableId,
        centralUnlocked: nextCentral,
        viewPrintUnlocked: nextViewPrint,
        loggedInAt,
        lastActiveAt: new Date().toISOString(),
      });
    },
    []
  );

  const markBundlesDirty = useCallback((bundleKeys: string[]) => {
    if (bundleKeys.length === 0) return;
    const nowMs = Date.now();
    const meta = syncMetaRef.current;
    const nextUpdatedAt = { ...meta.bundleUpdatedAt };
    const nextDirty = new Set(meta.dirtyBundles);
    for (const k of bundleKeys) {
      nextUpdatedAt[k] = nowMs;
      nextDirty.add(k);
    }
    syncMetaRef.current = {
      bundleUpdatedAt: nextUpdatedAt,
      dirtyBundles: Array.from(nextDirty),
    };
    saveSyncMeta(syncMetaRef.current);
  }, []);

  const detectChangedBundles = useCallback((prev: PersistedPOSState, next: PersistedPOSState): string[] => {
    const changed: string[] = [];
    if (prev.orders !== next.orders) changed.push('orders_bundle');
    if (prev.tables !== next.tables) changed.push('tables_bundle');
    if (prev.shifts !== next.shifts) changed.push('shifts_bundle');
    if (prev.expenses !== next.expenses) changed.push('expenses_bundle');
    if (prev.purchases !== next.purchases) changed.push('purchases_bundle');
    if (prev.inventory !== next.inventory) changed.push('inventory_bundle');
    if (prev.suppliers !== next.suppliers) changed.push('suppliers_bundle');
    if (prev.customers !== next.customers) changed.push('customers_bundle');
    if (prev.reservations !== next.reservations) changed.push('reservations_bundle');
    if (prev.menu !== next.menu) changed.push('menu_bundle');
    if (prev.categories !== next.categories) changed.push('categories_bundle');
    if (prev.staff !== next.staff) changed.push('staff_bundle');
    if (prev.tableSections !== next.tableSections) changed.push('table_sections');
    if (prev.tableLayoutConfig !== next.tableLayoutConfig || prev.tableTemplates !== next.tableTemplates) {
      changed.push('table_layout_bundle');
    }
    if (prev.issuedReceipts !== next.issuedReceipts) changed.push('issued_receipts');
    if (prev.printHistory !== next.printHistory) changed.push('print_history');
    if (prev.auditLogs !== next.auditLogs) changed.push('audit_logs_bundle');
    if (prev.mediaAssets !== next.mediaAssets) changed.push('media_library');
    if (
      prev.appVersion !== next.appVersion ||
      prev.customModules !== next.customModules ||
      prev.navigationOverrides !== next.navigationOverrides ||
      prev.appVersions !== next.appVersions ||
      prev.businessRules !== next.businessRules ||
      prev.deployments !== next.deployments
    ) {
      changed.push('app_builder_bundle');
    }
    if (
      prev.orderSeq !== next.orderSeq ||
      prev.receiptSeq !== next.receiptSeq ||
      prev.billSeq !== next.billSeq
    ) {
      changed.push('counters_bundle');
    }
    return changed;
  }, []);

  const applyRemoteState = useCallback((updater: React.SetStateAction<PersistedPOSState>) => {
    const prev = stateRef.current;
    const next = typeof updater === 'function' ? (updater as (p: PersistedPOSState) => PersistedPOSState)(prev) : updater;
    stateRef.current = next;
    committedStateRef.current = next;
    safeStorageWrite(STORAGE_KEY, next);
    setStateRaw(next);
  }, []);

  const setState = useCallback(
    (updater: React.SetStateAction<PersistedPOSState>) => {
      const prevCommitted = committedStateRef.current;
      const base = stateRef.current;
      const next =
        typeof updater === 'function'
          ? (updater as (p: PersistedPOSState) => PersistedPOSState)(base)
          : updater;
      if (next === prevCommitted) return;
      stateRef.current = next;
      committedStateRef.current = next;
      safeStorageWrite(STORAGE_KEY, next);
      const changed = detectChangedBundles(prevCommitted, next);
      if (changed.length > 0) {
        markBundlesDirty(changed);
        setLocalSyncTick((t) => t + 1);
      }
      setStateRaw(next);
      channelRef.current?.postMessage({ type: 'SYNC_STATE', state: next });
    },
    [detectChangedBundles, markBundlesDirty]
  );

  const setSelectedTableId = useCallback(
    (id: string | null) => {
      selectedTableIdRef.current = id;
      setSelectedTableIdRaw(id);
      persistSessionNow({ selectedTableId: id });
    },
    [persistSessionNow]
  );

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

  // Real-time Firestore listener on the ONE canonical shared workspace (/workspaces/main)
  useEffect(() => {
    if (!authReady || !cloudUser || !cloudUser.emailVerified) {
      setCloudSyncActive(false);
      return;
    }
    const workspaceId = SHARED_WORKSPACE_ID;
    const workspaceDocRef = doc(db, 'workspaces', workspaceId);
    let active = true;

    const pushInitialIfMissing = async () => {
      try {
        const existingSnap = await getDoc(workspaceDocRef);
        if (!existingSnap.exists()) {
          // One-time safe check: seed from current state (or legacy tenant if available)
          let seedSettings = stateRef.current.settings;
          try {
            const legacyTenantId = `t_${cloudUser.uid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48)}`;
            const legacySnap = await getDoc(doc(db, 'tenants', legacyTenantId));
            if (legacySnap.exists()) {
              const ld = legacySnap.data() as Partial<RestaurantSettings>;
              seedSettings = { ...seedSettings, ...ld };
            }
          } catch {
            // Legacy tenant may not exist
          }
          await setDoc(
            workspaceDocRef,
            {
              ownerUid: cloudUser.uid,
              restaurantName: seedSettings.restaurantName.slice(0, 120),
              appName: seedSettings.appName.slice(0, 80),
              location: seedSettings.location.slice(0, 160),
              phone: seedSettings.phone.slice(0, 40),
              currency: seedSettings.currency,
              exchangeRate: seedSettings.exchangeRate,
              taxRate: seedSettings.taxRate,
              language: ['en', 'so', 'ar'].includes(seedSettings.language) ? seedSettings.language : 'en',
              themeId: seedSettings.themeId,
              darkMode: seedSettings.darkMode,
              receiptHeader: seedSettings.receiptHeader.slice(0, 240),
              receiptFooter: seedSettings.receiptFooter.slice(0, 240),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        }
        if (active) setCloudSyncActive(true);
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `workspaces/${workspaceId}`);
        } catch {
          // Handled safely without breaking terminal
        }
      }
    };

    pushInitialIfMissing();

    const recordsQ = query(collection(db, 'workspaces', workspaceId, 'records'), limit(50));
    const unsubRecords = onSnapshot(
      recordsQ,
      (snap) => {
        if (!active) return;
        snap.docChanges().forEach((change) => {
          if (change.type !== 'added' && change.type !== 'modified') return;
          const docId = change.doc.id;
          const data = change.doc.data() as {
            recordType?: string;
            payload?: unknown;
            clientUpdatedAt?: number;
            updatedAt?: unknown;
          };
          const remoteTs =
            typeof data.clientUpdatedAt === 'number' && data.clientUpdatedAt > 0
              ? data.clientUpdatedAt
              : parseTimestampMs(data.updatedAt);

          const shouldReplace = shouldApplyRemoteBundle(docId, remoteTs, syncMetaRef.current);
          const markSyncedTs = () => {
            if (remoteTs <= (syncMetaRef.current.bundleUpdatedAt[docId] || 0)) return;
            syncMetaRef.current = {
              bundleUpdatedAt: { ...syncMetaRef.current.bundleUpdatedAt, [docId]: remoteTs },
              dirtyBundles: shouldReplace
                ? syncMetaRef.current.dirtyBundles.filter((b) => b !== docId)
                : syncMetaRef.current.dirtyBundles,
            };
            saveSyncMeta(syncMetaRef.current);
          };

          if (data.recordType === 'orders' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              orders: mergeByIdUpdatedAt(
                prev.orders,
                data.payload as Order[],
                (o) => o.id,
                (o) => o.updatedAt || o.createdAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'tables' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              tables: shouldReplace
                ? (data.payload as RestaurantTable[])
                : mergeByIdUpdatedAt(
                    prev.tables,
                    data.payload as RestaurantTable[],
                    (t) => t.id,
                    (t) => t.updatedAt
                  ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'shifts' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              shifts: mergeByIdUpdatedAt(
                prev.shifts,
                data.payload as CashierShift[],
                (s) => s.id,
                (s) => s.closedAt || s.openedAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'expenses' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              expenses: mergeByIdUpdatedAt(
                prev.expenses,
                data.payload as ExpenseRecord[],
                (e) => e.id,
                (e) => e.date
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'purchases' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              purchases: mergeByIdUpdatedAt(
                prev.purchases,
                data.payload as PurchaseRecord[],
                (p) => p.id,
                (p) => p.createdAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'inventory' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              inventory: shouldReplace
                ? (data.payload as InventoryItem[])
                : mergeByIdUpdatedAt(
                    prev.inventory,
                    data.payload as InventoryItem[],
                    (i) => i.id,
                    (i) => i.updatedAt
                  ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'suppliers' && Array.isArray(data.payload)) {
            if (shouldReplace) {
              applyRemoteState((prev) => ({ ...prev, suppliers: data.payload as Supplier[] }));
              markSyncedTs();
            }
          } else if (data.recordType === 'reservations' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              reservations: mergeByIdUpdatedAt(
                prev.reservations,
                data.payload as Reservation[],
                (r) => r.id,
                (r) => r.createdAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'menu' && Array.isArray(data.payload)) {
            if (shouldReplace) {
              applyRemoteState((prev) => ({ ...prev, menu: data.payload as MenuItem[] }));
              markSyncedTs();
            }
          } else if (data.recordType === 'categories' && Array.isArray(data.payload)) {
            if (shouldReplace) {
              applyRemoteState((prev) => ({ ...prev, categories: data.payload as MenuCategory[] }));
              markSyncedTs();
            }
          } else if (data.recordType === 'staff' && Array.isArray(data.payload)) {
            if (shouldReplace) {
              applyRemoteState((prev) => ({
                ...prev,
                staff: mergeByIdUpdatedAt(
                  prev.staff,
                  data.payload as StaffMember[],
                  (m) => m.id,
                  (m) => m.lastActiveAt
                ),
              }));
              markSyncedTs();
            }
          } else if (data.recordType === 'counters' && data.payload && typeof data.payload === 'object') {
            const cPayload = data.payload as { orderSeq?: number; receiptSeq?: number; billSeq?: number };
            applyRemoteState((prev) => ({
              ...prev,
              orderSeq: Math.max(prev.orderSeq, Number(cPayload.orderSeq) || 0),
              receiptSeq: Math.max(prev.receiptSeq, Number(cPayload.receiptSeq) || 0),
              billSeq: Math.max(prev.billSeq, Number(cPayload.billSeq) || 0),
            }));
            markSyncedTs();
          } else if (data.recordType === 'customers' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              customers: mergeCustomerRecords(prev.customers, data.payload as Customer[]),
            }));
            markSyncedTs();
          } else if (data.recordType === 'audit_logs' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              auditLogs: mergeByIdUpdatedAt(
                prev.auditLogs,
                data.payload as AuditLogEntry[],
                (l) => l.id,
                (l) => l.createdAt
              )
                .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
                .slice(0, 250),
            }));
            markSyncedTs();
          } else if (data.recordType === 'language_settings' && data.payload && typeof data.payload === 'object') {
            if (!shouldReplace) return;
            const langPayload = data.payload as {
              language?: string;
              availableLanguages?: LanguageOption[];
              customTranslations?: Record<string, Record<string, string>>;
            };
            applyRemoteState((prev) => {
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
            markSyncedTs();
          } else if (data.recordType === 'receipt_settings' && data.payload && typeof data.payload === 'object') {
            if (!shouldReplace) return;
            const rPayload = data.payload as {
              receiptConfig?: Partial<ReceiptConfig>;
              restaurantName?: string;
              location?: string;
              phone?: string;
              receiptHeader?: string;
              receiptFooter?: string;
              logoDataUrl?: string;
            };
            applyRemoteState((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                ...(typeof rPayload.restaurantName === 'string' ? { restaurantName: rPayload.restaurantName } : {}),
                ...(typeof rPayload.location === 'string' ? { location: rPayload.location } : {}),
                ...(typeof rPayload.phone === 'string' ? { phone: rPayload.phone } : {}),
                ...(typeof rPayload.receiptHeader === 'string' ? { receiptHeader: rPayload.receiptHeader } : {}),
                ...(typeof rPayload.receiptFooter === 'string' ? { receiptFooter: rPayload.receiptFooter } : {}),
                ...(typeof rPayload.logoDataUrl === 'string' && rPayload.logoDataUrl.trim().length > 0
                  ? { logoDataUrl: rPayload.logoDataUrl }
                  : {}),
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
            markSyncedTs();
          } else if (data.recordType === 'app_sharing_settings' && data.payload && typeof data.payload === 'object') {
            if (!shouldReplace) return;
            const normalizedSharing = normalizeAppSharingConfig(data.payload as Partial<AppSharingConfig>);
            applyRemoteState((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                appSharing: normalizedSharing,
              },
            }));
            markSyncedTs();
          } else if (data.recordType === 'issued_receipts' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              issuedReceipts: mergeByIdUpdatedAt(
                prev.issuedReceipts,
                data.payload as IssuedReceipt[],
                (r) => r.id,
                (r) => r.issuedAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'print_history' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              printHistory: mergeByIdUpdatedAt(
                prev.printHistory,
                data.payload as PrintHistoryEntry[],
                (p) => p.id,
                (p) => p.printedAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'table_sections' && Array.isArray(data.payload)) {
            if (!shouldReplace) return;
            const incoming = (data.payload as string[]).filter((s) => typeof s === 'string' && s.trim());
            if (incoming.length > 0) {
              applyRemoteState((prev) => ({
                ...prev,
                tableSections: Array.from(new Set(incoming)),
              }));
              markSyncedTs();
            }
          } else if (data.recordType === 'table_layout' && data.payload && typeof data.payload === 'object') {
            const incomingLayout = data.payload as {
              tableLayoutConfig?: Partial<TableLayoutConfig>;
              tableTemplates?: TableLayoutTemplate[];
            };
            applyRemoteState((prev) => ({
              ...prev,
              tableLayoutConfig: incomingLayout.tableLayoutConfig
                ? normalizeTableLayoutConfig({ ...prev.tableLayoutConfig, ...incomingLayout.tableLayoutConfig })
                : prev.tableLayoutConfig,
              tableTemplates: Array.isArray(incomingLayout.tableTemplates)
                ? mergeByIdUpdatedAt(
                    prev.tableTemplates,
                    incomingLayout.tableTemplates,
                    (tpl) => tpl.id,
                    (tpl) => tpl.createdAt
                  ).slice(0, 30)
                : prev.tableTemplates,
            }));
            markSyncedTs();
          } else if (data.recordType === 'media_library' && Array.isArray(data.payload)) {
            applyRemoteState((prev) => ({
              ...prev,
              mediaAssets: mergeByIdUpdatedAt(
                prev.mediaAssets,
                data.payload as MediaAsset[],
                (a) => a.id,
                (a) => a.updatedAt
              ),
            }));
            markSyncedTs();
          } else if (data.recordType === 'app_builder' && data.payload && typeof data.payload === 'object') {
            if (!shouldReplace) return;
            const b = data.payload as {
              appVersion?: string;
              customModules?: CustomDashboardModule[];
              navigationOverrides?: NavigationOverrides;
              appVersions?: AppVersionSnapshot[];
              businessRules?: BusinessRulesConfig;
              deployments?: DeploymentRecord[];
            };
            applyRemoteState((prev) => {
              const incomingVersion = typeof b.appVersion === 'string' && b.appVersion ? b.appVersion : prev.appVersion;
              if (incomingVersion !== prev.appVersion && b.deployments?.[0]?.status === 'Published') {
                setLiveUpdateBanner({
                  version: incomingVersion,
                  summary: b.deployments[0].summary,
                  at: new Date().toISOString(),
                });
              }
              return {
                ...prev,
                appVersion: incomingVersion,
                businessRules: b.businessRules ? normalizeBusinessRules(b.businessRules) : prev.businessRules,
                deployments: Array.isArray(b.deployments)
                  ? mergeByIdUpdatedAt(prev.deployments, b.deployments, (d) => d.id, (d) => d.completedAt || d.startedAt).slice(0, 40)
                  : prev.deployments,
                customModules: Array.isArray(b.customModules) ? b.customModules : prev.customModules,
                navigationOverrides:
                  b.navigationOverrides && typeof b.navigationOverrides === 'object'
                    ? b.navigationOverrides
                    : prev.navigationOverrides,
                appVersions: Array.isArray(b.appVersions)
                  ? mergeByIdUpdatedAt(prev.appVersions, b.appVersions, (v) => v.id, (v) => v.createdAt).slice(0, 30)
                  : prev.appVersions,
              };
            });
            markSyncedTs();
          }
        });
      },
      (err) => {
        console.warn('Cloud sync listener notice:', err.message);
      }
    );

    const auditQ = query(collection(db, 'workspaces', workspaceId, 'auditLogs'), limit(100));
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
          applyRemoteState((prev) => {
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
        applyRemoteState(evt.data.state);
      }
    };
    return () => {
      ch.close();
      channelRef.current = null;
    };
  }, [applyRemoteState]);

  // ONE shared multi-device database sync hub (SSE + deterministic merge)
  // Every phone, tablet, and computer opening the shared link connects to the same restaurant state.
  useEffect(() => {
    let active = true;
    const deviceId = deviceIdRef.current;

    const toSharedPayload = (s: PersistedPOSState): SharedPOSStatePayload => ({
      settings: s.settings as unknown as Record<string, unknown>,
      tableSections: s.tableSections,
      tableLayoutConfig: s.tableLayoutConfig as unknown as Record<string, unknown>,
      tableTemplates: s.tableTemplates as unknown as Array<{ id: string; [key: string]: unknown }>,
      tableDrafts: s.tableDrafts as unknown as Record<string, { tableId: string; updatedAt?: string; [key: string]: unknown }>,
      categories: s.categories as unknown as Array<{ id: string; [key: string]: unknown }>,
      menu: s.menu as unknown as Array<{ id: string; [key: string]: unknown }>,
      tables: s.tables as unknown as Array<{ id: string; [key: string]: unknown }>,
      staff: s.staff as unknown as Array<{ id: string; [key: string]: unknown }>,
      orders: s.orders as unknown as Array<{ id: string; [key: string]: unknown }>,
      customers: s.customers as unknown as Array<{ id: string; [key: string]: unknown }>,
      inventory: s.inventory as unknown as Array<{ id: string; [key: string]: unknown }>,
      purchases: s.purchases as unknown as Array<{ id: string; [key: string]: unknown }>,
      suppliers: s.suppliers as unknown as Array<{ id: string; [key: string]: unknown }>,
      reservations: s.reservations as unknown as Array<{ id: string; [key: string]: unknown }>,
      expenses: s.expenses as unknown as Array<{ id: string; [key: string]: unknown }>,
      shifts: s.shifts as unknown as Array<{ id: string; [key: string]: unknown }>,
      issuedReceipts: s.issuedReceipts as unknown as Array<{ id: string; [key: string]: unknown }>,
      printHistory: s.printHistory as unknown as Array<{ id: string; [key: string]: unknown }>,
      auditLogs: s.auditLogs as unknown as Array<{ id: string; [key: string]: unknown }>,
      mediaAssets: s.mediaAssets as unknown as Array<{ id: string; [key: string]: unknown }>,
      businessRules: s.businessRules as unknown as Record<string, unknown>,
      deployments: s.deployments as unknown as Array<{ id: string; [key: string]: unknown }>,
      appVersion: s.appVersion,
      customModules: s.customModules as unknown as Array<{ id: string; [key: string]: unknown }>,
      navigationOverrides: s.navigationOverrides as unknown as Record<string, unknown>,
      appVersions: s.appVersions as unknown as Array<{ id: string; [key: string]: unknown }>,
      orderSeq: s.orderSeq,
      receiptSeq: s.receiptSeq,
      billSeq: s.billSeq,
      updatedAt: new Date().toISOString(),
    });

    const applyIncomingSharedState = (remote: SharedPOSStatePayload, revision?: number) => {
      if (!active || !remote || typeof remote !== 'object') return;
      applyRemoteState((prev) => {
          const merged = mergeSharedState(toSharedPayload(prev), remote);
          const nextSettings = merged.settings
            ? ({
                ...prev.settings,
                ...(merged.settings as Partial<RestaurantSettings>),
                receiptConfig: {
                  ...DEFAULT_RECEIPT_CONFIG,
                  ...(prev.settings.receiptConfig || {}),
                  ...(((merged.settings as Partial<RestaurantSettings>).receiptConfig) || {}),
                  fields: {
                    ...DEFAULT_RECEIPT_FIELDS,
                    ...(prev.settings.receiptConfig?.fields || {}),
                    ...(((merged.settings as Partial<RestaurantSettings>).receiptConfig?.fields) || {}),
                  },
                },
              } as RestaurantSettings)
            : prev.settings;
          return {
            ...prev,
            settings: nextSettings,
            tableSections:
              Array.isArray(merged.tableSections) && merged.tableSections.length > 0
                ? merged.tableSections
                : prev.tableSections,
            tableLayoutConfig: merged.tableLayoutConfig
              ? normalizeTableLayoutConfig(merged.tableLayoutConfig as Partial<TableLayoutConfig>)
              : prev.tableLayoutConfig,
            tableTemplates: Array.isArray(merged.tableTemplates)
              ? (merged.tableTemplates as unknown as TableLayoutTemplate[])
              : prev.tableTemplates,
            tableDrafts:
              merged.tableDrafts && typeof merged.tableDrafts === 'object'
                ? (merged.tableDrafts as unknown as Record<string, TableDraftCart>)
                : prev.tableDrafts,
            categories: Array.isArray(merged.categories) ? (merged.categories as unknown as MenuCategory[]) : prev.categories,
            menu: Array.isArray(merged.menu) ? (merged.menu as unknown as MenuItem[]) : prev.menu,
            tables: (() => {
              const incomingTables = Array.isArray(merged.tables)
                ? (merged.tables as unknown as RestaurantTable[])
                : prev.tables;
              if (nextSettings.tables99Initialized || incomingTables.length >= 99) {
                return incomingTables;
              }
              return ensure99Tables(incomingTables);
            })(),
            staff: Array.isArray(merged.staff) ? (merged.staff as unknown as StaffMember[]) : prev.staff,
            orders: Array.isArray(merged.orders) ? (merged.orders as unknown as Order[]) : prev.orders,
            customers: Array.isArray(merged.customers) ? (merged.customers as unknown as Customer[]) : prev.customers,
            inventory: Array.isArray(merged.inventory) ? (merged.inventory as unknown as InventoryItem[]) : prev.inventory,
            purchases: Array.isArray(merged.purchases) ? (merged.purchases as unknown as PurchaseRecord[]) : prev.purchases,
            suppliers: Array.isArray(merged.suppliers) ? (merged.suppliers as unknown as Supplier[]) : prev.suppliers,
            reservations: Array.isArray(merged.reservations) ? (merged.reservations as unknown as Reservation[]) : prev.reservations,
            expenses: Array.isArray(merged.expenses) ? (merged.expenses as unknown as ExpenseRecord[]) : prev.expenses,
            shifts: Array.isArray(merged.shifts) ? (merged.shifts as unknown as CashierShift[]) : prev.shifts,
            issuedReceipts: Array.isArray(merged.issuedReceipts) ? (merged.issuedReceipts as unknown as IssuedReceipt[]) : prev.issuedReceipts,
            printHistory: Array.isArray(merged.printHistory) ? (merged.printHistory as unknown as PrintHistoryEntry[]) : prev.printHistory,
            auditLogs: Array.isArray(merged.auditLogs) ? (merged.auditLogs as unknown as AuditLogEntry[]) : prev.auditLogs,
            mediaAssets: Array.isArray(merged.mediaAssets) ? (merged.mediaAssets as unknown as MediaAsset[]) : prev.mediaAssets,
            businessRules: merged.businessRules ? normalizeBusinessRules(merged.businessRules) : prev.businessRules,
            deployments: Array.isArray(merged.deployments) ? (merged.deployments as unknown as DeploymentRecord[]) : prev.deployments,
            appVersion: typeof merged.appVersion === 'string' && merged.appVersion ? merged.appVersion : prev.appVersion,
            customModules: Array.isArray(merged.customModules) ? (merged.customModules as unknown as CustomDashboardModule[]) : prev.customModules,
            navigationOverrides: merged.navigationOverrides
              ? (merged.navigationOverrides as unknown as NavigationOverrides)
              : prev.navigationOverrides,
            appVersions: Array.isArray(merged.appVersions) ? (merged.appVersions as unknown as AppVersionSnapshot[]) : prev.appVersions,
            orderSeq: Math.max(prev.orderSeq, Number(merged.orderSeq) || 0),
            receiptSeq: Math.max(prev.receiptSeq, Number(merged.receiptSeq) || 0),
            billSeq: Math.max(prev.billSeq, Number(merged.billSeq) || 0),
          };
      });
      if (typeof revision === 'number') {
        sharedHubRevisionRef.current = Math.max(sharedHubRevisionRef.current, revision);
        setSharedRevision(sharedHubRevisionRef.current);
      }
    };

    const sendDeviceHeartbeat = async (staffOverride?: StaffMember | null) => {
      try {
        const info = detectDeviceInfo(typeof navigator !== 'undefined' ? navigator.userAgent : '');
        const activeStaff = staffOverride !== undefined ? staffOverride : currentStaffRef.current;
        const res = await fetch('/api/shared-state/devices/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId: deviceId,
            name: info.name,
            platform: info.platform,
            browser: info.browser,
            staffId: activeStaff?.id ?? null,
            staffName: activeStaff?.name ?? null,
            staffRole: activeStaff?.role ?? null,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { revoked?: boolean; connectedDevices?: number };
        if (typeof data.connectedDevices === 'number') {
          setConnectedDevicesCount(Math.max(1, data.connectedDevices));
        }
        if (data.revoked) {
          sessionMetaRef.current = { sessionId: null, loggedInAt: null };
          currentStaffRef.current = null;
          clearSession();
          setCurrentStaff(null);
          setScreen('login');
          showToast('This device has been blocked by Admin. Please contact your Administrator.', 'error');
        }
      } catch {
        // Ignore transient offline errors
      }
    };

    const applyPermanentLogoMeta = (meta: {
      logoUrl?: string;
      fileName?: string;
      mimeType?: string;
      sizeBytes?: number;
      originalName?: string;
      updatedAt?: string;
      updatedBy?: string;
      removedAt?: string;
      maxLogoSizeMb?: number;
    }) => {
      if (!active || !meta || typeof meta !== 'object') return;
      const nextMeta = {
        logoUrl: typeof meta.logoUrl === 'string' ? meta.logoUrl : '',
        fileName: typeof meta.fileName === 'string' ? meta.fileName : '',
        mimeType: typeof meta.mimeType === 'string' ? meta.mimeType : '',
        sizeBytes: typeof meta.sizeBytes === 'number' ? meta.sizeBytes : 0,
        originalName: typeof meta.originalName === 'string' ? meta.originalName : '',
        updatedAt: typeof meta.updatedAt === 'string' ? meta.updatedAt : '',
        updatedBy: typeof meta.updatedBy === 'string' ? meta.updatedBy : undefined,
        removedAt: typeof meta.removedAt === 'string' ? meta.removedAt : undefined,
        maxLogoSizeMb:
          typeof meta.maxLogoSizeMb === 'number' && meta.maxLogoSizeMb >= 1
            ? meta.maxLogoSizeMb
            : 25,
      };
      setLogoMeta(nextMeta);
      applyRemoteState((prev) => {
        const metaUpdatedMs = Date.parse(nextMeta.updatedAt || '') || 0;
        const metaRemovedMs = Date.parse(nextMeta.removedAt || '') || 0;
        const prevRemovedMs = Date.parse(prev.settings.logoRemovedAt || '') || 0;
        if (nextMeta.logoUrl && metaUpdatedMs >= metaRemovedMs) {
          return {
            ...prev,
            settings: {
              ...prev.settings,
              logoDataUrl: nextMeta.logoUrl,
              logoStoragePath: nextMeta.fileName,
              logoMimeType: nextMeta.mimeType,
              logoSizeBytes: nextMeta.sizeBytes,
              logoOriginalName: nextMeta.originalName,
              logoUpdatedAt: nextMeta.updatedAt,
              logoRemovedAt: undefined,
              maxLogoSizeMb: nextMeta.maxLogoSizeMb,
            },
          };
        }
        if (!nextMeta.logoUrl && metaRemovedMs > 0 && metaRemovedMs >= prevRemovedMs) {
          return {
            ...prev,
            settings: {
              ...prev.settings,
              logoDataUrl: '',
              logoStoragePath: '',
              logoMimeType: '',
              logoSizeBytes: 0,
              logoOriginalName: '',
              logoRemovedAt: nextMeta.removedAt,
              maxLogoSizeMb: nextMeta.maxLogoSizeMb,
            },
          };
        }
        return {
          ...prev,
          settings: {
            ...prev.settings,
            maxLogoSizeMb: nextMeta.maxLogoSizeMb,
          },
        };
      });
    };

    const hydrateLogoMeta = async () => {
      try {
        const res = await fetch('/api/media/logo', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as {
          ok?: boolean;
          logoUrl?: string;
          fileName?: string;
          mimeType?: string;
          sizeBytes?: number;
          originalName?: string;
          updatedAt?: string;
          updatedBy?: string;
          removedAt?: string;
          maxLogoSizeMb?: number;
        };
        if (active && data.ok) {
          applyPermanentLogoMeta(data);
        }
      } catch {
        // Ignore transient offline errors
      }
    };

    const hydrateFromSharedHub = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setRealtimeStatus('offline');
        setSharedHubConnected(false);
        return;
      }
      setRealtimeStatus('syncing');
      try {
        const res = await fetch('/api/shared-state', { cache: 'no-store' });
        if (!res.ok) {
          setRealtimeStatus('offline');
          return;
        }
        const json = (await res.json()) as {
          ok: boolean;
          initialized?: boolean;
          revision?: number;
          connectedDevices?: number;
          devices?: ConnectedDeviceRecord[];
          logo?: {
            logoUrl?: string;
            fileName?: string;
            mimeType?: string;
            sizeBytes?: number;
            originalName?: string;
            updatedAt?: string;
            updatedBy?: string;
            removedAt?: string;
            maxLogoSizeMb?: number;
          };
          state?: SharedPOSStatePayload | null;
        };
        if (!active || !json.ok) return;
        setSharedHubConnected(true);
        setRealtimeStatus('online');
        setLastSyncedAt(new Date().toISOString());
        if (typeof json.connectedDevices === 'number') {
          setConnectedDevicesCount(Math.max(1, json.connectedDevices));
        }
        if (Array.isArray(json.devices)) {
          setConnectedDevicesList(json.devices);
        }
        if (json.state) {
          // Existing restaurant database found: hydrate immediately so new device continues where team left off!
          applyIncomingSharedState(json.state, json.revision);
        } else {
          // First-ever boot of the shared workspace: seed it ONCE from initial state
          const seedRes = await fetch('/api/shared-state/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              originDeviceId: deviceId,
              actorRole: currentStaffRef.current?.role || 'system',
              actorName: currentStaffRef.current?.name || 'System',
              patch: toSharedPayload(stateRef.current),
            }),
          });
          if (seedRes.ok) {
            const seeded = (await seedRes.json()) as { revision?: number };
            if (typeof seeded.revision === 'number') {
              sharedHubRevisionRef.current = seeded.revision;
              setSharedRevision(seeded.revision);
            }
          }
        }
        if (json.logo) {
          applyPermanentLogoMeta(json.logo);
        } else {
          void hydrateLogoMeta();
        }
        sharedHubHydratedRef.current = true;
        sendDeviceHeartbeat();
      } catch {
        setSharedHubConnected(false);
        setRealtimeStatus('offline');
      }
    };

    hydrateFromSharedHub();

    let sseLive = false;
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource(`/api/shared-state/events?deviceId=${encodeURIComponent(deviceId)}`);
      es.addEventListener('connected', (evt) => {
        try {
          sseLive = true;
          const data = JSON.parse((evt as MessageEvent).data) as {
            connectedDevices?: number;
            revision?: number;
            revoked?: boolean;
            devices?: ConnectedDeviceRecord[];
          };
          setSharedHubConnected(true);
          setRealtimeStatus('online');
          setLastSyncedAt(new Date().toISOString());
          if (typeof data.connectedDevices === 'number') {
            setConnectedDevicesCount(Math.max(1, data.connectedDevices));
          }
          if (Array.isArray(data.devices)) {
            setConnectedDevicesList(data.devices);
          }
          if (data.revoked) {
            sessionMetaRef.current = { sessionId: null, loggedInAt: null };
            currentStaffRef.current = null;
            clearSession();
            setCurrentStaff(null);
            setScreen('login');
            showToast('This device has been blocked by Admin.', 'error');
          }
          // Re-hydrate immediately if server moved ahead while this device was sleeping/offline
          if (typeof data.revision === 'number' && data.revision > sharedHubRevisionRef.current) {
            hydrateFromSharedHub();
          } else if (typeof data.revision === 'number') {
            sharedHubRevisionRef.current = data.revision;
            setSharedRevision(data.revision);
          }
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('devices_count', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as { connectedDevices?: number };
          if (typeof data.connectedDevices === 'number') {
            setConnectedDevicesCount(Math.max(1, data.connectedDevices));
          }
        } catch {
          // Ignore
        }
      });
      es.addEventListener('devices_updated', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            connectedDevices?: number;
            devices?: ConnectedDeviceRecord[];
          };
          if (typeof data.connectedDevices === 'number') {
            setConnectedDevicesCount(Math.max(1, data.connectedDevices));
          }
          if (Array.isArray(data.devices)) {
            setConnectedDevicesList(data.devices);
          }
        } catch {
          // Ignore
        }
      });
      es.addEventListener('device_revoked', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as { deviceId?: string };
          if (data.deviceId === deviceId) {
            sessionMetaRef.current = { sessionId: null, loggedInAt: null };
            currentStaffRef.current = null;
            clearSession();
            setCurrentStaff(null);
            setScreen('login');
            showToast('This device has been disconnected by Admin.', 'error');
          }
        } catch {
          // Ignore
        }
      });
      es.addEventListener('logo_updated', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            logoUrl?: string;
            fileName?: string;
            mimeType?: string;
            sizeBytes?: number;
            originalName?: string;
            updatedAt?: string;
            updatedBy?: string;
            removedAt?: string;
            maxLogoSizeMb?: number;
          };
          applyPermanentLogoMeta(data);
          setLastSyncedAt(new Date().toISOString());
          setRealtimeStatus('online');
        } catch {
          // Ignore malformed event
        }
      });
      es.addEventListener('shared_state_updated', (evt) => {
        try {
          const data = JSON.parse((evt as MessageEvent).data) as {
            revision?: number;
            connectedDevices?: number;
            originDeviceId?: string;
            state?: SharedPOSStatePayload;
          };
          if (data.originDeviceId === deviceId) return;
          setSharedHubConnected(true);
          setRealtimeStatus('online');
          setLastSyncedAt(new Date().toISOString());
          if (typeof data.connectedDevices === 'number') {
            setConnectedDevicesCount(Math.max(1, data.connectedDevices));
          }
          if (data.state) {
            applyIncomingSharedState(data.state, data.revision);
          }
        } catch {
          // Ignore
        }
      });
      es.onerror = () => {
        sseLive = false;
        setSharedHubConnected(false);
        setRealtimeStatus('offline');
      };
    }

    // Re-sync whenever mobile Chrome returns from sleep, tab focus, or network reconnect
    const handleWakeSync = () => {
      hydrateFromSharedHub();
    };
    const handleOffline = () => {
      setRealtimeStatus('offline');
      setSharedHubConnected(false);
    };
    window.addEventListener('online', handleWakeSync);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleWakeSync);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') handleWakeSync();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Fallback polling ONLY when SSE is temporarily disconnected (mobile carrier sleep / NAT drop)
    const fallbackPollId = setInterval(() => {
      if (!sseLive) {
        hydrateFromSharedHub();
      }
    }, 8000);

    return () => {
      active = false;
      es?.close();
      clearInterval(fallbackPollId);
      window.removeEventListener('online', handleWakeSync);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [applyRemoteState, showToast]);

  // Push local mutations to the shared multi-device server hub (debounced 180ms — no racy drop guard)
  useEffect(() => {
    if (!sharedHubHydratedRef.current || localSyncTick === 0) return;
    if (sharedHubPushTimerRef.current) clearTimeout(sharedHubPushTimerRef.current);
    sharedHubPushTimerRef.current = setTimeout(async () => {
      const s = stateRef.current;
      const deleteKeys = Array.from(allowDeletesForKeysRef.current);
      allowDeletesForKeysRef.current.clear();
      setRealtimeStatus('syncing');
      try {
        const res = await fetch('/api/shared-state/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            originDeviceId: deviceIdRef.current,
            actorRole: currentStaffRef.current?.role || 'staff',
            actorName: currentStaffRef.current?.name || 'Terminal',
            allowDeletesForKeys: deleteKeys.length > 0 ? deleteKeys : undefined,
            patch: {
              settings: s.settings,
              tableSections: s.tableSections,
              tableLayoutConfig: s.tableLayoutConfig,
              tableTemplates: s.tableTemplates,
              tableDrafts: s.tableDrafts,
              categories: s.categories,
              menu: s.menu,
              tables: s.tables,
              staff: s.staff,
              orders: s.orders,
              customers: s.customers,
              inventory: s.inventory,
              purchases: s.purchases,
              suppliers: s.suppliers,
              reservations: s.reservations,
              expenses: s.expenses,
              shifts: s.shifts,
              issuedReceipts: s.issuedReceipts,
              printHistory: s.printHistory,
              auditLogs: s.auditLogs,
              mediaAssets: s.mediaAssets,
              businessRules: s.businessRules,
              deployments: s.deployments,
              appVersion: s.appVersion,
              customModules: s.customModules,
              navigationOverrides: s.navigationOverrides,
              appVersions: s.appVersions,
              orderSeq: s.orderSeq,
              receiptSeq: s.receiptSeq,
              billSeq: s.billSeq,
              updatedAt: new Date().toISOString(),
            },
          }),
        });
        if (res.status === 403) {
          sessionMetaRef.current = { sessionId: null, loggedInAt: null };
          currentStaffRef.current = null;
          clearSession();
          setCurrentStaff(null);
          setScreen('login');
          showToast('This device has been blocked by Admin. Access revoked.', 'error');
          return;
        }
        if (res.ok) {
          const data = (await res.json()) as { revision?: number; connectedDevices?: number };
          setSharedHubConnected(true);
          setRealtimeStatus('online');
          setLastSyncedAt(new Date().toISOString());
          if (typeof data.revision === 'number') {
            sharedHubRevisionRef.current = Math.max(sharedHubRevisionRef.current, data.revision);
            setSharedRevision(sharedHubRevisionRef.current);
          }
          if (typeof data.connectedDevices === 'number') {
            setConnectedDevicesCount(Math.max(1, data.connectedDevices));
          }
        } else {
          setRealtimeStatus('offline');
        }
      } catch {
        setSharedHubConnected(false);
        setRealtimeStatus('offline');
      }
    }, 180);
    return () => {
      if (sharedHubPushTimerRef.current) clearTimeout(sharedHubPushTimerRef.current);
    };
  }, [localSyncTick, showToast]);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await fetch('/api/shared-state/devices', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        connectedDevices?: number;
        devices?: ConnectedDeviceRecord[];
      };
      if (typeof data.connectedDevices === 'number') {
        setConnectedDevicesCount(Math.max(1, data.connectedDevices));
      }
      if (Array.isArray(data.devices)) {
        setConnectedDevicesList(data.devices);
      }
    } catch {
      // Ignore transient error
    }
  }, []);

  const setDeviceBlocked = useCallback(
    async (deviceId: string, revoked: boolean): Promise<boolean> => {
      if (currentStaffRef.current?.role !== 'admin') {
        showToast('Only Admin can block or restore devices.', 'error');
        return false;
      }
      try {
        const res = await fetch('/api/shared-state/devices/revoke', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deviceId,
            revoked,
            actorRole: currentStaffRef.current.role,
          }),
        });
        const data = (await res.json()) as { ok?: boolean; devices?: ConnectedDeviceRecord[]; error?: string };
        if (!res.ok || !data.ok) {
          showToast(data.error || 'Could not update device status.', 'error');
          return false;
        }
        if (Array.isArray(data.devices)) setConnectedDevicesList(data.devices);
        showToast(revoked ? 'Device blocked from shared workspace.' : 'Device access restored.', revoked ? 'info' : 'success');
        return true;
      } catch {
        showToast('Network error while updating device status.', 'error');
        return false;
      }
    },
    [showToast]
  );

  const uploadPermanentLogo = useCallback(
    async (
      file: File,
      onProgress?: (percent: number) => void
    ): Promise<{ ok: boolean; error?: string; logoUrl?: string }> => {
      if (currentStaffRef.current?.role !== 'admin') {
        const msg = 'Only Admin can upload or replace the restaurant logo.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      const maxMb = logoMeta.maxLogoSizeMb || stateRef.current.settings.maxLogoSizeMb || 25;
      const lowerName = file.name.toLowerCase();
      const allowedExt = /\.(png|jpg|jpeg|webp|svg)$/i.test(lowerName);
      const allowedMime = [
        'image/png',
        'image/jpeg',
        'image/jpg',
        'image/webp',
        'image/svg+xml',
      ].includes((file.type || '').toLowerCase());
      if (!allowedExt && !allowedMime) {
        const msg = 'Unsupported format. Please upload PNG, JPG, JPEG, WEBP, or SVG.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      if (file.size === 0) {
        const msg = 'Selected logo file is empty.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      if (file.size > maxMb * 1024 * 1024) {
        const msg = `File exceeds the ${maxMb} MB limit. Increase the upload limit in Admin settings or choose a smaller image.`;
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }

      onProgress?.(5);

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            onProgress?.(Math.min(20, Math.round((ev.loaded / ev.total) * 20)));
          }
        };
        reader.onload = () => {
          if (typeof reader.result === 'string') resolve(reader.result);
          else reject(new Error('Could not read logo file.'));
        };
        reader.onerror = () => reject(new Error('Could not read logo file.'));
        reader.readAsDataURL(file);
      }).catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Could not read logo file.';
        showToast(msg, 'error');
        return '';
      });

      if (!dataUrl) return { ok: false, error: 'Could not read logo file.' };

      const payload = JSON.stringify({
        dataUrl,
        fileName: file.name,
        mimeType: file.type || undefined,
        actorRole: currentStaffRef.current.role,
        actorName: currentStaffRef.current.name,
      });

      setRealtimeStatus('syncing');

      return new Promise<{ ok: boolean; error?: string; logoUrl?: string }>((resolve) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', '/api/media/logo', true);
        xhr.setRequestHeader('Content-Type', 'application/json');
        xhr.upload.onprogress = (ev) => {
          if (ev.lengthComputable && ev.total > 0) {
            const pct = 20 + Math.round((ev.loaded / ev.total) * 75);
            onProgress?.(Math.min(95, pct));
          }
        };
        xhr.onload = () => {
          let json: {
            ok?: boolean;
            error?: string;
            logoUrl?: string;
            fileName?: string;
            mimeType?: string;
            sizeBytes?: number;
            originalName?: string;
            updatedAt?: string;
            updatedBy?: string;
            maxLogoSizeMb?: number;
          } = {};
          try {
            json = JSON.parse(xhr.responseText || '{}');
          } catch {
            // Non-JSON error response
          }
          if (xhr.status >= 200 && xhr.status < 300 && json.ok && json.logoUrl) {
            onProgress?.(100);
            const nowIso = json.updatedAt || new Date().toISOString();
            setLogoMeta((prev) => ({
              ...prev,
              logoUrl: json.logoUrl || '',
              fileName: json.fileName || '',
              mimeType: json.mimeType || '',
              sizeBytes: json.sizeBytes || file.size,
              originalName: json.originalName || file.name,
              updatedAt: nowIso,
              updatedBy: json.updatedBy || currentStaffRef.current?.name || 'Admin',
              removedAt: undefined,
              maxLogoSizeMb: json.maxLogoSizeMb || prev.maxLogoSizeMb,
            }));
            setState((prev) => ({
              ...prev,
              settings: {
                ...prev.settings,
                logoDataUrl: json.logoUrl || '',
                logoStoragePath: json.fileName || '',
                logoMimeType: json.mimeType || '',
                logoSizeBytes: json.sizeBytes || file.size,
                logoOriginalName: json.originalName || file.name,
                logoUpdatedAt: nowIso,
                logoRemovedAt: undefined,
                maxLogoSizeMb: json.maxLogoSizeMb || prev.settings.maxLogoSizeMb,
              },
            }));
            setRealtimeStatus('online');
            setLastSyncedAt(nowIso);
            showToast('Logo saved permanently & synced to all connected devices', 'success');
            resolve({ ok: true, logoUrl: json.logoUrl });
          } else {
            const msg = json.error || `Upload failed (HTTP ${xhr.status}). Please retry.`;
            setRealtimeStatus('online');
            showToast(msg, 'error');
            resolve({ ok: false, error: msg });
          }
        };
        xhr.onerror = () => {
          setRealtimeStatus('offline');
          const msg = 'Network error while uploading logo. Please check connection and retry.';
          showToast(msg, 'error');
          resolve({ ok: false, error: msg });
        };
        xhr.send(payload);
      });
    },
    [logoMeta.maxLogoSizeMb, setState, showToast]
  );

  const removePermanentLogo = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    if (currentStaffRef.current?.role !== 'admin') {
      const msg = 'Only Admin can remove the restaurant logo.';
      showToast(msg, 'error');
      return { ok: false, error: msg };
    }
    setRealtimeStatus('syncing');
    try {
      const res = await fetch('/api/media/logo', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirm: true,
          actorRole: currentStaffRef.current.role,
          actorName: currentStaffRef.current.name,
        }),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string; removedAt?: string };
      if (!res.ok || !json.ok) {
        const msg = json.error || 'Could not remove restaurant logo.';
        setRealtimeStatus('online');
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      const removedIso = json.removedAt || new Date().toISOString();
      setLogoMeta((prev) => ({
        ...prev,
        logoUrl: '',
        fileName: '',
        mimeType: '',
        sizeBytes: 0,
        originalName: '',
        removedAt: removedIso,
      }));
      setState((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          logoDataUrl: '',
          logoStoragePath: '',
          logoMimeType: '',
          logoSizeBytes: 0,
          logoOriginalName: '',
          logoRemovedAt: removedIso,
        },
      }));
      setRealtimeStatus('online');
      setLastSyncedAt(removedIso);
      showToast('Restaurant logo removed across all devices.', 'info');
      return { ok: true };
    } catch {
      setRealtimeStatus('offline');
      const msg = 'Network error while removing logo.';
      showToast(msg, 'error');
      return { ok: false, error: msg };
    }
  }, [setState, showToast]);

  const updateLogoStorageLimit = useCallback(
    async (maxMb: number): Promise<{ ok: boolean; error?: string }> => {
      if (currentStaffRef.current?.role !== 'admin') {
        const msg = 'Only Admin can change storage upload limits.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      const clamped = Math.round(maxMb);
      if (!Number.isFinite(clamped) || clamped < 1 || clamped > 100) {
        const msg = 'Upload limit must be between 1 MB and 100 MB.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
      try {
        const res = await fetch('/api/media/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            maxLogoSizeMb: clamped,
            actorRole: currentStaffRef.current.role,
          }),
        });
        const json = (await res.json()) as { ok?: boolean; error?: string; maxLogoSizeMb?: number };
        if (!res.ok || !json.ok) {
          const msg = json.error || 'Could not update upload limit.';
          showToast(msg, 'error');
          return { ok: false, error: msg };
        }
        const savedLimit = json.maxLogoSizeMb || clamped;
        setLogoMeta((prev) => ({ ...prev, maxLogoSizeMb: savedLimit }));
        setState((prev) => ({
          ...prev,
          settings: { ...prev.settings, maxLogoSizeMb: savedLimit },
        }));
        showToast(`Logo upload limit updated to ${savedLimit} MB`, 'success');
        return { ok: true };
      } catch {
        const msg = 'Network error while saving upload limit.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [setState, showToast]
  );

  // Immediately report active logged-in staff member to Admin Connected Devices list
  useEffect(() => {
    if (!sharedHubHydratedRef.current) return;
    const info = detectDeviceInfo(typeof navigator !== 'undefined' ? navigator.userAgent : '');
    fetch('/api/shared-state/devices/heartbeat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceId: deviceIdRef.current,
        name: info.name,
        platform: info.platform,
        browser: info.browser,
        staffId: currentStaff?.id ?? null,
        staffName: currentStaff?.name ?? null,
        staffRole: currentStaff?.role ?? null,
      }),
    }).catch(() => {});
  }, [currentStaff]);

  // Keep active staff identity synced with live staff list (never auto-logout active user)
  useEffect(() => {
    if (!currentStaff) return;
    const live = state.staff.find((m) => m.id === currentStaff.id);
    if (!live || !live.active || !live.permissions.canLogin) {
      currentStaffRef.current = null;
      setCurrentStaff(null);
      if (!centralUnlockedRef.current && !viewPrintUnlockedRef.current) {
        screenRef.current = 'login';
        setScreen('login');
        clearSession();
      }
      return;
    }
    if (
      live.name !== currentStaff.name ||
      live.role !== currentStaff.role ||
      live.initials !== currentStaff.initials ||
      JSON.stringify(live.permissions) !== JSON.stringify(currentStaff.permissions)
    ) {
      const updated = { ...live, online: true };
      currentStaffRef.current = updated;
      setCurrentStaff(updated);
      persistSessionNow({ staff: updated });
    }
  }, [currentStaff, persistSessionNow, state.staff]);

  // Helper to flush any dirty local bundles to Firestore immediately
  const flushDirtyBundlesToCloud = useCallback(async () => {
    if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
    const dirty = [...syncMetaRef.current.dirtyBundles];
    if (dirty.length === 0) return;

    const workspaceId = SHARED_WORKSPACE_ID;
    const snapshot = stateRef.current;
    const nowMs = Date.now();

    const bundleMap: Record<string, { recordType: string; payload: unknown }> = {
      orders_bundle: { recordType: 'orders', payload: fitArrayToFirestoreSize(snapshot.orders, 250) },
      tables_bundle: { recordType: 'tables', payload: snapshot.tables },
      table_layout_bundle: {
        recordType: 'table_layout',
        payload: {
          tableLayoutConfig: snapshot.tableLayoutConfig,
          tableTemplates: fitArrayToFirestoreSize(snapshot.tableTemplates, 25),
        },
      },
      shifts_bundle: { recordType: 'shifts', payload: fitArrayToFirestoreSize(snapshot.shifts, 120) },
      expenses_bundle: { recordType: 'expenses', payload: fitArrayToFirestoreSize(snapshot.expenses, 200) },
      purchases_bundle: { recordType: 'purchases', payload: fitArrayToFirestoreSize(snapshot.purchases, 200) },
      inventory_bundle: { recordType: 'inventory', payload: fitArrayToFirestoreSize(snapshot.inventory, 250) },
      suppliers_bundle: { recordType: 'suppliers', payload: snapshot.suppliers },
      customers_bundle: { recordType: 'customers', payload: fitArrayToFirestoreSize(snapshot.customers, 200) },
      reservations_bundle: { recordType: 'reservations', payload: fitArrayToFirestoreSize(snapshot.reservations, 150) },
      menu_bundle: { recordType: 'menu', payload: fitArrayToFirestoreSize(snapshot.menu, 250) },
      categories_bundle: { recordType: 'categories', payload: snapshot.categories },
      staff_bundle: { recordType: 'staff', payload: snapshot.staff },
      table_sections: { recordType: 'table_sections', payload: snapshot.tableSections },
      issued_receipts: { recordType: 'issued_receipts', payload: fitArrayToFirestoreSize(snapshot.issuedReceipts, 150) },
      print_history: { recordType: 'print_history', payload: fitArrayToFirestoreSize(snapshot.printHistory, 200) },
      audit_logs_bundle: { recordType: 'audit_logs', payload: fitArrayToFirestoreSize(snapshot.auditLogs, 200) },
      media_library: {
        recordType: 'media_library',
        payload: fitArrayToFirestoreSize(snapshot.mediaAssets, 150),
      },
      app_builder_bundle: {
        recordType: 'app_builder',
        payload: {
          appVersion: snapshot.appVersion,
          businessRules: normalizeBusinessRules(snapshot.businessRules),
          deployments: fitArrayToFirestoreSize(snapshot.deployments, 25),
          customModules: snapshot.customModules.slice(0, 40),
          navigationOverrides: snapshot.navigationOverrides,
          appVersions: fitArrayToFirestoreSize(snapshot.appVersions, 12),
        },
      },
      counters_bundle: {
        recordType: 'counters',
        payload: {
          orderSeq: snapshot.orderSeq,
          receiptSeq: snapshot.receiptSeq,
          billSeq: snapshot.billSeq,
        },
      },
    };

    const syncedKeys: string[] = [];
    await Promise.all(
      dirty.map(async (bundleKey) => {
        const entry = bundleMap[bundleKey];
        if (!entry) {
          syncedKeys.push(bundleKey);
          return;
        }
        const stamp = syncMetaRef.current.bundleUpdatedAt[bundleKey] || nowMs;
        try {
          await setDoc(
            doc(db, 'workspaces', workspaceId, 'records', bundleKey),
            {
              ownerUid: cloudUser.uid,
              recordType: entry.recordType,
              payload: entry.payload,
              clientUpdatedAt: stamp,
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
          if ((syncMetaRef.current.bundleUpdatedAt[bundleKey] || 0) <= stamp) {
            syncedKeys.push(bundleKey);
          }
        } catch {
          // Keep bundle dirty so it retries on reconnect/next sync
        }
      })
    );

    if (syncedKeys.length > 0) {
      const done = new Set(syncedKeys);
      syncMetaRef.current = {
        ...syncMetaRef.current,
        dirtyBundles: syncMetaRef.current.dirtyBundles.filter((k) => !done.has(k)),
      };
      saveSyncMeta(syncMetaRef.current);
    }
  }, [cloudSyncActive, cloudUser]);

  // Flush dirty bundles whenever local state mutates (debounced 500ms) or when cloud sync turns on
  useEffect(() => {
    if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
    if (syncMetaRef.current.dirtyBundles.length === 0) return;
    const timer = setTimeout(() => {
      flushDirtyBundlesToCloud().catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [cloudSyncActive, cloudUser, localSyncTick, flushDirtyBundlesToCloud]);

  // Flush synchronously before unload/tab hide and push pending offline edits when back online
  useEffect(() => {
    const flushLocalAndCloud = () => {
      safeStorageWrite(STORAGE_KEY, stateRef.current);
      saveSyncMeta(syncMetaRef.current);
      savePaymentKeys(processedPaymentKeys.current);
      if (currentStaffRef.current || centralUnlockedRef.current || viewPrintUnlockedRef.current) {
        persistSessionNow();
      }
      flushDirtyBundlesToCloud().catch(() => {});
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushLocalAndCloud();
    };
    const onOnline = () => {
      flushDirtyBundlesToCloud().catch(() => {});
    };
    window.addEventListener('beforeunload', flushLocalAndCloud);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('beforeunload', flushLocalAndCloud);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [flushDirtyBundlesToCloud, persistSessionNow]);

  const persistTablesImmediately = useCallback(
    (nextTables: RestaurantTable[], nextOrders?: Order[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      const stamp = Date.now();
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'tables_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'tables',
          payload: nextTables,
          clientUpdatedAt: stamp,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate table sync failed:', err?.message);
      });
      if (nextOrders) {
        setDoc(
          doc(db, 'workspaces', workspaceId, 'records', 'orders_bundle'),
          {
            ownerUid: cloudUser.uid,
            recordType: 'orders',
            payload: fitArrayToFirestoreSize(nextOrders, 250),
            clientUpdatedAt: stamp,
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
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'customers_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'customers',
          payload: fitArrayToFirestoreSize(nextCustomers, 200),
          clientUpdatedAt: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate customer sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistShiftsImmediately = useCallback(
    (nextShifts: CashierShift[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'shifts_bundle'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'shifts',
          payload: fitArrayToFirestoreSize(nextShifts, 120),
          clientUpdatedAt: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate shift sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistReceiptSettingsImmediately = useCallback(
    (nextSettings: RestaurantSettings) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'receipt_settings'),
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
          clientUpdatedAt: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate receipt settings sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistAppSharingImmediately = useCallback(
    (nextSettings: RestaurantSettings) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'app_sharing_settings'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'app_sharing_settings',
          payload: normalizeAppSharingConfig(nextSettings.appSharing),
          clientUpdatedAt: Date.now(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch((err) => {
        console.warn('Immediate app sharing settings sync failed:', err?.message);
      });
    },
    [cloudSyncActive, cloudUser]
  );

  const persistIssuedReceiptsImmediately = useCallback(
    (nextReceipts: IssuedReceipt[]) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'issued_receipts'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'issued_receipts',
          payload: fitArrayToFirestoreSize(nextReceipts, 150),
          clientUpdatedAt: Date.now(),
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
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'print_history'),
        {
          ownerUid: cloudUser.uid,
          recordType: 'print_history',
          payload: fitArrayToFirestoreSize(nextHistory, 200),
          clientUpdatedAt: Date.now(),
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
        const workspaceId = SHARED_WORKSPACE_ID;
        setDoc(doc(db, 'workspaces', workspaceId, 'auditLogs', entry.id), {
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

  const navigate = useCallback(
    (next: ScreenId) => {
      screenRef.current = next;
      setScreen(next);
      persistSessionNow({ screen: next });
    },
    [persistSessionNow]
  );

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
      const activeMember = { ...member, online: true, lastActiveAt: now, updatedAt: now };
      let nextScreen: ScreenId =
        member.role === 'kitchen' ? 'kitchen_kds' : member.role === 'barista' ? 'barista_kds' : 'welcome';

      // Respect pending deep-link URL (?link=...) after verifying credentials
      try {
        const pendingLinkId = sessionStorage.getItem(PENDING_LINK_STORAGE_KEY);
        if (pendingLinkId) {
          sessionStorage.removeItem(PENDING_LINK_STORAGE_KEY);
          const def = getSystemLinkById(pendingLinkId);
          if (def && def.id !== 'main' && def.id !== 'staff') {
            const active = isSystemLinkActive(stateRef.current.settings.appSharing, def.id);
            if (!active && member.role !== 'admin') {
              showToast(`${def.label.replace(' URL', '')} is currently disabled by Admin.`, 'error');
            } else if (def.targetScreen === 'admin') {
              if (member.role === 'admin' || member.role === 'manager' || member.permissions.canViewReports || member.permissions.canManageStock) {
                nextScreen = 'admin';
                if (def.targetAdminTab) {
                  localStorage.setItem(ADMIN_TAB_STORAGE_KEY, def.targetAdminTab);
                }
              }
            } else {
              nextScreen = def.targetScreen;
            }
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', def.path || '/');
            }
          }
        }
      } catch {
        // ignore storage errors
      }

      sessionMetaRef.current = {
        sessionId: createSessionId(),
        loggedInAt: now,
      };
      currentStaffRef.current = activeMember;
      screenRef.current = nextScreen;
      setCurrentStaff(activeMember);
      setState((prev) => ({
        ...prev,
        staff: prev.staff.map((s) =>
          s.id === member.id ? { ...s, online: true, lastActiveAt: now, updatedAt: now } : s
        ),
        terminals: prev.terminals.map((t) =>
          t.type === (member.role === 'kitchen' ? 'kitchen' : member.role === 'barista' ? 'barista' : member.role === 'cashier' ? 'cashier' : 'waiter')
            ? { ...t, staffName: member.name, lastSeenAt: now }
            : t
        ),
      }));
      persistSessionNow({ staff: activeMember, screen: nextScreen });
      addLog('Staff Login', 'Auth', `${member.name} (${member.role}) unlocked terminal`, member);
      setScreen(nextScreen);
      return { ok: true };
    },
    [addLog, persistSessionNow, setState, showToast]
  );

  const logoutStaff = useCallback(() => {
    if (currentStaffRef.current) {
      const leaving = currentStaffRef.current;
      const now = new Date().toISOString();
      addLog('Staff Logout', 'Auth', `${leaving.name} signed out`, leaving);
      setState((prev) => ({
        ...prev,
        staff: prev.staff.map((s) =>
          s.id === leaving.id ? { ...s, online: false, lastActiveAt: now, updatedAt: now } : s
        ),
      }));
    }
    sessionMetaRef.current = { sessionId: null, loggedInAt: null };
    currentStaffRef.current = null;
    selectedTableIdRef.current = null;
    centralUnlockedRef.current = false;
    viewPrintUnlockedRef.current = false;
    screenRef.current = 'login';
    clearSession();
    clearDraftCart();
    setCurrentStaff(null);
    setSelectedTableIdRaw(null);
    setCentralUnlocked(false);
    setViewPrintUnlocked(false);
    setScreen('login');
  }, [addLog, setState]);

  const unlockCentral = useCallback(
    async (pin: string) => {
      const ok = await verifyPin(pin, stateRef.current.settings.centralPinHash);
      if (ok) {
        centralUnlockedRef.current = true;
        setCentralUnlocked(true);
        persistSessionNow({ centralUnlocked: true, screen: 'central_station' });
        addLog('Central Station Unlocked', 'Central', 'Management monitoring unlocked');
      }
      return ok;
    },
    [addLog, persistSessionNow]
  );

  const unlockViewPrint = useCallback(
    async (pin: string) => {
      const ok = await verifyPin(pin, stateRef.current.settings.viewPrintPinHash);
      if (ok) {
        viewPrintUnlockedRef.current = true;
        setViewPrintUnlocked(true);
        persistSessionNow({ viewPrintUnlocked: true, screen: 'view_print' });
        addLog('View & Print Terminal Unlocked', 'Terminal', 'Read-only order terminal accessed');
      }
      return ok;
    },
    [addLog, persistSessionNow]
  );

  const lockSpecialTerminals = useCallback(() => {
    centralUnlockedRef.current = false;
    viewPrintUnlockedRef.current = false;
    setCentralUnlocked(false);
    setViewPrintUnlocked(false);
    persistSessionNow({ centralUnlocked: false, viewPrintUnlocked: false });
  }, [persistSessionNow]);

  const persistLanguageImmediately = useCallback(
    (nextSettings: RestaurantSettings) => {
      if (!cloudSyncActive || !cloudUser || !cloudUser.emailVerified) return;
      const workspaceId = SHARED_WORKSPACE_ID;
      const safeTenantLang = ['en', 'so', 'ar'].includes(nextSettings.language) ? nextSettings.language : 'en';
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'language_settings'),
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
        doc(db, 'workspaces', workspaceId),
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
      const touchesAppSharing = 'appSharing' in patch;
      if (touchesAppSharing && currentStaff?.role !== 'admin') {
        showToast('Only Admin has permission to manage app sharing and system links.', 'error');
        return;
      }

      const nextSettings: RestaurantSettings = {
        ...stateRef.current.settings,
        ...patch,
        ...(touchesAppSharing
          ? {
              appSharing: {
                ...normalizeAppSharingConfig(patch.appSharing),
                updatedAt: new Date().toISOString(),
                updatedBy: currentStaff?.name || 'Admin',
              },
            }
          : {}),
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
      if (touchesAppSharing) {
        persistAppSharingImmediately(nextSettings);
        const disabledCount = nextSettings.appSharing?.disabledLinks.length || 0;
        addLog(
          'Updated App Sharing Links',
          'AppSharing',
          `Disabled sections: ${disabledCount}`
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
      } else if (!touchesLanguage && !touchesAppSharing) {
        addLog('Updated System Settings', 'Settings', Object.keys(patch).join(', '));
      }
    },
    [addLog, currentStaff, persistAppSharingImmediately, persistLanguageImmediately, persistReceiptSettingsImmediately, showToast]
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
          // Backfill invoice/receipt number onto any matching customer credit charge entries
          let customersChanged = false;
          const nextCustomers = prev.customers.map((c) => {
            let entryChanged = false;
            const nextHistory = c.history.map((h) => {
              if (
                h.type === 'charge' &&
                h.orderId &&
                orderIdSet.has(h.orderId) &&
                (!h.receiptNumber || !h.invoiceNumber)
              ) {
                entryChanged = true;
                return {
                  ...h,
                  receiptNumber,
                  invoiceNumber: receiptNumber,
                };
              }
              return h;
            });
            if (!entryChanged) return c;
            customersChanged = true;
            return { ...c, history: nextHistory, updatedAt: new Date().toISOString() };
          });
          const nextStateSnapshot: PersistedPOSState = {
            ...prev,
            orders: nextOrders,
            issuedReceipts: nextReceipts,
            customers: customersChanged ? nextCustomers : prev.customers,
            receiptSeq: primary?.receiptNumber ? nextReceiptSeq : nextReceiptSeq + 1,
          };
          stateRef.current = nextStateSnapshot;
          setState(nextStateSnapshot);
          persistIssuedReceiptsImmediately(nextReceipts);
          persistTablesImmediately(prev.tables, nextOrders);
          if (customersChanged) {
            persistCustomersImmediately(nextCustomers);
          }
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
    [addLog, currentStaff, persistCustomersImmediately, persistIssuedReceiptsImmediately, persistTablesImmediately]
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
      const now = new Date().toISOString();
      const full: StaffMember = {
        id: member.id,
        name: member.name,
        initials: member.initials,
        role: member.role,
        title: member.title,
        phone: member.phone?.trim() || undefined,
        pinHash,
        avatarColor: member.avatarColor,
        photoUrl: member.photoUrl,
        active: member.active,
        online: member.online,
        lastActiveAt: now,
        updatedAt: now,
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
      allowDeletesForKeysRef.current.add('staff');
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
      allowDeletesForKeysRef.current.add('tables');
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
      const workspaceId = SHARED_WORKSPACE_ID;
      setDoc(
        doc(db, 'workspaces', workspaceId, 'records', 'table_sections'),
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
      allowDeletesForKeysRef.current.add('tableSections');
      const nextSections = stateRef.current.tableSections.filter((s) => s !== name);
      stateRef.current = { ...stateRef.current, tableSections: nextSections };
      setState(stateRef.current);
      persistSectionsImmediately(nextSections);
      addLog('Deleted Table Section', 'Tables', `Removed area "${name}"`);
      return { ok: true };
    },
    [addLog, currentStaff, persistSectionsImmediately]
  );

  const updateTableLayoutConfig = useCallback(
    (patch: Partial<TableLayoutConfig>): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      // Non-admins can still switch their local viewing mode safely, while admins persist theme/colors globally
      if (!canManage) {
        const safeViewOnly: Partial<TableLayoutConfig> = {};
        if (patch.viewMode) safeViewOnly.viewMode = patch.viewMode;
        if (patch.gridColumns) safeViewOnly.gridColumns = patch.gridColumns;
        if (typeof patch.showChairs === 'boolean') safeViewOnly.showChairs = patch.showChairs;
        if (typeof patch.showLiveBill === 'boolean') safeViewOnly.showLiveBill = patch.showLiveBill;
        if (Object.keys(safeViewOnly).length === 0) {
          return { ok: false, error: 'Only Admin or authorized Managers can customize table themes and status colors.' };
        }
        const merged = normalizeTableLayoutConfig({ ...stateRef.current.tableLayoutConfig, ...safeViewOnly });
        applyRemoteState((prev) => ({ ...prev, tableLayoutConfig: merged }));
        return { ok: true };
      }
      const nextConfig = normalizeTableLayoutConfig({
        ...stateRef.current.tableLayoutConfig,
        ...patch,
      });
      setState((prev) => ({ ...prev, tableLayoutConfig: nextConfig }));
      if (cloudSyncActive && cloudUser && cloudUser.emailVerified) {
        setDoc(
          doc(db, 'workspaces', SHARED_WORKSPACE_ID, 'records', 'table_layout_bundle'),
          {
            ownerUid: cloudUser.uid,
            recordType: 'table_layout',
            payload: {
              tableLayoutConfig: nextConfig,
              tableTemplates: fitArrayToFirestoreSize(stateRef.current.tableTemplates, 25),
            },
            clientUpdatedAt: Date.now(),
            updatedAt: serverTimestamp(),
          },
          { merge: true }
        ).catch(() => {});
      }
      addLog('Updated Table Design', 'Tables', `Theme: ${nextConfig.themeId} · View: ${nextConfig.viewMode}`);
      return { ok: true };
    },
    [addLog, applyRemoteState, cloudSyncActive, cloudUser, currentStaff, setState]
  );

  const saveTableLayoutTemplate = useCallback(
    (name: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can save table templates.' };
      }
      const tpl = buildLayoutTemplate(
        name,
        stateRef.current.tables,
        stateRef.current.tableLayoutConfig,
        currentStaff?.name || 'Admin'
      );
      const nextTemplates = [tpl, ...stateRef.current.tableTemplates].slice(0, 30);
      setState((prev) => ({ ...prev, tableTemplates: nextTemplates }));
      addLog('Saved Table Template', 'Tables', `Saved layout "${tpl.name}" (${tpl.tables.length} tables)`);
      showToast(`Saved template "${tpl.name}"`, 'success');
      return { ok: true };
    },
    [addLog, currentStaff, setState, showToast]
  );

  const applyTableLayoutTemplate = useCallback(
    (templateId: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can apply table templates.' };
      }
      const tpl = stateRef.current.tableTemplates.find((t) => t.id === templateId);
      if (!tpl) return { ok: false, error: 'Template not found.' };
      const nextTables = applyTemplateToTables(stateRef.current.tables, tpl);
      const nextConfig = normalizeTableLayoutConfig({
        ...stateRef.current.tableLayoutConfig,
        ...(tpl.layoutConfig || {}),
      });
      setState((prev) => ({ ...prev, tables: nextTables, tableLayoutConfig: nextConfig }));
      persistTablesImmediately(nextTables);
      addLog('Applied Table Template', 'Tables', `Applied "${tpl.name}" (active orders preserved)`);
      showToast(`Applied "${tpl.name}" — active orders preserved`, 'success');
      return { ok: true };
    },
    [addLog, currentStaff, persistTablesImmediately, setState, showToast]
  );

  const deleteTableLayoutTemplate = useCallback(
    (templateId: string): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can delete table templates.' };
      }
      const target = stateRef.current.tableTemplates.find((t) => t.id === templateId);
      if (!target) return { ok: false, error: 'Template not found.' };
      allowDeletesForKeysRef.current.add('tableTemplates');
      setState((prev) => ({
        ...prev,
        tableTemplates: prev.tableTemplates.filter((t) => t.id !== templateId),
      }));
      addLog('Deleted Table Template', 'Tables', `Removed "${target.name}"`);
      return { ok: true };
    },
    [addLog, currentStaff, setState]
  );

  const updateTablePositionAndSize = useCallback(
    (
      tableId: string,
      geom: { x?: number; y?: number; width?: number; height?: number; rotation?: number }
    ) => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) return;
      const nowIso = new Date().toISOString();
      const nextTables = stateRef.current.tables.map((t) =>
        t.id === tableId
          ? {
              ...t,
              ...(typeof geom.x === 'number' ? { x: geom.x } : {}),
              ...(typeof geom.y === 'number' ? { y: geom.y } : {}),
              ...(typeof geom.width === 'number' ? { width: geom.width } : {}),
              ...(typeof geom.height === 'number' ? { height: geom.height } : {}),
              ...(typeof geom.rotation === 'number' ? { rotation: geom.rotation } : {}),
              updatedAt: nowIso,
            }
          : t
      );
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
    },
    [currentStaff, persistTablesImmediately, setState]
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
              ...(status === 'available' || status === 'cleaning' || status === 'out_of_service'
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

  const toggleTableDisabled = useCallback(
    (tableId: string, disabled: boolean): ActionResult => {
      const canManage =
        currentStaff?.role === 'admin' ||
        currentStaff?.role === 'manager' ||
        Boolean(currentStaff?.permissions.canManageTables);
      if (!canManage) {
        return { ok: false, error: 'Only Admin or authorized Managers can disable or enable tables.' };
      }
      const target = stateRef.current.tables.find((t) => t.id === tableId);
      if (!target) return { ok: false, error: 'Table not found.' };
      if (disabled) {
        const unpaid = stateRef.current.orders.find(
          (o) =>
            (o.id === target.currentOrderId || o.tableId === target.id || o.tableNumber === target.number) &&
            !['paid', 'cancelled', 'refunded'].includes(o.status)
        );
        if (unpaid) {
          return { ok: false, error: `Cannot disable ${target.number}: unpaid order ${unpaid.orderNumber} is open.` };
        }
      }
      const nowIso = new Date().toISOString();
      const nextTables = stateRef.current.tables.map((t) =>
        t.id === tableId
          ? {
              ...t,
              disabled,
              status: (disabled ? 'out_of_service' : t.isVip ? 'vip' : 'available') as TableStatus,
              updatedAt: nowIso,
            }
          : t
      );
      setState((prev) => ({ ...prev, tables: nextTables }));
      persistTablesImmediately(nextTables);
      addLog(disabled ? 'Disabled Table' : 'Enabled Table', 'Tables', `${target.number}`);
      showToast(disabled ? `${target.number} disabled` : `${target.number} re-enabled`, 'info');
      return { ok: true };
    },
    [addLog, currentStaff, persistTablesImmediately, showToast]
  );

  const saveTableDraftCart = useCallback(
    (tableId: string, draft: Omit<TableDraftCart, 'tableId' | 'updatedAt'>) => {
      if (!tableId) return;
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        tableDrafts: {
          ...prev.tableDrafts,
          [tableId]: {
            ...draft,
            tableId,
            updatedAt: nowIso,
            updatedBy: currentStaffRef.current?.name || 'Staff',
          },
        },
      }));
    },
    [setState]
  );

  const clearTableDraftCart = useCallback(
    (tableId: string) => {
      if (!tableId) return;
      const nowIso = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        tableDrafts: {
          ...prev.tableDrafts,
          [tableId]: {
            tableId,
            items: [],
            notes: '',
            discountInput: '',
            customerId: '',
            submissionKey: `draft-${tableId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            updatedAt: nowIso,
            updatedBy: currentStaffRef.current?.name || 'Staff',
          },
        },
      }));
    },
    [setState]
  );

  const ensureAll99Tables = useCallback((): ActionResult => {
    const canManage =
      currentStaff?.role === 'admin' ||
      currentStaff?.role === 'manager' ||
      Boolean(currentStaff?.permissions.canManageTables);
    if (!canManage) {
      return { ok: false, error: 'Only Admin or authorized Managers can regenerate tables to 99.' };
    }
    const upgraded = ensure99Tables(stateRef.current.tables);
    setState((prev) => ({
      ...prev,
      tables: upgraded,
      settings: { ...prev.settings, tables99Initialized: true },
    }));
    persistTablesImmediately(upgraded);
    addLog('Verified 99 Tables', 'Tables', `Ensured T-01..T-99 (${upgraded.length} total tables)`);
    showToast(`All ${upgraded.length} tables (T-01 to T-99) are ready`, 'success');
    return { ok: true };
  }, [addLog, currentStaff, persistTablesImmediately, setState, showToast]);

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
      const discCheck = validateDiscountAgainstRules(
        input.discount || 0,
        subtotal,
        currentStaff.role,
        stateRef.current.businessRules
      );
      if (!discCheck.allowed) {
        return { ok: false, error: discCheck.reason || 'Discount exceeds live policy limit.' };
      }
      const computed = calculateOrderTotals(
        {
          subtotal,
          taxRate: stateRef.current.settings.taxRate,
          discount: discCheck.appliedAmount,
          orderType: input.orderType,
        },
        stateRef.current.businessRules
      );
      const tax = computed.tax;
      const discount = computed.discount;
      const total = computed.total;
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
      const extraTotals = calculateOrderTotals(
        {
          subtotal,
          taxRate: stateRef.current.settings.taxRate,
          orderType: rootOrder.orderType,
        },
        stateRef.current.businessRules
      );
      const tax = extraTotals.tax;
      const total = extraTotals.total;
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
      const liveRules = normalizeBusinessRules(stateRef.current.businessRules);
      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open');
      if (liveRules.cashierRequireShiftOpen && !activeShift) {
        return { ok: false, error: 'Please open a cashier shift first.' };
      }

      if ((input.discount ?? 0) > 0 && !currentStaff.permissions.canApplyDiscounts) {
        return { ok: false, error: 'Discount permission required.' };
      }

      const discCheck = validateDiscountAgainstRules(
        input.discount ?? ord.discount,
        ord.subtotal,
        currentStaff.role,
        liveRules
      );
      if (!discCheck.allowed) {
        return { ok: false, error: discCheck.reason || 'Discount exceeds live policy limit.' };
      }

      const computedPay = calculateOrderTotals(
        {
          subtotal: ord.subtotal,
          taxRate: stateRef.current.settings.taxRate,
          discount: discCheck.appliedAmount,
          orderType: ord.orderType,
          serviceChargeOverride: input.serviceCharge,
          deliveryFeeOverride: input.deliveryFee,
          tip: input.tip ?? ord.tip ?? 0,
        },
        liveRules
      );
      const appliedDiscount = computedPay.discount;
      const appliedService = computedPay.serviceCharge;
      const appliedDelivery = computedPay.deliveryFee;
      const appliedTip = computedPay.tip;
      const finalTotal = computedPay.total;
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
      if (creditPortion > 0 && !liveRules.creditPaymentsEnabled) {
        return { ok: false, error: 'Customer credit checkout is currently disabled by live policy.' };
      }
      if (creditPortion > 0 && !customerId) {
        return { ok: false, error: 'Select a customer account for credit payments.' };
      }

      processedPaymentKeys.current.add(input.idempotencyKey);
      savePaymentKeys(processedPaymentKeys.current);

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
        shiftId: activeShift?.id ?? ord.shiftId,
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
            const nextQty = Number((inv.quantity - d).toFixed(2));
            return {
              ...inv,
              quantity: liveRules.allowNegativeStock ? nextQty : Math.max(0, nextQty),
              updatedAt: now,
            };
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
        fullyPaid && ord.tableId && liveRules.autoClosePaidTables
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
      let creditAuditDetail = '';
      const nextCustomers = customerUpdated
        ? prev.customers.map((c) => {
            if (c.id !== customerId) return c;
            const balanceBefore = Math.max(0, roundMoney(c.balance));
            const balanceAfter =
              creditPortion > 0 ? roundMoney(balanceBefore + creditPortion) : balanceBefore;
            const chargeEntry: CustomerCreditEntry | null =
              creditPortion > 0
                ? {
                    id: `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    type: 'charge',
                    amount: roundMoney(creditPortion),
                    note: `Order ${ord.orderNumber}${ord.tableNumber ? ` · ${ord.tableNumber}` : ''}`,
                    createdAt: now,
                    orderId: ord.id,
                    orderNumber: ord.orderNumber,
                    invoiceNumber: ord.receiptNumber || ord.orderNumber,
                    receiptNumber: ord.receiptNumber,
                    tableNumber: ord.tableNumber,
                    orderType: ord.orderType,
                    items: ord.items.map((it) => ({
                      menuItemId: it.menuItemId,
                      name: it.variantName ? `${it.name} (${it.variantName})` : it.name,
                      qty: it.qty,
                      unitPrice: roundMoney(it.unitPrice),
                      total: roundMoney(it.unitPrice * it.qty),
                      station: it.station,
                      variantName: it.variantName,
                      modifiers: it.modifiers,
                    })),
                    orderTotal: finalTotal,
                    waiterId: ord.waiterId,
                    waiterName: ord.waiterName,
                    cashierId: currentStaff.id,
                    cashierName: currentStaff.name,
                    balanceBefore,
                    balanceAfter,
                    shiftId: activeShift?.id ?? ord.shiftId,
                    idempotencyKey: `cr-${input.idempotencyKey}`,
                  }
                : null;
            if (chargeEntry) {
              creditAuditDetail = ` · Credit charged to ${c.name}: $${creditPortion.toFixed(2)} (Waiter: ${ord.waiterName}, New Bal: $${balanceAfter.toFixed(2)})`;
            }
            return {
              ...c,
              balance: balanceAfter,
              totalSpent: roundMoney(c.totalSpent + input.amount),
              history: chargeEntry ? [chargeEntry, ...c.history] : c.history,
              updatedAt: now,
            };
          })
        : prev.customers;

      const nextShifts = activeShift
        ? prev.shifts.map((s) =>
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
          )
        : prev.shifts;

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
      persistShiftsImmediately(nextShifts);
      if (customerUpdated) {
        persistCustomersImmediately(nextCustomers);
      }

      addLog(
        fullyPaid ? 'Processed Payment' : 'Partial Payment',
        'Cashier',
        `${ord.orderNumber} · $${input.amount.toFixed(2)} via ${input.method.toUpperCase()}${creditAuditDetail}`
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
    (
      customerId: string,
      amount: number,
      note: string,
      options?: { method?: CreditPaymentMethod; idempotencyKey?: string }
    ): ActionResult => {
      if (!canCollectCreditPayments(currentStaff)) {
        return { ok: false, error: 'You do not have permission to collect credit payments.' };
      }
      const cleanAmount = roundMoney(amount);
      if (cleanAmount <= 0) {
        return { ok: false, error: 'Enter a valid payment amount greater than zero.' };
      }
      const target = stateRef.current.customers.find((c) => c.id === customerId);
      if (!target) {
        return { ok: false, error: 'Customer account not found.' };
      }
      const currentBalance = Math.max(0, roundMoney(target.balance));
      if (currentBalance <= 0) {
        return { ok: false, error: `${target.name} has no outstanding credit balance.` };
      }
      if (cleanAmount > roundMoney(currentBalance + 0.01)) {
        return {
          ok: false,
          error: `Amount ($${cleanAmount.toFixed(2)}) exceeds remaining balance ($${currentBalance.toFixed(2)}).`,
        };
      }
      const idemKey =
        options?.idempotencyKey || `cpay-${customerId}-${cleanAmount.toFixed(2)}-${Date.now()}`;
      if (
        processedPaymentKeys.current.has(idemKey) ||
        target.history.some((h) => h.idempotencyKey && h.idempotencyKey === idemKey)
      ) {
        return { ok: false, error: 'Duplicate credit payment prevented.' };
      }

      processedPaymentKeys.current.add(idemKey);
      savePaymentKeys(processedPaymentKeys.current);

      const method: CreditPaymentMethod = options?.method || 'cash';
      const now = new Date().toISOString();
      const applied = Math.min(cleanAmount, currentBalance);
      const balanceAfter = Math.max(0, roundMoney(currentBalance - applied));
      const activeShift = stateRef.current.shifts.find((s) => s.status === 'open') || null;
      const cashierName = currentStaff?.name || 'Staff';
      const cashierId = currentStaff?.id;

      const entry: CustomerCreditEntry = {
        id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        type: 'payment',
        amount: roundMoney(applied),
        note: (note || '').trim() || `Credit settlement (${method.toUpperCase()})`,
        createdAt: now,
        paymentMethod: method,
        cashierId,
        cashierName,
        balanceBefore: currentBalance,
        balanceAfter,
        shiftId: activeShift?.id || null,
        idempotencyKey: idemKey,
      };

      const nextCustomers = stateRef.current.customers.map((c) =>
        c.id === customerId
          ? {
              ...c,
              balance: balanceAfter,
              history: [entry, ...c.history],
              updatedAt: now,
            }
          : c
      );

      const nextShifts = activeShift
        ? stateRef.current.shifts.map((s) => {
            if (s.id !== activeShift.id) return s;
            return {
              ...s,
              cashCollections:
                method === 'cash' ? roundMoney(s.cashCollections + applied) : s.cashCollections,
              cardCollections:
                method === 'card' ? roundMoney(s.cardCollections + applied) : s.cardCollections,
              zaadCollections:
                method === 'zaad' ? roundMoney(s.zaadCollections + applied) : s.zaadCollections,
              edahabCollections:
                method === 'edahab' ? roundMoney(s.edahabCollections + applied) : s.edahabCollections,
              mobileCollections:
                method === 'mobile' ? roundMoney(s.mobileCollections + applied) : s.mobileCollections,
              expectedCash:
                method === 'cash' ? roundMoney(s.expectedCash + applied) : s.expectedCash,
            };
          })
        : stateRef.current.shifts;

      const nextStateSnapshot = {
        ...stateRef.current,
        customers: nextCustomers,
        shifts: nextShifts,
      };
      stateRef.current = nextStateSnapshot;
      setState(nextStateSnapshot);
      persistCustomersImmediately(nextCustomers);
      if (activeShift) {
        persistShiftsImmediately(nextShifts);
      }

      addLog(
        'Collected Credit Payment',
        'Credit Reports',
        `${target.name} · $${applied.toFixed(2)} via ${method.toUpperCase()} · Cashier: ${cashierName} · Remaining: $${balanceAfter.toFixed(2)}${entry.note ? ` · ${entry.note}` : ''}`
      );
      showToast(
        `Credit payment $${applied.toFixed(2)} (${method.toUpperCase()}) recorded for ${target.name}`,
        'success'
      );
      return { ok: true };
    },
    [addLog, currentStaff, persistCustomersImmediately, persistShiftsImmediately, showToast]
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

  // ---------- Media Manager (Unlimited App Limit + Chunked Cloud Sync) ----------

  const upsertMediaAsset = useCallback(
    async (
      asset: MediaAsset,
      fullDataUrl: string,
      onProgress?: (pct: number) => void
    ): Promise<ActionResult> => {
      try {
        onProgress?.(10);
        await saveMediaDataLocal(asset.id, fullDataUrl);

        const chunks = chunkString(fullDataUrl);
        let finalChunkCount = chunks.length;

        if (cloudSyncActive && cloudUser && cloudUser.emailVerified && chunks.length > 0) {
          const workspaceId = SHARED_WORKSPACE_ID;
          for (let i = 0; i < chunks.length; i += 1) {
            const chunkDocId = `media_chunk_${asset.id}_${i}`.slice(0, 128);
            await setDoc(
              doc(db, 'workspaces', workspaceId, 'records', chunkDocId),
              {
                ownerUid: cloudUser.uid,
                recordType: 'media_chunk',
                assetId: asset.id,
                chunkIndex: i,
                totalChunks: chunks.length,
                data: chunks[i],
                updatedAt: serverTimestamp(),
              },
              { merge: true }
            );
            onProgress?.(Math.min(95, Math.round(15 + ((i + 1) / chunks.length) * 80)));
          }
        } else {
          onProgress?.(90);
        }

        const storedAsset: MediaAsset = {
          ...asset,
          chunkCount: finalChunkCount,
          updatedAt: new Date().toISOString(),
        };

        setState((prev) => {
          const exists = prev.mediaAssets.some((m) => m.id === storedAsset.id);
          const nextAssets = exists
            ? prev.mediaAssets.map((m) => (m.id === storedAsset.id ? storedAsset : m))
            : [storedAsset, ...prev.mediaAssets];
          return { ...prev, mediaAssets: nextAssets };
        });

        addLog('Uploaded Media Asset', 'Media Manager', `${storedAsset.name} (${storedAsset.category}, ${finalChunkCount} chunk${finalChunkCount === 1 ? '' : 's'})`.slice(0, 480));
        onProgress?.(100);
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to save media asset.';
        showToast(msg, 'error');
        return { ok: false, error: msg };
      }
    },
    [addLog, cloudSyncActive, cloudUser, setState, showToast]
  );

  const deleteMediaAsset = useCallback(
    async (assetId: string): Promise<ActionResult> => {
      const target = stateRef.current.mediaAssets.find((a) => a.id === assetId);
      if (!target) return { ok: false, error: 'Media asset not found.' };
      try {
        await deleteMediaDataLocal(assetId);
        if (cloudSyncActive && cloudUser && cloudUser.emailVerified && target.chunkCount > 0) {
          const workspaceId = SHARED_WORKSPACE_ID;
          await Promise.all(
            Array.from({ length: target.chunkCount }).map((_, i) =>
              deleteDoc(doc(db, 'workspaces', workspaceId, 'records', `media_chunk_${assetId}_${i}`.slice(0, 128))).catch(() => {})
            )
          );
        }
        allowDeletesForKeysRef.current.add('mediaAssets');
        setState((prev) => ({
          ...prev,
          mediaAssets: prev.mediaAssets.filter((a) => a.id !== assetId),
        }));
        addLog('Deleted Media Asset', 'Media Manager', `Removed ${target.name}`.slice(0, 480));
        showToast(`Deleted "${target.name}"`, 'success');
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not delete media asset.';
        return { ok: false, error: msg };
      }
    },
    [addLog, cloudSyncActive, cloudUser, setState, showToast]
  );

  const resolveMediaAssetUrl = useCallback(
    async (assetId: string): Promise<string | null> => {
      const local = await getMediaDataLocal(assetId);
      if (local) return local;
      const asset = stateRef.current.mediaAssets.find((a) => a.id === assetId);
      if (!asset) return null;

      if (cloudSyncActive && cloudUser && cloudUser.emailVerified && asset.chunkCount > 0) {
        try {
          const workspaceId = SHARED_WORKSPACE_ID;
          const fetched: Array<{ index: number; data: string }> = [];
          for (let i = 0; i < asset.chunkCount; i += 1) {
            const snap = await getDoc(
              doc(db, 'workspaces', workspaceId, 'records', `media_chunk_${assetId}_${i}`.slice(0, 128))
            );
            if (!snap.exists()) break;
            const d = snap.data() as { chunkIndex?: number; data?: string };
            if (typeof d.data === 'string') {
              fetched.push({ index: typeof d.chunkIndex === 'number' ? d.chunkIndex : i, data: d.data });
            }
          }
          if (fetched.length === asset.chunkCount) {
            const full = reassembleChunks(fetched);
            await saveMediaDataLocal(assetId, full);
            return full;
          }
        } catch {
          // fallback to thumbnail
        }
      }
      return asset.thumbnailUrl || null;
    },
    [cloudSyncActive, cloudUser]
  );

  const applyLogoFromMedia = useCallback(
    (asset: MediaAsset): ActionResult => {
      const nowIso = new Date().toISOString();
      updateSettings({ logoDataUrl: asset.thumbnailUrl, logoUpdatedAt: nowIso, logoRemovedAt: undefined });
      addLog('Updated Restaurant Logo', 'Media Manager', `Set logo from "${asset.name}"`.slice(0, 480));
      showToast('Restaurant logo updated across all terminals & receipts', 'success');
      return { ok: true };
    },
    [addLog, showToast, updateSettings]
  );

  const assignMediaToMenuItem = useCallback(
    (asset: MediaAsset, menuItemId: string): ActionResult => {
      const target = stateRef.current.menu.find((m) => m.id === menuItemId);
      if (!target) return { ok: false, error: 'Menu item not found.' };
      setState((prev) => ({
        ...prev,
        menu: prev.menu.map((m) => (m.id === menuItemId ? { ...m, imageUrl: asset.thumbnailUrl } : m)),
      }));
      addLog('Assigned Menu Image', 'Media Manager', `"${asset.name}" -> "${target.name}"`.slice(0, 480));
      showToast(`Image assigned to ${target.name}`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

  const assignMediaToCategory = useCallback(
    (asset: MediaAsset, categoryId: string): ActionResult => {
      const target = stateRef.current.categories.find((c) => c.id === categoryId);
      if (!target) return { ok: false, error: 'Category not found.' };
      setState((prev) => ({
        ...prev,
        categories: prev.categories.map((c) => (c.id === categoryId ? { ...c, imageUrl: asset.thumbnailUrl } : c)),
      }));
      addLog('Assigned Category Image', 'Media Manager', `"${asset.name}" -> "${target.name}"`.slice(0, 480));
      showToast(`Image assigned to ${target.name}`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

  // ---------- AI App Builder & System Update Center ----------

  const addAIHistoryMessage = useCallback(
    (message: AIBuilderMessage) => {
      setState((prev) => ({
        ...prev,
        aiHistory: [...prev.aiHistory, message].slice(-80),
      }));
    },
    [setState]
  );

  // Real-time Server-Sent Events subscription so ALL connected terminals receive live updates automatically
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/live-update/events');
      es.addEventListener('connected', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            connectedTerminals?: number;
            latestRelease?: { version: string; summary: string; businessRules?: BusinessRulesConfig };
          };
          if (typeof payload.connectedTerminals === 'number') {
            setConnectedTerminalsCount(Math.max(1, payload.connectedTerminals));
          }
          if (payload.latestRelease?.version && payload.latestRelease.version !== stateRef.current.appVersion && payload.latestRelease.version !== DEFAULT_APP_VERSION) {
            applyRemoteState((prev) => ({
              ...prev,
              appVersion: payload.latestRelease!.version,
              businessRules: payload.latestRelease!.businessRules
                ? normalizeBusinessRules(payload.latestRelease!.businessRules)
                : prev.businessRules,
            }));
          }
        } catch {
          // ignore malformed SSE packet
        }
      });
      es.addEventListener('terminals_count', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { connectedTerminals?: number };
          if (typeof payload.connectedTerminals === 'number') {
            setConnectedTerminalsCount(Math.max(1, payload.connectedTerminals));
          }
        } catch {
          // ignore
        }
      });
      es.addEventListener('deployment_status', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as { deployment?: DeploymentRecord };
          if (!payload.deployment) return;
          const dep = payload.deployment;
          applyRemoteState((prev) => ({
            ...prev,
            deployments: [dep, ...prev.deployments.filter((d) => d.id !== dep.id)].slice(0, 40),
          }));
        } catch {
          // ignore
        }
      });
      es.addEventListener('release_published', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            release?: { version: string; summary: string; publishedAt: string; businessRules?: BusinessRulesConfig };
            deployment?: DeploymentRecord;
            connectedTerminals?: number;
          };
          if (typeof payload.connectedTerminals === 'number') {
            setConnectedTerminalsCount(Math.max(1, payload.connectedTerminals));
          }
          if (payload.release) {
            const rel = payload.release;
            applyRemoteState((prev) => ({
              ...prev,
              appVersion: rel.version,
              businessRules: rel.businessRules ? normalizeBusinessRules(rel.businessRules) : prev.businessRules,
              deployments: payload.deployment
                ? [payload.deployment, ...prev.deployments.filter((d) => d.id !== payload.deployment!.id)].slice(0, 40)
                : prev.deployments,
            }));
            setLiveUpdateBanner({
              version: rel.version,
              summary: rel.summary,
              at: rel.publishedAt || new Date().toISOString(),
            });
          }
        } catch {
          // ignore
        }
      });
      es.addEventListener('cache_refresh', (evt) => {
        try {
          const payload = JSON.parse((evt as MessageEvent).data) as {
            buildId?: string;
            releaseVersion?: string;
            at?: string;
            triggeredBy?: string;
          };
          void (async () => {
            await purgeOutdatedAppCaches({ forceAll: false });
            const health = await inspectCacheAndSWHealth();
            setLiveUpdateStatus((prev) => ({ ...prev, cacheHealth: health }));
            const targetBuild = payload.buildId || clientBuildRef.current.buildId;
            if (isNewerBuildAvailable(clientBuildRef.current.buildId, payload.buildId)) {
              if (canSafelyAutoRefresh(isCheckoutModalOpen(), !navigator.onLine)) {
                await applyBuildUpdateAndReload(targetBuild, { force: true });
              } else {
                setLiveUpdateBanner({
                  version: payload.releaseVersion || stateRef.current.appVersion,
                  summary: `Cache cleared & new build ready (triggered by ${payload.triggeredBy || 'Admin'}). Tap Apply to refresh without losing your session.`,
                  at: payload.at || new Date().toISOString(),
                  isBuildUpdate: true,
                  buildId: targetBuild,
                });
              }
            } else {
              showToast('Device caches refreshed automatically. Latest version active.', 'info');
            }
          })();
        } catch {
          // ignore
        }
      });
    } catch {
      // SSE unsupported or offline
    }
    return () => {
      es?.close();
    };
  }, [applyRemoteState, showToast]);

  const checkForLiveUpdates = useCallback(async () => {
    setLiveUpdateStatus((prev) => ({ ...prev, checkState: 'checking', lastError: null }));
    try {
      const [manifest, health] = await Promise.all([
        fetchRemoteBuildManifest(),
        inspectCacheAndSWHealth(),
      ]);
      const nowIso = new Date().toISOString();
      if (!manifest) {
        setLiveUpdateStatus((prev) => ({
          ...prev,
          checkState: 'error',
          lastCheckedAt: nowIso,
          lastError: 'Could not reach the live update manifest. Retrying automatically.',
          cacheHealth: health,
        }));
        return;
      }
      const hasNewBuild = isNewerBuildAvailable(clientBuildRef.current.buildId, manifest.buildId);
      setLiveUpdateStatus((prev) => ({
        ...prev,
        remoteManifest: manifest,
        updateAvailable: hasNewBuild,
        checkState: hasNewBuild ? 'update_available' : 'up_to_date',
        lastCheckedAt: nowIso,
        lastError: null,
        cacheHealth: health,
      }));
      if (hasNewBuild) {
        await purgeOutdatedAppCaches({ forceAll: false });
        if (canSafelyAutoRefresh(isCheckoutModalOpen(), typeof navigator !== 'undefined' && !navigator.onLine)) {
          await applyBuildUpdateAndReload(manifest.buildId);
        } else {
          setLiveUpdateBanner({
            version: manifest.releaseVersion || manifest.version,
            summary: 'A new approved version is ready. Finish checkout and apply cleanly without losing your session.',
            at: nowIso,
            isBuildUpdate: true,
            buildId: manifest.buildId,
          });
        }
      }
    } catch (err) {
      setLiveUpdateStatus((prev) => ({
        ...prev,
        checkState: 'error',
        lastCheckedAt: new Date().toISOString(),
        lastError: err instanceof Error ? err.message : 'Update check failed.',
      }));
    }
  }, []);

  const applyPendingBuildUpdate = useCallback(async (force = false) => {
    const targetBuild = liveUpdateStatus.remoteManifest?.buildId || clientBuildRef.current.buildId;
    await applyBuildUpdateAndReload(targetBuild, { force });
  }, [liveUpdateStatus.remoteManifest]);

  const broadcastCacheRefreshAllDevices = useCallback(async (): Promise<{
    ok: boolean;
    error?: string;
    connectedTerminals?: number;
  }> => {
    if (currentStaffRef.current?.role !== 'admin') {
      return { ok: false, error: 'Only Admin can refresh caches across all devices.' };
    }
    try {
      const resp = await fetch('/api/live-update/clear-cache-signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorRole: 'admin',
          actorName: currentStaffRef.current?.name || 'Admin',
        }),
      });
      const data = (await resp.json()) as { ok?: boolean; error?: string; connectedTerminals?: number };
      if (!resp.ok || !data.ok) {
        return { ok: false, error: data.error || 'Could not trigger cache refresh.' };
      }
      await purgeOutdatedAppCaches({ forceAll: false });
      const health = await inspectCacheAndSWHealth();
      setLiveUpdateStatus((prev) => ({ ...prev, cacheHealth: health }));
      showToast(`Sent live cache refresh to ${data.connectedTerminals || 1} connected device(s).`, 'success');
      return { ok: true, connectedTerminals: data.connectedTerminals };
    } catch {
      return { ok: false, error: 'Network error while sending cache refresh signal.' };
    }
  }, [showToast]);

  const restoreLastWorkingServerRelease = useCallback(
    async (reason?: string): Promise<{ ok: boolean; error?: string; version?: string }> => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only Admin can restore the last working version.' };
      }
      try {
        const resp = await fetch('/api/live-update/rollback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorRole: 'admin',
            actorName: currentStaffRef.current?.name || 'Admin',
            reason,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          release?: { version: string; businessRules?: BusinessRulesConfig };
          deployment?: DeploymentRecord;
        };
        if (!resp.ok || !data.ok || !data.release) {
          return { ok: false, error: data.error || 'Could not restore last working version.' };
        }
        applyRemoteState((prev) => ({
          ...prev,
          appVersion: data.release!.version,
          businessRules: data.release!.businessRules
            ? normalizeBusinessRules(data.release!.businessRules)
            : prev.businessRules,
          deployments: data.deployment
            ? [data.deployment, ...prev.deployments.filter((d) => d.id !== data.deployment!.id)].slice(0, 40)
            : prev.deployments,
        }));
        showToast(`Restored last working version v${data.release.version}.`, 'success');
        return { ok: true, version: data.release.version };
      } catch {
        return { ok: false, error: 'Network error while restoring previous version.' };
      }
    },
    [applyRemoteState, showToast]
  );

  // Automatic background version checks: on load, every 60s, on tab refocus, and on reconnect
  useEffect(() => {
    void checkForLiveUpdates();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void checkForLiveUpdates();
      }
    }, 60_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForLiveUpdates();
      }
    };
    const onOnline = () => {
      void checkForLiveUpdates();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnline);
    };
  }, [checkForLiveUpdates]);

  // Register PWA Service Worker in production builds for automatic asset cache updates
  useEffect(() => {
    if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        const updateSW = registerSW({
          immediate: true,
          onNeedRefresh() {
            void (async () => {
              await purgeOutdatedAppCaches({ forceAll: false });
              if (canSafelyAutoRefresh(isCheckoutModalOpen(), !navigator.onLine)) {
                await updateSW(true);
              } else {
                setLiveUpdateBanner({
                  version: stateRef.current.appVersion,
                  summary: 'A new app update is downloaded and ready. Tap Apply after finishing checkout.',
                  at: new Date().toISOString(),
                  isBuildUpdate: true,
                });
              }
            })();
          },
          onRegisteredSW(_url, reg) {
            if (!reg) return;
            window.setInterval(() => {
              void reg.update().catch(() => undefined);
            }, 60_000);
          },
        });
      })
      .catch(() => {
        // Ignore if virtual module unavailable
      });
  }, []);

  const applyAIProposal = useCallback(
    (
      proposal: AIBuilderProposal,
      options?: { messageId?: string; financialAuthorized?: boolean }
    ): ActionResult => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only an authorized Admin can approve AI Builder changes.' };
      }
      const actor = currentStaffRef.current.name;
      const cur = stateRef.current;
      const result = applyProposalChanges(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        proposal,
        actor,
        { isAdmin: true, financialAuthorized: Boolean(options?.financialAuthorized) }
      );
      if (!result.ok || !result.backupSnapshot) {
        return { ok: false, error: result.error || 'Could not apply AI proposal.' };
      }

      setState((prev) => ({
        ...prev,
        settings: result.nextSettings || prev.settings,
        categories: result.nextCategories || prev.categories,
        menu: result.nextMenu || prev.menu,
        staff: result.nextStaff || prev.staff,
        customModules: result.nextCustomModules || prev.customModules,
        navigationOverrides: result.nextNavigationOverrides || prev.navigationOverrides,
        businessRules: result.nextBusinessRules || prev.businessRules,
        appVersion: result.nextVersion || prev.appVersion,
        appVersions: [result.backupSnapshot!, ...prev.appVersions].slice(0, 30),
        aiHistory: prev.aiHistory.map((msg) =>
          msg.proposal && (msg.proposal.id === proposal.id || msg.id === options?.messageId)
            ? {
                ...msg,
                proposal: {
                  ...msg.proposal,
                  status: 'approved',
                  appliedAt: new Date().toISOString(),
                  approvedBy: actor,
                },
              }
            : msg
        ),
      }));

      addLog('AI Builder Update Applied', 'AI Builder', result.auditSummary || `v${proposal.newVersionTag}`);
      showToast(`Applied update v${result.nextVersion} with automatic backup`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

  const deployAIProposalLive = useCallback(
    async (
      proposal: AIBuilderProposal,
      options?: {
        messageId?: string;
        financialAuthorized?: boolean;
        onStatusChange?: (deployment: DeploymentRecord) => void;
      }
    ): Promise<{ ok: boolean; error?: string; deployment?: DeploymentRecord }> => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only an authorized Admin can deploy live updates.' };
      }
      const actor = currentStaffRef.current.name;
      const cur = stateRef.current;

      // Aggregate candidate rule patch & setting assertions for server-side automated test gate
      const candidateRulesPatch: Record<string, unknown> = {};
      let candidateTaxRate: number | undefined;
      let candidateDelayedOrderMinutes: number | undefined;
      const hiddenScreens: string[] = [];

      for (const chg of proposal.changes) {
        const p = chg.payload || {};
        if (chg.kind === 'business_rule') {
          Object.assign(candidateRulesPatch, p);
          if (typeof p.taxRate === 'number') candidateTaxRate = p.taxRate;
        }
        if (chg.kind === 'setting') {
          if (typeof p.taxRate === 'number') candidateTaxRate = p.taxRate;
          if (typeof p.delayedOrderMinutes === 'number') candidateDelayedOrderMinutes = p.delayedOrderMinutes;
        }
        if (chg.kind === 'navigation' && p.hidden === true && typeof p.screenId === 'string') {
          hiddenScreens.push(p.screenId);
        }
      }

      // First run local pre-flight check to build backup snapshot if safe
      const preflight = applyProposalChanges(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        proposal,
        actor,
        { isAdmin: true, financialAuthorized: Boolean(options?.financialAuthorized) }
      );

      // Even if a rule patch looks invalid locally, send to server pipeline so it logs a genuine Failed deployment!
      const localRuleCheck =
        Object.keys(candidateRulesPatch).length > 0 ? validateBusinessRulesPatch(candidateRulesPatch) : { valid: true };

      const pendingDep: DeploymentRecord = {
        id: `dep-local-${Date.now()}`,
        version: proposal.newVersionTag,
        previousVersion: cur.appVersion,
        status: 'Pending',
        summary: proposal.summary,
        source: 'ai_builder',
        triggeredBy: actor,
        startedAt: new Date().toISOString(),
        testChecks: [],
        changesCount: proposal.changes.length,
        touchesFinancialData: proposal.touchesFinancialData,
        backupSnapshotId: preflight.backupSnapshot?.id,
      };
      options?.onStatusChange?.(pendingDep);

      try {
        const resp = await fetch('/api/live-update/deploy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actorRole: 'admin',
            actorName: actor,
            source: 'ai_builder',
            previousVersion: cur.appVersion,
            newVersion: proposal.newVersionTag,
            summary: proposal.summary,
            changesCount: proposal.changes.length,
            touchesFinancialData: proposal.touchesFinancialData,
            financialAuthorized: Boolean(options?.financialAuthorized),
            backupSnapshotId: preflight.backupSnapshot?.id,
            candidateRules: candidateRulesPatch,
            candidateTaxRate,
            candidateDelayedOrderMinutes,
            hiddenScreens,
          }),
        });
        const data = (await resp.json()) as {
          ok?: boolean;
          error?: string;
          deployment?: DeploymentRecord;
          release?: { version: string; businessRules: BusinessRulesConfig; summary: string; publishedAt: string };
        };

        if (data.deployment) {
          options?.onStatusChange?.(data.deployment);
          setState((prev) => ({
            ...prev,
            deployments: [data.deployment!, ...prev.deployments.filter((d) => d.id !== data.deployment!.id)].slice(0, 40),
          }));
        }

        if (!resp.ok || !data.ok) {
          addLog(
            'Live Deployment Failed',
            'Update Engine',
            `Blocked v${proposal.newVersionTag}: ${data.error || 'Automated tests failed'}`.slice(0, 480)
          );
          showToast(data.error || 'Automated tests failed — live website unchanged', 'error');
          return { ok: false, error: data.error || 'Deployment failed automated testing.', deployment: data.deployment };
        }

        if (!preflight.ok || !preflight.backupSnapshot || !localRuleCheck.valid) {
          return { ok: false, error: preflight.error || 'Could not apply changes locally.', deployment: data.deployment };
        }

        const mergedRules = data.release?.businessRules
          ? normalizeBusinessRules({
              ...preflight.nextBusinessRules,
              ...data.release.businessRules,
            })
          : preflight.nextBusinessRules || cur.businessRules;

        setState((prev) => ({
          ...prev,
          settings: preflight.nextSettings || prev.settings,
          categories: preflight.nextCategories || prev.categories,
          menu: preflight.nextMenu || prev.menu,
          staff: preflight.nextStaff || prev.staff,
          customModules: preflight.nextCustomModules || prev.customModules,
          navigationOverrides: preflight.nextNavigationOverrides || prev.navigationOverrides,
          businessRules: mergedRules,
          appVersion: preflight.nextVersion || prev.appVersion,
          appVersions: [preflight.backupSnapshot!, ...prev.appVersions].slice(0, 30),
          deployments: data.deployment
            ? [data.deployment, ...prev.deployments.filter((d) => d.id !== data.deployment!.id)].slice(0, 40)
            : prev.deployments,
          aiHistory: prev.aiHistory.map((msg) =>
            msg.proposal && (msg.proposal.id === proposal.id || msg.id === options?.messageId)
              ? {
                  ...msg,
                  proposal: {
                    ...msg.proposal,
                    status: 'approved',
                    appliedAt: new Date().toISOString(),
                    approvedBy: actor,
                  },
                }
              : msg
          ),
        }));

        setLiveUpdateBanner({
          version: preflight.nextVersion || proposal.newVersionTag,
          summary: proposal.summary,
          at: new Date().toISOString(),
        });
        addLog('Live Update Published', 'Update Engine', `v${preflight.nextVersion} published live to all terminals`.slice(0, 480));
        showToast(`Published v${preflight.nextVersion} live across connected terminals`, 'success');
        return { ok: true, deployment: data.deployment };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Network error during deployment.';
        const failedDep: DeploymentRecord = {
          ...pendingDep,
          status: 'Failed',
          completedAt: new Date().toISOString(),
          errorMessage: msg,
        };
        options?.onStatusChange?.(failedDep);
        setState((prev) => ({
          ...prev,
          deployments: [failedDep, ...prev.deployments].slice(0, 40),
        }));
        showToast(`Deployment failed: ${msg}`, 'error');
        return { ok: false, error: msg, deployment: failedDep };
      }
    },
    [addLog, setState, showToast]
  );

  const rejectAIProposal = useCallback(
    (messageId: string, proposalId: string) => {
      if (currentStaffRef.current?.role !== 'admin') return;
      setState((prev) => ({
        ...prev,
        aiHistory: prev.aiHistory.map((msg) =>
          msg.proposal && (msg.proposal.id === proposalId || msg.id === messageId)
            ? { ...msg, proposal: { ...msg.proposal, status: 'rejected' } }
            : msg
        ),
      }));
      addLog('AI Builder Proposal Rejected', 'AI Builder', `Rejected proposal ${proposalId}`.slice(0, 480));
      showToast('Proposal rejected — no changes applied', 'info');
    },
    [addLog, setState, showToast]
  );

  const createManualBackup = useCallback(
    (label: string, summary = 'Manual configuration & module backup (orders, payments & credits untouched).'): ActionResult => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only Admin can create system backups.' };
      }
      const cur = stateRef.current;
      const snap = createVersionSnapshot(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        {
          label: label.trim() || `Manual Backup v${cur.appVersion}`,
          summary,
          source: 'manual_backup',
          actorName: currentStaffRef.current.name,
        }
      );
      setState((prev) => ({
        ...prev,
        appVersions: [snap, ...prev.appVersions].slice(0, 30),
      }));
      addLog('Created System Backup', 'Update Center', `${snap.label} (v${snap.version})`.slice(0, 480));
      showToast(`Backup saved (${snap.label})`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

  const rollbackAppVersion = useCallback(
    (versionId: string): ActionResult => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only Admin can restore or roll back versions.' };
      }
      const cur = stateRef.current;
      const target = cur.appVersions.find((v) => v.id === versionId);
      if (!target) return { ok: false, error: 'Selected version backup not found.' };

      const restored = rollbackToSnapshot(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        target
      );
      const preRollbackBackup = createVersionSnapshot(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        {
          label: `Pre-rollback snapshot (v${cur.appVersion})`,
          summary: `Automatic safety snapshot before rolling back to ${target.label}`,
          source: 'manual_backup',
          actorName: currentStaffRef.current.name,
        }
      );

      setState((prev) => ({
        ...prev,
        settings: restored.nextSettings,
        categories: restored.nextCategories,
        menu: restored.nextMenu,
        staff: restored.nextStaff,
        customModules: restored.nextCustomModules,
        navigationOverrides: restored.nextNavigationOverrides,
        businessRules: restored.nextBusinessRules,
        appVersion: restored.nextVersion,
        appVersions: [preRollbackBackup, ...prev.appVersions].slice(0, 30),
      }));

      // Broadcast rollback to server SSE hub so all connected terminals synchronize immediately
      void fetch('/api/live-update/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorRole: 'admin',
          actorName: currentStaffRef.current.name,
          source: 'rollback',
          previousVersion: cur.appVersion,
          newVersion: restored.nextVersion,
          summary: `Rollback to ${target.label} (v${target.version})`,
          changesCount: 1,
          touchesFinancialData: true,
          financialAuthorized: true,
          candidateRules: restored.nextBusinessRules,
          candidateTaxRate: restored.nextSettings.taxRate,
        }),
      }).catch(() => {});

      addLog('Rolled Back Version', 'Update Center', `Restored ${target.label} (v${target.version}); financial records preserved`.slice(0, 480));
      showToast(`Restored to v${target.version} (${target.label})`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

  const publishAppUpdate = useCallback(
    (update: AppUpdateEntry): ActionResult => {
      if (currentStaffRef.current?.role !== 'admin') {
        return { ok: false, error: 'Only Admin can publish system updates.' };
      }
      const cur = stateRef.current;
      const backup = createVersionSnapshot(
        {
          settings: cur.settings,
          categories: cur.categories,
          menu: cur.menu,
          staff: cur.staff,
          customModules: cur.customModules,
          navigationOverrides: cur.navigationOverrides,
          businessRules: cur.businessRules,
          appVersion: cur.appVersion,
          appVersions: cur.appVersions,
        },
        {
          label: `Auto-backup before v${update.version}`,
          summary: `Automatic backup before publishing ${update.title}`,
          source: 'update_center',
          actorName: currentStaffRef.current.name,
        }
      );

      const nextRules = update.applyPatch?.businessRules
        ? normalizeBusinessRules({ ...cur.businessRules, ...update.applyPatch.businessRules })
        : cur.businessRules;

      setState((prev) => {
        const nextModules = [...prev.customModules];
        if (update.applyPatch?.customModules) {
          for (const mod of update.applyPatch.customModules) {
            if (!nextModules.some((m) => m.id === mod.id)) {
              nextModules.unshift(mod);
            }
          }
        }
        return {
          ...prev,
          appVersion: update.version,
          businessRules: nextRules,
          settings: {
            ...prev.settings,
            delayedOrderMinutes:
              typeof update.applyPatch?.delayedOrderMinutes === 'number'
                ? update.applyPatch.delayedOrderMinutes
                : prev.settings.delayedOrderMinutes,
            soundAlerts:
              typeof update.applyPatch?.soundAlerts === 'boolean'
                ? update.applyPatch.soundAlerts
                : prev.settings.soundAlerts,
          },
          customModules: nextModules,
          appVersions: [backup, ...prev.appVersions].slice(0, 30),
        };
      });

      void fetch('/api/live-update/deploy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actorRole: 'admin',
          actorName: currentStaffRef.current.name,
          source: 'update_center',
          previousVersion: cur.appVersion,
          newVersion: update.version,
          summary: update.title,
          changesCount: 1,
          touchesFinancialData: Boolean(update.applyPatch?.businessRules),
          financialAuthorized: true,
          candidateRules: nextRules,
          candidateDelayedOrderMinutes: update.applyPatch?.delayedOrderMinutes,
        }),
      }).catch(() => {});

      addLog('Published System Update', 'Update Center', `Updated to v${update.version} — ${update.title}`.slice(0, 480));
      showToast(`Published v${update.version} (${update.title})`, 'success');
      return { ok: true };
    },
    [addLog, setState, showToast]
  );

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
    connectedTerminalsCount,
    connectedDevicesCount,
    connectedDevicesList,
    currentDeviceId: deviceIdRef.current,
    refreshDevices,
    setDeviceBlocked,
    sharedWorkspaceId: SHARED_WORKSPACE_ID,
    sharedRevision,
    sharedSyncMode: cloudSyncActive && sharedHubConnected
      ? 'cloud+live'
      : sharedHubConnected
      ? 'live-hub'
      : 'offline',
    realtimeStatus,
    lastSyncedAt,
    logoMeta,
    uploadPermanentLogo,
    removePermanentLogo,
    updateLogoStorageLimit,
    liveUpdateBanner,
    dismissLiveUpdateBanner,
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
    updateTableLayoutConfig,
    saveTableLayoutTemplate,
    applyTableLayoutTemplate,
    deleteTableLayoutTemplate,
    updateTablePositionAndSize,
    setTableStatus,
    assignWaiterToTable,
    transferTable,
    mergeTables,
    splitTable,
    toggleTableDisabled,
    saveTableDraftCart,
    clearTableDraftCart,
    ensureAll99Tables,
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
    upsertMediaAsset,
    deleteMediaAsset,
    resolveMediaAssetUrl,
    applyLogoFromMedia,
    assignMediaToMenuItem,
    assignMediaToCategory,
    addAIHistoryMessage,
    applyAIProposal,
    deployAIProposalLive,
    rejectAIProposal,
    createManualBackup,
    rollbackAppVersion,
    publishAppUpdate,
    liveUpdateStatus,
    checkForLiveUpdates,
    applyPendingBuildUpdate,
    broadcastCacheRefreshAllDevices,
    restoreLastWorkingServerRelease,
  };

  return <POSContext.Provider value={value}>{children}</POSContext.Provider>;
};

export function usePOS(): POSContextValue {
  const ctx = useContext(POSContext);
  if (!ctx) throw new Error('usePOS must be used inside POSProvider');
  return ctx;
}
