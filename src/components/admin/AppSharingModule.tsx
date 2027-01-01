import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  ChefHat,
  Coffee,
  Copy,
  Database,
  ExternalLink,
  Globe,
  LayoutDashboard,
  Loader2,
  Lock,
  MessageCircle,
  MessageSquare,
  Package,
  QrCode,
  RotateCcw,
  Search,
  Send,
  Settings,
  Share2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  UserCheck,
  Users,
  UtensilsCrossed,
  Wallet,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  AdminSubTabId,
  buildSmsShareUrl,
  buildSystemLinkUrl,
  buildTelegramShareUrl,
  buildWhatsAppShareUrl,
  DEFAULT_WHATSAPP_TEMPLATE,
  formatWhatsAppMessage,
  isProductionUrlConfirmed,
  isSystemLinkActive,
  normalizeAppSharingConfig,
  normalizeBaseUrl,
  resolveOfficialBaseUrl,
  SYSTEM_LINK_DEFINITIONS,
  SystemLinkDefinition,
  SystemLinkId,
} from '../../lib/appSharing';

interface AppSharingModuleProps {
  onSelectAdminTab?: (tab: AdminSubTabId) => void;
}

type CategoryFilter = 'all' | SystemLinkDefinition['category'];

const LINK_ICONS: Record<SystemLinkId, React.ComponentType<{ className?: string }>> = {
  main: Globe,
  admin: ShieldCheck,
  cashier: Wallet,
  waiter: UtensilsCrossed,
  kitchen: ChefHat,
  bar: Coffee,
  manager: LayoutDashboard,
  reports: BarChart3,
  inventory: Package,
  customers: UserCheck,
  staff: Users,
  orders: ShoppingBag,
  settings: Settings,
};

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const AppSharingModule: React.FC<AppSharingModuleProps> = ({ onSelectAdminTab }) => {
  const { state, currentStaff, updateSettings, navigate, showToast } = usePOS();
  const isAdmin = currentStaff?.role === 'admin';

  const [serverAppUrl, setServerAppUrl] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [showConfig, setShowConfig] = useState(false);
  const [verifyingUrl, setVerifyingUrl] = useState(false);
  const [verifyError, setVerifyError] = useState('');
  const [verifyChecks, setVerifyChecks] = useState<{
    https: boolean;
    notPreview: boolean;
    noAiStudioRedirect: boolean;
    reachable: boolean;
    isPosApp: boolean;
  } | null>(null);

  const sharingConfig = useMemo(
    () => normalizeAppSharingConfig(state.settings.appSharing),
    [state.settings.appSharing]
  );

  const [draftCustomUrl, setDraftCustomUrl] = useState(sharingConfig.customOfficialUrl || '');
  const [draftTemplate, setDraftTemplate] = useState(sharingConfig.whatsappTemplate);

  useEffect(() => {
    setDraftCustomUrl(sharingConfig.customOfficialUrl || '');
    setDraftTemplate(sharingConfig.whatsappTemplate);
  }, [sharingConfig.customOfficialUrl, sharingConfig.whatsappTemplate]);

  useEffect(() => {
    let active = true;
    fetch('/api/shared-state/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (active && data && typeof data.appUrl === 'string' && data.appUrl.trim()) {
          setServerAppUrl(data.appUrl.trim());
        }
      })
      .catch(() => {
        // Fallback to window.location.origin cleanly
      });
    return () => {
      active = false;
    };
  }, []);

  const windowOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const { url: officialUrl, source: urlSource, isPreview } = useMemo(
    () => resolveOfficialBaseUrl(sharingConfig, serverAppUrl, windowOrigin),
    [sharingConfig, serverAppUrl, windowOrigin]
  );
  const isConfirmedProduction = useMemo(
    () => isProductionUrlConfirmed(officialUrl, sharingConfig),
    [officialUrl, sharingConfig]
  );

  const mainMessage = useMemo(
    () => formatWhatsAppMessage(sharingConfig.whatsappTemplate, officialUrl),
    [sharingConfig.whatsappTemplate, officialUrl]
  );

  const filteredLinks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return SYSTEM_LINK_DEFINITIONS.filter((def) => {
      if (category !== 'all' && def.category !== category) return false;
      if (!q) return true;
      return (
        def.label.toLowerCase().includes(q) ||
        def.description.toLowerCase().includes(q) ||
        def.recommendedRoles.toLowerCase().includes(q)
      );
    });
  }, [category, search]);

  const activeCount = useMemo(
    () => SYSTEM_LINK_DEFINITIONS.filter((d) => isSystemLinkActive(sharingConfig, d.id)).length,
    [sharingConfig]
  );
  const inactiveCount = SYSTEM_LINK_DEFINITIONS.length - activeCount;

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30 p-8 text-center space-y-3">
        <Lock className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
          Admin Access Required
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Only authorized administrators can manage official application links, WhatsApp sharing messages, and section access controls.
        </p>
      </div>
    );
  }

  const handleCopy = async (id: string, value: string, label: string) => {
    if (!value) {
      showToast('Official URL is not available yet.', 'error');
      return;
    }
    const ok = await copyText(value);
    if (ok) {
      setCopiedId(id);
      showToast(`Copied ${label}`, 'success');
      setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2200);
    } else {
      showToast('Could not copy automatically. Select the URL manually.', 'error');
    }
  };

  const handleNativeShare = async (title: string, text: string, url: string) => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title, text, url });
        return;
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }
    await handleCopy(`share-${title}`, `${text}`, title);
  };

  const handleToggleLink = (def: SystemLinkDefinition) => {
    if (def.protected) {
      showToast(`${def.label} is a core protected link and stays Active.`, 'info');
      return;
    }
    const currentlyActive = isSystemLinkActive(sharingConfig, def.id);
    const nextDisabled = currentlyActive
      ? Array.from(new Set([...sharingConfig.disabledLinks, def.id]))
      : sharingConfig.disabledLinks.filter((id) => id !== def.id);
    updateSettings({
      appSharing: {
        ...sharingConfig,
        disabledLinks: nextDisabled,
      },
    });
    showToast(
      `${def.label.replace(' URL', '')} is now ${currentlyActive ? 'Inactive' : 'Active'}.`,
      currentlyActive ? 'info' : 'success'
    );
  };

  const handleVerifyProductionUrl = async (candidateRaw?: string) => {
    const candidate = (candidateRaw ?? (draftCustomUrl.trim() || officialUrl)).trim();
    if (!candidate) {
      setVerifyError('Enter your permanent published HTTPS URL first.');
      return;
    }
    setVerifyingUrl(true);
    setVerifyError('');
    setVerifyChecks(null);
    try {
      const res = await fetch('/api/shared-state/verify-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: candidate }),
      });
      const data = await res.json();
      if (data?.checks) setVerifyChecks(data.checks);
      if (data?.verified && data?.url) {
        updateSettings({
          appSharing: {
            ...sharingConfig,
            customOfficialUrl: data.url,
            verifiedProductionUrl: data.url,
            verifiedAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            updatedBy: currentStaff?.name || 'Admin',
          },
        });
        setDraftCustomUrl(data.url);
        showToast(`Verified & locked permanent production URL: ${data.url}`, 'success');
      } else {
        setVerifyError(data?.error || 'Could not confirm this URL as a direct production POS link.');
      }
    } catch {
      setVerifyError('Network error while checking this HTTPS URL.');
    } finally {
      setVerifyingUrl(false);
    }
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedCustom = draftCustomUrl.trim();
    const normalized = trimmedCustom ? normalizeBaseUrl(trimmedCustom) : '';
    if (trimmedCustom && !normalized) {
      showToast('Enter a valid URL starting with https:// or http://', 'error');
      return;
    }
    const urlChanged = normalized !== (sharingConfig.customOfficialUrl || '');
    updateSettings({
      appSharing: {
        ...sharingConfig,
        customOfficialUrl: normalized,
        verifiedProductionUrl: urlChanged ? undefined : sharingConfig.verifiedProductionUrl,
        verifiedAt: urlChanged ? undefined : sharingConfig.verifiedAt,
        whatsappTemplate: draftTemplate.trim() || DEFAULT_WHATSAPP_TEMPLATE,
        updatedAt: new Date().toISOString(),
        updatedBy: currentStaff?.name || 'Admin',
      },
    });
    setVerifyChecks(null);
    setVerifyError('');
    showToast(
      urlChanged
        ? 'Domain saved. Click "Test & Confirm Live URL" to unlock production QR codes.'
        : 'App sharing settings saved & synced to all devices.',
      urlChanged ? 'info' : 'success'
    );
    setShowConfig(false);
  };

  const handleOpenInApp = (def: SystemLinkDefinition) => {
    try {
      window.history.replaceState({}, '', def.path || '/');
    } catch {
      // ignore history errors
    }
    if (def.targetScreen === 'admin' && def.targetAdminTab && onSelectAdminTab) {
      onSelectAdminTab(def.targetAdminTab);
      return;
    }
    navigate(def.targetScreen);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 flex items-center justify-center text-white shadow-sm">
              <Share2 className="w-4 h-4" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight">
                App Sharing & Links Management
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Official live system URLs, WhatsApp sharing, and section access controls connected to one shared database
              </p>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowConfig((v) => !v)}
          className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] hover:border-blue-500/60 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4 text-blue-500" />
          <span>{showConfig ? 'Hide Sharing Settings' : 'Message & Domain Settings'}</span>
        </button>
      </div>

      {!isConfirmedProduction && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 p-4 sm:p-5 space-y-3 text-xs text-amber-950 dark:text-amber-100">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed flex-1">
              <div className="font-bold text-sm">
                {isPreview
                  ? 'Permanent Production URL Required (Currently on Preview / Dev)'
                  : 'Confirm & Test Your Permanent HTTPS Production URL'}
              </div>
              <p className="text-amber-900/90 dark:text-amber-200/90">
                {isPreview
                  ? 'Publish your app first to obtain your standalone HTTPS production URL (without Google AI Studio preview redirects), then paste it below and click Test & Confirm to unlock final production QR codes.'
                  : 'Run a quick live check to confirm this HTTPS domain serves your POS login page directly with no AI Studio redirect before printing or sharing final QR codes.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={draftCustomUrl}
              onChange={(e) => setDraftCustomUrl(e.target.value)}
              placeholder="https://your-published-pos-domain.com"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono-num text-xs"
            />
            <button
              type="button"
              disabled={verifyingUrl}
              onClick={() => handleVerifyProductionUrl()}
              className="px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
            >
              {verifyingUrl ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{verifyingUrl ? 'Testing Live URL...' : 'Test & Confirm Live URL'}</span>
            </button>
          </div>

          {verifyError && (
            <div className="rounded-xl bg-rose-100 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 px-3 py-2 text-rose-800 dark:text-rose-200 font-medium">
              {verifyError}
            </div>
          )}

          {verifyChecks && (
            <div className="flex flex-wrap gap-2 pt-0.5 text-[11px] font-semibold">
              {[
                ['HTTPS', verifyChecks.https],
                ['Not Preview/Dev', verifyChecks.notPreview],
                ['No AI Studio Redirect', verifyChecks.noAiStudioRedirect],
                ['Reachable (200 OK)', verifyChecks.reachable],
                ['Serves POS Login', verifyChecks.isPosApp],
              ].map(([label, pass]) => (
                <span
                  key={label as string}
                  className={`px-2 py-0.5 rounded border ${
                    pass
                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-500/15 border-rose-500/40 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  {pass ? '✓' : '✗'} {label}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 1. MAIN APPLICATION LINK — Premium Hero Card */}
      <div className="rounded-3xl bg-gradient-to-br from-[#0F1E38] via-[#15284A] to-[#1E2A54] text-white border border-blue-400/25 p-6 sm:p-7 shadow-xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-[11px] font-bold uppercase tracking-wider ${
                isConfirmedProduction
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isConfirmedProduction ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {isConfirmedProduction
                ? 'Verified Production URL'
                : isPreview
                ? 'Temporary Preview Link'
                : 'Unverified Production URL'}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500/15 border border-blue-400/30 text-blue-200 text-[11px] font-semibold">
              <Database className="w-3.5 h-3.5" />
              Same Shared Live Database
            </span>
          </div>
          <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
            <Smartphone className="w-3.5 h-3.5 text-sky-300" />
            <span>Android · iPhone · Tablet · Desktop Chrome</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-slate-300">
            Main Application URL ({urlSource === 'custom' ? 'Custom Official Domain' : urlSource === 'env' ? 'Published App Environment' : 'Live Detected Origin'})
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 rounded-2xl bg-slate-950/55 border border-slate-600/40 px-4 py-3.5">
            <Globe className="w-5 h-5 text-sky-400 shrink-0 hidden sm:block" />
            <code className="font-mono-num text-sm sm:text-base font-semibold text-white break-all flex-1 select-all">
              {officialUrl || 'Unable to detect URL in this environment'}
            </code>
          </div>
        </div>

        {/* Primary CTA Buttons */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => handleCopy('main-hero', `${officialUrl}/`, 'Main Application Link')}
            className="px-5 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-lg shadow-blue-950/50 transition-all cursor-pointer active:scale-[0.98]"
          >
            {copiedId === 'main-hero' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedId === 'main-hero' ? 'LINK COPIED!' : 'COPY APP LINK'}</span>
          </button>

          <a
            href={buildWhatsAppShareUrl(mainMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-lg shadow-emerald-950/50 transition-all active:scale-[0.98]"
          >
            <MessageCircle className="w-4 h-4" />
            <span>SHARE VIA WHATSAPP</span>
          </a>

          <a
            href={buildTelegramShareUrl(`${officialUrl}/`, mainMessage)}
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors"
          >
            <Send className="w-4 h-4" />
            <span>Telegram</span>
          </a>

          <a
            href={buildSmsShareUrl(mainMessage)}
            className="px-4 py-3 rounded-xl bg-slate-700 hover:bg-slate-600 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors"
          >
            <MessageSquare className="w-4 h-4" />
            <span>SMS</span>
          </a>

          <button
            type="button"
            onClick={() => onSelectAdminTab?.('qr_access')}
            className="px-4 py-3 rounded-xl bg-indigo-500/30 hover:bg-indigo-500/45 border border-indigo-300/35 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-sky-200" />
            <span>QR Code</span>
          </button>

          <button
            type="button"
            onClick={() =>
              handleNativeShare(state.settings.appName || 'MY RESTAURANT POS', mainMessage, `${officialUrl}/`)
            }
            className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <Share2 className="w-4 h-4" />
            <span>Share Other Apps</span>
          </button>

          {officialUrl && (
            <a
              href={`${officialUrl}/`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-3 rounded-xl bg-white/5 hover:bg-white/15 border border-white/15 text-slate-200 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors ml-auto"
            >
              <ExternalLink className="w-4 h-4" />
              <span>Open & Test</span>
            </a>
          )}
        </div>

        <p className="text-[11px] text-slate-300/90 leading-relaxed">
          When shared with staff phones, tablets, or computers, this link opens the exact same existing restaurant system with live orders, tables, menus, credits, and accounts—never a new or empty installation.
        </p>
      </div>

      {/* Optional Domain & WhatsApp Message Editor */}
      {showConfig && (
        <form
          onSubmit={handleSaveConfig}
          className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-4 text-sm"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-500" />
              <span>Official URL & WhatsApp Message Template</span>
            </h2>
            <button
              type="button"
              onClick={() => {
                setDraftCustomUrl('');
                setDraftTemplate(DEFAULT_WHATSAPP_TEMPLATE);
              }}
              className="text-xs font-semibold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Custom Official Domain (optional — leave blank to auto-detect live published URL)
            </span>
            <input
              value={draftCustomUrl}
              onChange={(e) => setDraftCustomUrl(e.target.value)}
              placeholder={serverAppUrl || windowOrigin}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono-num text-xs"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              WhatsApp Sharing Message (use <code className="px-1 rounded bg-slate-100 dark:bg-slate-800">[OFFICIAL APP URL]</code> placeholder)
            </span>
            <textarea
              rows={4}
              value={draftTemplate}
              onChange={(e) => setDraftTemplate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs leading-relaxed"
            />
          </label>

          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/25 p-3.5 space-y-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              WhatsApp Preview
            </div>
            <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
              {formatWhatsAppMessage(draftTemplate, officialUrl)}
            </pre>
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowConfig(false)}
              className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-pos-gradient px-5 py-2 rounded-xl text-xs font-bold cursor-pointer"
            >
              Save Sharing Settings
            </button>
          </div>
        </form>
      )}

      {/* 2. ALL SYSTEM LINKS */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-xl font-bold tracking-tight">
              ALL SYSTEM LINKS
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-2">
              <span>{SYSTEM_LINK_DEFINITIONS.length} total links</span>
              <span>·</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                {activeCount} Active
              </span>
              {inactiveCount > 0 && (
                <>
                  <span>·</span>
                  <span className="text-rose-500 font-semibold">
                    {inactiveCount} Inactive
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search system links..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] text-xs"
              />
            </div>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-1">
              {([
                ['all', 'All'],
                ['core', 'Core'],
                ['operations', 'Ops'],
                ['management', 'Mgmt'],
                ['system', 'System'],
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCategory(key)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                    category === key
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Link Cards Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {filteredLinks.map((def) => {
            const Icon = LINK_ICONS[def.id];
            const linkUrl = buildSystemLinkUrl(officialUrl, def.id);
            const active = isSystemLinkActive(sharingConfig, def.id);
            const msg = formatWhatsAppMessage(sharingConfig.whatsappTemplate, linkUrl, def.label);
            const isCopied = copiedId === def.id;

            return (
              <div
                key={def.id}
                className={`rounded-2xl border p-5 space-y-4 transition-all bg-white dark:bg-[#111C35] ${
                  active
                    ? 'border-slate-200 dark:border-slate-800 hover:border-blue-400/60'
                    : 'border-rose-200/70 dark:border-rose-900/40 opacity-80'
                }`}
              >
                {/* Top row: Icon + Title + Status + Toggle */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="font-display font-bold text-sm sm:text-base text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                        <span>{def.label}</span>
                        <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-sky-300 font-mono-num text-[11px] font-semibold">
                          {def.path}
                        </code>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                            active
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              active ? 'bg-emerald-500' : 'bg-rose-500'
                            }`}
                          />
                          {active ? 'Active' : 'Inactive'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {def.description}
                      </p>
                      <div className="text-[11px] font-medium text-slate-400">
                        Access: {def.recommendedRoles}
                      </div>
                    </div>
                  </div>

                  {/* Enable / Disable Access Toggle */}
                  <button
                    type="button"
                    onClick={() => handleToggleLink(def)}
                    title={
                      def.protected
                        ? 'Core system link (protected)'
                        : active
                        ? 'Disable access to this section'
                        : 'Enable access to this section'
                    }
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold border shrink-0 transition-colors inline-flex items-center gap-1 ${
                      def.protected
                        ? 'border-slate-200 dark:border-slate-700 text-slate-400 bg-slate-50 dark:bg-slate-900 cursor-not-allowed'
                        : active
                        ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer'
                        : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 hover:bg-rose-100 cursor-pointer'
                    }`}
                  >
                    {def.protected && <Lock className="w-3 h-3" />}
                    <span>{def.protected ? 'Core' : active ? 'Disable' : 'Enable'}</span>
                  </button>
                </div>

                {/* Real URL Display */}
                <div className="rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 px-3 py-2.5 font-mono-num text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 break-all select-all">
                  {linkUrl || 'URL unavailable'}
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopy(def.id, linkUrl, def.label)}
                    className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      isCopied
                        ? 'bg-emerald-600 text-white'
                        : 'bg-blue-600 hover:bg-blue-500 text-white'
                    }`}
                  >
                    {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{isCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <a
                    href={buildWhatsAppShareUrl(msg)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    <span>WhatsApp</span>
                  </a>

                  <button
                    type="button"
                    onClick={() => handleNativeShare(def.label, msg, linkUrl)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleOpenInApp(def)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-violet-400 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                  >
                    <span>Open</span>
                  </button>

                  {linkUrl && (
                    <a
                      href={linkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Open & test link in new tab"
                      className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-slate-500 hover:text-blue-600 dark:hover:text-blue-400"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
