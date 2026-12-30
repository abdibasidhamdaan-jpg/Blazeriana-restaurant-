import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  Lock,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { usePOS } from '../../context/POSContext';
import {
  buildSafeAppContextSnapshot,
  validateAIProposal,
} from '../../lib/aiBuilder';
import { AIBuilderMessage, AIBuilderProposal, DeploymentRecord, DeploymentStatus } from '../../types/pos';
import { Code2, Radio, RefreshCw, Rocket } from 'lucide-react';

const QUICK_PROMPTS = [
  'Switch to tax-inclusive pricing, round totals to $0.25, and keep 5% dine-in service charge',
  'Limit cashier discounts to 15% and add a 5% dine-in service charge',
  'Add a "Daily Chef Specials" card to Admin Overview and switch to Deep Ocean & Teal colors',
  'Diagnose low stock alerts, open orders, and system backup readiness',
];

const PIPELINE_STEPS: DeploymentStatus[] = ['Pending', 'Testing', 'Deploying', 'Published'];

export const AIAppBuilderModule: React.FC = () => {
  const {
    state,
    currentStaff,
    connectedTerminalsCount,
    addAIHistoryMessage,
    deployAIProposalLive,
    rejectAIProposal,
    rollbackAppVersion,
    showToast,
  } = usePOS();
  const isAdmin = currentStaff?.role === 'admin';

  const [subTab, setSubTab] = useState<'chat' | 'source' | 'history' | 'audit'>('chat');
  const [prompt, setPrompt] = useState('');
  const [sending, setSending] = useState(false);
  const [deployingId, setDeployingId] = useState<string | null>(null);
  const [autoDeploySafe, setAutoDeploySafe] = useState(false);
  const [activeDeployment, setActiveDeployment] = useState<DeploymentRecord | null>(null);
  const [sourceInfo, setSourceInfo] = useState<{
    inspectedAt: string;
    currentVersion: string;
    note: string;
    modules: Array<{ path: string; exists: boolean; lines: number; exports: string[]; liveRuleHooks: string[] }>;
  } | null>(null);
  const [inspectingSource, setInspectingSource] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [finAuthMap, setFinAuthMap] = useState<Record<string, boolean>>({});
  const [testBannerProposal, setTestBannerProposal] = useState<AIBuilderProposal | null>(null);

  const inspectLiveSource = async () => {
    setInspectingSource(true);
    try {
      const resp = await fetch('/api/live-update/source-inspect');
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setSourceInfo(data);
      } else {
        showToast('Could not inspect live source modules.', 'error');
      }
    } catch {
      showToast('Network error inspecting source modules.', 'error');
    } finally {
      setInspectingSource(false);
    }
  };

  const triggerLiveDeploy = async (
    proposal: AIBuilderProposal,
    messageId: string,
    financialAuthorized: boolean
  ) => {
    setDeployingId(proposal.id);
    try {
      await deployAIProposalLive(proposal, {
        messageId,
        financialAuthorized,
        onStatusChange: (dep) => setActiveDeployment(dep),
      });
    } finally {
      setDeployingId(null);
    }
  };

  const aiAuditLogs = useMemo(
    () =>
      state.auditLogs.filter(
        (l) => l.module === 'AI Builder' || l.module === 'Update Center'
      ),
    [state.auditLogs]
  );

  if (!isAdmin) {
    return (
      <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 p-8 text-center space-y-3">
        <Lock className="w-10 h-10 text-rose-500 mx-auto" />
        <h2 className="font-display font-bold text-lg text-rose-900 dark:text-rose-100">
          Admin Authorization Required
        </h2>
        <p className="text-xs text-rose-700 dark:text-rose-300 max-w-md mx-auto">
          MY RESTAURANT AI BUILDER is strictly restricted to authorized Admin accounts. Staff permissions, financial records, and application architecture cannot be modified from this account.
        </p>
      </div>
    );
  }

  const handleSubmit = async (instructionText?: string) => {
    const text = (instructionText ?? prompt).trim();
    if (!text || sending) return;
    setErrorMsg('');
    setPrompt('');
    setSending(true);

    const adminMsg: AIBuilderMessage = {
      id: `ai-u-${Date.now()}`,
      role: 'admin',
      content: text,
      createdAt: new Date().toISOString(),
      actorName: currentStaff?.name || 'Admin',
    };
    addAIHistoryMessage(adminMsg);

    try {
      const safeContext = buildSafeAppContextSnapshot({
        settings: state.settings,
        categories: state.categories,
        menu: state.menu,
        staff: state.staff,
        customModules: state.customModules,
        navigationOverrides: state.navigationOverrides,
        businessRules: state.businessRules,
        appVersion: state.appVersion,
        appVersions: state.appVersions,
        lowStockCount: state.inventory.filter((i) => i.quantity <= i.minAlert).length,
        openOrdersCount: state.orders.filter(
          (o) => !['paid', 'cancelled', 'refunded'].includes(o.status)
        ).length,
        tableCount: state.tables.length,
        mediaAssetCount: state.mediaAssets.length,
      });

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 35_000);
      let resp: Response;
      try {
        resp = await fetch('/api/ai-builder/propose', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            instruction: text,
            actorRole: currentStaff?.role || '',
            actorName: currentStaff?.name || '',
            appContext: safeContext,
            history: state.aiHistory.slice(-6).map((m) => ({
              role: m.role,
              content: m.content,
            })),
          }),
        });
      } finally {
        clearTimeout(timeoutId);
      }

      const data = (await resp.json().catch(() => ({}))) as { proposal?: unknown; error?: string };
      if (!resp.ok || !data.proposal) {
        const message = data.error || `AI Builder request failed (HTTP ${resp.status}).`;
        setErrorMsg(message);
        addAIHistoryMessage({
          id: `ai-e-${Date.now()}`,
          role: 'assistant',
          content: message,
          error: message,
          createdAt: new Date().toISOString(),
        });
        return;
      }

      const validated = validateAIProposal(data.proposal, state.appVersion);
      const assistantMsgId = `ai-a-${Date.now()}`;
      addAIHistoryMessage({
        id: assistantMsgId,
        role: 'assistant',
        content: validated.summary,
        proposal: validated,
        createdAt: new Date().toISOString(),
      });

      // Automatically test and deploy safe non-financial changes if Auto-Deploy is enabled
      if (autoDeploySafe && !validated.touchesFinancialData) {
        await triggerLiveDeploy(validated, assistantMsgId, false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error contacting AI Builder service.';
      setErrorMsg(msg);
      addAIHistoryMessage({
        id: `ai-e-${Date.now()}`,
        role: 'assistant',
        content: msg,
        error: msg,
        createdAt: new Date().toISOString(),
      });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap lg:flex-nowrap items-start justify-between gap-4">
        <div className="max-w-2xl min-w-0">
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-violet-500 shrink-0" />
            <span>MY RESTAURANT AI BUILDER</span>
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            Admin-only natural-language builder. Proposes themes, widgets, menus, navigation, permissions, and diagnostics with preview, auto-backup, audit logs, and one-click rollback.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs shrink-0">
          <span className="px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 font-semibold inline-flex items-center gap-1.5">
            <Radio className="w-3.5 h-3.5" />
            <span>v{state.appVersion} · {connectedTerminalsCount} Terminal{connectedTerminalsCount === 1 ? '' : 's'} Live</span>
          </span>
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubTab('chat')}
            className={`px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'chat'
                ? 'btn-pos-gradient shadow-sm'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" /> Builder Chat
          </button>
          <button
            type="button"
            onClick={() => {
              setSubTab('source');
              if (!sourceInfo) void inspectLiveSource();
            }}
            className={`px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'source'
                ? 'btn-pos-gradient shadow-sm'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" /> Live Source Analyzer
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'history'
                ? 'btn-pos-gradient shadow-sm'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <History className="w-3.5 h-3.5" /> Version History ({state.appVersions.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('audit')}
            className={`px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer ${
              subTab === 'audit'
                ? 'btn-pos-gradient shadow-sm'
                : 'bg-white dark:bg-[#111C35] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> AI Audit Log ({aiAuditLogs.length})
          </button>
        </div>

        <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] cursor-pointer text-[11px] font-semibold">
          <input
            type="checkbox"
            checked={autoDeploySafe}
            onChange={(e) => setAutoDeploySafe(e.target.checked)}
          />
          <span>Auto-deploy safe updates</span>
        </label>
      </div>

      {/* Live Deployment Pipeline Status Stepper */}
      {activeDeployment && (
        <div
          data-testid="deployment-pipeline-banner"
          className={`rounded-2xl border p-4 space-y-3 text-xs ${
            activeDeployment.status === 'Failed'
              ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30'
              : activeDeployment.status === 'Published'
              ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30'
              : 'border-blue-300 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/30'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-display font-bold text-sm flex items-center gap-2">
              <Rocket className="w-4 h-4" />
              <span>
                Deployment Pipeline · v{activeDeployment.version} — {activeDeployment.status}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveDeployment(null)}
              className="text-[11px] underline opacity-80 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {PIPELINE_STEPS.map((step, idx) => {
              const currentIdx = PIPELINE_STEPS.indexOf(activeDeployment.status);
              const isFailed = activeDeployment.status === 'Failed';
              const done = !isFailed && currentIdx >= idx;
              const failedHere = isFailed && idx === 1;
              return (
                <div
                  key={step}
                  className={`px-3 py-2 rounded-xl border text-[11px] font-bold text-center ${
                    failedHere
                      ? 'border-rose-500 bg-rose-600 text-white'
                      : done
                      ? 'border-emerald-500 bg-emerald-600 text-white'
                      : 'border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 text-slate-500'
                  }`}
                >
                  {failedHere ? 'Failed' : step}
                </div>
              );
            })}
          </div>
          {activeDeployment.errorMessage && (
            <p className="text-rose-700 dark:text-rose-300 font-semibold">{activeDeployment.errorMessage}</p>
          )}
          {activeDeployment.testChecks.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 pt-1">
              {activeDeployment.testChecks.map((chk) => (
                <div
                  key={chk.name}
                  className="px-2.5 py-1.5 rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex items-start gap-2 text-[11px]"
                >
                  <span className={`font-bold ${chk.passed ? 'text-emerald-600' : 'text-rose-600'}`}>
                    {chk.passed ? 'PASS' : 'FAIL'}
                  </span>
                  <div className="min-w-0">
                    <div className="font-semibold">{chk.name}</div>
                    <div className="text-slate-500">{chk.detail}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Preview Banner */}
      {testBannerProposal && (
        <div className="rounded-2xl border border-violet-300 dark:border-violet-700 bg-violet-50 dark:bg-violet-950/40 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <div className="font-bold text-violet-900 dark:text-violet-100">
              Previewing proposal v{testBannerProposal.newVersionTag} (not yet applied to live terminals)
            </div>
            <div className="text-violet-700 dark:text-violet-300 mt-0.5">
              {testBannerProposal.changes.length} proposed change(s): {testBannerProposal.summary}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setTestBannerProposal(null)}
            className="px-3 py-1.5 rounded-lg bg-violet-600 text-white font-semibold cursor-pointer"
          >
            Close Preview
          </button>
        </div>
      )}

      {subTab === 'chat' && (
        <div className="space-y-4">
          {/* Quick Prompts */}
          <div className="flex flex-wrap gap-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={sending}
                onClick={() => handleSubmit(q)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111C35] text-[11px] font-medium hover:border-violet-500 cursor-pointer text-left"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Chat Transcript */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 space-y-4 max-h-[540px] overflow-y-auto pos-scroll">
            {state.aiHistory.length === 0 ? (
              <div className="py-10 text-center space-y-2 text-xs text-slate-500">
                <Sparkles className="w-8 h-8 text-violet-400 mx-auto" />
                <div className="font-bold text-sm text-slate-700 dark:text-slate-200">
                  Describe the improvement or feature you want
                </div>
                <p className="max-w-md mx-auto">
                  MY RESTAURANT AI BUILDER inspects your sanitized configuration (never PINs, passwords, API keys, or customer credit ledgers), proposes safe updates, creates an automatic backup, and waits for your approval.
                </p>
              </div>
            ) : (
              state.aiHistory.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'admin' ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 text-xs space-y-2 ${
                      msg.role === 'admin'
                        ? 'bg-blue-600 text-white'
                        : msg.error
                        ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        : 'bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div className="text-[10px] font-bold uppercase opacity-75">
                      {msg.role === 'admin' ? msg.actorName || 'Admin' : 'AI Builder'}
                    </div>
                    <div>{msg.content}</div>

                    {msg.proposal && (
                      <div className="mt-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] p-4 space-y-3 text-slate-900 dark:text-slate-100">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-display font-bold text-sm">
                            Proposed Update · v{msg.proposal.newVersionTag}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase">
                            <span
                              className={`px-2 py-0.5 rounded-md ${
                                msg.proposal.riskLevel === 'high'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                  : msg.proposal.riskLevel === 'medium'
                                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                              }`}
                            >
                              {msg.proposal.riskLevel} risk
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800">
                              {msg.proposal.status}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {msg.proposal.reasoning}
                        </p>

                        <div className="space-y-2">
                          {msg.proposal.changes.map((chg) => (
                            <div
                              key={chg.id}
                              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 p-2.5 space-y-1"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-xs">{chg.title}</span>
                                <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                                  {chg.kind}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500">{chg.description}</div>
                              {(chg.beforePreview || chg.afterPreview) && (
                                <div className="text-[11px] font-mono-num flex flex-wrap gap-3 pt-1">
                                  {chg.beforePreview && (
                                    <span className="text-rose-600 dark:text-rose-400">
                                      Before: {chg.beforePreview}
                                    </span>
                                  )}
                                  {chg.afterPreview && (
                                    <span className="text-emerald-600 dark:text-emerald-400">
                                      After: {chg.afterPreview}
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>

                        {msg.proposal.touchesFinancialData && msg.proposal.status === 'pending' && (
                          <label className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-amber-900 dark:text-amber-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(finAuthMap[msg.proposal.id])}
                              onChange={(e) =>
                                setFinAuthMap((prev) => ({
                                  ...prev,
                                  [msg.proposal!.id]: e.target.checked,
                                }))
                              }
                              className="mt-0.5"
                            />
                            <span className="text-[11px]">
                              <AlertTriangle className="w-3.5 h-3.5 inline mr-1" />
                              This proposal touches pricing, financial settings, or sensitive permissions. I explicitly authorize applying these changes after automatic backup.
                            </span>
                          </label>
                        )}

                        {msg.proposal.status === 'pending' && (
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={deployingId === msg.proposal.id}
                              onClick={() =>
                                void triggerLiveDeploy(
                                  msg.proposal!,
                                  msg.id,
                                  Boolean(finAuthMap[msg.proposal!.id])
                                )
                              }
                              className="btn-pos-gradient px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Rocket className="w-3.5 h-3.5" />
                              <span>
                                {deployingId === msg.proposal.id
                                  ? 'Testing & Deploying...'
                                  : 'Approve, Test & Deploy Live'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setTestBannerProposal(msg.proposal!)}
                              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
                            >
                              Preview Banner
                            </button>
                            <button
                              type="button"
                              onClick={() => rejectAIProposal(msg.id, msg.proposal!.id)}
                              className="px-3.5 py-2 rounded-xl border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200">
              {errorMsg}
            </div>
          )}

          {/* Prompt Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSubmit();
            }}
            className="flex gap-2"
          >
            <input
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ask AI Builder to add a module, update theme/navigation, adjust menu categories, or diagnose issues..."
              disabled={sending}
              className="flex-1 px-4 py-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111C35] text-sm"
            />
            <button
              type="submit"
              disabled={sending || !prompt.trim()}
              className="btn-pos-gradient px-5 py-3 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{sending ? 'Analyzing...' : 'Propose'}</span>
            </button>
          </form>
        </div>
      )}

      {subTab === 'source' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="max-w-2xl">
              <div className="font-display font-bold text-base">Live Source &amp; Dynamic Rule Hooks</div>
              <p className="text-slate-500 mt-1">
                {sourceInfo?.note ||
                  'Inspect connected POS modules wired into the live business-rules engine (zero secrets or .env access).'}
              </p>
            </div>
            <button
              type="button"
              disabled={inspectingSource}
              onClick={() => void inspectLiveSource()}
              className="btn-pos-gradient px-4 py-2 rounded-xl font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${inspectingSource ? 'animate-spin' : ''}`} />
              <span>{inspectingSource ? 'Inspecting...' : 'Refresh Analysis'}</span>
            </button>
          </div>
          {sourceInfo && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 text-xs">
              {sourceInfo.modules.map((mod) => (
                <div
                  key={mod.path}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono-num font-bold text-blue-600 dark:text-blue-400 truncate">
                      {mod.path}
                    </span>
                    <span className="text-[10px] font-mono-num text-slate-500 shrink-0">
                      {mod.lines} lines
                    </span>
                  </div>
                  {mod.liveRuleHooks.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {mod.liveRuleHooks.map((h) => (
                        <span
                          key={h}
                          className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 font-mono-num text-[10px] font-semibold"
                        >
                          {h}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="text-[11px] text-slate-500">
                    Exports: {mod.exports.join(', ') || 'none'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="space-y-3">
          {state.appVersions.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-8 text-center text-xs text-slate-500">
              Automatic backups appear here whenever you approve an AI Builder update or publish from the Update Center.
            </div>
          ) : (
            state.appVersions.map((snap) => (
              <div
                key={snap.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] p-4 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="font-bold text-sm flex items-center gap-2">
                    <span>{snap.label}</span>
                    <span className="px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-mono-num text-[10px]">
                      v{snap.version}
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] uppercase">
                      {snap.source.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="text-slate-500">{snap.summary}</div>
                  <div className="text-[11px] text-slate-400">
                    Saved {new Date(snap.createdAt).toLocaleString()} by {snap.createdBy}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => rollbackAppVersion(snap.id)}
                  className="px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 font-semibold inline-flex items-center gap-1.5 hover:bg-amber-50 dark:hover:bg-amber-950/30 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Restore / Rollback
                </button>
              </div>
            ))
          )}
        </div>
      )}

      {subTab === 'audit' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111C35] overflow-hidden">
          {aiAuditLogs.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No AI Builder or Update Center actions recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {aiAuditLogs.map((log) => (
                <div key={log.id} className="p-4 flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="font-bold">
                      {log.action} · <span className="text-violet-500">{log.module}</span>
                    </div>
                    <div className="text-slate-500 mt-0.5">{log.details}</div>
                  </div>
                  <div className="text-right text-[11px] text-slate-400 font-mono-num">
                    <div>{log.actorName} ({log.actorRole})</div>
                    <div>{new Date(log.createdAt).toLocaleString()}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
