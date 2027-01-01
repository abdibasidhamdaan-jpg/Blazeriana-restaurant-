export interface ConnectedDeviceRecord {
  deviceId: string;
  name: string;
  platform: string;
  browser: string;
  staffId?: string | null;
  staffName?: string | null;
  staffRole?: string | null;
  ip?: string | null;
  online: boolean;
  revoked: boolean;
  firstSeenAt: string;
  lastSeenAt: string;
}

export function detectDeviceInfo(userAgent?: string | null): {
  platform: string;
  browser: string;
  name: string;
} {
  const ua = (userAgent || '').trim();
  const lower = ua.toLowerCase();

  let platform = 'Desktop Computer';
  if (/ipad/.test(lower) || (/android/.test(lower) && !/mobile/.test(lower))) {
    platform = 'Tablet';
  } else if (/iphone/.test(lower)) {
    platform = 'iPhone';
  } else if (/android/.test(lower)) {
    platform = 'Android Phone';
  } else if (/macintosh|mac os x/.test(lower)) {
    platform = 'Mac / Laptop';
  } else if (/windows/.test(lower)) {
    platform = 'Windows PC';
  } else if (/linux/.test(lower)) {
    platform = 'Linux PC';
  }

  let browser = 'Browser';
  if (/edg\//.test(lower)) browser = 'Edge';
  else if (/chrome\/|crios\//.test(lower)) browser = 'Chrome';
  else if (/firefox\/|fxios\//.test(lower)) browser = 'Firefox';
  else if (/safari\//.test(lower) && !/chrome/.test(lower)) browser = 'Safari';

  return {
    platform,
    browser,
    name: `${platform} · ${browser}`,
  };
}

export function isAllowedCorsOrigin(
  origin: string | undefined | null,
  allowedEnvUrl?: string | null
): boolean {
  if (!origin) return true;
  const trimmed = origin.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    // Allow localhost/LAN dev access
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host)
    ) {
      return true;
    }
    // Allow AI Studio / Cloud Run preview & shared origins
    if (host.endsWith('.run.app') || host.endsWith('.web.app') || host.endsWith('.firebaseapp.com')) {
      return true;
    }
    if (allowedEnvUrl) {
      try {
        const envOrigin = new URL(allowedEnvUrl).origin;
        if (parsed.origin === envOrigin) return true;
      } catch {
        // ignore invalid env url
      }
    }
    return false;
  } catch {
    return false;
  }
}

export function sanitizeDeviceId(raw?: string | null): string {
  const cleaned = (raw || '').trim().replace(/[^a-zA-Z0-9._\-:]/g, '').slice(0, 120);
  return cleaned;
}
