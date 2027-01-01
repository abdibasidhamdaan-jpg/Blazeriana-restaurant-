/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { AppShell } from './components/common/AppShell';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { OfflineIndicator } from './components/common/PWAWidgets';
import { ReceiptModal } from './components/common/ReceiptModal';
import { AdminDashboardScreen } from './components/screens/AdminDashboardScreen';
import { BaristaKDSScreen } from './components/screens/BaristaKDSScreen';
import { CashierTerminalScreen } from './components/screens/CashierTerminalScreen';
import { CentralStationScreen } from './components/screens/CentralStationScreen';
import { KitchenKDSScreen } from './components/screens/KitchenKDSScreen';
import { POSOrderingScreen } from './components/screens/POSOrderingScreen';
import { StaffLoginScreen } from './components/screens/StaffLoginScreen';
import { TableManagementScreen } from './components/screens/TableManagementScreen';
import { ViewPrintScreen } from './components/screens/ViewPrintScreen';
import { WelcomeDashboard } from './components/screens/WelcomeDashboard';
import { POSProvider, usePOS } from './context/POSContext';
import {
  ADMIN_TAB_STORAGE_KEY,
  isScreenDisabledByAdmin,
  isSystemLinkActive,
  parseLinkFromLocation,
  PENDING_LINK_STORAGE_KEY,
} from './lib/appSharing';
import { extractQrTokenFromSearch, validateScannedQrToken } from './lib/qrAccess';

const POSRouter: React.FC = () => {
  const {
    state,
    currentStaff,
    screen,
    navigate,
    receiptOrder,
    setReceiptOrder,
    activeIssuedReceipt,
    setActiveIssuedReceipt,
    showToast,
    toast,
  } = usePOS();

  const [scannedQrToken] = React.useState<string>(() =>
    typeof window !== 'undefined' ? extractQrTokenFromSearch(window.location.search) : ''
  );
  const [qrNoticeDismissed, setQrNoticeDismissed] = React.useState(false);

  const qrValidation = React.useMemo(
    () => validateScannedQrToken(scannedQrToken, state.settings.appSharing?.qrAccess),
    [scannedQrToken, state.settings.appSharing?.qrAccess]
  );

  React.useEffect(() => {
    if (!scannedQrToken || typeof window === 'undefined') return;
    // Strip ?qr= after reading so refreshes keep a clean URL and never alter session state
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('qr');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // ignore history errors
    }
  }, [scannedQrToken]);

  const deepLinkHandledRef = React.useRef(false);

  React.useEffect(() => {
    if (typeof window === 'undefined' || deepLinkHandledRef.current) return;
    const def = parseLinkFromLocation(window.location.pathname, window.location.search);
    if (!def) return;
    deepLinkHandledRef.current = true;

    // Normalize legacy ?link= URLs to clean paths (e.g. /cafe, /kitchen, /cashier)
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('link');
      url.searchParams.delete('panel');
      const targetPath = def.path || '/';
      window.history.replaceState({}, '', targetPath + (url.search ? url.search : ''));
    } catch {
      // ignore history errors
    }

    if (!currentStaff) {
      if (def.id !== 'main' && def.id !== 'staff') {
        try {
          sessionStorage.setItem(PENDING_LINK_STORAGE_KEY, def.id);
        } catch {
          // ignore storage errors
        }
      }
      navigate('login');
      return;
    }

    const active = isSystemLinkActive(state.settings.appSharing, def.id);
    if (!active && currentStaff.role !== 'admin') {
      showToast(`${def.label.replace(' URL', '')} is currently disabled by Admin.`, 'error');
      return;
    }

    if (def.targetScreen === 'admin' && def.targetAdminTab) {
      try {
        localStorage.setItem(ADMIN_TAB_STORAGE_KEY, def.targetAdminTab);
      } catch {
        // ignore storage errors
      }
    }
    navigate(def.targetScreen);
  }, [currentStaff, navigate, showToast, state.settings.appSharing]);

  const [verifyParams] = React.useState<{ receipt: string; tx: string; code: string } | null>(() => {
    if (typeof window === 'undefined') return null;
    const sp = new URLSearchParams(window.location.search);
    const r = sp.get('verifyReceipt');
    if (!r) return null;
    return { receipt: r, tx: sp.get('tx') || '', code: sp.get('code') || '' };
  });
  const [verifyOpen, setVerifyOpen] = React.useState(Boolean(verifyParams));
  const verifiedMatch = React.useMemo(() => {
    if (!verifyParams) return null;
    return state.issuedReceipts.find(
      (r) =>
        r.receiptNumber === verifyParams.receipt &&
        (!verifyParams.tx || r.transactionId === verifyParams.tx) &&
        (!verifyParams.code || r.qrVerifyCode === verifyParams.code)
    );
  }, [state.issuedReceipts, verifyParams]);

  const currentAdminTab = React.useMemo(() => {
    try {
      return localStorage.getItem(ADMIN_TAB_STORAGE_KEY);
    } catch {
      return null;
    }
  }, [screen]);

  const sectionDisabledForCurrentUser =
    currentStaff?.role !== 'admin' &&
    isScreenDisabledByAdmin(state.settings.appSharing, screen, currentAdminTab);

  const renderScreen = () => {
    if (sectionDisabledForCurrentUser) {
      return (
        <AppShell>
          <div className="flex-1 flex items-center justify-center p-6">
            <div className="max-w-md w-full rounded-2xl border border-amber-400/40 bg-white dark:bg-[#111C35] p-6 text-center space-y-4 shadow-xl">
              <div className="font-display font-bold text-lg text-slate-900 dark:text-white">
                Section Temporarily Disabled
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                Access to this section has been turned off by the Administrator in App Sharing & Links.
              </p>
              <button
                type="button"
                onClick={() => navigate('welcome')}
                className="btn-pos-gradient px-5 py-2.5 rounded-xl text-xs font-bold cursor-pointer"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </AppShell>
      );
    }

    switch (screen) {
      case 'login':
        return <StaffLoginScreen />;
      case 'welcome':
        return <WelcomeDashboard />;
      case 'tables':
        return (
          <AppShell>
            <TableManagementScreen />
          </AppShell>
        );
      case 'pos':
        return (
          <AppShell>
            <POSOrderingScreen />
          </AppShell>
        );
      case 'cashier':
        return (
          <AppShell>
            <CashierTerminalScreen />
          </AppShell>
        );
      case 'kitchen_kds':
        return (
          <AppShell>
            <KitchenKDSScreen />
          </AppShell>
        );
      case 'barista_kds':
        return (
          <AppShell>
            <BaristaKDSScreen />
          </AppShell>
        );
      case 'view_print':
        return (
          <AppShell>
            <ViewPrintScreen />
          </AppShell>
        );
      case 'central_station':
        return (
          <AppShell>
            <CentralStationScreen />
          </AppShell>
        );
      case 'admin':
        return (
          <AppShell>
            <AdminDashboardScreen />
          </AppShell>
        );
      default:
        return <StaffLoginScreen />;
    }
  };

  return (
    <>
      {renderScreen()}
      <ReceiptModal
        order={activeIssuedReceipt ? null : receiptOrder}
        receipt={activeIssuedReceipt}
        onClose={() => {
          setActiveIssuedReceipt(null);
          setReceiptOrder(null);
        }}
      />
      {verifyOpen && verifyParams && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4 shadow-2xl text-sm">
            <div className="space-y-1">
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                Receipt Verification
              </h3>
              <p className="text-xs text-slate-500 font-mono-num">
                {verifyParams.receipt} · {verifyParams.tx}
              </p>
            </div>
            {verifiedMatch ? (
              <div
                className={`rounded-xl border p-4 space-y-1.5 text-xs ${
                  verifiedMatch.isPreliminary || verifiedMatch.billType === 'preliminary'
                    ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40'
                    : 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40'
                }`}
              >
                <div
                  className={`font-bold ${
                    verifiedMatch.isPreliminary || verifiedMatch.billType === 'preliminary'
                      ? 'text-amber-800 dark:text-amber-300'
                      : 'text-emerald-700 dark:text-emerald-300'
                  }`}
                >
                  {verifiedMatch.isPreliminary || verifiedMatch.billType === 'preliminary'
                    ? 'Preliminary Bill — Payment Pending / Unpaid'
                    : 'Authentic Receipt Found'}
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Status</span>
                  <span className="font-bold uppercase">
                    {verifiedMatch.isPreliminary || verifiedMatch.billType === 'preliminary'
                      ? 'Payment Pending'
                      : verifiedMatch.status}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">
                    {verifiedMatch.isPreliminary || verifiedMatch.billType === 'preliminary'
                      ? 'Estimated Total'
                      : 'Total Amount'}
                  </span>
                  <span className="font-mono-num font-bold">${verifiedMatch.total.toFixed(2)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Issued At</span>
                  <span className="font-mono-num">
                    {new Date(verifiedMatch.issuedAt).toLocaleString()}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 pt-1">
                  For privacy, personal customer information is hidden from public verification.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-xs text-amber-800 dark:text-amber-200">
                Verification code <strong>{verifyParams.code || 'N/A'}</strong> could not be matched on this terminal. Sign in as authorized staff to inspect cloud receipt history.
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setVerifyOpen(false);
                if (typeof window !== 'undefined') {
                  window.history.replaceState({}, '', window.location.pathname);
                }
              }}
              className="btn-pos-gradient w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              Close Verification
            </button>
          </div>
        </div>
      )}
      {!qrValidation.valid && !qrNoticeDismissed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl border border-amber-400/40 bg-white dark:bg-[#111C35] p-6 text-center space-y-4 shadow-2xl">
            <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
              QR Code Updated
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              This QR code has been replaced by the Administrator. Please scan the latest QR code from the Admin Dashboard or sign in directly if you are authorized.
            </p>
            <button
              type="button"
              onClick={() => {
                setQrNoticeDismissed(true);
                if (!currentStaff) navigate('login');
              }}
              className="btn-pos-gradient w-full py-2.5 rounded-xl text-xs font-bold cursor-pointer"
            >
              Continue to Login Page
            </button>
          </div>
        </div>
      )}
      <OfflineIndicator />
      {toast && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl text-xs font-semibold shadow-2xl border max-w-sm ${
            toast.kind === 'error'
              ? 'bg-rose-600 text-white border-rose-500'
              : toast.kind === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.message}
        </div>
      )}
    </>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <POSProvider>
        <POSRouter />
      </POSProvider>
    </ErrorBoundary>
  );
}
