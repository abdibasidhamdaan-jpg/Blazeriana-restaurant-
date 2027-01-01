import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileDown,
  Globe,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  Printer,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  isProductionUrlConfirmed,
  normalizeAppSharingConfig,
  resolveOfficialBaseUrl,
  SYSTEM_LINK_DEFINITIONS,
  type QRAccessConfig,
  type SystemLinkId,
} from '../../lib/appSharing';
import {
  buildQrTargetUrl,
  buildQrWhatsAppMessage,
  DEFAULT_QR_SUBTITLE,
  DEFAULT_QR_TITLE,
  generateQrId,
  generateQrToken,
  normalizeQrAccessConfig,
  QR_COLOR_PRESETS,
} from '../../lib/qrAccess';
import {
  dataUrlToPngFile,
  downloadQrPdf,
  generateBrandedQrPosterDataUrl,
  generateQrCodeDataUrl,
  triggerDataUrlDownload,
} from '../../lib/qrExport';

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

export const SmartQRAccessModule: React.FC = () => {
  const { state, currentStaff, sharedWorkspaceId, updateSettings, showToast } = usePOS();
  const isAdmin = currentStaff?.role === 'admin';

  const [serverAppUrl, setServerAppUrl] = useState('');
  const [qrPreviewUrl, setQrPreviewUrl] = useState('');
  const [posterPreviewUrl, setPosterPreviewUrl] = useState('');
  const [previewTab, setPreviewTab] = useState<'qr' | 'poster'>('poster');
  const [rendering, setRendering] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showRegenerateModal, setShowRegenerateModal] = useState(false);
  const [verifyInputUrl, setVerifyInputUrl] = useState('');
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

  useEffect(() => {
    setVerifyInputUrl(sharingConfig.customOfficialUrl || '');
  }, [sharingConfig.customOfficialUrl]);

  const savedQr = useMemo(
    () => normalizeQrAccessConfig(sharingConfig.qrAccess),
    [sharingConfig.qrAccess]
  );

  const [draftLinkId, setDraftLinkId] = useState<SystemLinkId>(
    (savedQr.targetLinkId as SystemLinkId) || 'main'
  );
  const [draftTitle, setDraftTitle] = useState(savedQr.title);
  const [draftSubtitle, setDraftSubtitle] = useState(savedQr.subtitle);
  const [draftColor, setDraftColor] = useState(savedQr.foregroundColor);
  const [draftIncludeLogo, setDraftIncludeLogo] = useState(savedQr.includeLogo);
  const [draftMode, setDraftMode] = useState<'permanent' | 'protected'>(savedQr.mode);

  useEffect(() => {
    setDraftLinkId((savedQr.targetLinkId as SystemLinkId) || 'main');
    setDraftTitle(savedQr.title);
    setDraftSubtitle(savedQr.subtitle);
    setDraftColor(savedQr.foregroundColor);
    setDraftIncludeLogo(savedQr.includeLogo);
    setDraftMode(savedQr.mode);
  }, [
    savedQr.targetLinkId,
    savedQr.title,
    savedQr.subtitle,
    savedQr.foregroundColor,
    savedQr.includeLogo,
    savedQr.mode,
  ]);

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
        // fallback to window origin
      });
    return () => {
      active = false;
    };
  }, []);

  const windowOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const { url: officialBaseUrl, source: urlSource, isPreview } = useMemo(
    () => resolveOfficialBaseUrl(sharingConfig, serverAppUrl, windowOrigin),
    [sharingConfig, serverAppUrl, windowOrigin]
  );
  const isConfirmedProduction = useMemo(
    () => isProductionUrlConfirmed(officialBaseUrl, sharingConfig),
    [officialBaseUrl, sharingConfig]
  );

  const effectiveConfig: QRAccessConfig = useMemo(
    () => ({
      ...savedQr,
      mode: draftMode,
      accessToken:
        draftMode === 'protected'
          ? savedQr.accessToken || ''
          : savedQr.accessToken,
      targetLinkId: draftLinkId,
      title: draftTitle.trim() || DEFAULT_QR_TITLE,
      subtitle: draftSubtitle.trim() || DEFAULT_QR_SUBTITLE,
      foregroundColor: draftColor,
      includeLogo: draftIncludeLogo,
    }),
    [savedQr, draftMode, draftLinkId, draftTitle, draftSubtitle, draftColor, draftIncludeLogo]
  );

  const targetLinkDef = useMemo(
    () =>
      SYSTEM_LINK_DEFINITIONS.find((d) => d.id === draftLinkId) ||
      SYSTEM_LINK_DEFINITIONS[0],
    [draftLinkId]
  );

  const targetUrl = useMemo(
    () => buildQrTargetUrl(officialBaseUrl, effectiveConfig, draftLinkId),
    [officialBaseUrl, effectiveConfig, draftLinkId]
  );

  const restaurantName =
    state.settings.restaurantName || state.settings.appName || 'MY RESTAURANT POS';
  const logoDataUrl = state.settings.logoDataUrl || '';

  const posterOptions = useMemo(
    () => ({
      targetUrl,
      foregroundColor: draftColor,
      includeLogo: draftIncludeLogo,
      logoDataUrl,
      restaurantName,
      title: draftTitle.trim() || DEFAULT_QR_TITLE,
      subtitle: draftSubtitle.trim() || DEFAULT_QR_SUBTITLE,
      sectionLabel:
        targetLinkDef.id === 'main' ? 'Official Live POS Access' : targetLinkDef.label.replace(' URL', ''),
      qrId: savedQr.qrId,
      version: savedQr.version,
      mode: draftMode,
      generatedAt: savedQr.generatedAt,
    }),
    [
      targetUrl,
      draftColor,
      draftIncludeLogo,
      logoDataUrl,
      restaurantName,
      draftTitle,
      draftSubtitle,
      targetLinkDef,
      savedQr.qrId,
      savedQr.version,
      savedQr.generatedAt,
      draftMode,
    ]
  );

  // Live render production QR & poster ONLY after permanent HTTPS URL is confirmed and tested
  useEffect(() => {
    if (!targetUrl || !isConfirmedProduction) {
      setQrPreviewUrl('');
      setPosterPreviewUrl('');
      setRendering(false);
      return;
    }
    let cancelled = false;
    setRendering(true);

    Promise.all([
      generateQrCodeDataUrl({
        targetUrl,
        foregroundColor: draftColor,
        includeLogo: draftIncludeLogo,
        logoDataUrl,
        size: 1200,
      }),
      generateBrandedQrPosterDataUrl(posterOptions),
    ])
      .then(([qrUrl, posterUrl]) => {
        if (cancelled) return;
        setQrPreviewUrl(qrUrl);
        setPosterPreviewUrl(posterUrl);
      })
      .catch(() => {
        if (!cancelled) {
          showToast('Could not render QR code preview.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });

    return () => {
      cancelled = true;
    };
  }, [targetUrl, isConfirmedProduction, draftColor, draftIncludeLogo, logoDataUrl, posterOptions, showToast]);

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-200 dark:border-rose-900/50 bg-rose-50/70 dark:bg-rose-950/30 p-8 text-center space-y-3">
        <Lock className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
          Admin Access Required
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Only authorized administrators can generate, download, print, share, or regenerate Smart QR Access codes.
        </p>
      </div>
    );
  }

  const persistQrConfig = (nextQr: QRAccessConfig, toastMessage: string) => {
    updateSettings({
      appSharing: {
        ...sharingConfig,
        qrAccess: nextQr,
        updatedAt: new Date().toISOString(),
        updatedBy: currentStaff?.name || 'Admin',
      },
    });
    showToast(toastMessage, 'success');
  };

  const handleVerifyLiveUrl = async () => {
    const candidate = (verifyInputUrl.trim() || (!isPreview ? officialBaseUrl : '')).trim();
    if (!candidate) {
      setVerifyError('Publish your app first, then paste your permanent HTTPS URL here.');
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
        setVerifyInputUrl(data.url);
        showToast('Permanent HTTPS URL verified! Production QR Code is now unlocked.', 'success');
      } else {
        setVerifyError(
          data?.error || 'Could not confirm this URL opens the live POS login directly.'
        );
      }
    } catch {
      setVerifyError('Network error while testing this HTTPS URL.');
    } finally {
      setVerifyingUrl(false);
    }
  };

  const handleSaveAndGenerate = () => {
    if (!isConfirmedProduction) {
      showToast('Confirm and test your permanent HTTPS production URL first.', 'error');
      return;
    }
    if (!officialBaseUrl) {
      showToast('Official live website URL is not available yet.', 'error');
      return;
    }
    const needsToken = draftMode === 'protected' && !savedQr.accessToken;
    const nextToken =
      draftMode === 'protected' ? savedQr.accessToken || generateQrToken(12) : savedQr.accessToken;
    const hasCustomSaved = Boolean(sharingConfig.qrAccess?.qrId);

    const nextQr: QRAccessConfig = {
      qrId: hasCustomSaved ? savedQr.qrId : generateQrId(1),
      version: hasCustomSaved ? savedQr.version : 1,
      accessToken: nextToken,
      mode: draftMode,
      targetLinkId: draftLinkId,
      title: draftTitle.trim() || DEFAULT_QR_TITLE,
      subtitle: draftSubtitle.trim() || DEFAULT_QR_SUBTITLE,
      foregroundColor: draftColor,
      includeLogo: draftIncludeLogo,
      invalidateOldTokens: draftMode === 'protected' ? true : false,
      generatedAt: new Date().toISOString(),
      generatedBy: currentStaff?.name || 'Admin',
    };

    persistQrConfig(
      nextQr,
      needsToken
        ? 'Protected QR Code generated & synced across all devices.'
        : 'QR Code saved & synced across all devices.'
    );
  };

  const handleRegenerate = (rotateSecurityToken: boolean) => {
    const nextVersion = savedQr.version + 1;
    const nextMode: 'permanent' | 'protected' = rotateSecurityToken ? 'protected' : 'permanent';
    const nextToken = rotateSecurityToken ? generateQrToken(12) : '';

    const nextQr: QRAccessConfig = {
      qrId: generateQrId(nextVersion),
      version: nextVersion,
      accessToken: nextToken,
      mode: nextMode,
      targetLinkId: draftLinkId,
      title: draftTitle.trim() || DEFAULT_QR_TITLE,
      subtitle: draftSubtitle.trim() || DEFAULT_QR_SUBTITLE,
      foregroundColor: draftColor,
      includeLogo: draftIncludeLogo,
      invalidateOldTokens: rotateSecurityToken,
      generatedAt: new Date().toISOString(),
      generatedBy: currentStaff?.name || 'Admin',
    };

    setDraftMode(nextMode);
    setShowRegenerateModal(false);
    persistQrConfig(
      nextQr,
      rotateSecurityToken
        ? `QR Code rotated to v${nextVersion}. Old protected QR codes are now invalid.`
        : `Permanent QR Code refreshed (v${nextVersion}) — existing live URL remains valid.`
    );
  };

  const handleCopyUrl = async () => {
    if (!targetUrl) {
      showToast('Official URL is not available yet.', 'error');
      return;
    }
    const ok = await copyText(targetUrl);
    if (ok) {
      setCopiedUrl(true);
      showToast('Copied official POS URL', 'success');
      setTimeout(() => setCopiedUrl(false), 2200);
    } else {
      showToast('Could not copy automatically. Select the URL manually.', 'error');
    }
  };

  const safeSlug = restaurantName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'restaurant-pos';

  const handleDownloadPurePng = async () => {
    if (!targetUrl) return;
    setBusyAction('png');
    try {
      const dataUrl =
        qrPreviewUrl ||
        (await generateQrCodeDataUrl({
          targetUrl,
          foregroundColor: draftColor,
          includeLogo: draftIncludeLogo,
          logoDataUrl,
          size: 1600,
        }));
      triggerDataUrlDownload(dataUrl, `${safeSlug}-qr-code-hd.png`);
      showToast('Downloaded high-resolution QR Code PNG (1200×1200)', 'success');
    } catch {
      showToast('Failed to download QR Code PNG.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPosterPng = async () => {
    if (!targetUrl) return;
    setBusyAction('poster');
    try {
      const dataUrl = posterPreviewUrl || (await generateBrandedQrPosterDataUrl(posterOptions));
      triggerDataUrlDownload(dataUrl, `${safeSlug}-qr-poster-hd.png`);
      showToast('Downloaded branded high-resolution QR Poster PNG (1600×2160)', 'success');
    } catch {
      showToast('Failed to download branded poster PNG.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadPdf = async (paperSize: 'a4' | 'a5') => {
    if (!targetUrl) return;
    setBusyAction(`pdf-${paperSize}`);
    try {
      await downloadQrPdf({
        ...posterOptions,
        paperSize,
        filename: `${safeSlug}-smart-qr-${paperSize}.pdf`,
      });
      showToast(`Downloaded print-ready ${paperSize.toUpperCase()} PDF`, 'success');
    } catch {
      showToast('Failed to generate PDF.', 'error');
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareWhatsApp = async () => {
    if (!targetUrl) return;
    const message = buildQrWhatsAppMessage({
      restaurantName,
      targetUrl,
      sectionLabel: targetLinkDef.label,
      qrId: savedQr.qrId,
    });

    // Prefer native image sharing (sends actual PNG poster to WhatsApp on phones/tablets)
    if (
      typeof navigator !== 'undefined' &&
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      posterPreviewUrl
    ) {
      try {
        const file = await dataUrlToPngFile(posterPreviewUrl, `${safeSlug}-qr-poster.png`);
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${restaurantName} — Smart QR Access`,
            text: message,
            files: [file],
          });
          return;
        }
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') return;
      }
    }

    // Desktop fallback: open WhatsApp with official link & offer quick PNG download hint
    const waUrl = `https://wa.me/?text=${encodeURIComponent(message)}`;
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Opened WhatsApp share — attach the downloaded PNG Poster to send the QR image too.', 'info');
  };

  const handlePrint = () => {
    setShowPrintModal(true);
    setTimeout(() => {
      window.print();
    }, 180);
  };

  const unsavedChanges =
    draftLinkId !== savedQr.targetLinkId ||
    draftTitle.trim() !== savedQr.title ||
    draftSubtitle.trim() !== savedQr.subtitle ||
    draftColor !== savedQr.foregroundColor ||
    draftIncludeLogo !== savedQr.includeLogo ||
    draftMode !== savedQr.mode;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 no-print">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-sm">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Smart QR Code Access System
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Generate, download, print, and share high-resolution QR codes connected directly to the live shared POS system
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={!isConfirmedProduction}
          onClick={() => setShowRegenerateModal(true)}
          className="px-4 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-amber-800 dark:text-amber-300 text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <RefreshCw className="w-4 h-4" />
          <span>Regenerate QR Code</span>
        </button>
      </div>

      {!isConfirmedProduction && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/35 p-5 space-y-3 text-xs text-amber-950 dark:text-amber-100 no-print">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed flex-1">
              <div className="font-bold text-sm">
                Final Production QR Locked — Confirm Permanent HTTPS URL First
              </div>
              <p className="text-amber-900/90 dark:text-amber-200/90">
                To prevent printing temporary preview or Google AI Studio links, final QR generation, PNG/PDF export, printing, and sharing stay locked until your published permanent HTTPS production URL is tested and verified to open the POS login page directly.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={verifyInputUrl}
              onChange={(e) => setVerifyInputUrl(e.target.value)}
              placeholder="https://your-published-pos-domain.com"
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono-num text-xs"
            />
            <button
              type="button"
              disabled={verifyingUrl}
              onClick={handleVerifyLiveUrl}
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

      {/* Status Banner */}
      <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-r from-[#0F1E38] via-[#14274A] to-[#1D2D5E] text-white p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded border text-[10px] font-bold uppercase tracking-wider ${
                isConfirmedProduction
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
                  : 'bg-amber-500/20 border-amber-400/40 text-amber-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isConfirmedProduction ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
              />
              {isConfirmedProduction
                ? savedQr.mode === 'protected'
                  ? 'Verified Protected QR'
                  : 'Verified Permanent Live URL'
                : 'Awaiting Verified HTTPS URL'}
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/20 border border-blue-400/35 text-blue-200 text-[10px] font-semibold">
              <Database className="w-3 h-3" />
              /workspaces/{sharedWorkspaceId}
            </span>
            <span className="font-mono-num text-[11px] text-slate-300">
              {savedQr.qrId} · v{savedQr.version}
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs sm:text-sm font-mono-num text-white break-all select-all">
            <Globe className="w-4 h-4 text-sky-400 shrink-0" />
            <span>{targetUrl || 'Live URL unavailable'}</span>
          </div>
          <div className="text-[11px] text-slate-300 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <Smartphone className="w-3 h-3 text-sky-300" />
              Android · iPhone · Tablet · QR Scanners
            </span>
            <span>·</span>
            <span>
              Source: {urlSource === 'custom' ? 'Custom Official Domain' : urlSource === 'env' ? 'Published App Environment' : 'Detected Live Origin'}
            </span>
            {savedQr.generatedAt && Date.parse(savedQr.generatedAt) > 0 && (
              <>
                <span>·</span>
                <span>Updated {new Date(savedQr.generatedAt).toLocaleString()}</span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyUrl}
            className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            {copiedUrl ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            <span>{copiedUrl ? 'URL Copied' : 'Copy URL'}</span>
          </button>

          {targetUrl && (
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Test Link</span>
            </a>
          )}
        </div>
      </div>

      {/* Main Two-Column Studio */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 no-print">
        {/* LEFT: Live Preview + Export Actions */}
        <div className="xl:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display font-bold text-base">Live QR Preview</h2>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-1">
              <button
                type="button"
                onClick={() => setPreviewTab('poster')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  previewTab === 'poster'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Branded Poster
              </button>
              <button
                type="button"
                onClick={() => setPreviewTab('qr')}
                className={`px-3 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  previewTab === 'qr'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Pure QR Code
              </button>
            </div>
          </div>

          <div className="rounded-2xl bg-slate-100 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-4 flex items-center justify-center min-h-[380px]">
            {!isConfirmedProduction ? (
              <div className="max-w-xs text-center space-y-3 py-8">
                <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7 text-amber-500" />
                </div>
                <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
                  Production QR Not Generated Yet
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Final production QR codes stay locked until your permanent published HTTPS URL is entered, tested, and confirmed to open your POS login directly.
                </p>
              </div>
            ) : rendering && !qrPreviewUrl ? (
              <div className="text-xs text-slate-500 animate-pulse">Generating high-resolution QR code...</div>
            ) : previewTab === 'poster' && posterPreviewUrl ? (
              <img
                src={posterPreviewUrl}
                alt={`${restaurantName} Smart QR Access Poster`}
                className="max-h-[460px] w-auto rounded-2xl shadow-2xl border border-slate-700/30"
              />
            ) : qrPreviewUrl ? (
              <div className="bg-white p-5 rounded-2xl shadow-xl">
                <img
                  src={qrPreviewUrl}
                  alt={`${restaurantName} QR Code`}
                  className="w-72 h-72 sm:w-80 sm:h-80 object-contain"
                />
              </div>
            ) : (
              <div className="text-xs text-slate-500 text-center">
                No official application URL detected yet.
              </div>
            )}
          </div>

          {/* Primary Export & Share Buttons */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={!qrPreviewUrl || busyAction !== null}
              onClick={handleDownloadPosterPng}
              className="btn-pos-gradient px-3.5 py-3 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <ImageIcon className="w-4 h-4" />
              <span>{busyAction === 'poster' ? 'Saving...' : 'Poster PNG (HD)'}</span>
            </button>

            <button
              type="button"
              disabled={!qrPreviewUrl || busyAction !== null}
              onClick={handleDownloadPurePng}
              className="px-3.5 py-3 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>{busyAction === 'png' ? 'Saving...' : 'QR Only PNG'}</span>
            </button>

            <button
              type="button"
              disabled={!qrPreviewUrl || busyAction !== null}
              onClick={() => handleDownloadPdf('a4')}
              className="px-3.5 py-3 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/35 hover:bg-blue-100 dark:hover:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{busyAction === 'pdf-a4' ? 'Exporting...' : 'Download PDF (A4)'}</span>
            </button>

            <button
              type="button"
              disabled={!qrPreviewUrl || busyAction !== null}
              onClick={() => handleDownloadPdf('a5')}
              className="px-3.5 py-3 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/35 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span>{busyAction === 'pdf-a5' ? 'Exporting...' : 'Download PDF (A5)'}</span>
            </button>

            <button
              type="button"
              disabled={!posterPreviewUrl}
              onClick={handlePrint}
              className="px-3.5 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-blue-400 text-slate-800 dark:text-slate-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              <span>Print QR Code</span>
            </button>

            <button
              type="button"
              disabled={!posterPreviewUrl}
              onClick={handleShareWhatsApp}
              className="px-3.5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Share WhatsApp</span>
            </button>
          </div>
        </div>

        {/* RIGHT: Configuration & Controls */}
        <div className="xl:col-span-7 space-y-5">
          {/* Access Configuration */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 sm:p-6 space-y-5 text-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-500" />
                <h2 className="font-display font-bold text-base">QR Destination & Design Settings</h2>
              </div>
              {unsavedChanges && (
                <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  Unsaved changes
                </span>
              )}
            </div>

            {/* Destination Link */}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                Target Destination (all open the same live shared database & login screen)
              </span>
              <select
                value={draftLinkId}
                onChange={(e) => setDraftLinkId(e.target.value as SystemLinkId)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
              >
                {SYSTEM_LINK_DEFINITIONS.map((def) => (
                  <option key={def.id} value={def.id}>
                    {def.label} ({def.path}) — {def.recommendedRoles}
                  </option>
                ))}
              </select>
            </label>

            {/* Security Mode */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                QR Validity Mode
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setDraftMode('permanent')}
                  className={`text-left rounded-2xl border p-3.5 space-y-1 cursor-pointer transition-colors ${
                    draftMode === 'permanent'
                      ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/35'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 hover:border-blue-400/50'
                  }`}
                >
                  <div className="font-bold text-xs flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <Globe className="w-3.5 h-3.5 text-blue-500" />
                    <span>Permanent Official URL</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Clean website link. Remains valid forever across all app updates and republishes.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setDraftMode('protected')}
                  className={`text-left rounded-2xl border p-3.5 space-y-1 cursor-pointer transition-colors ${
                    draftMode === 'protected'
                      ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 hover:border-emerald-400/50'
                  }`}
                >
                  <div className="font-bold text-xs flex items-center gap-1.5 text-slate-900 dark:text-white">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Protected Access Token</span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Adds a unique code stored in the cloud so you can invalidate old printed QR codes on demand.
                  </p>
                </button>
              </div>
            </div>

            {/* Poster Text */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Poster Headline
                </span>
                <input
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  maxLength={60}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-semibold"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Poster Subtitle
                </span>
                <input
                  value={draftSubtitle}
                  onChange={(e) => setDraftSubtitle(e.target.value)}
                  maxLength={110}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
                />
              </label>
            </div>

            {/* Color Presets & Center Logo */}
            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  QR Code Color
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {QR_COLOR_PRESETS.map((preset) => {
                    const active = draftColor.toLowerCase() === preset.value.toLowerCase();
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => setDraftColor(preset.value)}
                        className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer ${
                          active
                            ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span
                          className="w-3 h-3 rounded-full border border-white/50"
                          style={{ backgroundColor: preset.value }}
                        />
                        <span>{preset.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="inline-flex items-center gap-2.5 cursor-pointer select-none pt-4">
                <input
                  type="checkbox"
                  checked={draftIncludeLogo}
                  onChange={(e) => setDraftIncludeLogo(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Embed Restaurant Logo in QR
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-[11px] text-slate-500">
                High error correction (Level H) keeps scanning reliable even with a center logo.
              </div>
              <button
                type="button"
                disabled={!isConfirmedProduction}
                onClick={handleSaveAndGenerate}
                className="btn-pos-gradient px-5 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <QrCode className="w-4 h-4" />
                <span>Generate & Save QR Code</span>
              </button>
            </div>
          </div>

          {/* How It Works / Guarantees */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 space-y-3">
            <h3 className="font-display font-bold text-sm">Shared System Guarantees</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-300">
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">One Live Shared Database</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Every scan opens the exact same live workspace with all orders, tables, menus, payments, staff, and reports.
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">Existing Authorized Login</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Scanning redirects phones, tablets, and scanners to the existing staff login screen—never creates new accounts.
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">Survives Every Update</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Printed posters and saved PDFs stay valid across future app updates and republishes as long as the URL stays the same.
                </p>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-3.5 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">Revoke & Regenerate Anytime</div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  If a QR poster is misplaced or shared outside your team, regenerate with a new protected access code immediately.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Regenerate Confirmation Modal */}
      {showRegenerateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-sm p-4 no-print">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-lg">Regenerate QR Code</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Choose whether to refresh your permanent poster or rotate to a new security code.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowRegenerateModal(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => handleRegenerate(false)}
                className="w-full text-left rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 hover:bg-blue-100/70 p-4 space-y-1 cursor-pointer"
              >
                <div className="font-bold text-xs text-blue-800 dark:text-blue-300">
                  Refresh Permanent QR (Keep Same URL)
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Updates the QR poster ID and version while keeping existing printed posters working seamlessly.
                </p>
              </button>

              <button
                type="button"
                onClick={() => handleRegenerate(true)}
                className="w-full text-left rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50/80 dark:bg-amber-950/35 hover:bg-amber-100/80 p-4 space-y-1 cursor-pointer"
              >
                <div className="font-bold text-xs text-amber-800 dark:text-amber-300">
                  Rotate Security Code (Invalidate Old Protected QRs)
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Generates a new unique access token. Any previously printed protected QR codes will be blocked on scan immediately.
                </p>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowRegenerateModal(false)}
              className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Print-Only Crisp Sheet Modal */}
      {showPrintModal && posterPreviewUrl && (
        <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-slate-950/80 p-4 print:static print:inset-auto print:bg-white print:p-0">
          <div className="flex items-center gap-2 mb-3 no-print">
            <button
              type="button"
              onClick={() => window.print()}
              className="btn-pos-gradient px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print Now</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPrintModal(false)}
              className="px-4 py-2 rounded-xl bg-white text-slate-900 text-xs font-bold cursor-pointer"
            >
              Close Preview
            </button>
          </div>
          <div className="print-area flex items-center justify-center w-full">
            <img
              src={posterPreviewUrl}
              alt={`${restaurantName} Printable QR Code Poster`}
              className="max-h-[82vh] w-auto rounded-xl shadow-2xl print:max-h-[268mm] print:w-auto print:rounded-none print:shadow-none print:mx-auto"
            />
          </div>
        </div>
      )}
    </div>
  );
};
