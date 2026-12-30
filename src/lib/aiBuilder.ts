import { z } from 'zod';
import {
  AIBuilderChange,
  AIBuilderProposal,
  AppUpdateEntry,
  AppVersionSnapshot,
  AppVersionSnapshotData,
  CustomDashboardModule,
  MenuCategory,
  MenuItem,
  NavigationOverrides,
  RestaurantSettings,
  ScreenId,
  StaffMember,
  StaffPermissions,
  Station,
} from '../types/pos';
import {
  BusinessRulesConfig,
  DEFAULT_BUSINESS_RULES,
  normalizeBusinessRules,
  validateBusinessRulesPatch,
} from './businessRules';

export const DEFAULT_APP_VERSION = '2.4.0';

const ALLOWED_SCREENS: ScreenId[] = [
  'tables',
  'pos',
  'cashier',
  'kitchen_kds',
  'barista_kds',
  'view_print',
  'central_station',
  'admin',
];

const FINANCIAL_KEYWORDS = [
  'payment',
  'refund',
  'credit',
  'balance',
  'debt',
  'invoice',
  'shift',
  'cash_collection',
  'order_total',
  'paidamount',
  'taxrate',
  'exchangerate',
  'servicecharge',
  'deliveryfee',
  'roundingstep',
  'discount',
  'taxcalculation',
  'business_rule',
];

export interface AIBuilderStateSlice {
  settings: RestaurantSettings;
  categories: MenuCategory[];
  menu: MenuItem[];
  staff: StaffMember[];
  customModules: CustomDashboardModule[];
  navigationOverrides: NavigationOverrides;
  businessRules?: BusinessRulesConfig;
  appVersion: string;
  appVersions: AppVersionSnapshot[];
  lowStockCount?: number;
  openOrdersCount?: number;
  tableCount?: number;
  mediaAssetCount?: number;
}

export interface SafeAppContextSnapshot {
  appVersion: string;
  restaurantName: string;
  appName: string;
  darkMode: boolean;
  themeId: string;
  customPrimary: string;
  customAccentStart: string;
  customAccentEnd: string;
  taxRate: number;
  delayedOrderMinutes: number;
  soundAlerts: boolean;
  autoPrintReceipt: boolean;
  receiptHeader: string;
  receiptFooter: string;
  businessRules: BusinessRulesConfig;
  categories: Array<{ id: string; name: string; station: Station }>;
  menuSummary: Array<{ id: string; name: string; categoryId: string; station: Station; price: number; available: boolean }>;
  staffRolesSummary: Array<{ id: string; role: string; active: boolean; title: string }>;
  customModules: Array<{ id: string; title: string; target: string; kind: string }>;
  navigationOverrides: NavigationOverrides;
  diagnostics: {
    lowStockCount: number;
    openOrdersCount: number;
    tableCount: number;
    mediaAssetCount: number;
    backupCount: number;
  };
}

/**
 * Produces a strictly sanitized snapshot of the POS configuration for AI analysis.
 * Never includes PIN hashes, passwords, phone numbers, emails, API keys, or customer credit ledgers.
 */
export function buildSafeAppContextSnapshot(slice: AIBuilderStateSlice): SafeAppContextSnapshot {
  return {
    appVersion: slice.appVersion || DEFAULT_APP_VERSION,
    restaurantName: slice.settings.restaurantName,
    appName: slice.settings.appName,
    darkMode: Boolean(slice.settings.darkMode),
    themeId: slice.settings.themeId,
    customPrimary: slice.settings.customPrimary,
    customAccentStart: slice.settings.customAccentStart,
    customAccentEnd: slice.settings.customAccentEnd,
    taxRate: slice.settings.taxRate,
    delayedOrderMinutes: slice.settings.delayedOrderMinutes,
    soundAlerts: Boolean(slice.settings.soundAlerts),
    autoPrintReceipt: Boolean(slice.settings.autoPrintReceipt),
    receiptHeader: slice.settings.receiptHeader,
    receiptFooter: slice.settings.receiptFooter,
    businessRules: normalizeBusinessRules(slice.businessRules),
    categories: slice.categories.map((c) => ({ id: c.id, name: c.name, station: c.station })),
    menuSummary: slice.menu.slice(0, 80).map((m) => ({
      id: m.id,
      name: m.name,
      categoryId: m.categoryId,
      station: m.station,
      price: m.price,
      available: m.available,
    })),
    staffRolesSummary: slice.staff.map((s) => ({
      id: s.id,
      role: s.role,
      active: s.active,
      title: s.title,
    })),
    customModules: slice.customModules.map((m) => ({
      id: m.id,
      title: m.title,
      target: m.target,
      kind: m.kind,
    })),
    navigationOverrides: slice.navigationOverrides,
    diagnostics: {
      lowStockCount: slice.lowStockCount ?? 0,
      openOrdersCount: slice.openOrdersCount ?? 0,
      tableCount: slice.tableCount ?? 0,
      mediaAssetCount: slice.mediaAssetCount ?? 0,
      backupCount: slice.appVersions.length,
    },
  };
}

export const AIBuilderChangeSchema = z.object({
  id: z.string().min(1).max(80),
  kind: z.enum([
    'theme',
    'branding',
    'navigation',
    'custom_module',
    'remove_module',
    'menu_item',
    'menu_category',
    'staff_permission',
    'business_rule',
    'setting',
    'diagnostic',
  ]),
  title: z.string().min(1).max(160),
  description: z.string().min(1).max(500),
  targetKey: z.string().min(1).max(120),
  beforePreview: z.string().max(240).optional(),
  afterPreview: z.string().max(240).optional(),
  touchesFinancialData: z.boolean().optional().default(false),
  payload: z.record(z.string(), z.unknown()).default({}),
});

export const AIBuilderProposalSchema = z.object({
  summary: z.string().min(1).max(500),
  reasoning: z.string().min(1).max(1000),
  riskLevel: z.enum(['low', 'medium', 'high']).default('low'),
  touchesFinancialData: z.boolean().optional().default(false),
  newVersionTag: z.string().min(1).max(24).optional(),
  changes: z.array(AIBuilderChangeSchema).min(1).max(12),
});

export function bumpPatchVersion(version: string): string {
  const cleaned = (version || DEFAULT_APP_VERSION).replace(/^v/i, '');
  const parts = cleaned.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return '2.4.1';
  }
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

export function detectFinancialTouch(change: Pick<AIBuilderChange, 'kind' | 'targetKey' | 'title' | 'description' | 'touchesFinancialData' | 'payload'>): boolean {
  if (change.touchesFinancialData) return true;
  if (change.kind === 'staff_permission') {
    const perms = change.payload;
    if ('canRefund' in perms || 'canAccessFinance' in perms || 'canProcessPayments' in perms || 'canApplyDiscounts' in perms) {
      return true;
    }
  }
  if (change.kind === 'business_rule') {
    const rulePayload = change.payload || {};
    const financialRuleKeys = [
      'taxCalculationMode',
      'taxRate',
      'roundingStep',
      'serviceChargeRate',
      'serviceChargeAppliesTo',
      'deliveryFee',
      'maxCashierDiscountPercent',
      'creditPaymentsEnabled',
    ];
    if (financialRuleKeys.some((k) => k in rulePayload)) {
      return true;
    }
  }
  const haystack = `${change.targetKey} ${change.title} ${change.description}`.toLowerCase();
  return FINANCIAL_KEYWORDS.some((kw) => haystack.includes(kw));
}

export function validateAIProposal(raw: unknown, currentVersion: string): AIBuilderProposal {
  const parsed = AIBuilderProposalSchema.parse(raw);
  const normalizedChanges: AIBuilderChange[] = parsed.changes.map((c, idx) => ({
    ...c,
    id: c.id || `chg-${Date.now()}-${idx}`,
    touchesFinancialData: detectFinancialTouch(c),
  }));
  const touchesFinancialData =
    parsed.touchesFinancialData || normalizedChanges.some((c) => c.touchesFinancialData);

  return {
    id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    summary: parsed.summary,
    reasoning: parsed.reasoning,
    riskLevel: touchesFinancialData ? 'high' : parsed.riskLevel,
    touchesFinancialData,
    newVersionTag: parsed.newVersionTag?.replace(/^v/i, '') || bumpPatchVersion(currentVersion),
    changes: normalizedChanges,
    createdAt: new Date().toISOString(),
    status: 'pending',
  };
}

export function createSnapshotData(slice: AIBuilderStateSlice): AppVersionSnapshotData {
  const staffPermissionsById: Record<string, StaffPermissions> = {};
  for (const member of slice.staff) {
    staffPermissionsById[member.id] = { ...member.permissions, allowedDepartments: [...member.permissions.allowedDepartments] };
  }
  return {
    settings: {
      restaurantName: slice.settings.restaurantName,
      appName: slice.settings.appName,
      location: slice.settings.location,
      phone: slice.settings.phone,
      logoDataUrl: slice.settings.logoDataUrl,
      themeId: slice.settings.themeId,
      customPrimary: slice.settings.customPrimary,
      customAccentStart: slice.settings.customAccentStart,
      customAccentEnd: slice.settings.customAccentEnd,
      darkMode: slice.settings.darkMode,
      receiptHeader: slice.settings.receiptHeader,
      receiptFooter: slice.settings.receiptFooter,
      delayedOrderMinutes: slice.settings.delayedOrderMinutes,
      soundAlerts: slice.settings.soundAlerts,
      autoPrintReceipt: slice.settings.autoPrintReceipt,
      taxRate: slice.settings.taxRate,
    },
    businessRules: normalizeBusinessRules(slice.businessRules),
    customModules: slice.customModules.map((m) => ({ ...m })),
    navigationOverrides: JSON.parse(JSON.stringify(slice.navigationOverrides || {})),
    categories: slice.categories.map((c) => ({ ...c })),
    menu: slice.menu.map((m) => ({ ...m })),
    staffPermissionsById,
  };
}

export function createVersionSnapshot(
  slice: AIBuilderStateSlice,
  params: { label: string; summary: string; source: AppVersionSnapshot['source']; actorName: string; versionOverride?: string }
): AppVersionSnapshot {
  return {
    id: `ver-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    version: params.versionOverride || slice.appVersion || DEFAULT_APP_VERSION,
    label: params.label.slice(0, 100),
    source: params.source,
    summary: params.summary.slice(0, 320),
    createdAt: new Date().toISOString(),
    createdBy: params.actorName,
    snapshotData: createSnapshotData(slice),
  };
}

export interface ApplyProposalResult {
  ok: boolean;
  error?: string;
  backupSnapshot?: AppVersionSnapshot;
  nextSettings?: RestaurantSettings;
  nextCategories?: MenuCategory[];
  nextMenu?: MenuItem[];
  nextStaff?: StaffMember[];
  nextCustomModules?: CustomDashboardModule[];
  nextNavigationOverrides?: NavigationOverrides;
  nextBusinessRules?: BusinessRulesConfig;
  nextVersion?: string;
  appliedCount?: number;
  auditSummary?: string;
}

const isValidHexColor = (v: unknown): v is string =>
  typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v.trim());

export function applyProposalChanges(
  slice: AIBuilderStateSlice,
  proposal: AIBuilderProposal,
  actorName: string,
  options: { financialAuthorized?: boolean; isAdmin?: boolean } = {}
): ApplyProposalResult {
  if (!options.isAdmin) {
    return { ok: false, error: 'Only an authorized Admin can apply AI Builder changes.' };
  }
  if (proposal.touchesFinancialData && !options.financialAuthorized) {
    return {
      ok: false,
      error: 'Explicit Admin authorization is required before applying changes that touch financial controls or permissions.',
    };
  }

  const backupSnapshot = createVersionSnapshot(slice, {
    label: `Auto-backup before v${proposal.newVersionTag}`,
    summary: `Pre-change backup before applying: ${proposal.summary}`,
    source: 'ai_builder',
    actorName,
  });

  let nextSettings: RestaurantSettings = { ...slice.settings };
  let nextCategories: MenuCategory[] = slice.categories.map((c) => ({ ...c }));
  let nextMenu: MenuItem[] = slice.menu.map((m) => ({ ...m }));
  let nextStaff: StaffMember[] = slice.staff.map((s) => ({
    ...s,
    permissions: { ...s.permissions, allowedDepartments: [...s.permissions.allowedDepartments] },
  }));
  let nextCustomModules: CustomDashboardModule[] = slice.customModules.map((m) => ({ ...m }));
  const nextNavigationOverrides: NavigationOverrides = { ...(slice.navigationOverrides || {}) };
  let nextBusinessRules: BusinessRulesConfig = normalizeBusinessRules(slice.businessRules);
  let appliedCount = 0;

  for (const chg of proposal.changes) {
    const p = chg.payload || {};
    if (chg.kind === 'theme') {
      if (typeof p.darkMode === 'boolean') nextSettings.darkMode = p.darkMode;
      if (typeof p.themeId === 'string' && p.themeId.trim()) nextSettings.themeId = p.themeId.trim().slice(0, 40);
      if (isValidHexColor(p.customPrimary)) nextSettings.customPrimary = p.customPrimary.trim();
      if (isValidHexColor(p.customAccentStart)) nextSettings.customAccentStart = p.customAccentStart.trim();
      if (isValidHexColor(p.customAccentEnd)) nextSettings.customAccentEnd = p.customAccentEnd.trim();
      appliedCount += 1;
    } else if (chg.kind === 'branding') {
      if (typeof p.restaurantName === 'string' && p.restaurantName.trim()) {
        nextSettings.restaurantName = p.restaurantName.trim().slice(0, 120);
      }
      if (typeof p.appName === 'string' && p.appName.trim()) {
        nextSettings.appName = p.appName.trim().slice(0, 80);
      }
      if (typeof p.location === 'string') nextSettings.location = p.location.trim().slice(0, 160);
      if (typeof p.receiptHeader === 'string') nextSettings.receiptHeader = p.receiptHeader.trim().slice(0, 240);
      if (typeof p.receiptFooter === 'string') nextSettings.receiptFooter = p.receiptFooter.trim().slice(0, 240);
      appliedCount += 1;
    } else if (chg.kind === 'setting') {
      if (typeof p.delayedOrderMinutes === 'number' && Number.isFinite(p.delayedOrderMinutes)) {
        nextSettings.delayedOrderMinutes = Math.min(180, Math.max(1, Math.round(p.delayedOrderMinutes)));
      }
      if (typeof p.soundAlerts === 'boolean') nextSettings.soundAlerts = p.soundAlerts;
      if (typeof p.autoPrintReceipt === 'boolean') nextSettings.autoPrintReceipt = p.autoPrintReceipt;
      if (typeof p.taxRate === 'number' && Number.isFinite(p.taxRate) && options.financialAuthorized) {
        nextSettings.taxRate = Math.min(50, Math.max(0, Number(p.taxRate.toFixed(2))));
      }
      appliedCount += 1;
    } else if (chg.kind === 'business_rule') {
      const checked = validateBusinessRulesPatch(p);
      if (!checked.valid) {
        return {
          ok: false,
          error: `Rejected invalid business rule update: ${checked.errors.join(' ')}`,
        };
      }
      nextBusinessRules = normalizeBusinessRules({
        ...nextBusinessRules,
        ...checked.sanitized,
      });
      if (typeof p.taxRate === 'number' && Number.isFinite(p.taxRate) && options.financialAuthorized) {
        nextSettings.taxRate = Math.min(50, Math.max(0, Number(p.taxRate.toFixed(2))));
      }
      appliedCount += 1;
    } else if (chg.kind === 'navigation') {
      const screenId = (typeof p.screenId === 'string' ? p.screenId : chg.targetKey) as ScreenId;
      if (ALLOWED_SCREENS.includes(screenId)) {
        const current = nextNavigationOverrides[screenId] || {};
        // Never hide Admin panel from Admin
        const safeHidden = screenId === 'admin' ? false : typeof p.hidden === 'boolean' ? p.hidden : current.hidden;
        const safeLabel =
          typeof p.label === 'string' && p.label.trim() ? p.label.trim().slice(0, 28) : current.label;
        nextNavigationOverrides[screenId] = { label: safeLabel, hidden: safeHidden };
        appliedCount += 1;
      }
    } else if (chg.kind === 'custom_module') {
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim().slice(0, 64) : chg.title.slice(0, 64);
      const description =
        typeof p.description === 'string' && p.description.trim()
          ? p.description.trim().slice(0, 220)
          : chg.description.slice(0, 220);
      const target =
        p.target === 'welcome' || p.target === 'pos' || p.target === 'admin' ? p.target : 'admin';
      const kind =
        p.kind === 'kpi' || p.kind === 'action_link' || p.kind === 'note_card' || p.kind === 'quick_report'
          ? p.kind
          : 'note_card';
      const actionScreen =
        typeof p.actionScreen === 'string' && ALLOWED_SCREENS.includes(p.actionScreen as ScreenId)
          ? (p.actionScreen as ScreenId)
          : undefined;
      const newMod: CustomDashboardModule = {
        id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `mod-${Date.now()}-${appliedCount}`,
        title,
        description,
        target,
        kind,
        accentColor: isValidHexColor(p.accentColor) ? p.accentColor : nextSettings.customPrimary,
        valueText: typeof p.valueText === 'string' ? p.valueText.slice(0, 32) : undefined,
        actionScreen,
        createdAt: new Date().toISOString(),
        createdBy: actorName,
      };
      nextCustomModules = [newMod, ...nextCustomModules.filter((m) => m.id !== newMod.id)];
      appliedCount += 1;
    } else if (chg.kind === 'remove_module') {
      const removeId = typeof p.id === 'string' ? p.id : chg.targetKey;
      nextCustomModules = nextCustomModules.filter((m) => m.id !== removeId && m.title !== removeId);
      appliedCount += 1;
    } else if (chg.kind === 'menu_category') {
      const name = typeof p.name === 'string' ? p.name.trim().slice(0, 48) : '';
      const station: Station = p.station === 'barista' || p.station === 'bakery' ? p.station : 'kitchen';
      if (name) {
        const existingIdx = nextCategories.findIndex(
          (c) => c.id === p.id || c.name.toLowerCase() === name.toLowerCase()
        );
        if (existingIdx >= 0) {
          nextCategories[existingIdx] = { ...nextCategories[existingIdx], name, station };
        } else {
          nextCategories.push({
            id: typeof p.id === 'string' && p.id.trim() ? p.id.trim() : `cat-ai-${Date.now()}-${appliedCount}`,
            name,
            station,
            sortOrder: nextCategories.length + 1,
          });
        }
        appliedCount += 1;
      }
    } else if (chg.kind === 'menu_item') {
      const targetId = typeof p.id === 'string' ? p.id : '';
      const existingIdx = nextMenu.findIndex((m) => m.id === targetId);
      if (existingIdx >= 0) {
        const current = nextMenu[existingIdx];
        nextMenu[existingIdx] = {
          ...current,
          name: typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 64) : current.name,
          description:
            typeof p.description === 'string' ? p.description.trim().slice(0, 180) : current.description,
          available: typeof p.available === 'boolean' ? p.available : current.available,
          station:
            p.station === 'kitchen' || p.station === 'barista' || p.station === 'bakery'
              ? p.station
              : current.station,
          price:
            typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0 && options.financialAuthorized
              ? Number(p.price.toFixed(2))
              : current.price,
        };
        appliedCount += 1;
      } else if (typeof p.name === 'string' && p.name.trim()) {
        const station: Station = p.station === 'barista' || p.station === 'bakery' ? p.station : 'kitchen';
        const price =
          typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0
            ? Number(p.price.toFixed(2))
            : 5;
        const catId =
          typeof p.categoryId === 'string' && nextCategories.some((c) => c.id === p.categoryId)
            ? p.categoryId
            : nextCategories[0]?.id || 'cat-main';
        nextMenu.push({
          id: `m-ai-${Date.now()}-${appliedCount}`,
          name: p.name.trim().slice(0, 64),
          categoryId: catId,
          price,
          station,
          accentGradient: 'from-blue-600 to-indigo-800',
          description: typeof p.description === 'string' ? p.description.trim().slice(0, 180) : '',
          available: typeof p.available === 'boolean' ? p.available : true,
          variants: [],
          modifiers: [],
          recipe: [],
        });
        appliedCount += 1;
      }
    } else if (chg.kind === 'staff_permission') {
      const targetRole = typeof p.role === 'string' ? p.role : '';
      const targetStaffId = typeof p.staffId === 'string' ? p.staffId : '';
      const boolKeys = [
        'canTakeOrders',
        'canApplyDiscounts',
        'canViewReports',
        'canPrint',
        'canManageStock',
        'canManageTables',
        'canCreateCustomers',
        'canOverrideTableLock',
      ] as const;
      const sensitiveKeys = [
        'canProcessPayments',
        'canRefund',
        'canAccessFinance',
      ] as const;
      nextStaff = nextStaff.map((member) => {
        const match = (targetStaffId && member.id === targetStaffId) || (targetRole && member.role === targetRole);
        if (!match || member.role === 'admin') return member; // Never weaken Admin permissions via AI
        const nextPerms: StaffPermissions = { ...member.permissions };
        for (const k of boolKeys) {
          if (typeof p[k] === 'boolean') {
            nextPerms[k] = p[k];
          }
        }
        if (options.financialAuthorized) {
          for (const k of sensitiveKeys) {
            if (typeof p[k] === 'boolean') {
              nextPerms[k] = p[k];
            }
          }
        }
        return { ...member, permissions: nextPerms };
      });
      appliedCount += 1;
    } else if (chg.kind === 'diagnostic') {
      // Read-only diagnostic suggestion — safe to acknowledge without mutating records
      appliedCount += 1;
    }
  }

  return {
    ok: true,
    backupSnapshot,
    nextSettings,
    nextCategories,
    nextMenu,
    nextStaff,
    nextCustomModules,
    nextNavigationOverrides,
    nextBusinessRules,
    nextVersion: proposal.newVersionTag,
    appliedCount,
    auditSummary: `Applied v${proposal.newVersionTag} (${appliedCount} change${appliedCount === 1 ? '' : 's'}): ${proposal.summary}`.slice(0, 480),
  };
}

export function rollbackToSnapshot(
  current: AIBuilderStateSlice,
  snapshot: AppVersionSnapshot
): {
  nextSettings: RestaurantSettings;
  nextCategories: MenuCategory[];
  nextMenu: MenuItem[];
  nextStaff: StaffMember[];
  nextCustomModules: CustomDashboardModule[];
  nextNavigationOverrides: NavigationOverrides;
  nextBusinessRules: BusinessRulesConfig;
  nextVersion: string;
} {
  const data = snapshot.snapshotData;
  return {
    nextSettings: {
      ...current.settings,
      ...data.settings,
      taxRate: typeof data.settings.taxRate === 'number' ? data.settings.taxRate : current.settings.taxRate,
    },
    nextCategories: data.categories.map((c) => ({ ...c })),
    nextMenu: data.menu.map((m) => ({ ...m })),
    nextStaff: current.staff.map((member) => {
      const savedPerms = data.staffPermissionsById?.[member.id];
      if (!savedPerms || member.role === 'admin') return member;
      return {
        ...member,
        permissions: { ...savedPerms, allowedDepartments: [...savedPerms.allowedDepartments] },
      };
    }),
    nextCustomModules: data.customModules.map((m) => ({ ...m })),
    nextNavigationOverrides: JSON.parse(JSON.stringify(data.navigationOverrides || {})),
    nextBusinessRules: normalizeBusinessRules(data.businessRules || DEFAULT_BUSINESS_RULES),
    nextVersion: snapshot.version,
  };
}

export const AVAILABLE_APP_UPDATES: AppUpdateEntry[] = [
  {
    id: 'upd-2-5-0',
    version: '2.5.0',
    title: 'Executive Shift & Kitchen Velocity Pack',
    releasedAt: '2026-12-28',
    summary: 'Adds quick-access KPI widgets for Admin overview and tightens delayed-order alerting for Kitchen/Barista.',
    highlights: [
      'Adds a live Kitchen & Barista Delay Watch widget to Admin Overview',
      'Adds a Quick Credit Statements shortcut card for instant debt audits',
      'Sets delayed order alert threshold to 15 minutes (reversible)',
    ],
    kind: 'feature',
    applyPatch: {
      delayedOrderMinutes: 15,
      soundAlerts: true,
      customModules: [
        {
          id: 'mod-upd-kitchen-watch',
          title: 'Kitchen & Barista Watch',
          description: 'Quick jump to Central Station to monitor ticket times across Hot Kitchen and Espresso Bar.',
          target: 'admin',
          kind: 'action_link',
          accentColor: '#2563EB',
          actionScreen: 'central_station',
          createdAt: '2026-12-28T00:00:00.000Z',
          createdBy: 'Update Center',
        },
        {
          id: 'mod-upd-shift-checklist',
          title: 'Daily Closing Checklist',
          description: 'Verify open tables cleared, cash drawer counted, and customer credit receipts issued before closing shift.',
          target: 'admin',
          kind: 'note_card',
          accentColor: '#0D9488',
          createdAt: '2026-12-28T00:00:00.000Z',
          createdBy: 'Update Center',
        },
      ],
    },
  },
  {
    id: 'upd-2-4-1',
    version: '2.4.1',
    title: 'Media Integrity & High-DPI Receipt Optimization',
    releasedAt: '2026-12-20',
    summary: 'Enables sound alert readiness and ensures crisp SVG/WEBP logo scaling on 58mm and 80mm thermal receipts.',
    highlights: [
      'Enables automatic sound alert chimes for newly routed tickets',
      'Adds a Media Library Quick Action card inside Admin Overview',
      'Keeps all customer credit balances, orders, and shifts untouched',
    ],
    kind: 'performance',
    applyPatch: {
      soundAlerts: true,
      customModules: [
        {
          id: 'mod-upd-pos-shortcuts',
          title: 'Express Order Hub',
          description: 'Fast terminal shortcut to start dine-in, takeaway, or delivery orders.',
          target: 'pos',
          kind: 'note_card',
          accentColor: '#7C3AED',
          createdAt: '2026-12-20T00:00:00.000Z',
          createdBy: 'Update Center',
        },
      ],
    },
  },
];
