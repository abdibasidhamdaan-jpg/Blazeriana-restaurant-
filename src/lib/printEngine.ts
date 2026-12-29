import { formatMoney, IssuedReceipt, ReceiptPaperSize, ReceiptTemplateId } from '../types/pos';
import { generateReceiptQrDataUrl, getPaperDimensionsMm } from './receiptExport';

const BRIDGE_STORAGE_KEY = 'hamdaan_pos_print_bridge_url';
const PRINTER_SIM_OFFLINE_KEY = 'hamdaan_pos_printer_disconnected';

export interface PrinterAvailability {
  available: boolean;
  mode: 'browser' | 'bridge';
  label: string;
  detail: string;
  bridgeUrl?: string;
}

export interface PrintExecutionResult {
  ok: boolean;
  method: 'browser' | 'bridge';
  confirmed: boolean;
  error?: string;
}

export function getPrintBridgeUrl(): string {
  try {
    return (localStorage.getItem(BRIDGE_STORAGE_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setPrintBridgeUrl(url: string): void {
  try {
    const clean = url.trim();
    if (clean) localStorage.setItem(BRIDGE_STORAGE_KEY, clean);
    else localStorage.removeItem(BRIDGE_STORAGE_KEY);
  } catch {
    // ignore storage quota errors
  }
}

export function isPrinterSimulatedDisconnected(): boolean {
  try {
    return localStorage.getItem(PRINTER_SIM_OFFLINE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPrinterSimulatedDisconnected(disconnected: boolean): void {
  try {
    if (disconnected) localStorage.setItem(PRINTER_SIM_OFFLINE_KEY, '1');
    else localStorage.removeItem(PRINTER_SIM_OFFLINE_KEY);
  } catch {
    // ignore
  }
}

export async function detectPrinterAvailability(): Promise<PrinterAvailability> {
  if (isPrinterSimulatedDisconnected()) {
    return {
      available: false,
      mode: 'browser',
      label: 'Printer Disconnected',
      detail: 'Printer offline / disconnected. Reconnect printer and click Retry.',
    };
  }

  const bridgeUrl = getPrintBridgeUrl();
  if (bridgeUrl) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 2200);
      const res = await fetch(`${bridgeUrl.replace(/\/$/, '')}/health`, {
        method: 'GET',
        signal: ctrl.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        return {
          available: true,
          mode: 'bridge',
          label: 'Direct Print Bridge Connected',
          detail: bridgeUrl,
          bridgeUrl,
        };
      }
      return {
        available: false,
        mode: 'bridge',
        label: 'Print Bridge Unreachable',
        detail: `HTTP ${res.status} from ${bridgeUrl}. Check bridge or switch to browser printer.`,
        bridgeUrl,
      };
    } catch {
      return {
        available: false,
        mode: 'bridge',
        label: 'Print Bridge Offline',
        detail: `Cannot reach ${bridgeUrl}. Verify thermal printer bridge is running.`,
        bridgeUrl,
      };
    }
  }

  if (typeof window === 'undefined' || typeof window.print !== 'function') {
    return {
      available: false,
      mode: 'browser',
      label: 'Printing Not Supported',
      detail: 'This browser does not support printing. Use Download PDF instead.',
    };
  }

  return {
    available: true,
    mode: 'browser',
    label: 'System Print Spooler Ready',
    detail: 'Compatible with thermal (58mm/80mm) & standard (A5/A4) printers.',
  };
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a completely self-contained standalone HTML receipt document
 * tailored to the exact selected template and paper size (58mm, 80mm, A5, A4, Custom).
 * Because it prints inside an isolated iframe, modal overlays, scrollbars, and
 * dark-mode styles can NEVER clip, shift, or blank out the receipt.
 */
export function buildStandaloneReceiptHtml(
  receipt: IssuedReceipt,
  templateId: ReceiptTemplateId,
  paperSize: ReceiptPaperSize,
  qrDataUrl: string
): string {
  const dims = getPaperDimensionsMm(
    paperSize,
    receipt.customPaperWidthMm,
    receipt.customPaperHeightMm
  );
  const isThermal = dims.isThermal;
  const is58 = paperSize === '58mm' || dims.widthMm <= 62;
  const snap = receipt.restaurantSnapshot;
  const f = snap.fields;
  const isPrelim = Boolean(receipt.isPreliminary || receipt.billType === 'preliminary');
  const isUnpaidOrPartial = isPrelim || receipt.status === 'unpaid' || receipt.status === 'partial';
  const money = (v: number) => escapeHtml(formatMoney(v, 'USD', receipt.exchangeRate));
  const slsh = (v: number) => escapeHtml(formatMoney(v, 'SLSH', receipt.exchangeRate));
  const dateStr = escapeHtml(new Date(receipt.issuedAt).toLocaleString());

  const pageWidthMm = isThermal ? dims.widthMm : dims.widthMm;
  const pageSizeCss = isThermal ? `${dims.widthMm}mm auto` : `${dims.widthMm}mm ${dims.heightMm}mm`;
  const contentWidthMm = isThermal ? Math.max(46, dims.widthMm - 4) : dims.widthMm - 20;
  const bodyPad = isThermal ? '2mm 1.5mm 4mm 1.5mm' : '8mm 10mm';
  const baseFontPt = is58 ? 7.5 : isThermal ? 8.5 : 10.5;
  const titleFontPt = is58 ? 10.5 : isThermal ? 13 : 18;
  const bgHex = templateId === 'steakhouse' && snap.warmIvoryPaper ? '#FBF8F1' : '#FFFFFF';
  const fontFamily =
    templateId === 'hotel'
      ? "Georgia, 'Times New Roman', serif"
      : templateId === 'steakhouse'
      ? "'IBM Plex Mono', 'Courier New', monospace"
      : "'DM Sans', system-ui, -apple-system, sans-serif";

  const logoHtml =
    f.logo && snap.logoDataUrl
      ? `<img src="${snap.logoDataUrl}" alt="${escapeHtml(snap.name)}" class="logo" />`
      : '';

  const bannerText = isPrelim
    ? receipt.status === 'partial'
      ? 'PRELIMINARY BILL — PAYMENT PENDING · PARTIAL'
      : 'PRELIMINARY BILL — PAYMENT PENDING / UNPAID'
    : receipt.status === 'unpaid'
    ? 'PAYMENT PENDING / UNPAID'
    : receipt.status === 'partial'
    ? 'PARTIAL PAYMENT — BALANCE DUE'
    : '';

  const itemsHtml =
    templateId === 'modern_thermal'
      ? `
        <div class="grid-hdr">
          <span class="c-qty">QTY</span>
          <span class="c-item">ITEM</span>
          <span class="c-price">PRICE</span>
          <span class="c-tot">TOTAL</span>
        </div>
        <div class="sep-dot"></div>
        ${receipt.items
          .map(
            (it) => `
          <div class="grid-row">
            <span class="c-qty b">${it.qty}</span>
            <span class="c-item">${escapeHtml(it.name)}${it.variantName ? ` (${escapeHtml(it.variantName)})` : ''}${it.modifiers.length ? `<div class="sub">+ ${escapeHtml(it.modifiers.join(', '))}</div>` : ''}${it.notes ? `<div class="sub">Note: ${escapeHtml(it.notes)}</div>` : ''}</span>
            <span class="c-price num">${it.unitPrice.toFixed(2)}</span>
            <span class="c-tot num b">${(it.unitPrice * it.qty).toFixed(2)}</span>
          </div>`
          )
          .join('')}
      `
      : `
        <div class="row hdr b">
          <span>${templateId === 'hotel' ? 'DESCRIPTION' : 'QTY / ITEM'}</span>
          <span>${templateId === 'hotel' ? 'AMOUNT' : 'TOTAL'}</span>
        </div>
        <div class="sep-dot"></div>
        ${receipt.items
          .map(
            (it) => `
          <div class="item-block">
            <div class="row">
              <span class="item-name">${it.qty} × ${escapeHtml(it.name)}${it.variantName ? ` (${escapeHtml(it.variantName)})` : ''}</span>
              <span class="num b">${money(it.unitPrice * it.qty)}</span>
            </div>
            ${f.unitPrice && (it.qty > 1 || templateId === 'hotel') ? `<div class="sub">@ ${money(it.unitPrice)} each</div>` : ''}
            ${it.modifiers.length ? `<div class="sub">+ ${escapeHtml(it.modifiers.join(', '))}</div>` : ''}
            ${it.notes ? `<div class="sub">Note: ${escapeHtml(it.notes)}</div>` : ''}
          </div>`
          )
          .join('')}
      `;

  const metaRows: string[] = [];
  if (f.receiptNumber) metaRows.push(`<div class="row"><span class="muted">${isPrelim ? 'BILL #' : 'RECEIPT #'}</span><span class="num b">${escapeHtml(receipt.receiptNumber)}</span></div>`);
  if (f.transactionId) metaRows.push(`<div class="row"><span class="muted">${isPrelim ? 'REF ID' : 'TXN ID'}</span><span class="num">${escapeHtml(receipt.transactionId)}</span></div>`);
  if (f.dateTime) metaRows.push(`<div class="row"><span class="muted">DATE</span><span class="num right">${dateStr}</span></div>`);
  if (f.orderType && templateId !== 'modern_thermal') metaRows.push(`<div class="row"><span class="muted">ORDER MODE</span><span class="b upper">${escapeHtml(receipt.orderType)}</span></div>`);
  if (f.tableNumber && receipt.tableNumber) metaRows.push(`<div class="row"><span class="muted">TABLE</span><span class="b num">${escapeHtml(receipt.tableNumber)}</span></div>`);
  if (f.partySize && receipt.orderType === 'dine-in') metaRows.push(`<div class="row"><span class="muted">GUESTS</span><span class="num">${receipt.partySize}</span></div>`);
  if (f.customerName && receipt.customerName) metaRows.push(`<div class="row"><span class="muted">CUSTOMER</span><span class="right">${escapeHtml(receipt.customerName)}</span></div>`);
  if (f.customerPhone && receipt.customerPhone && templateId === 'hotel') metaRows.push(`<div class="row"><span class="muted">PHONE</span><span class="num">${escapeHtml(receipt.customerPhone)}</span></div>`);
  if (f.waiterName) metaRows.push(`<div class="row"><span class="muted">WAITER</span><span>${escapeHtml(receipt.waiterName)}</span></div>`);
  if (f.cashierName) metaRows.push(`<div class="row"><span class="muted">CASHIER</span><span>${escapeHtml(receipt.cashierName)}</span></div>`);

  const summaryRows: string[] = [];
  if (templateId === 'hotel' && f.foodDrinksBreakdown) {
    summaryRows.push(`<div class="row"><span>Food &amp; Drinks</span><span class="num">${money(receipt.foodDrinksTotal)}</span></div>`);
  }
  if (templateId === 'hotel' && f.extraOrdersBreakdown && receipt.extraOrdersTotal > 0) {
    summaryRows.push(`<div class="row"><span>Additional Orders</span><span class="num">${money(receipt.extraOrdersTotal)}</span></div>`);
  }
  if (f.subtotal) summaryRows.push(`<div class="row"><span>Subtotal</span><span class="num">${money(receipt.subtotal)}</span></div>`);
  if (f.serviceFee && receipt.serviceFee > 0) summaryRows.push(`<div class="row"><span>Service Fee</span><span class="num">${money(receipt.serviceFee)}</span></div>`);
  if (f.tax && receipt.tax > 0) summaryRows.push(`<div class="row"><span>Tax (${receipt.taxRate}%)</span><span class="num">${money(receipt.tax)}</span></div>`);
  if (f.discount && receipt.discount > 0) summaryRows.push(`<div class="row"><span>Discount</span><span class="num">-${money(receipt.discount)}</span></div>`);
  if (f.deliveryFee && receipt.deliveryFee > 0) summaryRows.push(`<div class="row"><span>Delivery Fee</span><span class="num">${money(receipt.deliveryFee)}</span></div>`);
  if (f.tip && receipt.tip > 0) summaryRows.push(`<div class="row"><span>Tip</span><span class="num">${money(receipt.tip)}</span></div>`);

  const totalLabel = isPrelim ? 'EST. GRAND TOTAL' : templateId === 'modern_thermal' ? 'NET TOTAL' : 'TOTAL';

  const qrBlock =
    templateId === 'modern_thermal' && snap.showQrCode && f.qrCode && qrDataUrl
      ? `
        <div class="sep-dot"></div>
        <div class="center">
          <img src="${qrDataUrl}" alt="QR Verify" class="qr" />
          <div class="small num">${escapeHtml(receipt.qrVerifyCode)} · ${escapeHtml(receipt.receiptNumber)}</div>
          <div class="tiny muted">Scan for authorized verification</div>
        </div>
      `
      : '';

  const sigBlock =
    snap.showSignature && f.signature && (templateId === 'steakhouse' || templateId === 'hotel')
      ? templateId === 'hotel'
        ? `
          <div class="sig-row">
            <div class="sig-col"><div class="sig-line"></div><div class="tiny upper">Customer Signature</div></div>
            <div class="sig-col"><div class="sig-line"></div><div class="tiny upper">Authorized Cashier</div></div>
          </div>
        `
        : `
          <div class="sig-single">
            <div class="sig-line"></div>
            <div class="tiny upper">Customer Signature</div>
          </div>
        `
      : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(receipt.receiptNumber)}</title>
  <style>
    @page {
      size: ${pageSizeCss};
      margin: ${isThermal ? '0' : '6mm'};
    }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
    html, body {
      margin: 0;
      padding: 0;
      width: ${isThermal ? `${pageWidthMm}mm` : '100%'};
      background: ${bgHex};
      color: #000000;
      font-family: ${fontFamily};
      font-size: ${baseFontPt}pt;
      line-height: 1.35;
    }
    .sheet {
      width: ${isThermal ? `${contentWidthMm}mm` : '100%'};
      max-width: ${contentWidthMm}mm;
      margin: 0 auto;
      padding: ${bodyPad};
      background: ${bgHex};
      page-break-inside: avoid;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .b { font-weight: 700; }
    .upper { text-transform: uppercase; }
    .num { font-family: 'IBM Plex Mono', 'Courier New', monospace; font-variant-numeric: tabular-nums; }
    .muted { color: #333333; }
    .logo { width: ${is58 ? '12mm' : isThermal ? '15mm' : '22mm'}; height: ${is58 ? '12mm' : isThermal ? '15mm' : '22mm'}; object-fit: contain; display: block; margin: 0 auto 2mm auto; }
    .qr { width: ${is58 ? '22mm' : '26mm'}; height: ${is58 ? '22mm' : '26mm'}; display: block; margin: 1.5mm auto; }
    .brand { font-size: ${titleFontPt}pt; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; line-height: 1.15; }
    .subhead { font-size: ${Math.max(6.5, baseFontPt - 1)}pt; color: #222222; margin-top: 0.5mm; }
    .title-bar { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 1.6mm 0; margin: 2.5mm 0; text-align: center; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; }
    .banner { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; padding: 1.3mm 1mm; margin: 2mm 0; text-align: center; font-weight: 800; font-size: ${Math.max(6.5, baseFontPt - 0.5)}pt; letter-spacing: 0.08em; text-transform: uppercase; }
    .sep-dot { border-top: 1px dotted #333; margin: 2mm 0; }
    .sep-solid { border-top: 1.2px solid #000; margin: 1.8mm 0; }
    .row { display: flex; justify-content: space-between; align-items: flex-start; gap: 3mm; margin-bottom: 0.6mm; }
    .row span:first-child { min-width: 0; word-break: break-word; }
    .row span:last-child { flex-shrink: 0; }
    .hdr { font-size: ${Math.max(6.5, baseFontPt - 0.7)}pt; text-transform: uppercase; letter-spacing: 0.04em; }
    .item-block { margin-bottom: 1.2mm; }
    .item-name { font-weight: 500; }
    .sub { font-size: ${Math.max(6, baseFontPt - 1.2)}pt; color: #333; padding-left: 2.5mm; }
    .grid-hdr, .grid-row { display: flex; align-items: flex-start; gap: 1mm; font-size: ${Math.max(6.5, baseFontPt - 0.7)}pt; }
    .grid-hdr { font-weight: 800; text-transform: uppercase; padding-bottom: 0.8mm; }
    .grid-row { margin-bottom: 1mm; }
    .c-qty { width: 12%; }
    .c-item { width: 46%; word-break: break-word; }
    .c-price { width: 20%; text-align: right; }
    .c-tot { width: 22%; text-align: right; }
    .grand { font-size: ${baseFontPt + (is58 ? 1.5 : 2.5)}pt; font-weight: 800; }
    .small { font-size: ${Math.max(6.5, baseFontPt - 1)}pt; }
    .tiny { font-size: ${Math.max(6, baseFontPt - 1.6)}pt; }
    .sig-row { display: flex; justify-content: space-between; gap: 8mm; margin-top: 8mm; text-align: center; }
    .sig-col { flex: 1; }
    .sig-single { width: 70%; margin: 8mm auto 1mm auto; text-align: center; }
    .sig-line { border-bottom: 1px solid #000; margin-bottom: 1mm; height: 4mm; }
    .footer { text-align: center; margin-top: 2mm; font-weight: 700; font-size: ${Math.max(6.5, baseFontPt - 0.6)}pt; }
    .meta-grid { ${!isThermal && templateId === 'hotel' ? 'display: grid; grid-template-columns: 1fr 1fr; column-gap: 6mm;' : ''} }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="center">
      ${logoHtml}
      <div class="brand">${escapeHtml(snap.name)}</div>
      ${f.address && snap.address ? `<div class="subhead">${escapeHtml(snap.address)}</div>` : ''}
      ${f.phone && snap.phone ? `<div class="subhead">Tel: ${escapeHtml(snap.phone)}</div>` : ''}
      ${templateId === 'hotel' && f.restaurantCode && snap.code ? `<div class="subhead upper">Code: ${escapeHtml(snap.code)}</div>` : ''}
    </div>

    ${templateId === 'hotel' ? `<div class="title-bar">${isPrelim ? 'PRELIMINARY BILL' : 'RECEIPT'}</div>` : ''}
    ${templateId === 'modern_thermal' && f.orderType ? `<div class="title-bar">${escapeHtml(receipt.orderType)}${f.tableNumber && receipt.tableNumber ? ` · ${escapeHtml(receipt.tableNumber)}` : ''}</div>` : ''}
    ${isUnpaidOrPartial ? `<div class="banner">${bannerText}</div>` : ''}

    ${templateId !== 'hotel' ? '<div class="sep-dot"></div>' : ''}
    <div class="meta-grid">
      ${metaRows.join('')}
    </div>
    <div class="sep-dot"></div>

    ${itemsHtml}
    <div class="sep-dot"></div>

    ${summaryRows.join('')}
    <div class="sep-solid"></div>
    <div class="row grand">
      <span>${totalLabel}</span>
      <span class="num">${money(receipt.total)}</span>
    </div>
    ${f.dualCurrency ? `<div class="row small muted"><span>SLSH EQUIV.</span><span class="num">${slsh(receipt.total)}</span></div>` : ''}
    ${
      f.paidBalance
        ? `
      <div class="row" style="margin-top:1.2mm"><span>AMOUNT PAID</span><span class="num">${money(receipt.paidAmount)}</span></div>
      <div class="row b"><span>REMAINING BALANCE</span><span class="num">${money(receipt.balanceDue)}</span></div>
    `
        : ''
    }
    ${receipt.paymentMethod ? `<div class="row small muted"><span>PAYMENT METHOD</span><span class="upper b">${escapeHtml(receipt.paymentMethod)}</span></div>` : ''}

    ${qrBlock}
    ${sigBlock}

    <div class="sep-dot"></div>
    ${isPrelim ? `<div class="center small b upper" style="margin-bottom:1mm">Not a paid receipt · Please pay at cashier</div>` : ''}
    ${f.footer && snap.footer ? `<div class="footer">${escapeHtml(snap.footer)}</div>` : ''}
    ${snap.header && templateId === 'modern_thermal' ? `<div class="center tiny muted" style="margin-top:1mm">${escapeHtml(snap.header)}</div>` : ''}
  </div>
</body>
</html>`;
}

// Mutex guard prevents duplicate print jobs from double-clicks or React StrictMode
let printInFlight = false;

export async function executeReceiptPrint(
  receipt: IssuedReceipt,
  templateId: ReceiptTemplateId,
  paperSize: ReceiptPaperSize
): Promise<PrintExecutionResult> {
  if (printInFlight) {
    return {
      ok: false,
      method: 'browser',
      confirmed: false,
      error: 'A print job is already in progress. Please wait.',
    };
  }

  printInFlight = true;
  try {
    const availability = await detectPrinterAvailability();
    if (!availability.available) {
      return {
        ok: false,
        method: availability.mode,
        confirmed: false,
        error: availability.detail,
      };
    }

    const qrDataUrl =
      templateId === 'modern_thermal' && receipt.restaurantSnapshot.showQrCode && receipt.restaurantSnapshot.fields.qrCode
        ? await generateReceiptQrDataUrl(receipt)
        : '';

    const html = buildStandaloneReceiptHtml(receipt, templateId, paperSize, qrDataUrl);

    // Optional Direct Print Bridge (for LAN / localhost ESC/POS thermal bridge)
    if (availability.mode === 'bridge' && availability.bridgeUrl) {
      try {
        const res = await fetch(`${availability.bridgeUrl.replace(/\/$/, '')}/print`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            receiptNumber: receipt.receiptNumber,
            paperSize,
            templateId,
            html,
          }),
        });
        if (!res.ok) {
          return {
            ok: false,
            method: 'bridge',
            confirmed: false,
            error: `Print bridge rejected job (HTTP ${res.status}).`,
          };
        }
        return { ok: true, method: 'bridge', confirmed: true };
      } catch (err) {
        return {
          ok: false,
          method: 'bridge',
          confirmed: false,
          error: (err as Error)?.message || 'Direct print bridge connection failed.',
        };
      }
    }

    // Reliable isolated hidden iframe print (works inside desktop, tablet & nested iframes without blank pages or clipping)
    const frameId = 'pos-isolated-print-frame';
    document.getElementById(frameId)?.remove();

    const iframe = document.createElement('iframe');
    iframe.id = frameId;
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';
    document.body.appendChild(iframe);

    const frameDoc = iframe.contentDocument || iframe.contentWindow?.document;
    const frameWin = iframe.contentWindow;
    if (!frameDoc || !frameWin) {
      iframe.remove();
      return {
        ok: false,
        method: 'browser',
        confirmed: false,
        error: 'Could not initialize print frame.',
      };
    }

    frameDoc.open();
    frameDoc.write(html);
    frameDoc.close();

    // Wait for logo & QR images inside the print frame to finish decoding before printing
    const imgs = Array.from(frameDoc.images || []);
    if (imgs.length > 0) {
      await Promise.all(
        imgs.map(
          (img) =>
            new Promise<void>((resolve) => {
              if (img.complete) return resolve();
              const timer = setTimeout(resolve, 1500);
              img.onload = () => {
                clearTimeout(timer);
                resolve();
              };
              img.onerror = () => {
                clearTimeout(timer);
                resolve();
              };
            })
        )
      );
    }

    // Small settle delay for layout & fonts
    await new Promise((r) => setTimeout(r, 80));

    let confirmed = false;
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const onAfterPrint = () => {
        confirmed = true;
        frameWin.removeEventListener('afterprint', onAfterPrint);
        window.removeEventListener('afterprint', onAfterPrint);
        done();
      };
      frameWin.addEventListener('afterprint', onAfterPrint);
      window.addEventListener('afterprint', onAfterPrint);

      try {
        frameWin.focus();
        frameWin.print();
        // Fallback timeout for browsers/environments that do not emit afterprint reliably
        setTimeout(() => {
          frameWin.removeEventListener('afterprint', onAfterPrint);
          window.removeEventListener('afterprint', onAfterPrint);
          done();
        }, 1800);
      } catch {
        frameWin.removeEventListener('afterprint', onAfterPrint);
        window.removeEventListener('afterprint', onAfterPrint);
        done();
      }
    });

    // Clean up iframe shortly after print dialog closes
    setTimeout(() => {
      iframe.remove();
    }, 1000);

    return {
      ok: true,
      method: 'browser',
      confirmed,
    };
  } catch (err) {
    return {
      ok: false,
      method: 'browser',
      confirmed: false,
      error: (err as Error)?.message || 'Printing failed unexpectedly.',
    };
  } finally {
    printInFlight = false;
  }
}
