import QRCode from 'qrcode';
import { formatMoney, IssuedReceipt, ReceiptPaperSize, ReceiptTemplateId } from '../types/pos';
import { buildSafeQrPayload } from './receiptBuilder';

export function getPaperDimensionsMm(
  paperSize: ReceiptPaperSize,
  customWidthMm = 80,
  customHeightMm = 240
): { widthMm: number; heightMm: number; isThermal: boolean; label: string } {
  switch (paperSize) {
    case '58mm':
      return { widthMm: 58, heightMm: 220, isThermal: true, label: '58mm Thermal' };
    case '80mm':
      return { widthMm: 80, heightMm: 260, isThermal: true, label: '80mm Thermal' };
    case 'a5':
      return { widthMm: 148, heightMm: 210, isThermal: false, label: 'A5 (148 × 210mm)' };
    case 'a4':
      return { widthMm: 210, heightMm: 297, isThermal: false, label: 'A4 (210 × 297mm)' };
    case 'custom': {
      const w = Math.max(48, Math.min(300, Number(customWidthMm) || 80));
      const h = Math.max(100, Math.min(500, Number(customHeightMm) || 240));
      return { widthMm: w, heightMm: h, isThermal: w <= 90, label: `Custom (${w} × ${h}mm)` };
    }
  }
}

export async function generateReceiptQrDataUrl(receipt: IssuedReceipt): Promise<string> {
  try {
    const payload = buildSafeQrPayload(receipt);
    return await QRCode.toDataURL(payload, {
      width: 240,
      margin: 1,
      color: { dark: '#000000', light: '#FFFFFF' },
      errorCorrectionLevel: 'M',
    });
  } catch {
    return '';
  }
}

export function printReceiptWithPaperSize(
  paperSize: ReceiptPaperSize,
  customWidthMm = 80,
  customHeightMm = 240
): void {
  const { widthMm, heightMm, isThermal } = getPaperDimensionsMm(
    paperSize,
    customWidthMm,
    customHeightMm
  );
  const styleId = 'pos-dynamic-page-style';
  document.getElementById(styleId)?.remove();

  const styleEl = document.createElement('style');
  styleEl.id = styleId;
  const pageSize = isThermal ? `${widthMm}mm auto` : `${widthMm}mm ${heightMm}mm`;
  const margin = isThermal ? '2mm' : '10mm';
  styleEl.textContent = `
    @media print {
      @page {
        size: ${pageSize};
        margin: ${margin};
      }
      .print-area {
        width: ${isThermal ? `${Math.max(46, widthMm - 4)}mm` : '100%'} !important;
        max-width: ${isThermal ? `${Math.max(46, widthMm - 4)}mm` : `${widthMm - 16}mm`} !important;
        margin: 0 auto !important;
        padding: ${isThermal ? '2mm' : '8mm'} !important;
        position: static !important;
        inset: auto !important;
      }
    }
  `;
  document.head.appendChild(styleEl);

  const cleanup = () => {
    document.getElementById(styleId)?.remove();
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
  setTimeout(cleanup, 3000);
}

/**
 * Generates and downloads a crisp vector PDF tailored to the exact selected
 * paper size (58mm, 80mm, A5, A4, or Custom) and active receipt template.
 */
export async function downloadReceiptPdf(
  receipt: IssuedReceipt,
  templateOverride?: ReceiptTemplateId,
  paperOverride?: ReceiptPaperSize
): Promise<void> {
  const tpl = templateOverride || receipt.templateId;
  const paper = paperOverride || receipt.paperSize;
  const dims = getPaperDimensionsMm(
    paper,
    receipt.customPaperWidthMm,
    receipt.customPaperHeightMm
  );
  const isThermal = dims.isThermal;
  const padX = isThermal ? 4 : 14;
  const lineH = isThermal ? 3.8 : 5.6;
  const usableW = dims.widthMm - padX * 2;
  const snap = receipt.restaurantSnapshot;
  const f = snap.fields;

  // Estimate height for thermal rolls so nothing is ever cut off
  const estimatedThermalH = Math.max(
    140,
    95 + receipt.items.length * (isThermal ? 7.5 : 8) + (snap.showQrCode && tpl === 'modern_thermal' ? 34 : 0) + (snap.showSignature ? 18 : 0)
  );
  const pageH = isThermal ? Math.max(dims.heightMm, estimatedThermalH) : dims.heightMm;

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [dims.widthMm, pageH],
  });

  // Template 1 warm ivory background option
  if (tpl === 'steakhouse' && snap.warmIvoryPaper) {
    doc.setFillColor(251, 248, 241);
    doc.rect(0, 0, dims.widthMm, pageH, 'F');
  }

  const fontName = tpl === 'hotel' ? 'times' : tpl === 'steakhouse' ? 'courier' : 'helvetica';
  const baseFont = isThermal ? (dims.widthMm <= 60 ? 6.5 : 7.5) : 9.5;
  const titleFont = isThermal ? (dims.widthMm <= 60 ? 10 : 12) : 17;
  let y = isThermal ? 6 : 14;

  const money = (v: number) => formatMoney(v, 'USD', receipt.exchangeRate);
  const drawDotted = () => {
    doc.setDrawColor(110, 110, 110);
    doc.setLineDashPattern([0.8, 0.8], 0);
    doc.line(padX, y, dims.widthMm - padX, y);
    doc.setLineDashPattern([], 0);
    y += lineH * 0.9;
  };
  const drawRow = (left: string, right: string, bold = false, size = baseFont) => {
    doc.setFont(fontName, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const maxLeftW = usableW * 0.65;
    const leftLines = doc.splitTextToSize(left, maxLeftW) as string[];
    doc.text(leftLines[0] || '', padX, y);
    doc.text(right, dims.widthMm - padX, y, { align: 'right' });
    y += lineH;
    for (let i = 1; i < leftLines.length; i++) {
      doc.text(leftLines[i], padX + 2, y);
      y += lineH * 0.85;
    }
  };

  doc.setTextColor(15, 15, 15);

  // Optional Logo
  if (f.logo && snap.logoDataUrl && snap.logoDataUrl.startsWith('data:image/')) {
    try {
      const logoSize = isThermal ? 12 : 18;
      doc.addImage(
        snap.logoDataUrl,
        snap.logoDataUrl.includes('png') ? 'PNG' : 'JPEG',
        (dims.widthMm - logoSize) / 2,
        y,
        logoSize,
        logoSize
      );
      y += logoSize + 3;
    } catch {
      // Ignore unsupported logo format
    }
  }

  // Header
  doc.setFont(fontName, 'bold');
  doc.setFontSize(titleFont);
  doc.text(snap.name.toUpperCase(), dims.widthMm / 2, y, { align: 'center' });
  y += lineH * 1.15;

  doc.setFont(fontName, 'normal');
  doc.setFontSize(baseFont - 0.5);
  if (f.address && snap.address) {
    const addrLines = doc.splitTextToSize(snap.address, usableW) as string[];
    addrLines.forEach((ln) => {
      doc.text(ln, dims.widthMm / 2, y, { align: 'center' });
      y += lineH * 0.85;
    });
  }
  if (f.phone && snap.phone) {
    doc.text(`Tel: ${snap.phone}`, dims.widthMm / 2, y, { align: 'center' });
    y += lineH * 0.9;
  }
  if (tpl === 'hotel' && f.restaurantCode && snap.code) {
    doc.text(`Code: ${snap.code}`, dims.widthMm / 2, y, { align: 'center' });
    y += lineH * 0.9;
  }

  const isPrelim = Boolean(receipt.isPreliminary || receipt.billType === 'preliminary');
  const isUnpaidOrPartial = isPrelim || receipt.status === 'unpaid' || receipt.status === 'partial';

  if (tpl === 'hotel') {
    y += 1;
    doc.setFont(fontName, 'bold');
    doc.setFontSize(titleFont - 1);
    doc.text(isPrelim ? 'PRELIMINARY BILL' : 'RECEIPT', dims.widthMm / 2, y, { align: 'center' });
    y += lineH * 1.1;
  }

  if (isUnpaidOrPartial) {
    doc.setFont(fontName, 'bold');
    doc.setFontSize(baseFont + 0.5);
    const bannerText = isPrelim
      ? receipt.status === 'partial'
        ? 'PRELIMINARY BILL · PAYMENT PENDING'
        : 'PAYMENT PENDING · UNPAID'
      : receipt.status === 'partial'
      ? 'PARTIAL PAYMENT · BALANCE DUE'
      : 'PAYMENT PENDING · UNPAID';
    doc.text(bannerText, dims.widthMm / 2, y, { align: 'center' });
    y += lineH * 1.1;
  }

  drawDotted();

  // Metadata
  if (f.receiptNumber) drawRow(isPrelim ? 'Bill #' : 'Receipt #', receipt.receiptNumber, true);
  if ((tpl !== 'steakhouse' || f.transactionId) && f.transactionId) {
    drawRow(isPrelim ? 'Ref ID' : 'Transaction ID', receipt.transactionId);
  }
  if (f.dateTime) drawRow('Date & Time', new Date(receipt.issuedAt).toLocaleString());
  if (f.orderType) drawRow('Order Mode', receipt.orderType.toUpperCase(), tpl === 'modern_thermal');
  if (f.tableNumber && receipt.tableNumber) drawRow('Table', receipt.tableNumber);
  if (f.partySize && receipt.orderType === 'dine-in') drawRow('Party Size', String(receipt.partySize));
  if (f.customerName && receipt.customerName) drawRow('Customer', receipt.customerName);
  if (f.customerPhone && receipt.customerPhone && tpl === 'hotel') {
    drawRow('Phone', receipt.customerPhone);
  }
  if (f.waiterName) drawRow('Waiter', receipt.waiterName);
  if (f.cashierName) drawRow('Cashier', receipt.cashierName);

  drawDotted();

  // Items header
  drawRow(tpl === 'hotel' ? 'DESCRIPTION' : 'QTY  ITEM', 'AMOUNT', true);
  drawDotted();

  receipt.items.forEach((it) => {
    const label = `${it.qty}x ${it.name}${it.variantName ? ` (${it.variantName})` : ''}`;
    drawRow(label, money(it.unitPrice * it.qty));
    if (f.unitPrice && it.qty > 1) {
      doc.setFont(fontName, 'normal');
      doc.setFontSize(Math.max(5.5, baseFont - 1));
      doc.text(`   @ ${money(it.unitPrice)} each`, padX, y);
      y += lineH * 0.78;
    }
  });

  drawDotted();

  // Financial Summary
  if (tpl === 'hotel' && f.foodDrinksBreakdown) {
    drawRow('Food & Drinks', money(receipt.foodDrinksTotal));
  }
  if (tpl === 'hotel' && f.extraOrdersBreakdown && receipt.extraOrdersTotal > 0) {
    drawRow('Additional Orders', money(receipt.extraOrdersTotal));
  }
  if (f.subtotal) drawRow('Subtotal', money(receipt.subtotal));
  if (f.serviceFee && receipt.serviceFee > 0) drawRow('Service Charge', money(receipt.serviceFee));
  if (f.tax && receipt.tax > 0) drawRow(`Tax (${receipt.taxRate}%)`, money(receipt.tax));
  if (f.discount && receipt.discount > 0) drawRow('Discount', `-${money(receipt.discount)}`);
  if (f.deliveryFee && receipt.deliveryFee > 0) drawRow('Delivery Fee', money(receipt.deliveryFee));
  if (f.tip && receipt.tip > 0) drawRow('Tip', money(receipt.tip));

  y += 1;
  drawRow(
    isPrelim ? 'EST. GRAND TOTAL' : tpl === 'modern_thermal' ? 'NET TOTAL' : 'TOTAL',
    money(receipt.total),
    true,
    baseFont + 1.5
  );
  if (f.dualCurrency) {
    drawRow('TOTAL (SLSH)', formatMoney(receipt.total, 'SLSH', receipt.exchangeRate), false, baseFont - 0.5);
  }
  if (f.paidBalance) {
    drawRow('PAID', money(receipt.paidAmount));
    drawRow('BALANCE DUE', money(receipt.balanceDue), receipt.balanceDue > 0.01);
  }
  if (receipt.paymentMethod) {
    drawRow('Method', receipt.paymentMethod.toUpperCase());
  }

  // QR Code for Modern POS Thermal template
  if (tpl === 'modern_thermal' && snap.showQrCode && f.qrCode) {
    const qrDataUrl = await generateReceiptQrDataUrl(receipt);
    if (qrDataUrl) {
      y += 2;
      drawDotted();
      const qrSize = isThermal ? 24 : 30;
      doc.addImage(qrDataUrl, 'PNG', (dims.widthMm - qrSize) / 2, y, qrSize, qrSize);
      y += qrSize + 3;
      doc.setFont(fontName, 'normal');
      doc.setFontSize(Math.max(5.5, baseFont - 1.2));
      doc.text(`Scan to verify · ${receipt.qrVerifyCode}`, dims.widthMm / 2, y, { align: 'center' });
      y += lineH;
    }
  }

  // Optional Signature
  if (snap.showSignature && f.signature && (tpl === 'steakhouse' || tpl === 'hotel')) {
    y += 5;
    doc.setDrawColor(80, 80, 80);
    const sigW = usableW * 0.65;
    doc.line((dims.widthMm - sigW) / 2, y, (dims.widthMm + sigW) / 2, y);
    y += lineH * 0.85;
    doc.setFont(fontName, 'normal');
    doc.setFontSize(baseFont - 1);
    doc.text('Customer Signature', dims.widthMm / 2, y, { align: 'center' });
    y += lineH;
  }

  // Footer
  if (isPrelim) {
    y += 2;
    doc.setFont(fontName, 'bold');
    doc.setFontSize(Math.max(5.5, baseFont - 0.8));
    doc.text('Preliminary bill - Not a payment receipt', dims.widthMm / 2, y, { align: 'center' });
    y += lineH;
  }
  if (f.footer && snap.footer) {
    y += 1;
    drawDotted();
    doc.setFont(fontName, 'bold');
    doc.setFontSize(baseFont - 0.5);
    const fLines = doc.splitTextToSize(snap.footer, usableW) as string[];
    fLines.forEach((ln) => {
      doc.text(ln, dims.widthMm / 2, y, { align: 'center' });
      y += lineH * 0.9;
    });
  }

  doc.save(`${receipt.receiptNumber}_${isPrelim ? 'PRELIM_' : ''}${tpl}_${paper}.pdf`);
}

export function buildFullReceiptShareText(receipt: IssuedReceipt): string {
  const snap = receipt.restaurantSnapshot;
  const isPrelim = Boolean(receipt.isPreliminary || receipt.billType === 'preliminary');
  const lines: string[] = [];
  lines.push(snap.name.toUpperCase());
  if (snap.address) lines.push(snap.address);
  if (snap.phone) lines.push(`Tel: ${snap.phone}`);
  if (isPrelim) {
    lines.push('*** PRELIMINARY BILL - PAYMENT PENDING / UNPAID ***');
  } else if (receipt.status === 'unpaid' || receipt.status === 'partial') {
    lines.push(`*** ${receipt.status === 'partial' ? 'PARTIAL PAYMENT - BALANCE DUE' : 'PAYMENT PENDING / UNPAID'} ***`);
  }
  lines.push('------------------------------');
  lines.push(`${isPrelim ? 'Bill #' : 'Receipt #'}: ${receipt.receiptNumber}`);
  lines.push(`${isPrelim ? 'Ref ID' : 'TXN ID'}: ${receipt.transactionId}`);
  lines.push(`Mode: ${receipt.orderType.toUpperCase()}${receipt.tableNumber ? ` · ${receipt.tableNumber}` : ''}`);
  lines.push(`Date: ${new Date(receipt.issuedAt).toLocaleString()}`);
  lines.push(`Waiter: ${receipt.waiterName} | Cashier: ${receipt.cashierName}`);
  if (receipt.customerName) lines.push(`Customer: ${receipt.customerName}`);
  lines.push('------------------------------');
  receipt.items.forEach((it) => {
    lines.push(`${it.qty}x ${it.name}${it.variantName ? ` (${it.variantName})` : ''}  ${formatMoney(it.unitPrice * it.qty, 'USD', receipt.exchangeRate)}`);
  });
  lines.push('------------------------------');
  lines.push(`Subtotal: ${formatMoney(receipt.subtotal, 'USD', receipt.exchangeRate)}`);
  if (receipt.serviceFee > 0) lines.push(`Service Charge: ${formatMoney(receipt.serviceFee, 'USD', receipt.exchangeRate)}`);
  if (receipt.tax > 0) lines.push(`Tax (${receipt.taxRate}%): ${formatMoney(receipt.tax, 'USD', receipt.exchangeRate)}`);
  if (receipt.discount > 0) lines.push(`Discount: -${formatMoney(receipt.discount, 'USD', receipt.exchangeRate)}`);
  if (receipt.deliveryFee > 0) lines.push(`Delivery Fee: ${formatMoney(receipt.deliveryFee, 'USD', receipt.exchangeRate)}`);
  if (receipt.tip > 0) lines.push(`Tip: ${formatMoney(receipt.tip, 'USD', receipt.exchangeRate)}`);
  lines.push(`${isPrelim ? 'EST. GRAND TOTAL' : 'TOTAL'} (USD): ${formatMoney(receipt.total, 'USD', receipt.exchangeRate)}`);
  lines.push(`${isPrelim ? 'EST. GRAND TOTAL' : 'TOTAL'} (SLSH): ${formatMoney(receipt.total, 'SLSH', receipt.exchangeRate)}`);
  lines.push(`Paid: ${formatMoney(receipt.paidAmount, 'USD', receipt.exchangeRate)}`);
  lines.push(`Balance: ${formatMoney(receipt.balanceDue, 'USD', receipt.exchangeRate)}`);
  lines.push(`Status: ${isPrelim ? 'PAYMENT PENDING / UNPAID' : receipt.status.toUpperCase()}`);
  if (isPrelim) {
    lines.push('Note: Preliminary bill only. Payment has not been confirmed.');
  }
  if (snap.footer) {
    lines.push('------------------------------');
    lines.push(snap.footer);
  }
  return lines.join('\n');
}

export function getWhatsAppShareUrl(receipt: IssuedReceipt): string {
  const text = buildFullReceiptShareText(receipt);
  const phoneDigits = receipt.customerPhone.replace(/\D/g, '');
  const base = phoneDigits.length >= 7 ? `https://wa.me/${phoneDigits}` : 'https://wa.me/';
  return `${base}?text=${encodeURIComponent(text)}`;
}

export async function shareReceiptRecord(
  receipt: IssuedReceipt,
  onResult: (msg: string, tone: 'success' | 'error' | 'info') => void
): Promise<void> {
  const text = buildFullReceiptShareText(receipt);
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: `${receipt.restaurantSnapshot.name} - ${receipt.receiptNumber}`,
        text,
      });
      onResult('Receipt shared', 'success');
      return;
    } catch (err) {
      if ((err as DOMException)?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    onResult('Receipt copied to clipboard', 'success');
  } catch {
    onResult('Could not copy receipt automatically', 'error');
  }
}
