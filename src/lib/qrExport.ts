import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';

export interface QrRenderOptions {
  targetUrl: string;
  foregroundColor?: string;
  includeLogo?: boolean;
  logoDataUrl?: string;
  size?: number;
}

export interface QrPosterOptions extends QrRenderOptions {
  restaurantName: string;
  title: string;
  subtitle: string;
  sectionLabel: string;
  qrId: string;
  version: number;
  mode: 'permanent' | 'protected';
  generatedAt: string;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to load image'));
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

/**
 * Generates a razor-sharp high-resolution pure QR code PNG data URL (default 1200x1200).
 * Uses errorCorrectionLevel 'H' so centered restaurant logos scan reliably across
 * Android, iPhone, tablet, and handheld scanners.
 */
export async function generateQrCodeDataUrl(options: QrRenderOptions): Promise<string> {
  const size = options.size ?? 1200;
  const fg = options.foregroundColor || '#0B1220';

  const baseDataUrl = await QRCode.toDataURL(options.targetUrl, {
    width: size,
    margin: 3,
    errorCorrectionLevel: 'H',
    color: {
      dark: fg,
      light: '#FFFFFF',
    },
  });

  if (!options.includeLogo || !options.logoDataUrl) {
    return baseDataUrl;
  }

  try {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return baseDataUrl;

    const qrImg = await loadImage(baseDataUrl);
    ctx.drawImage(qrImg, 0, 0, size, size);

    const logoImg = await loadImage(options.logoDataUrl);
    const badgeSize = Math.round(size * 0.21);
    const pad = Math.round(badgeSize * 0.14);
    const cx = size / 2;
    const cy = size / 2;

    // White protective plate behind the logo badge for reliable scanning
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(
      ctx,
      cx - badgeSize / 2 - pad,
      cy - badgeSize / 2 - pad,
      badgeSize + pad * 2,
      badgeSize + pad * 2,
      Math.round(badgeSize * 0.24)
    );
    ctx.fill();

    // Subtle border
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = Math.max(2, Math.round(size * 0.004));
    ctx.stroke();

    // Clipped logo image
    ctx.save();
    drawRoundedRect(
      ctx,
      cx - badgeSize / 2,
      cy - badgeSize / 2,
      badgeSize,
      badgeSize,
      Math.round(badgeSize * 0.18)
    );
    ctx.clip();

    const ratio = Math.min(badgeSize / logoImg.width, badgeSize / logoImg.height);
    const dw = logoImg.width * ratio;
    const dh = logoImg.height * ratio;
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(cx - badgeSize / 2, cy - badgeSize / 2, badgeSize, badgeSize);
    ctx.drawImage(logoImg, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();

    return canvas.toDataURL('image/png', 1.0);
  } catch {
    return baseDataUrl;
  }
}

/**
 * Renders a high-resolution (1600x2160 px) branded access poster PNG suitable for
 * printing, WhatsApp sharing, framing at the counter, or saving to staff devices.
 */
export async function generateBrandedQrPosterDataUrl(
  options: QrPosterOptions
): Promise<string> {
  const W = 1600;
  const H = 2160;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize poster canvas.');
  }

  // Deep navy background gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#0B1730');
  bg.addColorStop(0.55, '#12254B');
  bg.addColorStop(1, '#1A2B5E');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top subtle accent bar
  const accent = ctx.createLinearGradient(0, 0, W, 0);
  accent.addColorStop(0, '#3B82F6');
  accent.addColorStop(0.5, '#38BDF8');
  accent.addColorStop(1, '#6366F1');
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, W, 22);

  // Decorative subtle soft radial glow
  const glow = ctx.createRadialGradient(W / 2, 760, 80, W / 2, 760, 720);
  glow.addColorStop(0, 'rgba(56, 189, 248, 0.16)');
  glow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Header logo or monogram
  let cursorY = 128;
  const logoFrame = 132;
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.35)';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, (W - logoFrame) / 2, cursorY, logoFrame, logoFrame, 30);
  ctx.fill();
  ctx.stroke();

  let drewLogo = false;
  if (options.logoDataUrl) {
    try {
      const img = await loadImage(options.logoDataUrl);
      ctx.save();
      drawRoundedRect(ctx, (W - logoFrame) / 2 + 10, cursorY + 10, logoFrame - 20, logoFrame - 20, 22);
      ctx.clip();
      const ratio = Math.max((logoFrame - 20) / img.width, (logoFrame - 20) / img.height);
      const dw = img.width * ratio;
      const dh = img.height * ratio;
      ctx.drawImage(img, W / 2 - dw / 2, cursorY + logoFrame / 2 - dh / 2, dw, dh);
      ctx.restore();
      drewLogo = true;
    } catch {
      drewLogo = false;
    }
  }
  if (!drewLogo) {
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const monogram = (options.restaurantName || 'POS')
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0] || '')
      .join('')
      .toUpperCase() || 'POS';
    ctx.fillText(monogram, W / 2, cursorY + logoFrame / 2 + 2);
  }
  ctx.restore();

  cursorY += logoFrame + 56;

  // Restaurant Name
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 66px Inter, system-ui, sans-serif';
  ctx.fillText((options.restaurantName || 'MY RESTAURANT POS').toUpperCase(), W / 2, cursorY);
  cursorY += 58;

  // Headline badge
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 38px Inter, system-ui, sans-serif';
  ctx.fillText((options.title || 'SCAN TO ACCESS POS SYSTEM').toUpperCase(), W / 2, cursorY);
  cursorY += 48;

  // Subtitle
  ctx.fillStyle = 'rgba(226, 232, 240, 0.88)';
  ctx.font = '500 30px Inter, system-ui, sans-serif';
  const subLines = wrapText(ctx, options.subtitle, 1260);
  for (const line of subLines.slice(0, 2)) {
    ctx.fillText(line, W / 2, cursorY);
    cursorY += 42;
  }

  cursorY += 28;

  // Crisp White QR Card Frame
  const cardW = 1040;
  const cardH = 1040;
  const cardX = (W - cardW) / 2;
  const cardY = cursorY;

  ctx.save();
  ctx.shadowColor = 'rgba(2, 6, 23, 0.55)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fill();
  ctx.restore();

  // Render high-res QR inside card
  const qrDataUrl = await generateQrCodeDataUrl({
    targetUrl: options.targetUrl,
    foregroundColor: options.foregroundColor,
    includeLogo: options.includeLogo,
    logoDataUrl: options.logoDataUrl,
    size: 1000,
  });
  const qrImg = await loadImage(qrDataUrl);
  const qrInset = 56;
  ctx.drawImage(qrImg, cardX + qrInset, cardY + qrInset, cardW - qrInset * 2, cardH - qrInset * 2);

  cursorY = cardY + cardH + 68;

  // Section target label
  if (options.sectionLabel) {
    ctx.fillStyle = 'rgba(56, 189, 248, 0.16)';
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
    ctx.lineWidth = 2;
    const badgeLabel = options.sectionLabel.toUpperCase();
    ctx.font = '700 26px Inter, system-ui, sans-serif';
    const bw = Math.min(1100, ctx.measureText(badgeLabel).width + 64);
    drawRoundedRect(ctx, (W - bw) / 2, cursorY - 36, bw, 56, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#BAE6FD';
    ctx.fillText(badgeLabel, W / 2, cursorY + 2);
    cursorY += 64;
  }

  // Official URL Box
  const urlBoxW = 1320;
  const urlBoxH = 92;
  ctx.fillStyle = 'rgba(2, 6, 23, 0.55)';
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, (W - urlBoxW) / 2, cursorY, urlBoxW, urlBoxH, 22);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F8FAFC';
  const maxUrlWidth = urlBoxW - 60;
  let urlFontSize = 30;
  ctx.font = `600 ${urlFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  while (urlFontSize > 18 && ctx.measureText(options.targetUrl).width > maxUrlWidth) {
    urlFontSize -= 2;
    ctx.font = `600 ${urlFontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  }
  ctx.fillText(options.targetUrl, W / 2, cursorY + urlBoxH / 2 + 10);
  cursorY += urlBoxH + 54;

  // Steps footer
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '600 26px Inter, system-ui, sans-serif';
  ctx.fillText(
    '1. Open Camera / QR Scanner     •     2. Scan Code     •     3. Sign In with Staff Credentials',
    W / 2,
    cursorY
  );
  cursorY += 54;

  // Subtle bottom divider
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(140, cursorY);
  ctx.lineTo(W - 140, cursorY);
  ctx.stroke();
  cursorY += 46;

  // Compatibility + QR metadata
  ctx.fillStyle = 'rgba(148, 163, 184, 0.9)';
  ctx.font = '500 24px Inter, system-ui, sans-serif';
  const dateLabel = options.generatedAt ? new Date(options.generatedAt).toLocaleDateString() : '';
  const modeLabel = options.mode === 'protected' ? 'Protected Access Code' : 'Permanent Live Link';
  ctx.fillText(
    `Android · iPhone · Tablet · Desktop   |   ${modeLabel}   |   ${options.qrId} (v${options.version})${dateLabel ? ` · ${dateLabel}` : ''}`,
    W / 2,
    cursorY
  );

  return canvas.toDataURL('image/png', 1.0);
}

/**
 * Generates a print-ready high-resolution PDF (A4 or A5 portrait) embedding
 * the full branded QR Code poster so printing produces crisp edges with zero blur.
 */
export async function downloadQrPdf(
  options: QrPosterOptions & { paperSize?: 'a4' | 'a5'; filename?: string }
): Promise<void> {
  const paper = options.paperSize || 'a4';
  const posterDataUrl = await generateBrandedQrPosterDataUrl(options);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: paper,
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = paper === 'a4' ? 12 : 8;
  const availW = pageW - margin * 2;
  const availH = pageH - margin * 2;

  const posterAspect = 1600 / 2160;
  let drawW = availW;
  let drawH = drawW / posterAspect;
  if (drawH > availH) {
    drawH = availH;
    drawW = drawH * posterAspect;
  }

  const offsetX = (pageW - drawW) / 2;
  const offsetY = (pageH - drawH) / 2;

  doc.addImage(posterDataUrl, 'PNG', offsetX, offsetY, drawW, drawH, undefined, 'FAST');

  const safeName =
    options.filename ||
    `${(options.restaurantName || 'restaurant-pos')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-qr-${paper}.pdf`;
  doc.save(safeName);
}

export function triggerDataUrlDownload(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function dataUrlToPngFile(dataUrl: string, filename: string): Promise<File> {
  const res = await fetch(dataUrl);
  const blob = await res.blob();
  return new File([blob], filename, { type: 'image/png' });
}
