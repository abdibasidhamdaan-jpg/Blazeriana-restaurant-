import type { CurrencyCode } from '../types/pos';
import { formatMoney } from '../types/pos';
import type {
  CashierCreditActivity,
  CreditTotals,
  CustomerCreditSummary,
  WaiterCreditPerformance,
} from './creditReports';

interface ExportCreditPdfInput {
  restaurantName: string;
  location: string;
  phone: string;
  currency: CurrencyCode;
  exchangeRate: number;
  periodLabel: string;
  searchQuery?: string;
  totals: CreditTotals;
  summaries: CustomerCreditSummary[];
  waiters: WaiterCreditPerformance[];
  cashiers: CashierCreditActivity[];
  generatedBy: string;
  filename?: string;
}

export async function exportCustomerCreditReportPdf(input: ExportCreditPdfInput): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentW = pageW - margin * 2;
  let y = 16;

  const fmt = (n: number) => formatMoney(n, input.currency, input.exchangeRate);

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Header band
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 30, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text(input.restaurantName || 'MY RESTAURANT POS', margin, 12);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text('Customer Credit Statement & Receivables Report', margin, 19);
  doc.text(
    [input.location, input.phone].filter(Boolean).join(' · ') || 'Official Financial Ledger',
    margin,
    25
  );

  doc.setFontSize(8);
  doc.text(`Generated: ${new Date().toLocaleString()}`, pageW - margin, 12, { align: 'right' });
  doc.text(`Period: ${input.periodLabel}`, pageW - margin, 18, { align: 'right' });
  doc.text(`Prepared by: ${input.generatedBy}`, pageW - margin, 24, { align: 'right' });

  y = 38;
  if (input.searchQuery?.trim()) {
    doc.setTextColor(71, 85, 105);
    doc.setFontSize(8.5);
    doc.text(`Active Filter: "${input.searchQuery.trim()}"`, margin, y);
    y += 6;
  }

  // KPI strip
  const boxW = (contentW - 9) / 4;
  const kpis = [
    { label: 'Total Charged', val: fmt(input.totals.totalCharged), color: [37, 99, 235] as [number, number, number] },
    { label: 'Total Collected', val: fmt(input.totals.totalCollected), color: [5, 150, 105] as [number, number, number] },
    { label: 'Outstanding Debt', val: fmt(input.totals.totalOutstanding), color: [217, 119, 6] as [number, number, number] },
    {
      label: 'Accounts (U / P / Pd)',
      val: `${input.totals.unpaidCount} / ${input.totals.partialCount} / ${input.totals.paidCount}`,
      color: [79, 70, 229] as [number, number, number],
    },
  ];
  kpis.forEach((k, idx) => {
    const x = margin + idx * (boxW + 3);
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(x, y, boxW, 17, 2, 2, 'FD');
    doc.setTextColor(100, 116, 139);
    doc.setFontSize(7.5);
    doc.setFont('helvetica', 'normal');
    doc.text(k.label, x + 3, y + 6);
    doc.setTextColor(k.color[0], k.color[1], k.color[2]);
    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text(k.val, x + 3, y + 13);
  });
  y += 24;

  // Customer-by-customer statements
  for (const s of input.summaries) {
    ensureSpace(28);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y, contentW, 13, 'F');
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, contentW, 13, 'S');

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(
      `${s.customer.name}${s.customer.customerCode ? ` (${s.customer.customerCode})` : ''}`,
      margin + 3,
      y + 5.5
    );
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `Phone: ${s.customer.phone || '—'} · Status: ${s.status.toUpperCase()} · Charged: ${fmt(s.originalCredit)} · Paid: ${fmt(s.totalPaid)}`,
      margin + 3,
      y + 10.5
    );

    doc.setTextColor(s.remainingBalance > 0 ? 180 : 5, s.remainingBalance > 0 ? 83 : 150, s.remainingBalance > 0 ? 9 : 105);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(`Balance: ${fmt(s.remainingBalance)}`, pageW - margin - 3, y + 8, { align: 'right' });
    y += 16;

    // Charges with items
    if (s.charges.length > 0) {
      ensureSpace(10);
      doc.setTextColor(30, 41, 59);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('CHARGED ORDERS & ITEMS', margin + 2, y + 3);
      y += 5;

      for (const ch of s.charges) {
        ensureSpace(12 + ch.linkedItems.length * 4.5);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(15, 23, 42);
        const dt = new Date(ch.createdAt).toLocaleString();
        doc.text(
          `${ch.linkedInvoiceNumber} (${ch.linkedOrderNumber}) · ${dt}`,
          margin + 2,
          y + 3
        );
        doc.text(fmt(ch.amount), pageW - margin - 2, y + 3, { align: 'right' });
        y += 4;
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(
          `Waiter: ${ch.linkedWaiterName} · Cashier: ${ch.linkedCashierName} · Balance after: ${fmt(ch.computedBalanceAfter)}`,
          margin + 4,
          y + 3
        );
        y += 4.5;

        if (ch.linkedItems.length > 0) {
          for (const it of ch.linkedItems) {
            ensureSpace(5);
            doc.setTextColor(51, 65, 85);
            doc.text(`  - ${it.qty}x ${it.name} @ ${fmt(it.unitPrice)}`, margin + 6, y + 2.5);
            doc.text(fmt(it.total), pageW - margin - 2, y + 2.5, { align: 'right' });
            y += 4;
          }
        } else if (ch.note) {
          doc.setTextColor(100, 116, 139);
          doc.text(`  Note: ${ch.note}`, margin + 6, y + 2.5);
          y += 4;
        }
        y += 1.5;
      }
    }

    // Payments
    if (s.payments.length > 0) {
      ensureSpace(10);
      doc.setTextColor(5, 150, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text('CREDIT PAYMENT HISTORY', margin + 2, y + 3);
      y += 5;

      for (const p of s.payments) {
        ensureSpace(7);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(15, 23, 42);
        const dt = new Date(p.createdAt).toLocaleString();
        doc.text(
          `${dt} · ${(p.paymentMethod || 'cash').toUpperCase()} · Cashier: ${p.linkedCashierName}`,
          margin + 4,
          y + 3
        );
        doc.setTextColor(5, 150, 105);
        doc.setFont('helvetica', 'bold');
        doc.text(`-${fmt(p.amount)} (Bal: ${fmt(p.computedBalanceAfter)})`, pageW - margin - 2, y + 3, {
          align: 'right',
        });
        y += 5;
      }
    }

    y += 5;
  }

  // Waiter summary table (only when full report has waiters)
  if (input.waiters.length > 0 && input.summaries.length > 1) {
    ensureSpace(22 + input.waiters.length * 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Waiter Credit Order Summary', margin, y + 4);
    y += 8;
    input.waiters.forEach((w) => {
      ensureSpace(6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(`${w.waiterName} · ${w.ordersCount} orders · ${w.itemsCount} items`, margin + 2, y + 3);
      doc.text(fmt(w.totalCreditAmount), pageW - margin - 2, y + 3, { align: 'right' });
      y += 5;
    });
    y += 4;
  }

  // Cashier summary table
  if (input.cashiers.length > 0 && input.summaries.length > 1) {
    ensureSpace(22 + input.cashiers.length * 5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text('Cashier Credit Charge & Collection Summary', margin, y + 4);
    y += 8;
    input.cashiers.forEach((c) => {
      ensureSpace(6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.text(
        `${c.cashierName} · Charged: ${fmt(c.totalCharged)} (${c.chargesCount}) · Collected: ${fmt(c.totalCollected)} (${c.collectionsCount})`,
        margin + 2,
        y + 3
      );
      y += 5;
    });
  }

  // Page footers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(7.5);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `MY RESTAURANT POS · Customer Credit Report · Page ${i} of ${pageCount}`,
      pageW / 2,
      pageH - 7,
      { align: 'center' }
    );
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(input.filename || `customer-credit-report-${stamp}.pdf`);
}
