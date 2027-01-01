/**
 * Vercel serverless adapter for SomLuul.
 *
 * Design goals:
 * 1. NEVER throw uncaught → avoids FUNCTION_INVOCATION_FAILED (opaque 500).
 * 2. /api/health answers immediately WITHOUT loading the full Express server.
 * 3. Full server is lazy-loaded once and cached across warm invocations.
 */
import { createRequire } from 'module';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Cached Express app (Promise) — shared across warm Vercel instances */
let cachedAppPromise: Promise<any> | null = null;
let cachedFlush: undefined | (() => Promise<void>);

function sendJson(res: any, status: number, body: Record<string, unknown>) {
  if (res.headersSent) return;
  try {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(body));
  } catch (_) {
    /* response already closed */
  }
}

function isHealthPath(url: string): boolean {
  const pathOnly = (url || '').split('?')[0];
  return (
    pathOnly === '/api/health' ||
    pathOnly === '/health' ||
    pathOnly === '/api/health/' ||
    pathOnly === '/health/'
  );
}

function envSnapshot() {
  const jwt = process.env.JWT_SECRET || '';
  return {
    jwtConfigured: jwt.length >= 32 && !jwt.includes('change-me') && !jwt.startsWith('REPLACE'),
    supabaseConfigured: !!(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY),
    smtpConfigured: !!(process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()),
    ownerConfigured: !!(process.env.OWNER_USERNAME && process.env.OWNER_PASSWORD),
    bucket: process.env.SUPABASE_BUCKET || 'files-bucket',
    vercel: !!process.env.VERCEL,
    region: process.env.VERCEL_REGION || null,
    node: process.version,
  };
}

function answerHealth(res: any, extra: Record<string, unknown> = {}) {
  const env = envSnapshot();
  const ready = env.jwtConfigured && env.supabaseConfigured;
  sendJson(res, 200, {
    status: ready ? 'ok' : 'degraded',
    ok: ready,
    time: new Date().toISOString(),
    ...env,
    ready,
    hint: ready
      ? 'Core env OK. If posts still fail, check Vercel function logs and Supabase schema.'
      : 'Set JWT_SECRET (>=32 chars), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, OWNER_USERNAME, OWNER_PASSWORD in Vercel → Settings → Environment Variables, then Redeploy.',
    ...extra,
  });
}

function loadServerModule(): any {
  const candidates = [
    path.join(__dirname, '..', 'dist', 'server.cjs'),
    path.join(process.cwd(), 'dist', 'server.cjs'),
    path.join('/var/task', 'dist', 'server.cjs'),
    path.join('/var/task', 'server.cjs'),
    path.join(__dirname, 'server.cjs'),
  ];
  const errors: string[] = [];
  for (const p of candidates) {
    try {
      const mod = require(p);
      if (mod) return { mod, from: p };
    } catch (e: any) {
      errors.push(`${p}: ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  throw new Error('Could not load dist/server.cjs. Tried:\n' + errors.join('\n'));
}

async function getApp(): Promise<{ app: any; flush?: () => Promise<void> }> {
  if (!cachedAppPromise) {
    cachedAppPromise = (async () => {
      const { mod, from } = loadServerModule();
      console.log('[Vercel API] Loaded server from', from);

      const flush =
        mod && typeof mod.flushPendingWrites === 'function'
          ? mod.flushPendingWrites
          : undefined;
      cachedFlush = flush;

      let appOrPromise: any =
        mod && typeof mod === 'object' && 'default' in mod ? mod.default : mod;

      const app = await (typeof appOrPromise === 'function' ||
      (appOrPromise && typeof appOrPromise.then === 'function')
        ? appOrPromise
        : Promise.resolve(appOrPromise));

      if (typeof app !== 'function') {
        throw new Error(`Invalid server export: expected function, got ${typeof app}`);
      }
      return { app, flush };
    })().catch((err) => {
      // Clear cache so next request can retry after env/config fix
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

export default async function handler(req: any, res: any) {
  // 1) Health is always answered — never depends on the full Express boot.
  try {
    const url = String(req.url || '');
    if (isHealthPath(url)) {
      answerHealth(res, { mode: 'fast-path' });
      return;
    }
  } catch (e: any) {
    console.error('[Vercel API] health fast-path error:', e?.message || e);
  }

  // 2) Full server path
  try {
    let loaded: { app: any; flush?: () => Promise<void> };
    try {
      loaded = await getApp();
    } catch (bootErr: any) {
      console.error('[Vercel API] Server boot failed:', bootErr?.stack || bootErr?.message || bootErr);
      if (isHealthPath(String(req.url || ''))) {
        answerHealth(res, {
          mode: 'boot-failed',
          detail: String(bootErr?.message || bootErr).slice(0, 500),
        });
        return;
      }
      sendJson(res, 503, {
        error: 'Service temporarily unavailable',
        detail: String(bootErr?.message || bootErr).slice(0, 500),
        ...envSnapshot(),
        hint: 'Ensure npm run build produced dist/server.cjs and env vars are set. Check Vercel function logs.',
      });
      return;
    }

    const { app, flush } = loaded;

    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      // Safety timeout so a hung Express handler cannot freeze the invocation forever
      const timer = setTimeout(() => {
        console.warn('[Vercel API] Response wait timed out after 28s');
        done();
      }, 28000);
      res.on('finish', () => {
        clearTimeout(timer);
        done();
      });
      res.on('close', () => {
        clearTimeout(timer);
        done();
      });
      try {
        app(req, res);
      } catch (dispatchErr: any) {
        clearTimeout(timer);
        console.error('[Vercel API] Express dispatch threw:', dispatchErr?.message || dispatchErr);
        sendJson(res, 500, {
          error: 'Internal server error',
          detail: String(dispatchErr?.message || dispatchErr).slice(0, 300),
        });
        done();
      }
    });

    if (flush) {
      try {
        await Promise.race([
          flush(),
          new Promise((r) => setTimeout(r, 2000)),
        ]);
      } catch (err: any) {
        console.error('[Vercel API] flushPendingWrites failed:', err?.message || err);
      }
    }
  } catch (outer: any) {
    console.error('[Vercel API] Unhandled handler error:', outer?.stack || outer?.message || outer);
    try {
      if (isHealthPath(String(req.url || ''))) {
        answerHealth(res, { mode: 'outer-catch', detail: String(outer?.message || outer).slice(0, 300) });
        return;
      }
      sendJson(res, 500, {
        error: 'Internal server error',
        detail: String(outer?.message || outer).slice(0, 300),
      });
    } catch (_) {
      /* ignore */
    }
  }
}
