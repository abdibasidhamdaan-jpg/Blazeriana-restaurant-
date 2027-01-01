export type Language = string;
export interface LanguageOption {
  code: string;
  name: string;
  nativeName: string;
  dir: 'ltr' | 'rtl';
  enabled: boolean;
  builtIn?: boolean;
}
export const DEFAULT_LANGUAGES: LanguageOption[] = [
  { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr', enabled: true, builtIn: true },
  { code: 'so', name: 'Somali', nativeName: 'Soomaali', dir: 'ltr', enabled: true, builtIn: true },
  { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl', enabled: true, builtIn: true },
];
export type CurrencyCode = 'USD' | 'SLSH' | 'SOS';
export type StaffRole =
  | 'admin'
  | 'manager'
  | 'cashier'
  | 'waiter'
  | 'kitchen'
  | 'barista'
  | 'inventory'
  | 'accountant'
  | 'view_print';

export type Station = 'kitchen' | 'barista' | 'bakery';
export const DEFAULT_TABLE_SECTIONS = ['Indoor', 'Terrace', 'Garden', 'Private', 'VIP Lounge'] as const;
export type TableSection = string;
export type TableStatus =
  | 'available'
  | 'occupied'
  | 'reserved'
  | 'waiting_payment'
  | 'cleaning'
  | 'out_of_service'
  | 'vip';
export type TableShape = 'round' | 'square' | 'rectangular' | 'vip';
export type TableSize = 'sm' | 'md' | 'lg' | 'xl';
export type TableViewMode = 'grid' | 'floor2d' | 'floor3d';
export type TableThemeId =
  | 'premium_blue'
  | 'dark_luxury'
  | 'modern_green'
  | 'gold_luxury'
  | 'light_modern'
  | 'custom';

export interface TableCustomTheme {
  canvasBg: string;
  canvasGrid: string;
  cardBg: string;
  cardText: string;
  accent: string;
  isDark: boolean;
}

export type TableGridColumns = 6 | 7 | 8;

export type TableDisplayStatus =
  | 'available'
  | 'occupied'
  | 'pending'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'waiting_payment'
  | 'paid'
  | 'reserved'
  | 'cleaning'
  | 'out_of_service'
  | 'vip';

export interface TableDraftCart {
  tableId: string;
  items: OrderItem[];
  notes: string;
  discountInput: string;
  customerId: string;
  submissionKey: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface TableLayoutConfig {
  themeId: TableThemeId;
  viewMode: TableViewMode;
  gridColumns?: TableGridColumns;
  snapToGrid: boolean;
  gridSize: number;
  showChairs: boolean;
  showLiveBill: boolean;
  statusColors: Record<TableStatus, string>;
  customTheme?: TableCustomTheme;
}

export interface TableLayoutTemplate {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string;
  layoutConfig: TableLayoutConfig;
  tables: Array<{
    id: string;
    section: string;
    shape?: TableShape;
    size?: TableSize;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    rotation?: number;
    customColor?: string;
    isVip?: boolean;
    seats?: number;
  }>;
}
export type OrderType = 'dine-in' | 'takeaway' | 'delivery';
export type OrderStatus =
  | 'pending'
  | 'in_progress'
  | 'ready'
  | 'served'
  | 'paid'
  | 'cancelled'
  | 'refunded';
export type PaymentMethod = 'cash' | 'card' | 'mobile' | 'zaad' | 'edahab' | 'credit' | 'split';
export type ScreenId =
  | 'login'
  | 'welcome'
  | 'tables'
  | 'pos'
  | 'cashier'
  | 'kitchen_kds'
  | 'barista_kds'
  | 'view_print'
  | 'central_station'
  | 'admin';

export interface StaffPermissions {
  canLogin: boolean;
  canTakeOrders: boolean;
  canProcessPayments: boolean;
  canApplyDiscounts: boolean;
  canRefund: boolean;
  canViewReports: boolean;
  canPrint: boolean;
  canManageStock: boolean;
  canAccessFinance: boolean;
  canOverrideTableLock: boolean;
  canManageTables: boolean;
  canCreateCustomers: boolean;
  allowedDepartments: ('pos' | 'tables' | 'cashier' | 'kitchen' | 'barista' | 'admin' | 'central' | 'view_print')[];
}

export interface StaffMember {
  id: string;
  name: string;
  initials: string;
  role: StaffRole;
  title: string;
  phone?: string;
  pinHash: string;
  avatarColor: string;
  photoUrl?: string;
  active: boolean;
  online: boolean;
  lastActiveAt: string;
  updatedAt?: string;
  permissions: StaffPermissions;
}

export interface RestaurantTable {
  id: string;
  number: string;
  name?: string;
  section: TableSection;
  seats: number;
  status: TableStatus;
  assignedWaiterId: string | null;
  assignedWaiterName: string | null;
  currentOrderId: string | null;
  mergedWith: string[];
  openedAt: string | null;
  notes?: string;
  disabled?: boolean;
  updatedAt?: string;
  // Advanced Table Design & Positioning
  shape?: TableShape;
  size?: TableSize;
  customColor?: string;
  iconUrl?: string;
  isVip?: boolean;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  rotation?: number;
  seatingStyle?: 'standard' | 'booth' | 'lounge' | 'bar';
}

export interface MenuCategory {
  id: string;
  name: string;
  station: Station;
  sortOrder: number;
  imageUrl?: string;
}

export interface ProductVariant {
  id: string;
  name: string;
  priceDelta: number;
}

export interface ProductModifier {
  id: string;
  name: string;
  price: number;
}

export interface RecipeItem {
  ingredientId: string;
  qty: number;
}

export interface MenuItem {
  id: string;
  name: string;
  categoryId: string;
  price: number;
  station: Station;
  imageUrl?: string;
  accentGradient: string;
  description: string;
  available: boolean;
  variants: ProductVariant[];
  modifiers: ProductModifier[];
  recipe: RecipeItem[];
}

export interface OrderItem {
  id: string;
  menuItemId: string;
  name: string;
  station: Station;
  unitPrice: number;
  qty: number;
  variantName?: string;
  modifiers: string[];
  notes: string;
  completed: boolean;
  itemStatus: 'pending' | 'in_progress' | 'ready';
}

export interface SplitPaymentEntry {
  method: Exclude<PaymentMethod, 'split'>;
  amount: number;
}

export interface Order {
  id: string;
  orderNumber: string;
  idempotencyKey: string;
  orderType: OrderType;
  tableId: string | null;
  tableNumber: string | null;
  waiterId: string;
  waiterName: string;
  customerId?: string | null;
  customerName?: string | null;
  deliveryAddress?: string;
  items: OrderItem[];
  notes: string;
  subtotal: number;
  tax: number;
  discount: number;
  discountReason?: string;
  total: number;
  status: OrderStatus;
  kitchenStatus: 'none' | 'pending' | 'in_progress' | 'ready' | 'completed';
  baristaStatus: 'none' | 'pending' | 'in_progress' | 'ready' | 'completed';
  bakeryStatus: 'none' | 'pending' | 'in_progress' | 'ready' | 'completed';
  paymentMethod?: PaymentMethod;
  splitPayments?: SplitPaymentEntry[];
  paidAmount: number;
  shiftId: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt?: string;
  refundedAt?: string;
  refundReason?: string;
  inventoryDeducted?: boolean;
  isExtraOrder?: boolean;
  priority?: 'normal' | 'high';
  parentOrderId?: string | null;
  parentOrderNumber?: string | null;
  extraOrderSeq?: number;
  tip?: number;
  serviceCharge?: number;
  deliveryFee?: number;
  partySize?: number;
  cashierName?: string;
  receiptNumber?: string;
  transactionId?: string;
  receiptTemplate?: ReceiptTemplateId;
  receiptPaperSize?: ReceiptPaperSize;
  qrVerifyCode?: string;
}

export type ReceiptTemplateId = 'steakhouse' | 'hotel' | 'modern_thermal';
export type ReceiptPaperSize = '58mm' | '80mm' | 'a5' | 'a4' | 'custom';

export interface ReceiptFieldVisibility {
  logo: boolean;
  address: boolean;
  phone: boolean;
  restaurantCode: boolean;
  receiptNumber: boolean;
  transactionId: boolean;
  tableNumber: boolean;
  partySize: boolean;
  customerName: boolean;
  customerPhone: boolean;
  waiterName: boolean;
  cashierName: boolean;
  orderType: boolean;
  dateTime: boolean;
  unitPrice: boolean;
  foodDrinksBreakdown: boolean;
  extraOrdersBreakdown: boolean;
  subtotal: boolean;
  serviceFee: boolean;
  tax: boolean;
  discount: boolean;
  deliveryFee: boolean;
  tip: boolean;
  paidBalance: boolean;
  dualCurrency: boolean;
  signature: boolean;
  qrCode: boolean;
  footer: boolean;
}

export interface ReceiptConfig {
  defaultTemplate: ReceiptTemplateId;
  paperSize: ReceiptPaperSize;
  customPaperWidthMm: number;
  customPaperHeightMm: number;
  restaurantCode: string;
  serviceChargeRate: number; // %
  deliveryFee: number; // flat USD
  showSignature: boolean;
  showQrCode: boolean;
  warmIvoryPaper: boolean; // Template 1 ivory vs crisp white
  steakhouseFooter: string;
  hotelFooter: string;
  modernFooter: string;
  fields: ReceiptFieldVisibility;
}

export const DEFAULT_RECEIPT_FIELDS: ReceiptFieldVisibility = {
  logo: true,
  address: true,
  phone: true,
  restaurantCode: true,
  receiptNumber: true,
  transactionId: true,
  tableNumber: true,
  partySize: true,
  customerName: true,
  customerPhone: true,
  waiterName: true,
  cashierName: true,
  orderType: true,
  dateTime: true,
  unitPrice: true,
  foodDrinksBreakdown: true,
  extraOrdersBreakdown: true,
  subtotal: true,
  serviceFee: true,
  tax: true,
  discount: true,
  deliveryFee: true,
  tip: true,
  paidBalance: true,
  dualCurrency: true,
  signature: true,
  qrCode: true,
  footer: true,
};

export const DEFAULT_RECEIPT_CONFIG: ReceiptConfig = {
  defaultTemplate: 'steakhouse',
  paperSize: '80mm',
  customPaperWidthMm: 80,
  customPaperHeightMm: 240,
  restaurantCode: 'HR-001',
  serviceChargeRate: 0,
  deliveryFee: 2,
  showSignature: true,
  showQrCode: true,
  warmIvoryPaper: true,
  steakhouseFooter: 'We appreciate your visit — Thank you!',
  hotelFooter: 'THANK YOU FOR CHOOSING HAMDAAN RESTAURANT',
  modernFooter: 'THANK YOU',
  fields: { ...DEFAULT_RECEIPT_FIELDS },
};

export interface IssuedReceipt {
  id: string;
  receiptNumber: string;
  transactionId: string;
  qrVerifyCode: string;
  templateId: ReceiptTemplateId;
  paperSize: ReceiptPaperSize;
  customPaperWidthMm?: number;
  customPaperHeightMm?: number;
  orderIds: string[];
  orderNumbers: string[];
  orderType: OrderType;
  tableNumber: string | null;
  partySize: number;
  waiterName: string;
  cashierName: string;
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  foodDrinksTotal: number;
  extraOrdersTotal: number;
  subtotal: number;
  serviceFee: number;
  taxRate: number;
  tax: number;
  discount: number;
  deliveryFee: number;
  tip: number;
  total: number;
  paidAmount: number;
  balanceDue: number;
  paymentMethod?: PaymentMethod;
  splitPayments?: SplitPaymentEntry[];
  currency: CurrencyCode;
  exchangeRate: number;
  status: 'paid' | 'partial' | 'unpaid';
  isPreliminary?: boolean;
  billType?: 'preliminary' | 'final';
  restaurantSnapshot: {
    name: string;
    address: string;
    phone: string;
    code: string;
    logoDataUrl: string;
    header: string;
    footer: string;
    warmIvoryPaper: boolean;
    showSignature: boolean;
    showQrCode: boolean;
    fields: ReceiptFieldVisibility;
  };
  issuedAt: string;
}

export type PrintJobStatus = 'idle' | 'printing' | 'printed' | 'error';

export interface PrintHistoryEntry {
  id: string;
  receiptNumber: string;
  billType: 'preliminary' | 'final';
  templateId: ReceiptTemplateId;
  paperSize: ReceiptPaperSize;
  cashierName: string;
  status: 'printed' | 'error';
  method: 'browser' | 'bridge';
  errorMessage?: string;
  printedAt: string;
}

export interface CashierShift {
  id: string;
  cashierId: string;
  cashierName: string;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt?: string;
  openingBalance: number;
  totalSales: number;
  cashCollections: number;
  cardCollections: number;
  mobileCollections: number;
  zaadCollections: number;
  edahabCollections: number;
  creditCollections: number;
  refundsTotal: number;
  discountsTotal: number;
  expectedCash: number;
  actualCash?: number;
  cashDifference?: number;
  closingBalance?: number;
  orderCount: number;
}

export interface Supplier {
  id: string;
  name: string;
  contact: string;
  phone: string;
  category: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  minAlert: number;
  costPerUnit: number;
  category: string;
  supplierId?: string;
  wastageTotal: number;
  updatedAt: string;
}

export interface PurchaseRecord {
  id: string;
  ingredientId: string;
  ingredientName: string;
  supplierName: string;
  qty: number;
  unitCost: number;
  totalCost: number;
  paymentMethod: string;
  createdAt: string;
}

export type CreditPaymentMethod = 'cash' | 'card' | 'zaad' | 'edahab' | 'mobile';
export type CreditStatus = 'paid' | 'partial' | 'unpaid';

export interface CreditLineItem {
  menuItemId?: string;
  name: string;
  qty: number;
  unitPrice: number;
  total: number;
  station?: Station;
  variantName?: string;
  modifiers?: string[];
}

export interface CustomerCreditEntry {
  id: string;
  type: 'charge' | 'payment';
  amount: number;
  note: string;
  createdAt: string;
  orderId?: string;
  orderNumber?: string;
  invoiceNumber?: string;
  receiptNumber?: string;
  tableNumber?: string | null;
  orderType?: OrderType;
  items?: CreditLineItem[];
  orderTotal?: number;
  waiterId?: string;
  waiterName?: string;
  cashierId?: string;
  cashierName?: string;
  paymentMethod?: CreditPaymentMethod;
  balanceBefore?: number;
  balanceAfter?: number;
  shiftId?: string | null;
  idempotencyKey?: string;
}

export interface Customer {
  id: string;
  customerCode?: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes?: string;
  creditLimit: number;
  balance: number;
  totalSpent: number;
  history: CustomerCreditEntry[];
  createdAt: string;
  updatedAt?: string;
}

export interface Reservation {
  id: string;
  customerName: string;
  phone: string;
  tableId: string;
  tableNumber: string;
  date: string;
  time: string;
  guests: number;
  status: 'confirmed' | 'seated' | 'completed' | 'cancelled';
  notes: string;
  createdAt: string;
}

export interface ExpenseRecord {
  id: string;
  category: string;
  description: string;
  amount: number;
  paymentMethod: string;
  receiptRef: string;
  receiptDataUrl?: string;
  date: string;
  createdBy: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  module: string;
  details: string;
  createdAt: string;
}

export interface ActiveTerminal {
  id: string;
  label: string;
  type: 'waiter' | 'cashier' | 'kitchen' | 'barista' | 'central' | 'admin' | 'view_print';
  staffName: string;
  lastSeenAt: string;
}

export interface SystemNotification {
  id: string;
  title: string;
  body: string;
  kind: 'info' | 'ready' | 'alert' | 'order';
  read: boolean;
  createdAt: string;
}

export interface ThemePreset {
  id: string;
  name: string;
  primary: string;
  primaryHover: string;
  accentStart: string;
  accentEnd: string;
  navy: string;
}

export interface RestaurantSettings {
  restaurantName: string;
  appName: string;
  location: string;
  phone: string;
  logoDataUrl: string;
  logoStoragePath?: string;
  logoMimeType?: string;
  logoSizeBytes?: number;
  logoOriginalName?: string;
  logoUpdatedAt?: string;
  logoRemovedAt?: string;
  maxLogoSizeMb?: number;
  currency: CurrencyCode;
  exchangeRate: number; // 1 USD -> SLSH/SOS
  taxRate: number; // %
  language: Language;
  availableLanguages?: LanguageOption[];
  customTranslations?: Record<string, Record<string, string>>;
  themeId: string;
  customPrimary: string;
  customAccentStart: string;
  customAccentEnd: string;
  darkMode: boolean;
  receiptHeader: string;
  receiptFooter: string;
  receiptConfig?: ReceiptConfig;
  autoPrintReceipt: boolean;
  soundAlerts: boolean;
  delayedOrderMinutes: number;
  centralPinHash: string;
  viewPrintPinHash: string;
  tables99Initialized?: boolean;
  appSharing?: {
    customOfficialUrl?: string;
    verifiedProductionUrl?: string;
    verifiedAt?: string;
    disabledLinks: string[];
    whatsappTemplate: string;
    updatedAt?: string;
    updatedBy?: string;
    qrAccess?: {
      qrId: string;
      version: number;
      accessToken: string;
      mode: 'permanent' | 'protected';
      targetLinkId: string;
      title: string;
      subtitle: string;
      foregroundColor: string;
      includeLogo: boolean;
      invalidateOldTokens: boolean;
      generatedAt: string;
      generatedBy: string;
    };
  };
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'royal-navy',
    name: 'Royal Navy & Violet',
    primary: '#2563EB',
    primaryHover: '#1D4ED8',
    accentStart: '#7C3AED',
    accentEnd: '#4F46E5',
    navy: '#0F172A',
  },
  {
    id: 'sapphire-indigo',
    name: 'Sapphire & Indigo',
    primary: '#0284C7',
    primaryHover: '#0369A1',
    accentStart: '#6366F1',
    accentEnd: '#3B82F6',
    navy: '#0C1A33',
  },
  {
    id: 'ocean-emerald',
    name: 'Deep Ocean & Teal',
    primary: '#0D9488',
    primaryHover: '#0F766E',
    accentStart: '#2563EB',
    accentEnd: '#0D9488',
    navy: '#0A1926',
  },
  {
    id: 'midnight-plum',
    name: 'Midnight & Amethyst',
    primary: '#7C3AED',
    primaryHover: '#6D28D9',
    accentStart: '#9333EA',
    accentEnd: '#4F46E5',
    navy: '#130F26',
  },
];

export const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, StaffPermissions> = {
  admin: {
    canLogin: true,
    canTakeOrders: true,
    canProcessPayments: true,
    canApplyDiscounts: true,
    canRefund: true,
    canViewReports: true,
    canPrint: true,
    canManageStock: true,
    canAccessFinance: true,
    canOverrideTableLock: true,
    canManageTables: true,
    canCreateCustomers: true,
    allowedDepartments: ['pos', 'tables', 'cashier', 'kitchen', 'barista', 'admin', 'central', 'view_print'],
  },
  manager: {
    canLogin: true,
    canTakeOrders: true,
    canProcessPayments: true,
    canApplyDiscounts: true,
    canRefund: true,
    canViewReports: true,
    canPrint: true,
    canManageStock: true,
    canAccessFinance: true,
    canOverrideTableLock: true,
    canManageTables: true,
    canCreateCustomers: true,
    allowedDepartments: ['pos', 'tables', 'cashier', 'kitchen', 'barista', 'admin', 'central', 'view_print'],
  },
  cashier: {
    canLogin: true,
    canTakeOrders: true,
    canProcessPayments: true,
    canApplyDiscounts: true,
    canRefund: false,
    canViewReports: true,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: true,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: true,
    allowedDepartments: ['pos', 'tables', 'cashier', 'view_print'],
  },
  waiter: {
    canLogin: true,
    canTakeOrders: true,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: false,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: false,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['pos', 'tables'],
  },
  kitchen: {
    canLogin: true,
    canTakeOrders: false,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: false,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: false,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['kitchen', 'view_print'],
  },
  barista: {
    canLogin: true,
    canTakeOrders: false,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: false,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: false,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['barista', 'view_print'],
  },
  inventory: {
    canLogin: true,
    canTakeOrders: false,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: true,
    canPrint: true,
    canManageStock: true,
    canAccessFinance: false,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['admin'],
  },
  accountant: {
    canLogin: true,
    canTakeOrders: false,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: true,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: true,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['admin', 'view_print'],
  },
  view_print: {
    canLogin: true,
    canTakeOrders: false,
    canProcessPayments: false,
    canApplyDiscounts: false,
    canRefund: false,
    canViewReports: false,
    canPrint: true,
    canManageStock: false,
    canAccessFinance: false,
    canOverrideTableLock: false,
    canManageTables: false,
    canCreateCustomers: false,
    allowedDepartments: ['view_print'],
  },
};

export function formatMoney(amountUsd: number, currency: CurrencyCode, exchangeRate: number): string {
  if (currency === 'USD') {
    return `$${amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }
  const converted = Math.round(amountUsd * exchangeRate);
  return `${converted.toLocaleString('en-US')} ${currency}`;
}

export function formatElapsed(isoString: string | null): string {
  if (!isoString) return '0m';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 60000));
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${m}m`;
}

// ---------- Media Manager & Storage Types ----------

export type MediaCategory =
  | 'logo'
  | 'menu'
  | 'food'
  | 'drinks'
  | 'category'
  | 'banner'
  | 'other';

export interface MediaAsset {
  id: string;
  name: string;
  mimeType: string;
  category: MediaCategory;
  originalSize: number;
  optimizedSize: number;
  width: number;
  height: number;
  chunkCount: number;
  thumbnailUrl: string;
  altText?: string;
  linkedEntityId?: string;
  uploadedBy: string;
  createdAt: string;
  updatedAt: string;
}

// ---------- AI App Builder & Update Center Types ----------

export interface CustomDashboardModule {
  id: string;
  title: string;
  description: string;
  target: 'admin' | 'welcome' | 'pos';
  kind: 'kpi' | 'action_link' | 'note_card' | 'quick_report';
  accentColor: string;
  valueText?: string;
  actionScreen?: ScreenId;
  createdAt: string;
  createdBy: string;
}

export interface NavigationOverride {
  label?: string;
  hidden?: boolean;
}

export type NavigationOverrides = Partial<Record<ScreenId, NavigationOverride>>;

export type AIBuilderChangeKind =
  | 'theme'
  | 'branding'
  | 'navigation'
  | 'custom_module'
  | 'remove_module'
  | 'menu_item'
  | 'menu_category'
  | 'staff_permission'
  | 'business_rule'
  | 'setting'
  | 'diagnostic';

export interface AIBuilderChange {
  id: string;
  kind: AIBuilderChangeKind;
  title: string;
  description: string;
  targetKey: string;
  beforePreview?: string;
  afterPreview?: string;
  touchesFinancialData: boolean;
  payload: Record<string, unknown>;
}

export interface AIBuilderProposal {
  id: string;
  summary: string;
  reasoning: string;
  riskLevel: 'low' | 'medium' | 'high';
  touchesFinancialData: boolean;
  newVersionTag: string;
  changes: AIBuilderChange[];
  createdAt: string;
  status: 'pending' | 'approved' | 'rejected' | 'staged';
  appliedAt?: string;
  approvedBy?: string;
}

export interface AIBuilderMessage {
  id: string;
  role: 'admin' | 'assistant' | 'system';
  content: string;
  createdAt: string;
  actorName?: string;
  proposal?: AIBuilderProposal;
  error?: string;
}

export interface AppVersionSnapshotData {
  settings: {
    restaurantName: string;
    appName: string;
    location: string;
    phone: string;
    logoDataUrl: string;
    themeId: string;
    customPrimary: string;
    customAccentStart: string;
    customAccentEnd: string;
    darkMode: boolean;
    receiptHeader: string;
    receiptFooter: string;
    delayedOrderMinutes: number;
    soundAlerts: boolean;
    autoPrintReceipt: boolean;
    taxRate?: number;
  };
  businessRules?: import('../lib/businessRules').BusinessRulesConfig;
  customModules: CustomDashboardModule[];
  navigationOverrides: NavigationOverrides;
  categories: MenuCategory[];
  menu: MenuItem[];
  staffPermissionsById: Record<string, StaffPermissions>;
}

export interface AppVersionSnapshot {
  id: string;
  version: string;
  label: string;
  source: 'ai_builder' | 'update_center' | 'manual_backup';
  summary: string;
  createdAt: string;
  createdBy: string;
  snapshotData: AppVersionSnapshotData;
}

export interface AppUpdateEntry {
  id: string;
  version: string;
  title: string;
  releasedAt: string;
  summary: string;
  highlights: string[];
  kind: 'feature' | 'security' | 'performance';
  applyPatch?: {
    customModules?: CustomDashboardModule[];
    delayedOrderMinutes?: number;
    soundAlerts?: boolean;
    businessRules?: Partial<import('../lib/businessRules').BusinessRulesConfig>;
  };
}

// ---------- Live Update & Automated Deployment Pipeline Types ----------

export type DeploymentStatus = 'Pending' | 'Testing' | 'Deploying' | 'Published' | 'Failed';

export interface DeploymentStepLog {
  name: string;
  passed: boolean;
  detail: string;
}

export interface DeploymentRecord {
  id: string;
  version: string;
  previousVersion: string;
  status: DeploymentStatus;
  summary: string;
  source: 'ai_builder' | 'update_center' | 'rollback';
  triggeredBy: string;
  startedAt: string;
  completedAt?: string;
  testChecks: DeploymentStepLog[];
  errorMessage?: string;
  changesCount: number;
  touchesFinancialData: boolean;
  backupSnapshotId?: string;
}

export interface LiveReleaseBundle {
  version: string;
  publishedAt: string;
  publishedBy: string;
  summary: string;
  businessRules: import('../lib/businessRules').BusinessRulesConfig;
  deploymentId?: string;
}
