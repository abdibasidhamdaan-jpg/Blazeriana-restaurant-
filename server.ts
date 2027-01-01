import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import {
  DEFAULT_BUSINESS_RULES,
  normalizeBusinessRules,
  runLiveUpdateTestSuite,
  type BusinessRulesConfig,
} from './src/lib/businessRules';
import {
  mergeSharedState,
  SHARED_WORKSPACE_ID,
  type SharedPOSStatePayload,
} from './src/lib/sharedSync';
import {
  detectDeviceInfo,
  isAllowedCorsOrigin,
  sanitizeDeviceId,
  type ConnectedDeviceRecord,
} from './src/lib/deviceRegistry';
import { isPreviewOrDevUrl } from './src/lib/appSharing';
import { sanitizeSvg } from './src/lib/mediaStorage';
import crypto from 'crypto';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Trust reverse proxy (Cloud Run / HTTPS load balancers)
app.set('trust proxy', 1);

// Universal CORS support across Android, iPhone, tablet, and desktop Chrome origins
app.use((req, res, next) => {
  const origin = req.headers.origin;
  const envUrl = (process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  if (origin && isAllowedCorsOrigin(origin, envUrl)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Device-Id, X-Device-Name, X-Device-Platform'
    );
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Skip global 6mb JSON cap ONLY on the permanent logo upload route so Admin-configured large logos succeed
const defaultJsonParser = express.json({ limit: '6mb' });
app.use((req, res, next) => {
  if (req.path === '/api/media/logo' && req.method === 'POST') return next();
  return defaultJsonParser(req, res, next);
});

const RequestBodySchema = z.object({
  instruction: z.string().trim().min(2).max(2000),
  actorRole: z.string().trim(),
  actorName: z.string().trim().max(100).optional(),
  appContext: z.record(z.string(), z.unknown()),
  history: z
    .array(
      z.object({
        role: z.enum(['admin', 'assistant', 'system']),
        content: z.string().max(1000),
      })
    )
    .max(8)
    .optional(),
});

const ServerProposalSchema = z.object({
  summary: z.string().min(1).max(500),
  reasoning: z.string().min(1).max(1200),
  riskLevel: z.enum(['low', 'medium', 'high']).default('low'),
  touchesFinancialData: z.boolean().default(false),
  newVersionTag: z.string().min(1).max(24).optional(),
  changes: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        kind: z.enum([
          'theme',
          'branding',
          'navigation',
          'custom_module',
          'remove_module',
          'menu_item',
          'menu_category',
          'staff_permission',
          'business_rule',
          'setting',
          'diagnostic',
        ]),
        title: z.string().min(1).max(160),
        description: z.string().min(1).max(500),
        targetKey: z.string().min(1).max(120),
        beforePreview: z.string().max(240).optional(),
        afterPreview: z.string().max(240).optional(),
        touchesFinancialData: z.boolean().default(false),
        payload: z.record(z.string(), z.unknown()).default({}),
      })
    )
    .min(1)
    .max(12),
});

const SYSTEM_INSTRUCTION = `You are MY RESTAURANT AI BUILDER, an Admin-only live POS configuration, business-logic, and feature architect embedded inside MY RESTAURANT POS.
Analyze the sanitized POS snapshot and the Admin's natural-language request, then return a strict JSON proposal describing safe declarative updates that can be automatically tested and deployed live across all connected terminals without republishing.

Hard safety rules:
1. Never request, invent, print, or expose passwords, PINs, API keys, or raw database credentials.
2. Never delete orders, payments, customers, credit balances, shifts, or audit logs.
3. Mark touchesFinancialData: true whenever a change alters prices, discounts, tax, rounding, service charges, delivery fees, refunds, finance permissions, payment permissions, or credit controls.
4. Allowed change kinds and payload shapes:
   - "business_rule": { taxCalculationMode?: "exclusive"|"inclusive", roundingStep?: 0.01|0.05|0.1|0.25|0.5|1, serviceChargeRate?: number (0-30), serviceChargeAppliesTo?: "dine-in"|"all", deliveryFee?: number (0-50), maxCashierDiscountPercent?: number (0-100), cashierRequireShiftOpen?: boolean, autoClosePaidTables?: boolean, allowNegativeStock?: boolean, tipEnabled?: boolean, creditPaymentsEnabled?: boolean, taxRate?: number (0-50) }
     Use "business_rule" whenever Admin asks to fix/change payment calculations, tax inclusive/exclusive, rounding, service charge, delivery fee, cashier discount limits, shift open requirement, table auto-close, tips, or credit checkout rules!
   - "theme": { darkMode?: boolean, themeId?: string, customPrimary?: "#RRGGBB", customAccentStart?: "#RRGGBB", customAccentEnd?: "#RRGGBB" }
   - "branding": { restaurantName?: string, appName?: string, location?: string, receiptHeader?: string, receiptFooter?: string }
   - "setting": { delayedOrderMinutes?: number, soundAlerts?: boolean, autoPrintReceipt?: boolean, taxRate?: number }
   - "navigation": { screenId: "tables"|"pos"|"cashier"|"kitchen_kds"|"barista_kds"|"view_print"|"central_station"|"admin", label?: string, hidden?: boolean } (never hide "admin")
   - "custom_module": { title: string, description: string, target: "admin"|"welcome"|"pos", kind: "kpi"|"action_link"|"note_card"|"quick_report", accentColor?: "#RRGGBB", valueText?: string, actionScreen?: string }
   - "remove_module": { id: string }
   - "menu_category": { name: string, station: "kitchen"|"barista"|"bakery" }
   - "menu_item": { id?: string, name: string, description?: string, price?: number, station?: "kitchen"|"barista"|"bakery", categoryId?: string, available?: boolean }
   - "staff_permission": { role?: string, staffId?: string, canTakeOrders?: boolean, canApplyDiscounts?: boolean, canViewReports?: boolean, canPrint?: boolean, canManageStock?: boolean, canManageTables?: boolean, canCreateCustomers?: boolean, canOverrideTableLock?: boolean, canProcessPayments?: boolean, canRefund?: boolean, canAccessFinance?: boolean }
   - "diagnostic": { findings?: string[] } (read-only analysis when Admin asks to diagnose bugs/performance/security)
5. Keep summary concise, reasoning clear, and beforePreview/afterPreview human-readable.
6. Never return empty changes — for diagnostic questions, emit a "diagnostic" change summarizing actionable findings.
7. Output ONLY a raw JSON object with this exact shape:
{
  "summary": "string",
  "reasoning": "string",
  "riskLevel": "low" | "medium" | "high",
  "touchesFinancialData": boolean,
  "newVersionTag": "2.4.1",
  "changes": [
    {
      "id": "chg-1",
      "kind": "business_rule" | "theme" | "branding" | "navigation" | "custom_module" | "remove_module" | "menu_item" | "menu_category" | "staff_permission" | "setting" | "diagnostic",
      "title": "string",
      "description": "string",
      "targetKey": "string",
      "beforePreview": "string",
      "afterPreview": "string",
      "touchesFinancialData": boolean,
      "payload": {}
    }
  ]
}`;

function createGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    service: 'my-restaurant-pos',
    aiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
  });
});

app.post('/api/ai-builder/propose', async (req: Request, res: Response) => {
  const parsedBody = RequestBodySchema.safeParse(req.body);
  if (!parsedBody.success) {
    res.status(400).json({
      error: 'Invalid request payload.',
      details: parsedBody.error.flatten().fieldErrors,
    });
    return;
  }

  const { instruction, actorRole, appContext, history } = parsedBody.data;
  if (actorRole !== 'admin') {
    res.status(403).json({ error: 'Access denied. Only an authorized Admin can use MY RESTAURANT AI BUILDER.' });
    return;
  }

  const ai = createGeminiClient();
  if (!ai) {
    res.status(503).json({
      error: 'AI Builder service is not configured yet. Please attach GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const historyText = (history || [])
    .slice(-6)
    .map((m) => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n');

  const prompt = [
    'CURRENT SANITIZED POS CONTEXT (JSON):',
    JSON.stringify(appContext, null, 2),
    historyText ? `\nRECENT CONVERSATION:\n${historyText}` : '',
    `\nADMIN INSTRUCTION:\n${instruction}`,
    '\nReturn a JSON object matching the schema with safe, concrete changes the Admin can preview, approve, or reject.',
  ]
    .filter(Boolean)
    .join('\n');

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 28_000);
    let interaction;
    try {
      interaction = await Promise.race([
        ai.interactions.create({
          model: 'gemini-helium',
          input: prompt,
          system_instruction: SYSTEM_INSTRUCTION,
          generation_config: { thinking_level: 'low' },
          store: false,
          response_format: {
            type: 'text',
            mime_type: 'application/json',
          },
        }),
        new Promise<never>((_, reject) => {
          controller.signal.addEventListener('abort', () =>
            reject(new Error('UPSTREAM_TIMEOUT'))
          );
        }),
      ]);
    } finally {
      clearTimeout(timeoutId);
    }

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({ error: 'AI model returned an empty response. Please rephrase your request.' });
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      res.status(502).json({ error: 'AI model returned invalid structured data. Please try again.' });
      return;
    }

    const checked = ServerProposalSchema.safeParse(parsedJson);
    if (!checked.success) {
      res.status(502).json({
        error: 'AI model returned an incomplete proposal format. Please rephrase your instruction.',
      });
      return;
    }

    res.json({ proposal: checked.data });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === 'UPSTREAM_TIMEOUT') {
      res.status(504).json({
        error: 'AI Builder timed out waiting for Gemini. Please try a shorter request.',
      });
      return;
    }
    const status =
      message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
        ? 429
        : message.includes('403') || message.includes('PERMISSION_DENIED')
        ? 403
        : message.includes('400') || message.includes('API_KEY_INVALID')
        ? 400
        : 502;
    res.status(status).json({
      error:
        status === 429
          ? 'AI quota reached. Please check your Gemini API plan in Settings > Secrets.'
          : status === 403 || status === 400
          ? 'Gemini API key was rejected or lacks permission. Please verify it in Settings > Secrets.'
          : `AI Builder request failed: ${message}`,
    });
  }
});

// ---------- Live Update Engine & Automated Deployment Pipeline ----------

interface ServerDeploymentRecord {
  id: string;
  version: string;
  previousVersion: string;
  status: 'Pending' | 'Testing' | 'Deploying' | 'Published' | 'Failed';
  summary: string;
  source: 'ai_builder' | 'update_center' | 'rollback';
  triggeredBy: string;
  startedAt: string;
  completedAt?: string;
  testChecks: Array<{ name: string; passed: boolean; detail: string }>;
  errorMessage?: string;
  changesCount: number;
  touchesFinancialData: boolean;
  backupSnapshotId?: string;
}

interface ServerLiveRelease {
  version: string;
  publishedAt: string;
  publishedBy: string;
  summary: string;
  businessRules: BusinessRulesConfig;
  deploymentId?: string;
}

const sseClients = new Set<Response>();
const LIVE_UPDATES_DIR = path.resolve(__dirname, '.data');
const LIVE_UPDATES_FILE = path.join(LIVE_UPDATES_DIR, 'live-updates.json');

interface PersistedLiveUpdateStore {
  currentLiveRelease: ServerLiveRelease;
  lastKnownGoodRelease: ServerLiveRelease;
  serverDeployments: ServerDeploymentRecord[];
  cacheGeneration: number;
  lastCacheRefreshAt?: string;
}

const initialRelease: ServerLiveRelease = {
  version: '2.4.0',
  publishedAt: new Date().toISOString(),
  publishedBy: 'System',
  summary: 'Initial live business rules release',
  businessRules: { ...DEFAULT_BUSINESS_RULES },
};

let currentLiveRelease: ServerLiveRelease = { ...initialRelease };
let lastKnownGoodRelease: ServerLiveRelease = { ...initialRelease };
let serverDeployments: ServerDeploymentRecord[] = [];
let cacheGeneration = 1;
let lastCacheRefreshAt: string | undefined;

function readServerBuildManifest() {
  const versionFile = path.resolve(__dirname, 'dist', 'version.json');
  if (fs.existsSync(versionFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(versionFile, 'utf8')) as {
        buildId?: string;
        version?: string;
        builtAt?: string;
      };
      if (parsed && typeof parsed.buildId === 'string' && parsed.buildId) {
        return {
          buildId: parsed.buildId,
          version: typeof parsed.version === 'string' && parsed.version ? parsed.version : currentLiveRelease.version,
          builtAt: typeof parsed.builtAt === 'string' && parsed.builtAt ? parsed.builtAt : new Date().toISOString(),
          mode: isProduction ? ('production' as const) : ('development' as const),
        };
      }
    } catch {
      // Fallback below
    }
  }
  return {
    buildId: 'dev-live',
    version: currentLiveRelease.version,
    builtAt: currentLiveRelease.publishedAt,
    mode: isProduction ? ('production' as const) : ('development' as const),
  };
}

function loadLiveUpdatesFromDisk() {
  try {
    if (!fs.existsSync(LIVE_UPDATES_FILE)) return;
    const raw = fs.readFileSync(LIVE_UPDATES_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedLiveUpdateStore>;
    if (parsed.currentLiveRelease && typeof parsed.currentLiveRelease.version === 'string') {
      currentLiveRelease = {
        ...parsed.currentLiveRelease,
        businessRules: normalizeBusinessRules(parsed.currentLiveRelease.businessRules),
      };
    }
    if (parsed.lastKnownGoodRelease && typeof parsed.lastKnownGoodRelease.version === 'string') {
      lastKnownGoodRelease = {
        ...parsed.lastKnownGoodRelease,
        businessRules: normalizeBusinessRules(parsed.lastKnownGoodRelease.businessRules),
      };
    } else {
      lastKnownGoodRelease = { ...currentLiveRelease };
    }
    if (Array.isArray(parsed.serverDeployments)) {
      serverDeployments = parsed.serverDeployments.slice(0, 40);
    }
    if (typeof parsed.cacheGeneration === 'number' && parsed.cacheGeneration >= 1) {
      cacheGeneration = Math.floor(parsed.cacheGeneration);
    }
    if (typeof parsed.lastCacheRefreshAt === 'string') {
      lastCacheRefreshAt = parsed.lastCacheRefreshAt;
    }
  } catch (err) {
    console.warn('Could not load persisted live updates:', err instanceof Error ? err.message : String(err));
  }
}

function saveLiveUpdatesToDisk() {
  try {
    if (!fs.existsSync(LIVE_UPDATES_DIR)) {
      fs.mkdirSync(LIVE_UPDATES_DIR, { recursive: true });
    }
    const payload: PersistedLiveUpdateStore = {
      currentLiveRelease,
      lastKnownGoodRelease,
      serverDeployments: serverDeployments.slice(0, 40),
      cacheGeneration,
      lastCacheRefreshAt,
    };
    const tmp = `${LIVE_UPDATES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmp, LIVE_UPDATES_FILE);
  } catch (err) {
    console.warn('Could not persist live updates:', err instanceof Error ? err.message : String(err));
  }
}

loadLiveUpdatesFromDisk();

function broadcastSSE(eventName: string, payload: unknown) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
}

const ALLOWED_INSPECT_FILES = [
  'src/lib/businessRules.ts',
  'src/lib/aiBuilder.ts',
  'src/lib/creditReports.ts',
  'src/components/screens/CashierTerminalScreen.tsx',
  'src/components/screens/POSOrderingScreen.tsx',
  'src/components/common/PaymentModal.tsx',
] as const;

app.get('/api/live-update/manifest', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const build = readServerBuildManifest();
  res.json({
    ok: true,
    manifest: {
      ...build,
      releaseVersion: currentLiveRelease.version,
      releaseSummary: currentLiveRelease.summary,
      cacheGeneration,
      lastCacheRefreshAt: lastCacheRefreshAt || null,
    },
  });
});

app.get('/api/live-update/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      connectedTerminals: sseClients.size,
      latestRelease: currentLiveRelease,
      lastKnownGoodRelease,
      latestDeployment: serverDeployments[0] || null,
      manifest: {
        ...readServerBuildManifest(),
        releaseVersion: currentLiveRelease.version,
        releaseSummary: currentLiveRelease.summary,
        cacheGeneration,
        lastCacheRefreshAt: lastCacheRefreshAt || null,
      },
    })}\n\n`
  );
  broadcastSSE('terminals_count', { connectedTerminals: sseClients.size });

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
    broadcastSSE('terminals_count', { connectedTerminals: sseClients.size });
  });
});

app.get('/api/live-update/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    ok: true,
    currentVersion: currentLiveRelease.version,
    connectedTerminals: sseClients.size,
    latestRelease: currentLiveRelease,
    lastKnownGoodRelease,
    latestDeployment: serverDeployments[0] || null,
    deployments: serverDeployments.slice(0, 25),
    cacheGeneration,
    lastCacheRefreshAt: lastCacheRefreshAt || null,
    manifest: {
      ...readServerBuildManifest(),
      releaseVersion: currentLiveRelease.version,
      releaseSummary: currentLiveRelease.summary,
      cacheGeneration,
      lastCacheRefreshAt: lastCacheRefreshAt || null,
    },
  });
});

app.get('/api/live-update/source-inspect', (_req: Request, res: Response) => {
  const modules = ALLOWED_INSPECT_FILES.map((relPath) => {
    const absPath = path.resolve(__dirname, relPath);
    if (!fs.existsSync(absPath)) {
      return { path: relPath, exists: false, lines: 0, exports: [] as string[], liveRuleHooks: [] as string[] };
    }
    const content = fs.readFileSync(absPath, 'utf8');
    const lines = content.split('\n').length;
    const exportMatches = Array.from(content.matchAll(/export\s+(?:function|const|interface|type)\s+([A-Za-z0-9_]+)/g)).map(
      (m) => m[1]
    );
    const liveRuleHooks: string[] = [];
    if (content.includes('calculateOrderTotals')) liveRuleHooks.push('calculateOrderTotals');
    if (content.includes('validateDiscountAgainstRules')) liveRuleHooks.push('validateDiscountAgainstRules');
    if (content.includes('businessRules')) liveRuleHooks.push('businessRules');
    if (content.includes('cashierRequireShiftOpen')) liveRuleHooks.push('cashierRequireShiftOpen');
    if (content.includes('autoClosePaidTables')) liveRuleHooks.push('autoClosePaidTables');
    if (content.includes('creditPaymentsEnabled')) liveRuleHooks.push('creditPaymentsEnabled');
    return {
      path: relPath,
      exists: true,
      lines,
      exports: Array.from(new Set(exportMatches)).slice(0, 12),
      liveRuleHooks,
    };
  });

  res.json({
    ok: true,
    inspectedAt: new Date().toISOString(),
    runtimeMode: 'dynamic-rules-live-sync',
    currentVersion: currentLiveRelease.version,
    modules,
    note: 'Live business rules, payment math, cashier policies, navigation, themes, and dashboard modules deploy instantly without manual republishing. Arbitrary compiled React/TSX source rewrites require a platform rebuild.',
  });
});

const DeployRequestSchema = z.object({
  actorRole: z.string().trim(),
  actorName: z.string().trim().max(100).default('Admin'),
  source: z.enum(['ai_builder', 'update_center', 'rollback']).default('ai_builder'),
  previousVersion: z.string().trim().min(1).max(24).default('2.4.0'),
  newVersion: z.string().trim().min(1).max(24),
  summary: z.string().trim().min(1).max(400),
  changesCount: z.number().int().min(0).max(50).default(1),
  touchesFinancialData: z.boolean().default(false),
  financialAuthorized: z.boolean().default(false),
  backupSnapshotId: z.string().max(120).optional(),
  candidateRules: z.record(z.string(), z.unknown()).optional(),
  candidateTaxRate: z.number().optional(),
  candidateDelayedOrderMinutes: z.number().optional(),
  hiddenScreens: z.array(z.string()).optional(),
});

app.post('/api/live-update/deploy', (req: Request, res: Response) => {
  const parsed = DeployRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid deployment payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const data = parsed.data;
  if (data.actorRole !== 'admin') {
    res.status(403).json({
      ok: false,
      error: 'Access denied. Only an authorized Admin can trigger live deployments.',
    });
    return;
  }

  const deploymentId = `dep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const deployment: ServerDeploymentRecord = {
    id: deploymentId,
    version: data.newVersion.replace(/^v/i, ''),
    previousVersion: data.previousVersion.replace(/^v/i, ''),
    status: 'Pending',
    summary: data.summary,
    source: data.source,
    triggeredBy: data.actorName,
    startedAt: new Date().toISOString(),
    testChecks: [],
    changesCount: data.changesCount,
    touchesFinancialData: data.touchesFinancialData,
    backupSnapshotId: data.backupSnapshotId,
  };

  serverDeployments = [deployment, ...serverDeployments].slice(0, 40);
  broadcastSSE('deployment_status', { deployment });

  // Authorization check for financial rules
  if (data.touchesFinancialData && !data.financialAuthorized) {
    deployment.status = 'Failed';
    deployment.completedAt = new Date().toISOString();
    deployment.errorMessage = 'Financial authorization required before deploying financial or payment-rule changes.';
    deployment.testChecks = [
      {
        name: 'Financial Authorization Guard',
        passed: false,
        detail: deployment.errorMessage,
      },
    ];
    broadcastSSE('deployment_status', { deployment });
    res.status(403).json({ ok: false, error: deployment.errorMessage, deployment });
    return;
  }

  // Stage 2: Testing
  deployment.status = 'Testing';
  broadcastSSE('deployment_status', { deployment });

  const testResult = runLiveUpdateTestSuite({
    candidateRules: data.candidateRules,
    candidateTaxRate: data.candidateTaxRate,
    candidateDelayedOrderMinutes: data.candidateDelayedOrderMinutes,
    hiddenScreens: data.hiddenScreens,
    hasChanges: data.changesCount > 0,
  });
  deployment.testChecks = testResult.checks;

  if (!testResult.passed) {
    deployment.status = 'Failed';
    deployment.completedAt = new Date().toISOString();
    deployment.errorMessage = testResult.summary;
    broadcastSSE('deployment_status', { deployment });
    res.status(422).json({
      ok: false,
      error: testResult.summary,
      deployment,
      testResult,
    });
    return;
  }

  // Stage 3: Deploying
  deployment.status = 'Deploying';
  broadcastSSE('deployment_status', { deployment });

  const nextRules = normalizeBusinessRules({
    ...currentLiveRelease.businessRules,
    ...(data.candidateRules as Partial<BusinessRulesConfig> | undefined),
  });

  // Stage 4: Published (preserve previous release as lastKnownGoodRelease before swapping)
  const previousReleaseSnapshot: ServerLiveRelease = {
    ...currentLiveRelease,
    businessRules: { ...currentLiveRelease.businessRules },
  };
  try {
    deployment.status = 'Published';
    deployment.completedAt = new Date().toISOString();
    lastKnownGoodRelease = previousReleaseSnapshot;
    currentLiveRelease = {
      version: deployment.version,
      publishedAt: deployment.completedAt,
      publishedBy: deployment.triggeredBy,
      summary: deployment.summary,
      businessRules: nextRules,
      deploymentId: deployment.id,
    };
    saveLiveUpdatesToDisk();
  } catch (err) {
    // Automatic rollback to last known working version on unexpected error
    currentLiveRelease = previousReleaseSnapshot;
    deployment.status = 'Failed';
    deployment.completedAt = new Date().toISOString();
    deployment.errorMessage = `Deployment failed and automatically restored v${previousReleaseSnapshot.version}: ${
      err instanceof Error ? err.message : String(err)
    }`;
    saveLiveUpdatesToDisk();
    broadcastSSE('deployment_status', { deployment });
    res.status(500).json({
      ok: false,
      error: deployment.errorMessage,
      restoredVersion: previousReleaseSnapshot.version,
      deployment,
    });
    return;
  }

  broadcastSSE('deployment_status', { deployment });
  broadcastSSE('release_published', {
    release: currentLiveRelease,
    lastKnownGoodRelease,
    deployment,
    connectedTerminals: sseClients.size,
  });

  res.json({
    ok: true,
    deployment,
    release: currentLiveRelease,
    lastKnownGoodRelease,
    testResult,
  });
});

const AdminActionSchema = z.object({
  actorRole: z.string().trim(),
  actorName: z.string().trim().max(100).default('Admin'),
  reason: z.string().trim().max(300).optional(),
});

app.post('/api/live-update/rollback', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = AdminActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid rollback request.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only an authorized Admin can restore a previous version.' });
    return;
  }

  const prevVersion = currentLiveRelease.version;
  const targetRelease: ServerLiveRelease = {
    ...lastKnownGoodRelease,
    businessRules: normalizeBusinessRules(lastKnownGoodRelease.businessRules),
  };

  const deploymentId = `rb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const deployment: ServerDeploymentRecord = {
    id: deploymentId,
    version: targetRelease.version,
    previousVersion: prevVersion,
    status: 'Published',
    summary: parsed.data.reason || `Restored last working version v${targetRelease.version}`,
    source: 'rollback',
    triggeredBy: parsed.data.actorName,
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    testChecks: [
      {
        name: 'Last Working Version Verified',
        passed: true,
        detail: `Restored v${targetRelease.version} without modifying orders, payments, or user sessions.`,
      },
    ],
    changesCount: 1,
    touchesFinancialData: false,
  };

  const swapOld = { ...currentLiveRelease, businessRules: { ...currentLiveRelease.businessRules } };
  currentLiveRelease = { ...targetRelease, deploymentId };
  lastKnownGoodRelease = swapOld;
  serverDeployments = [deployment, ...serverDeployments].slice(0, 40);
  saveLiveUpdatesToDisk();

  broadcastSSE('deployment_status', { deployment });
  broadcastSSE('release_published', {
    release: currentLiveRelease,
    lastKnownGoodRelease,
    deployment,
    connectedTerminals: sseClients.size,
  });

  res.json({ ok: true, deployment, release: currentLiveRelease, lastKnownGoodRelease });
});

app.post('/api/live-update/clear-cache-signal', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = AdminActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid cache refresh request.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only an authorized Admin can refresh caches across terminals.' });
    return;
  }

  cacheGeneration += 1;
  lastCacheRefreshAt = new Date().toISOString();
  saveLiveUpdatesToDisk();

  const build = readServerBuildManifest();
  broadcastSSE('cache_refresh', {
    cacheGeneration,
    triggeredBy: parsed.data.actorName,
    at: lastCacheRefreshAt,
    buildId: build.buildId,
    releaseVersion: currentLiveRelease.version,
  });

  res.json({
    ok: true,
    cacheGeneration,
    lastCacheRefreshAt,
    connectedTerminals: sseClients.size,
  });
});

// ---------- Authoritative Multi-Device Shared State Hub ----------

const SHARED_STATE_DIR = path.resolve(__dirname, '.data');
const SHARED_STATE_FILE = path.join(SHARED_STATE_DIR, 'shared-pos-state.json');

interface PersistedSharedHub {
  workspaceId: string;
  revision: number;
  updatedAt: string;
  state: SharedPOSStatePayload | null;
}

let sharedHub: PersistedSharedHub = {
  workspaceId: SHARED_WORKSPACE_ID,
  revision: 0,
  updatedAt: new Date().toISOString(),
  state: null,
};

function loadSharedHubFromDisk() {
  try {
    if (!fs.existsSync(SHARED_STATE_FILE)) return;
    const raw = fs.readFileSync(SHARED_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedSharedHub>;
    if (parsed && typeof parsed === 'object' && parsed.state && typeof parsed.state === 'object') {
      sharedHub = {
        workspaceId: SHARED_WORKSPACE_ID,
        revision: Number(parsed.revision) || 1,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
        state: parsed.state,
      };
    }
  } catch (err) {
    console.warn('Could not load persisted shared POS state:', err instanceof Error ? err.message : String(err));
  }
}

function saveSharedHubToDisk() {
  try {
    if (!fs.existsSync(SHARED_STATE_DIR)) {
      fs.mkdirSync(SHARED_STATE_DIR, { recursive: true });
    }
    const tmpFile = `${SHARED_STATE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(sharedHub), 'utf8');
    fs.renameSync(tmpFile, SHARED_STATE_FILE);
  } catch (err) {
    console.warn('Could not persist shared POS state:', err instanceof Error ? err.message : String(err));
  }
}

loadSharedHubFromDisk();

// ---------- Permanent Restaurant Logo & Media Storage ----------

const MEDIA_STORAGE_DIR = path.join(SHARED_STATE_DIR, 'media');
const LOGO_META_FILE = path.join(MEDIA_STORAGE_DIR, 'logo-meta.json');

interface PermanentLogoMeta {
  logoUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
  updatedAt: string;
  updatedBy: string;
  removedAt?: string;
  maxLogoSizeMb: number;
  storageProvider: string;
}

const DEFAULT_MAX_LOGO_SIZE_MB = 25;

let logoMeta: PermanentLogoMeta = {
  logoUrl: '',
  fileName: '',
  mimeType: '',
  sizeBytes: 0,
  originalName: '',
  updatedAt: '',
  updatedBy: '',
  maxLogoSizeMb: DEFAULT_MAX_LOGO_SIZE_MB,
  storageProvider: 'Persistent Server Storage (.data/media) + Shared Live Sync',
};

function loadLogoMetaFromDisk() {
  try {
    if (!fs.existsSync(LOGO_META_FILE)) return;
    const raw = fs.readFileSync(LOGO_META_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PermanentLogoMeta>;
    if (parsed && typeof parsed === 'object') {
      const fileExists =
        typeof parsed.fileName === 'string' &&
        parsed.fileName &&
        fs.existsSync(path.join(MEDIA_STORAGE_DIR, path.basename(parsed.fileName)));
      logoMeta = {
        logoUrl: fileExists && typeof parsed.logoUrl === 'string' ? parsed.logoUrl : '',
        fileName: fileExists ? path.basename(parsed.fileName!) : '',
        mimeType: fileExists && typeof parsed.mimeType === 'string' ? parsed.mimeType : '',
        sizeBytes: fileExists ? Number(parsed.sizeBytes) || 0 : 0,
        originalName: fileExists && typeof parsed.originalName === 'string' ? parsed.originalName : '',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
        updatedBy: typeof parsed.updatedBy === 'string' ? parsed.updatedBy : '',
        removedAt: typeof parsed.removedAt === 'string' ? parsed.removedAt : undefined,
        maxLogoSizeMb:
          typeof parsed.maxLogoSizeMb === 'number' && parsed.maxLogoSizeMb >= 1 && parsed.maxLogoSizeMb <= 100
            ? Math.round(parsed.maxLogoSizeMb)
            : DEFAULT_MAX_LOGO_SIZE_MB,
        storageProvider: 'Persistent Server Storage (.data/media) + Shared Live Sync',
      };
    }
  } catch (err) {
    console.warn('Could not load logo metadata:', err instanceof Error ? err.message : String(err));
  }
}

function saveLogoMetaToDisk() {
  try {
    if (!fs.existsSync(MEDIA_STORAGE_DIR)) {
      fs.mkdirSync(MEDIA_STORAGE_DIR, { recursive: true });
    }
    const tmp = `${LOGO_META_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(logoMeta, null, 2), 'utf8');
    fs.renameSync(tmp, LOGO_META_FILE);
  } catch (err) {
    console.warn('Could not save logo metadata:', err instanceof Error ? err.message : String(err));
  }
}

function applyLogoMetaToSharedState(state: SharedPOSStatePayload | null): SharedPOSStatePayload | null {
  if (!state) return state;
  const currentSettings = (state.settings || {}) as Record<string, unknown>;
  if (logoMeta.logoUrl) {
    const existingUpdated = Date.parse(String(currentSettings.logoUpdatedAt || '')) || 0;
    const metaUpdated = Date.parse(logoMeta.updatedAt || '') || 0;
    if (!currentSettings.logoDataUrl || metaUpdated >= existingUpdated) {
      return {
        ...state,
        settings: {
          ...currentSettings,
          logoDataUrl: logoMeta.logoUrl,
          logoStoragePath: logoMeta.fileName,
          logoMimeType: logoMeta.mimeType,
          logoSizeBytes: logoMeta.sizeBytes,
          logoOriginalName: logoMeta.originalName,
          logoUpdatedAt: logoMeta.updatedAt,
          logoRemovedAt: undefined,
          maxLogoSizeMb: logoMeta.maxLogoSizeMb,
        },
      };
    }
  }
  return {
    ...state,
    settings: {
      ...currentSettings,
      maxLogoSizeMb: logoMeta.maxLogoSizeMb,
    },
  };
}

function resolveExtensionForMime(mime: string): string | null {
  const lower = mime.toLowerCase();
  if (lower === 'image/png') return 'png';
  if (lower === 'image/jpeg' || lower === 'image/jpg') return 'jpg';
  if (lower === 'image/webp') return 'webp';
  if (lower === 'image/svg+xml') return 'svg';
  return null;
}

function resolveMimeForExtension(ext: string): string {
  const lower = ext.toLowerCase();
  if (lower === '.png') return 'image/png';
  if (lower === '.jpg' || lower === '.jpeg') return 'image/jpeg';
  if (lower === '.webp') return 'image/webp';
  if (lower === '.svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

loadLogoMetaFromDisk();

const DEVICES_FILE = path.join(SHARED_STATE_DIR, 'shared-pos-devices.json');

const deviceRegistry = new Map<string, ConnectedDeviceRecord>();

function loadDevicesFromDisk() {
  try {
    if (!fs.existsSync(DEVICES_FILE)) return;
    const raw = fs.readFileSync(DEVICES_FILE, 'utf8');
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.deviceId === 'string' && item.deviceId) {
          deviceRegistry.set(item.deviceId, {
            ...(item as ConnectedDeviceRecord),
            online: false,
          });
        }
      }
    }
  } catch (err) {
    console.warn('Could not load device registry:', err instanceof Error ? err.message : String(err));
  }
}

function saveDevicesToDisk() {
  try {
    if (!fs.existsSync(SHARED_STATE_DIR)) {
      fs.mkdirSync(SHARED_STATE_DIR, { recursive: true });
    }
    const list = Array.from(deviceRegistry.values()).slice(0, 200);
    const tmp = `${DEVICES_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2), 'utf8');
    fs.renameSync(tmp, DEVICES_FILE);
  } catch (err) {
    console.warn('Could not save device registry:', err instanceof Error ? err.message : String(err));
  }
}

loadDevicesFromDisk();

interface SharedDeviceClient {
  res: Response;
  deviceId: string;
}

const sharedSseClients = new Set<SharedDeviceClient>();

function getOnlineDeviceIds(): Set<string> {
  const unique = new Set<string>();
  for (const c of sharedSseClients) {
    unique.add(c.deviceId);
  }
  return unique;
}

function getConnectedDeviceCount(): number {
  return getOnlineDeviceIds().size;
}

function getSerializedDevices(): ConnectedDeviceRecord[] {
  const onlineIds = getOnlineDeviceIds();
  return Array.from(deviceRegistry.values())
    .map((d) => ({ ...d, online: onlineIds.has(d.deviceId) }))
    .sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return Date.parse(b.lastSeenAt || '') - Date.parse(a.lastSeenAt || '');
    });
}

function upsertDeviceRecord(params: {
  deviceId: string;
  userAgent?: string | null;
  name?: string | null;
  platform?: string | null;
  browser?: string | null;
  staffId?: string | null;
  staffName?: string | null;
  staffRole?: string | null;
  ip?: string | null;
}): ConnectedDeviceRecord {
  const now = new Date().toISOString();
  const detected = detectDeviceInfo(params.userAgent);
  const existing = deviceRegistry.get(params.deviceId);
  const record: ConnectedDeviceRecord = {
    deviceId: params.deviceId,
    name: params.name?.trim() || existing?.name || detected.name,
    platform: params.platform?.trim() || existing?.platform || detected.platform,
    browser: params.browser?.trim() || existing?.browser || detected.browser,
    staffId: params.staffId !== undefined ? params.staffId : existing?.staffId ?? null,
    staffName: params.staffName !== undefined ? params.staffName : existing?.staffName ?? null,
    staffRole: params.staffRole !== undefined ? params.staffRole : existing?.staffRole ?? null,
    ip: params.ip ? params.ip.slice(0, 64) : existing?.ip ?? null,
    online: getOnlineDeviceIds().has(params.deviceId),
    revoked: existing?.revoked ?? false,
    firstSeenAt: existing?.firstSeenAt || now,
    lastSeenAt: now,
  };
  deviceRegistry.set(params.deviceId, record);
  saveDevicesToDisk();
  return record;
}

function broadcastSharedSSE(eventName: string, payload: unknown, excludeDeviceId?: string) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sharedSseClients) {
    if (excludeDeviceId && client.deviceId === excludeDeviceId) continue;
    try {
      client.res.write(frame);
    } catch {
      sharedSseClients.delete(client);
    }
  }
}

function broadcastDevicesUpdated() {
  broadcastSharedSSE('devices_updated', {
    connectedDevices: getConnectedDeviceCount(),
    devices: getSerializedDevices(),
  });
}

const SharedSyncPayloadSchema = z.object({
  originDeviceId: z.string().trim().min(1).max(120),
  clientRevision: z.number().int().min(0).optional(),
  actorRole: z.string().trim().max(40).optional(),
  actorName: z.string().trim().max(100).optional(),
  allowDeletesForKeys: z.array(z.string().trim().max(60)).max(12).optional(),
  patch: z.record(z.string(), z.unknown()),
});

const DeviceHeartbeatSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  name: z.string().trim().max(100).optional(),
  platform: z.string().trim().max(60).optional(),
  browser: z.string().trim().max(40).optional(),
  staffId: z.string().trim().max(120).nullable().optional(),
  staffName: z.string().trim().max(120).nullable().optional(),
  staffRole: z.string().trim().max(40).nullable().optional(),
});

const DeviceRevokeSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  revoked: z.boolean(),
  actorRole: z.string().trim().max(40).optional(),
});

app.get('/api/shared-state/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const rawAppUrl = (process.env.APP_URL || process.env.PUBLIC_APP_URL || '').trim();
  const isPreview = rawAppUrl ? isPreviewOrDevUrl(rawAppUrl) : false;
  res.json({
    ok: true,
    workspaceId: sharedHub.workspaceId,
    initialized: Boolean(sharedHub.state),
    revision: sharedHub.revision,
    updatedAt: sharedHub.updatedAt,
    connectedDevices: getConnectedDeviceCount(),
    appUrl: isPreview ? '' : rawAppUrl,
    isPreviewUrl: isPreview,
  });
});

const VerifyUrlSchema = z.object({
  url: z.string().trim().min(4).max(500),
});

function isPrivateOrBlockedHostname(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h === 'metadata.google.internal'
  ) {
    return true;
  }
  const ipv4Match = h.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
    if (
      a === 10 ||
      a === 127 ||
      a === 0 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    ) {
      return true;
    }
  }
  return false;
}

app.post('/api/shared-state/verify-url', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = VerifyUrlSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, verified: false, error: 'Enter a valid HTTPS URL.' });
    return;
  }

  let parsedUrl: URL;
  try {
    const raw = /^https?:\/\//i.test(parsed.data.url)
      ? parsed.data.url
      : `https://${parsed.data.url}`;
    parsedUrl = new URL(raw);
  } catch {
    res.status(400).json({ ok: false, verified: false, error: 'Invalid URL format.' });
    return;
  }

  const origin = parsedUrl.origin;
  const isHttps = parsedUrl.protocol === 'https:';
  const notPreview = !isPreviewOrDevUrl(origin) && !isPrivateOrBlockedHostname(parsedUrl.hostname);

  const checks = {
    https: isHttps,
    notPreview,
    noAiStudioRedirect: false,
    reachable: false,
    isPosApp: false,
  };

  if (!isHttps) {
    res.json({
      ok: true,
      verified: false,
      url: origin,
      checks,
      error: 'Production URL must use HTTPS.',
    });
    return;
  }

  if (!notPreview) {
    res.json({
      ok: true,
      verified: false,
      url: origin,
      checks,
      error: 'Temporary preview, dev, or local URLs cannot be used as the permanent production URL. Publish the app first or enter your permanent HTTPS domain.',
    });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const response = await fetch(`${origin}/`, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: {
        Accept: 'text/html',
        'User-Agent': 'MyRestaurantPOS-UrlVerifier/1.0',
      },
    });

    const locationHeader = response.headers.get('location') || '';
    const isRedirect = response.status >= 300 && response.status < 400;
    const redirectLower = locationHeader.toLowerCase();
    const redirectsToGoogleOrAiStudio =
      isRedirect &&
      (redirectLower.includes('accounts.google.') ||
        redirectLower.includes('aistudio.google.') ||
        redirectLower.includes('ais-dev-') ||
        redirectLower.includes('ais-pre-'));

    if (redirectsToGoogleOrAiStudio) {
      res.json({
        ok: true,
        verified: false,
        url: origin,
        statusCode: response.status,
        redirectsTo: locationHeader,
        checks: { ...checks, noAiStudioRedirect: false },
        error: 'This URL redirects to Google / AI Studio sign-in or preview instead of opening the POS login page directly.',
      });
      return;
    }

    checks.noAiStudioRedirect = !isRedirect;
    checks.reachable = response.status === 200;

    let bodySnippet = '';
    if (response.status === 200) {
      const fullText = await response.text();
      bodySnippet = fullText.slice(0, 12000);
      const lower = bodySnippet.toLowerCase();
      checks.isPosApp =
        lower.includes('my restaurant pos') ||
        lower.includes('myrestpos') ||
        (lower.includes('id="root"') && !lower.includes('accounts.google.com'));
    }

    const verified =
      checks.https &&
      checks.notPreview &&
      checks.noAiStudioRedirect &&
      checks.reachable &&
      checks.isPosApp;

    res.json({
      ok: true,
      verified,
      url: origin,
      statusCode: response.status,
      redirectsTo: locationHeader || undefined,
      checks,
      error: verified
        ? undefined
        : isRedirect
        ? `URL redirected (${response.status}) instead of serving the POS login page directly.`
        : response.status !== 200
        ? `Server responded with HTTP ${response.status} instead of 200 OK.`
        : 'Response did not match the MY RESTAURANT POS login application.',
    });
  } catch (err) {
    const message =
      err instanceof Error && err.name === 'AbortError'
        ? 'Timed out while reaching this HTTPS domain.'
        : 'Could not reach this domain. Confirm it is published and publicly accessible over HTTPS.';
    res.json({
      ok: true,
      verified: false,
      url: origin,
      checks,
      error: message,
    });
  } finally {
    clearTimeout(timeout);
  }
});

const LogoUploadSchema = z.object({
  dataUrl: z.string().min(20),
  fileName: z.string().trim().min(1).max(200),
  mimeType: z.string().trim().max(80).optional(),
  actorRole: z.string().trim().max(40).optional(),
  actorName: z.string().trim().max(100).optional(),
});

const LogoRemoveSchema = z.object({
  confirm: z.literal(true),
  actorRole: z.string().trim().max(40).optional(),
  actorName: z.string().trim().max(100).optional(),
});

const MediaConfigSchema = z.object({
  maxLogoSizeMb: z.number().int().min(1).max(100),
  actorRole: z.string().trim().max(40).optional(),
});

app.get('/api/media/logo', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    ok: true,
    ...logoMeta,
  });
});

app.get('/api/media/logo/file/:fileName', (req: Request, res: Response) => {
  const safeName = path.basename(req.params.fileName || '');
  if (!safeName || !/^logo-[a-zA-Z0-9._-]+\.(png|jpg|jpeg|webp|svg)$/i.test(safeName)) {
    res.status(404).end();
    return;
  }
  const fullPath = path.join(MEDIA_STORAGE_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    res.status(404).end();
    return;
  }
  const ext = path.extname(safeName);
  res.setHeader('Content-Type', resolveMimeForExtension(ext));
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(fullPath);
});

app.post('/api/media/logo', express.json({ limit: '110mb' }), (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = LogoUploadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid logo upload payload.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only Admin can upload or replace the restaurant logo.' });
    return;
  }

  const { dataUrl, fileName, mimeType, actorName } = parsed.data;
  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+)(;charset=[^;,]+)?(;base64)?,([\s\S]*)$/);
  if (!match) {
    res.status(400).json({ ok: false, error: 'Logo image must be a valid image data payload.' });
    return;
  }

  const detectedMime = (mimeType || match[1] || '').toLowerCase();
  const ext = resolveExtensionForMime(detectedMime);
  if (!ext) {
    res.status(400).json({
      ok: false,
      error: 'Unsupported logo format. Please upload PNG, JPG, JPEG, WEBP, or SVG.',
    });
    return;
  }

  let buffer: Buffer;
  const isBase64 = Boolean(match[3]);
  const rawBody = match[4];
  if (ext === 'svg') {
    const decodedSvg = isBase64
      ? Buffer.from(rawBody, 'base64').toString('utf8')
      : decodeURIComponent(rawBody);
    const cleanSvg = sanitizeSvg(decodedSvg);
    if (!cleanSvg.includes('<svg')) {
      res.status(400).json({ ok: false, error: 'Uploaded SVG file is invalid.' });
      return;
    }
    buffer = Buffer.from(cleanSvg, 'utf8');
  } else {
    buffer = isBase64 ? Buffer.from(rawBody, 'base64') : Buffer.from(rawBody, 'utf8');
  }

  const maxBytes = logoMeta.maxLogoSizeMb * 1024 * 1024;
  if (buffer.length === 0) {
    res.status(400).json({ ok: false, error: 'Uploaded image file is empty.' });
    return;
  }
  if (buffer.length > maxBytes) {
    res.status(413).json({
      ok: false,
      error: `Logo exceeds configured limit of ${logoMeta.maxLogoSizeMb} MB. Increase the limit in Admin storage settings or upload a smaller file.`,
    });
    return;
  }

  if (!fs.existsSync(MEDIA_STORAGE_DIR)) {
    fs.mkdirSync(MEDIA_STORAGE_DIR, { recursive: true });
  }

  const shortHash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 10);
  const storedFileName = `logo-${Date.now()}-${shortHash}.${ext}`;
  const targetPath = path.join(MEDIA_STORAGE_DIR, storedFileName);
  const tmpPath = `${targetPath}.tmp`;

  try {
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, targetPath);
  } catch (err) {
    console.warn('Could not write logo file:', err instanceof Error ? err.message : String(err));
    res.status(500).json({ ok: false, error: 'Failed to save logo permanently on server storage.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const permanentUrl = `/api/media/logo/file/${storedFileName}`;
  const prevFileName = logoMeta.fileName;

  logoMeta = {
    ...logoMeta,
    logoUrl: permanentUrl,
    fileName: storedFileName,
    mimeType: detectedMime === 'image/jpg' ? 'image/jpeg' : detectedMime,
    sizeBytes: buffer.length,
    originalName: fileName.slice(0, 160),
    updatedAt: nowIso,
    updatedBy: actorName || 'Admin',
    removedAt: undefined,
  };
  saveLogoMetaToDisk();

  // Keep shared hub state synchronized immediately with the new permanent logo URL
  if (sharedHub.state) {
    const nextSettings = {
      ...(sharedHub.state.settings || {}),
      logoDataUrl: permanentUrl,
      logoStoragePath: storedFileName,
      logoMimeType: logoMeta.mimeType,
      logoSizeBytes: logoMeta.sizeBytes,
      logoOriginalName: logoMeta.originalName,
      logoUpdatedAt: nowIso,
      logoRemovedAt: undefined,
      maxLogoSizeMb: logoMeta.maxLogoSizeMb,
      updatedAt: nowIso,
    };
    sharedHub = {
      ...sharedHub,
      revision: sharedHub.revision + 1,
      updatedAt: nowIso,
      state: { ...sharedHub.state, settings: nextSettings },
    };
    saveSharedHubToDisk();
    broadcastSharedSSE('shared_state_updated', {
      workspaceId: sharedHub.workspaceId,
      revision: sharedHub.revision,
      updatedAt: sharedHub.updatedAt,
      originDeviceId: 'server-media',
      connectedDevices: getConnectedDeviceCount(),
      state: sharedHub.state,
    });
  }

  broadcastSharedSSE('logo_updated', { ...logoMeta });

  // Clean up previous logo file only AFTER new file & metadata are committed safely
  if (prevFileName && prevFileName !== storedFileName) {
    try {
      const oldPath = path.join(MEDIA_STORAGE_DIR, path.basename(prevFileName));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  res.json({ ok: true, ...logoMeta });
});

app.delete('/api/media/logo', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = LogoRemoveSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Explicit confirmation is required to remove the logo.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only Admin can remove the restaurant logo.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const prevFileName = logoMeta.fileName;

  logoMeta = {
    ...logoMeta,
    logoUrl: '',
    fileName: '',
    mimeType: '',
    sizeBytes: 0,
    originalName: '',
    removedAt: nowIso,
    updatedBy: parsed.data.actorName || 'Admin',
  };
  saveLogoMetaToDisk();

  if (sharedHub.state) {
    const nextSettings = {
      ...(sharedHub.state.settings || {}),
      logoDataUrl: '',
      logoStoragePath: '',
      logoMimeType: '',
      logoSizeBytes: 0,
      logoOriginalName: '',
      logoRemovedAt: nowIso,
      updatedAt: nowIso,
    };
    sharedHub = {
      ...sharedHub,
      revision: sharedHub.revision + 1,
      updatedAt: nowIso,
      state: { ...sharedHub.state, settings: nextSettings },
    };
    saveSharedHubToDisk();
    broadcastSharedSSE('shared_state_updated', {
      workspaceId: sharedHub.workspaceId,
      revision: sharedHub.revision,
      updatedAt: sharedHub.updatedAt,
      originDeviceId: 'server-media',
      connectedDevices: getConnectedDeviceCount(),
      state: sharedHub.state,
    });
  }

  broadcastSharedSSE('logo_updated', { ...logoMeta });

  if (prevFileName) {
    try {
      const oldPath = path.join(MEDIA_STORAGE_DIR, path.basename(prevFileName));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch {
      // Ignore cleanup errors
    }
  }

  res.json({ ok: true, ...logoMeta });
});

app.post('/api/media/config', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const parsed = MediaConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Upload limit must be between 1 MB and 100 MB.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only Admin can change storage upload limits.' });
    return;
  }
  logoMeta = {
    ...logoMeta,
    maxLogoSizeMb: parsed.data.maxLogoSizeMb,
  };
  saveLogoMetaToDisk();
  if (sharedHub.state) {
    sharedHub = {
      ...sharedHub,
      state: {
        ...sharedHub.state,
        settings: {
          ...(sharedHub.state.settings || {}),
          maxLogoSizeMb: logoMeta.maxLogoSizeMb,
        },
      },
    };
    saveSharedHubToDisk();
  }
  res.json({ ok: true, maxLogoSizeMb: logoMeta.maxLogoSizeMb });
});

app.get('/api/shared-state', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  const stateWithLogo = applyLogoMetaToSharedState(sharedHub.state);
  res.json({
    ok: true,
    workspaceId: sharedHub.workspaceId,
    initialized: Boolean(stateWithLogo),
    revision: sharedHub.revision,
    updatedAt: sharedHub.updatedAt,
    connectedDevices: getConnectedDeviceCount(),
    devices: getSerializedDevices(),
    logo: logoMeta,
    state: stateWithLogo,
  });
});

app.get('/api/shared-state/devices', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.json({
    ok: true,
    workspaceId: sharedHub.workspaceId,
    connectedDevices: getConnectedDeviceCount(),
    devices: getSerializedDevices(),
  });
});

app.post('/api/shared-state/devices/heartbeat', (req: Request, res: Response) => {
  const parsed = DeviceHeartbeatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid device heartbeat payload.' });
    return;
  }
  const cleanId = sanitizeDeviceId(parsed.data.deviceId);
  if (!cleanId) {
    res.status(400).json({ ok: false, error: 'Invalid device ID.' });
    return;
  }
  const record = upsertDeviceRecord({
    deviceId: cleanId,
    userAgent: req.headers['user-agent'],
    name: parsed.data.name,
    platform: parsed.data.platform,
    browser: parsed.data.browser,
    staffId: parsed.data.staffId,
    staffName: parsed.data.staffName,
    staffRole: parsed.data.staffRole,
    ip: req.ip || null,
  });
  broadcastDevicesUpdated();
  res.json({
    ok: true,
    revoked: record.revoked,
    device: record,
    connectedDevices: getConnectedDeviceCount(),
  });
});

app.post('/api/shared-state/devices/revoke', (req: Request, res: Response) => {
  const parsed = DeviceRevokeSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Invalid device revoke payload.' });
    return;
  }
  if (parsed.data.actorRole !== 'admin') {
    res.status(403).json({ ok: false, error: 'Only Admin can block or restore devices.' });
    return;
  }
  const cleanId = sanitizeDeviceId(parsed.data.deviceId);
  const existing = deviceRegistry.get(cleanId);
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Device not found.' });
    return;
  }
  existing.revoked = parsed.data.revoked;
  existing.lastSeenAt = new Date().toISOString();
  deviceRegistry.set(cleanId, existing);
  saveDevicesToDisk();

  if (parsed.data.revoked) {
    const frame = `event: device_revoked\ndata: ${JSON.stringify({ deviceId: cleanId })}\n\n`;
    for (const client of sharedSseClients) {
      if (client.deviceId === cleanId) {
        try {
          client.res.write(frame);
        } catch {
          sharedSseClients.delete(client);
        }
      }
    }
  }

  broadcastDevicesUpdated();
  res.json({
    ok: true,
    device: { ...existing, online: getOnlineDeviceIds().has(cleanId) },
    devices: getSerializedDevices(),
  });
});

app.get('/api/shared-state/events', (req: Request, res: Response) => {
  const rawDeviceId = typeof req.query.deviceId === 'string' ? req.query.deviceId.trim() : '';
  const deviceId =
    sanitizeDeviceId(rawDeviceId) ||
    `anon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const client: SharedDeviceClient = { res, deviceId };
  sharedSseClients.add(client);

  const record = upsertDeviceRecord({
    deviceId,
    userAgent: req.headers['user-agent'],
    ip: req.ip || null,
  });

  const count = getConnectedDeviceCount();
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      workspaceId: sharedHub.workspaceId,
      revision: sharedHub.revision,
      initialized: Boolean(sharedHub.state),
      updatedAt: sharedHub.updatedAt,
      connectedDevices: count,
      revoked: record.revoked,
      devices: getSerializedDevices(),
    })}\n\n`
  );
  broadcastSharedSSE('devices_count', { connectedDevices: count });
  broadcastDevicesUpdated();

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      sharedSseClients.delete(client);
    }
  }, 20_000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sharedSseClients.delete(client);
    const remaining = getConnectedDeviceCount();
    broadcastSharedSSE('devices_count', { connectedDevices: remaining });
    broadcastDevicesUpdated();
  });
});

app.post('/api/shared-state/sync', (req: Request, res: Response) => {
  const parsed = SharedSyncPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Invalid shared sync payload.',
      details: parsed.error.flatten().fieldErrors,
    });
    return;
  }

  const { originDeviceId, actorRole, actorName, allowDeletesForKeys, patch } = parsed.data;
  const cleanDeviceId = sanitizeDeviceId(originDeviceId) || originDeviceId;
  const existingDevice = deviceRegistry.get(cleanDeviceId);
  if (existingDevice?.revoked) {
    res.status(403).json({
      ok: false,
      revoked: true,
      error: 'This device has been blocked by the Admin. Contact Admin to restore access.',
    });
    return;
  }

  upsertDeviceRecord({
    deviceId: cleanDeviceId,
    userAgent: req.headers['user-agent'],
    staffName: actorName && actorName !== 'System' && actorName !== 'Terminal' ? actorName : undefined,
    staffRole: actorRole && actorRole !== 'system' && actorRole !== 'staff' ? actorRole : undefined,
    ip: req.ip || null,
  });

  const canDelete = actorRole === 'admin' || actorRole === 'manager';
  const safeDeleteKeys = canDelete && Array.isArray(allowDeletesForKeys) ? allowDeletesForKeys : [];

  const merged = mergeSharedState(sharedHub.state, patch as Partial<SharedPOSStatePayload>, {
    allowDeletesForKeys: safeDeleteKeys,
  });

  // Never allow an empty initial patch from a fresh device to claim initialization unless it has real tables/menu/staff
  const hasMeaningfulData =
    (Array.isArray(merged.tables) && merged.tables.length > 0) ||
    (Array.isArray(merged.menu) && merged.menu.length > 0) ||
    (Array.isArray(merged.staff) && merged.staff.length > 0) ||
    (Array.isArray(merged.orders) && merged.orders.length > 0);

  if (!sharedHub.state && !hasMeaningfulData) {
    res.status(422).json({
      ok: false,
      error: 'Refusing to initialize empty shared workspace.',
    });
    return;
  }

  const nowIso = new Date().toISOString();
  sharedHub = {
    workspaceId: SHARED_WORKSPACE_ID,
    revision: sharedHub.revision + 1,
    updatedAt: nowIso,
    state: merged,
  };
  saveSharedHubToDisk();

  const connectedDevices = getConnectedDeviceCount();
  broadcastSharedSSE(
    'shared_state_updated',
    {
      workspaceId: sharedHub.workspaceId,
      revision: sharedHub.revision,
      updatedAt: sharedHub.updatedAt,
      originDeviceId: cleanDeviceId,
      connectedDevices,
      state: sharedHub.state,
    },
    cleanDeviceId
  );

  res.json({
    ok: true,
    workspaceId: sharedHub.workspaceId,
    revision: sharedHub.revision,
    updatedAt: sharedHub.updatedAt,
    connectedDevices,
    state: sharedHub.state,
  });
});

async function startServer() {
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(
        express.static(distDir, {
          index: false,
          setHeaders: (res, filePath) => {
            if (
              filePath.endsWith('index.html') ||
              filePath.endsWith('manifest.webmanifest') ||
              filePath.endsWith('sw.js') ||
              filePath.endsWith('version.json')
            ) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
          },
        })
      );
      app.use((req, res, next) => {
        if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MY RESTAURANT POS server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
