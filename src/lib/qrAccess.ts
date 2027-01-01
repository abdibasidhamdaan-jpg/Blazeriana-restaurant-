import {
  buildSystemLinkUrl,
  normalizeBaseUrl,
  type QRAccessConfig,
  type SystemLinkId,
} from './appSharing';

export const DEFAULT_QR_TITLE = 'SCAN TO ACCESS POS SYSTEM';
export const DEFAULT_QR_SUBTITLE = 'Connect instantly to our live shared restaurant workspace';

export const QR_COLOR_PRESETS = [
  { id: 'obsidian', label: 'Classic Black', value: '#0B1220' },
  { id: 'navy', label: 'Royal Navy', value: '#13294B' },
  { id: 'blue', label: 'POS Cobalt', value: '#1D4ED8' },
  { id: 'emerald', label: 'Deep Emerald', value: '#065F46' },
] as const;

export function generateQrToken(length = 12): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(length);
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < length; i += 1) {
      result += alphabet[bytes[i] % alphabet.length];
    }
    return result;
  }
  for (let i = 0; i < length; i += 1) {
    result += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return result;
}

export function generateQrId(version = 1): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const suffix = generateQrToken(4);
  return `QR-V${version}-${stamp}-${suffix}`;
}

export function createDefaultQrAccessConfig(actorName = 'Admin'): QRAccessConfig {
  return {
    qrId: 'QR-V1-LIVE',
    version: 1,
    accessToken: '',
    mode: 'permanent',
    targetLinkId: 'main',
    title: DEFAULT_QR_TITLE,
    subtitle: DEFAULT_QR_SUBTITLE,
    foregroundColor: '#0B1220',
    includeLogo: true,
    invalidateOldTokens: false,
    generatedAt: new Date().toISOString(),
    generatedBy: actorName,
  };
}

export function normalizeQrAccessConfig(raw?: Partial<QRAccessConfig> | null): QRAccessConfig {
  const version =
    typeof raw?.version === 'number' && Number.isFinite(raw.version) && raw.version >= 1
      ? Math.floor(raw.version)
      : 1;
  const mode = raw?.mode === 'protected' ? 'protected' : 'permanent';
  const fg =
    typeof raw?.foregroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.foregroundColor.trim())
      ? raw.foregroundColor.trim()
      : '#0B1220';

  return {
    qrId: typeof raw?.qrId === 'string' && raw.qrId.trim() ? raw.qrId.trim() : `QR-V${version}-LIVE`,
    version,
    accessToken: typeof raw?.accessToken === 'string' ? raw.accessToken.trim() : '',
    mode,
    targetLinkId:
      typeof raw?.targetLinkId === 'string' && raw.targetLinkId.trim()
        ? raw.targetLinkId.trim()
        : 'main',
    title:
      typeof raw?.title === 'string' && raw.title.trim() ? raw.title.trim() : DEFAULT_QR_TITLE,
    subtitle:
      typeof raw?.subtitle === 'string' && raw.subtitle.trim()
        ? raw.subtitle.trim()
        : DEFAULT_QR_SUBTITLE,
    foregroundColor: fg,
    includeLogo: typeof raw?.includeLogo === 'boolean' ? raw.includeLogo : true,
    invalidateOldTokens: Boolean(raw?.invalidateOldTokens),
    generatedAt:
      typeof raw?.generatedAt === 'string' && raw.generatedAt.trim()
        ? raw.generatedAt
        : new Date(0).toISOString(),
    generatedBy:
      typeof raw?.generatedBy === 'string' && raw.generatedBy.trim() ? raw.generatedBy : 'Admin',
  };
}

/**
 * Builds the exact URL encoded inside the QR Code.
 * Always rooted at the single official live POS URL so scanning never creates
 * a separate app or database.
 */
export function buildQrTargetUrl(
  baseUrl: string,
  config?: Partial<QRAccessConfig> | null,
  overrideLinkId?: SystemLinkId
): string {
  const cleanBase = normalizeBaseUrl(baseUrl);
  if (!cleanBase) return '';

  const normalized = normalizeQrAccessConfig(config);
  const linkId = (overrideLinkId || normalized.targetLinkId || 'main') as SystemLinkId;
  const linkUrl = buildSystemLinkUrl(cleanBase, linkId);
  if (!linkUrl) return '';

  if (normalized.mode === 'protected' && normalized.accessToken) {
    try {
      const parsed = new URL(linkUrl);
      parsed.searchParams.set('qr', normalized.accessToken);
      return parsed.toString();
    } catch {
      return `${linkUrl}${linkUrl.includes('?') ? '&' : '?'}qr=${encodeURIComponent(normalized.accessToken)}`;
    }
  }

  return linkUrl;
}

export function extractQrTokenFromSearch(search: string): string {
  try {
    const params = new URLSearchParams(search || '');
    return (params.get('qr') || '').trim();
  } catch {
    return '';
  }
}

export function validateScannedQrToken(
  scannedToken: string,
  config?: Partial<QRAccessConfig> | null
): { valid: boolean; reason?: 'rotated' } {
  const token = (scannedToken || '').trim();
  if (!token) return { valid: true };
  if (!config) return { valid: true };
  const normalized = normalizeQrAccessConfig(config);
  if (!normalized.invalidateOldTokens || !normalized.accessToken) {
    return { valid: true };
  }
  if (token === normalized.accessToken) {
    return { valid: true };
  }
  return { valid: false, reason: 'rotated' };
}

export function buildQrWhatsAppMessage(params: {
  restaurantName: string;
  targetUrl: string;
  sectionLabel?: string;
  qrId?: string;
  customTemplate?: string;
}): string {
  const name = (params.restaurantName || 'MY RESTAURANT POS').trim();
  const lines = [
    `Welcome to ${name}.`,
    'Scan the attached QR Code or tap the official live link below to open our shared restaurant POS system:',
    params.targetUrl,
  ];
  if (params.sectionLabel && params.sectionLabel !== 'Main Application URL') {
    lines.push(`Target Station: ${params.sectionLabel}`);
  }
  if (params.qrId) {
    lines.push(`QR ID: ${params.qrId}`);
  }
  lines.push('Please log in using your authorized staff account.');
  return lines.join('\n');
}
