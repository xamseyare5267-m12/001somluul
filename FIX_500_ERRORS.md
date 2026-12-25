# SomLuul — Fix for 500 / FUNCTION_INVOCATION_FAILED (2026-10-07)

## What was broken (from the video console)

Every API call returned **500 Internal Server Error**:
- `/api/health`, `/api/posts`, `/api/notifications`, `/api/webrtc/signal`
- `/api/chat/messages`, `/api/stories`, `/api/profiles`, `/api/files/upload`
- `/api/scale/status`, `/api/auth/me`, etc.

Root cause on Vercel: the serverless function **crashed on cold start**
(`FUNCTION_INVOCATION_FAILED`) instead of returning JSON. Common triggers:

1. `syncDbFromSupabase()` rejected during boot → `Promise.race` rejected →
   `startServer()` promise rejected → uncaught in `api/index.ts` → opaque 500.
2. Missing or invalid Environment Variables (JWT / Supabase / Owner).
3. No safety net if the Express app failed to load.

## Code fixes in this package

1. **`api/index.ts`** — full try/catch; never lets uncaught errors become
   `FUNCTION_INVOCATION_FAILED`. On boot failure still answers `/api/health`
   with a clear JSON diagnosis.
2. **`server.ts`** — remote DB restore never rejects the boot path; errors are
   logged and the server continues with local/empty cache.
3. **`server.ts`** — `startServer().catch(...)` exports a minimal Express app
   on failure so the function still responds.
4. **CORS** — auto-allows the current Vercel URL and `*.vercel.app` previews.
5. **`vercel.json`** — static icon paths excluded from SPA rewrite more clearly.

## REQUIRED after deploy (Vercel → Settings → Environment Variables)

| Variable | Required | Notes |
|----------|----------|--------|
| `JWT_SECRET` | YES | `openssl rand -hex 32` (≥ 32 chars) |
| `SUPABASE_URL` | YES | `https://xxxx.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | YES | Service role key (secret) |
| `OWNER_USERNAME` | YES | Exact owner login username |
| `OWNER_PASSWORD` | YES | Strong password |
| `SUPABASE_BUCKET` | Recommended | `files-bucket` |
| `CORS_ORIGINS` | Recommended | `https://somluul010.vercel.app,https://somluul.com` |
| `NODE_ENV` | Recommended | `production` |
| `ALLOW_DEV_OTP` | Recommended | `0` |

### Supabase
1. Create project → SQL Editor → run `supabase/schema.sql`
2. Storage → New bucket → **files-bucket** (public or signed URLs)

### After setting env
1. **Redeploy** the project (Deployments → … → Redeploy)
2. Open `https://YOUR_APP.vercel.app/api/health`
3. Expect `"status":"ok"` and `"jwtConfigured":true`
4. If `status":"degraded"` read the `hint` / `configErrors` fields

## Deploy steps

```bash
# from project root
npm install
npm run build   # must produce dist/server.cjs
# push to GitHub → Vercel auto-deploys
# OR: vercel --prod
```

Hard-refresh the browser (Ctrl+Shift+R) after deploy to clear Service Worker cache.
