import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Loader2,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  IssuedReceipt,
  Order,
  PrintJobStatus,
  ReceiptPaperSize,
  ReceiptTemplateId,
} from '../../types/pos';
import { buildIssuedReceiptFromOrders, getEffectiveReceiptConfig } from '../../lib/receiptBuilder';
import {
  downloadReceiptPdf,
  getPaperDimensionsMm,
  getWhatsAppShareUrl,
  shareReceiptRecord,
} from '../../lib/receiptExport';
import {
  detectPrinterAvailability,
  executeReceiptPrint,
  PrinterAvailability,
} from '../../lib/printEngine';
import { ReceiptRenderer } from '../receipts/ReceiptTemplates';

const TEMPLATE_LABELS: Record<ReceiptTemplateId, string> = {
  steakhouse: 'Classic Steakhouse',
  hotel: 'Official Hotel Bill',
  modern_thermal: 'Modern POS Thermal',
};

const PAPER_SIZES: { id: ReceiptPaperSize; label: string }[] = [
  { id: '58mm', label: '58mm' },
  { id: '80mm', label: '80mm' },
  { id: 'a5', label: 'A5' },
  { id: 'a4', label: 'A4' },
  { id: 'custom', label: 'Custom' },
];

export const ReceiptModal: React.FC<{
  order?: Order | null;
  receipt?: IssuedReceipt | null;
  onClose: () => void;
}> = ({ order, receipt: directReceipt, onClose }) => {
  const {
    state,
    currentStaff,
    autoPrintPending,
    consumeAutoPrint,
    recordPrintJob,
    showToast,
  } = usePOS();
  const { settings, customers, tables, issuedReceipts } = state;
  const config = getEffectiveReceiptConfig(settings);
  const isAdmin = currentStaff?.role === 'admin';

  const canExport =
    !currentStaff ||
    currentStaff.role === 'admin' ||
    currentStaff.role === 'manager' ||
    currentStaff.role === 'cashier' ||
    currentStaff.role === 'view_print' ||
    Boolean(currentStaff.permissions.canPrint);

  // Resolve final immutable snapshot first for paid orders; for unpaid orders build live preliminary bill
  const resolvedReceipt: IssuedReceipt | null = useMemo(() => {
    if (directReceipt) return directReceipt;
    if (!order) return null;
    const savedFinal = issuedReceipts.find(
      (r) => !r.isPreliminary && r.billType !== 'preliminary' && r.orderIds.includes(order.id)
    );
    if (savedFinal) return savedFinal;
    const isUnpaidOrder = !['paid', 'cancelled', 'refunded'].includes(order.status);
    const customer = order.customerId ? customers.find((c) => c.id === order.customerId) : null;
    const table = order.tableId ? tables.find((t) => t.id === order.tableId) : null;
    return buildIssuedReceiptFromOrders([order], settings, {
      customer,
      table,
      cashierName: order.cashierName || currentStaff?.name || 'Cashier',
      isPreliminary: isUnpaidOrder,
      billType: isUnpaidOrder ? 'preliminary' : 'final',
    });
  }, [currentStaff?.name, customers, directReceipt, issuedReceipts, order, settings, tables]);

  const [previewPaper, setPreviewPaper] = useState<ReceiptPaperSize>(
    resolvedReceipt?.paperSize || config.paperSize
  );
  const [adminPreviewTemplate, setAdminPreviewTemplate] = useState<ReceiptTemplateId | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [showVerifyPanel, setShowVerifyPanel] = useState(false);

  // Real printing state & printer availability check
  const [printStatus, setPrintStatus] = useState<PrintJobStatus>('idle');
  const [printMessage, setPrintMessage] = useState('');
  const [printerInfo, setPrinterInfo] = useState<PrinterAvailability | null>(null);
  const autoPrintedIdRef = useRef<string | null>(null);

  // Reset modal controls cleanly whenever a different receipt/bill is opened
  useEffect(() => {
    if (!resolvedReceipt) {
      autoPrintedIdRef.current = null;
      return;
    }
    setPreviewPaper(resolvedReceipt.paperSize || config.paperSize);
    setAdminPreviewTemplate(null);
    setPrintStatus('idle');
    setPrintMessage('');
    let active = true;
    detectPrinterAvailability().then((info) => {
      if (active) setPrinterInfo(info);
    });
    return () => {
      active = false;
    };
  }, [config.paperSize, resolvedReceipt?.id]);

  const isPrelim = Boolean(
    resolvedReceipt?.isPreliminary || resolvedReceipt?.billType === 'preliminary'
  );
  const activeTemplate: ReceiptTemplateId = resolvedReceipt
    ? isAdmin && adminPreviewTemplate
      ? adminPreviewTemplate
      : resolvedReceipt.templateId
    : config.defaultTemplate;

  const handlePrint = useCallback(
    async (paperOverride?: ReceiptPaperSize) => {
      if (!resolvedReceipt) return;
      if (printStatus === 'printing') return; // Prevent duplicate concurrent print jobs

      const targetPaper = paperOverride || previewPaper;
      setPrintStatus('printing');
      setPrintMessage('Checking printer & preparing receipt...');

      const availability = await detectPrinterAvailability();
      setPrinterInfo(availability);
      if (!availability.available) {
        setPrintStatus('error');
        setPrintMessage(availability.detail);
        recordPrintJob({
          receiptNumber: resolvedReceipt.receiptNumber,
          billType: isPrelim ? 'preliminary' : 'final',
          templateId: activeTemplate,
          paperSize: targetPaper,
          cashierName: currentStaff?.name || resolvedReceipt.cashierName || 'Cashier',
          status: 'error',
          method: availability.mode,
          errorMessage: availability.detail,
        });
        showToast(`Printer error: ${availability.detail}`, 'error');
        return;
      }

      const result = await executeReceiptPrint(resolvedReceipt, activeTemplate, targetPaper);
      if (!result.ok) {
        setPrintStatus('error');
        setPrintMessage(result.error || 'Printer could not complete job. Please retry.');
        recordPrintJob({
          receiptNumber: resolvedReceipt.receiptNumber,
          billType: isPrelim ? 'preliminary' : 'final',
          templateId: activeTemplate,
          paperSize: targetPaper,
          cashierName: currentStaff?.name || resolvedReceipt.cashierName || 'Cashier',
          status: 'error',
          method: result.method,
          errorMessage: result.error,
        });
        showToast(result.error || 'Printer error', 'error');
        return;
      }

      setPrintStatus('printed');
      setPrintMessage(
        result.method === 'bridge'
          ? `Confirmed printed via bridge (${resolvedReceipt.receiptNumber})`
          : result.confirmed
          ? `Printed (${resolvedReceipt.receiptNumber})`
          : `Print job sent to system printer (${resolvedReceipt.receiptNumber})`
      );
      recordPrintJob({
        receiptNumber: resolvedReceipt.receiptNumber,
        billType: isPrelim ? 'preliminary' : 'final',
        templateId: activeTemplate,
        paperSize: targetPaper,
        cashierName: currentStaff?.name || resolvedReceipt.cashierName || 'Cashier',
        status: 'printed',
        method: result.method,
      });
    },
    [
      activeTemplate,
      currentStaff?.name,
      isPrelim,
      previewPaper,
      printStatus,
      recordPrintJob,
      resolvedReceipt,
      showToast,
    ]
  );

  // Automatically trigger printing ONCE when Cashier pressed PRINT BILL (autoPrint: true)
  useEffect(() => {
    if (!resolvedReceipt || !autoPrintPending || !canExport) return;
    if (autoPrintedIdRef.current === resolvedReceipt.id) return;
    autoPrintedIdRef.current = resolvedReceipt.id;
    consumeAutoPrint();
    const timer = setTimeout(() => {
      void handlePrint(resolvedReceipt.paperSize || config.paperSize);
    }, 120);
    return () => clearTimeout(timer);
  }, [autoPrintPending, canExport, config.paperSize, consumeAutoPrint, handlePrint, resolvedReceipt]);

  if (!resolvedReceipt) return null;

  const paperDims = getPaperDimensionsMm(
    previewPaper,
    resolvedReceipt.customPaperWidthMm ?? config.customPaperWidthMm,
    resolvedReceipt.customPaperHeightMm ?? config.customPaperHeightMm
  );

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    try {
      await downloadReceiptPdf(resolvedReceipt, activeTemplate, previewPaper);
      showToast(`PDF downloaded (${paperDims.label})`, 'success');
    } catch {
      showToast('Could not generate PDF. Please try Print to PDF.', 'error');
    } finally {
      setDownloadingPdf(false);
    }
  };

  const waUrl = getWhatsAppShareUrl(resolvedReceipt);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-3 sm:p-4">
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[94vh]">
        {/* Top Bar */}
        <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 no-print">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-bold text-slate-900 dark:text-white text-sm sm:text-base truncate">
                {resolvedReceipt.receiptNumber}
              </h3>
              <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-600 dark:text-slate-300">
                {TEMPLATE_LABELS[activeTemplate]}
              </span>
              {isPrelim && (
                <span className="px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 text-[10px] font-extrabold uppercase">
                  Preliminary Bill
                </span>
              )}
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                  resolvedReceipt.status === 'paid' && !isPrelim
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : resolvedReceipt.status === 'partial'
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                    : 'bg-rose-100 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300'
                }`}
              >
                {isPrelim
                  ? resolvedReceipt.status === 'partial'
                    ? 'Payment Pending · Partial'
                    : 'Payment Pending · Unpaid'
                  : resolvedReceipt.status}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 font-mono-num">
              {isPrelim ? 'Ref' : 'TXN'}: {resolvedReceipt.transactionId} · {paperDims.label}
              {isPrelim ? ' · Printing does not confirm payment or close the table' : ''}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowVerifyPanel((v) => !v)}
              title="Authorized Receipt Verification"
              className={`p-2 rounded-lg border text-xs cursor-pointer transition-colors ${
                showVerifyPanel
                  ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <QrCode className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Printer Status & Error Retry Bar */}
        <div
          className={`px-5 py-2 border-b flex items-center justify-between gap-2 text-xs no-print ${
            printStatus === 'printing'
              ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-900 text-blue-800 dark:text-blue-200'
              : printStatus === 'printed'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : printStatus === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
              : printerInfo && !printerInfo.available
              ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
              : 'bg-slate-50/70 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0 font-semibold">
            {printStatus === 'printing' ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">PRINTING — {printMessage || 'Sending to printer...'}</span>
              </>
            ) : printStatus === 'printed' ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">PRINTED — {printMessage}</span>
              </>
            ) : printStatus === 'error' ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">PRINTER ERROR — {printMessage}</span>
              </>
            ) : (
              <>
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {printerInfo?.label || 'Checking printer...'}
                  {printerInfo?.detail ? ` · ${printerInfo.detail}` : ''}
                </span>
              </>
            )}
          </div>
          {(printStatus === 'error' || (printerInfo && !printerInfo.available)) && canExport && (
            <button
              type="button"
              onClick={() => void handlePrint()}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          )}
        </div>

        {/* Paper Size Selector & Admin-only Template Switcher */}
        <div className="px-5 py-2.5 bg-slate-50 dark:bg-slate-950/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs no-print">
          <div className="flex items-center gap-1 flex-wrap">
            <span className="text-[10px] font-bold uppercase text-slate-500 mr-1">Paper:</span>
            {PAPER_SIZES.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreviewPaper(p.id)}
                className={`px-2.5 py-1 rounded-lg font-semibold border cursor-pointer transition-colors ${
                  previewPaper === p.id
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
          {isAdmin && (
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-[10px] font-bold uppercase text-violet-600 dark:text-violet-400 mr-1">
                Admin Preview:
              </span>
              {(['steakhouse', 'hotel', 'modern_thermal'] as ReceiptTemplateId[]).map((tid) => (
                <button
                  key={tid}
                  type="button"
                  onClick={() => setAdminPreviewTemplate(tid)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    activeTemplate === tid
                      ? 'bg-violet-600 border-violet-600 text-white'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {tid === 'steakhouse' ? 'Steakhouse' : tid === 'hotel' ? 'Hotel Bill' : 'Modern POS'}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Authorized QR Verification Strip */}
        {showVerifyPanel && (
          <div className="px-5 py-3 bg-emerald-50/80 dark:bg-emerald-950/30 border-b border-emerald-200 dark:border-emerald-900/60 flex items-start gap-3 text-xs no-print">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Authorized Receipt Verification
              </div>
              <div className="font-mono-num text-[11px] text-emerald-900/80 dark:text-emerald-100/80">
                Code: <strong>{resolvedReceipt.qrVerifyCode}</strong> · Receipt:{' '}
                <strong>{resolvedReceipt.receiptNumber}</strong> · TXN:{' '}
                <strong>{resolvedReceipt.transactionId}</strong>
              </div>
              <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                Public QR scans contain only opaque verification identifiers and never expose customer phone numbers, emails, or personal details.
              </div>
            </div>
          </div>
        )}

        {/* Receipt Preview Surface */}
        <div className="flex-1 overflow-y-auto bg-slate-200/70 dark:bg-slate-950 p-4 sm:p-6">
          <ReceiptRenderer
            receipt={resolvedReceipt}
            overrideTemplate={activeTemplate}
            overridePaperSize={previewPaper}
          />
        </div>

        {/* Actions */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 no-print bg-white dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            Close
          </button>
          {canExport && (
            <>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
              >
                <MessageCircle className="w-4 h-4" />
                <span>WhatsApp</span>
              </a>
              <button
                type="button"
                onClick={() => shareReceiptRecord(resolvedReceipt, showToast)}
                className="px-3.5 py-2.5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Share2 className="w-4 h-4" />
                <span>Share</span>
              </button>
              <button
                type="button"
                disabled={downloadingPdf}
                onClick={handleDownloadPdf}
                className="px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Download className="w-4 h-4" />
                <span>{downloadingPdf ? 'PDF...' : 'Download PDF'}</span>
              </button>
              <button
                type="button"
                disabled={printStatus === 'printing'}
                onClick={() => void handlePrint()}
                className="flex-1 min-w-[140px] btn-pos-gradient py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {printStatus === 'printing' ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Printer className="w-4 h-4" />
                )}
                <span>
                  {printStatus === 'printing'
                    ? 'Printing...'
                    : printStatus === 'error'
                    ? 'Retry Print'
                    : isPrelim
                    ? `Print Bill (${paperDims.isThermal ? previewPaper : previewPaper.toUpperCase()})`
                    : `Print Receipt (${paperDims.isThermal ? previewPaper : previewPaper.toUpperCase()})`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
