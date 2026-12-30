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

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '1mb' }));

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
let currentLiveRelease: ServerLiveRelease = {
  version: '2.4.0',
  publishedAt: new Date().toISOString(),
  publishedBy: 'System',
  summary: 'Initial live business rules release',
  businessRules: { ...DEFAULT_BUSINESS_RULES },
};
let serverDeployments: ServerDeploymentRecord[] = [];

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

app.get('/api/live-update/events', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  sseClients.add(res);
  res.write(
    `event: connected\ndata: ${JSON.stringify({
      connectedTerminals: sseClients.size,
      latestRelease: currentLiveRelease,
      latestDeployment: serverDeployments[0] || null,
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
  res.json({
    ok: true,
    currentVersion: currentLiveRelease.version,
    connectedTerminals: sseClients.size,
    latestRelease: currentLiveRelease,
    latestDeployment: serverDeployments[0] || null,
    deployments: serverDeployments.slice(0, 25),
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

  // Stage 4: Published
  deployment.status = 'Published';
  deployment.completedAt = new Date().toISOString();
  currentLiveRelease = {
    version: deployment.version,
    publishedAt: deployment.completedAt,
    publishedBy: deployment.triggeredBy,
    summary: deployment.summary,
    businessRules: nextRules,
    deploymentId: deployment.id,
  };

  broadcastSSE('deployment_status', { deployment });
  broadcastSSE('release_published', {
    release: currentLiveRelease,
    deployment,
    connectedTerminals: sseClients.size,
  });

  res.json({
    ok: true,
    deployment,
    release: currentLiveRelease,
    testResult,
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
      app.use(express.static(distDir));
      app.use((req, res, next) => {
        if (req.path.startsWith('/api/')) return next();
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
