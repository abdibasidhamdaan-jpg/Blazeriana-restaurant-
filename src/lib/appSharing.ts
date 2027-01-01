import type { ScreenId } from '../types/pos';

export type SystemLinkId =
  | 'main'
  | 'admin'
  | 'cashier'
  | 'waiter'
  | 'kitchen'
  | 'bar'
  | 'manager'
  | 'reports'
  | 'inventory'
  | 'customers'
  | 'staff'
  | 'orders'
  | 'settings';

export type AdminSubTabId =
  | 'overview'
  | 'tables'
  | 'staff'
  | 'menu'
  | 'media'
  | 'inventory'
  | 'customers'
  | 'credit_reports'
  | 'reservations'
  | 'expenses'
  | 'reports'
  | 'languages'
  | 'ai_builder'
  | 'update_center'
  | 'app_sharing'
  | 'qr_access'
  | 'settings';

export interface SystemLinkDefinition {
  id: SystemLinkId;
  label: string;
  description: string;
  category: 'core' | 'operations' | 'management' | 'system';
  path: string;
  aliases?: string[];
  queryParam: string;
  targetScreen: ScreenId;
  targetAdminTab?: AdminSubTabId;
  recommendedRoles: string;
  protected?: boolean;
}

export interface QRAccessConfig {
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
}

export interface AppSharingConfig {
  customOfficialUrl?: string;
  verifiedProductionUrl?: string;
  verifiedAt?: string;
  disabledLinks: SystemLinkId[];
  whatsappTemplate: string;
  updatedAt?: string;
  updatedBy?: string;
  qrAccess?: QRAccessConfig;
}

export interface AppSharingConfigInput {
  customOfficialUrl?: string;
  verifiedProductionUrl?: string;
  verifiedAt?: string;
  disabledLinks?: string[];
  whatsappTemplate?: string;
  updatedAt?: string;
  updatedBy?: string;
  qrAccess?: Partial<QRAccessConfig>;
}

export const PENDING_LINK_STORAGE_KEY = 'my_restaurant_pos_pending_link_v1';
export const ADMIN_TAB_STORAGE_KEY = 'my_restaurant_pos_admin_tab_v1';

export const DEFAULT_WHATSAPP_TEMPLATE = [
  'Welcome to MY RESTAURANT POS. Use the link below to access our restaurant management system:',
  '[OFFICIAL APP URL]',
  'Please log in using your authorized staff account.',
].join('\n');

export const SYSTEM_LINK_DEFINITIONS: SystemLinkDefinition[] = [
  {
    id: 'main',
    label: 'Main Application URL',
    description: 'Primary entry point to the shared restaurant POS workspace across all devices.',
    category: 'core',
    path: '/',
    aliases: ['home', 'app'],
    queryParam: '',
    targetScreen: 'login',
    recommendedRoles: 'All Authorized Staff',
    protected: true,
  },
  {
    id: 'admin',
    label: 'Admin Login URL',
    description: 'Direct access to the Admin Control Center after authorized administrator sign-in.',
    category: 'management',
    path: '/admin',
    aliases: ['owner'],
    queryParam: 'admin',
    targetScreen: 'admin',
    targetAdminTab: 'overview',
    recommendedRoles: 'Admin',
    protected: true,
  },
  {
    id: 'cashier',
    label: 'Cashier Panel URL',
    description: 'Billing, split payments, receipts, cash shifts, and customer credit charging.',
    category: 'operations',
    path: '/cashier',
    aliases: ['billing', 'payments'],
    queryParam: 'cashier',
    targetScreen: 'cashier',
    recommendedRoles: 'Cashier · Manager · Admin',
  },
  {
    id: 'waiter',
    label: 'Waiter Panel URL',
    description: 'Dining table overview, live order status, and table-side ordering terminal.',
    category: 'operations',
    path: '/waiter',
    aliases: ['tables', 'floor'],
    queryParam: 'waiter',
    targetScreen: 'tables',
    recommendedRoles: 'Waiter · Manager · Admin',
  },
  {
    id: 'kitchen',
    label: 'Kitchen Display URL',
    description: 'Live kitchen queue display (KDS) with prep status, timers, and order alerts.',
    category: 'operations',
    path: '/kitchen',
    aliases: ['kds', 'chef'],
    queryParam: 'kitchen',
    targetScreen: 'kitchen_kds',
    recommendedRoles: 'Kitchen · Admin',
  },
  {
    id: 'bar',
    label: 'Bar & Cafe Display URL',
    description: 'Live cafe, barista & drinks queue display (KDS) synchronized in real time.',
    category: 'operations',
    path: '/cafe',
    aliases: ['bar', 'barista', 'coffee', 'drinks'],
    queryParam: 'cafe',
    targetScreen: 'barista_kds',
    recommendedRoles: 'Barista · Cafe · Admin',
  },
  {
    id: 'manager',
    label: 'Manager Dashboard URL',
    description: 'Central Station monitoring for sales, table occupancy, queues, and online staff.',
    category: 'management',
    path: '/manager',
    aliases: ['central', 'station'],
    queryParam: 'manager',
    targetScreen: 'central_station',
    recommendedRoles: 'Manager · Admin',
  },
  {
    id: 'reports',
    label: 'Reports & Analytics URL',
    description: 'Sales performance, accounting summaries, staff activity, and exportable reports.',
    category: 'management',
    path: '/reports',
    aliases: ['analytics', 'accounting'],
    queryParam: 'reports',
    targetScreen: 'admin',
    targetAdminTab: 'reports',
    recommendedRoles: 'Manager · Accountant · Admin',
  },
  {
    id: 'inventory',
    label: 'Inventory Management URL',
    description: 'Stock quantities, low-stock alerts, purchases, suppliers, and wastage tracking.',
    category: 'management',
    path: '/inventory',
    aliases: ['stock'],
    queryParam: 'inventory',
    targetScreen: 'admin',
    targetAdminTab: 'inventory',
    recommendedRoles: 'Inventory · Manager · Admin',
  },
  {
    id: 'customers',
    label: 'Customer Management URL',
    description: 'Customer accounts, credit limits, credit history, and balance collections.',
    category: 'management',
    path: '/customers',
    aliases: ['credit', 'clients'],
    queryParam: 'customers',
    targetScreen: 'admin',
    targetAdminTab: 'customers',
    recommendedRoles: 'Cashier · Manager · Admin',
  },
  {
    id: 'staff',
    label: 'Staff Login URL',
    description: 'Shared Central Waiter Station with individual staff PIN/password sign-in.',
    category: 'core',
    path: '/staff',
    aliases: ['login', 'waiters'],
    queryParam: 'staff',
    targetScreen: 'login',
    recommendedRoles: 'All Staff',
  },
  {
    id: 'orders',
    label: 'Order Management URL',
    description: 'Fast POS ordering workspace for dine-in, takeaway, and delivery tickets.',
    category: 'operations',
    path: '/orders',
    aliases: ['pos', 'order'],
    queryParam: 'orders',
    targetScreen: 'pos',
    recommendedRoles: 'Waiter · Cashier · Admin',
  },
  {
    id: 'settings',
    label: 'Settings URL',
    description: 'System branding, theme, currency, tax, receipts, and terminal PIN configuration.',
    category: 'system',
    path: '/settings',
    aliases: ['config'],
    queryParam: 'settings',
    targetScreen: 'admin',
    targetAdminTab: 'settings',
    recommendedRoles: 'Admin',
    protected: true,
  },
];

export const DEFAULT_APP_SHARING_CONFIG: AppSharingConfig = {
  customOfficialUrl: '',
  disabledLinks: [],
  whatsappTemplate: DEFAULT_WHATSAPP_TEMPLATE,
};

export function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  try {
    const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function isPreviewOrDevUrl(raw?: string | null): boolean {
  const clean = normalizeBaseUrl(raw);
  if (!clean) return false;
  try {
    const host = new URL(clean).hostname.toLowerCase();
    return (
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-') ||
      host === 'aistudio.google.com' ||
      host.endsWith('.aistudio.google.com') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0'
    );
  } catch {
    return false;
  }
}

export function isProductionUrlConfirmed(
  url?: string | null,
  config?: Partial<AppSharingConfigInput> | null
): boolean {
  const cleanUrl = normalizeBaseUrl(url);
  if (!cleanUrl) return false;
  if (!cleanUrl.startsWith('https://')) return false;
  if (isPreviewOrDevUrl(cleanUrl)) return false;
  const verified = normalizeBaseUrl(config?.verifiedProductionUrl);
  return Boolean(verified && verified === cleanUrl);
}

export function resolveOfficialBaseUrl(
  config?: Partial<AppSharingConfig> | null,
  serverAppUrl?: string | null,
  windowOrigin?: string | null
): { url: string; source: 'custom' | 'env' | 'origin' | 'empty'; isPreview: boolean } {
  const custom = normalizeBaseUrl(config?.customOfficialUrl);
  if (custom) {
    return { url: custom, source: 'custom', isPreview: isPreviewOrDevUrl(custom) };
  }
  const fromEnv = normalizeBaseUrl(serverAppUrl);
  if (fromEnv && !isPreviewOrDevUrl(fromEnv)) {
    return { url: fromEnv, source: 'env', isPreview: false };
  }
  const fromWindow = normalizeBaseUrl(windowOrigin);
  if (fromWindow) {
    return { url: fromWindow, source: 'origin', isPreview: isPreviewOrDevUrl(fromWindow) };
  }
  if (fromEnv) {
    return { url: fromEnv, source: 'env', isPreview: true };
  }
  return { url: '', source: 'empty', isPreview: false };
}

export function buildSystemLinkUrl(baseUrl: string, linkId: SystemLinkId): string {
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (!cleanBase) return '';
  const def = SYSTEM_LINK_DEFINITIONS.find((d) => d.id === linkId);
  if (!def || !def.path || def.path === '/') return `${cleanBase}/`;
  return `${cleanBase}${def.path.startsWith('/') ? def.path : `/${def.path}`}`;
}

export function getSystemLinkById(id?: string | null): SystemLinkDefinition | null {
  if (!id) return null;
  const normalized = id.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!normalized) return null;
  return (
    SYSTEM_LINK_DEFINITIONS.find(
      (def) =>
        def.id === normalized ||
        (def.queryParam && def.queryParam === normalized) ||
        def.path.replace(/^\/+|\/+$/g, '') === normalized ||
        Boolean(def.aliases && def.aliases.includes(normalized))
    ) || null
  );
}

export function parseLinkFromSearch(search: string): SystemLinkDefinition | null {
  try {
    const params = new URLSearchParams(search || '');
    const raw = params.get('link') || params.get('panel') || '';
    return getSystemLinkById(raw);
  } catch {
    return null;
  }
}

export function parseLinkFromLocation(
  pathname: string,
  search = ''
): SystemLinkDefinition | null {
  const cleanPath = (pathname || '').trim().replace(/^\/+|\/+$/g, '');
  if (cleanPath && !cleanPath.startsWith('api/') && !cleanPath.includes('.')) {
    const firstSegment = cleanPath.split('/')[0];
    const fromPath = getSystemLinkById(firstSegment);
    if (fromPath && fromPath.id !== 'main') return fromPath;
  }
  return parseLinkFromSearch(search);
}

export function normalizeAppSharingConfig(raw?: Partial<AppSharingConfigInput> | null): AppSharingConfig {
  const validIds = new Set<string>(SYSTEM_LINK_DEFINITIONS.map((d) => d.id));
  const protectedIds = new Set<string>(
    SYSTEM_LINK_DEFINITIONS.filter((d) => d.protected).map((d) => d.id)
  );
  const disabled = Array.isArray(raw?.disabledLinks)
    ? Array.from(
        new Set(
          raw.disabledLinks.filter(
            (id): id is SystemLinkId => typeof id === 'string' && validIds.has(id) && !protectedIds.has(id)
          )
        )
      )
    : [];
  const customOfficialUrl = normalizeBaseUrl(raw?.customOfficialUrl);
  const verifiedProductionUrl = normalizeBaseUrl(raw?.verifiedProductionUrl);
  return {
    customOfficialUrl,
    ...(verifiedProductionUrl && !isPreviewOrDevUrl(verifiedProductionUrl)
      ? {
          verifiedProductionUrl,
          verifiedAt: typeof raw?.verifiedAt === 'string' ? raw.verifiedAt : undefined,
        }
      : {}),
    disabledLinks: disabled,
    whatsappTemplate:
      typeof raw?.whatsappTemplate === 'string' && raw.whatsappTemplate.trim()
        ? raw.whatsappTemplate
        : DEFAULT_WHATSAPP_TEMPLATE,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
    updatedBy: typeof raw?.updatedBy === 'string' ? raw.updatedBy : undefined,
    ...(raw?.qrAccess && typeof raw.qrAccess === 'object'
      ? { qrAccess: raw.qrAccess as QRAccessConfig }
      : {}),
  };
}

export function isSystemLinkActive(
  config: Partial<AppSharingConfigInput> | undefined | null,
  linkId: SystemLinkId
): boolean {
  const def = SYSTEM_LINK_DEFINITIONS.find((d) => d.id === linkId);
  if (def?.protected) return true;
  if (!config || !Array.isArray(config.disabledLinks)) return true;
  return !config.disabledLinks.includes(linkId);
}

export function isScreenDisabledByAdmin(
  config: Partial<AppSharingConfigInput> | undefined | null,
  screen: ScreenId,
  adminTab?: string | null
): boolean {
  if (!config || !Array.isArray(config.disabledLinks) || config.disabledLinks.length === 0) {
    return false;
  }
  const matching = SYSTEM_LINK_DEFINITIONS.find((def) => {
    if (def.protected) return false;
    if (def.targetScreen !== screen) return false;
    if (def.targetAdminTab) return def.targetAdminTab === adminTab;
    return true;
  });
  if (!matching) return false;
  return config.disabledLinks.includes(matching.id);
}

export function formatWhatsAppMessage(
  template: string | undefined | null,
  targetUrl: string,
  sectionLabel?: string
): string {
  const base =
    typeof template === 'string' && template.trim() ? template : DEFAULT_WHATSAPP_TEMPLATE;
  const resolved = base.includes('[OFFICIAL APP URL]')
    ? base.replace(/\[OFFICIAL APP URL\]/g, targetUrl)
    : `${base.trim()}\n${targetUrl}`;
  if (sectionLabel && sectionLabel !== 'Main Application URL') {
    return `${resolved}\n\nDirect Access: ${sectionLabel}`;
  }
  return resolved;
}

export function buildWhatsAppShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

export function buildTelegramShareUrl(targetUrl: string, message: string): string {
  return `https://t.me/share/url?url=${encodeURIComponent(targetUrl)}&text=${encodeURIComponent(message)}`;
}

export function buildSmsShareUrl(message: string): string {
  return `sms:?&body=${encodeURIComponent(message)}`;
}
