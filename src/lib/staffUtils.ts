import { StaffMember, StaffRole } from '../types/pos';

export interface StaffAvatarPreset {
  id: string;
  label: string;
  gradient: string;
  swatch: string;
}

export const STAFF_AVATAR_PRESETS: StaffAvatarPreset[] = [
  { id: 'purple', label: 'Purple', gradient: 'from-indigo-500 to-purple-600', swatch: '#7C3AED' },
  { id: 'green', label: 'Green', gradient: 'from-emerald-500 to-green-600', swatch: '#10B981' },
  { id: 'orange', label: 'Orange', gradient: 'from-orange-500 to-amber-600', swatch: '#F97316' },
  { id: 'red', label: 'Red', gradient: 'from-rose-500 to-red-600', swatch: '#EF4444' },
  { id: 'blue', label: 'Blue', gradient: 'from-sky-500 to-blue-600', swatch: '#3B82F6' },
  { id: 'brown', label: 'Brown', gradient: 'from-amber-700 to-stone-700', swatch: '#92400E' },
];

export function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'ST';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export function normalizePhoneForSearch(phone?: string): string {
  return (phone || '').replace(/[\s\-()+]/g, '').toLowerCase();
}

export function filterStaffByQuery(
  staff: StaffMember[],
  query: string,
  onlyWaiters: boolean
): StaffMember[] {
  const q = query.trim().toLowerCase();
  const qDigits = normalizePhoneForSearch(q);

  return staff.filter((member) => {
    if (!member.active || !member.permissions.canLogin) return false;
    if (onlyWaiters && member.role !== 'waiter') return false;
    if (!q) return true;
    const phoneDigits = normalizePhoneForSearch(member.phone);
    return (
      member.name.toLowerCase().includes(q) ||
      (member.phone || '').toLowerCase().includes(q) ||
      (qDigits.length >= 2 && phoneDigits.includes(qDigits)) ||
      member.role.toLowerCase().includes(q) ||
      member.title.toLowerCase().includes(q)
    );
  });
}

export function getStaffRoleBadgeClasses(role: StaffRole): string {
  switch (role) {
    case 'waiter':
      return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
    case 'admin':
      return 'bg-violet-500/15 text-violet-300 border-violet-400/30';
    case 'manager':
      return 'bg-indigo-500/15 text-indigo-300 border-indigo-400/30';
    case 'cashier':
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
    case 'kitchen':
      return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
    case 'barista':
      return 'bg-rose-500/15 text-rose-300 border-rose-400/30';
    case 'inventory':
      return 'bg-slate-500/20 text-slate-300 border-slate-400/30';
    case 'accountant':
      return 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30';
    default:
      return 'bg-slate-500/20 text-slate-300 border-slate-400/30';
  }
}

/**
 * Resize an uploaded staff profile image on a canvas to <= maxSize x maxSize
 * so Firestore staff_bundle documents stay compact across all devices.
 */
export function resizeStaffPhoto(file: File, maxSize = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const src = typeof reader.result === 'string' ? reader.result : '';
      if (!src) {
        reject(new Error('Invalid image content.'));
        return;
      }
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const size = Math.min(maxSize, Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(src);
          return;
        }
        // Center-crop square avatar
        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, size, size);
        try {
          const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
          resolve(dataUrl);
        } catch {
          resolve(src);
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function isStaffLoginAudit(moduleName: string, action: string): boolean {
  const m = moduleName.toLowerCase();
  const a = action.toLowerCase();
  return m === 'auth' || a.includes('login') || a.includes('logout') || a.includes('sign out');
}
