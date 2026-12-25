# SomLuul — Setup Local (si uu u shaqeeyo, qalad la'aan)

## Qaladaadkii la xalliyay (mar dambe ma soo noqdaan)
1. **Database temporarily unavailable** — Owner login + polls ma aha kuwa DB timeout ku joojiya
2. **Supabase read timeout / ENOTFOUND** — URL nadiif ah, timeout 20s, cache 10s, soft mode
3. **Owner login fashil** — `/api/owner/auth/validate` waa exempt; password = OWNER_PASSWORD ee .env
4. **Poll spam** (notifications/webrtc) — ma aha kuwa blocking hydration

## 1. Unzip
`C:\Users\Maxamed\Desktop\SomLuul096`

## 2. Install
```powershell
cd C:\Users\Maxamed\Desktop\SomLuul096
npm install
```

## 3. Samee `.env` (muhiim)
Copy `.env.example` → `.env` ka dib buuxi:

```env
JWT_SECRET=somluul-local-jwt-secret-min-32-characters-long
OWNER_USERNAME=MXDdeeq207
OWNER_PASSWORD=YourStrongPassword123
OWNER_EMAIL=owner@somluul.local

SUPABASE_URL=https://YOUR-PROJECT-REF.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJ...service-role-key...
SUPABASE_ANON_KEY=eyJ...anon-key...

SOFT_HYDRATION=1
SCALE_MODE=1
```

**XEERAR:**
- Ha gelin `"` ama `'`
- Ha gelin space dhammaadka line-ka
- SUPABASE_URL waa inuu ka yimaadaa project **somluul096** (Settings → API)
- OWNER_USERNAME / OWNER_PASSWORD waa inay **isla mid yihiin** kuwa form-ka

## 4. Schema (haddii tables ma jiraan)
Supabase → SQL Editor:
1. Orod `supabase/schema.sql`
2. Orod `supabase/schema_v2_scale.sql` (haddii SCALE_MODE=1)

## 5. Bilow
```powershell
npm run dev
```
http://localhost:3000

## 6. Owner login
Username = qiimaha `OWNER_USERNAME`  
Password = qiimaha `OWNER_PASSWORD`

---

## Haddii weli fashilmo — akhri terminal-ka

| Log / Error | Xal |
|-------------|-----|
| `ENOTFOUND xxx.supabase.co` | SUPABASE_URL khaldan ama project paused |
| `Username ama Password-ka Mulkiilaha waa khaldan` | .env OWNER_* form-ka kuma match-garayaan |
| `JWT_SECRET` / login lama diyaarin | JWT_SECRET ugu yaraan 32 xaraf |
| `Owner account is not configured` | dhig OWNER_USERNAME + OWNER_PASSWORD |

**Ha ilaawin:** markasta oo aad `.env` beddesho, `Ctrl+C` ka dib `npm run dev`.
