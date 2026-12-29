const PIN_SALT = 'MY_RESTAURANT_POS_V1::';

/**
 * Deterministic salted SHA-256 hash using Web Crypto with fast sync fallback
 * for initial synchronous seed generation (matching the same digest format).
 */
export async function hashPinAsync(pin: string): Promise<string> {
  const data = new TextEncoder().encode(`${PIN_SALT}${pin.trim()}`);
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return hashPinSync(pin);
}

/**
 * Synchronous FNV-1a + mixing fallback used solely when comparing initial
 * seeded credentials synchronously before async Web Crypto settles.
 */
export function hashPinSync(pin: string): string {
  const str = `${PIN_SALT}${pin.trim()}`;
  let h1 = 0xdeadbeef ^ str.length;
  let h2 = 0x41c6ce57 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fnv_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyPin(input: string, storedHash: string): Promise<boolean> {
  if (!storedHash) return false;
  if (storedHash.startsWith('fnv_')) {
    return hashPinSync(input) === storedHash;
  }
  const digest = await hashPinAsync(input);
  return digest === storedHash;
}

export function playChime(type: 'order' | 'ready' | 'alert' = 'order'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes =
      type === 'ready'
        ? [587.33, 880, 1174.66]
        : type === 'alert'
        ? [330, 261.63]
        : [523.25, 659.25];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.12);
      gain.gain.setValueAtTime(0.001, now + idx * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.12);
      osc.stop(now + idx * 0.12 + 0.38);
    });
  } catch {
    // Ignore audio context autoplay restrictions silently
  }
}
