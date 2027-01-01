import {
  Order,
  TableDisplayStatus,
  TableGridColumns,
  TableLayoutConfig,
  TableLayoutTemplate,
  TableShape,
  TableSize,
  TableStatus,
  TableThemeId,
  RestaurantTable,
} from '../types/pos';

export interface TableStatusStyle {
  label: string;
  shortLabel: string;
  color: string;
  softBg: string;
  textColor: string;
  description: string;
}

export const ALL_TABLE_STATUSES: readonly TableStatus[] = [
  'available',
  'occupied',
  'reserved',
  'waiting_payment',
  'cleaning',
  'out_of_service',
  'vip',
];

export const DEFAULT_TABLE_STATUS_COLORS: Record<TableStatus, string> = {
  available: '#10B981', // Green
  occupied: '#EF4444', // Red
  reserved: '#3B82F6', // Blue
  waiting_payment: '#F97316', // Orange
  cleaning: '#A855F7', // Purple
  out_of_service: '#64748B', // Grey
  vip: '#D97706', // Gold
};

export const TABLE_STATUS_LABELS: Record<TableStatus, { label: string; shortLabel: string; description: string }> = {
  available: { label: 'Available', shortLabel: 'OPEN', description: 'Ready to seat guests' },
  occupied: { label: 'Occupied', shortLabel: 'BUSY', description: 'Active guests & open order' },
  reserved: { label: 'Reserved', shortLabel: 'RSVD', description: 'Held for reservation' },
  waiting_payment: { label: 'Waiting for Payment', shortLabel: 'PAY', description: 'Bill printed / awaiting settlement' },
  cleaning: { label: 'Cleaning', shortLabel: 'CLEAN', description: 'Resetting & sanitizing' },
  out_of_service: { label: 'Out of Service', shortLabel: 'OOS', description: 'Temporarily closed' },
  vip: { label: 'VIP', shortLabel: 'VIP', description: 'Priority lounge table' },
};

export const CORE_8_DISPLAY_STATUSES: readonly TableDisplayStatus[] = [
  'available',
  'occupied',
  'pending',
  'preparing',
  'ready',
  'served',
  'waiting_payment',
  'paid',
];

export const TABLE_DISPLAY_STATUS_META: Record<
  TableDisplayStatus,
  { label: string; shortLabel: string; color: string }
> = {
  available: { label: 'Available', shortLabel: 'OPEN', color: '#10B981' },
  occupied: { label: 'Occupied', shortLabel: 'OCC', color: '#EF4444' },
  pending: { label: 'Pending', shortLabel: 'PEND', color: '#3B82F6' },
  preparing: { label: 'Preparing', shortLabel: 'PREP', color: '#F59E0B' },
  ready: { label: 'Ready', shortLabel: 'READY', color: '#14B8A6' },
  served: { label: 'Served', shortLabel: 'SERVD', color: '#6366F1' },
  waiting_payment: { label: 'Payment Pending', shortLabel: 'PAY', color: '#F97316' },
  paid: { label: 'Paid', shortLabel: 'PAID', color: '#22C55E' },
  reserved: { label: 'Reserved', shortLabel: 'RSVD', color: '#0EA5E9' },
  cleaning: { label: 'Cleaning', shortLabel: 'CLEAN', color: '#A855F7' },
  out_of_service: { label: 'Disabled', shortLabel: 'OFF', color: '#64748B' },
  vip: { label: 'VIP', shortLabel: 'VIP', color: '#D97706' },
};

export function resolveTableDisplayStatus(
  tb: RestaurantTable,
  unpaidOrders: Order[],
  billPrinted: boolean,
  hasRecentPaidOrder: boolean
): TableDisplayStatus {
  if (tb.disabled || tb.status === 'out_of_service') return 'out_of_service';
  if (unpaidOrders.length > 0) {
    if (tb.status === 'waiting_payment' || billPrinted) return 'waiting_payment';
    if (unpaidOrders.some((o) => o.status === 'ready')) return 'ready';
    if (unpaidOrders.some((o) => o.status === 'in_progress')) return 'preparing';
    if (unpaidOrders.some((o) => o.status === 'served')) return 'served';
    if (unpaidOrders.some((o) => o.status === 'pending')) return 'pending';
    return 'occupied';
  }
  if (tb.status === 'reserved') return 'reserved';
  if (tb.status === 'cleaning') return 'cleaning';
  if (hasRecentPaidOrder) return 'paid';
  if (tb.isVip || tb.status === 'vip') return 'vip';
  return 'available';
}

export function sectionForTableNumber(num: number): string {
  if (num <= 40) return 'Indoor';
  if (num <= 60) return 'Terrace';
  if (num <= 75) return 'Garden';
  if (num <= 87) return 'Private';
  return 'VIP Lounge';
}

export function formatStandardTableNumber(num: number): string {
  return `T-${String(num).padStart(2, '0')}`;
}

export function ensure99Tables(existingTables: RestaurantTable[]): RestaurantTable[] {
  const existingNumbers = new Set<string>();
  const existingIds = new Set<string>();
  const result = existingTables.map((tb) => {
    existingNumbers.add(tb.number.trim().toUpperCase());
    existingIds.add(tb.id);
    return tb;
  });

  if (result.length >= 99) return result;

  const nowIso = new Date().toISOString();
  for (let i = 1; i <= 99; i += 1) {
    if (result.length >= 99) break;
    const number = formatStandardTableNumber(i);
    if (existingNumbers.has(number.toUpperCase())) continue;
    let id = `t-${i}`;
    if (existingIds.has(id)) {
      id = `t-auto-${i}`;
    }
    const section = sectionForTableNumber(i);
    const isVip = section === 'VIP Lounge';
    const seats = isVip ? 8 : section === 'Garden' ? 6 : 4;
    result.push({
      id,
      number,
      section,
      seats,
      status: isVip ? 'vip' : 'available',
      assignedWaiterId: null,
      assignedWaiterName: null,
      currentOrderId: null,
      mergedWith: [],
      openedAt: null,
      shape: isVip ? 'vip' : section === 'Terrace' ? 'round' : 'square',
      size: 'md',
      isVip,
      updatedAt: nowIso,
    });
    existingNumbers.add(number.toUpperCase());
    existingIds.add(id);
  }

  return result;
}

export function getGridColumnsClass(cols: TableGridColumns | undefined): string {
  if (cols === 8) {
    return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-8';
  }
  if (cols === 7) {
    return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7';
  }
  return 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6';
}

export interface TableThemePreset {
  id: TableThemeId;
  name: string;
  description: string;
  canvasBg: string;
  canvasGrid: string;
  cardBg: string;
  cardText: string;
  headerBg: string;
  accent: string;
  isDark: boolean;
}

export const TABLE_THEMES: Record<TableThemeId, TableThemePreset> = {
  premium_blue: {
    id: 'premium_blue',
    name: 'Premium Blue',
    description: 'Crisp executive slate & cobalt blue',
    canvasBg: '#EEF4FF',
    canvasGrid: '#CBD5E1',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    headerBg: '#0F172A',
    accent: '#2563EB',
    isDark: false,
  },
  dark_luxury: {
    id: 'dark_luxury',
    name: 'Dark Luxury',
    description: 'Obsidian midnight with royal indigo glow',
    canvasBg: '#0B1221',
    canvasGrid: '#1E293B',
    cardBg: '#131E36',
    cardText: '#F8FAFC',
    headerBg: '#050A14',
    accent: '#6366F1',
    isDark: true,
  },
  modern_green: {
    id: 'modern_green',
    name: 'Modern Green',
    description: 'Botanical emerald & fresh mint surfaces',
    canvasBg: '#ECFDF5',
    canvasGrid: '#A7F3D0',
    cardBg: '#FFFFFF',
    cardText: '#064E3B',
    headerBg: '#064E3B',
    accent: '#059669',
    isDark: false,
  },
  gold_luxury: {
    id: 'gold_luxury',
    name: 'Gold Luxury',
    description: 'Warm espresso & brushed champagne gold',
    canvasBg: '#1C1610',
    canvasGrid: '#3E3122',
    cardBg: '#271F17',
    cardText: '#FEF3C7',
    headerBg: '#120E0A',
    accent: '#D97706',
    isDark: true,
  },
  light_modern: {
    id: 'light_modern',
    name: 'Light Modern',
    description: 'Clean airy porcelain white & soft borders',
    canvasBg: '#F8FAFC',
    canvasGrid: '#E2E8F0',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    headerBg: '#1E293B',
    accent: '#0EA5E9',
    isDark: false,
  },
  custom: {
    id: 'custom',
    name: 'Custom Theme',
    description: 'Admin-defined canvas, surface & accent palette',
    canvasBg: '#F1F5F9',
    canvasGrid: '#CBD5E1',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    headerBg: '#0F172A',
    accent: '#7C3AED',
    isDark: false,
  },
};

export const TABLE_SIZE_DIMENSIONS: Record<TableSize, { width: number; height: number; label: string }> = {
  sm: { width: 150, height: 118, label: 'Small (S)' },
  md: { width: 184, height: 138, label: 'Medium (M)' },
  lg: { width: 224, height: 156, label: 'Large (L)' },
  xl: { width: 268, height: 174, label: 'Grand (XL)' },
};

export const TABLE_SHAPE_OPTIONS: { id: TableShape; label: string }[] = [
  { id: 'square', label: 'Square' },
  { id: 'round', label: 'Round' },
  { id: 'rectangular', label: 'Rectangular' },
  { id: 'vip', label: 'VIP Lounge' },
];

export const DEFAULT_TABLE_LAYOUT_CONFIG: TableLayoutConfig = {
  themeId: 'premium_blue',
  viewMode: 'grid',
  gridColumns: 6,
  snapToGrid: true,
  gridSize: 16,
  showChairs: true,
  showLiveBill: true,
  statusColors: { ...DEFAULT_TABLE_STATUS_COLORS },
  customTheme: {
    canvasBg: '#F1F5F9',
    canvasGrid: '#CBD5E1',
    cardBg: '#FFFFFF',
    cardText: '#0F172A',
    accent: '#7C3AED',
    isDark: false,
  },
};

export function normalizeTableLayoutConfig(raw?: Partial<TableLayoutConfig> | null): TableLayoutConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_TABLE_LAYOUT_CONFIG,
      statusColors: { ...DEFAULT_TABLE_STATUS_COLORS },
      customTheme: { ...DEFAULT_TABLE_LAYOUT_CONFIG.customTheme! },
    };
  }
  const themeId: TableThemeId = raw.themeId && raw.themeId in TABLE_THEMES ? raw.themeId : 'premium_blue';
  const viewMode =
    raw.viewMode === 'grid' || raw.viewMode === 'floor2d' || raw.viewMode === 'floor3d'
      ? raw.viewMode
      : 'grid';
  const gridColumns: TableGridColumns =
    raw.gridColumns === 7 || raw.gridColumns === 8 ? raw.gridColumns : 6;
  const safeColors: Record<TableStatus, string> = { ...DEFAULT_TABLE_STATUS_COLORS };
  if (raw.statusColors && typeof raw.statusColors === 'object') {
    for (const st of ALL_TABLE_STATUSES) {
      const candidate = raw.statusColors[st];
      if (typeof candidate === 'string' && /^#[0-9a-fA-F]{6}$/.test(candidate.trim())) {
        safeColors[st] = candidate.trim();
      }
    }
  }
  return {
    themeId,
    viewMode,
    gridColumns,
    snapToGrid: typeof raw.snapToGrid === 'boolean' ? raw.snapToGrid : true,
    gridSize: typeof raw.gridSize === 'number' && raw.gridSize >= 8 && raw.gridSize <= 48 ? raw.gridSize : 16,
    showChairs: typeof raw.showChairs === 'boolean' ? raw.showChairs : true,
    showLiveBill: typeof raw.showLiveBill === 'boolean' ? raw.showLiveBill : true,
    statusColors: safeColors,
    customTheme: {
      canvasBg: raw.customTheme?.canvasBg || DEFAULT_TABLE_LAYOUT_CONFIG.customTheme!.canvasBg,
      canvasGrid: raw.customTheme?.canvasGrid || DEFAULT_TABLE_LAYOUT_CONFIG.customTheme!.canvasGrid,
      cardBg: raw.customTheme?.cardBg || DEFAULT_TABLE_LAYOUT_CONFIG.customTheme!.cardBg,
      cardText: raw.customTheme?.cardText || DEFAULT_TABLE_LAYOUT_CONFIG.customTheme!.cardText,
      accent: raw.customTheme?.accent || DEFAULT_TABLE_LAYOUT_CONFIG.customTheme!.accent,
      isDark: Boolean(raw.customTheme?.isDark),
    },
  };
}

export function getEffectiveTableTheme(config: TableLayoutConfig): TableThemePreset {
  if (config.themeId === 'custom' && config.customTheme) {
    return {
      ...TABLE_THEMES.custom,
      canvasBg: config.customTheme.canvasBg,
      canvasGrid: config.customTheme.canvasGrid,
      cardBg: config.customTheme.cardBg,
      cardText: config.customTheme.cardText,
      accent: config.customTheme.accent,
      isDark: Boolean(config.customTheme.isDark),
    };
  }
  return TABLE_THEMES[config.themeId] || TABLE_THEMES.premium_blue;
}

export function getTableDefaultPosition(index: number, existingCount: number): { x: number; y: number } {
  const cols = existingCount <= 6 ? 3 : 4;
  const col = index % cols;
  const row = Math.floor(index / cols);
  return {
    x: 40 + col * 245,
    y: 40 + row * 195,
  };
}

export function clampTableCoords(
  x: number,
  y: number,
  width: number,
  height: number,
  canvasWidth: number,
  canvasHeight: number,
  snap = true,
  gridSize = 16
): { x: number; y: number } {
  const rawX = snap ? Math.round(x / gridSize) * gridSize : Math.round(x);
  const rawY = snap ? Math.round(y / gridSize) * gridSize : Math.round(y);
  return {
    x: Math.max(12, Math.min(Math.max(12, canvasWidth - width - 12), rawX)),
    y: Math.max(12, Math.min(Math.max(12, canvasHeight - height - 12), rawY)),
  };
}

export function getTableEffectiveDimensions(tb: RestaurantTable): { width: number; height: number } {
  const sizeKey: TableSize = tb.size || 'md';
  const base = TABLE_SIZE_DIMENSIONS[sizeKey] || TABLE_SIZE_DIMENSIONS.md;
  const width =
    typeof tb.width === 'number' && Number.isFinite(tb.width) && tb.width >= 120
      ? Math.round(tb.width)
      : tb.shape === 'rectangular'
      ? Math.round(base.width * 1.18)
      : tb.shape === 'vip'
      ? Math.round(base.width * 1.24)
      : base.width;
  const height =
    typeof tb.height === 'number' && Number.isFinite(tb.height) && tb.height >= 100
      ? Math.round(tb.height)
      : tb.shape === 'round'
      ? Math.round(base.width * 0.92)
      : base.height;
  return { width, height };
}

export function hexToRgba(hex: string, alpha: number): string {
  const cleaned = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return `rgba(37, 99, 235, ${alpha})`;
  const r = parseInt(cleaned.slice(0, 2), 16);
  const g = parseInt(cleaned.slice(2, 4), 16);
  const b = parseInt(cleaned.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function computeChairPositions(
  seats: number,
  shape: TableShape,
  width: number,
  height: number
): Array<{ left: number; top: number; angle: number }> {
  const count = Math.max(1, Math.min(12, Math.round(seats || 4)));
  const positions: Array<{ left: number; top: number; angle: number }> = [];
  if (shape === 'round' || shape === 'vip') {
    const rx = width / 2 + 12;
    const ry = height / 2 + 12;
    for (let i = 0; i < count; i++) {
      const theta = (Math.PI * 2 * i) / count - Math.PI / 2;
      positions.push({
        left: width / 2 + Math.cos(theta) * rx,
        top: height / 2 + Math.sin(theta) * ry,
        angle: (theta * 180) / Math.PI + 90,
      });
    }
    return positions;
  }
  const topCount = Math.ceil(count / 2);
  const bottomCount = count - topCount;
  for (let i = 0; i < topCount; i++) {
    positions.push({
      left: ((i + 1) / (topCount + 1)) * width,
      top: -10,
      angle: 0,
    });
  }
  for (let i = 0; i < bottomCount; i++) {
    positions.push({
      left: ((i + 1) / (bottomCount + 1)) * width,
      top: height + 10,
      angle: 180,
    });
  }
  return positions;
}

export function buildLayoutTemplate(
  name: string,
  tables: RestaurantTable[],
  layoutConfig: TableLayoutConfig,
  createdBy: string
): TableLayoutTemplate {
  return {
    id: `tpl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim().slice(0, 60) || `Layout ${new Date().toLocaleDateString()}`,
    createdAt: new Date().toISOString(),
    createdBy,
    layoutConfig: normalizeTableLayoutConfig(layoutConfig),
    tables: tables.map((tb) => ({
      id: tb.id,
      section: tb.section,
      shape: tb.shape,
      size: tb.size,
      x: tb.x,
      y: tb.y,
      width: tb.width,
      height: tb.height,
      rotation: tb.rotation,
      customColor: tb.customColor,
      isVip: tb.isVip,
      seats: tb.seats,
    })),
  };
}

export function applyTemplateToTables(
  currentTables: RestaurantTable[],
  template: TableLayoutTemplate
): RestaurantTable[] {
  const byId = new Map(template.tables.map((t) => [t.id, t]));
  const now = new Date().toISOString();
  // Never wipe active orders, waiters, or occupancy when applying a visual layout template!
  return currentTables.map((tb) => {
    const saved = byId.get(tb.id);
    if (!saved) return tb;
    return {
      ...tb,
      section: saved.section || tb.section,
      shape: saved.shape ?? tb.shape,
      size: saved.size ?? tb.size,
      x: saved.x ?? tb.x,
      y: saved.y ?? tb.y,
      width: saved.width ?? tb.width,
      height: saved.height ?? tb.height,
      rotation: saved.rotation ?? tb.rotation,
      customColor: saved.customColor ?? tb.customColor,
      isVip: saved.isVip ?? tb.isVip,
      seats: typeof saved.seats === 'number' && saved.seats > 0 ? saved.seats : tb.seats,
      updatedAt: now,
    };
  });
}
