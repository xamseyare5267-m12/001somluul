# SomLuul — Deploy hadda (si buuxda u shaqeeyo)

## Xaaladda hadda
Live site `somluul010.vercel.app` API-gu weli wuu burburayaa:
`FUNCTION_INVOCATION_FAILED` (500) — koodka cusub lama deploy-garayn.

Frontend (bogga) wuu shaqeeyaa; API-gu ma shaqeeyo.

## Waxa la hagaajiyay koodkan

1. **api/index.ts** — `/api/health` had iyo jeer wuu ka jawaabaa (xitaa haddii server-ku fashilmo). Ma jiro FUNCTION_INVOCATION_FAILED.
2. **server.ts** — boot-ka ma burburo marka Supabase/env maqan yihiin.
3. **jobQueue** — Vercel ma isticmaalo setInterval (serverless).
4. **Build** — esbuild wuxuu bundle-gareeyaa express/jwt/bcrypt iwm; kaliya GCS/Redis/GenAI ayaa external.

## Tallaabooyinka (FOLLOW IN ORDER)

### 1) Supabase (hadii aadan samayn)
1. https://supabase.com → New project
2. SQL Editor → orod dhammaan `supabase/schema.sql`
3. Storage → New bucket → magac: **files-bucket** (Public: ON haddii aad rabto media toos ah)

### 2) Environment Variables (Vercel)
Project → Settings → Environment Variables → ku dar **Production**:

```
JWT_SECRET=<openssl rand -hex 32>
SUPABASE_URL=https://XXXX.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service_role key>
SUPABASE_BUCKET=files-bucket
OWNER_USERNAME=<usernameaga>
OWNER_PASSWORD=<password xooggan>
OWNER_EMAIL=<email>
NODE_ENV=production
ALLOW_DEV_OTP=0
CORS_ORIGINS=https://somluul010.vercel.app,https://somluul.com,https://www.somluul.com
```

JWT_SECRET samee:
```bash
openssl rand -hex 32
```

### 3) Deploy koodka cusub
```bash
# Unzip package-kan
cd SomLuul
git init
git add .
git commit -m "SomLuul full working fix"
# Ku xir GitHub repo, push
git remote add origin https://github.com/YOUR_USER/somluul.git
git branch -M main
git push -u origin main
```

Vercel → Import project (ama Redeploy haddii hore loo xiray).

**Build settings:**
- Build Command: `npm run build`
- Output Directory: `dist`
- Install Command: `npm install`

### 4) Hubi
1. Fur: `https://YOUR_APP.vercel.app/api/health`
2. Waa in aad aragtid JSON sida:
   ```json
   { "status": "ok", "jwtConfigured": true, "supabaseConfigured": true }
   ```
3. Haddii `status: "degraded"` — akhri `hint` iyo env vars.
4. Browser: Ctrl+Shift+R (hard refresh) si loo nadiifiyo Service Worker.

### 5) Tijaabi
- Diiwaangeli user cusub
- Post samee (qoraal + sawir)
- Hard refresh → post-ku waa inuu jiraa
- Owner login: OWNER_USERNAME / OWNER_PASSWORD

## Haddii weli 500 jiro
1. Vercel → Deployments → Function Logs → akhri error-ka dhabta ah
2. Hubi `/api/health` JSON (hadda waa inuu soo celiyaa, xitaa degraded)
3. Hubi Supabase SQL schema la orday
4. Hubi `dist/server.cjs` build-ka ku jiro (Build logs)

## Features u baahan adeegyo dheeraad ah (ma aha bugs)
| Feature | Wuxuu u baahan yahay |
|---------|----------------------|
| Email OTP | SMTP_HOST, SMTP_USER, SMTP_PASS |
| SMS OTP | TEXTBELT_KEY ama Twilio |
| Video calls (NAT) | TURN_URL, TURN_USERNAME, TURN_CREDENTIAL |
| Card payments | STRIPE_SECRET_KEY |
| AI moderation | GEMINI_API_KEY |
